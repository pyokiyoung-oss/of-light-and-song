"""최종 그림(ChatGPT 생성, 2026-12-12)을 게임용으로 다듬어 public/assets/ 에 넣는다.

실행:  python3 art/process_final.py <압축을 푼 폴더>
       (폴더 안에 backgrounds/ cabin/ characters/ devices/ lanterns/ story/ tiles/ ui/ 가 있어야 한다.
        일부만 넣어도 된다: 예) story/ending1.png 만 있는 폴더면 그 그림만 바꾼다)

하는 일
- 투명 그림: 둘레의 빈 투명 여백을 잘라 내고, 오브젝트가 가운데 오게 원래 비율(정사각형 등)로 다시 맞춘 뒤
  화면에 보이는 크기의 약 2배로 줄인다. 투명도는 그대로.
- 세로 그림(배경·오두막·그림책): 2:3 그림을 늘리지 않고, 위·아래를 그림 가장자리 색에 맞춘 안개 그라데이션으로
  이어 붙여 9:19.5(1024×2219)로 만든 뒤 JPG(품질 85)로 저장한다. 배경은 가운데 빈 바닥이 퍼즐판 자리(화면 20~75%)에
  오도록 위아래 여백을 나눈다.
- 바람의 언덕은 다른 배경보다 밝아서 조금 어둡고 차분하게 보정한다.
- 포롱은 머리 위 잎사귀를 줄기에서 잘라 몸통/잎 두 장으로 나누고, 나눈 위치를 src/data/porong.json 에 적는다.
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageEnhance
from scipy.ndimage import gaussian_filter, label

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'public' / 'assets'
SCREEN_W, SCREEN_H = 1024, 2219            # 9:19.5
PUZZLE_CENTER = 0.475                      # 화면 20%~75% 의 가운데

# 투명 그림: 경로 → (가로, 세로) 최종 크기
OBJECTS = {
    **{f'tiles/stone_{k}.png': (256, 256) for k in range(1, 5)},
    'tiles/wind_stone.png': (256, 256),
    **{f'devices/{n}.png': (256, 256) for n in [
        'source_runestone', 'bud', 'flower_blue', 'seed', 'sprout', 'fruit', 'fruit_lantern',
        'flower_white', 'flower_violet', 'flower_pink', 'mirror', 'petal_filter_rose', 'petal_filter_amber',
        'crystal', 'bellflower', 'windflower']},
    **{f'characters/porong_{p}.png': (256, 256) for p in ['awake', 'content', 'point', 'sleep', 'surprised']},
    'characters/raen.png': (512, 768),
    **{f'lanterns/{n}.png': (256, 384) for n in ['life', 'moon', 'rainbow', 'memory', 'star', 'wind']},
    'ui/glyph_menu.png': (192, 192),
    'ui/pressed_flower.png': (192, 192),
    'ui/leaf_settings.png': (192, 192),
    'ui/letter_paper.png': (512, 768),
    'ui/parchment.png': (768, None),       # 가로만 맞추고 세로는 잘라 낸 비율대로
}
# 돌판은 칸을 꽉 채워야 하므로 여백을 두지 않는다
NO_MARGIN = {f'tiles/stone_{k}.png' for k in range(1, 5)}

# 세로 그림: 원본 경로 → (저장 경로, 빈 바닥 가운데 y(원본 1536 기준) 또는 None=위아래 같은 여백, 보정)
SCENES = {
    'backgrounds/moss_forest.png': ('backgrounds/moss_forest.jpg', 780, None),
    'backgrounds/moon_lake.png': ('backgrounds/moon_lake.jpg', 765, None),
    'backgrounds/mist_valley.png': ('backgrounds/mist_valley.jpg', 760, None),
    'backgrounds/crystal_cave.png': ('backgrounds/crystal_cave.jpg', 760, None),
    'backgrounds/star_tree.png': ('backgrounds/star_tree.jpg', 760, None),
    'backgrounds/wind_hill.png': ('backgrounds/wind_hill.jpg', 760, 'darken'),
    'backgrounds/song_isle.png': ('backgrounds/song_isle.jpg', 760, None),
    'backgrounds/title.png': ('backgrounds/title.jpg', None, None),
    'cabin/cabin_interior.png': ('cabin/cabin_interior.jpg', None, None),
    'story/ch1_storybook.png': ('story/ch1_storybook.jpg', None, None),
    # 엔딩 그림 4장과 앙코르 (기획서 4-5)
    **{f'story/{e}.png': (f'story/{e}.jpg', None, None) for e in ['ending1', 'ending2', 'ending3', 'ending4', 'encore']},
    # 오프닝 그림책 4장
    **{f'story/opening{k}.png': (f'story/opening{k}.jpg', None, None) for k in range(1, 5)},
}


def crop_object(im: Image.Image, size, margin):
    a = np.asarray(im)[..., 3]
    ys, xs = np.where(a > 8)
    x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
    im = im.crop((x0, y0, x1, y1))
    w, h = im.size
    tw, th = size
    if th is None:                         # 가로만 정한 그림
        th = round(tw * h / w)
        return im.resize((tw, th), Image.LANCZOS)
    # 목표 비율의 캔버스 가운데에 놓는다 (여백 margin)
    ratio = tw / th
    cw, ch = max(w, h * ratio), max(h, w / ratio)
    cw, ch = cw * (1 + margin * 2), ch * (1 + margin * 2)
    canvas = Image.new('RGBA', (round(cw), round(ch)), (0, 0, 0, 0))
    canvas.alpha_composite(im, (round((cw - w) / 2), round((ch - h) / 2)))
    return canvas.resize((tw, th), Image.LANCZOS)


def smooth(x):
    x = np.clip(x, 0, 1)
    return x * x * (3 - 2 * x)


def fog_extend(part: np.ndarray, n: int, fog_rgb, toward_far: float):
    """part: 이어 붙일 가장자리 쪽 원본 줄(이음매가 0번 줄). 이음매에서 멀어질수록 흐려지며 안개 색으로."""
    m = part[:n].copy()                    # 거울처럼 이어 붙이기 (이음매에서 자연스럽게 이어진다)
    near = gaussian_filter(m, (6, 6, 0))
    mid = gaussian_filter(m, (24, 24, 0))
    far = gaussian_filter(m, (70, 70, 0))
    d = (np.arange(n) / max(1, n - 1))[:, None, None]
    out = np.where(d < 0.25, near * (1 - d / 0.25) + mid * (d / 0.25), mid * (1 - (d - 0.25) / 0.75) + far * ((d - 0.25) / 0.75))
    # 바로 이음매 근처는 원본과 섞어 이음매가 보이지 않게
    seam = np.clip(1 - d / 0.04, 0, 1)
    out = out * (1 - seam) + gaussian_filter(m, (5, 5, 0)) * seam
    f = smooth(d) * toward_far
    out = out * (1 - f) + np.array(fog_rgb, float)[None, None, :] * f
    return out


def extend_scene(im: Image.Image, floor_y):
    arr = np.asarray(im.convert('RGB')).astype(float)
    h, w = arr.shape[:2]
    scale = SCREEN_W / w
    H = round(SCREEN_H / scale)            # 원본 픽셀 기준 목표 높이
    extra = H - h
    if floor_y is None:
        top = extra // 2
    else:
        top = int(np.clip(PUZZLE_CENTER * H - floor_y, 0, extra))
    bot = extra - top
    top_rows = arr[:max(top, 1)]          # 0번 줄이 이음매(원본 맨 위 줄)
    bot_rows = arr[h - max(bot, 1):]
    top_col = arr[:30].reshape(-1, 3).mean(0)
    bot_col = arr[-30:].reshape(-1, 3).mean(0)
    # 위: 하늘빛 안개 / 아래: 조금 어두운 안개 (버튼·악보가 잘 보이게)
    top_fog = top_col * 0.85 + np.array([150, 160, 190]) * 0.15
    bot_fog = bot_col * 0.55
    parts = []
    if top > 0:
        parts.append(fog_extend(top_rows, top, top_fog, 0.75)[::-1])
    parts.append(arr)
    if bot > 0:
        parts.append(fog_extend(bot_rows[::-1], bot, bot_fog, 0.85))
    out = np.concatenate(parts, 0)
    # 이음매 안쪽으로 40줄: 원본을 아주 조금씩 흐리게 섞어 선명함이 갑자기 바뀌지 않게
    F = 40
    for seam, sign in ((top, 1), (top + h, -1)):
        if (sign == 1 and top == 0) or (sign == -1 and bot == 0):
            continue
        lo, hi = (seam, seam + F) if sign == 1 else (seam - F, seam)
        band = out[max(0, lo - 30):hi + 30]
        soft = gaussian_filter(band, (5, 5, 0))[(lo - max(0, lo - 30)):(lo - max(0, lo - 30)) + F]
        j = np.arange(F)[:, None, None]
        wgt = (1 - j / F) if sign == 1 else (j / F)
        wgt = smooth(wgt) * 0.9
        out[lo:hi] = out[lo:hi] * (1 - wgt) + soft * wgt
    img = Image.fromarray(np.clip(out, 0, 255).astype(np.uint8))
    return img.resize((SCREEN_W, round(img.height * scale)), Image.LANCZOS), top


def darken(im: Image.Image):
    im = ImageEnhance.Brightness(im).enhance(0.78)
    im = ImageEnhance.Color(im).enhance(0.82)
    return im


def split_porong(im: Image.Image):
    """머리 위 잎사귀를 줄기가 가장 가는 줄에서 잘라 낸다. 실패하면 None."""
    a = np.asarray(im)[..., 3] > 40
    h, w = a.shape
    widths = a.sum(1)
    rows = np.where(widths > 0)[0]
    top = rows.min()
    lo, hi = top + int(h * 0.08), int(h * 0.42)
    if hi <= lo:
        return None
    seg = widths[lo:hi]
    k = int(np.argmin(seg)) + lo
    span = rows.max() - top
    if widths[k] > 0.22 * w or widths[k] == 0:
        return None
    xs = np.where(a[k])[0]
    # 그 줄에 잎 끝이 함께 걸릴 수 있으므로 가운데에 가장 가까운 덩어리(줄기)를 축으로 삼는다
    runs = np.split(xs, np.where(np.diff(xs) > 1)[0] + 1)
    stem = min(runs, key=lambda r: abs(r.mean() - w / 2))
    pivot_x = float(stem.mean()) / w
    # 줄기를 끊었을 때 잎 무리와 몸통이 서로 닿지 않아야 한다 (잎이 몸통에 겹쳐 있으면 나누지 않는다)
    cut = a.copy(); cut[k] = False
    lab, _ = label(cut)
    above = set(np.unique(lab[:k][lab[:k] > 0])); below = set(np.unique(lab[k + 1:][lab[k + 1:] > 0]))
    if above & below or not above:
        return None
    leaf_mask = np.isin(lab, list(above))
    leaf_mask[k:k + 2] |= a[k:k + 2]           # 줄기 두 줄은 잎 쪽에도 겹쳐 둔다
    arr = np.asarray(im).copy()
    body = arr.copy(); leaves = arr.copy()
    body[..., 3] = np.where(leaf_mask & (np.arange(h)[:, None] < k), 0, body[..., 3])
    leaves[..., 3] = np.where(leaf_mask, leaves[..., 3], 0)
    return Image.fromarray(body), Image.fromarray(leaves), {'split': round(k / h, 4), 'pivotX': round(pivot_x, 4), 'stem': int(widths[k]), 'span': int(span)}


def main(src: Path):
    report = []
    porong_meta = {}
    for rel, size in OBJECTS.items():
        if not (src / rel).exists():
            continue  # 폴더에 없는 그림은 그대로 둔다 (일부만 다시 넣을 때)
        im = Image.open(src / rel).convert('RGBA')
        out = crop_object(im, size, 0 if rel in NO_MARGIN else 0.03)
        dst = OUT / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        out.save(dst, optimize=True)
        report.append((rel, out.size, dst.stat().st_size))
        if rel.startswith('characters/porong_'):
            pose = rel.split('_')[1].split('.')[0]
            sp = split_porong(out)
            if sp:
                b, l, meta = sp
                b.save(OUT / f'characters/porong_{pose}_body.png', optimize=True)
                l.save(OUT / f'characters/porong_{pose}_leaves.png', optimize=True)
                porong_meta[pose] = {'split': meta['split'], 'pivotX': meta['pivotX']}
            else:
                porong_meta[pose] = None
            print('porong', pose, porong_meta[pose])
    off_path = ROOT / 'art' / 'scene_offsets.json'
    offsets = json.loads(off_path.read_text()) if off_path.exists() else {}
    for rel, (dst_rel, floor_y, fix) in SCENES.items():
        if not (src / rel).exists():
            continue
        im = Image.open(src / rel).convert('RGB')
        if fix == 'darken':
            im = darken(im)
        out, top = extend_scene(im, floor_y)
        dst = OUT / dst_rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        out.save(dst, quality=85, optimize=True, progressive=True)
        offsets[dst_rel] = {'top': top, 'srcH': im.height, 'outH': round(SCREEN_H * im.width / SCREEN_W)}
        report.append((dst_rel, out.size, dst.stat().st_size))
    if porong_meta:
        (ROOT / 'src' / 'data' / 'porong.json').write_text(json.dumps(porong_meta, indent=2) + '\n')
    off_path.write_text(json.dumps(offsets, indent=2) + '\n')
    total = 0
    for rel, sz, b in report:
        total += b
        print(f'{rel:42s} {sz[0]:5d}x{sz[1]:<5d} {b / 1024:7.1f} KB')
    print(f'합계 {total / 1024 / 1024:.2f} MB')


if __name__ == '__main__':
    main(Path(sys.argv[1]))

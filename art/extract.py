"""참고 이미지(art/references)에서 게임 에셋을 잘라 public/assets 로 내보낸다.

다시 실행해도 같은 결과가 나온다:  python3 art/extract.py
최종 그림이 생기면 같은 파일 이름으로 덮어쓰기만 하면 된다 (art/ASSETS.md 참고).
"""
from pathlib import Path
import numpy as np
from PIL import Image, ImageFilter
from scipy import ndimage as nd

ROOT = Path(__file__).resolve().parent.parent
REF = ROOT / 'art' / 'references'
OUT = ROOT / 'public' / 'assets'


def load(name):
    return np.asarray(Image.open(REF / name).convert('RGB')).astype(np.float32)


def save_rgba(arr, path, size=None):
    path = OUT / path
    path.parent.mkdir(parents=True, exist_ok=True)
    im = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), 'RGBA')
    if size:
        im = im.resize(size, Image.LANCZOS)
    im.save(path, optimize=True)
    return im


def save_jpg(arr, path, quality=86):
    path = OUT / path
    path.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), 'RGB').save(path, quality=quality, optimize=True, progressive=True)


def key_sprite(img, box, bg, t0=22, t1=60, trim=True, keep_largest=True):
    """시트의 남색 바탕을 투명하게. 반투명 가장자리는 바탕색을 빼서 번짐을 없앤다."""
    x0, y0, x1, y1 = box
    c = img[y0:y1, x0:x1].copy()
    d = np.sqrt(((c - bg) ** 2).sum(-1))
    a = np.clip((d - t0) / (t1 - t0), 0, 1)
    if keep_largest:
        lab, k = nd.label(a > 0.5)
        if k > 1:
            sizes = nd.sum(np.ones_like(a), lab, range(1, k + 1))
            keep = np.isin(lab, [i + 1 for i, s in enumerate(sizes) if s >= sizes.max() * 0.08])
            keep = nd.binary_dilation(keep, iterations=3)
            a = a * keep
    a = nd.gaussian_filter(a, 0.6)
    safe = np.maximum(a, 0.05)[..., None]
    rgb = (c - (1 - a[..., None]) * bg) / safe
    rgb = np.where(a[..., None] > 0.02, rgb, c)
    out = np.dstack([np.clip(rgb, 0, 255), a * 255])
    if trim:
        ys, xs = np.where(a > 0.05)
        out = out[max(0, ys.min() - 2): ys.max() + 3, max(0, xs.min() - 2): xs.max() + 3]
    return out


def border_bg(img, box):
    x0, y0, x1, y1 = box
    c = img[y0:y1, x0:x1]
    edge = np.concatenate([c[:3].reshape(-1, 3), c[-3:].reshape(-1, 3), c[:, :3].reshape(-1, 3), c[:, -3:].reshape(-1, 3)])
    return np.median(edge, axis=0)


def blank_stone(rgba, use_top=True):
    """직선 돌판에서 홈이 없는 반쪽을 골라 위아래로 비춰 '빈 돌판'을 만든다."""
    a = np.ones(rgba.shape[:2], bool)
    rows = np.arange(rgba.shape[0])
    h = rgba.shape[0]
    lum = rgba[..., :3].mean(-1)
    prof = np.array([lum[r][a[r]].mean() if a[r].sum() > 10 else 0 for r in range(h)])
    mid = np.arange(int(h * 0.3), int(h * 0.7))
    dark = mid[prof[mid] < np.median(prof[mid]) - 25]
    g0, g1 = dark.min(), dark.max()
    if use_top:
        half = rgba[rows.min(): g0 - 2]
    else:
        half = rgba[g1 + 5: rows.max() + 1][::-1]
    full = np.concatenate([half, half[::-1]], 0).copy()
    # 가운데 이음매를 살짝 섞는다
    m = full.shape[0] // 2
    for k in range(1, 4):
        t = k / 4
        full[m - k, :, :3] = full[m - k, :, :3] * (1 - t * 0.3) + full[m + k - 1, :, :3] * t * 0.3
    full[..., 3] = 255
    return full


def rounded_alpha(size, r_frac=0.16, soft=1.2):
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32) + 0.5
    r = size * r_frac
    inset = 1.5
    cx = np.clip(xx, inset + r, size - inset - r)
    cy = np.clip(yy, inset + r, size - inset - r)
    d = np.sqrt((xx - cx) ** 2 + (yy - cy) ** 2) - r
    edge = np.minimum.reduce([xx - inset, yy - inset, size - inset - xx, size - inset - yy])
    inside = np.where((xx > inset + r) & (xx < size - inset - r) | (yy > inset + r) & (yy < size - inset - r), edge, -d)
    return np.clip(inside / soft + 0.5, 0, 1)


def square(rgba, size=200):
    """돌판은 정사각형으로 (회전 중심이 같도록)."""
    im = Image.fromarray(np.clip(rgba, 0, 255).astype(np.uint8), 'RGBA').resize((size, size), Image.LANCZOS)
    return np.asarray(im).astype(np.float32)


def normconv_fill(img, mask, sigma):
    """mask 영역을 주변 색으로 부드럽게 채운다 (퍼즐판이 그려져 있던 자리 지우기).
    작은 번짐부터 큰 번짐까지 차례로 써서 넓은 구멍도 끝까지 채운다."""
    keep = (~mask).astype(np.float32)
    out = img.copy()
    todo = mask.copy()
    s = sigma
    while todo.any():
        num = np.dstack([nd.gaussian_filter(img[..., i] * keep, s) for i in range(3)])
        den = nd.gaussian_filter(keep, s)
        ok = todo & (den > 0.02)
        filled = num / np.maximum(den, 1e-6)[..., None]
        out[ok] = filled[ok]
        todo &= ~ok
        s *= 1.8
        if s > 2000:
            out[todo] = img[~mask].mean(0)
            break
    # 채운 자리끼리 이어지도록 한 번 더 부드럽게
    sm = np.dstack([nd.gaussian_filter(out[..., i], sigma * 0.6) for i in range(3)])
    w = nd.gaussian_filter(mask.astype(np.float32), 3)[..., None]
    return out * (1 - w) + sm * w


def feather_mask(shape, box, f):
    m = np.zeros(shape[:2], np.float32)
    x0, y0, x1, y1 = box
    m[y0:y1, x0:x1] = 1
    return nd.gaussian_filter(m, f)


def painterly_grain(shape, seed, strength=6):
    rng = np.random.default_rng(seed)
    n = rng.normal(0, 1, shape[:2]).astype(np.float32)
    n = nd.gaussian_filter(n, 1.2) * 0.6 + nd.gaussian_filter(n, 6) * 2.5
    return n[..., None] * strength


# ---------------------------------------------------------------- 시트
B = load('sheet_b.webp')
C = load('sheet_c.webp')
A = load('sheet_a.webp')
BG_B, BG_C, BG_A = np.array([77, 94, 121.]), np.array([84, 93, 115.]), np.array([88, 103, 131.])

# ---------- 돌판: 홈이 없는 빈 돌 (질감) ----------
def raw_tile(img, box, bg):
    """배경을 빼지 않은 원본 픽셀로 돌판 영역만 정확히 잘라 낸다 (색 번짐 방지)."""
    x0, y0, x1, y1 = box
    c = img[y0:y1, x0:x1]
    m = np.sqrt(((c - bg) ** 2).sum(-1)) > 40
    m = nd.binary_fill_holes(nd.binary_closing(m, iterations=3))
    ys, xs = np.where(m)
    cut = c[ys.min() + 1: ys.max(), xs.min() + 1: xs.max()]
    a = np.full(cut.shape[:2] + (1,), 255.0)
    return np.concatenate([cut, a], -1)


stones = [
    raw_tile(B, (1108, 22, 1212, 122), BG_B),   # B 직선(꺼짐)
    raw_tile(C, (1066, 66, 1182, 182), BG_C),   # C 직선(꺼짐)
]
variants = []
ra = rounded_alpha(200)
for s in stones:
    sq = square(blank_stone(s, True), 200)
    sq[..., 3] = ra * 255
    variants.append(sq)
    flip = sq[:, ::-1].copy()   # 좌우 뒤집어 변화를 준다
    variants.append(flip)
for k, v in enumerate(variants):
    save_rgba(v, f'tiles/stone_{k + 1}.png')

# ---------- 장치·자연물 ----------
sprites = {
    'devices/mirror.png': (B, (1108, 244, 1216, 393), BG_B),
    'devices/fruit_lantern.png': (B, (1421, 255, 1527, 367), BG_B),
    'devices/vine.png': (B, (1356, 269, 1428, 376), BG_B),
    'devices/sprout.png': (B, (1285, 292, 1349, 374), BG_B),
    'devices/seed.png': (B, (1225, 313, 1271, 371), BG_B),
    'devices/bellflower.png': (B, (1389, 387, 1522, 516), BG_B),
    'devices/flower_blue.png': (B, (1126, 388, 1248, 504), BG_B),
    'devices/flower_pink.png': (B, (1260, 391, 1376, 500), BG_B),
    'devices/bud.png': (C, (1211, 382, 1276, 465), BG_C),
    'devices/fruit.png': (C, (1411, 320, 1520, 459), BG_C),
    'devices/flower_white.png': (C, (1075, 490, 1202, 621), BG_C),
    'devices/flower_violet.png': (C, (1218, 483, 1340, 622), BG_C),
    'characters/porong_point.png': (B, (1317, 508, 1475, 667), BG_B),
    'characters/porong_sleep.png': (B, (1127, 516, 1301, 668), BG_B),
    'characters/porong_content.png': (C, (1102, 624, 1251, 785), BG_C),
    'characters/porong_surprised.png': (C, (1295, 621, 1432, 785), BG_C),
    'ui/glyph_menu.png': (B, (1139, 801, 1314, 981), BG_B),
    'ui/pressed_flower.png': (B, (1318, 815, 1485, 980), BG_B),
}
for path, (img, box, bg) in sprites.items():
    save_rgba(key_sprite(img, box, bg), path)

# ---------- 포롱: 눈을 뜬 얼굴을 그려 넣어 '깜빡임'용 짝을 만든다 ----------
content = np.asarray(Image.open(OUT / 'characters/porong_content.png')).astype(np.float32)
awake = content.copy()
h, w = awake.shape[:2]
# 얼굴(크림색) 위 감은 눈 자리: 대략 위치를 찾고 피부색으로 덮은 뒤 동그란 눈을 그린다
rgb = awake[..., :3]
skin = (rgb[..., 0] > 200) & (rgb[..., 1] > 175) & (rgb[..., 2] > 140) & (awake[..., 3] > 250)
lab, k = nd.label(skin)
face = lab == (np.argmax(nd.sum(skin, lab, range(1, k + 1))) + 1)
face_zone = nd.binary_fill_holes(nd.binary_closing(face, iterations=4))
ys, xs = np.where(face_zone)
fy0, fy1, fx0, fx1 = ys.min(), ys.max(), xs.min(), xs.max()
fw = fx1 - fx0
skin_col = np.median(rgb[face], axis=0)
lum = rgb.mean(-1)
darkp = face_zone & (lum < 140) & ~face
lab2, k2 = nd.label(nd.binary_dilation(darkp, iterations=1))
comps = sorted([(c.mean(0), c) for c in (np.argwhere(lab2 == i + 1) for i in range(k2)) if len(c) > 6], key=lambda t: t[0][0])
eyes = sorted(comps[:2], key=lambda t: t[0][1])
yy, xx = np.mgrid[0:h, 0:w]
for (cy, cx), pts in eyes:
    cover = np.zeros((h, w), bool)
    cover[pts[:, 0], pts[:, 1]] = True
    cover = nd.binary_dilation(cover, iterations=2)
    cs = nd.gaussian_filter(cover.astype(np.float32), 0.8)[..., None]
    rgb[:] = rgb * (1 - cs) + skin_col * cs
    ey, ex = cy + fw * 0.01, cx
    eye = ((xx - ex) / (fw * 0.06)) ** 2 + ((yy - ey) / (fw * 0.085)) ** 2 < 1
    es = nd.gaussian_filter(eye.astype(np.float32), 0.7)[..., None]
    rgb[:] = rgb * (1 - es) + np.array([50, 40, 36.]) * es
    hi = ((xx - ex + fw * 0.02) ** 2 + (yy - ey + fw * 0.035) ** 2) < (fw * 0.022) ** 2
    hs = nd.gaussian_filter(hi.astype(np.float32), 0.5)[..., None]
    rgb[:] = rgb * (1 - hs * 0.9) + 255 * hs * 0.9
save_rgba(awake, 'characters/porong_awake.png')

# 잎사귀(머리 위)와 몸을 나눠 잎만 살랑이게
def split_leaves(path, cut_frac):
    spr = np.asarray(Image.open(OUT / path)).astype(np.float32)
    hh = spr.shape[0]
    cut = int(hh * cut_frac)
    top, body = spr.copy(), spr.copy()
    ramp = np.clip((np.arange(hh) - (cut - 3)) / 6.0, 0, 1)[:, None]
    top[..., 3] *= (1 - ramp)
    body[..., 3] *= ramp
    stem = path.replace('.png', '')
    save_rgba(top, f'{stem}_leaves.png')
    save_rgba(body, f'{stem}_body.png')
    return cut / hh

for p in ['characters/porong_awake.png', 'characters/porong_content.png', 'characters/porong_point.png', 'characters/porong_sleep.png']:
    split_leaves(p, 0.36)

# ---------- 양피지 악보: 그려진 음표를 지워 빈 악보로 ----------
parch = key_sprite(B, (1099, 664, 1524, 818), BG_B)
rgb = parch[..., :3]
lum = rgb.mean(-1)
ph, pw = lum.shape
inner = np.zeros_like(lum, bool)
inner[int(ph * 0.18): int(ph * 0.82), int(pw * 0.1): int(pw * 0.9)] = True
ink = inner & (lum < np.percentile(lum[inner], 55) - 18)
ink = nd.binary_dilation(ink, iterations=3)
parch[..., :3] = normconv_fill(rgb, ink, 6)
parch[..., :3] += painterly_grain(parch.shape, 3, 3)[..., :1] * (ink[..., None] * 1.0)
save_rgba(parch, 'ui/parchment.png')

# ---------------------------------------------------------------- 배경
def quilt(img, src_boxes, box, patch, seed, mix=0.55):
    """src_boxes 안의 질감 조각을 box 위에 이어 붙인다 (뒤집기·겹침으로 이음매를 감춘다)."""
    rng = np.random.default_rng(seed)
    x0, y0, x1, y1 = box
    hh, ww = y1 - y0, x1 - x0
    acc = np.zeros((hh, ww, 3), np.float32)
    wsum = np.zeros((hh, ww, 1), np.float32)
    yy, xx = np.mgrid[0:patch, 0:patch].astype(np.float32)
    win = (np.sin(np.pi * (yy + 0.5) / patch) * np.sin(np.pi * (xx + 0.5) / patch))[..., None] + 1e-3
    step = patch // 2
    for py in range(-step, hh, step):
        for px in range(-step, ww, step):
            bx0, by0, bx1, by1 = src_boxes[rng.integers(len(src_boxes))]
            sx = rng.integers(bx0, max(bx0 + 1, bx1 - patch))
            sy = rng.integers(by0, max(by0 + 1, by1 - patch))
            pt = img[sy:sy + patch, sx:sx + patch]
            if pt.shape[0] < patch or pt.shape[1] < patch:
                continue
            if rng.random() < 0.5: pt = pt[:, ::-1]
            if rng.random() < 0.5: pt = pt[::-1]
            ty0, tx0 = max(py, 0), max(px, 0)
            ty1, tx1 = min(py + patch, hh), min(px + patch, ww)
            if ty1 <= ty0 or tx1 <= tx0:
                continue
            sl = (slice(ty0 - py, ty1 - py), slice(tx0 - px, tx1 - px))
            acc[ty0:ty1, tx0:tx1] += pt[sl] * win[sl]
            wsum[ty0:ty1, tx0:tx1] += win[sl]
    tex = acc / np.maximum(wsum, 1e-3)
    # 질감의 평균 밝기를 바탕 채움에 맞춘다 (세부 무늬만 얹기)
    base = img[y0:y1, x0:x1]
    tex_lo = np.dstack([nd.gaussian_filter(tex[..., i], patch * 0.5) for i in range(3)])
    out = img.copy()
    out[y0:y1, x0:x1] = base + (tex - tex_lo) * mix
    return out


def board_wipe(img, box, sigma, darken=0.0, grain=6, seed=1, texture=None, feather=22):
    m = np.zeros(img.shape[:2], bool)
    x0, y0, x1, y1 = box
    m[y0:y1, x0:x1] = True
    out = normconv_fill(img, m, sigma)
    if texture:
        out = quilt(out, texture, box, 56, seed)
    f = feather_mask(img.shape, box, feather)[..., None]
    out = img * (1 - f) + out * f
    out = out + painterly_grain(img.shape, seed, grain) * f
    out = out * (1 - darken * f)
    return out

# 1장 속삭이는 이끼숲: 세로 9:19.5 참고 그림. 퍼즐판과 하단 버튼 자리를 숲 바닥으로 메운다
F = load('forest_puzzle_ui.webp')
G = load('golden_path.webp')
MOSS = [(0, 470, 90, 1240), (765, 470, 852, 1180), (60, 1270, 600, 1400)]
forest = board_wipe(F, (88, 438, 768, 1262), 38, darken=0.2, seed=11, texture=MOSS)
forest = board_wipe(forest, (690, 1170, 852, 1370), 14, darken=0.0, seed=12, texture=MOSS, feather=12)   # 그려져 있던 포롱 지우기
# 하단(원래 악보와 버튼 자리)은 다른 그림의 시냇물 아래쪽으로 잇는다
H, W = forest.shape[:2]
bottom = G[1240:1672]
bottom = np.asarray(Image.fromarray(bottom.astype(np.uint8)).resize((W, int(432 * W / G.shape[1])), Image.LANCZOS)).astype(np.float32)
y0 = 1420
hb = min(bottom.shape[0], H - y0)
blend = np.clip((np.arange(hb) / 60.0), 0, 1)[:, None, None]
forest[y0:y0 + hb] = forest[y0:y0 + hb] * (1 - blend) + bottom[:hb] * blend
if y0 + hb < H:
    forest[y0 + hb:] = bottom[hb - 1]
# 아래쪽은 손가락이 닿는 곳: 차분하게 어둡게
fade = np.clip((np.arange(H) - H * 0.74) / (H * 0.26), 0, 1)[:, None, None]
forest = forest * (1 - 0.35 * fade)
save_jpg(forest, 'backgrounds/moss_forest.jpg')

# 2장 달꽃이 피는 호수: 시트 B 가운데 그림
lake = B[0:1024, 515:1022].copy()
WATER = [(60, 150, 450, 200), (0, 300, 40, 800)]
lake = board_wipe(lake, (0, 840, 507, 1024), 22, darken=0.1, seed=22, texture=WATER)
lake = board_wipe(lake, (40, 196, 480, 880), 22, darken=0.15, seed=21, texture=WATER)
lh = lake.shape[0]
fade = np.clip((np.arange(lh) - lh * 0.74) / (lh * 0.26), 0, 1)[:, None, None]
lake = lake * (1 - 0.35 * fade)
save_jpg(lake, 'backgrounds/moon_lake.jpg')

# 오두막 내부: 시트 A 왼쪽 그림 (등불·책장·창문·하프·악보)
cabin = A[0:1024, 0:505]
save_jpg(cabin, 'cabin/cabin_interior.jpg', quality=88)

# 타이틀: 별빛 강 위의 나뭇잎 배 오두막이 보이는 그림
save_jpg(G, 'backgrounds/title.jpg', quality=86)

# 물결·바닥 질감 (물 칸)
water = F[1290:1420, 330:620]
save_jpg(water, 'environments/stream_water.jpg')

print('done')

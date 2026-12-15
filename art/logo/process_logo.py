"""ChatGPT 로고(흰 배경 또는 투명)를 게임용 투명 PNG로 다듬는다.
사용: python3 art/logo/process_logo.py <원본 그림> [출력=public/assets/ui/logo.png]
- 가장자리에서 이어진 흰 배경과, 글자 속 막힌 흰 구멍을 지운다
- 경계의 흰 번짐을 걷어 내 어두운 밤하늘 위에서 흰 테가 보이지 않게 한다
- 부제처럼 밝은 글자는 어두운 그림자를 살짝 깔아 밤하늘에서도 읽히게 한다
- 남는 여백을 잘라 가로 1100으로 줄인다
"""
import sys
import numpy as np
from PIL import Image, ImageFilter
from scipy import ndimage

src = sys.argv[1]
out = sys.argv[2] if len(sys.argv) > 2 else 'public/assets/ui/logo.png'
im = Image.open(src).convert('RGBA')
a = np.asarray(im).astype(np.float32)
rgb, alpha0 = a[..., :3], a[..., 3] / 255
d = (255 - rgb).max(axis=2)            # 흰색에서 얼마나 먼가
sat = rgb.max(axis=2) - rgb.min(axis=2)

already = (alpha0 < 0.05).mean() > 0.2   # 이미 투명 배경이면 흰색 지우기를 건너뛴다 (밝은 글자를 지우지 않게)
near = (d < 34) & (sat < 30) & (not already)
lab, _ = ndimage.label(near)
edge = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))) - {0}
bg = np.isin(lab, list(edge))
if not already:
    bg |= (d < 14) & (sat < 14)        # 글자 속 막힌 흰 구멍
bg |= alpha0 < 0.05

# 경계 몇 픽셀만 부드럽게: 흰색과 섞인 정도로 투명도를 정하고 흰 번짐을 걷어 낸다
dist = ndimage.distance_transform_edt(~bg)
band = (dist > 0) & (dist <= 3) & (not already)
alpha = np.where(bg, 0.0, 1.0)
soft = np.clip(d / 110, 0, 1)
alpha = np.where(band, np.minimum(alpha, np.maximum(soft, (dist - 1) / 2.5)), alpha)
alpha = np.clip(alpha, 0, 1) * alpha0
safe = np.maximum(alpha, 1e-3)[..., None]
clean = np.clip((rgb - (1 - alpha[..., None]) * 255) / safe, 0, 255)
rgb = np.where(band[..., None], clean, rgb)

res = Image.fromarray(np.dstack([rgb, alpha * 255]).astype(np.uint8), 'RGBA')

# 밝은 글자(부제 등) 뒤에 옅은 어두운 그림자
lum = rgb.mean(axis=2)
light = (alpha > 0.5) & (lum > 150)
sh = Image.fromarray((light * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(5)).filter(ImageFilter.GaussianBlur(7))
sha = (np.asarray(sh).astype(np.float32) / 255) * 0.55
shadow = Image.fromarray(np.dstack([np.full_like(lum, 12), np.full_like(lum, 16), np.full_like(lum, 30), sha * 255]).astype(np.uint8), 'RGBA')
shadow.alpha_composite(res)
res = shadow

bbox = res.getchannel('A').point(lambda v: 255 if v > 8 else 0).getbbox()
x1, y1, x2, y2 = bbox
pad = 10
res = res.crop((max(0, x1 - pad), max(0, y1 - pad), min(res.width, x2 + pad), min(res.height, y2 + pad)))
w = 1100
res = res.resize((w, round(res.height * w / res.width)), Image.LANCZOS)
res.save(out, optimize=True)
print(out, res.size)

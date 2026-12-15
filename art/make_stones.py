"""돌판 질감(임시 그림) 만들기: 참고 그림의 '이끼 낀 베이지 석회암 + 모서리의 덩굴 조각' 느낌을 코드로 그린다.
홈(빛의 길)은 그리지 않는다 — 홈과 빛은 게임 코드가 정확한 자리에 새긴다.
실행: python3 art/make_stones.py  →  public/assets/tiles/stone_1..4.png (256×256, 투명 배경)
최종 그림(ChatGPT 등으로 만든 것)이 생기면 같은 이름으로 덮어쓰면 된다.
"""
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy.ndimage import gaussian_filter

OUT = Path(__file__).resolve().parent.parent / 'public' / 'assets' / 'tiles'
S = 256
R = 0.15 * S


def noise(rng, scales, weights):
    acc = np.zeros((S, S))
    for sc, w in zip(scales, weights):
        f = gaussian_filter(rng.standard_normal((S, S)), sc, mode='wrap')
        f /= f.std() + 1e-9
        acc += f * w
    return acc / sum(weights)


def rounded_mask(inset=0.0):
    yy, xx = np.mgrid[0:S, 0:S] + 0.5
    m = inset
    cx = np.clip(xx, R + m, S - R - m)
    cy = np.clip(yy, R + m, S - R - m)
    d = np.hypot(xx - cx, yy - cy)
    return np.clip(R - d + 0.5, 0, 1)


def stone(seed):
    rng = np.random.default_rng(seed)
    alpha = rounded_mask()
    # 거리: 가장자리에서 얼마나 안쪽인가 (경사면·이끼 위치에 쓴다)
    inner = gaussian_filter(alpha, 10)
    # 기본 돌 색: 따뜻한 베이지 회색, 얼룩덜룩하게
    n1 = noise(rng, [1.2, 3, 8, 24], [0.3, 0.5, 0.8, 1.0])
    n2 = noise(rng, [2, 6, 18], [0.4, 0.7, 1.0])
    light_c = np.array([214, 204, 182], float)
    dark_c = np.array([168, 160, 146], float)
    cool_c = np.array([150, 152, 160], float)
    t = np.clip(0.5 + n1 * 0.28, 0, 1)[..., None]
    rgb = dark_c * (1 - t) + light_c * t
    cool = np.clip(n2 * 0.3 - 0.1, 0, 0.3)[..., None]
    rgb = rgb * (1 - cool) + cool_c * cool
    # 잔 알갱이
    grain = rng.standard_normal((S, S)) * 5
    rgb += grain[..., None]
    # 경사면 명암: 왼쪽 위에서 오는 빛
    hgt = gaussian_filter(alpha, 5) + n1 * 0.02
    gy, gx = np.gradient(hgt)
    shade = (-gx * 0.7 - gy * 0.7) * 1500
    rgb += np.clip(shade, -80, 60)[..., None]
    # 가장자리로 갈수록 살짝 어둡게
    rgb *= (0.82 + 0.18 * np.clip(inner * 1.6 - 0.3, 0, 1))[..., None]
    # 실금
    img = Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8))
    d = ImageDraw.Draw(img, 'RGBA')
    for _ in range(rng.integers(1, 4)):
        x, y = rng.uniform(20, S - 20, 2)
        ang = rng.uniform(0, np.pi * 2)
        pts = [(x, y)]
        for _ in range(rng.integers(4, 9)):
            ang += rng.normal(0, 0.5)
            x += np.cos(ang) * 9; y += np.sin(ang) * 9
            pts.append((x, y))
        d.line(pts, fill=(70, 60, 50, 70), width=1)
        d.line([(px + 1, py + 1) for px, py in pts], fill=(240, 232, 214, 50), width=1)
    # 모서리의 덩굴 조각: 귀퉁이를 감싸는 곡선 줄기와 잎 (길이 지나지 않는 자리)
    def bez(p0, p1, p2, u):
        return ((1 - u) ** 2 * p0[0] + 2 * (1 - u) * u * p1[0] + u * u * p2[0],
                (1 - u) ** 2 * p0[1] + 2 * (1 - u) * u * p1[1] + u * u * p2[1])
    corners = rng.permutation(4)[: rng.integers(2, 5)]
    for k in corners:
        fx, fy = (k % 2) == 1, k >= 2
        def P(px, py):
            return (S - px if fx else px, S - py if fy else py)
        a = rng.uniform(0.3, 0.37) * S
        p0, p1, p2 = (0.07 * S, a), (0.07 * S, 0.07 * S), (a, 0.07 * S)
        stem = [P(*bez(p0, p1, p2, u)) for u in np.linspace(0, 1, 18)]
        for off, col in ((1.0, (252, 246, 230, 110)), (0, (96, 82, 64, 120))):
            d.line([(x + off, y + off) for x, y in stem], fill=col, width=3, joint="curve")
        # 안쪽으로 말린 덩굴손
        cx0, cy0 = P(0.2 * S, 0.2 * S)
        d.arc([cx0 - 9, cy0 - 9, cx0 + 9, cy0 + 9], 0, 300, fill=(96, 82, 64, 90), width=1)
        for j, u in enumerate((0.2, 0.42, 0.62, 0.84)):
            bx, by = bez(p0, p1, p2, u)
            side = 1 if j % 2 else -1
            nx, ny = (bx - 0.2 * S) * 0.18 * side, (by - 0.2 * S) * 0.18 * side
            lx, ly = P(bx + 6 + nx, by + 6 + ny)
            bx, by = P(bx, by)
            ang = np.arctan2(ly - by, lx - bx)
            r1, r2 = 9, 3.6
            leaf = []
            for q in np.linspace(0, np.pi * 2, 13)[:-1]:
                rr = r1 * abs(np.cos(q / 2)) ** 0.6 * (1 if np.cos(q) > 0 else 0.35) + 0.01
                w = r2 * np.sin(q)
                leaf.append((bx + np.cos(ang) * (rr * np.cos(q) + r1 * 0.5) - np.sin(ang) * w,
                             by + np.sin(ang) * (rr * np.cos(q) + r1 * 0.5) + np.cos(ang) * w))
            d.polygon(leaf, fill=(150, 138, 116, 45), outline=(96, 82, 64, 110))
            d.line([(x + 1, y + 1) for x, y in leaf[:4]], fill=(252, 246, 230, 70), width=1)
    rgb = np.asarray(img).astype(float)
    # 이끼: 가장자리와 귀퉁이에 무리 지어
    edge = np.clip(1 - inner * 1.35, 0, 1)
    mn = noise(rng, [2, 5, 12], [0.5, 0.8, 1.0])
    yy = np.mgrid[0:S, 0:S][0] / S
    top = np.clip(1.2 - yy * 1.6, 0.25, 1)
    moss_amt = np.clip((mn * 0.35 + edge * 3.4 * top - 0.6), 0, 1) ** 0.8 * alpha
    mc = noise(rng, [1, 3], [1, 1])
    moss_col = np.stack([108 + mc * 14, 132 + mc * 16, 68 + mc * 10], -1)
    rgb = rgb * (1 - moss_amt[..., None] * 0.9) + moss_col * (moss_amt[..., None] * 0.9)
    # 이끼 위 밝은 알갱이
    sp = (rng.random((S, S)) < 0.02) & (moss_amt > 0.4)
    rgb[sp] = [176, 190, 112]
    out = np.dstack([np.clip(rgb, 0, 255), alpha * 255]).astype(np.uint8)
    return Image.fromarray(out, 'RGBA').filter(ImageFilter.SMOOTH)


if __name__ == '__main__':
    OUT.mkdir(parents=True, exist_ok=True)
    for k in range(4):
        stone(11 + k * 7).save(OUT / f'stone_{k + 1}.png')
    print('ok')

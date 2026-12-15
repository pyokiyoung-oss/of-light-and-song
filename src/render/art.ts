// 회화풍 렌더러: 그림 에셋 위에 돌판 홈·빛·장치를 층층이 얹는다.
// 층: 배경 그림 → 안개·물결·반딧불 → 돌판(질감+새긴 홈) → 빛 층 → 장치·꽃 → 포롱 → UI
// 원칙: 세계는 저채도, 마법의 빛만 선명하게. 네온·강한 블룸·섬광 금지.
import { E, N, S, W } from '../core/types';
import { img, LOGO_FILE, type AssetName } from './assets';

export type Ctx = CanvasRenderingContext2D;
export type RGB = [number, number, number];

export interface Region {
  name: string;
  ready: boolean;
  background?: string;
  light: RGB;
  lightCore: RGB;
  unlit?: RGB;
  target?: { bud: string; bloom: string };
  bloomFlowers?: string[];
  fog?: RGB;
  water?: [number, number, number, number][];
  glows?: [number, number, number][];
  firefly?: RGB;
  sway?: { sprite: string; x: number; y: number; w: number; flip: boolean }[];
  /** 지역 환경 연출 (regions.json 설명 참고) */
  ambient?: string[];
}

export const ease = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
export const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
export const rgba = (c: RGB, a: number) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

export function hash(n: number): number {
  let x = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b);
  x ^= x >>> 13; x = Math.imul(x, 0xc2b2ae35); x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

function canvas(w: number, h: number): [HTMLCanvasElement, Ctx] {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h));
  return [c, c.getContext('2d')!];
}

export function roundRectPath(ctx: Ctx | Path2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** 그림을 화면에 꽉 차게(넘치는 쪽은 잘라) 놓을 때의 배치 */
export function cover(iw: number, ih: number, w: number, h: number, anchorY = 0.5) {
  const s = Math.max(w / iw, h / ih);
  const dw = iw * s, dh = ih * s;
  return { s, x: (w - dw) / 2, y: (h - dh) * anchorY, w: dw, h: dh };
}

// ---------------------------------------------------------------- 길 모양

const DIR_PT: Record<number, [number, number]> = { [N]: [0.5, 0], [E]: [1, 0.5], [S]: [0.5, 1], [W]: [0, 0.5] };
const ADJ_CORNER: Record<string, [number, number, number, number]> = {
  // 곡선: [모서리 x, y, 시작각, 끝각]
  [N | E]: [1, 0, Math.PI, Math.PI / 2],
  [E | S]: [1, 1, -Math.PI / 2, -Math.PI],
  [S | W]: [0, 1, 0, -Math.PI / 2],
  [W | N]: [0, 0, Math.PI / 2, 0],
};

/** 칸 안(0~s)의 길 중심선. 곡선은 모서리를 중심으로 한 사분원 → 이웃 돌판과 정확히 이어진다 */
export function pathFor(mask: number, s: number): Path2D {
  const p = new Path2D();
  const bits = [N, E, S, W].filter((d) => mask & d);
  if (bits.length === 2 && ADJ_CORNER[mask]) {
    const [cx, cy, a0, a1] = ADJ_CORNER[mask];
    p.arc(cx * s, cy * s, s / 2, a0, a1, a1 < a0);
    return p;
  }
  for (const d of bits) {
    p.moveTo(s / 2, s / 2);
    p.lineTo(DIR_PT[d][0] * s, DIR_PT[d][1] * s);
  }
  return p;
}

/** 빛 알갱이가 흐를 길: 들어온 쪽 → 나가는 쪽의 점들 (칸 안 0~1 좌표) */
export function flowPoints(mask: number, entry: number, pick: number): [number, number][] {
  const exits = [N, E, S, W].filter((d) => mask & d && d !== entry);
  const a = DIR_PT[entry] ?? [0.5, 0.5];
  if (!exits.length) return [a, [0.5, 0.5]]; // 꽃봉오리처럼 받기만 하는 칸
  const ex = exits[Math.floor(pick * exits.length) % exits.length];
  const b = DIR_PT[ex];
  const both = entry | ex;
  const pts: [number, number][] = [];
  if (ADJ_CORNER[both] && entry !== ex) {
    const [cx, cy] = ADJ_CORNER[both];
    const a0 = Math.atan2(a[1] - cy, a[0] - cx), a1 = Math.atan2(b[1] - cy, b[0] - cx);
    let d = a1 - a0;
    if (d > Math.PI) d -= Math.PI * 2;
    if (d < -Math.PI) d += Math.PI * 2;
    for (let k = 0; k <= 8; k++) { const t = a0 + (d * k) / 8; pts.push([cx + Math.cos(t) * 0.5, cy + Math.sin(t) * 0.5]); }
  } else {
    pts.push(a, [0.5, 0.5], b);
  }
  return pts;
}

export function pointOn(pts: [number, number][], t: number): [number, number] {
  const segs: number[] = [];
  let total = 0;
  for (let k = 1; k < pts.length; k++) { const l = Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]); segs.push(l); total += l; }
  let d = t * total;
  for (let k = 0; k < segs.length; k++) {
    if (d <= segs[k] || k === segs.length - 1) {
      const u = segs[k] ? d / segs[k] : 0;
      return [pts[k][0] + (pts[k + 1][0] - pts[k][0]) * u, pts[k][1] + (pts[k + 1][1] - pts[k][1]) * u];
    }
    d -= segs[k];
  }
  return pts[pts.length - 1];
}

// ---------------------------------------------------------------- 돌판 그림 캐시

const cache = new Map<string, HTMLCanvasElement>();
function cached(key: string, make: () => HTMLCanvasElement): HTMLCanvasElement {
  let c = cache.get(key);
  if (!c) { c = make(); cache.set(key, c); }
  return c;
}
export function clearArtCache() { cache.clear(); }

const STONES: AssetName[] = ['tiles/stone_1.png', 'tiles/stone_2.png', 'tiles/stone_3.png', 'tiles/stone_4.png'];
const R_FRAC = 0.15;

function stoneBase(ctx: Ctx, P: number, variant: number, tone: 'normal' | 'fixed' | 'sunken' | 'rock') {
  const st = img(STONES[variant % STONES.length]);
  ctx.save();
  ctx.beginPath(); roundRectPath(ctx, 0, 0, P, P, P * R_FRAC); ctx.clip();
  if (st) {
    // 같은 돌 그림도 90도씩 돌려 써서 칸마다 다르게 보이게
    ctx.translate(P / 2, P / 2); ctx.rotate((Math.floor(variant / STONES.length) % 4) * Math.PI / 2); ctx.translate(-P / 2, -P / 2);
    ctx.drawImage(st, 0, 0, P, P);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  } else {
    ctx.fillStyle = '#6f7280'; ctx.fillRect(0, 0, P, P);
  }
  // 황혼의 숲: 돌도 푸르스름한 저녁빛 속에 (빛만 선명하게)
  ctx.globalCompositeOperation = 'multiply';
  ctx.fillStyle = 'rgb(176,180,196)'; ctx.fillRect(0, 0, P, P);
  ctx.globalCompositeOperation = 'source-over';
  if (tone === 'fixed') { ctx.fillStyle = 'rgba(28,30,44,0.3)'; ctx.fillRect(0, 0, P, P); }
  if (tone === 'sunken') { ctx.fillStyle = 'rgba(32,46,40,0.5)'; ctx.fillRect(0, 0, P, P); }
  if (tone === 'rock') { ctx.fillStyle = 'rgba(30,30,40,0.25)'; ctx.fillRect(0, 0, P, P); }
  ctx.restore();
}

/** 고정 돌판: 모서리의 엘프 덩굴 문양 */
function cornerGlyphs(ctx: Ctx, P: number) {
  ctx.save();
  ctx.strokeStyle = 'rgba(214,190,130,0.4)'; ctx.lineWidth = Math.max(1, P * 0.016); ctx.lineCap = 'round';
  for (let k = 0; k < 4; k++) {
    ctx.save();
    ctx.translate(P / 2, P / 2); ctx.rotate((k * Math.PI) / 2); ctx.translate(-P / 2, -P / 2);
    ctx.beginPath();
    ctx.moveTo(P * 0.12, P * 0.3);
    ctx.quadraticCurveTo(P * 0.12, P * 0.12, P * 0.3, P * 0.12);
    ctx.moveTo(P * 0.16, P * 0.2);
    ctx.quadraticCurveTo(P * 0.22, P * 0.22, P * 0.2, P * 0.16);
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}

/** 돌판 질감 + 새긴 홈 (회전 전 모양 기준) */
export function tileArt(mask: number, variant: number, P: number, tone: 'normal' | 'fixed' | 'sunken' | 'rock', unlit: RGB): HTMLCanvasElement {
  return cached(`tile|${mask}|${variant}|${P}|${tone}|${unlit}`, () => {
    const [c, ctx] = canvas(P, P);
    stoneBase(ctx, P, variant, tone);
    if (mask) {
      const path = pathFor(mask, P);
      ctx.save();
      ctx.beginPath(); roundRectPath(ctx, 0, 0, P, P, P * R_FRAC); ctx.clip();
      ctx.lineJoin = 'round';
      ctx.lineCap = 'butt';
      // 새긴 홈: 왼쪽 위에서 빛이 오므로 홈 안쪽 위 벽은 그늘, 아래 벽은 밝다
      const [gc, g] = canvas(P, P);
      g.lineJoin = 'round'; g.lineCap = 'butt';
      const gw = P * 0.2;
      g.strokeStyle = 'rgb(54,50,58)'; g.lineWidth = gw; g.stroke(path);
      g.globalCompositeOperation = 'source-atop';
      // 아래·오른쪽 벽: 빛을 받아 밝은 턱
      g.save(); g.translate(P * 0.016, P * 0.022); g.strokeStyle = 'rgb(168,162,160)'; g.lineWidth = gw; g.stroke(path); g.restore();
      // 홈 바닥: 깊게 파인 그늘, 위쪽 벽 그림자가 드리운다
      g.save(); g.translate(P * 0.008, P * 0.011); g.strokeStyle = 'rgb(92,88,98)'; g.lineWidth = gw * 0.76; g.stroke(path); g.restore();
      g.save(); g.translate(P * 0.012, P * 0.016); g.strokeStyle = 'rgb(104,100,110)'; g.lineWidth = gw * 0.44; g.stroke(path); g.restore();
      // 홈 바닥의 옅은 결 (빛이 흐를 자리)
      g.strokeStyle = rgba(unlit, 0.2); g.lineWidth = P * 0.026; g.lineCap = 'round'; g.stroke(path);
      // 홈 둘레를 살짝 눌러 깎은 깊이를 준다
      ctx.save(); ctx.strokeStyle = 'rgba(16,14,20,0.18)'; ctx.lineWidth = gw * 1.16; ctx.lineJoin = 'round'; ctx.stroke(path); ctx.restore();
      ctx.globalAlpha = 0.95;
      ctx.drawImage(gc, 0, 0);
      ctx.globalAlpha = 1;
      // 갈래가 만나는 곳
      const arms = [N, E, S, W].filter((d) => mask & d).length;
      if (arms !== 2) {
        ctx.fillStyle = 'rgba(120,110,96,0.5)';
        ctx.beginPath(); ctx.arc(P / 2, P / 2, P * 0.045, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }
    if (tone === 'fixed') cornerGlyphs(ctx, P);
    return c;
  });
}

/** 빛 층: 길을 따라 번지는 빛 (회전 전 모양 기준). 그때그때 투명도만 바꿔 그린다 */
export function glowArt(mask: number, P: number, light: RGB, core: RGB, width = 1): HTMLCanvasElement {
  return cached(`glow|${mask}|${P}|${light}|${width}`, () => {
    const pad = Math.ceil(P * 0.2);
    const [c, ctx] = canvas(P + pad * 2, P + pad * 2);
    ctx.translate(pad, pad);
    const path = pathFor(mask, P);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.shadowColor = rgba(light, 0.85); ctx.shadowBlur = P * 0.16;
    ctx.strokeStyle = rgba(light, 0.55); ctx.lineWidth = P * 0.15 * width; ctx.stroke(path);
    ctx.shadowBlur = P * 0.05;
    ctx.strokeStyle = rgba(light, 0.95); ctx.lineWidth = P * 0.085 * width; ctx.stroke(path);
    ctx.shadowBlur = 0;
    ctx.strokeStyle = rgba(core, 0.95); ctx.lineWidth = P * 0.035 * width; ctx.stroke(path);
    const arms = [N, E, S, W].filter((d) => mask & d).length;
    if (arms !== 2) {
      ctx.fillStyle = rgba(core, 0.9);
      ctx.beginPath(); ctx.arc(P / 2, P / 2, P * 0.06, 0, Math.PI * 2); ctx.fill();
    }
    return c;
  });
}

/** 돌판 그림자와 고정된 빛 방향(왼쪽 위)의 명암 — 돌판이 돌아도 빛은 그대로 */
export function tileShadow(P: number): HTMLCanvasElement {
  return cached(`shadow|${P}`, () => {
    const pad = Math.ceil(P * 0.15);
    const [c, ctx] = canvas(P + pad * 2, P + pad * 2);
    ctx.translate(pad, pad);
    ctx.shadowColor = 'rgba(6,10,16,0.6)'; ctx.shadowBlur = P * 0.08; ctx.shadowOffsetY = P * 0.05;
    ctx.fillStyle = 'rgba(10,14,20,0.6)';
    ctx.beginPath(); roundRectPath(ctx, P * 0.02, P * 0.02, P * 0.96, P * 0.96, P * R_FRAC); ctx.fill();
    return c;
  });
}

export function tileLighting(P: number): HTMLCanvasElement {
  return cached(`lighting|${P}`, () => {
    const [c, ctx] = canvas(P, P);
    ctx.beginPath(); roundRectPath(ctx, 0, 0, P, P, P * R_FRAC); ctx.clip();
    const g = ctx.createLinearGradient(0, 0, P, P);
    g.addColorStop(0, 'rgba(255,248,232,0.16)');
    g.addColorStop(0.45, 'rgba(255,248,232,0)');
    g.addColorStop(0.7, 'rgba(10,14,30,0)');
    g.addColorStop(1, 'rgba(10,14,30,0.26)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, P, P);
    ctx.strokeStyle = 'rgba(255,250,236,0.14)'; ctx.lineWidth = Math.max(1, P * 0.012);
    ctx.beginPath(); roundRectPath(ctx, P * 0.01, P * 0.01, P * 0.98, P * 0.98, P * R_FRAC); ctx.stroke();
    return c;
  });
}

/** 빛 알갱이 */
export function moteArt(P: number, core: RGB, light: RGB): HTMLCanvasElement {
  return cached(`mote|${P}|${light}`, () => {
    const r = Math.ceil(P * 0.14);
    const [c, ctx] = canvas(r * 2, r * 2);
    const g = ctx.createRadialGradient(r, r, 0, r, r, r);
    g.addColorStop(0, rgba(core, 1)); g.addColorStop(0.3, rgba(light, 0.6)); g.addColorStop(1, rgba(light, 0));
    ctx.fillStyle = g; ctx.fillRect(0, 0, r * 2, r * 2);
    return c;
  });
}

/** 그림을 어둡게 가라앉힌 판 (잠든 열매 등) */
export function dimmed(name: string, amount: number): HTMLCanvasElement | null {
  const im = img(name);
  if (!im) return null;
  return cached(`dim|${name}|${amount}`, () => {
    const [c, ctx] = canvas(im.naturalWidth, im.naturalHeight);
    ctx.drawImage(im, 0, 0);
    ctx.globalCompositeOperation = 'source-atop';
    ctx.fillStyle = `rgba(36,44,60,${amount})`; ctx.fillRect(0, 0, c.width, c.height);
    return c;
  });
}

/** 그림을 한 색으로 물들인 판 (색이 있는 꽃봉오리·꽃). 명암은 남긴다 */
export function tinted(name: string, color: RGB, amount: number): HTMLCanvasElement | null {
  const im = img(name);
  if (!im) return null;
  return cached(`tint|${name}|${color}|${amount}`, () => {
    const [c, ctx] = canvas(im.naturalWidth, im.naturalHeight);
    ctx.drawImage(im, 0, 0);
    ctx.globalCompositeOperation = 'color';
    ctx.globalAlpha = amount;
    ctx.fillStyle = rgba(color, 1); ctx.fillRect(0, 0, c.width, c.height);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'destination-in';
    ctx.drawImage(im, 0, 0);
    return c;
  });
}

/**
 * 빛의 색을 모양으로도 구분하는 작은 문양 (색각 이상 대응, 기획서 5-4).
 * 호박금빛 = 둥근 꽃잎 넷, 장밋빛 = 뾰족한 꽃잎 다섯, 산호빛 = 두 겹 마름모
 */
export function drawColorGlyph(ctx: Ctx, x: number, y: number, r: number, bit: number, fill: RGB, alpha: number) {
  if (alpha <= 0.01 || bit < 2) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.globalAlpha = alpha;
  ctx.fillStyle = rgba(fill, 1);
  ctx.strokeStyle = 'rgba(30,24,30,0.45)';
  ctx.lineWidth = Math.max(0.8, r * 0.18);
  const p = new Path2D();
  if (bit === 2) {
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2 + Math.PI / 4;
      p.moveTo(Math.cos(a) * r * 0.5 + r * 0.42, Math.sin(a) * r * 0.5);
      p.arc(Math.cos(a) * r * 0.5, Math.sin(a) * r * 0.5, r * 0.42, 0, Math.PI * 2);
    }
  } else if (bit === 4) {
    for (let k = 0; k < 10; k++) {
      const a = (k * Math.PI) / 5 - Math.PI / 2;
      const rr = k % 2 ? r * 0.42 : r;
      if (k) p.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); else p.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    p.closePath();
  } else {
    p.moveTo(0, -r); p.lineTo(r * 0.75, 0); p.lineTo(0, r); p.lineTo(-r * 0.75, 0); p.closePath();
    p.moveTo(0, -r * 0.45); p.lineTo(-r * 0.34, 0); p.lineTo(0, r * 0.45); p.lineTo(r * 0.34, 0); p.closePath();
  }
  ctx.stroke(p);
  ctx.fill(p, 'evenodd');
  ctx.restore();
}

/** 광원 돌: 빛을 품은 엘프 잎 문양 */
export function sourceGlyph(P: number, light: RGB, core: RGB): HTMLCanvasElement {
  return cached(`srcglyph|${P}|${light}`, () => {
    const [c, ctx] = canvas(P, P);
    const s = P;
    const leaf = new Path2D();
    leaf.moveTo(s * 0.5, s * 0.2);
    leaf.bezierCurveTo(s * 0.74, s * 0.34, s * 0.7, s * 0.62, s * 0.5, s * 0.78);
    leaf.bezierCurveTo(s * 0.3, s * 0.62, s * 0.26, s * 0.34, s * 0.5, s * 0.2);
    leaf.moveTo(s * 0.5, s * 0.3); leaf.lineTo(s * 0.5, s * 0.86);
    for (const k of [0.42, 0.54, 0.66]) {
      leaf.moveTo(s * 0.5, s * k); leaf.quadraticCurveTo(s * 0.58, s * (k - 0.03), s * 0.62, s * (k - 0.08));
      leaf.moveTo(s * 0.5, s * k); leaf.quadraticCurveTo(s * 0.42, s * (k - 0.03), s * 0.38, s * (k - 0.08));
    }
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.shadowColor = rgba(light, 0.9); ctx.shadowBlur = s * 0.12;
    ctx.strokeStyle = rgba(light, 0.9); ctx.lineWidth = s * 0.05; ctx.stroke(leaf);
    ctx.shadowBlur = 0; ctx.strokeStyle = rgba(core, 0.95); ctx.lineWidth = s * 0.02; ctx.stroke(leaf);
    return c;
  });
}

// ---------------------------------------------------------------- 덩굴 (손으로 그린 줄기와 잎)

export function drawVinePath(ctx: Ctx, x: number, y: number, s: number, mask: number, grow: number, seed: number) {
  if (grow <= 0) return;
  const g = ease(grow);
  ctx.save();
  ctx.translate(x, y);
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const arms = [N, E, S, W].filter((d) => mask & d);
  const wob = (hash(seed) - 0.5) * s * 0.12;
  const armPath = (d: number) => {
    const p = new Path2D();
    const [ex, ey] = DIR_PT[d];
    p.moveTo(s / 2, s / 2);
    const nx = (ey - 0.5) * wob * 2, ny = (ex - 0.5) * wob * 2;
    p.quadraticCurveTo(s * (0.5 + (ex - 0.5) * 0.5) + nx, s * (0.5 + (ey - 0.5) * 0.5) + ny, s * (0.5 + (ex - 0.5) * g), s * (0.5 + (ey - 0.5) * g));
    return p;
  };
  for (const d of arms) {
    const p = armPath(d);
    ctx.strokeStyle = '#2f4a2c'; ctx.lineWidth = s * 0.17; ctx.stroke(p);
    ctx.strokeStyle = '#5e7f46'; ctx.lineWidth = s * 0.12; ctx.stroke(p);
    ctx.strokeStyle = 'rgba(176,206,120,0.7)'; ctx.lineWidth = s * 0.035; ctx.stroke(p);
  }
  // 잎
  arms.forEach((d, k) => {
    const [ex, ey] = DIR_PT[d];
    const t = 0.55 * g;
    const lx = s * (0.5 + (ex - 0.5) * t * 2 * 0.6), ly = s * (0.5 + (ey - 0.5) * t * 2 * 0.6);
    const ang = Math.atan2(ey - 0.5, ex - 0.5) + (k % 2 ? 1 : -1) * 1.1;
    leafShape(ctx, lx, ly, s * 0.17 * g, ang);
  });
  ctx.restore();
}

export function leafShape(ctx: Ctx, x: number, y: number, len: number, ang: number) {
  ctx.save();
  ctx.translate(x, y); ctx.rotate(ang);
  const g = ctx.createLinearGradient(0, -len * 0.3, 0, len * 0.3);
  g.addColorStop(0, '#a9c779'); g.addColorStop(1, '#5d8044');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(len * 0.5, -len * 0.38, len, 0);
  ctx.quadraticCurveTo(len * 0.5, len * 0.38, 0, 0);
  ctx.fill();
  ctx.strokeStyle = 'rgba(46,70,40,0.6)'; ctx.lineWidth = Math.max(0.7, len * 0.05);
  ctx.beginPath(); ctx.moveTo(len * 0.05, 0); ctx.lineTo(len * 0.9, 0); ctx.stroke();
  ctx.restore();
}

// ---------------------------------------------------------------- 그림 한 장 그리기 도우미

/** 그림을 가운데 (cx, cy)에 가로 w 크기로 */
export function sprite(ctx: Ctx, name: string, cx: number, cy: number, w: number, alpha = 1, rot = 0, anchorY = 0.5): boolean {
  const im = img(name);
  if (!im) return false;
  const h = (w * im.naturalHeight) / im.naturalWidth;
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.translate(cx, cy);
  if (rot) ctx.rotate(rot);
  ctx.drawImage(im, -w / 2, -h * anchorY, w, h);
  ctx.restore();
  return true;
}

export function canvasSprite(ctx: Ctx, c: HTMLCanvasElement | null, cx: number, cy: number, w: number, alpha = 1) {
  if (!c) return;
  const h = (w * c.height) / c.width;
  ctx.save(); ctx.globalAlpha *= alpha; ctx.drawImage(c, cx - w / 2, cy - h / 2, w, h); ctx.restore();
}

// ---------------------------------------------------------------- 환경: 안개·반딧불·물결·빛

let fogTex: HTMLCanvasElement | null = null;
function fogTexture(): HTMLCanvasElement {
  if (fogTex) return fogTex;
  const [c, ctx] = canvas(512, 256);
  for (let i = 0; i < 46; i++) {
    const x = hash(i * 3 + 1) * 512, y = 40 + hash(i * 7 + 2) * 176, r = 30 + hash(i * 11) * 70;
    for (const dx of [-512, 0, 512]) {
      const g = ctx.createRadialGradient(x + dx, y, 0, x + dx, y, r);
      g.addColorStop(0, 'rgba(255,255,255,0.22)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g; ctx.fillRect(x + dx - r, y - r, r * 2, r * 2);
    }
  }
  // 위아래 가장자리를 부드럽게 지운다 (안개 띠 경계선이 보이지 않게)
  ctx.globalCompositeOperation = 'destination-in';
  const fade = ctx.createLinearGradient(0, 0, 0, 256);
  fade.addColorStop(0, 'rgba(0,0,0,0)'); fade.addColorStop(0.3, 'rgba(0,0,0,1)');
  fade.addColorStop(0.7, 'rgba(0,0,0,1)'); fade.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = fade; ctx.fillRect(0, 0, 512, 256);
  ctx.globalCompositeOperation = 'source-over';
  return (fogTex = c);
}

/** 아주 느리게 흐르는 안개 띠 */
export function drawFog(ctx: Ctx, w: number, y: number, h: number, time: number, color: RGB, alpha: number) {
  const tex = fogTexture();
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.globalCompositeOperation = 'screen';
  const tw = w * 1.6;
  for (let layer = 0; layer < 2; layer++) {
    const off = ((time * (6 + layer * 4)) % tw + tw) % tw;
    for (const k of [-1, 0, 1]) ctx.drawImage(tex, k * tw + off - (layer ? tw * 0.3 : 0), y + layer * h * 0.25, tw, h);
  }
  ctx.restore();
  // 안개 색으로 살짝 물들인다
  ctx.save();
  ctx.globalAlpha = alpha * 0.25;
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, rgba(color, 0)); g.addColorStop(0.5, rgba(color, 0.35)); g.addColorStop(1, rgba(color, 0));
  ctx.fillStyle = g; ctx.fillRect(0, y, w, h);
  ctx.restore();
}

export function drawFireflies(ctx: Ctx, w: number, top: number, h: number, time: number, count: number, color: RGB) {
  for (let i = 0; i < count; i++) {
    const sx = hash(i * 31 + 2), sy = hash(i * 17 + 9);
    const x = ((sx * w + Math.sin(time * 0.11 + i) * 26 + time * 4 * (hash(i) - 0.5)) % w + w) % w;
    const y = top + h * sy + Math.sin(time * 0.17 + i * 2) * 16;
    // 가끔 나타났다 사라진다
    const a = 0.5 * Math.max(0, Math.sin(time * 0.35 + i * 1.7)) ** 3;
    if (a < 0.02) continue;
    const r = 6 + hash(i * 5) * 5;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, rgba(color, a)); g.addColorStop(0.25, rgba(color, a * 0.5)); g.addColorStop(1, rgba(color, 0));
    ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
}

/** 물 위를 천천히 지나가는 빛 결 */
export function drawWaterShimmer(ctx: Ctx, x: number, y: number, w: number, h: number, time: number, seed: number) {
  ctx.save();
  ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
  ctx.globalCompositeOperation = 'screen';
  ctx.lineCap = 'round';
  for (let k = 0; k < 14; k++) {
    const ly = y + h * hash(seed * 31 + k);
    const len = w * (0.06 + hash(seed + k * 7) * 0.1);
    const speed = 8 + hash(seed * 3 + k) * 10;
    const lx = x + (((hash(k * 13 + seed) * w + time * speed) % (w + len)) - len);
    const a = 0.1 + 0.1 * Math.sin(time * 0.9 + k);
    ctx.strokeStyle = `rgba(210,226,240,${a})`;
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(lx, ly); ctx.lineTo(lx + len, ly); ctx.stroke();
  }
  ctx.restore();
}

/** 등불처럼 은은하게 흔들리는 빛 */
export function drawFlicker(ctx: Ctx, x: number, y: number, r: number, time: number, seed: number, color: RGB = [255, 214, 150], strength = 1) {
  const f = 0.75 + 0.12 * Math.sin(time * 2.1 + seed) + 0.08 * Math.sin(time * 5.3 + seed * 2) + 0.05 * Math.sin(time * 9.7 + seed);
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, rgba(color, 0.32 * f * strength)); g.addColorStop(0.4, rgba(color, 0.12 * f * strength)); g.addColorStop(1, rgba(color, 0));
  ctx.save(); ctx.globalCompositeOperation = 'screen';
  ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2);
  ctx.restore();
}

// ---------------------------------------------------------------- UI

/** ui.parchment: 양피지 악보 띠 (양 끝 말린 부분은 그대로, 가운데만 늘린다) */
export function drawParchment(ctx: Ctx, x: number, y: number, w: number, h: number) {
  const im = img('ui/parchment.png');
  if (!im) {
    ctx.fillStyle = 'rgba(222,212,184,0.92)'; ctx.beginPath(); roundRectPath(ctx, x, y, w, h, h * 0.2); ctx.fill();
    return;
  }
  const iw = im.naturalWidth, ih = im.naturalHeight;
  const capS = iw * 0.16;
  const capD = (capS * h) / ih;
  ctx.drawImage(im, 0, 0, capS, ih, x, y, capD, h);
  ctx.drawImage(im, capS, 0, iw - capS * 2, ih, x + capD, y, w - capD * 2, h);
  ctx.drawImage(im, iw - capS, 0, capS, ih, x + w - capD, y, capD, h);
}

/** 먹으로 그린 음표 (filled 0~1: 채워지면 금빛이 번진다) */
export function drawInkNote(ctx: Ctx, cx: number, cy: number, r: number, filled: number, rest: boolean, light: RGB, time: number) {
  if (filled <= 0) {
    // 아직 만나지 않은 여행지: 아주 옅은 자리
    ctx.save();
    ctx.strokeStyle = 'rgba(110,86,56,0.28)'; ctx.setLineDash([2, 3]); ctx.lineWidth = 1;
    ctx.beginPath(); ctx.ellipse(cx, cy, r * 1.05, r * 0.78, -0.35, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
    return;
  }
  const a = ease(filled);
  ctx.save();
  ctx.globalAlpha = a;
  const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, r * 3.2);
  const pulse = 0.85 + 0.15 * Math.sin(time * 1.3 + cx);
  glow.addColorStop(0, rgba(light, 0.4 * pulse)); glow.addColorStop(1, rgba(light, 0));
  ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(cx, cy, r * 3.2, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#5a3f22'; ctx.strokeStyle = '#5a3f22';
  if (rest) {
    ctx.lineWidth = r * 0.45; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(cx - r * 0.4, cy - r * 1.6); ctx.lineTo(cx + r * 0.35, cy - r * 0.6); ctx.lineTo(cx - r * 0.3, cy + r * 0.2); ctx.lineTo(cx + r * 0.4, cy + r * 1.2); ctx.stroke();
  } else {
    ctx.beginPath(); ctx.ellipse(cx, cy, r * 1.1, r * 0.8, -0.4, 0, Math.PI * 2); ctx.fill();
    ctx.lineWidth = Math.max(1.3, r * 0.22);
    ctx.beginPath(); ctx.moveTo(cx + r * 0.95, cy - r * 0.2); ctx.quadraticCurveTo(cx + r * 1.05, cy - r * 1.8, cx + r * 0.95, cy - r * 2.8); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx + r * 0.95, cy - r * 2.8); ctx.quadraticCurveTo(cx + r * 2.0, cy - r * 2.2, cx + r * 1.6, cy - r * 1.3); ctx.stroke();
    // 음표 옆 금빛 테두리
    ctx.strokeStyle = rgba(light, 0.8); ctx.lineWidth = 1;
    ctx.beginPath(); ctx.ellipse(cx, cy, r * 1.1, r * 0.8, -0.4, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.restore();
}

/** 또 하나의 선율을 이룬 음표 옆에 피는 작은 꽃 (기획서 5-2) */
export function drawNoteFlower(ctx: Ctx, cx: number, cy: number, r: number, a: number) {
  if (a <= 0) return;
  sprite(ctx, 'devices/flower_white.png', cx - r * 1.7, cy + r * 0.6, r * 2.4, ease(a));
}

/** 빛 한 점 (음표가 악보로 흘러갈 때) */
export function drawMote(ctx: Ctx, x: number, y: number, r: number, a: number, light: RGB, core: RGB) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, rgba(core, a)); g.addColorStop(0.35, rgba(light, a * 0.6)); g.addColorStop(1, rgba(light, 0));
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
}

/** 화면 글씨: 손글씨 느낌의 명조 + 은은한 그림자 */
export const SERIF = '"Gowun Batang", "Nanum Myeongjo", "AppleMyungjo", "Noto Serif KR", serif';
export function text(ctx: Ctx, s: string, x: number, y: number, px: number, color: string, opts: { bold?: boolean; align?: CanvasTextAlign; shadow?: number } = {}) {
  ctx.save();
  ctx.font = `${opts.bold ? '700 ' : ''}${px}px ${SERIF}`;
  ctx.textAlign = opts.align ?? 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(8,12,24,0.75)';
  ctx.shadowBlur = opts.shadow ?? px * 0.35;
  ctx.fillStyle = color;
  ctx.fillText(s, x, y);
  ctx.restore();
}

/**
 * 고대 엘프 문양 (3장 숨은 길의 단서). k: 수정 번호.
 * 0 잎 문양(줄기와 두 잎), 1 새싹 별 문양(가는 여섯 갈래와 가운데 동그라미), 2 물결 문양(겹친 두 호와 점)
 */
export function drawRune(ctx: Ctx, x: number, y: number, r: number, k: number, color: RGB, alpha: number) {
  if (alpha <= 0.01) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.globalAlpha = alpha;
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const p = new Path2D();
  const kind = ((k % 3) + 3) % 3;
  if (kind === 0) {
    p.moveTo(0, r); p.lineTo(0, -r);
    p.moveTo(0, r * 0.15); p.quadraticCurveTo(r * 0.75, r * 0.05, r * 0.7, -r * 0.6); p.quadraticCurveTo(r * 0.2, -r * 0.45, 0, r * 0.15);
    p.moveTo(0, -r * 0.2); p.quadraticCurveTo(-r * 0.75, -r * 0.3, -r * 0.7, -r * 0.9); p.quadraticCurveTo(-r * 0.2, -r * 0.8, 0, -r * 0.2);
  } else if (kind === 1) {
    for (let j = 0; j < 6; j++) {
      const a = (j * Math.PI) / 3 - Math.PI / 2;
      const r0 = r * 0.32, r1 = j % 2 ? r * 0.7 : r;
      p.moveTo(Math.cos(a) * r0, Math.sin(a) * r0); p.lineTo(Math.cos(a) * r1, Math.sin(a) * r1);
    }
    p.moveTo(r * 0.2, 0); p.arc(0, 0, r * 0.2, 0, Math.PI * 2);
  } else {
    p.moveTo(-r, r * 0.2); p.quadraticCurveTo(0, -r * 1.1, r, r * 0.2);
    p.moveTo(-r * 0.6, r * 0.55); p.quadraticCurveTo(0, -r * 0.3, r * 0.6, r * 0.55);
    p.moveTo(r * 0.12, r * 0.85); p.arc(0, r * 0.85, r * 0.12, 0, Math.PI * 2);
  }
  ctx.strokeStyle = 'rgba(20,16,30,0.5)'; ctx.lineWidth = Math.max(1.5, r * 0.32); ctx.stroke(p);
  ctx.strokeStyle = rgba(color, 1); ctx.lineWidth = Math.max(1, r * 0.16); ctx.stroke(p);
  ctx.restore();
}

export const LATIN_SERIF = '"Cormorant Garamond", "Cormorant", Georgia, "Times New Roman", serif';

/**
 * 제목 로고: 영어 제목(크게, 금빛 세리프)과 잎 선, 한글 부제(작게).
 * en의 '|'로 나눈 조각 중 홀수 번째(Of·and)는 기울임으로 조금 작게.
 * y: 영어 제목 가운데, a: 투명도, lw: 잎 선이 그려진 정도(0~1), glow: 빛 번짐 배율.
 */
export function drawLogo(ctx: Ctx, en: string, ko: string, cx: number, y: number, W: number, a: number, lw = 1, glow = 1) {
  if (a <= 0.01) return;
  // 로고 그림(ui/logo.png)이 있으면 그림으로: 영어 제목 줄의 가운데가 y에 오게
  const pic = img(LOGO_FILE);
  if (pic) {
    const w = Math.min(W * 0.94, 480), h = (w * pic.naturalHeight) / pic.naturalWidth;
    const top = y - h * 0.42;
    ctx.save();
    ctx.globalAlpha = a;
    ctx.drawImage(pic, cx - w / 2, top, w, h);
    ctx.restore();
    return;
  }
  const parts = en.split('|');
  let fs = Math.round(Math.min(W * 0.115, 52));
  const fontOf = (k: number, px: number) => (k % 2 === 0 ? `italic 500 ${Math.round(px * 0.8)}px ${LATIN_SERIF}` : `600 ${px}px ${LATIN_SERIF}`);
  const measure = (px: number) => {
    let total = 0;
    const ws = parts.map((p, k) => { ctx.font = fontOf(k, px); const m = ctx.measureText(p).width; total += m; return m; });
    return { total, ws };
  };
  let m = measure(fs);
  if (m.total > W * 0.86) { fs = Math.floor(fs * (W * 0.86) / m.total); m = measure(fs); }
  ctx.save();
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  const base = y + fs * 0.32;
  // 아래 가라앉힘 그림자 한 번, 금빛 번짐 한 번
  for (const pass of [0, 1]) {
    let x = cx - m.total / 2;
    ctx.shadowColor = pass === 0 ? `rgba(8,12,24,${0.8 * a})` : `rgba(255,214,150,${0.5 * a})`;
    ctx.shadowBlur = pass === 0 ? fs * 0.4 : fs * 0.55 * glow;
    ctx.fillStyle = pass === 0 ? `rgba(243,228,194,${a})` : `rgba(246,232,200,${a})`;
    parts.forEach((p, k) => { ctx.font = fontOf(k, fs); ctx.fillText(p, x, base); x += m.ws[k]; });
  }
  ctx.restore();
  // 잎 선
  const ly = y + fs * 0.78;
  if (lw > 0.01) {
    const half = W * 0.2 * lw;
    ctx.save();
    ctx.strokeStyle = `rgba(236,204,140,${0.6 * a})`; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(cx - half, ly); ctx.quadraticCurveTo(cx, ly + fs * 0.18, cx + half, ly); ctx.stroke();
    // 가운데 작은 잎 두 장
    ctx.fillStyle = `rgba(236,204,140,${0.7 * a * lw})`;
    const r = fs * 0.12;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(cx + s * r * 0.9, ly + fs * 0.09, r, r * 0.38, s * -0.45, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
  // 한글 부제
  const ks = Math.max(13, Math.round(fs * 0.36));
  ctx.save();
  ctx.font = `700 ${ks}px ${SERIF}`;
  (ctx as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = `${Math.round(ks * 0.35)}px`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.shadowColor = `rgba(8,12,24,${0.8 * a})`; ctx.shadowBlur = ks * 0.5;
  ctx.fillStyle = `rgba(236,224,196,${0.88 * a * Math.max(lw, 0)})`;
  ctx.fillText(ko, cx + ks * 0.17, ly + fs * 0.62);
  ctx.restore();
}

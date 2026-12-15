// 장면 공용 그리기 도구: 종이 패널, 나무 버튼, 편지, 기우는 달. 규칙은 없고 그리기만 한다.
import { SERIF, clamp01, ease, sprite, text, type Ctx } from '../render/art';
import { img } from '../render/assets';

export interface Rect { x: number; y: number; w: number; h: number }

export const inRect = (r: Rect, x: number, y: number) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;

/** 양피지 패널 (악보·등불·기억의 책). a: 나타난 정도 0~1 */
export function drawPaperPanel(ctx: Ctx, r: Rect, a: number) {
  ctx.save();
  ctx.globalAlpha = a;
  ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 24;
  const g = ctx.createLinearGradient(0, r.y, 0, r.y + r.h);
  g.addColorStop(0, '#efe2c4'); g.addColorStop(1, '#dccaa3');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.roundRect(r.x, r.y, r.w, r.h, 18); ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = 'rgba(120,92,56,0.35)'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.roundRect(r.x + 6, r.y + 6, r.w - 12, r.h - 12, 14); ctx.stroke();
  ctx.restore();
}

export const ink = (a: number) => `rgba(74,54,32,${a})`;

/** 패널 안 글씨 (가운데 정렬) */
export function inkText(ctx: Ctx, s: string, x: number, y: number, size: number, a: number, bold = false) {
  ctx.save();
  ctx.font = `${bold ? '700 ' : ''}${size}px ${SERIF}`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = ink(0.9 * a);
  ctx.fillText(s, x, y);
  ctx.restore();
}

/**
 * 버튼 (높이 52px 이상). kind: primary 이끼빛, plain 옅은 종이빛, glass 어두운 화면 위.
 * pressed: 누른 뒤 0.25초 살짝 눌림.
 */
export function drawButton(ctx: Ctx, r: Rect, label: string, kind: 'primary' | 'plain' | 'glass' | 'chosen', a: number, pressed = 0) {
  const sc = 1 - pressed * 0.04;
  const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
  const w = r.w * sc, h = r.h * sc;
  ctx.save();
  ctx.globalAlpha = a;
  const fill = {
    primary: 'rgba(120,150,96,0.9)',
    plain: 'rgba(120,96,64,0.16)',
    glass: 'rgba(30,34,44,0.55)',
    chosen: 'rgba(196,166,104,0.85)',
  }[kind];
  ctx.fillStyle = fill;
  ctx.beginPath(); ctx.roundRect(cx - w / 2, cy - h / 2, w, h, Math.min(16, h / 2)); ctx.fill();
  if (kind === 'glass') {
    ctx.strokeStyle = 'rgba(240,226,190,0.35)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.roundRect(cx - w / 2, cy - h / 2, w, h, Math.min(16, h / 2)); ctx.stroke();
  }
  // 좁은 버튼에서는 글자가 버튼 밖으로 나가지 않게 줄인다
  let fs = Math.min(15, Math.max(12, r.h * 0.3));
  ctx.font = `${fs}px ${SERIF}`;
  while (fs > 10 && ctx.measureText(label).width > w - 10) { fs -= 0.5; ctx.font = `${fs}px ${SERIF}`; }
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = kind === 'glass' ? 'rgba(248,240,222,0.95)' : kind === 'plain' ? ink(0.85) : 'rgba(28,36,22,1)';
  ctx.fillText(label, cx, cy + 1);
  ctx.restore();
}

/** 글을 너비에 맞춰 줄 나누기 (한국어: 띄어쓰기 단위) */
export function wrapLines(ctx: Ctx, s: string, font: string, maxW: number): string[] {
  ctx.save();
  ctx.font = font;
  const lines: string[] = [''];
  for (const wd of s.split(' ')) {
    const cur = lines[lines.length - 1];
    const tryLine = cur ? `${cur} ${wd}` : wd;
    if (ctx.measureText(tryLine).width > maxW && cur) lines.push(wd);
    else lines[lines.length - 1] = tryLine;
  }
  ctx.restore();
  return lines;
}

/**
 * 라엔의 편지: 편지지 그림 위에 손글씨 명조로. 서명은 오른쪽 아래.
 * 반환: 편지지가 놓인 자리
 */
export function drawLetter(ctx: Ctx, cx: number, cy: number, maxW: number, maxH: number, body: string, sign: string, a: number): Rect {
  const paper = img('ui/letter_paper.png');
  const ratio = paper ? paper.naturalHeight / paper.naturalWidth : 1.5;
  let w = maxW, h = w * ratio;
  if (h > maxH) { h = maxH; w = h / ratio; }
  const r = { x: cx - w / 2, y: cy - h / 2, w, h };
  ctx.save();
  ctx.globalAlpha = a;
  ctx.shadowColor = 'rgba(0,0,0,0.45)'; ctx.shadowBlur = 20; ctx.shadowOffsetY = 4;
  if (paper) ctx.drawImage(paper, r.x, r.y, w, h);
  else { ctx.fillStyle = '#ecdfc2'; ctx.fillRect(r.x, r.y, w, h); }
  ctx.restore();
  const size = Math.round(Math.min(19, w * 0.06));
  const font = `${size}px ${SERIF}`;
  const lines = wrapLines(ctx, body, font, w * 0.66);
  const lh = size * 1.9;
  const top = cy - (lines.length * lh) / 2 - size * 0.6;
  lines.forEach((l, k) => {
    // 한 줄씩 천천히 번져 나온다
    const la = clamp01(a * 1.6 - k * 0.18);
    ctx.save();
    ctx.font = font; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = `rgba(70,48,28,${0.92 * la})`;
    ctx.fillText(l, cx, top + k * lh);
    ctx.restore();
  });
  ctx.save();
  ctx.font = `${Math.round(size * 0.9)}px ${SERIF}`; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
  ctx.fillStyle = `rgba(70,48,28,${0.8 * clamp01(a * 1.6 - lines.length * 0.18)})`;
  ctx.fillText(sign, cx + w * 0.3, top + lines.length * lh + size * 0.6);
  ctx.restore();
  // 라엔의 작은 낙서: 잎사귀 하나
  ctx.save();
  ctx.globalAlpha = 0.55 * a;
  ctx.translate(cx - w * 0.26, top + lines.length * lh + size * 0.7);
  ctx.rotate(-0.5);
  ctx.strokeStyle = 'rgba(90,110,60,0.9)'; ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(size * 0.6, -size * 0.5, size * 1.3, 0); ctx.quadraticCurveTo(size * 0.6, size * 0.5, 0, 0); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-size * 0.3, 0); ctx.lineTo(size * 1.1, 0); ctx.stroke();
  ctx.restore();
  return r;
}

/** 기우는 달: p 0(보름) → 1(거의 그믐). 잠들기 타이머의 남은 시간 */
export function drawWaningMoon(ctx: Ctx, cx: number, cy: number, r: number, p: number, a: number) {
  ctx.save();
  ctx.globalAlpha = a;
  const glow = ctx.createRadialGradient(cx, cy, r * 0.8, cx, cy, r * 2.6);
  glow.addColorStop(0, `rgba(230,226,200,${0.22 * (1 - p * 0.7)})`); glow.addColorStop(1, 'rgba(230,226,200,0)');
  ctx.fillStyle = glow; ctx.fillRect(cx - r * 3, cy - r * 3, r * 6, r * 6);
  // 달 몸통 (오프스크린 없이: 밝은 원 - 그림자 원)
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.closePath();
  ctx.fillStyle = 'rgba(40,44,60,0.9)'; ctx.fill(); // 어두운 쪽
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.clip();
  ctx.fillStyle = 'rgba(236,230,204,0.95)';
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
  // 그림자 원이 오른쪽에서 왼쪽으로 덮어 온다
  const off = r * 2 * (1 - ease(clamp01(p)) * 0.92);
  ctx.fillStyle = 'rgba(40,44,60,0.97)';
  ctx.beginPath(); ctx.arc(cx + off, cy, r * 1.02, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  ctx.restore();
}

/** 작은 안내 글 (밝은 글씨, 그림자) */
export function hintText(ctx: Ctx, s: string, x: number, y: number, a: number, size = 13) {
  if (a <= 0.01) return;
  // 밝은 그림 위에서도 읽히게: 글 뒤에 아주 옅은 어둠을 깐다
  ctx.save();
  ctx.font = `${size}px ${SERIF}`;
  const w = ctx.measureText(s).width * 0.62 + size * 2;
  ctx.translate(x, y); ctx.scale(1, (size * 1.6) / w);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, w);
  g.addColorStop(0, `rgba(10,14,24,${0.4 * a})`); g.addColorStop(1, 'rgba(10,14,24,0)');
  ctx.fillStyle = g; ctx.fillRect(-w, -w, w * 2, w * 2);
  ctx.restore();
  text(ctx, s, x, y, size, `rgba(246,238,220,${0.92 * a})`);
}

/** 등불 그림을 고리에 건다 (흔들림 포함) */
export function hangLantern(ctx: Ctx, name: string, x: number, y: number, w: number, t: number, k: number) {
  const ang = Math.sin(t * 0.9 + k * 1.3) * 0.03;
  sprite(ctx, name, x, y, w, 1, ang, 0.02);
}

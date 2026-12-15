// 지역 배경: 그림 한 장을 화면에 맞춰 깔고(미리 한 번만 그림), 그 위에 살아 있는 환경 연출을 얹는다.
// 물결·안개·반딧불·등불 흔들림·풀꽃 흔들림. '깨어남'(0~1)은 퍼즐 완성 때 풍경이 빛으로 깨어나는 정도.
import { img } from './assets';
import {
  cover, drawFireflies, drawFlicker, drawFog, drawWaterShimmer, rgba, type Ctx, type Region, type RGB,
} from './art';

export class Backdrop {
  private canvas = document.createElement('canvas');
  private fit = { s: 1, x: 0, y: 0, w: 1, h: 1 };
  private w = 1;
  private h = 1;
  private key = '';

  constructor(public region: Region) {}

  setRegion(r: Region) { this.region = r; this.key = ''; }

  /** 화면 크기가 바뀌거나 그림이 준비되면 다시 그린다 */
  prepare(w: number, h: number, dpr: number) {
    const im = this.region.background ? img(this.region.background) : null;
    const key = `${w}x${h}@${dpr}|${this.region.background}|${im ? 1 : 0}`;
    if (key === this.key) return;
    this.key = key;
    this.w = w; this.h = h;
    this.canvas.width = Math.round(w * dpr); this.canvas.height = Math.round(h * dpr);
    const ctx = this.canvas.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!im) {
      // 그림이 아직 없는 지역: 그 지역 빛 색을 머금은 저채도 황혼
      const g = ctx.createLinearGradient(0, 0, 0, h);
      const l = this.region.light;
      g.addColorStop(0, `rgb(${40 + l[0] * 0.1},${48 + l[1] * 0.1},${70 + l[2] * 0.1})`);
      g.addColorStop(1, '#141c22');
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
      this.fit = { s: 1, x: 0, y: 0, w, h };
      return;
    }
    this.fit = cover(im.naturalWidth, im.naturalHeight, w, h, 0.5);
    ctx.drawImage(im, this.fit.x, this.fit.y, this.fit.w, this.fit.h);
  }

  /** 그림 비율 좌표(0~1) → 화면 좌표 */
  at(fx: number, fy: number): [number, number] {
    return [this.fit.x + fx * this.fit.w, this.fit.y + fy * this.fit.h];
  }

  draw(ctx: Ctx, dpr: number, time: number, reduce: boolean, awaken: number) {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.canvas, 0, 0);
    ctx.restore();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const R = this.region;
    const t = reduce ? 0 : time;
    // 물: 천천히 흐르는 빛 결
    (R.water ?? []).forEach(([x0, y0, x1, y1], k) => {
      const [ax, ay] = this.at(x0, y0), [bx, by] = this.at(x1, y1);
      drawWaterShimmer(ctx, ax, ay, bx - ax, by - ay, t, k + 3);
    });
    // 등불·빛 무리
    (R.glows ?? []).forEach(([fx, fy, fr], k) => {
      const [x, y] = this.at(fx, fy);
      drawFlicker(ctx, x, y, fr * this.fit.w * 2.2, t, k * 2.3, [255, 210, 140], 1 + awaken * 0.4);
    });
    // 흔들리는 풀꽃
    (R.sway ?? []).forEach((sw, k) => {
      const im = img(sw.sprite);
      if (!im) return;
      const [x, y] = this.at(sw.x, sw.y);
      const w = sw.w * this.fit.w, h = (w * im.naturalHeight) / im.naturalWidth;
      ctx.save();
      ctx.translate(x + w * 0.3, y + h);
      ctx.rotate(Math.sin(t * 0.7 + k) * 0.025);
      if (sw.flip) ctx.scale(-1, 1);
      ctx.globalAlpha = 0.9;
      ctx.drawImage(im, -w * 0.3, -h, w, h);
      ctx.restore();
    });
    // 지역마다 다른 숨결
    this.ambient(ctx, time, reduce);
    // 안개: 위쪽 풍경과 판 아래쪽에 옅게
    const fog: RGB = R.fog ?? [200, 210, 225];
    drawFog(ctx, this.w, this.h * 0.12, this.h * 0.14, t, fog, 0.32);
    drawFog(ctx, this.w, this.h * 0.7, this.h * 0.12, t * 0.8 + 40, fog, 0.22);
    // 깨어남: 아래쪽부터 지역의 빛이 은은하게 차오른다 (섬광 없이)
    if (awaken > 0) {
      const g = ctx.createLinearGradient(0, this.h, 0, this.h * 0.25);
      g.addColorStop(0, rgba(R.light, 0.2 * awaken));
      g.addColorStop(1, rgba(R.light, 0));
      ctx.save(); ctx.globalCompositeOperation = 'soft-light';
      ctx.fillStyle = g; ctx.fillRect(0, 0, this.w, this.h);
      ctx.restore();
    }
    drawFireflies(ctx, this.w, this.h * 0.05, this.h * 0.9, t, reduce ? 5 : Math.round(14 + awaken * 14), R.firefly ?? R.light);
  }

  private ambient(ctx: Ctx, time: number, reduce: boolean) {
    const R = this.region, W = this.w, H = this.h;
    const has = (k: string) => R.ambient?.includes(k);
    const t = reduce ? 0 : time;
    const hh = (n: number) => { let v = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b); v ^= v >>> 13; v = Math.imul(v, 0xc2b2ae35); v ^= v >>> 16; return (v >>> 0) / 4294967296; };
    // 빛줄기: 위에서 비스듬히 내려오는 옅은 빛 (아주 천천히 숨 쉰다)
    if (has('rays') || has('moonrays')) {
      const col: RGB = has('moonrays') ? [200, 214, 240] : R.light;
      ctx.save(); ctx.globalCompositeOperation = 'screen';
      for (let k = 0; k < 3; k++) {
        const a = (0.05 + 0.025 * Math.sin(t * 0.25 + k * 2.1)) * (has('moonrays') ? 0.9 : 1);
        const x0 = W * (0.12 + 0.3 * k + 0.05 * hh(k + 3)), bw = W * (0.08 + 0.06 * hh(k));
        const g = ctx.createLinearGradient(0, 0, 0, H * 0.75);
        g.addColorStop(0, rgba(col, a)); g.addColorStop(1, rgba(col, 0));
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.moveTo(x0, -10); ctx.lineTo(x0 + bw, -10);
        ctx.lineTo(x0 + bw * 2.6 + W * 0.22, H * 0.75); ctx.lineTo(x0 + W * 0.22, H * 0.75); ctx.closePath(); ctx.fill();
      }
      ctx.restore();
    }
    // 물 위 동그라미 (물방울이 떨어진 듯)
    if (has('ripples') && !reduce) {
      (R.water ?? []).forEach(([x0, y0, x1, y1], k) => {
        const [ax, ay] = this.at(x0, y0), [bx, by] = this.at(x1, y1);
        for (let j = 0; j < 3; j++) {
          const per = 5 + hh(k * 7 + j) * 3, ph = ((time + hh(j * 11 + k) * per) % per) / per;
          const cyc = Math.floor((time + hh(j * 11 + k) * per) / per);
          const rx = ax + (bx - ax) * (0.1 + 0.8 * hh(cyc * 13 + j + k * 5)), ry = ay + (by - ay) * (0.2 + 0.6 * hh(cyc * 17 + j));
          for (let q = 0; q < 2; q++) {
            const p = ph - q * 0.12; if (p <= 0) continue;
            ctx.strokeStyle = `rgba(220,232,244,${0.28 * (1 - p)})`; ctx.lineWidth = 1;
            ctx.beginPath(); ctx.ellipse(rx, ry, W * 0.08 * p, W * 0.022 * p, 0, 0, Math.PI * 2); ctx.stroke();
          }
        }
      });
    }
    // 수정 반짝임: 제자리에서 천천히 켜졌다 꺼지는 네 갈래 별빛 (섬광 없이)
    if (has('sparkle')) {
      for (let k = 0; k < 9; k++) {
        const x = W * hh(k * 19 + 1), y = H * (0.08 + 0.85 * hh(k * 23 + 2));
        const a = reduce ? 0.25 : 0.45 * Math.max(0, Math.sin(time * 0.6 + k * 2.4)) ** 4;
        if (a < 0.02) continue;
        drawStarGlint(ctx, x, y, 7 + hh(k) * 6, a, [236, 220, 255]);
      }
    }
    // 별: 하늘에 아주 작은 별들이 반짝인다
    if (has('stars')) {
      for (let k = 0; k < 26; k++) {
        const x = W * hh(k * 7 + 5), y = H * 0.2 * hh(k * 13 + 9);
        const a = 0.25 + 0.35 * (reduce ? 0.5 : 0.5 + 0.5 * Math.sin(time * (0.5 + hh(k) * 0.8) + k));
        ctx.fillStyle = `rgba(250,244,226,${a})`;
        ctx.beginPath(); ctx.arc(x, y, 0.6 + hh(k * 3) * 0.9, 0, Math.PI * 2); ctx.fill();
      }
      if (!reduce) for (let k = 0; k < 3; k++) drawStarGlint(ctx, W * hh(k * 41 + 7), H * 0.17 * hh(k * 43 + 1), 6, 0.4 * Math.max(0, Math.sin(time * 0.4 + k * 2)) ** 6, [255, 240, 210]);
    }
    // 안개 띠: 계곡을 천천히 가로지르는 두꺼운 안개
    if (has('mistdrift')) drawFogBand(ctx, W, H * 0.45, H * 0.3, t, R.fog ?? [220, 214, 232]);
    if (reduce) return;
    // 떠다니는 것들: 잎·꽃잎·민들레 씨 (몇 개만, 천천히)
    const drift = (kind: 'leaves' | 'petals' | 'seeds', n: number) => {
      for (let k = 0; k < n; k++) {
        const per = 14 + hh(k * 5 + 1) * 10, ph = ((time + hh(k * 9) * per) % per) / per;
        const cyc = Math.floor((time + hh(k * 9) * per) / per);
        const sx = W * hh(cyc * 31 + k * 7);
        let x: number, y: number;
        if (kind === 'seeds') { x = -20 + (W + 40) * ph; y = H * (0.15 + 0.6 * hh(cyc * 7 + k)) - ph * H * 0.12 + Math.sin(time * 0.9 + k) * 10; }
        else { x = sx + Math.sin(time * 0.6 + k * 2) * W * 0.06 + ph * W * 0.15; y = -20 + (H * 0.85) * ph; }
        const a = Math.sin(Math.PI * ph) * 0.75;
        ctx.save(); ctx.translate(x, y); ctx.globalAlpha = a;
        if (kind === 'seeds') {
          ctx.strokeStyle = 'rgba(246,242,230,0.8)'; ctx.lineWidth = 0.7;
          for (let q = 0; q < 7; q++) { const an = (q / 7) * Math.PI * 2 + time * 0.3; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(an) * 4, Math.sin(an) * 4); ctx.stroke(); }
          ctx.fillStyle = 'rgba(250,246,236,0.9)'; ctx.beginPath(); ctx.arc(0, 0, 1, 0, Math.PI * 2); ctx.fill();
        } else {
          ctx.rotate(time * (0.8 + hh(k) * 0.8) + k);
          ctx.scale(1, 0.55 + 0.45 * Math.abs(Math.sin(time * 1.3 + k)));
          ctx.fillStyle = kind === 'leaves' ? `rgba(${150 + hh(k) * 50},${150 + hh(k + 1) * 30},${80},0.85)` : `rgba(246,${214 + hh(k) * 24},${226 + hh(k + 2) * 20},0.85)`;
          const L = kind === 'leaves' ? 6 : 4.5;
          ctx.beginPath(); ctx.moveTo(-L, 0); ctx.quadraticCurveTo(0, -L * 0.6, L, 0); ctx.quadraticCurveTo(0, L * 0.6, -L, 0); ctx.fill();
        }
        ctx.restore();
      }
    };
    if (has('leaves')) drift('leaves', 5);
    if (has('petals')) drift('petals', 6);
    if (has('seeds')) drift('seeds', 7);
  }

  /** 판 앞쪽의 가까운 빛 알갱이: 크고 흐리게, 아주 천천히 (깊이감) */
  drawNear(ctx: Ctx, time: number, reduce: boolean) {
    if (reduce) return;
    const R = this.region, W = this.w, H = this.h;
    const col = R.firefly ?? R.light;
    ctx.save(); ctx.globalCompositeOperation = 'screen';
    for (let k = 0; k < 4; k++) {
      const x = ((W * ((k * 0.29 + 0.1) % 1) + Math.sin(time * 0.05 + k * 1.3) * W * 0.12 + time * 2 * (k % 2 ? 1 : -1)) % (W + 80) + W + 80) % (W + 80) - 40;
      const y = H * (0.25 + 0.55 * ((k * 0.37 + 0.2) % 1)) + Math.sin(time * 0.08 + k) * 30;
      const a = 0.11 * Math.max(0, Math.sin(time * 0.15 + k * 1.9)) ** 2;
      if (a < 0.01) continue;
      const r = 26 + k * 7;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, rgba(col, a)); g.addColorStop(0.5, rgba(col, a * 0.5)); g.addColorStop(1, rgba(col, 0));
      ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    ctx.restore();
  }

  /** 화면 위아래 가장자리를 살짝 어둡게 (글과 버튼이 잘 보이게) */
  vignette(ctx: Ctx, botY: number) {
    const g = ctx.createLinearGradient(0, botY - 30, 0, this.h);
    g.addColorStop(0, 'rgba(8,12,18,0)');
    g.addColorStop(1, 'rgba(8,12,18,0.45)');
    ctx.fillStyle = g; ctx.fillRect(0, botY - 30, this.w, this.h - botY + 30);
    const t = ctx.createLinearGradient(0, 0, 0, this.h * 0.08);
    t.addColorStop(0, 'rgba(8,12,18,0.3)'); t.addColorStop(1, 'rgba(8,12,18,0)');
    ctx.fillStyle = t; ctx.fillRect(0, 0, this.w, this.h * 0.08);
  }
}

/** 네 갈래 별빛 (부드럽게, 섬광 없이) */
function drawStarGlint(ctx: Ctx, x: number, y: number, r: number, a: number, c: RGB) {
  if (a < 0.01) return;
  ctx.save(); ctx.globalCompositeOperation = 'screen';
  const g = ctx.createRadialGradient(x, y, 0, x, y, r * 0.6);
  g.addColorStop(0, rgba(c, a)); g.addColorStop(1, rgba(c, 0));
  ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2);
  ctx.strokeStyle = rgba(c, a * 0.8); ctx.lineWidth = 0.8; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(x - r, y); ctx.lineTo(x + r, y); ctx.moveTo(x, y - r); ctx.lineTo(x, y + r); ctx.stroke();
  ctx.restore();
}

/** 두꺼운 안개 띠: 부드러운 타원 몇 개가 천천히 흘러간다 */
function drawFogBand(ctx: Ctx, W: number, y: number, h: number, t: number, c: RGB) {
  ctx.save(); ctx.globalCompositeOperation = 'screen';
  for (let k = 0; k < 5; k++) {
    const per = W * 1.8;
    const x = ((k * W * 0.45 + t * (5 + k * 1.5)) % per + per) % per - W * 0.4;
    const cy = y + (k % 3) * h * 0.3;
    const rx = W * 0.45, ry = h * 0.35;
    ctx.save(); ctx.translate(x, cy); ctx.scale(1, ry / rx);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
    g.addColorStop(0, rgba(c, 0.09)); g.addColorStop(1, rgba(c, 0));
    ctx.fillStyle = g; ctx.fillRect(-rx, -rx, rx * 2, rx * 2);
    ctx.restore();
  }
  ctx.restore();
}

/** 퍼즐판 바닥: 숲속에 놓인 오래된 돌 제단. 깎은 돌 테두리, 이끼 낀 오목한 안쪽, 모서리의 이끼·덩굴·들꽃.
 *  정적인 그림이라 크기·지역이 바뀔 때만 한 번 그려 둔다. */
const bedCache = new Map<string, HTMLCanvasElement>();
export function drawBoardBed(ctx: Ctx, x: number, y: number, size: number, cell: number, dpr = 1, region?: Region) {
  const inner = cell * 0.1;          // 칸 둘레의 오목한 바닥 여유
  const rim = cell * 0.2;            // 돌 테두리 두께
  const pad = inner + rim;
  const w = size * cell + pad * 2;
  const m = cell * 0.5;              // 그림자·이끼가 넘칠 여백
  const key = `${size}|${Math.round(cell * dpr)}|${region?.name ?? ''}|${!!img('tiles/stone_2.png')}`;
  let c = bedCache.get(key);
  if (!c) {
    c = makeBed(size, cell, dpr, region, inner, rim, w, m);
    if (bedCache.size > 12) bedCache.clear();
    bedCache.set(key, c);
  }
  ctx.drawImage(c, x - pad - m, y - pad - m, w + m * 2, w + m * 2);
}

function makeBed(size: number, cell: number, dpr: number, region: Region | undefined, inner: number, rim: number, w: number, m: number) {
  const c = document.createElement('canvas');
  const W = w + m * 2;
  c.width = c.height = Math.ceil(W * dpr);
  const g = c.getContext('2d')!;
  g.scale(dpr, dpr);
  g.translate(m, m);
  const R = cell * 0.3, rIn = cell * 0.18;
  const h = (n: number) => { let v = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b); v ^= v >>> 13; v = Math.imul(v, 0xc2b2ae35); v ^= v >>> 16; return (v >>> 0) / 4294967296; };

  // 땅에 놓인 그림자
  g.save();
  g.shadowColor = 'rgba(4,8,10,0.6)'; g.shadowBlur = cell * 0.45; g.shadowOffsetY = cell * 0.12;
  g.fillStyle = 'rgba(30,34,36,1)';
  g.beginPath(); g.roundRect(0, 0, w, w, R); g.fill();
  g.restore();

  // 돌 테두리: 돌판 질감을 조각조각 깔고 저녁빛으로 눌러 준다
  g.save();
  g.beginPath(); g.roundRect(0, 0, w, w, R); g.clip();
  const st = [img('tiles/stone_2.png'), img('tiles/stone_3.png'), img('tiles/stone_1.png')].filter(Boolean) as HTMLImageElement[];
  const blk = cell * 1.1;
  if (st.length) {
    for (let yy = -blk / 2, k = 0; yy < w; yy += blk) for (let xx = -blk / 2; xx < w; xx += blk, k++) {
      g.save(); g.translate(xx + blk / 2, yy + blk / 2); g.rotate(Math.floor(h(k) * 4) * Math.PI / 2);
      g.drawImage(st[k % st.length], -blk / 2, -blk / 2, blk, blk); g.restore();
    }
  } else { g.fillStyle = '#74747e'; g.fillRect(0, 0, w, w); }
  g.globalCompositeOperation = 'multiply';
  g.fillStyle = 'rgb(166,164,170)'; g.fillRect(0, 0, w, w);
  g.fillStyle = 'rgba(120,110,86,0.12)'; g.fillRect(0, 0, w, w);
  g.globalCompositeOperation = 'source-over';
  // 돌 이음매 (테두리를 큰 돌 몇 덩이로)
  g.strokeStyle = 'rgba(20,20,26,0.45)'; g.lineWidth = Math.max(1, cell * 0.018);
  const seams = Math.max(2, size);
  for (let k = 1; k < seams; k++) {
    const t = (k / seams) * w + (h(k * 7) - 0.5) * cell * 0.3;
    for (const [ax, ay, bx, by] of [[t, 0, t, rim], [t, w - rim, t, w], [0, t, rim, t], [w - rim, t, w, t]]) {
      if (h(k * 13 + ax + ay) < 0.35) continue;
      g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.stroke();
    }
  }
  // 깎은 면: 왼쪽 위는 밝고 오른쪽 아래는 어둡게
  const lg = g.createLinearGradient(0, 0, w, w);
  lg.addColorStop(0, 'rgba(255,246,226,0.2)'); lg.addColorStop(0.45, 'rgba(255,246,226,0)');
  lg.addColorStop(0.6, 'rgba(8,10,20,0)'); lg.addColorStop(1, 'rgba(8,10,20,0.32)');
  g.fillStyle = lg; g.fillRect(0, 0, w, w);
  g.restore();
  // 바깥 모서리 빛
  g.strokeStyle = 'rgba(255,248,230,0.16)'; g.lineWidth = Math.max(1, cell * 0.02);
  g.beginPath(); g.roundRect(cell * 0.01, cell * 0.01, w - cell * 0.02, w - cell * 0.02, R); g.stroke();

  // 안쪽 오목한 바닥: 이끼 낀 어두운 흙, 위·왼쪽 벽에 그늘
  const ix = rim, iw = w - rim * 2;
  g.save();
  g.beginPath(); g.roundRect(ix, ix, iw, iw, rIn); g.clip();
  const bg = g.createRadialGradient(w * 0.45, w * 0.42, cell * 0.3, w / 2, w / 2, iw * 0.75);
  bg.addColorStop(0, 'rgba(52,66,48,0.95)'); bg.addColorStop(1, 'rgba(26,34,28,0.97)');
  g.fillStyle = bg; g.fillRect(ix, ix, iw, iw);
  for (let k = 0; k < size * size * 14; k++) {
    g.fillStyle = `rgba(${100 + h(k) * 60},${130 + h(k + 1) * 50},${80 + h(k + 2) * 30},${0.05 + h(k + 3) * 0.08})`;
    g.beginPath(); g.arc(ix + h(k * 3 + 1) * iw, ix + h(k * 5 + 2) * iw, cell * (0.01 + h(k + 9) * 0.03), 0, Math.PI * 2); g.fill();
  }
  g.shadowColor = 'rgba(0,0,0,0.85)'; g.shadowBlur = cell * 0.16; g.shadowOffsetX = cell * 0.04; g.shadowOffsetY = cell * 0.06;
  g.strokeStyle = 'rgba(0,0,0,0.9)'; g.lineWidth = cell * 0.12;
  g.beginPath(); g.roundRect(ix - cell * 0.06, ix - cell * 0.06, iw + cell * 0.12, iw + cell * 0.12, rIn + cell * 0.06); g.stroke();
  g.restore();
  // 안쪽 아래 턱의 옅은 빛
  g.strokeStyle = 'rgba(230,224,200,0.12)'; g.lineWidth = Math.max(1, cell * 0.015);
  g.beginPath(); g.moveTo(ix + rIn, ix + iw + cell * 0.01); g.lineTo(ix + iw - rIn, ix + iw + cell * 0.01); g.stroke();

  // 테두리 가운데마다 새긴 엘프 잎 문양 (옅은 금빛)
  g.save();
  g.strokeStyle = 'rgba(214,192,140,0.42)'; g.lineWidth = Math.max(1, cell * 0.016); g.lineCap = 'round';
  const mid = w / 2, rc = rim / 2, lf = rim * 0.32;
  for (let k = 0; k < 4; k++) {
    g.save(); g.translate(mid, mid); g.rotate((k * Math.PI) / 2); g.translate(0, -(mid - rc));
    g.beginPath(); g.moveTo(-lf * 1.6, 0); g.quadraticCurveTo(0, -lf, lf * 1.6, 0); g.quadraticCurveTo(0, lf, -lf * 1.6, 0); g.stroke();
    g.beginPath(); g.moveTo(-lf * 1.2, 0); g.lineTo(lf * 1.2, 0); g.stroke();
    for (const sx of [-1, 1]) { g.beginPath(); g.arc(sx * lf * 2.6, 0, lf * 0.22, 0, Math.PI * 2); g.stroke(); }
    g.restore();
  }
  g.restore();

  // 모서리의 이끼 더미와 덩굴
  const moss = (cx: number, cy: number, r: number, seed: number) => {
    for (let k = 0; k < 40; k++) {
      const a = h(seed + k) * Math.PI * 2, d = Math.sqrt(h(seed * 3 + k)) * r;
      const rr = r * (0.14 + h(seed + k * 7) * 0.2);
      const gx = cx + Math.cos(a) * d, gy = cy + Math.sin(a) * d * 0.8;
      const gr = g.createRadialGradient(gx - rr * 0.3, gy - rr * 0.3, 0, gx, gy, rr);
      const l = 0.75 + h(k + seed * 5) * 0.4;
      gr.addColorStop(0, `rgba(${Math.round(128 * l)},${Math.round(150 * l)},${Math.round(84 * l)},0.95)`);
      gr.addColorStop(1, `rgba(${Math.round(52 * l)},${Math.round(70 * l)},${Math.round(40 * l)},0.0)`);
      g.fillStyle = gr; g.beginPath(); g.arc(gx, gy, rr, 0, Math.PI * 2); g.fill();
    }
  };
  const leaf = (lx: number, ly: number, ang: number, len: number, a: number) => {
    g.save(); g.translate(lx, ly); g.rotate(ang);
    g.fillStyle = `rgba(118,146,92,${a})`; g.strokeStyle = `rgba(40,56,32,${a * 0.6})`; g.lineWidth = 0.8;
    g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(len * 0.5, -len * 0.28, len, 0); g.quadraticCurveTo(len * 0.5, len * 0.28, 0, 0); g.fill(); g.stroke();
    g.restore();
  };
  const vine = (sx: number, sy: number, dx: number, dy: number, len: number, seed: number) => {
    g.save();
    g.strokeStyle = 'rgba(70,92,56,0.85)'; g.lineWidth = Math.max(1, cell * 0.022); g.lineCap = 'round';
    const n = 18, nx = -dy, ny = dx;
    g.beginPath();
    for (let k = 0; k <= n; k++) {
      const t = k / n, wv = Math.sin(t * Math.PI * 3 + seed) * cell * 0.05;
      const px = sx + dx * len * t + nx * wv, py = sy + dy * len * t + ny * wv;
      if (k) g.lineTo(px, py); else g.moveTo(px, py);
    }
    g.stroke();
    for (let k = 1; k < 6; k++) {
      const t = k / 6, wv = Math.sin(t * Math.PI * 3 + seed) * cell * 0.05;
      const side = k % 2 ? 1 : -1;
      leaf(sx + dx * len * t + nx * wv, sy + dy * len * t + ny * wv, Math.atan2(dy, dx) + side * 0.9, cell * (0.1 + 0.04 * h(k + seed)), 0.9);
    }
    g.restore();
  };
  moss(rim * 0.5, rim * 0.6, cell * 0.62, 11);
  moss(rim * 1.6, rim * 0.35, cell * 0.36, 13);
  moss(w - rim * 0.6, w - rim * 0.5, cell * 0.7, 23);
  moss(w - rim * 1.9, w - rim * 0.3, cell * 0.34, 29);
  moss(w - rim * 0.4, rim * 0.4, cell * 0.3, 37);
  moss(rim * 0.35, w - rim * 0.45, cell * 0.26, 41);
  vine(rim * 0.55, rim * 0.6, 1, 0, Math.min(w * 0.42, cell * 1.6), 1.3);
  vine(rim * 0.45, rim * 0.7, 0, 1, Math.min(w * 0.36, cell * 1.3), 2.1);
  vine(w - rim * 0.5, w - rim * 0.5, -1, 0, Math.min(w * 0.36, cell * 1.4), 0.4);
  for (let k = 0; k < 7; k++) leaf(w - rim * 0.6 + (h(k) - 0.5) * cell * 0.4, w - rim * 0.4, -Math.PI / 2 + (h(k + 3) - 0.5) * 1.6, cell * (0.14 + 0.08 * h(k + 5)), 0.85);

  // 들꽃 몇 송이 (지역 꽃)
  const fl = region?.bloomFlowers ?? [];
  const spots: [number, number, number][] = [[rim * 0.9, rim * 0.35, 0.3], [rim * 0.25, rim * 1.1, 0.22], [w - rim * 0.95, w - rim * 0.25, 0.3], [w - rim * 0.25, w - rim * 1.05, 0.24], [w - rim * 0.35, rim * 0.3, 0.2]];
  spots.forEach(([fx, fy, fs], k) => {
    const im = fl.length ? img(fl[k % fl.length]) : null;
    if (!im) return;
    const sw = cell * fs, sh = (sw * im.naturalHeight) / im.naturalWidth;
    g.drawImage(im, fx - sw / 2, fy - sh / 2, sw, sh);
  });
  return c;
}

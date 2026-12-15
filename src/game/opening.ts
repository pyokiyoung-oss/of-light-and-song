// 오프닝: 첫 여행을 시작할 때 오두막에 닿기 전, 스스로 흘러가는 그림책 영상 (기획서 3-1 세계관, 8-7 첫 실행).
// 네 장(각 10초 안팎)이 천천히 움직이는 카메라와 빛의 연출로 이어지고, 마지막에 배의 등불에서 빛이 피어올라
// 제목이 떠오른다. 건너뛰기 버튼을 누를 때까지 끝까지 볼 수 있다(오프닝만 자동 진행 — DECISIONS.md).
// 음악은 끊지 않고, 장면에 따라 풍성해졌다 잦아들다 마지막에 차오른다. 움직임 줄이기: 카메라·입자 정지.
// 그림(story/opening1~4.jpg)이 없으면 지역 그림 위에 빛과 인물을 겹쳐 그린다.
import { t, type StringKey } from '../content/strings';
import { clamp01, drawFlicker, drawLogo, drawMote, drawWaterShimmer, ease, hash, rgba, SERIF, text, tinted, type Ctx, type Region, type RGB } from '../render/art';
import { img, video } from '../render/assets';
import { Backdrop } from '../render/backdrop';
import { wrapLines, type Rect } from './ui';

export const OPENING_PAGES = 4;
/** 장마다 머무는 시간(초). 마지막 장 뒤에 제목 장면이 이어진다 */
export const PAGE_DUR = [10, 10, 11, 10];
export const FINALE = 7;
/** 장 사이 겹쳐 바뀌는 시간 (장면 전환 0.8~1.5초) */
const FADE = 1.5;
const starts = PAGE_DUR.reduce<number[]>((a, d, k) => (a.push(k ? a[k - 1] + PAGE_DUR[k - 1] : 0), a), []);
export const OPENING_LENGTH = starts[3] + PAGE_DUR[3] + FINALE;

/** 그림(1024×2219) 비율 좌표 */
type P = [number, number];
/** 카메라: 이 점을 중심으로 z0→z1 배율, 장이 흐르는 동안 화면 폭의 pan만큼 옮겨 간다 */
interface Cam { focus: P; z0: number; z1: number; pan: P }
interface Page { picture: string; region: Region; text: StringKey; cam: Cam; water: [number, number, number, number][]; glows: [number, number, number][] }

/** 지금 장면의 위치 */
export function openingAt(el: number): { page: number; local: number; finale: number } {
  let page = 0;
  for (let k = 0; k < OPENING_PAGES; k++) if (el >= starts[k]) page = k;
  return { page, local: el - starts[page], finale: el - (starts[3] + PAGE_DUR[3]) };
}

/** 장면에 따른 음악의 풍성함: 도착(잔잔) → 엘프의 노래(선율) → 떠남(옅게) → 고요(거의 비움) → 등불과 제목(가득) */
export function openingRichness(el: number): number {
  const { page, local, finale } = openingAt(el);
  if (finale >= 0) return 1;
  if (page === 3) return local < 3 ? 0.12 : 0.12 + 0.5 * clamp01((local - 3) / 6);
  return [0.25, 0.7, 0.4][page];
}

export class Opening {
  private t0 = 0;
  private cues = new Set<string>();
  /** 장마다 영상으로 보여 주기로 정한 영상 (장이 시작될 때 한 번 정한다: 도중에 그림↔영상이 바뀌지 않게) */
  private clip: (HTMLVideoElement | null | undefined)[] = [];
  private skipHot = -10;
  private backs: Backdrop[];
  private pages: Page[];

  constructor(title: Region, forest: Region, startree: Region) {
    this.pages = [
      { picture: 'story/opening1.jpg', region: { ...title, ambient: ['stars'] }, text: 'opening.1',
        cam: { focus: [0.62, 0.38], z0: 1, z1: 1.07, pan: [0.02, 0] },
        water: [[0.3, 0.44, 1, 0.6]], glows: [[0.625, 0.428, 0.03]] },
      { picture: 'story/opening2.jpg', region: { ...forest, ambient: ['rays'] }, text: 'opening.2',
        cam: { focus: [0.45, 0.44], z0: 1.07, z1: 1, pan: [-0.025, 0] },
        water: [[0.55, 0.42, 0.95, 0.5]], glows: [[0.855, 0.373, 0.02], [0.29, 0.36, 0.035]] },
      { picture: 'story/opening3.jpg', region: { ...startree, ambient: ['stars'] }, text: 'opening.3',
        cam: { focus: [0.55, 0.42], z0: 1, z1: 1.06, pan: [0.02, -0.01] },
        water: [[0.1, 0.4, 0.6, 0.47]], glows: [[0.395, 0.363, 0.022], [0.3, 0.385, 0.012]] },
      { picture: 'story/opening4.jpg', region: { ...title, ambient: [] }, text: 'opening.4',
        cam: { focus: [0.52, 0.44], z0: 1, z1: 1.12, pan: [0, 0.01] },
        water: [[0.05, 0.47, 0.95, 0.6]], glows: [] },
    ];
    this.backs = this.pages.map((p) => new Backdrop(p.region));
  }

  start(now: number) { this.t0 = now; this.cues.clear(); this.skipHot = -10; this.stopClips(); this.clip = []; }

  /** 다 본 장면의 영상은 멈춘다 (배터리) */
  stopClips(keep = -1) { this.clip.forEach((v, k) => { if (v && k !== keep && k !== keep - 1) v.pause(); }); }
  elapsed(now: number) { return now - this.t0; }
  richness(now: number) { return openingRichness(this.elapsed(now)); }

  /** 한 번만 울리는 소리 신호('star' 별이 물에 닿음, 'lantern' 등불이 켜짐, 'title' 제목)와 끝났는지 */
  update(now: number): { cue: string | null; done: boolean } {
    const el = this.elapsed(now);
    const { page, local, finale } = openingAt(el);
    let cue: string | null = null;
    const fire = (name: string, when: boolean) => { if (!cue && when && !this.cues.has(name)) { this.cues.add(name); cue = name; } };
    fire('star', page === 0 && local >= 4.4);
    fire('lantern', page === 3 && local >= 3);
    fire('title', finale >= 0.6);
    return { cue, done: el >= OPENING_LENGTH };
  }

  /** 화면을 만지면 건너뛰기 버튼이 잠깐 또렷해진다 */
  poke(now: number) { this.skipHot = now; }

  /** 건너뛰기 버튼 (화면 아래 오른쪽, 48px 이상) */
  skipRect(w: number, h: number): Rect {
    const bw = 120, bh = 48;
    return { x: w - bw - 14, y: h - bh - Math.max(14, h * 0.025), w: bw, h: bh };
  }

  draw(ctx: Ctx, w: number, h: number, dpr: number, now: number, reduce: boolean, textY: number) {
    const el = this.elapsed(now);
    const { page, local, finale } = openingAt(el);
    // 앞 장이 아직 남아 있을 때 새 장이 그 위로 천천히 떠오른다
    const fade = reduce ? clamp01(local / 0.8) : ease(clamp01(local / FADE));
    if (page > 0 && fade < 1) this.drawPage(ctx, page - 1, w, h, dpr, now, reduce, PAGE_DUR[page - 1] + local, 1);
    else this.stopClips(page + 1);
    this.drawPage(ctx, page, w, h, dpr, now, reduce, local, page === 0 ? ease(clamp01(local / 1.2)) : fade);

    // 가장자리는 옅은 안개 (그림책·기억의 잔상처럼)
    const v = ctx.createRadialGradient(w / 2, h * 0.42, w * 0.3, w / 2, h * 0.42, h * 0.62);
    v.addColorStop(0, 'rgba(10,14,22,0)'); v.addColorStop(1, 'rgba(10,14,22,0.5)');
    ctx.fillStyle = v; ctx.fillRect(0, 0, w, h);

    // 한 문장: 아래 옅은 어둠 위에 천천히 떠올랐다가, 장이 끝나기 전에 가라앉는다
    const dur = PAGE_DUR[page];
    const tin = reduce ? clamp01((local - 0.8) / 0.5) : ease(clamp01((local - 1.2) / 1.3));
    const tout = page === 3 ? 1 - ease(clamp01((finale + 0.6) / 1.2)) : 1 - ease(clamp01((local - (dur - 1.5)) / 1.1));
    const ta = Math.min(tin, tout);
    const bandA = finale >= 0 ? 1 - ease(clamp01(finale / 2)) : 1;
    const band = ctx.createLinearGradient(0, textY - h * 0.14, 0, h);
    band.addColorStop(0, 'rgba(8,12,20,0)'); band.addColorStop(0.35, `rgba(8,12,20,${0.5 * bandA})`); band.addColorStop(1, `rgba(8,12,20,${0.7 * bandA})`);
    ctx.fillStyle = band; ctx.fillRect(0, textY - h * 0.14, w, h);
    if (ta > 0.01) {
      const px = Math.round(Math.min(w * 0.047, 19));
      const lines = t(this.pages[page].text).split('\n').flatMap((ln) => wrapLines(ctx, ln, `${px}px ${SERIF}`, Math.min(w * 0.84, 400)));
      const lh = px * 1.75;
      lines.forEach((ln, k) => text(ctx, ln, w / 2, textY + (k - (lines.length - 1) / 2) * lh, px, `rgba(248,240,222,${0.96 * ta})`, { shadow: px * 0.6 }));
    }

    // 마지막: 등불에서 피어오른 빛 위로 제목이 떠오른다
    if (finale >= 0) this.drawTitle(ctx, w, h, now, reduce, finale);

    // 몇 번째 장인지: 작은 잎 네 개 (제목 장면에서는 사라진다)
    const da = (finale >= 0 ? 1 - clamp01(finale) : 1) * clamp01(el / 1.5);
    for (let k = 0; k < OPENING_PAGES; k++) {
      const x = w / 2 + (k - (OPENING_PAGES - 1) / 2) * 16, y = h - Math.max(36, h * 0.05);
      ctx.save(); ctx.translate(x, y); ctx.rotate(-0.5);
      ctx.fillStyle = k === page ? `rgba(236,214,160,${0.85 * da})` : `rgba(236,226,206,${0.25 * da})`;
      ctx.beginPath(); ctx.moveTo(-4, 0); ctx.quadraticCurveTo(0, -3, 4, 0); ctx.quadraticCurveTo(0, 3, -4, 0); ctx.fill();
      ctx.restore();
    }
    this.drawSkip(ctx, w, h, now, el);
  }

  private drawSkip(ctx: Ctx, w: number, h: number, now: number, el: number) {
    const r = this.skipRect(w, h);
    const hot = clamp01(1 - (now - this.skipHot - 2) / 0.6);
    const a = clamp01((el - 0.8) / 1) * (0.5 + 0.45 * hot);
    if (a <= 0.01) return;
    ctx.save();
    const cy = r.y + r.h / 2, ph = 34;
    ctx.fillStyle = `rgba(10,14,22,${0.42 * a})`;
    ctx.strokeStyle = `rgba(236,226,206,${0.35 * a})`; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.roundRect(r.x + 4, cy - ph / 2, r.w - 8, ph, ph / 2); ctx.fill(); ctx.stroke();
    // 잎 두 장이 앞으로 흘러가는 문양 (현실 기호 대신)
    for (let k = 0; k < 2; k++) {
      ctx.save(); ctx.translate(r.x + r.w - 26 + k * 7, cy); ctx.rotate(-0.35);
      ctx.fillStyle = `rgba(236,214,160,${(0.6 + 0.3 * k) * a})`;
      ctx.beginPath(); ctx.moveTo(-5, 0); ctx.quadraticCurveTo(0, -3.6, 5, 0); ctx.quadraticCurveTo(0, 3.6, -5, 0); ctx.fill();
      ctx.restore();
    }
    text(ctx, t('opening.skip'), r.x + r.w / 2 - 9, cy, 14, `rgba(246,238,220,${0.95 * a})`);
    ctx.restore();
  }

  /** 제목 장면: 금빛 명조 제목과 잎 선 (제목 화면과 같은 글꼴) */
  private drawTitle(ctx: Ctx, w: number, h: number, now: number, reduce: boolean, f: number) {
    const a = ease(clamp01((f - 0.6) / 2.2));
    if (a <= 0.01) return;
    const ty = h * 0.15, fs = Math.round(Math.min(w * 0.115, 52));
    const g = ctx.createRadialGradient(w / 2, ty, 0, w / 2, ty, w * 0.5);
    g.addColorStop(0, `rgba(8,12,22,${0.45 * a})`); g.addColorStop(1, 'rgba(8,12,22,0)');
    ctx.save(); ctx.translate(w / 2, ty + fs * 0.3); ctx.scale(1, 0.5); ctx.translate(-w / 2, -ty - fs * 0.3);
    ctx.fillStyle = g; ctx.fillRect(0, ty - w * 0.5, w, w * 1.3); ctx.restore();
    // 잎 선과 한글 부제가 뒤따라 나타난다
    const lw = ease(clamp01((f - 1.6) / 1.6));
    drawLogo(ctx, t('titleEn'), t('title'), w / 2, ty, w, a, lw, 1 + (reduce ? 0 : 0.25 * Math.sin(now * 1.2)));
  }

  private drawPage(ctx: Ctx, k: number, w: number, h: number, dpr: number, now: number, reduce: boolean, local: number, alpha: number) {
    if (alpha <= 0.01) return;
    // 영상이 있으면 영상으로 (움직임 줄이기면 그림 그대로)
    if (this.clip[k] === undefined && !reduce) {
      const v = video(this.pages[k].picture.replace('.jpg', '.mp4'));
      this.clip[k] = v;
      if (v) { v.currentTime = 0; void v.play().catch(() => (this.clip[k] = null)); }
    }
    const clip = reduce ? null : this.clip[k];
    if (clip) { this.drawClip(ctx, clip, w, h, dpr, alpha); return; }
    const pic = img(this.pages[k].picture);
    if (pic) { this.drawPicture(ctx, k, pic, w, h, dpr, now, reduce, local, alpha); return; }
    const back = this.backs[k];
    ctx.save();
    ctx.globalAlpha = alpha;
    back.prepare(w, h, dpr);
    back.draw(ctx, dpr, now, reduce, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = alpha;
    const t0 = reduce ? 0 : now;
    if (k === 0) this.pageArrive(ctx, w, h, t0, local, reduce, back);
    else if (k === 1) this.pageSong(ctx, w, h, t0, local, reduce);
    else if (k === 2) this.pageLeave(ctx, w, h, t0, local, reduce);
    else this.pageQuiet(ctx, w, h, t0, local, reduce, back);
    ctx.restore();
  }

  /** 영상 장면: 화면을 채우게(가운데 기준) 그린다. 영상이 끝나면 마지막 장면에 머문다 */
  private drawClip(ctx: Ctx, v: HTMLVideoElement, w: number, h: number, dpr: number, alpha: number) {
    const vw = v.videoWidth || 720, vh = v.videoHeight || 1280;
    const sc = Math.max(w / vw, h / vh);
    const dw = vw * sc, dh = vh * sc;
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = '#0e1420'; ctx.fillRect(0, 0, w, h);
    ctx.drawImage(v, (w - dw) / 2, (h - dh) / 2, dw, dh);
    ctx.restore();
  }

  /** 그림책 그림을 카메라로 천천히 따라가며, 그림 속 자리에 빛의 움직임을 얹는다 */
  private drawPicture(ctx: Ctx, k: number, im: HTMLImageElement, w: number, h: number, dpr: number, now: number, reduce: boolean, local: number, alpha: number) {
    const pg = this.pages[k];
    const time = reduce ? 0 : now;
    // 그림의 세밀한 부분(세로 0.1~0.6)이 화면의 3/4을 채우도록 크게, 장의 중심이 화면 가운데 오게
    const sc = Math.max(w / im.naturalWidth, h / im.naturalHeight) * 1.48;
    const dw = im.naturalWidth * sc, dh = im.naturalHeight * sc;
    const ox = Math.min(0, Math.max(w - dw, w / 2 - pg.cam.focus[0] * dw));
    const oy = Math.min(0, Math.max(h - dh, -0.1 * dh));
    const at = (p: P): P => [ox + p[0] * dw, oy + p[1] * dh];
    // 카메라: 아주 느리게 (10초에 몇 퍼센트)
    const span = PAGE_DUR[k] + (k === 3 ? FINALE : 0) + FADE;
    const q = reduce ? 0 : clamp01(local / span);
    const z = pg.cam.z0 + (pg.cam.z1 - pg.cam.z0) * q;
    const [fx, fy] = at(pg.cam.focus);
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = '#0e1420'; ctx.fillRect(0, 0, w, h);
    ctx.translate(fx + pg.cam.pan[0] * w * q, fy + pg.cam.pan[1] * h * q); ctx.scale(z, z); ctx.translate(-fx, -fy);
    ctx.drawImage(im, ox, oy, dw, dh);
    for (const [x0, y0, x1, y1] of pg.water) {
      const [ax, ay] = at([x0, y0]), [bx, by] = at([x1, y1]);
      drawWaterShimmer(ctx, ax, ay, bx - ax, by - ay, time, 7);
    }
    pg.glows.forEach(([x, y, r], j) => { const [gx, gy] = at([x, y]); drawFlicker(ctx, gx, gy, r * dw * 2.2, time, j * 2.3, [255, 210, 140], 1.1); });
    const u = dw / 1024; // 그림 1px 의 화면 크기
    if (k === 0) this.fxArrive(ctx, at, u, time, local, reduce);
    else if (k === 1) this.fxSong(ctx, at, u, time, local, reduce);
    else if (k === 2) this.fxLeave(ctx, at, u, time, local, reduce);
    else this.fxQuiet(ctx, at, u, time, local, reduce);
    ctx.restore();
  }

  /** 1. 하늘의 별이 반짝이고, 별 하나가 강으로 내려와 배 앞 물 위에 닿는다 */
  private fxArrive(ctx: Ctx, at: (p: P) => P, u: number, t: number, local: number, reduce: boolean) {
    for (let k = 0; k < 16; k++) {
      const [x, y] = at([0.32 + 0.64 * hash(k * 3 + 1), 0.13 + 0.16 * hash(k * 7 + 2)]);
      const tw = reduce ? 0.5 : 0.5 + 0.5 * Math.sin(t * (0.8 + hash(k) * 1.2) + k * 2.1);
      drawMote(ctx, x, y, u * (7 + 6 * hash(k + 9)), 0.25 + 0.55 * tw, [200, 214, 255], [250, 248, 255]);
    }
    const A: P = [0.8, 0.17], B: P = [0.63, 0.448];
    const p = reduce ? 1 : ease(clamp01((local - 1.2) / 3.2));
    const pos = (q: number): P => {
      const [ax, ay] = at(A), [bx, by] = at(B);
      return [ax + (bx - ax) * q + Math.sin(q * Math.PI) * u * 60, ay + (by - ay) * q];
    };
    if (p < 1) {
      for (let k = 9; k >= 0; k--) {
        const [x, y] = pos(Math.max(0, p - k * 0.03));
        drawMote(ctx, x, y, u * (34 - k * 3), (0.9 - k * 0.085) * (k ? 0.5 : 1), [240, 214, 160], [255, 248, 230]);
      }
      return;
    }
    // 물에 닿은 뒤: 빛이 머물며 물결이 천천히 번진다
    const [x, y] = pos(1);
    const since = local - 4.4;
    const glow = 0.55 + 0.25 * Math.exp(-since * 0.8) + (reduce ? 0 : 0.08 * Math.sin(t * 1.6));
    drawMote(ctx, x, y - u * 4, u * 70, glow, [240, 214, 160], [255, 248, 230]);
    drawMote(ctx, x, y - u * 4, u * 200, 0.22 * glow, [220, 200, 160], [240, 226, 190]);
    ctx.save(); ctx.globalCompositeOperation = 'screen';
    for (let r = 0; r < 3; r++) {
      const ph = reduce ? 0.4 + r * 0.2 : ((since * 0.38 + r / 3) % 1);
      ctx.strokeStyle = `rgba(240,226,190,${0.4 * (1 - ph)})`; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.ellipse(x, y + u * 6, u * 190 * ph, u * 34 * ph, 0, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.restore();
    // 반딧불이 하나둘 깨어난다
    if (!reduce) for (let k = 0; k < 6; k++) {
      const s = since - k * 0.6; if (s < 0) continue;
      const fy = y - u * (40 + 260 * ((s * 0.08 + hash(k)) % 1));
      drawMote(ctx, x + Math.sin(t * 0.7 + k * 1.7) * u * (60 + 30 * k), fy, u * 12, 0.6 * clamp01(s), [236, 210, 140], [255, 240, 200]);
    }
  }

  /** 2. 엘프의 노래: 금빛 물길을 따라 빛이 흐르고, 연주하는 자리에서 음표 빛이 떠오른다 */
  private fxSong(ctx: Ctx, at: (p: P) => P, u: number, t: number, local: number, reduce: boolean) {
    const path: P[] = [[0.16, 0.452], [0.3, 0.462], [0.42, 0.468], [0.52, 0.462], [0.62, 0.452], [0.74, 0.445], [0.9, 0.432]];
    const along = (q: number): P => {
      const f = q * (path.length - 1), i = Math.min(path.length - 2, Math.floor(f)), r = f - i;
      return at([path[i][0] + (path[i + 1][0] - path[i][0]) * r, path[i][1] + (path[i + 1][1] - path[i][1]) * r]);
    };
    ctx.save(); ctx.globalCompositeOperation = 'screen';
    for (let k = 0; k < 16; k++) {
      const q = reduce ? (k + 0.5) / 16 : ((t * 0.055 + k / 16) % 1);
      const [x, y] = along(q);
      drawMote(ctx, x, y - u * 4, u * (22 + 10 * hash(k)), 0.7 * Math.sin(Math.PI * q) + 0.15, [233, 178, 88], [255, 238, 196]);
    }
    // 연주하는 엘프들 자리에서 음표 빛이 흔들리며 떠오른다
    const players: P[] = [[0.2, 0.43], [0.4, 0.44], [0.56, 0.435]];
    if (!reduce) for (let k = 0; k < 15; k++) {
      const src = players[k % 3];
      const per = 4.5 + hash(k) * 2;
      const s = ((local + k * 0.9) % per) / per;
      if (local + k * 0.9 < per * 0.2) continue;
      const [x0, y0] = at(src);
      const x = x0 + Math.sin(s * 5 + k) * u * 26 + (hash(k + 4) - 0.5) * u * 120 * s;
      const y = y0 - u * 360 * ease(s);
      drawMote(ctx, x, y, u * 15, 0.8 * Math.sin(Math.PI * s), [255, 226, 160], [255, 250, 232]);
    }
    // 물가의 꽃잎이 반짝인다
    for (let k = 0; k < 12; k++) {
      const [x, y] = at([0.08 + 0.84 * hash(k * 5 + 3), 0.47 + 0.045 * hash(k * 11 + 1)]);
      const tw = reduce ? 0.4 : Math.max(0, Math.sin(t * 1.3 + k * 1.9));
      drawMote(ctx, x, y, u * 9, 0.6 * tw, [250, 240, 255], [255, 255, 255]);
    }
    ctx.restore();
  }

  /** 3. 라엔이 떠나는 계절: 악보에서 음표 빛이 숲 곳곳으로 흩어지고, 떠나는 길에 안개가 내려앉는다 */
  private fxLeave(ctx: Ctx, at: (p: P) => P, u: number, t: number, local: number, reduce: boolean) {
    const [bx, by] = at([0.44, 0.525]);
    drawMote(ctx, bx, by, u * 120, 0.32 + (reduce ? 0 : 0.06 * Math.sin(t * 1.1)), [255, 226, 170], [255, 244, 220]);
    if (!reduce) for (let k = 0; k < 14; k++) {
      const per = 5.5 + (k % 3);
      const s0 = local - 0.8 + k * 0.55;
      if (s0 < 0) continue;
      const s = (s0 % per) / per;
      const ang = -Math.PI / 2 + (hash(k * 13) - 0.5) * 2.8;
      const x = bx + Math.cos(ang) * u * 520 * ease(s) + Math.sin(t + k) * u * 10;
      const y = by - u * 20 + Math.sin(ang) * u * 420 * ease(s);
      drawMote(ctx, x, y, u * 16, 0.85 * Math.sin(Math.PI * s), [240, 214, 160], [255, 246, 226]);
    }
    // 라엔이 걸어가는 길 끝으로 안개가 차오른다 (멀어지는 느낌)
    const mist = reduce ? 0.5 : ease(clamp01((local - 2) / 7));
    const [rx, ry] = at([0.78, 0.39]);
    for (let k = 0; k < 4; k++) {
      const drift = reduce ? 0 : Math.sin(t * 0.15 + k) * u * 40;
      const g = ctx.createRadialGradient(rx + drift + (k - 1.5) * u * 70, ry - u * 20 + k * u * 18, 0, rx + drift + (k - 1.5) * u * 70, ry - u * 20 + k * u * 18, u * 160);
      g.addColorStop(0, `rgba(200,210,235,${0.32 * mist})`); g.addColorStop(1, 'rgba(200,210,235,0)');
      ctx.fillStyle = g; ctx.fillRect(rx - u * 400, ry - u * 300, u * 800, u * 600);
    }
    // 바람에 날리는 잎
    if (!reduce) for (let k = 0; k < 7; k++) {
      const per = 7 + hash(k) * 4, s = ((local + k * 1.3) % per) / per;
      const [x0, y0] = at([0.2 + 0.7 * hash(k * 3), 0.2]);
      const x = x0 - u * 300 * s + Math.sin(s * 8 + k) * u * 30, y = y0 + u * 520 * s;
      ctx.save(); ctx.translate(x, y); ctx.rotate(s * 6 + k);
      ctx.fillStyle = `rgba(196,206,150,${0.55 * Math.sin(Math.PI * s)})`;
      ctx.beginPath(); ctx.moveTo(-u * 9, 0); ctx.quadraticCurveTo(0, -u * 6, u * 9, 0); ctx.quadraticCurveTo(0, u * 6, -u * 9, 0); ctx.fill();
      ctx.restore();
    }
  }

  /** 4. 고요해진 숲 → 배의 등불이 켜지고, 창에 포롱의 불빛. 마지막에는 등불에서 빛이 피어올라 하늘로 */
  private fxQuiet(ctx: Ctx, at: (p: P) => P, u: number, t: number, local: number, reduce: boolean) {
    const lit = reduce ? (local >= 3 ? 1 : 0) : ease(clamp01((local - 3) / 2.2));
    // 등불이 켜지기 전에는 숲 전체가 가라앉아 있다
    const dim = 0.5 - 0.36 * lit;
    const [lx, ly] = at([0.484, 0.418]);
    const f = reduce ? 1 : 0.88 + 0.08 * Math.sin(t * 2.1) + 0.04 * Math.sin(t * 5.3);
    // 어둠: 등불 둘레만 덜 어둡게
    const dg = ctx.createRadialGradient(lx, ly, u * 40, lx, ly, u * 1100);
    dg.addColorStop(0, `rgba(6,10,22,${dim * (1 - lit * 0.8)})`); dg.addColorStop(1, `rgba(6,10,22,${dim})`);
    ctx.fillStyle = dg; ctx.fillRect(lx - u * 2000, ly - u * 2400, u * 4000, u * 4800);
    if (lit > 0) {
      ctx.save(); ctx.globalCompositeOperation = 'screen';
      const g = ctx.createRadialGradient(lx, ly, 0, lx, ly, u * 300);
      g.addColorStop(0, `rgba(255,214,150,${0.75 * lit * f})`); g.addColorStop(0.3, `rgba(255,200,130,${0.2 * lit * f})`); g.addColorStop(1, 'rgba(255,200,130,0)');
      ctx.fillStyle = g; ctx.fillRect(lx - u * 300, ly - u * 300, u * 600, u * 600);
      // 물 위로 비친 불빛: 등불 바로 아래로 길게 늘어진 금빛 그림자가 일렁인다
      const [rx, ry] = at([0.484, 0.47]);
      for (let k = 0; k < 7; k++) {
        const yy = ry + u * k * 26, wob = reduce ? 0 : Math.sin(t * 1.3 + k * 1.1) * u * 7;
        ctx.save(); ctx.translate(rx + wob, yy); ctx.scale(1.9, 0.55);
        drawMote(ctx, 0, 0, u * (34 - k * 3), 0.42 * lit * f * (1 - k / 8), [255, 206, 140], [255, 232, 190]);
        ctx.restore();
      }
      // 창가의 포롱 불빛
      const pw = reduce ? lit : ease(clamp01((local - 4.6) / 1.8));
      const [px, py] = at([0.785, 0.43]);
      drawMote(ctx, px, py, u * 90, 0.45 * pw * f, [255, 214, 150], [255, 236, 200]);
      ctx.restore();
    }
    // 반딧불이 돌아온다
    if (lit > 0.5) {
      for (let k = 0; k < (reduce ? 4 : 12); k++) {
        const s = reduce ? 0.5 : (t * 0.05 + hash(k * 5)) % 1;
        const [x0, y0] = at([0.1 + 0.8 * hash(k * 3 + 7), 0.36 + 0.12 * hash(k * 9 + 2)]);
        drawMote(ctx, x0 + Math.sin(t * 0.6 + k * 2) * u * 40, y0 - u * 80 * s, u * 11, 0.55 * (lit - 0.5) * 2 * Math.sin(Math.PI * s), [236, 210, 140], [255, 240, 200]);
      }
    }
    // 마지막: 등불에서 빛이 하나씩 피어올라 하늘로 흐른다 (빛이 다시 흐르기 시작한다)
    const fin = local - PAGE_DUR[3];
    if (fin > -1.5 && !reduce) {
      ctx.save(); ctx.globalCompositeOperation = 'screen';
      for (let k = 0; k < 22; k++) {
        const s0 = fin + 1.5 - k * 0.28; if (s0 < 0) continue;
        const s = clamp01(s0 / 6);
        const x = lx + Math.sin(s * 4 + k * 0.9) * u * (40 + 140 * s) * (k % 2 ? 1 : -1);
        const y = ly - u * 820 * ease(s);
        drawMote(ctx, x, y, u * (18 + 8 * hash(k)), 0.85 * Math.sin(Math.PI * Math.min(1, s * 1.1)), [255, 222, 160], [255, 250, 232]);
      }
      ctx.restore();
    }
  }

  /** 1. 잠이 들면 닿는 숲: 위에서 별빛 하나가 강으로 내려앉는다 (여행자가 도착한다) */
  private pageArrive(ctx: Ctx, w: number, h: number, t: number, el: number, reduce: boolean, back: Backdrop) {
    // 별빛 하나가 하늘에서 배 앞 물 위로 천천히 내려앉는다
    const p = reduce ? 1 : ease(clamp01((el - 0.4) / 3.5));
    const [ex, ey] = back.at(0.6, 0.64);
    const sx = w * 0.78, sy = h * 0.1;
    const at = (q: number): [number, number] => [sx + (ex - sx) * q + Math.sin(q * 3) * w * 0.05, sy + (ey - sy) * q];
    const [x, y0] = at(p);
    const y = y0 + (p >= 1 ? Math.sin(t * 0.9) * 3 : 0);
    for (let k = 8; k >= 0; k--) {
      const [tx, ty] = at(Math.max(0, p - k * 0.025));
      drawMote(ctx, tx, k ? ty : y, w * (0.09 - k * 0.008), (0.85 - k * 0.09) * (k ? 0.55 : 1), [240, 214, 160], [255, 246, 226]);
    }
    if (p >= 1) {
      // 물 위에 닿은 뒤: 동그란 물결이 천천히 번진다
      const r = ((t * 0.3) % 1);
      ctx.strokeStyle = `rgba(240,226,190,${0.35 * (1 - r)})`; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.ellipse(x, y + 6, w * 0.18 * r, w * 0.04 * r, 0, 0, Math.PI * 2); ctx.stroke();
    }
  }

  /** 2. 엘프의 노래가 강을 흐르게 하던 때: 금빛 음표 빛이 강줄기를 따라 흐르고, 지나간 자리에 꽃이 핀다 */
  private pageSong(ctx: Ctx, w: number, h: number, t: number, el: number, reduce: boolean) {
    const path = (u: number): [number, number] => [w * (-0.05 + 1.1 * u), h * (0.62 + 0.06 * Math.sin(u * 5.2 + 0.6) - 0.1 * u)];
    const grow = reduce ? 1 : ease(clamp01((el - 0.3) / 3));
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.lineCap = 'round';
    ctx.strokeStyle = rgba([233, 178, 88], 0.28); ctx.lineWidth = w * 0.03;
    ctx.shadowColor = rgba([233, 178, 88], 0.6); ctx.shadowBlur = w * 0.04;
    ctx.beginPath();
    for (let k = 0; k <= 60 * grow; k++) { const [x, y] = path(k / 60); if (k) ctx.lineTo(x, y); else ctx.moveTo(x, y); }
    ctx.stroke();
    ctx.restore();
    for (let k = 0; k < 9; k++) {
      const u = reduce ? (k + 0.5) / 9 : ((t * 0.06 + k / 9) % 1);
      if (u > grow) continue;
      const [x, y] = path(u);
      drawMote(ctx, x, y - Math.sin(t * 2 + k) * 3, w * 0.05, 0.75 * Math.sin(Math.PI * u) + 0.2, [233, 178, 88], [255, 238, 196]);
    }
    const flowers = ['devices/flower_white.png', 'devices/flower_violet.png', 'devices/flower_pink.png', 'devices/flower_blue.png'];
    for (let k = 0; k < 8; k++) {
      const u = (k + 0.5) / 8;
      const on = reduce ? 1 : ease(clamp01((grow - u) * 4));
      if (on <= 0) continue;
      const [x, y] = path(u);
      const im = img(flowers[k % flowers.length]);
      if (!im) continue;
      const s = w * (0.07 + 0.03 * ((k * 0.37) % 1)) * on, off = (k % 2 ? 1 : -1) * h * 0.035;
      ctx.drawImage(im, x - s / 2, y + off - s / 2, s, s);
    }
  }

  /** 3. 노래가 쉬어 가는 계절: 라엔의 잔상이 악보를 내려놓고 멀어지고, 음표들이 숲 곳곳으로 흩어진다 */
  private pageLeave(ctx: Ctx, w: number, h: number, t: number, el: number, reduce: boolean) {
    const tint: RGB = [214, 204, 255];
    const ghost = tinted('characters/raen.png', tint, 0.5);
    const go = reduce ? 0.4 : ease(clamp01((el - 1.2) / 5));
    const rh = h * 0.36, rw = rh * (512 / 768);
    const rx = w * (0.42 + 0.16 * go), feet = h * 0.66 - go * h * 0.04;
    const glow = ctx.createRadialGradient(rx, feet - rh * 0.5, 0, rx, feet - rh * 0.5, rh * 0.7);
    glow.addColorStop(0, rgba(tint, 0.26 * (1 - go * 0.6))); glow.addColorStop(1, rgba(tint, 0));
    ctx.fillStyle = glow; ctx.fillRect(rx - rh, feet - rh * 1.2, rh * 2, rh * 1.4);
    if (ghost) {
      ctx.save(); ctx.globalAlpha *= 0.62 * (1 - go * 0.75);
      ctx.drawImage(ghost, rx - rw / 2 * (1 - go * 0.3), feet - rh * (1 - go * 0.3), rw * (1 - go * 0.3), rh * (1 - go * 0.3));
      ctx.restore();
    }
    // 남겨 둔 악보 한 권 (앞쪽 바위 위)
    const bx = w * 0.3, by = h * 0.7;
    ctx.save(); ctx.translate(bx, by); ctx.rotate(-0.08);
    ctx.fillStyle = 'rgba(236,224,196,0.9)'; ctx.strokeStyle = 'rgba(90,70,50,0.6)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(-w * 0.07, 0); ctx.quadraticCurveTo(0, -h * 0.012, 0, 0); ctx.quadraticCurveTo(0, -h * 0.012, w * 0.07, 0);
    ctx.lineTo(w * 0.07, h * 0.028); ctx.quadraticCurveTo(0, h * 0.016, 0, h * 0.028); ctx.quadraticCurveTo(0, h * 0.016, -w * 0.07, h * 0.028); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.restore();
    // 악보에서 음표 빛이 떠올라 숲 곳곳으로 흩어진다
    for (let k = 0; k < 10; k++) {
      const per = 6 + (k % 3);
      const u = reduce ? 0.5 : (((el - 0.8) + k * 0.6) % per) / per;
      if (!reduce && el - 0.8 + k * 0.6 < 0) continue;
      const ang = -Math.PI / 2 + (k / 9 - 0.5) * 2.6;
      const x = bx + Math.cos(ang) * w * 0.55 * ease(u) + Math.sin(t + k) * 6;
      const y = by - h * 0.02 + Math.sin(ang) * h * 0.4 * ease(u);
      drawMote(ctx, x, y, w * 0.04, 0.8 * Math.sin(Math.PI * u), [240, 214, 160], [255, 246, 226]);
    }
  }

  /** 4. 물길은 끊어지고 숲은 고요해졌다. 오늘 밤, 강가의 작은 배에 불이 켜진다 */
  private pageQuiet(ctx: Ctx, w: number, h: number, t: number, el: number, reduce: boolean, back: Backdrop) {
    const dim = reduce ? 1 : ease(clamp01(el / 2.4));
    ctx.fillStyle = `rgba(8,12,24,${0.38 * dim})`; ctx.fillRect(0, 0, w, h);
    // 오두막 배의 등불 (제목 그림의 배 자리)이 천천히 켜진다
    const on = reduce ? 1 : ease(clamp01((el - 2) / 2));
    const [lx, ly] = back.at(0.523, 0.587);
    const f = 0.85 + 0.1 * Math.sin(t * 2.1) + 0.05 * Math.sin(t * 5.3);
    const g = ctx.createRadialGradient(lx, ly, 0, lx, ly, w * 0.32);
    g.addColorStop(0, `rgba(255,214,150,${0.7 * on * f})`); g.addColorStop(0.35, `rgba(255,200,130,${0.16 * on * f})`); g.addColorStop(1, 'rgba(255,200,130,0)');
    ctx.save(); ctx.globalCompositeOperation = 'screen'; ctx.fillStyle = g; ctx.fillRect(lx - w * 0.4, ly - w * 0.4, w * 0.8, w * 0.8); ctx.restore();
    // 물 위로 비친 불빛
    ctx.save(); ctx.globalCompositeOperation = 'screen';
    for (let k = 0; k < 5; k++) {
      const yy = ly + h * (0.03 + k * 0.018), ww = w * (0.05 - k * 0.006) * (1 + 0.2 * Math.sin(t * 1.3 + k));
      ctx.strokeStyle = `rgba(255,214,150,${0.28 * on * (1 - k / 5)})`; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(lx - ww, yy); ctx.lineTo(lx + ww, yy); ctx.stroke();
    }
    ctx.restore();
  }
}

// 포롱: 숨쉬기·눈 깜빡임·잎 흔들림·기쁨·잠·콧노래·힌트 칸으로 날아가기.
// 그림은 몸통과 잎사귀 두 층(characters/porong_*_body / _leaves)으로 나뉘어 잎만 따로 흔들린다.
// 잎을 깨끗이 떼어 낼 수 없는 자세(가리키기·잠)는 통그림 전체를 아주 살짝 흔든다. 나눈 자리는 src/data/porong.json.
import { img } from '../render/assets';
import splitData from '../data/porong.json';
import { drawMote, ease, hash, type Ctx, type RGB } from '../render/art';

type Pose = 'awake' | 'content' | 'point' | 'sleep' | 'surprised';
const SPLIT = splitData as Record<Pose, { split: number; pivotX: number } | null>;

export class Porong {
  home = { x: 0, y: 0, s: 60 };
  private x = 0;
  private y = 0;
  private flyFrom = { x: 0, y: 0 };
  private flyTo = { x: 0, y: 0 };
  private flyStart = -10;
  private flyDur = 0.9;
  private hintUntil = -10;
  private nextBlink = 2;
  private joyAt = -10;
  private rustleUntil = -10;
  humming = false;
  private humStart = -10;
  private placed = false;

  place(x: number, y: number, s: number) {
    this.home = { x, y, s };
    if (!this.placed || this.hintUntil < 0) { this.x = x; this.y = y; }
    this.placed = true;
  }

  joy(now: number) { this.joyAt = now; this.rustleUntil = now + 1.2; }
  rustle(now: number, dur = 1.2) { this.rustleUntil = Math.max(this.rustleUntil, now + dur); }
  hum(now: number, on: boolean) { if (on && !this.humming) this.humStart = now; this.humming = on; }

  /** 힌트: 가리킬 칸 옆으로 날아갔다가 잠시 뒤 돌아온다 */
  flyToHint(now: number, x: number, y: number, stay = 2.6) {
    this.flyFrom = { x: this.x, y: this.y };
    this.flyTo = { x, y };
    this.flyStart = now;
    this.hintUntil = now + this.flyDur + stay;
  }

  get pointing() { return this.hintUntil > 0; }

  update(now: number) {
    if (this.hintUntil > 0 && now > this.hintUntil) {
      // 집으로 돌아간다
      this.flyFrom = { x: this.x, y: this.y };
      this.flyTo = { x: this.home.x, y: this.home.y };
      this.flyStart = now;
      this.hintUntil = -10;
    }
    const p = (now - this.flyStart) / this.flyDur;
    if (p >= 0 && p <= 1.05) {
      const e = ease(Math.min(1, p));
      this.x = this.flyFrom.x + (this.flyTo.x - this.flyFrom.x) * e;
      // 둥실 떠오르며 날아간다
      this.y = this.flyFrom.y + (this.flyTo.y - this.flyFrom.y) * e - Math.sin(Math.min(1, p) * Math.PI) * this.home.s * 0.6;
    } else if (this.hintUntil < 0) {
      this.x = this.home.x; this.y = this.home.y;
    }
  }

  draw(ctx: Ctx, now: number, opts: { idle: number; reduce: boolean; light: RGB; core: RGB }) {
    const s = this.home.s;
    const t = opts.reduce ? 0 : now;
    const flying = now - this.flyStart < this.flyDur;
    let pose: Pose = 'awake';
    if (this.humming) pose = 'content';
    else if (this.hintUntil > 0 && !flying) pose = 'point';
    else if (opts.idle > 45 && !flying) pose = 'sleep';
    if (now - this.joyAt < 1.1) pose = 'surprised'; // 기쁨
    // 눈 깜빡임 (깨어 있을 때만)
    if (pose === 'awake' && !opts.reduce) {
      if (now > this.nextBlink + 0.14) this.nextBlink = now + 2.6 + hash(Math.floor(now)) * 3.5;
      if (now >= this.nextBlink) pose = 'content';
    }
    const sp = SPLIT[pose];
    const body = img(sp ? `characters/porong_${pose}_body.png` : `characters/porong_${pose}.png`);
    const leaves = sp ? img(`characters/porong_${pose}_leaves.png`) : null;
    if (!body) return;
    const w = s * (pose === 'sleep' ? 1.12 : 1);
    const h = (w * body.naturalHeight) / body.naturalWidth;
    const breathe = pose === 'sleep' ? 0.035 : 0.022;
    const br = 1 + Math.sin(t * (pose === 'sleep' ? 1.3 : 2.0)) * breathe;
    const jp = Math.max(0, 1 - (now - this.joyAt) / 0.7);
    const hop = opts.reduce ? 0 : Math.sin(jp * Math.PI) * s * 0.16 * (jp > 0 ? 1 : 0);
    const humSway = this.humming && !opts.reduce ? Math.sin((now - this.humStart) * 2.4) * 0.06 : 0;
    const rustle = now < this.rustleUntil ? 1 : 0;
    const leafAng = opts.reduce ? 0 : Math.sin(t * 1.6) * 0.04 + rustle * Math.sin(t * 13) * 0.09;
    const facing = this.flyTo.x < this.flyFrom.x && (flying || this.hintUntil > 0) ? -1 : 1;

    ctx.save();
    // 발밑 그림자
    ctx.fillStyle = 'rgba(8,12,10,0.35)';
    ctx.beginPath(); ctx.ellipse(this.x, this.y + h * 0.48, w * 0.36 * (1 - hop / s), h * 0.07, 0, 0, Math.PI * 2); ctx.fill();
    ctx.translate(this.x, this.y + h / 2 - hop);
    // 잎을 따로 흔들 수 없는 자세는 몸 전체를 아주 살짝 흔든다
    const wholeSway = !sp && !opts.reduce ? leafAng * 0.35 : 0;
    ctx.rotate(humSway + wholeSway);
    ctx.scale(facing * (2 - br), br); // 숨쉬기: 위아래로 부풀면 옆은 살짝 줄어든다
    ctx.drawImage(body, -w / 2, -h, w, h);
    if (leaves && sp) {
      // 잎사귀는 머리 위 줄기 밑동을 축으로 흔들린다
      const dx = (sp.pivotX - 0.5) * w;
      ctx.translate(dx, -h * (1 - sp.split));
      ctx.rotate(leafAng);
      ctx.drawImage(leaves, -w / 2 - dx, -h * sp.split, w, h);
    }
    ctx.restore();

    // 콧노래: 작은 빛 음표가 피어오른다
    if (this.humming && !opts.reduce) {
      for (let k = 0; k < 3; k++) {
        const p = ((now - this.humStart) * 0.5 + k / 3) % 1;
        const nx = this.x + s * 0.3 + Math.sin(p * 6 + k) * s * 0.12;
        const ny = this.y - h * 0.2 - p * s * 0.9;
        drawMote(ctx, nx, ny, s * 0.1, (1 - p) * 0.8, opts.light, opts.core);
      }
    }
    // 잠들었을 때 작은 숨결 방울
    if (pose === 'sleep' && !opts.reduce) {
      const p = (now * 0.35) % 1;
      ctx.strokeStyle = `rgba(220,230,240,${0.4 * (1 - p)})`; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(this.x + s * 0.35, this.y - h * 0.3 - p * s * 0.5, 2 + p * 4, 0, Math.PI * 2); ctx.stroke();
    }
  }
}

// 퍼즐 한 판의 화면 상태와 연출. 규칙 계산은 모두 src/core에 맡긴다.
import { bonusMet, settle } from '../core/light';
import { phraseSoFar, pathToMelody, tapDegree, type MelodyNote } from '../core/melody';
import { BASE_MASK, DISTINCT_ROTATIONS, DIR_OF_INDEX, cellMask, isHiddenNow, isRotatable, parsePuzzle, rotateMask, tap, windLine } from '../core/puzzle';
import type { LightResult, PuzzleDef, PuzzleJson, PuzzleState } from '../core/types';
import { img } from '../render/assets';
import {
  canvasSprite, clamp01, dimmed, drawColorGlyph, drawMote, drawRune, drawVinePath, ease, flowPoints, glowArt, hash, moteArt, pathFor, pointOn,
  rgba, roundRectPath, sourceGlyph, sprite, tileArt, tileLighting, tileShadow, tinted, type Ctx, type Region,
} from '../render/art';

type RGB = Region['light'];
/** 색 있는 빛 (2장-B): [빛, 빛의 심] */
const COLOR_RGB: Record<number, [RGB, RGB]> = {
  2: [[236, 178, 84], [255, 238, 192]],
  4: [[236, 138, 168], [255, 222, 232]],
  8: [[244, 140, 104], [255, 222, 204]],
};
/** 고대 문양과 수정의 은보라빛 (3장) */
const RUNE: RGB = [214, 204, 246], RUNE_CORE: RGB = [246, 242, 255];
const FILTER_ART: Record<number, string> = { 2: 'devices/petal_filter_amber.png', 4: 'devices/petal_filter_rose.png' };
/** 색 있는 꽃: 그림 이름과 물들일 정도 */
const BLOOM_ART: Record<number, [string, number]> = { 2: ['devices/flower_white.png', 0.75], 4: ['devices/flower_pink.png', 0.25], 8: ['devices/flower_pink.png', 0.7] };
import { N, E, S, W } from '../core/types';

const ROT_TIME = 0.26;
const LIT_FADE = 0.35;
const LIGHT_STEP = 0.065; // 빛이 한 칸 흘러가는 시간

export interface BoardRect { x: number; y: number; cell: number }

export interface TapOutcome {
  /** 탭 즉시 */
  rotated: boolean;
  /** 박자에 맞춰 울릴 하프 음 */
  degree: number;
  litGain: number;
  grew: boolean;
  woke: boolean;
  /** 수정이 깨어나 숨은 길이 드러났는가 */
  revealed: boolean;
  /** 바람꽃을 탭했다 */
  wind: boolean;
  /** 빛이 지나는 종방울꽃의 음 (빛이 지나는 순서대로) */
  bells: number[];
  solved: boolean;
  /** 또 하나의 선율: 빛이 새로 닿은 들꽃 수 */
  bonusGain: number;
}

export class PuzzleView {
  readonly def: PuzzleDef;
  st: PuzzleState;
  light: LightResult;
  private rotFrom: number[];
  private rotTo: number[];
  private rotStart: number[];
  private litVal: number[];
  private litGoal: number[];
  private litAt: number[];
  private growStart: number[];
  private awakeStart: number[];
  /** 바람꽃 칸 → 마지막으로 바람을 보낸 때 */
  private windAt = new Map<number, number>();
  /** 날아온 씨앗이 내려앉은 정도 (0~1, 부드럽게) */
  private landVal = new Map<number, number>();
  /** 새가 들려주는 선율: 종방울꽃이 차례로 빛나는 시각들 */
  private demo: { cell: number; at: number; played: boolean }[] = [];
  /** 수정 번호별: 숨은 길이 드러나기 시작한 때 */
  private revealStart: number[];
  private vineOrder = new Map<number, number>();
  private pressAt: number[];
  private highlightAt: number[];
  solvedAt = -1;
  /** 꽃봉오리 칸: 빛이 가까이 온 정도 (부드럽게) */
  private nearVal: number[] = [];
  bloomStart = Infinity;
  /** 힌트로 은은하게 빛나는 칸 */
  hintCell = -1;
  hintAt = -10;
  /** 빛이 들어온 쪽 (흐르는 빛 알갱이용) */
  private entry: number[] = [];
  private roots: { pts: [number, number][]; delay: number }[] = [];
  /** 빛이 오가는 쪽 (거울의 어느 면이 빛나는지, 물 위 빛줄기 방향) */
  private flowDirs: number[] = [];
  /** 색 있는 빛을 쓰는 퍼즐인가 */
  readonly colored: boolean;

  constructor(json: PuzzleJson, saved: (Omit<PuzzleState, 'revealed'> & { revealed?: boolean[] }) | null, now: number) {
    this.def = parsePuzzle(json);
    const def = this.def;
    this.colored = def.cells.some((c) => (c.color ?? 0) > 1);
    const n = def.cells.length;
    let st: PuzzleState = {
      rot: def.initialRot.slice(),
      grown: def.seeds.map(() => false),
      awake: def.fruits.map(() => false),
      revealed: def.crystals.map(() => false),
    };
    const savedRevealed = saved?.revealed ?? def.crystals.map(() => false);
    if (saved && saved.rot.length === n && saved.grown.length === def.seeds.length && saved.awake.length === def.fruits.length && savedRevealed.length === def.crystals.length)
      // 돌릴 수 있는 돌판만 저장된 회전을 쓴다 (퍼즐 배치가 바뀐 뒤 고정 돌판이 엉뚱하게 돌아가 있지 않게)
      st = { rot: def.initialRot.map((r0, i) => (def.rotatable.includes(i) ? saved.rot[i] : r0)), grown: saved.grown, awake: saved.awake, revealed: savedRevealed };
    const res = settle(def, st);
    // 저장된 상태가 이미 완성이라면 처음 배치로 (완성 연출을 다시 보여 준다)
    this.st = res.light.solved && saved ? settle(def, { ...st, rot: def.initialRot.slice() }).state : res.state;
    this.light = settle(def, this.st).light;
    this.computeEntry();
    this.bonusLitCount = this.countBonusLit();
    this.rotFrom = this.st.rot.slice();
    this.rotTo = this.st.rot.slice();
    this.rotStart = new Array(n).fill(-1);
    this.litGoal = this.light.dist.map((d, i) => this.goalOf(i, d));
    // 처음에는 빛이 광원에서부터 천천히 흘러 들어온다
    this.litVal = new Array(n).fill(0);
    this.nearVal = new Array(n).fill(0);
    this.litAt = this.light.dist.map((d) => now + 0.6 + Math.max(0, d) * LIGHT_STEP * 1.6);
    this.growStart = this.st.grown.map((g) => (g ? -10 : Infinity));
    this.awakeStart = this.st.awake.map((a) => (a ? -10 : Infinity));
    this.revealStart = this.st.revealed.map((a) => (a ? -10 : Infinity));
    this.pressAt = new Array(n).fill(-10);
    this.highlightAt = new Array(n).fill(-10);
    def.cells.forEach((c, i) => { if (c.kind === 'vine') this.vineOrder.set(i, this.vineOrder.size); });
  }

  get solved() { return this.solvedAt >= 0; }

  private bonusLitCount = 0;
  private countBonusLit(): number {
    return this.def.bonus ? this.def.bonus.cells.filter((i) => this.light.dist[i] >= 0).length : 0;
  }
  /** 또 하나의 선율을 이뤘는가 (완성 + 들꽃을 모두 지남) */
  get bonusMet(): boolean { return bonusMet(this.def, this.light); }

  /** 화면 좌표 → 칸 번호 (판 바깥 테두리 포함) */
  cellAt(b: BoardRect, px: number, py: number): number {
    const c = Math.floor((px - b.x) / b.cell) - 1;
    const r = Math.floor((py - b.y) / b.cell) - 1;
    if (r < -1 || c < -1 || r > this.def.size || c > this.def.size) return -1;
    return (r + 1) * this.def.span + (c + 1);
  }

  tapCell(i: number, now: number): TapOutcome | null {
    const def = this.def;
    if (this.solved || i < 0 || !isRotatable(def, i) || isHiddenNow(def, this.st, i)) return null;
    // 화면에 보이는 회전에서 이어서 돈다 (연타해도 부드럽게)
    this.rotFrom[i] = this.displayRot(i, now);
    this.rotTo[i] = this.rotTo[i] + 1;
    this.rotStart[i] = now;
    this.pressAt[i] = now;

    const before = this.st.rot;
    const res = settle(def, tap(def, this.st, i));
    this.st = res.state;
    if (def.cells[i].kind === 'wind') {
      this.windAt.set(i, now);
      // 바람이 닿은 바람개비 돌판도 바람 방향으로 함께 돈다
      res.state.rot.forEach((r, k) => {
        if (k === i || r === before[k] || def.cells[k].kind !== 'tile') return;
        const n = DISTINCT_ROTATIONS[def.cells[k].shape!];
        const cur = this.displayRot(k, now);
        this.rotFrom[k] = cur;
        this.rotTo[k] = this.rotTo[k] + ((((r - before[k]) % n) + n) % n);
        this.rotStart[k] = now + 0.12;
      });
    }
    const prevLit = this.litGoal.reduce((a, b) => a + b, 0);
    this.applyLight(res.light, now + ROT_TIME * 0.8);
    res.grew.forEach((k) => (this.growStart[k] = now + ROT_TIME + res.light.dist[def.seeds[k]] * LIGHT_STEP));
    res.woke.forEach((k) => (this.awakeStart[k] = now + ROT_TIME + 0.9 + res.light.dist[def.fruits[k]] * LIGHT_STEP));
    res.revealedNow.forEach((k) => (this.revealStart[k] = now + ROT_TIME + 0.3 + res.light.dist[def.crystals[k]] * LIGHT_STEP));
    const nowLit = this.litGoal.reduce((a, b) => a + b, 0);
    const prevBonus = this.bonusLitCount;
    this.bonusLitCount = this.countBonusLit();
    const lit = res.light.dist[i] >= 0;
    if (res.light.solved) this.solvedAt = now;
    return {
      rotated: true,
      degree: tapDegree(def, i, lit),
      litGain: nowLit - prevLit,
      grew: res.grew.length > 0,
      woke: res.woke.length > 0,
      revealed: res.revealedNow.length > 0,
      wind: def.cells[i].kind === 'wind',
      bells: def.bells.filter((b) => res.light.dist[b] >= 0).sort((a, b) => res.light.dist[a] - res.light.dist[b]).map((b) => def.cells[b].note ?? 5),
      solved: res.light.solved,
      bonusGain: Math.max(0, this.bonusLitCount - prevBonus),
    };
  }

  /** 빛이 닿은 정도의 목표값. 색 있는 꽃은 같은 색의 빛일 때만 핀다 */
  /** 목적지 칸 바로 옆까지 빛이 왔는가 (1: 옆 칸 또는 목적지에 닿음) */
  private nearLight(i: number): number {
    if (this.light.dist[i] >= 0) return 1;
    const c = this.def.cells[i];
    for (let k = 0; k < this.def.cells.length; k++) {
      const o = this.def.cells[k];
      if (Math.abs(o.r - c.r) + Math.abs(o.c - c.c) === 1 && this.light.dist[k] >= 0 && this.litVal[k] > 0.5) return 1;
    }
    return 0;
  }

  private goalOf(i: number, d: number): number {
    const cell = this.def.cells[i];
    if (cell.kind === 'target') return this.light.litTargets[cell.ref!] ? 1 : 0;
    return d >= 0 ? 1 : 0;
  }

  private applyLight(light: LightResult, startAt: number) {
    this.light = light;
    this.computeEntry();
    light.dist.forEach((d, i) => {
      const goal = this.goalOf(i, d);
      if (goal !== this.litGoal[i]) {
        this.litGoal[i] = goal;
        this.litAt[i] = goal ? startAt + d * LIGHT_STEP : startAt - 0.1;
      }
    });
  }

  /** 0~1: 판 안에서 빛이 닿은 칸의 비율 (배경 화음의 풍성함) */
  richness(): number {
    const def = this.def;
    let lit = 0, total = 0;
    def.cells.forEach((c, i) => {
      if (c.r < 0 || c.c < 0 || c.r >= def.size || c.c >= def.size) return;
      if (c.kind === 'tile' || c.kind === 'seed' || c.kind === 'vine' || c.kind === 'fruit') {
        total++;
        if (this.light.dist[i] >= 0) lit++;
      }
    });
    const tgt = this.light.litTargets.filter(Boolean).length / Math.max(1, this.light.litTargets.length);
    return Math.min(1, (lit / Math.max(3, total * 0.7)) * 0.8 + tgt * 0.4);
  }

  melody(): MelodyNote[] {
    return pathToMelody(this.def, this.st, this.light);
  }

  highlight(cell: number, now: number) { this.highlightAt[cell] = now; }
  /** 완성 선율에서 이 칸의 음이 울린 시각 (없으면 -10) */
  highlightTime(cell: number): number { return this.highlightAt[cell] ?? -10; }

  /** 지금까지의 선율 (빛이 닿은 데까지). 상태가 바뀔 때만 다시 계산 */
  private phraseKey = '';
  private phraseCache: MelodyNote[] = [];
  phrase(): MelodyNote[] {
    const key = this.st.rot.join('') + this.st.grown.join() + this.st.awake.join() + this.st.revealed.join();
    if (key !== this.phraseKey) { this.phraseKey = key; this.phraseCache = phraseSoFar(this.def, this.st, this.light); }
    return this.phraseCache;
  }

  /** 목적지 칸 중 첫 번째 (음표가 날아가기 시작하는 자리) */
  targetCell(): number { return this.def.targets[this.def.targets.length - 1]; }

  private displayRot(i: number, now: number): number {
    if (this.rotStart[i] < 0) return this.rotTo[i];
    const p = backOut(Math.min(1, (now - this.rotStart[i]) / ROT_TIME));
    return this.rotFrom[i] + (this.rotTo[i] - this.rotFrom[i]) * p;
  }

  /** 새가 선율을 들려준다: 순서가 있는 종방울꽃이 차례로 빛나며 울린다 (외우지 않아도 되게 꽃 아래 순서 표시도 있다) */
  startDemo(now: number) {
    this.demo = this.def.song.map((cell, k) => ({ cell, at: now + k * 0.75, played: false }));
  }
  get demoing() { return this.demo.some((d) => !d.played); }
  /** 지금 울려야 할 시연 음 (app이 소리를 낸다) */
  popDemo(now: number): number[] {
    const out: number[] = [];
    for (const d of this.demo) if (!d.played && now >= d.at) { d.played = true; out.push(this.def.cells[d.cell].note ?? 5); }
    return out;
  }

  update(now: number, dt: number) {
    for (const i of this.def.seeds) {
      const c = this.def.cells[i];
      if (!c.land) continue;
      const goal = this.st.grown[c.ref!] || this.st.rot[c.land.wind] % 4 === c.land.dir ? 1 : 0;
      const v = this.landVal.get(i) ?? goal;
      this.landVal.set(i, goal > v ? Math.min(1, v + dt / 0.6) : Math.max(0, v - dt / 0.4));
    }
    const k = dt / LIT_FADE;
    for (let i = 0; i < this.litVal.length; i++) {
      if (now < this.litAt[i]) continue;
      const g = this.litGoal[i];
      if (this.litVal[i] < g) this.litVal[i] = Math.min(g, this.litVal[i] + k);
      else if (this.litVal[i] > g) this.litVal[i] = Math.max(g, this.litVal[i] - k);
    }
  }

  private computeEntry() {
    const def = this.def;
    this.entry = new Array(def.cells.length).fill(0);
    this.flowDirs = new Array(def.cells.length).fill(0);
    for (const [a, b] of this.light.flow) {
      const ca = def.cells[a], cb = def.cells[b];
      const dr = cb.r - ca.r, dc = cb.c - ca.c;
      const into = dr === 1 ? N : dr === -1 ? S : dc === 1 ? W : E; // b에서 본 들어온 쪽
      this.entry[b] = into;
      this.flowDirs[b] |= into;
      this.flowDirs[a] |= into === N ? S : into === S ? N : into === W ? E : W;
    }
  }

  /** 칸을 지나는 빛의 색 (색 없는 퍼즐은 지역의 빛) */
  private lc(i: number, region: Region): [RGB, RGB] {
    if (!this.colored) return [region.light, region.lightCore];
    return COLOR_RGB[this.light.color[i]] ?? [region.light, region.lightCore];
  }
  private ownColor(i: number, region: Region): [RGB, RGB] {
    return COLOR_RGB[this.def.cells[i].color ?? 0] ?? [region.light, region.lightCore];
  }

  /** 0~1: 숨은 돌판·문양이 드러난 정도 (돌판마다 조금씩 늦게) */
  private revealOf(i: number, now: number, k: number): number {
    return clamp01((now - this.revealStart[k] - hash(i * 11) * 0.5) / 1.2);
  }

  private isRotating(i: number, now: number) {
    return this.rotStart[i] >= 0 && now - this.rotStart[i] < ROT_TIME;
  }

  /** 완성 후 빛이 뿌리처럼 번져 나갈 길 (칸 단위 좌표) */
  private makeRoots() {
    const def = this.def;
    const out: { pts: [number, number][]; delay: number }[] = [];
    const seeds = [...def.targets, ...def.sources];
    seeds.forEach((ti, k) => {
      const c = def.cells[ti];
      const cx = c.c + 1.5, cy = c.r + 1.5;
      // 판 바깥쪽으로 (열린 방향의 반대)
      const away = c.open === N ? [0, 1] : c.open === S ? [0, -1] : c.open === E ? [-1, 0] : [1, 0];
      for (let j = 0; j < 3; j++) {
        const pts: [number, number][] = [[cx, cy]];
        let x = cx, y = cy;
        let ang = Math.atan2(away[1], away[0]) + (hash(ti * 13 + j) - 0.5) * 2.2;
        const len = 6 + Math.floor(hash(ti + j * 7) * 4);
        for (let q = 0; q < len; q++) {
          ang += (hash(ti * 31 + j * 11 + q) - 0.5) * 1.3;
          x += Math.cos(ang) * 0.14; y += Math.sin(ang) * 0.14;
          pts.push([x, y]);
        }
        out.push({ pts, delay: k * 0.15 + j * 0.12 });
      }
    });
    this.roots = out;
  }

  draw(ctx: Ctx, b: BoardRect, now: number, reduce: boolean, region: Region, dpr: number) {
    const def = this.def;
    const s = b.cell;
    const P = Math.round(s * 0.95);
    const PX = Math.round(P * dpr); // 미리 그린 그림은 화면 화소 크기로 (흐려지지 않게)
    const SX = Math.round(s * dpr);
    const t = reduce ? 0 : now;
    const light = region.light, core = region.lightCore, unlit = region.unlit ?? [176, 182, 190];
    const pos = (i: number) => {
      const c = def.cells[i];
      return [b.x + (c.c + 1) * s, b.y + (c.r + 1) * s] as const;
    };
    const glowAlpha = (i: number) => {
      const hl = Math.max(0, 1 - (now - this.highlightAt[i]) / 0.8);
      return Math.min(1, this.litVal[i] * (0.86 + 0.14 * Math.sin(t * 2.2 - Math.max(0, this.light.dist[i]) * 0.9)) + hl * 0.4);
    };
    const bloom = (i: number) => clamp01((now - this.bloomStart) / 1.6 - hash(i * 3) * 0.6);

    // 1층: 땅 (이끼·물·흙) 과 돌판 그림자
    def.cells.forEach((cell, i) => {
      const [x, y] = pos(i);
      switch (cell.kind) {
        case 'moss': canvasSpriteAt(ctx, patchArt('moss', SX, (i * 7) % 9), x, y, s); break;
        case 'water': this.drawWater(ctx, x, y, s, t, i); break;
        case 'bell': case 'wind': canvasSpriteAt(ctx, patchArt('moss', SX, (i * 7) % 9), x, y, s); break;
        case 'seed': case 'vine': case 'fruit': case 'filter': case 'crystal': canvasSpriteAt(ctx, patchArt('soil', SX, i % 4), x, y, s); break;
        case 'tile': case 'rock': {
          if (cell.hidden !== undefined) {
            // 숨은 돌판 자리: 드러나기 전에는 이끼, 아주 옅은 은빛 먼지만 반짝인다
            const rv = this.revealOf(i, now, cell.hidden);
            if (rv < 1) {
              canvasSpriteAt(ctx, patchArt('moss', SX, (i * 7) % 9), x, y, s);
              ctx.save();
              // 숨은 자리 위로 옅은 안개가 천천히 흐른다 (무언가 잠들어 있다)
              ctx.beginPath(); ctx.rect(x, y, s, s); ctx.clip();
              for (let k = 0; k < 2; k++) {
                const ph = reduce ? hash(i * 5 + k) : (t * 0.05 + hash(i * 5 + k)) % 1;
                const mx = x + s * (-0.3 + 1.6 * ph), my = y + s * (0.3 + 0.4 * hash(i * 3 + k));
                const mg = ctx.createRadialGradient(mx, my, 0, mx, my, s * 0.55);
                mg.addColorStop(0, rgba(RUNE_CORE, 0.13 * (1 - rv) * Math.sin(Math.PI * ph))); mg.addColorStop(1, rgba(RUNE_CORE, 0));
                ctx.fillStyle = mg; ctx.fillRect(x, y, s, s);
              }
              for (let k = 0; k < 3; k++) {
                const tw = reduce ? 0.5 : 0.5 + 0.5 * Math.sin(t * 1.3 + hash(i * 3 + k) * 6.28);
                ctx.fillStyle = rgba(RUNE_CORE, 0.22 * tw * (1 - rv));
                ctx.beginPath(); ctx.arc(x + s * (0.25 + 0.5 * hash(i + k * 5)), y + s * (0.25 + 0.5 * hash(i * 7 + k)), s * 0.018, 0, Math.PI * 2); ctx.fill();
              }
              ctx.restore();
            }
            if (rv <= 0) break;
          }
          const lift = this.lift(i, now, reduce);
          const sh = tileShadow(PX);
          const pad = (sh.width / PX) * P;
          const off = s * 0.03 + lift * s * 0.08;
          ctx.globalAlpha = cell.hidden !== undefined ? this.revealOf(i, now, cell.hidden) : 1;
          ctx.drawImage(sh, x + s / 2 - pad / 2, y + s / 2 - pad / 2 + off, pad, pad);
          ctx.globalAlpha = 1;
          break;
        }
        default: break;
      }
    });

    // 2층: 돌판 (질감과 새긴 홈이 함께 돈다) + 빛
    def.cells.forEach((cell, i) => {
      if (cell.kind !== 'tile' && cell.kind !== 'rock') return;
      const [x, y] = pos(i);
      const cx = x + s / 2, cy = y + s / 2;
      const lift = this.lift(i, now, reduce);
      const sc = 1 + lift * 0.06;
      const variant = Math.floor(hash(i * 17 + 3) * 16);
      const mirror = cell.kind === 'tile' && cell.shape === 'M';
      const mask = cell.kind === 'tile' && !mirror ? BASE_MASK[cell.shape!] : 0;
      const art = tileArt(mask, variant, PX, cell.kind === 'rock' ? 'rock' : cell.fixed ? 'fixed' : 'normal', unlit);
      const angle = cell.kind === 'tile' ? (this.displayRot(i, now) * Math.PI) / 2 : 0;
      // 숨은 돌판은 수정이 깨어나면 바닥에서 천천히 떠오르듯 나타난다
      const rv = cell.hidden !== undefined ? this.revealOf(i, now, cell.hidden) : 1;
      if (rv <= 0) return;
      ctx.save();
      ctx.globalAlpha = rv;
      ctx.translate(cx, cy);
      ctx.rotate(angle);
      ctx.scale(sc * (0.94 + 0.06 * ease(rv)), sc * (0.94 + 0.06 * ease(rv)));
      ctx.drawImage(art, -P / 2, -P / 2, P, P);
      const ga = glowAlpha(i);
      const [li, co] = this.lc(i, region);
      if (mirror) this.drawMirror(ctx, s, SX, i, ga, li, co, t);
      if (mask && ga > 0.01) {
        const g = glowArt(mask, SX, li, co);
        const gw = (g.width / SX) * s;
        ctx.globalAlpha = ga * rv;
        ctx.drawImage(g, -gw / 2, -gw / 2, gw, gw);
        ctx.globalAlpha = 1;
      }
      ctx.restore();
      // 빛은 늘 왼쪽 위에서: 명암은 돌지 않는다
      ctx.save(); ctx.globalAlpha = rv; ctx.translate(cx, cy); ctx.scale(sc, sc);
      ctx.drawImage(tileLighting(PX), -P / 2, -P / 2, P, P);
      ctx.restore();
      // 바람개비 돌판: 모서리의 작은 바람개비 (바람꽃으로만 돈다)
      if (cell.kind === 'tile' && cell.pinwheel) drawPinwheel(ctx, x + s * 0.8, y + s * 0.2, s * 0.11, rv, reduce ? 0 : now * 0.6 + i);
      // 숨은 돌판에 새겨진 고대 문양 (돌지 않는다)
      if (cell.mark !== undefined) {
        const ma = cell.hidden !== undefined ? rv : cell.markBy !== undefined ? this.revealOf(i, now, cell.markBy) : 1;
        drawRune(ctx, x + s * 0.21, y + s * 0.21, s * 0.12, cell.mark, RUNE_CORE, ma * 0.95);
      }
      // 누른 순간의 아주 옅은 테두리 빛 (UI 반응 0.25초)
      const press = Math.max(0, 1 - (now - this.pressAt[i]) / 0.25);
      if (press > 0) {
        ctx.save();
        ctx.strokeStyle = rgba(core, 0.35 * press); ctx.lineWidth = 2;
        ctx.beginPath(); roundRectPath(ctx, cx - P / 2 * sc, cy - P / 2 * sc, P * sc, P * sc, P * 0.15); ctx.stroke();
        ctx.restore();
      }
    });

    // 2.5층: 또 하나의 선율 — 돌판 모서리의 작은 들꽃. 빛이 지나면 피어나며 은은히 빛난다 (돌판과 함께 돌지 않음)
    def.bonus?.cells.forEach((i, k) => {
      const [x, y] = pos(i);
      const lit = this.litVal[i];
      const fx = x + s * 0.8, fy = y + s * 0.2;
      if (lit > 0.01) {
        const g = ctx.createRadialGradient(fx, fy, 0, fx, fy, s * 0.3);
        g.addColorStop(0, rgba(core, 0.45 * lit)); g.addColorStop(1, rgba(light, 0));
        ctx.fillStyle = g; ctx.fillRect(fx - s * 0.3, fy - s * 0.3, s * 0.6, s * 0.6);
      }
      const sway = reduce ? 0 : Math.sin(t * 1.2 + k * 1.7) * 0.08;
      canvasSprite(ctx, dimmed('devices/flower_white.png', 0.55), fx, fy, s * 0.26, 1 - lit * 0.9);
      if (lit > 0.01) sprite(ctx, 'devices/flower_white.png', fx, fy, s * (0.26 + 0.06 * lit), lit, sway);
    });

    // 3층: 장치 (광원·꽃봉오리·씨앗·덩굴·열매)
    def.cells.forEach((cell, i) => {
      const [x, y] = pos(i);
      const cx = x + s / 2, cy = y + s / 2;
      const ga = glowAlpha(i);
      let [light, core] = this.lc(i, region);
      switch (cell.kind) {
        case 'water': {
          // 거울에 꺾인 빛은 물 위를 곧게 건넌다
          const dirs = this.flowDirs[i];
          if (ga > 0.01 && dirs) {
            const shimmer = 0.75 + 0.25 * Math.sin(t * 3 + i);
            this.drawGlow(ctx, cx, cy, s, SX, dirs, ga * shimmer, light, core, 0.7);
          }
          break;
        }
        case 'filter': {
          // 꽃잎 필터: 지나가는 빛을 꽃잎 색으로 물들인다
          const [fl, fc] = this.ownColor(i, region);
          this.drawGroove(ctx, x, y, s, cell.open);
          if (ga > 0.01) this.drawGlow(ctx, cx, cy, s, SX, cell.open, ga, fl, fc, 0.85);
          if (ga > 0.01) {
            const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, s * 0.6);
            g.addColorStop(0, rgba(fl, 0.35 * ga)); g.addColorStop(1, rgba(fl, 0));
            ctx.fillStyle = g; ctx.fillRect(cx - s, cy - s, s * 2, s * 2);
          }
          const art = FILTER_ART[cell.color ?? 0];
          const spin = reduce ? 0 : Math.sin(t * 0.5 + i) * 0.06;
          if (!art || !sprite(ctx, art, cx, cy, s * 0.66, 0.92, spin)) drawColorGlyph(ctx, cx, cy, s * 0.22, cell.color ?? 0, fc, 0.9);
          drawColorGlyph(ctx, cx + s * 0.3, cy + s * 0.3, s * 0.09, cell.color ?? 0, fc, 0.85);
          break;
        }
        case 'bell': {
          // 종방울꽃: 빛이 지나면 울린다. 꽃 아래 작은 점이 선율 속 순서
          this.drawGroove(ctx, x, y, s, cell.open);
          if (ga > 0.01) this.drawGlow(ctx, cx, cy, s, SX, cell.open, ga, light, core, 0.85);
          const d = this.demo.find((q) => q.cell === i);
          const dp = d ? clamp01(1 - Math.abs(now - d.at - 0.3) / 0.45) : 0;
          const shine = Math.max(ga * 0.7, dp);
          if (shine > 0.01) {
            const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, s * 0.6);
            g.addColorStop(0, rgba(core, 0.45 * shine)); g.addColorStop(1, rgba(light, 0));
            ctx.fillStyle = g; ctx.fillRect(cx - s, cy - s, s * 2, s * 2);
          }
          const sway = reduce ? 0 : Math.sin(t * 1.4 + i) * 0.06 + dp * 0.12 * Math.sin(now * 12);
          canvasSprite(ctx, dimmed('devices/bellflower.png', 0.55), cx, cy - s * 0.04, s * 0.72, 1 - Math.max(ga, dp));
          sprite(ctx, 'devices/bellflower.png', cx, cy - s * 0.04, s * 0.72, Math.max(ga, dp), sway);
          const n = cell.order ?? 0;
          for (let k = 0; k < n; k++) {
            ctx.fillStyle = rgba(core, 0.55 + 0.4 * Math.max(ga, dp));
            ctx.beginPath(); ctx.arc(cx + (k - (n - 1) / 2) * s * 0.11, cy + s * 0.38, s * 0.035, 0, Math.PI * 2); ctx.fill();
          }
          break;
        }
        case 'wind': {
          // 바람꽃: 잎 화살이 바람 방향을 가리킨다. 탭하면 그 줄로 바람이 지나간다
          const ang = (this.displayRot(i, now) * Math.PI) / 2;
          const wa = this.windAt.get(i) ?? -10;
          const wp = (now - wa) / 1.1;
          if (wp >= 0 && wp < 1) this.drawWindStreak(ctx, b, i, wp, reduce);
          ctx.save(); ctx.translate(cx, cy); ctx.rotate(ang);
          ctx.fillStyle = 'rgba(236,246,214,0.85)'; ctx.strokeStyle = 'rgba(30,40,24,0.55)'; ctx.lineWidth = 1.2;
          const leaf = new Path2D();
          leaf.moveTo(0, -s * 0.46); leaf.quadraticCurveTo(s * 0.09, -s * 0.36, 0, -s * 0.26); leaf.quadraticCurveTo(-s * 0.09, -s * 0.36, 0, -s * 0.46);
          ctx.stroke(leaf); ctx.fill(leaf);
          ctx.restore();
          sprite(ctx, 'devices/windflower.png', cx, cy, s * 0.7, 1, reduce ? 0 : Math.sin(t * 2 + i) * 0.08 + (wp >= 0 && wp < 1 ? Math.sin(wp * Math.PI) * 0.25 : 0));
          break;
        }
        case 'crystal': {
          // 수정: 빛이 닿으면 깨어나 숨은 돌판과 문양을 드러낸다
          const k = cell.ref!;
          const rv = clamp01((now - this.revealStart[k]) / 1.2);
          const [cl, cc] = cell.color ? this.ownColor(i, region) : [RUNE, RUNE_CORE];
          this.drawGroove(ctx, x, y, s, cell.open);
          if (ga > 0.01) this.drawGlow(ctx, cx, cy, s, SX, cell.open, ga, light, core, 0.85);
          const breathe = reduce ? 1 : 0.85 + 0.15 * Math.sin(t * 1.1 + i);
          const aura = ctx.createRadialGradient(cx, cy, 0, cx, cy, s * 0.85);
          aura.addColorStop(0, rgba(cl, (0.12 + 0.3 * rv) * breathe)); aura.addColorStop(1, rgba(cl, 0));
          ctx.fillStyle = aura; ctx.fillRect(cx - s, cy - s, s * 2, s * 2);
          canvasSprite(ctx, dimmed('devices/crystal.png', 0.62), cx, cy - s * 0.05, s * 0.92, 1 - rv);
          if (rv > 0) sprite(ctx, 'devices/crystal.png', cx, cy - s * 0.05, s * 0.92, rv);
          // 깨어나는 조건: 거울 반사 문양(비스듬한 두 줄) 또는 색 문양
          if (cell.reveal === 'reflect') {
            ctx.save(); ctx.translate(cx + s * 0.3, cy + s * 0.3); ctx.rotate(-Math.PI / 4);
            ctx.strokeStyle = 'rgba(20,16,30,0.5)'; ctx.lineWidth = s * 0.05; ctx.lineCap = 'round';
            ctx.beginPath(); ctx.moveTo(-s * 0.09, 0); ctx.lineTo(s * 0.09, 0); ctx.stroke();
            ctx.strokeStyle = rgba(RUNE_CORE, 0.9); ctx.lineWidth = s * 0.025; ctx.stroke();
            ctx.beginPath(); ctx.arc(0, -s * 0.05, s * 0.04, Math.PI * 0.15, Math.PI * 0.85); ctx.stroke();
            ctx.restore();
          } else if (cell.color) drawColorGlyph(ctx, cx + s * 0.3, cy + s * 0.3, s * 0.1, cell.color, cc, 0.9);
          drawRune(ctx, cx - s * 0.32, cy + s * 0.32, s * 0.11, cell.mark ?? k, cc, 0.55 + 0.4 * rv);
          break;
        }
        case 'source': {
          // 빛샘: 엘프 잎 문양이 새겨진 둥근 룬 돌 (devices/source_runestone.png)
          // 숨 쉬듯 천천히 (약 4.5초 한 번)
          const pulse = 0.8 + 0.2 * Math.sin(t * 1.4 + i);
          [light, core] = this.ownColor(i, region);
          const aura = ctx.createRadialGradient(cx, cy, 0, cx, cy, s * (0.95 + 0.08 * pulse));
          aura.addColorStop(0, rgba(light, 0.42 * pulse)); aura.addColorStop(0.5, rgba(light, 0.14 * pulse)); aura.addColorStop(1, rgba(light, 0));
          ctx.fillStyle = aura; ctx.fillRect(cx - s * 1.2, cy - s * 1.2, s * 2.4, s * 2.4);
          this.drawStub(ctx, cx, cy, s, SX, cell.open, 1, light, core);
          if (!sprite(ctx, 'devices/source_runestone.png', cx, cy, P * 1.0)) {
            const rs = P * 0.78;
            ctx.drawImage(tileArt(0, 5 + i, Math.round(rs * dpr), 'fixed', unlit), cx - rs / 2, cy - rs / 2, rs, rs);
            ctx.save(); ctx.globalAlpha = pulse;
            ctx.drawImage(sourceGlyph(Math.round(rs * dpr), light, core), cx - rs / 2, cy - rs / 2, rs, rs);
            ctx.restore();
          }
          if (this.colored) drawColorGlyph(ctx, cx, cy - s * 0.02, s * 0.13, cell.color ?? 0, core, 0.9);
          break;
        }
        case 'target': {
          // 다른 색의 빛이 닿으면 길은 그 색으로 빛나지만 꽃봉오리는 그대로
          const arrive = this.light.dist[i] >= 0 ? 0.55 : 0;
          this.drawStub(ctx, cx, cy, s, SX, cell.open, Math.max(ga, arrive * Math.min(1, this.litVal[i] + 0.6)), light, core);
          const want = cell.color ?? 0;
          if (want) [light, core] = this.ownColor(i, region);
          // 빛이 이웃 칸까지 오면 꽃봉오리가 살짝 고개를 든다
          const near = this.nearLight(i);
          this.nearVal[i] += (near - this.nearVal[i]) * 0.08;
          const nv = this.nearVal[i];
          const sway = Math.sin(t * 0.9 + i) * (0.04 + 0.05 * nv);
          if (nv > 0.02 && ga < 0.99) {
            const g = ctx.createRadialGradient(cx, cy + s * 0.25, 0, cx, cy + s * 0.25, s * 0.55);
            g.addColorStop(0, rgba(light, 0.28 * nv * (1 - ga))); g.addColorStop(1, rgba(light, 0));
            ctx.fillStyle = g; ctx.fillRect(cx - s, cy - s * 0.5, s * 2, s * 1.5);
          }
          if (ga > 0.01) {
            const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, s * 0.8);
            g.addColorStop(0, rgba(light, 0.35 * ga)); g.addColorStop(1, rgba(light, 0));
            ctx.fillStyle = g; ctx.fillRect(cx - s, cy - s, s * 2, s * 2);
          }
          const tg = region.target ?? { bud: 'devices/bud.png', bloom: 'devices/flower_blue.png' };
          const op = this.litVal[i];
          if (want) {
            // 색 있는 꽃: 봉오리부터 그 색을 띠고, 같은 색의 빛에만 핀다. 아래에 색 문양
            canvasSprite(ctx, tinted(tg.bud, light, 0.55), cx, cy - s * 0.02 * nv, s * (0.68 + 0.06 * nv), 1 - op);
            const [bn, amt] = BLOOM_ART[want] ?? [tg.bloom, 0];
            if (op > 0) canvasSprite(ctx, tinted(bn, light, amt), cx, cy, s * (0.7 + 0.25 * ease(op)), ease(op));
            drawColorGlyph(ctx, cx + s * 0.3, cy + s * 0.32, s * 0.12, want, core, 0.95);
          } else {
            sprite(ctx, tg.bud, cx, cy + s * 0.36, s * (0.7 + 0.06 * nv), 1 - op, sway, 1);
            if (op > 0) sprite(ctx, tg.bloom, cx, cy, s * (0.7 + 0.25 * ease(op)), ease(op), sway * 0.5, 0.5);
          }
          // 이 꽃으로 이어지는 숨은 길의 문양 (수정이 깨어나면 또렷해진다)
          if (cell.mark !== undefined) drawRune(ctx, cx - s * 0.32, cy + s * 0.34, s * 0.13, cell.mark, RUNE_CORE, 0.35 + 0.6 * (cell.markBy !== undefined ? this.revealOf(i, now, cell.markBy) : 0));
          break;
        }
        case 'seed': {
          const mask = cellMask(def, this.st, i);
          this.drawGroove(ctx, x, y, s, mask);
          if (ga > 0.01) this.drawGlow(ctx, cx, cy, s, SX, mask, ga, light, core, 0.85);
          const g = clamp01((now - this.growStart[cell.ref!]) / 0.7);
          const land = cell.land ? this.landVal.get(i) ?? 0 : 1;
          if (cell.land && g <= 0) {
            // 날아온 씨앗이 내려앉을 자리: 어느 바람에 실려 오는지 작은 잎 화살
            ctx.save(); ctx.translate(cx, cy); ctx.rotate((cell.land.dir * Math.PI) / 2);
            ctx.strokeStyle = 'rgba(230,240,210,0.45)'; ctx.lineWidth = 1.5; ctx.setLineDash([2, 3]);
            ctx.beginPath(); ctx.arc(0, 0, s * 0.22, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
            ctx.fillStyle = 'rgba(230,240,210,0.6)';
            ctx.beginPath(); ctx.moveTo(0, -s * 0.36); ctx.lineTo(s * 0.05, -s * 0.28); ctx.lineTo(-s * 0.05, -s * 0.28); ctx.closePath(); ctx.fill();
            ctx.restore();
          }
          if (g < 1) sprite(ctx, 'devices/seed.png', cx, cy - (1 - land) * s * 0.3, s * 0.36 * (1 - g * 0.5), (1 - g) * land);
          if (g > 0) sprite(ctx, 'devices/sprout.png', cx, cy + s * 0.18, s * 0.5 * ease(g), 1, Math.sin(t * 1.1 + i) * 0.05, 1);
          break;
        }
        case 'vine': {
          const order = this.vineOrder.get(i) ?? 0;
          const g = clamp01((now - this.growStart[cell.ref!] - 0.3 - order * 0.35) / 0.8);
          if (g <= 0) {
            // 아직 덩굴이 없는 흙: 어디로 자랄지 아주 옅은 점선
            ctx.save(); ctx.setLineDash([2, 5]); ctx.strokeStyle = 'rgba(200,190,160,0.18)'; ctx.lineWidth = 1.5;
            ctx.translate(x, y); ctx.stroke(pathFor(cell.open, s)); ctx.restore();
          }
          drawVinePath(ctx, x, y, s, cell.open, g, i);
          if (g >= 1 && ga > 0.01) this.drawGlow(ctx, cx, cy, s, SX, cell.open, ga, light, core, 0.6);
          break;
        }
        case 'fruit': {
          const mask = cellMask(def, this.st, i);
          this.drawGroove(ctx, x, y, s, mask);
          if (ga > 0.01) this.drawGlow(ctx, cx, cy, s, SX, mask, ga, light, core, 0.85);
          const a = clamp01((now - this.awakeStart[cell.ref!]) / 1.2);
          if ((cell.color ?? 1) > 1) [light, core] = this.ownColor(i, region);
          if (a > 0) {
            const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, s * 0.9);
            g.addColorStop(0, rgba(light, 0.4 * a)); g.addColorStop(1, rgba(light, 0));
            ctx.fillStyle = g; ctx.fillRect(cx - s, cy - s, s * 2, s * 2);
          }
          const bob = Math.sin(t * 1.3 + i) * s * 0.02;
          canvasSprite(ctx, dimmed('devices/fruit.png', 0.4), cx, cy + bob, s * 0.56, 1 - a);
          if (a > 0) {
            if ((cell.color ?? 1) > 1) canvasSprite(ctx, tinted('devices/fruit_lantern.png', light, 0.5), cx, cy + bob, s * 0.62, a);
            else sprite(ctx, 'devices/fruit_lantern.png', cx, cy + bob, s * 0.62, a);
          }
          if ((cell.color ?? 1) > 1) drawColorGlyph(ctx, cx + s * 0.3, cy + s * 0.3, s * 0.1, cell.color!, core, 0.85);
          break;
        }
        case 'moss': {
          // 수정이 깨어나면 바닥에 새겨진 고대 문양이 떠오른다 (길의 단서)
          if (cell.mark !== undefined && cell.markBy !== undefined) {
            const ma = this.revealOf(i, now, cell.markBy);
            if (ma > 0) {
              const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, s * 0.4);
              g.addColorStop(0, rgba(RUNE, 0.25 * ma)); g.addColorStop(1, rgba(RUNE, 0));
              ctx.fillStyle = g; ctx.fillRect(cx - s / 2, cy - s / 2, s, s);
              drawRune(ctx, cx, cy, s * 0.2, cell.mark, RUNE_CORE, ma * 0.85);
            }
          }
          // 완성하면 이끼에 들꽃이 핀다
          const p = bloom(i);
          if (p > 0 && region.bloomFlowers?.length) {
            for (let k = 0; k < 2; k++) {
              const pk = clamp01(p * 1.6 - k * 0.4);
              if (pk <= 0) continue;
              const fl = region.bloomFlowers[Math.floor(hash(i * 5 + k) * region.bloomFlowers.length)];
              sprite(ctx, fl, x + s * (0.28 + 0.44 * hash(i + k * 9)), y + s * (0.3 + 0.4 * hash(i * 2 + k)), s * (0.3 + 0.12 * hash(k + i)) * ease(pk), 0.95);
            }
          }
          break;
        }
        default: break;
      }

      // 색 있는 빛은 길 위의 작은 문양으로도 구분한다
      if (this.colored && ga > 0.05 && (cell.kind === 'tile' || cell.kind === 'vine' || cell.kind === 'seed') && !(cell.kind === 'tile' && cell.shape === 'M')) {
        drawColorGlyph(ctx, cx, cy, s * 0.085, this.light.color[i], core, ga * 0.9);
      }
      // 선율이 지나가는 칸: 물결처럼 번지는 빛 고리
      const hl = (now - this.highlightAt[i]) / 0.9;
      if (hl >= 0 && hl < 1 && !reduce) {
        ctx.save();
        ctx.strokeStyle = rgba(core, 0.5 * (1 - hl)); ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(cx, cy, s * (0.25 + 0.4 * ease(hl)), 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
      }
    });

    // 4층: 길을 따라 흐르는 빛 알갱이
    if (!reduce) {
      def.cells.forEach((cell, i) => {
        if (this.litVal[i] < 0.95 || this.light.dist[i] < 0 || this.isRotating(i, now)) return;
        if (cell.kind === 'void' || cell.kind === 'moss' || cell.kind === 'water' || cell.kind === 'target') return;
        if (cell.kind === 'tile' && cell.shape === 'M') return;
        const [li, co] = this.lc(i, region);
        const mote = moteArt(SX, co, li);
        const mw = (mote.width / SX) * s;
        if (cell.kind === 'vine' && clamp01((now - this.growStart[cell.ref!] - 0.3 - (this.vineOrder.get(i) ?? 0) * 0.35) / 0.8) < 1) return;
        const mask = cell.kind === 'tile' || cell.kind === 'seed' || cell.kind === 'fruit' ? cellMask(def, this.st, i) : cell.open;
        if (!mask) return;
        const pts = flowPoints(mask, this.entry[i], hash(i * 7 + Math.floor(now * 0.8)));
        const [x, y] = pos(i);
        for (const off of [0, 0.34, 0.67]) {
          const u = (now * 0.8 + off) % 1;
          const [px, py] = pointOn(pts, u);
          ctx.globalAlpha = 0.75 * Math.sin(Math.PI * Math.min(1, u * 1.2 + 0.1)) + 0.25;
          ctx.drawImage(mote, x + px * s - mw / 2, y + py * s - mw / 2, mw, mw);
        }
        ctx.globalAlpha = 1;
      });
    }

    // 4.5층: 길이 새로 이어지는 순간, 빛의 머리가 홈을 따라 쭉 뻗어 나간다
    if (!reduce) {
      def.cells.forEach((cell, i) => {
        const lv = this.litVal[i];
        if (this.litGoal[i] !== 1 || lv <= 0.02 || lv >= 0.98 || this.light.dist[i] < 0) return;
        if (cell.kind === 'void' || cell.kind === 'moss' || (cell.kind === 'tile' && cell.shape === 'M')) return;
        const mask = cell.kind === 'tile' || cell.kind === 'seed' || cell.kind === 'fruit' ? cellMask(def, this.st, i) : cell.open;
        if (!mask) return;
        const [li, co] = this.lc(i, region);
        const [x, y] = pos(i);
        for (const pts of headPaths(mask, this.entry[i])) {
          const [px, py] = pointOn(pts, ease(lv));
          drawMote(ctx, x + px * s, y + py * s, s * 0.5, 0.85 * Math.sin(Math.PI * lv) + 0.15, li, co);
        }
      });
    }

    // 힌트: 포롱이 가리킨 돌판이 은은하게 두 번 숨 쉰다
    if (this.hintCell >= 0) {
      const hp = (now - this.hintAt) / 3.2;
      if (hp >= 0 && hp < 1) {
        const [x, y] = pos(this.hintCell);
        const a = Math.sin(hp * Math.PI * 4) ** 2 * (1 - hp) * 0.8;
        ctx.save();
        ctx.shadowColor = rgba(light, 0.8); ctx.shadowBlur = s * 0.25;
        ctx.strokeStyle = rgba(core, a); ctx.lineWidth = 2.5;
        ctx.beginPath(); roundRectPath(ctx, x + s * 0.03, y + s * 0.03, s * 0.94, s * 0.94, s * 0.15); ctx.stroke();
        ctx.restore();
      } else if (hp >= 1) this.hintCell = -1;
    }

    // 완성 순간: 판 전체가 따뜻해지고, 빛이 빛샘에서 목적지까지 한 번 물결처럼 지나간 뒤 목적지에서 둥근 빛이 퍼진다
    if (this.solvedAt >= 0) {
      const e = now - this.solvedAt;
      const warm = clamp01(e / 0.6) * 0.22;
      const W = def.span * s, cx = b.x + W / 2, cy = b.y + W / 2;
      const wg = ctx.createRadialGradient(cx, cy, 0, cx, cy, W * 0.7);
      wg.addColorStop(0, rgba(core, warm)); wg.addColorStop(1, rgba(light, 0));
      ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = wg; ctx.fillRect(b.x, b.y, W, W); ctx.restore();
      let maxD = 1;
      for (const d of this.light.dist) if (d > maxD) maxD = d;
      if (!reduce && e < 2.4) {
        // 물결: 0.9초 동안 빛샘에서 가장 먼 곳까지
        const head = (e / 0.9) * maxD;
        def.cells.forEach((_, i) => {
          const d = this.light.dist[i];
          if (d < 0) return;
          const k = Math.exp(-((head - d) ** 2) / 2.2);
          if (k < 0.03) return;
          const [x, y] = pos(i);
          drawMote(ctx, x + s / 2, y + s / 2, s * 0.62, 0.55 * k, light, core);
        });
      }
      for (const ti of def.targets) {
        const [x, y] = pos(ti);
        const tx = x + s / 2, ty = y + s / 2;
        const re = e - 0.75; // 물결이 닿은 뒤
        if (re > 0 && re < 1.6 && !reduce) {
          const p = ease(re / 1.6);
          ctx.save();
          ctx.strokeStyle = rgba(core, 0.5 * (1 - p)); ctx.lineWidth = s * 0.06 * (1 - p) + 1;
          ctx.shadowColor = rgba(light, 0.6); ctx.shadowBlur = s * 0.2;
          ctx.beginPath(); ctx.arc(tx, ty, s * (0.4 + 1.5 * p), 0, Math.PI * 2); ctx.stroke();
          ctx.restore();
        }
        // 목적지는 계속 은은하게 빛난다
        drawMote(ctx, tx, ty, s * 0.9, clamp01(re / 0.5) * (0.35 + 0.08 * Math.sin(t * 2)), light, core);
      }
    }

    // 완성: 꽃봉오리와 빛샘에서 빛이 뿌리처럼 번져 나간다
    if (this.bloomStart < Infinity) {
      if (!this.roots.length) this.makeRoots();
      const p0 = now - this.bloomStart;
      ctx.save();
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.shadowColor = rgba(light, 0.7); ctx.shadowBlur = s * 0.12;
      for (const r of this.roots) {
        const p = clamp01((p0 - r.delay) / 1.8);
        if (p <= 0) continue;
        const n = Math.max(2, Math.ceil(r.pts.length * ease(p)));
        // 뿌리는 끝으로 갈수록 가늘고 옅어진다
        for (let k = 1; k < n; k++) {
          const f = 1 - k / r.pts.length;
          ctx.strokeStyle = rgba(light, 0.6 * f + 0.1);
          ctx.lineWidth = s * (0.012 + 0.04 * f);
          ctx.beginPath();
          ctx.moveTo(b.x + r.pts[k - 1][0] * s, b.y + r.pts[k - 1][1] * s);
          ctx.lineTo(b.x + r.pts[k][0] * s, b.y + r.pts[k][1] * s);
          ctx.stroke();
        }
      }
      ctx.restore();
    }
  }

  /** 바람꽃이 보낸 바람이 줄을 따라 지나간다 (옅은 풀빛 선 몇 가닥) */
  private drawWindStreak(ctx: Ctx, b: BoardRect, i: number, p: number, reduce: boolean) {
    const def = this.def, s = b.cell;
    const line = windLine(def, this.st, i);
    if (!line.length) return;
    const d = DIR_OF_INDEX[this.st.rot[i] % 4];
    const [dx, dy] = d === N ? [0, -1] : d === S ? [0, 1] : d === E ? [1, 0] : [-1, 0];
    const c0 = def.cells[i];
    const len = line.length + 0.5;
    const head = reduce ? len : ease(p) * (len + 1);
    ctx.save();
    ctx.lineCap = 'round';
    for (let k = 0; k < 3; k++) {
      const off = (k - 1) * 0.22;
      const a = (reduce ? 0.3 : 0.45) * Math.sin(Math.PI * p);
      ctx.strokeStyle = `rgba(226,240,206,${a})`; ctx.lineWidth = s * 0.03;
      ctx.beginPath();
      const t0 = Math.max(0.5, head - 1.6), t1 = Math.min(len, head);
      for (let u = t0; u <= t1; u += 0.1) {
        const wob = Math.sin(u * 3 + k) * 0.06;
        const px = b.x + (c0.c + 1.5 + dx * u + (dy ? off + wob : 0)) * s;
        const py = b.y + (c0.r + 1.5 + dy * u + (dx ? off + wob : 0)) * s;
        if (u === t0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  /** 들어 올렸다 내려앉는 정도 (돌판이 제자리에 '앉는' 느낌) */
  private lift(i: number, now: number, reduce: boolean) {
    if (reduce || this.rotStart[i] < 0) return 0;
    const p = (now - this.rotStart[i]) / ROT_TIME;
    return p >= 0 && p < 1 ? Math.sin(p * Math.PI) : 0;
  }

  private drawWater(ctx: Ctx, x: number, y: number, s: number, t: number, i: number) {
    const im = img('environments/stream_water.jpg');
    ctx.save();
    ctx.beginPath(); roundRectPath(ctx, x + s * 0.03, y + s * 0.03, s * 0.94, s * 0.94, s * 0.18); ctx.clip();
    if (im) {
      const sw = im.naturalHeight * 0.9;
      const sx = (hash(i) * (im.naturalWidth - sw) + t * 6) % (im.naturalWidth - sw);
      ctx.drawImage(im, sx, 0, sw, sw, x, y, s, s);
    } else { ctx.fillStyle = '#2d4652'; ctx.fillRect(x, y, s, s); }
    ctx.fillStyle = 'rgba(14,24,36,0.25)'; ctx.fillRect(x, y, s, s);
    drawWaterShimmerCell(ctx, x, y, s, t, i);
    ctx.restore();
    // 가장자리 이끼 턱
    ctx.save();
    ctx.strokeStyle = 'rgba(70,90,60,0.6)'; ctx.lineWidth = s * 0.05;
    ctx.beginPath(); roundRectPath(ctx, x + s * 0.04, y + s * 0.04, s * 0.92, s * 0.92, s * 0.18); ctx.stroke();
    ctx.restore();
  }

  /**
   * 수정 거울 (돌판과 함께 도는 좌표계 안에서 그린다).
   * 회전 0 기준 '/' : 서↔북, 남↔동 두 갈래의 옅은 홈이 반사될 방향을 미리 보여 주고,
   * 빛이 지나는 갈래만 빛난다. 가운데 비스듬한 수정판.
   */
  private drawMirror(ctx: Ctx, s: number, SX: number, i: number, ga: number, light: RGB, core: RGB, t: number) {
    const rot = this.st.rot[i] % 4;
    const lit = rotateMask(this.flowDirs[i], 4 - rot); // 돌판 좌표계로
    ctx.save();
    ctx.translate(-s / 2, -s / 2);
    ctx.lineCap = 'round';
    for (const arc of [W | N, S | E]) {
      ctx.strokeStyle = 'rgba(14,12,10,0.4)'; ctx.lineWidth = s * 0.12; ctx.stroke(pathFor(arc, s));
      ctx.strokeStyle = 'rgba(200,214,226,0.2)'; ctx.lineWidth = s * 0.035; ctx.stroke(pathFor(arc, s));
    }
    ctx.restore();
    for (const arc of [W | N, S | E]) {
      if (ga > 0.01 && lit & arc) {
        const g = glowArt(arc, SX, light, core, 0.85);
        const gw = (g.width / SX) * s;
        ctx.globalAlpha = ga; ctx.drawImage(g, -gw / 2, -gw / 2, gw, gw); ctx.globalAlpha = 1;
      }
    }
    // 수정판: 왼쪽 아래 → 오른쪽 위
    const L = s * 0.36, wd = s * 0.085;
    ctx.save();
    ctx.rotate(-Math.PI / 4);
    const grad = ctx.createLinearGradient(0, -wd, 0, wd);
    grad.addColorStop(0, 'rgba(236,246,252,0.95)'); grad.addColorStop(0.5, 'rgba(160,190,212,0.95)'); grad.addColorStop(1, 'rgba(96,122,150,0.95)');
    ctx.shadowColor = 'rgba(0,0,0,0.35)'; ctx.shadowBlur = s * 0.04; ctx.shadowOffsetY = s * 0.015;
    ctx.fillStyle = grad;
    ctx.beginPath(); roundRectPath(ctx, -L, -wd / 2, L * 2, wd, wd / 2); ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = 'rgba(60,70,80,0.6)'; ctx.lineWidth = 1; ctx.stroke();
    // 나무 받침 두 개
    ctx.fillStyle = 'rgba(92,70,48,0.95)';
    for (const e of [-1, 1]) { ctx.beginPath(); ctx.arc(e * L, 0, wd * 0.62, 0, Math.PI * 2); ctx.fill(); }
    // 빛이 닿으면 수정판이 은은히 반짝인다
    if (ga > 0.01) {
      const sp = 0.5 + 0.5 * Math.sin(t * 2.4 + i);
      ctx.globalAlpha = ga * (0.5 + 0.4 * sp);
      ctx.fillStyle = rgba(core, 1);
      ctx.beginPath(); roundRectPath(ctx, -L * 0.8, -wd * 0.22, L * 1.6, wd * 0.44, wd * 0.22); ctx.fill();
    }
    ctx.restore();
  }

  private drawGroove(ctx: Ctx, x: number, y: number, s: number, mask: number) {
    if (!mask) return;
    ctx.save(); ctx.translate(x, y);
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(14,12,10,0.45)'; ctx.lineWidth = s * 0.16; ctx.stroke(pathFor(mask, s));
    ctx.strokeStyle = 'rgba(190,180,150,0.22)'; ctx.lineWidth = s * 0.04; ctx.stroke(pathFor(mask, s));
    ctx.restore();
  }

  private drawGlow(ctx: Ctx, cx: number, cy: number, s: number, SX: number, mask: number, a: number, light: Region['light'], core: Region['light'], width = 1) {
    const g = glowArt(mask, SX, light, core, width);
    const gw = (g.width / SX) * s;
    ctx.save(); ctx.globalAlpha = a; ctx.drawImage(g, cx - gw / 2, cy - gw / 2, gw, gw); ctx.restore();
  }

  /** 테두리 장치에서 판 쪽으로 이어지는 짧은 빛길 */
  private drawStub(ctx: Ctx, cx: number, cy: number, s: number, SX: number, open: number, a: number, light: Region['light'], core: Region['light']) {
    ctx.save(); ctx.translate(cx - s / 2, cy - s / 2);
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(14,12,10,0.4)'; ctx.lineWidth = s * 0.14; ctx.stroke(pathFor(open, s));
    ctx.restore();
    if (a > 0.01) this.drawGlow(ctx, cx, cy, s, SX, open, a, light, core, 0.9);
  }
}

/** 빛의 머리가 갈 길들: 들어온 쪽에서 나가는 쪽마다 하나씩 (갈래길이면 갈래마다) */
function headPaths(mask: number, entry: number): [number, number][][] {
  const n = [N, E, S, W].filter((d) => mask & d && d !== entry).length;
  if (n <= 1) return [flowPoints(mask, entry, 0)];
  return Array.from({ length: n }, (_, k) => flowPoints(mask, entry, (k + 0.5) / n));
}

function backOut(x: number) {
  const k = 1.4;
  return 1 + (k + 1) * (x - 1) ** 3 + k * (x - 1) ** 2;
}

function canvasSpriteAt(ctx: Ctx, c: HTMLCanvasElement, x: number, y: number, s: number) {
  ctx.drawImage(c, x, y, s, s);
}

const patches = new Map<string, HTMLCanvasElement>();
/** 이끼·흙 칸: 판석 위의 살짝 꺼진 자리 */
function patchArt(kind: 'moss' | 'soil', S: number, v: number): HTMLCanvasElement {
  const key = `${kind}|${S}|${v}`;
  let c = patches.get(key);
  if (c) return c;
  c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d')!;
  const r = S * 0.18, m = S * 0.05;
  ctx.beginPath(); roundRectPath(ctx, m, m, S - m * 2, S - m * 2, r); ctx.clip();
  const g = ctx.createRadialGradient(S * 0.45, S * 0.45, S * 0.05, S / 2, S / 2, S * 0.7);
  if (kind === 'moss') { g.addColorStop(0, 'rgba(86,100,70,0.6)'); g.addColorStop(1, 'rgba(38,48,38,0.6)'); }
  else { g.addColorStop(0, 'rgba(92,78,58,0.7)'); g.addColorStop(1, 'rgba(40,34,28,0.8)'); }
  ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
  for (let k = 0; k < (kind === 'moss' ? 26 : 40); k++) {
    const x = hash(k * 3 + v * 101) * S, y = hash(k * 5 + v * 77) * S, rr = S * (0.01 + hash(k + v) * 0.035);
    ctx.fillStyle = kind === 'moss'
      ? `rgba(${120 + hash(k) * 50},${150 + hash(k + 1) * 40},${90 + hash(k + 2) * 30},${0.06 + hash(k + 4) * 0.1})`
      : `rgba(${130 + hash(k) * 40},${110 + hash(k + 1) * 30},${80},${0.1 + hash(k + 4) * 0.15})`;
    ctx.beginPath(); ctx.arc(x, y, rr, 0, Math.PI * 2); ctx.fill();
  }
  if (kind === 'moss') {
    // 이끼 칸에 사는 것들: 풀잎 몇 포기, 세잎 클로버, 작은 돌멩이 (칸마다 다르게)
    const tuft = (tx: number, ty: number, n: number, hgt: number, seed: number) => {
      ctx.lineCap = 'round';
      for (let k = 0; k < n; k++) {
        const a = (hash(seed + k) - 0.5) * 1.1, len = hgt * (0.6 + 0.5 * hash(seed * 3 + k));
        const l = 0.8 + hash(seed + k * 7) * 0.4;
        ctx.strokeStyle = `rgba(${Math.round(136 * l)},${Math.round(152 * l)},${Math.round(106 * l)},0.55)`;
        ctx.lineWidth = Math.max(1, S * 0.018);
        ctx.beginPath(); ctx.moveTo(tx + (k - n / 2) * S * 0.012, ty);
        ctx.quadraticCurveTo(tx + Math.sin(a) * len * 0.3, ty - len * 0.6, tx + Math.sin(a) * len, ty - Math.cos(a) * len); ctx.stroke();
      }
    };
    const clover = (cx: number, cy: number, r: number, rot: number) => {
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(rot);
      for (let k = 0; k < 3; k++) {
        ctx.rotate((Math.PI * 2) / 3);
        ctx.fillStyle = 'rgba(126,144,104,0.5)';
        ctx.beginPath(); ctx.ellipse(0, -r * 0.55, r * 0.42, r * 0.5, 0, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    };
    const nT = 1 + Math.floor(hash(v * 9 + 1) * 2);
    for (let k = 0; k < nT; k++) tuft(S * (0.2 + 0.6 * hash(v * 13 + k)), S * (0.45 + 0.4 * hash(v * 17 + k)), 4 + Math.floor(hash(v + k) * 3), S * 0.17, v * 31 + k * 5);
    if (hash(v * 5 + 2) < 0.6) clover(S * (0.25 + 0.5 * hash(v * 19)), S * (0.25 + 0.5 * hash(v * 23)), S * 0.06, hash(v) * 6);
    for (let k = 0; k < 2; k++) {
      ctx.fillStyle = `rgba(150,150,150,${0.18 + 0.1 * hash(v + k * 3)})`;
      ctx.beginPath(); ctx.ellipse(S * (0.2 + 0.6 * hash(v * 29 + k)), S * (0.3 + 0.5 * hash(v * 37 + k)), S * 0.03, S * 0.02, 0, 0, Math.PI * 2); ctx.fill();
    }
  }
  // 위쪽 가장자리 그늘 (오목하게)
  const sh = ctx.createLinearGradient(0, 0, 0, S * 0.35);
  sh.addColorStop(0, 'rgba(6,10,8,0.3)'); sh.addColorStop(1, 'rgba(6,10,8,0)');
  ctx.fillStyle = sh; ctx.fillRect(0, 0, S, S * 0.35);
  patches.set(key, c);
  return c;
}

function drawWaterShimmerCell(ctx: Ctx, x: number, y: number, s: number, t: number, i: number) {
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  for (let k = 0; k < 4; k++) {
    const ly = y + s * (0.2 + 0.6 * hash(i * 9 + k));
    const len = s * (0.15 + 0.2 * hash(i + k * 3));
    const lx = x + ((hash(k * 13 + i) * s + t * (6 + k * 2)) % (s + len)) - len;
    ctx.strokeStyle = `rgba(200,224,236,${0.18 + 0.1 * Math.sin(t + k)})`;
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(lx, ly); ctx.lineTo(lx + len, ly); ctx.stroke();
  }
  // 이따금 잔물결
  const rp = (t * 0.25 + hash(i)) % 1;
  ctx.strokeStyle = `rgba(210,230,240,${0.25 * (1 - rp)})`;
  ctx.beginPath(); ctx.ellipse(x + s * (0.3 + 0.4 * hash(i + 5)), y + s * (0.35 + 0.3 * hash(i + 6)), s * 0.3 * rp, s * 0.14 * rp, 0, 0, Math.PI * 2); ctx.stroke();
  ctx.restore();
}

/** 바람개비 표시: 네 잎이 천천히 돈다 */
function drawPinwheel(ctx: Ctx, x: number, y: number, r: number, alpha: number, spin: number) {
  if (alpha <= 0.01) return;
  ctx.save();
  ctx.translate(x, y); ctx.rotate(spin); ctx.globalAlpha = alpha;
  for (let k = 0; k < 4; k++) {
    ctx.rotate(Math.PI / 2);
    const p = new Path2D();
    p.moveTo(0, 0); p.quadraticCurveTo(r * 0.9, -r * 0.2, r, -r); p.quadraticCurveTo(r * 0.3, -r * 0.7, 0, 0);
    ctx.fillStyle = k % 2 ? 'rgba(220,238,196,0.9)' : 'rgba(250,246,226,0.9)';
    ctx.strokeStyle = 'rgba(30,40,24,0.5)'; ctx.lineWidth = 1;
    ctx.fill(p); ctx.stroke(p);
  }
  ctx.restore();
}

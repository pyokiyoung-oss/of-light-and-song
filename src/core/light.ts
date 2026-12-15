// 빛 경로 계산과 장치(씨앗·덩굴·열매·거울·꽃잎 필터·수정) 반영, 완성 판정. 순수 로직.
import { COLOR_BIT, DIRS, type LightResult, type PuzzleDef, type PuzzleState } from './types';
import { cellMask, mirrorExit, opposite, step } from './puzzle';

const { plain: P, amber: A, rose: R, coral: C } = COLOR_BIT;

/** 섞인 빛의 색: 호박금빛 + 장밋빛 = 산호빛 (혼합 규칙은 이것 하나) */
export function mixColor(bits: number): number {
  if (!bits) return 0;
  if (bits & C || (bits & A && bits & R)) return C;
  if (bits & A) return A;
  if (bits & R) return R;
  return P;
}

const colorCache = new WeakMap<PuzzleDef, boolean>();
function hasColor(def: PuzzleDef): boolean {
  let v = colorCache.get(def);
  if (v === undefined) { v = def.cells.some((c) => (c.color ?? 0) > P); colorCache.set(def, v); }
  return v;
}

/** 종방울꽃 선율: 순서가 있는 꽃을 빛이 그 순서대로(광원에서 가까운 순) 모두 지났는가 */
export function songInOrder(def: PuzzleDef, dist: number[]): boolean {
  let prev = -1;
  for (const i of def.song) {
    if (dist[i] < 0 || dist[i] <= prev) return false;
    prev = dist[i];
  }
  return true;
}

const sideIdx = (d: number) => (d === 1 ? 0 : d === 2 ? 1 : d === 4 ? 2 : 3);

/**
 * 현재 상태 그대로 빛을 흘려 본다 (장치 상태는 바꾸지 않음).
 * 빛은 광원에서 나와 되돌아가지 않고 퍼진다. 돌판은 들어온 쪽을 뺀 모든 열린 쪽으로,
 * 거울은 짝이 되는 한쪽으로만 내보낸다. 거울에서 나온 빛은 물 위를 곧게 건넌다.
 */
export function traceLight(def: PuzzleDef, st: PuzzleState): LightResult {
  const n = def.cells.length;
  const dist = new Array<number>(n).fill(-1);
  const masks = def.cells.map((_, i) => cellMask(def, st, i));
  const flow: [number, number][] = [];
  const flowKey = new Map<number, number>();
  const at = (r: number, c: number) => (r < -1 || c < -1 || r > def.size || c > def.size ? -1 : (r + 1) * def.span + (c + 1));
  const isMirrorCell = (i: number) => def.cells[i].kind === 'tile' && def.cells[i].shape === 'M';
  const emitters = [...def.sources, ...def.fruits.filter((_, k) => st.awake[k])];

  /** 칸 a에서 d쪽으로 나간 빛이 도착하는 곳: 지나는 물 칸들과 도착 칸(없으면 -1) */
  const travel = (a: number, d: number): { water: number[]; b: number } => {
    const water: number[] = [];
    const [dr, dc] = step(d);
    let r = def.cells[a].r + dr, c = def.cells[a].c + dc;
    let b = at(r, c);
    if (isMirrorCell(a)) {
      while (b >= 0 && def.cells[b].kind === 'water') { water.push(b); r += dr; c += dc; b = at(r, c); }
    }
    if (b >= 0 && !(masks[b] & opposite(d))) b = -1;
    return { water, b };
  };
  /** 들어온 쪽(side, 0이면 스스로 내는 빛) → 나갈 쪽들 */
  const exits = (i: number, side: number): number[] => {
    const cell = def.cells[i];
    if (cell.kind === 'target') return [];
    if (isMirrorCell(i)) return side ? [mirrorExit(st.rot[i], side)] : [];
    return DIRS.filter((d) => masks[i] & d && d !== side);
  };
  const addFlow = (a: number, b: number) => {
    if (flowKey.has(a * n + b) || flowKey.has(b * n + a)) return;
    flowKey.set(a * n + b, flow.length);
    flow.push([a, b]);
  };

  // 1) 빛이 닿는 곳과 거리 (색과 상관없이 같다)
  const reflectHit = new Array<boolean>(n).fill(false);
  const seenState = new Set<number>();
  const queue: [number, number][] = [];
  for (const i of emitters) { dist[i] = 0; queue.push([i, 0]); }
  for (let q = 0; q < queue.length; q++) {
    const [a, side] = queue[q];
    for (const d of exits(a, side)) {
      const { water, b } = travel(a, d);
      let prev = a, k = dist[a];
      for (const w of water) {
        k++;
        if (dist[w] === -1) dist[w] = k;
        addFlow(prev, w); prev = w;
      }
      if (b < 0) continue;
      addFlow(prev, b);
      if (isMirrorCell(a)) reflectHit[b] = true;
      const inSide = opposite(d);
      const key = b * 16 + inSide;
      if (seenState.has(key)) continue;
      seenState.add(key);
      if (dist[b] === -1) dist[b] = k + 1;
      queue.push([b, inSide]);
    }
  }

  // 색이 없는 퍼즐은 색 계산을 건너뛴다 (힌트 표를 만들 때 수십만 번 부르므로)
  if (!hasColor(def)) {
    const color = dist.map((d) => (d >= 0 ? P : 0));
    const litTargets = def.targets.map((i) => dist[i] >= 0);
    const crystalLit = def.crystals.map((i) => dist[i] >= 0 && (def.cells[i].reveal !== 'reflect' || reflectHit[i]) && !def.cells[i].color);
    const songOk = songInOrder(def, dist);
    return { dist, flow, litTargets, solved: litTargets.every(Boolean) && songOk, color, flowColor: flow.map(() => P), crystalLit, songOk };
  }

  // 2) 빛의 색: 들어온 색이 더 바뀌지 않을 때까지 퍼뜨린다
  const inBits = new Array<number>(n * 4).fill(0);
  const cellBits = new Array<number>(n).fill(0);
  const edgeBits = new Map<number, number>();
  const mark = (a: number, b: number, bits: number) => {
    const key = flowKey.has(a * n + b) ? a * n + b : b * n + a;
    edgeBits.set(key, (edgeBits.get(key) ?? 0) | bits);
  };
  const work: number[] = [...emitters];
  const queued = new Array<boolean>(n).fill(false);
  emitters.forEach((i) => (queued[i] = true));
  while (work.length) {
    const a = work.shift()!;
    queued[a] = false;
    const cell = def.cells[a];
    const own = cell.kind === 'source' || (cell.kind === 'fruit' && st.awake[cell.ref!]) ? cell.color ?? P : 0;
    const sides = DIRS.map((d) => inBits[a * 4 + sideIdx(d)]);
    cellBits[a] |= own | sides.reduce((x, y) => x | y, 0);
    const outs: [number, number][] = [];
    if (cell.kind === 'source') {
      for (const d of exits(a, 0)) outs.push([d, own]);
    } else if (isMirrorCell(a)) {
      DIRS.forEach((s, k) => { if (sides[k]) outs.push([mirrorExit(st.rot[a], s), mixColor(sides[k])]); });
    } else if (cell.kind !== 'target') {
      for (const d of exits(a, 0)) {
        const others = own | DIRS.reduce((x, s, k) => (s !== d ? x | sides[k] : x), 0);
        if (!others) continue;
        outs.push([d, cell.kind === 'filter' ? cell.color! : mixColor(others)]);
      }
    }
    for (const [d, bits] of outs) {
      const { water, b } = travel(a, d);
      let prev = a;
      for (const w of water) { cellBits[w] |= bits; mark(prev, w, bits); prev = w; }
      if (b < 0) continue;
      mark(prev, b, bits);
      const slot = b * 4 + sideIdx(opposite(d));
      if ((inBits[slot] | bits) === inBits[slot]) continue;
      inBits[slot] |= bits;
      if (!queued[b]) { queued[b] = true; work.push(b); }
    }
  }
  for (const b of def.targets) cellBits[b] = DIRS.reduce((x, d) => x | inBits[b * 4 + sideIdx(d)], 0);

  const color = cellBits.map(mixColor);
  const flowColor = flow.map(([a, b]) => mixColor(edgeBits.get(a * n + b) ?? 0));
  const litTargets = def.targets.map((i) => dist[i] >= 0 && (!def.cells[i].color || color[i] === def.cells[i].color));
  const crystalLit = def.crystals.map((i) => {
    const cell = def.cells[i];
    return dist[i] >= 0 && (cell.reveal !== 'reflect' || reflectHit[i]) && (!cell.color || color[i] === cell.color);
  });
  const songOk = songInOrder(def, dist);
  return { dist, flow, litTargets, solved: litTargets.every(Boolean) && songOk, color, flowColor, crystalLit, songOk };
}

export interface SettleResult {
  state: PuzzleState;
  light: LightResult;
  /** 이번에 새로 자란 씨앗 번호 */
  grew: number[];
  /** 이번에 새로 깨어난 열매 번호 */
  woke: number[];
  /** 이번에 숨은 길이 드러난 수정 번호 */
  revealedNow: number[];
}

/**
 * 빛을 흘리고, 빛이 닿은 씨앗은 덩굴을 키우고 열매는 광원으로 깨운 뒤
 * 더 바뀌는 것이 없을 때까지 반복한다. 자란 덩굴·깨어난 열매는 빛을 끊어도 유지된다.
 */
export function settle(def: PuzzleDef, st: PuzzleState): SettleResult {
  let state = st;
  const grew: number[] = [], woke: number[] = [], revealedNow: number[] = [];
  for (;;) {
    const light = traceLight(def, state);
    let changed = false;
    let grown = state.grown, awake = state.awake, revealed = state.revealed;
    def.seeds.forEach((i, k) => {
      if (!grown[k] && light.dist[i] >= 0) {
        if (grown === state.grown) grown = grown.slice();
        grown[k] = true; grew.push(k); changed = true;
      }
    });
    def.fruits.forEach((i, k) => {
      if (!awake[k] && light.dist[i] >= 0) {
        if (awake === state.awake) awake = awake.slice();
        awake[k] = true; woke.push(k); changed = true;
      }
    });
    def.crystals.forEach((_, k) => {
      if (!revealed[k] && light.crystalLit[k]) {
        if (revealed === state.revealed) revealed = revealed.slice();
        revealed[k] = true; revealedNow.push(k); changed = true;
      }
    });
    if (!changed) return { state, light, grew, woke, revealedNow };
    state = { ...state, grown, awake, revealed };
  }
}

/** 선택 목표(또 하나의 선율) 달성 여부 */
export function bonusMet(def: PuzzleDef, light: LightResult): boolean {
  if (!def.bonus || !light.solved) return false;
  return def.bonus.cells.every((i) => light.dist[i] >= 0);
}

/**
 * 빛이 지나간 순서대로의 칸 목록 (광원에서 가까운 순).
 * 완성 선율 연주와 빛 퍼짐 연출에 쓴다.
 */
export function litOrder(def: PuzzleDef, light: LightResult): number[] {
  return def.cells
    .map((_, i) => i)
    .filter((i) => light.dist[i] >= 0)
    .sort((a, b) => light.dist[a] - light.dist[b] || a - b);
}

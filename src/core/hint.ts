// 포롱 힌트: 지금 상태에서 가장 적게 돌려 풀리는(또는 장치를 깨우는) 배치를 찾아, 먼저 돌릴 돌판 하나를 고른다. 순수 로직.
import { settle } from './light';
import { DISTINCT_ROTATIONS, isHiddenNow, tap } from './puzzle';
import { stateKey } from './solver';
import type { PuzzleDef, PuzzleState } from './types';

/** 장치 상태(덩굴·열매)별로 목표가 될 회전 배치들 */
export interface HintTable {
  /** key: 장치 상태 → 그 상태에서 바로 완성되는 배치들 */
  solve: Record<string, number[][]>;
  /** key: 장치 상태 → 장치를 새로 깨우는 배치들 (두 단계 퍼즐의 첫 걸음) */
  advance: Record<string, number[][]>;
}

export function flagsKey(st: Pick<PuzzleState, 'grown' | 'awake' | 'revealed'>): string {
  return st.grown.map(Number).join('') + '|' + st.awake.map(Number).join('') + '|' + st.revealed.map(Number).join('');
}

const MAX_KEEP = 4000;

/** 모든 장치 상태를 따라가며 목표 배치를 모은다 (검증기와 같은 탐색, 한 번만 계산) */
export function buildHintTable(def: PuzzleDef): HintTable {
  if (def.winds.length) return { solve: {}, advance: {} }; // 바람꽃 퍼즐은 그때그때 찾는다
  const tiles = def.rotatable;
  const radix = tiles.map((i) => DISTINCT_ROTATIONS[def.cells[i].shape!]);
  const total = radix.reduce((a, b) => a * b, 1);
  const table: HintTable = { solve: {}, advance: {} };
  const start = settle(def, { rot: def.initialRot.slice(), grown: def.seeds.map(() => false), awake: def.fruits.map(() => false), revealed: def.crystals.map(() => false) }).state;
  const queue = [start];
  const seen = new Set([flagsKey(start)]);
  while (queue.length) {
    const flags = queue.shift()!;
    const key = flagsKey(flags);
    const solve: number[][] = [], advance: number[][] = [];
    const rot = def.initialRot.slice();
    const digits = tiles.map(() => 0);
    tiles.forEach((i) => (rot[i] = 0));
    for (let n = 0; n < total; n++) {
      const res = settle(def, { rot, grown: flags.grown, awake: flags.awake, revealed: flags.revealed });
      const nk = flagsKey(res.state);
      if (res.light.solved) { if (solve.length < MAX_KEEP) solve.push(tiles.map((i) => rot[i])); }
      else if (nk !== key && advance.length < MAX_KEEP) advance.push(tiles.map((i) => rot[i]));
      if (nk !== key && !seen.has(nk)) { seen.add(nk); queue.push(res.state); }
      for (let k = 0; k < tiles.length; k++) {
        digits[k]++;
        if (digits[k] < radix[k]) { rot[tiles[k]] = digits[k]; break; }
        digits[k] = 0; rot[tiles[k]] = 0;
      }
    }
    table.solve[key] = solve;
    table.advance[key] = advance;
  }
  return table;
}

/** 지금 회전에서 목표 회전까지 탭 수 */
function taps(def: PuzzleDef, cell: number, cur: number, goal: number): number {
  const n = DISTINCT_ROTATIONS[def.cells[cell].shape!];
  if (n === 1) return 0;
  if (n === 2) return (((goal - cur) % 2) + 2) % 2;
  return (((goal - cur) % 4) + 4) % 4;
}

/**
 * 먼저 돌려 볼 돌판의 칸 번호. 이미 다 맞으면 -1.
 * 목표 배치 중 탭 수가 가장 적은 것을 고르고, 그 배치에서 빛이 먼저 닿는 쪽(광원 가까운 쪽) 돌판을 알려 준다.
 */
export function pickHint(def: PuzzleDef, table: HintTable, st: PuzzleState): number {
  if (def.winds.length) return pickHintByTaps(def, st);
  const key = flagsKey(st);
  const pools = [table.solve[key] ?? [], table.advance[key] ?? []];
  const tiles = def.rotatable;
  for (const pool of pools) {
    let best: number[] | null = null, bestCost = Infinity;
    for (const goal of pool) {
      let cost = 0;
      for (let k = 0; k < tiles.length && cost < bestCost; k++) if (!isHiddenNow(def, st, tiles[k])) cost += taps(def, tiles[k], st.rot[tiles[k]], goal[k]);
      if (cost < bestCost) { bestCost = cost; best = goal; }
    }
    if (!best || bestCost === 0) continue;
    const rot = st.rot.slice();
    tiles.forEach((i, k) => { if (!isHiddenNow(def, st, i)) rot[i] = best![k]; });
    const light = settle(def, { ...st, rot }).light;
    const wrong = tiles.filter((i, k) => !isHiddenNow(def, st, i) && taps(def, i, st.rot[i], best![k]) > 0);
    const dist = (i: number) => (light.dist[i] >= 0 ? light.dist[i] : 999);
    wrong.sort((a, b) => dist(a) - dist(b));
    return wrong[0];
  }
  return -1;
}

/** 바람꽃 퍼즐: 지금 상태에서 가장 적은 탭으로 완성되는 길을 찾아 그 첫 탭 (없으면 -1) */
export function pickHintByTaps(def: PuzzleDef, st: PuzzleState, limit = 200_000): number {
  const start = settle(def, st);
  if (start.light.solved) return -1;
  const seen = new Set([stateKey(def, start.state)]);
  // 넓이 우선: (상태, 첫 탭)
  let layer: { st: PuzzleState; first: number }[] = [{ st: start.state, first: -1 }];
  while (layer.length && seen.size < limit) {
    const next: typeof layer = [];
    for (const { st: s0, first } of layer) {
      for (const i of def.rotatable) {
        const res = settle(def, tap(def, s0, i));
        const f = first < 0 ? i : first;
        if (res.light.solved) return f;
        const k = stateKey(def, res.state);
        if (seen.has(k)) continue;
        seen.add(k);
        next.push({ st: res.state, first: f });
      }
    }
    layer = next;
  }
  return -1;
}

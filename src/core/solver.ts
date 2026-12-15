// 퍼즐 검증기. 모든 회전 조합과 장치 상태(덩굴·열매)를 탐색한다. 순수 로직.
import { settle, bonusMet, traceLight } from './light';
import { DISTINCT_ROTATIONS, cellMask, initialState, parsePuzzle, tap } from './puzzle';
import type { PuzzleDef, PuzzleJson, PuzzleState } from './types';

export interface VerifyReport {
  id: string;
  /** 처음 상태에서 끝까지 풀 수 있는가 */
  solvable: boolean;
  /** 서로 다른 빛의 길(빛이 지나는 칸과 그 칸의 모양) 수 */
  solutions: number;
  /** 처음 배치가 이미 완성인가 (그러면 안 된다) */
  solvedAtStart: boolean;
  /** 어떤 진행 중 상태에서도 다시 풀 수 있는가 (풀 수 없는 상태가 없는가) */
  alwaysSolvable: boolean;
  /** 한 번의 배치로는 안 되고, 장치를 먼저 깨운 뒤 길을 바꿔야 하는가 */
  needsTwoSteps: boolean;
  /** 선택 목표가 있으면 달성 가능 여부, 없으면 null */
  bonusReachable: boolean | null;
  /** 탐색한 회전 조합 수 */
  combos: number;
  errors: string[];
}

const MAX_COMBOS = 3_000_000;

function flagKey(st: PuzzleState): string {
  return st.grown.map(Number).join('') + '|' + st.awake.map(Number).join('') + '|' + st.revealed.map(Number).join('');
}

/** 회전 조합 전부를 돌며 콜백 (rot 배열을 제자리에서 바꾼다) */
function forEachCombo(def: PuzzleDef, base: number[], fn: (rot: number[]) => void): number {
  const tiles = def.rotatable;
  const radix = tiles.map((i) => DISTINCT_ROTATIONS[def.cells[i].shape!]);
  const total = radix.reduce((a, b) => a * b, 1);
  if (total > MAX_COMBOS) throw new Error(`${def.id}: 조합 ${total}개는 너무 많음 (돌판을 줄이거나 고정 돌판을 쓰세요)`);
  const rot = base.slice();
  const digits = tiles.map(() => 0);
  tiles.forEach((i) => (rot[i] = 0));
  for (let n = 0; n < total; n++) {
    fn(rot);
    for (let k = 0; k < tiles.length; k++) {
      digits[k]++;
      if (digits[k] < radix[k]) { rot[tiles[k]] = digits[k]; break; }
      digits[k] = 0; rot[tiles[k]] = 0;
    }
  }
  return total;
}

/** 상태 그래프의 열쇠: 돌릴 수 있는 칸·바람개비·바람꽃의 회전과 장치 상태 */
export function stateKey(def: PuzzleDef, st: PuzzleState): string {
  let k = '';
  def.cells.forEach((c, i) => {
    if (c.kind === 'wind') k += st.rot[i] % 4;
    else if (c.kind === 'tile' && !c.fixed) k += st.rot[i] % DISTINCT_ROTATIONS[c.shape!];
  });
  return k + '|' + flagKey(st);
}

const MAX_STATES = 400_000;

/**
 * 바람꽃 퍼즐 검증: 바람 한 번에 여러 돌판이 함께 돌므로 회전 조합이 아니라
 * 처음 상태에서 탭으로 닿을 수 있는 모든 상태를 넓혀 가며 확인한다.
 */
function verifyByGraph(def: PuzzleDef): VerifyReport {
  const errors: string[] = [];
  const taps = def.rotatable;
  const start = settle(def, initialState(def));
  const keys = new Map<string, number>();
  const states: PuzzleState[] = [];
  const solvedFlag: boolean[] = [];
  const back: number[][] = [];
  const add = (st: PuzzleState, solved: boolean) => {
    const k = stateKey(def, st);
    let id = keys.get(k);
    if (id === undefined) { id = states.length; keys.set(k, id); states.push(st); solvedFlag.push(solved); back.push([]); }
    return id;
  };
  add(start.state, start.light.solved);
  const solutionKeys = new Set<string>();
  let bonusReachable = false, directFromStart = false;
  const startFlags = { grown: start.state.grown, awake: start.state.awake, revealed: start.state.revealed };
  for (let q = 0; q < states.length; q++) {
    if (states.length > MAX_STATES) throw new Error(`${def.id}: 상태 ${states.length}개는 너무 많음`);
    const st = states[q];
    if (solvedFlag[q]) {
      const light = settle(def, st).light;
      solutionKeys.add(light.dist.map((d, i) => (d >= 0 ? `${i}:${cellMask(def, st, i)}${def.cells[i].shape === 'M' ? '/' + (st.rot[i] % 2) : ''}` : '')).filter(Boolean).join(','));
      if (def.bonus && bonusMet(def, light)) bonusReachable = true;
      if (!directFromStart && settle(def, { ...st, ...startFlags }).light.solved) directFromStart = true;
      continue; // 완성되면 그 자리에서 끝난다
    }
    for (const i of taps) {
      const res = settle(def, tap(def, st, i));
      const id = add(res.state, res.light.solved);
      back[id].push(q);
    }
  }
  // 완성 상태에서 거꾸로: 다시 풀 수 있는 상태들
  const can = solvedFlag.slice();
  const stack = solvedFlag.flatMap((v, k) => (v ? [k] : []));
  while (stack.length) { const k = stack.pop()!; for (const p of back[k]) if (!can[p]) { can[p] = true; stack.push(p); } }
  const solvable = can[0];
  const alwaysSolvable = can.every(Boolean);
  if (!solvable) errors.push('풀 수 없음');
  if (!alwaysSolvable) errors.push('풀 수 없게 되는 진행 상태가 있음');
  if (start.light.solved) errors.push('처음 배치가 이미 완성 상태');
  if (def.bonus && !bonusReachable) errors.push('선택 목표를 달성할 수 없음');
  if (def.kind === 'rest' && def.bonus) errors.push('쉼표 퍼즐에는 선택 목표를 넣지 않음');
  if (def.kind === 'finale' && def.bonus) errors.push('장 끝 스토리 퍼즐에는 선택 목표를 넣지 않음');
  return {
    id: def.id, solvable, solutions: solutionKeys.size, solvedAtStart: start.light.solved, alwaysSolvable,
    needsTwoSteps: solvable && !directFromStart, bonusReachable: def.bonus ? bonusReachable : null, combos: states.length, errors,
  };
}

export function verifyDef(def: PuzzleDef): VerifyReport {
  if (def.winds.length) return verifyByGraph(def);
  const errors: string[] = [];
  const start: PuzzleState = { rot: def.initialRot.slice(), grown: def.seeds.map(() => false), awake: def.fruits.map(() => false), revealed: def.crystals.map(() => false) };
  const startSettled = settle(def, start);
  const solvedAtStart = startSettled.light.solved;

  // 장치 상태(flag) 단위로 도달 가능한 상태를 넓혀 간다. 덩굴·열매는 되돌아가지 않으므로 유한하다.
  const seen = new Map<string, { grown: boolean[]; awake: boolean[]; revealed: boolean[]; solvable: boolean; next: Set<string> }>();
  const queue: PuzzleState[] = [startSettled.state];
  seen.set(flagKey(startSettled.state), { grown: startSettled.state.grown, awake: startSettled.state.awake, revealed: startSettled.state.revealed, solvable: false, next: new Set() });
  const solutionKeys = new Set<string>();
  let bonusReachable = false;
  let combos = 0;

  while (queue.length) {
    const flags = queue.shift()!;
    const entry = seen.get(flagKey(flags))!;
    combos += forEachCombo(def, flags.rot, (rot) => {
      const res = settle(def, { rot, grown: flags.grown, awake: flags.awake, revealed: flags.revealed });
      const key = flagKey(res.state);
      if (!seen.has(key)) {
        seen.set(key, { grown: res.state.grown, awake: res.state.awake, revealed: res.state.revealed, solvable: false, next: new Set() });
        queue.push({ rot: rot.slice(), grown: res.state.grown, awake: res.state.awake, revealed: res.state.revealed });
      }
      entry.next.add(key);
      if (res.light.solved) {
        entry.solvable = true;
        const sig = res.light.dist
          .map((d, i) => (d >= 0 ? `${i}:${cellMask(def, res.state, i)}${def.cells[i].shape === 'M' ? '/' + (rot[i] % 2) : ''}` : ''))
          .filter(Boolean)
          .join(',');
        solutionKeys.add(sig);
        if (def.bonus && bonusMet(def, res.light)) bonusReachable = true;
      }
    });
  }

  // 처음 장치 상태에서 한 번의 배치로 바로 완성되는 조합이 있는가
  let directFromStart = false;
  forEachCombo(def, start.rot, (rot) => {
    if (directFromStart) return;
    const lit = traceLight(def, { rot, grown: start.grown, awake: start.awake, revealed: start.revealed });
    if (lit.solved) directFromStart = true;
  });
  // 장치를 깨우면서 한 번에 완성되는 경우도 '한 번의 배치'로 친다
  if (!directFromStart) {
    forEachCombo(def, start.rot, (rot) => {
      if (directFromStart) return;
      if (settle(def, { rot, grown: start.grown, awake: start.awake, revealed: start.revealed }).light.solved) directFromStart = true;
    });
  }

  // 장치를 깨운 다음 상태에서 풀 수 있으면 지금 상태도 풀 수 있다 (고정점까지 전파)
  for (let changed = true; changed; ) {
    changed = false;
    for (const e of seen.values()) {
      if (!e.solvable && [...e.next].some((k) => seen.get(k)!.solvable)) { e.solvable = true; changed = true; }
    }
  }
  const solvable = seen.get(flagKey(startSettled.state))!.solvable;
  const alwaysSolvable = [...seen.values()].every((e) => e.solvable);
  if (!solvable) errors.push('풀 수 없음');
  if (!alwaysSolvable) errors.push('풀 수 없게 되는 진행 상태가 있음');
  if (solvedAtStart) errors.push('처음 배치가 이미 완성 상태');
  if (def.bonus && !bonusReachable) errors.push('선택 목표를 달성할 수 없음');
  if (def.kind === 'rest' && def.bonus) errors.push('쉼표 퍼즐에는 선택 목표를 넣지 않음');
  if (def.kind === 'finale' && def.bonus) errors.push('장 끝 스토리 퍼즐에는 선택 목표를 넣지 않음');

  return {
    id: def.id,
    solvable,
    solutions: solutionKeys.size,
    solvedAtStart,
    alwaysSolvable,
    needsTwoSteps: solvable && !directFromStart,
    bonusReachable: def.bonus ? bonusReachable : null,
    combos,
    errors,
  };
}

export function verifyPuzzle(json: PuzzleJson): VerifyReport {
  try {
    return verifyDef(parsePuzzle(json));
  } catch (e) {
    return {
      id: json.id, solvable: false, solutions: 0, solvedAtStart: false, alwaysSolvable: false,
      needsTwoSteps: false, bonusReachable: null, combos: 0, errors: [(e as Error).message],
    };
  }
}

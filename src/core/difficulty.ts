// 퍼즐 난이도 재기. 순수 로직.
// 검증기(solver.ts)는 "풀 수 있는가"를 본다. 여기서는 "얼마나 생각하게 하는가"를 숫자로 본다.
//  - 최소 탭 수: 처음 배치에서 완성까지 가장 짧은 탭 수 (장치를 깨우는 순서까지 포함)
//  - 아무렇게나 누르는 사람: 아무 돌판이나 눌러서 풀릴 때까지 걸리는 탭 수 (중앙값)
//  - 빛만 따라가는 사람: 빛이 닿은 곳 바로 옆 돌판만, 빛이 이어지게 돌리는 사람 (중앙값)
//    이 사람이 최소 탭 수 근처에서 풀면 "생각할 거리"가 없는 퍼즐이다.
import { settle } from './light';
import { DISTINCT_ROTATIONS, cellMask, initialState, isHiddenNow, opposite, rotateMask, BASE_MASK, step, tap } from './puzzle';
import { DIRS, type PuzzleDef, type PuzzleState } from './types';

export interface DifficultyReport {
  id: string;
  /** 처음 배치에서 완성까지 최소 탭 수 (찾지 못하면 -1) */
  minTaps: number;
  /** 빛만 따라가는 사람의 탭 수 중앙값 */
  follower: number;
  /** 빛만 따라가는 사람이 탭 상한 안에 푼 비율 */
  followerSolved: number;
  /** 아무렇게나 누르는 사람의 탭 수 중앙값 */
  random: number;
  /** 돌릴 수 있는 돌판 수 */
  tiles: number;
}

/** 상태를 숫자 하나로: 돌판 회전(서로 다른 회전 수 진법) + 장치 상태 비트 */
function encode(def: PuzzleDef, st: PuzzleState): number {
  let k = 0;
  for (const i of def.rotatable) {
    const c = def.cells[i];
    const n = c.kind === 'wind' ? 4 : DISTINCT_ROTATIONS[c.shape!];
    k = k * n + (st.rot[i] % n);
  }
  for (const f of [...st.grown, ...st.awake, ...st.revealed]) k = k * 2 + (f ? 1 : 0);
  return k;
}

/** 처음 배치에서 완성까지 최소 탭 수 (넓이 우선 탐색). limit개 상태를 넘으면 -1 */
export function minTaps(def: PuzzleDef, limit = 3_000_000): number {
  const start = settle(def, initialState(def));
  if (start.light.solved) return 0;
  let frontier: PuzzleState[] = [start.state];
  const seen = new Set<number>([encode(def, start.state)]);
  for (let depth = 1; frontier.length; depth++) {
    const next: PuzzleState[] = [];
    for (const st of frontier) {
      for (const i of def.rotatable) {
        if (isHiddenNow(def, st, i)) continue;
        const res = settle(def, tap(def, st, i));
        if (res.light.solved) return depth;
        const k = encode(def, res.state);
        if (seen.has(k)) continue;
        seen.add(k);
        next.push(res.state);
      }
    }
    if (seen.size > limit) return -1;
    frontier = next;
  }
  return -1;
}

/** 0~1 사이의 되풀이 가능한 난수 */
function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

function median(xs: number[]): number {
  const a = xs.slice().sort((p, q) => p - q);
  return a[Math.floor(a.length / 2)];
}

/** 칸 i가 '길이 이어질 만한 곳'인가 (판 밖·바위가 아니고, 돌판이나 장치나 목적지) */
function promising(def: PuzzleDef, i: number): boolean {
  if (i < 0) return false;
  const k = def.cells[i].kind;
  return k !== 'void' && k !== 'rock' && k !== 'moss' && k !== 'water';
}

function neighbor(def: PuzzleDef, i: number, d: number): number {
  const [dr, dc] = step(d);
  const r = def.cells[i].r + dr, c = def.cells[i].c + dc;
  if (r < -1 || c < -1 || r > def.size || c > def.size) return -1;
  return (r + 1) * def.span + (c + 1);
}

/**
 * 빛만 따라가는 사람: 빛이 닿은 칸에서 열린 쪽 바로 옆의 아직 빛이 안 닿은 돌판을 골라,
 * 빛을 받아 이어 갈 수 있는 방향(다른 쪽이 길이 될 만한 곳을 향하는 방향을 먼저)으로 돌린다.
 * 그런 돌판이 없으면 빛이 닿은 돌판 하나를 한 번 돌려 본다(다시 생각하기).
 */
function followerRun(def: PuzzleDef, seed: number, cap: number): number {
  const rand = rng(seed);
  let st = settle(def, initialState(def)).state;
  let taps = 0;
  while (taps < cap) {
    const res = settle(def, st);
    st = res.state;
    if (res.light.solved) return taps;
    const dist = res.light.dist;
    const cand: { i: number; side: number }[] = [];
    dist.forEach((dv, a) => {
      if (dv < 0) return;
      const m = cellMask(def, st, a);
      for (const d of DIRS) {
        if (!(m & d)) continue;
        const b = neighbor(def, a, d);
        if (b < 0 || dist[b] >= 0) continue;
        const cb = def.cells[b];
        if (cb.kind !== 'tile' || cb.fixed || cb.pinwheel || isHiddenNow(def, st, b)) continue;
        cand.push({ i: b, side: opposite(d) });
      }
    });
    if (cand.length) {
      const { i, side } = cand[Math.floor(rand() * cand.length)];
      const c = def.cells[i];
      const n = DISTINCT_ROTATIONS[c.shape!];
      // 빛을 받는 회전들 중에서 다른 쪽이 길이 될 만한 곳을 많이 향하는 회전
      let best: number[] = [], bestScore = -1;
      for (let r = 0; r < n; r++) {
        const m = rotateMask(BASE_MASK[c.shape!], r);
        if (!(m & side)) continue;
        let score = 0;
        for (const d of DIRS) if (m & d && d !== side && promising(def, neighbor(def, i, d))) score++;
        if (score > bestScore) { bestScore = score; best = [r]; } else if (score === bestScore) best.push(r);
      }
      if (!best.length) { st = tap(def, st, i); taps++; continue; }
      const want = best[Math.floor(rand() * best.length)];
      while (st.rot[i] % n !== want && taps < cap) { st = tap(def, st, i); taps++; }
      // 이미 빛을 받는 방향인데도 이어지지 않으면 (다음 칸이 막힘) 한 번 더 돌려 본다
      if (settle(def, st).light.dist[i] >= 0 && rand() < 0.3) { st = tap(def, st, i); taps++; }
    } else {
      const lit = def.rotatable.filter((i) => dist[i] >= 0 && !isHiddenNow(def, st, i));
      const pool = lit.length ? lit : def.rotatable.filter((i) => !isHiddenNow(def, st, i));
      st = tap(def, st, pool[Math.floor(rand() * pool.length)]);
      taps++;
    }
  }
  return cap;
}

function randomRun(def: PuzzleDef, seed: number, cap: number): number {
  const rand = rng(seed);
  let st = settle(def, initialState(def)).state;
  for (let taps = 0; taps < cap; taps++) {
    const pool = def.rotatable.filter((i) => !isHiddenNow(def, st, i));
    const res = settle(def, tap(def, st, pool[Math.floor(rand() * pool.length)]));
    st = res.state;
    if (res.light.solved) return taps + 1;
  }
  return cap;
}

export function difficulty(def: PuzzleDef, runs = 300): DifficultyReport {
  const CAP = 400;
  const fol = Array.from({ length: runs }, (_, k) => followerRun(def, 1000 + k, CAP));
  const rnd = Array.from({ length: runs }, (_, k) => randomRun(def, 5000 + k, 4000));
  return {
    id: def.id,
    minTaps: minTaps(def),
    follower: median(fol),
    followerSolved: fol.filter((x) => x < CAP).length / runs,
    random: median(rnd),
    tiles: def.rotatable.length,
  };
}

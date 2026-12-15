import { describe, expect, it } from 'vitest';
import { parsePuzzle, initialState, tap, rotateMask, cellIndex } from '../src/core/puzzle';
import { settle, traceLight, litOrder } from '../src/core/light';
import { N, E, S, W, type PuzzleJson } from '../src/core/types';
import { PUZZLES_BY_ID } from '../src/data/puzzles';

const line: PuzzleJson = {
  id: 't', chapter: 't', name: 't', kind: 'normal', size: 2,
  grid: ['I0 I1', '. .'],
  objects: [
    { type: 'source', r: 0, c: -1, open: 'E' },
    { type: 'target', r: 0, c: 2, open: 'W' },
  ],
};

describe('돌판 회전', () => {
  it('시계 방향 90도', () => {
    expect(rotateMask(N, 1)).toBe(E);
    expect(rotateMask(N | E, 1)).toBe(E | S);
    expect(rotateMask(W, 1)).toBe(N);
    expect(rotateMask(N | S, 2)).toBe(N | S);
  });
  it('탭은 회전 가능한 돌판만 돌린다', () => {
    const def = parsePuzzle({ ...line, grid: ['!I0 I1', '. .'] });
    const st = initialState(def);
    expect(tap(def, st, cellIndex(def, 0, 0))).toBe(st);
    expect(tap(def, st, cellIndex(def, 0, 1)).rot[cellIndex(def, 0, 1)]).toBe(2);
  });
});

describe('빛 경로', () => {
  it('연결되지 않으면 목적지에 닿지 않는다', () => {
    const def = parsePuzzle(line);
    const r = traceLight(def, initialState(def));
    expect(r.solved).toBe(false);
    expect(r.dist[cellIndex(def, 0, 0)]).toBe(-1);
  });
  it('이어지면 완성, 거리 순서대로 흐른다', () => {
    const def = parsePuzzle(line);
    const st = tap(def, initialState(def), cellIndex(def, 0, 0));
    const r = traceLight(def, st);
    expect(r.solved).toBe(true);
    expect(litOrder(def, r).map((i) => def.cells[i].c)).toEqual([-1, 0, 1, 2]);
  });
  it('양쪽이 모두 열려 있어야 빛이 건너간다', () => {
    const def = parsePuzzle({ ...line, grid: ['I1 L0', '. .'] });
    expect(traceLight(def, initialState(def)).dist[cellIndex(def, 0, 1)]).toBe(-1);
  });
});

describe('씨앗·덩굴·열매', () => {
  const json = PUZZLES_BY_ID['1-4'];
  const def = parsePuzzle(json);
  const at = (r: number, c: number) => cellIndex(def, r, c);
  const setRot = (st: ReturnType<typeof initialState>, r: number, c: number, v: number) => {
    const rot = st.rot.slice(); rot[at(r, c)] = v; return { ...st, rot };
  };

  it('씨앗에 빛이 닿으면 덩굴이 자라고 열매가 깨어난다', () => {
    let st = initialState(def);
    st = setRot(st, 1, 0, 3); // 서-북
    st = setRot(st, 0, 0, 1); // 동-남
    const res = settle(def, st);
    expect(res.state.grown).toEqual([true]);
    expect(res.state.awake).toEqual([true]);
    expect(res.grew).toEqual([0]);
    expect(res.woke).toEqual([0]);
  });

  it('빛을 끊어도 덩굴과 열매는 유지되고, 열매는 두 번째 광원이 된다', () => {
    let st = initialState(def);
    st = setRot(st, 1, 0, 3); st = setRot(st, 0, 0, 1);
    st = setRot(st, 2, 3, 0); st = setRot(st, 3, 3, 0);
    const first = settle(def, st);
    // 갈림 돌판을 아래로 돌려 씨앗 쪽 빛을 끊는다
    let st2 = setRot(first.state, 1, 0, 2);
    st2 = setRot(st2, 2, 0, 0); st2 = setRot(st2, 3, 0, 0); st2 = setRot(st2, 3, 1, 2);
    const second = settle(def, st2);
    expect(second.state.grown).toEqual([true]);
    // 갈림 돌판은 아래로 향해 있고, 씨앗 쪽은 열매에서 거꾸로 흘러온 빛만 받는다
    expect(second.light.dist[at(0, 1)]).toBeGreaterThan(second.light.dist[at(1, 3)]);
    expect(second.light.dist[at(1, 3)]).toBe(0); // 열매는 스스로 빛난다
    expect(second.light.solved).toBe(true);
  });

  it('한 번의 배치로는 1-4의 두 꽃을 동시에 피울 수 없다', () => {
    const st = settle(def, initialState(def)).state;
    expect(st.grown).toEqual([false]);
  });
});

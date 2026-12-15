// 2장 장치: 수정 거울(반사·물 건너기), 꽃잎 필터, 색 섞기
import { describe, expect, it } from 'vitest';
import { parsePuzzle, initialState, tap, cellIndex, mirrorExit } from '../src/core/puzzle';
import { traceLight, settle, mixColor } from '../src/core/light';
import { COLOR_BIT, N, E, S, W, type PuzzleJson } from '../src/core/types';

const { amber: A, rose: R, coral: C } = COLOR_BIT;

describe('수정 거울', () => {
  it('/ 와 \\ 의 꺾임', () => {
    expect(mirrorExit(0, W)).toBe(N);
    expect(mirrorExit(0, S)).toBe(E);
    expect(mirrorExit(1, W)).toBe(S);
    expect(mirrorExit(1, N)).toBe(E);
  });
  const json: PuzzleJson = {
    id: 'm', chapter: 't', name: 't', kind: 'normal', size: 3,
    grid: ['I1 M0 .', '. ~ .', '. ~ .'],
    objects: [{ type: 'source', r: 0, c: -1, open: 'E' }, { type: 'target', r: 3, c: 1, open: 'N' }],
  };
  it('탭하면 꺾는 방향이 바뀌고, 꺾인 빛은 물 위를 곧게 건넌다', () => {
    const def = parsePuzzle(json);
    let st = initialState(def);
    expect(traceLight(def, st).solved).toBe(false);
    st = tap(def, st, cellIndex(def, 0, 1));
    const r = traceLight(def, st);
    expect(r.solved).toBe(true);
    expect(r.dist[cellIndex(def, 1, 1)]).toBe(3);
    expect(r.dist[cellIndex(def, 3, 1)]).toBe(5);
  });
  it('거울을 거치지 않은 빛은 물을 건너지 못한다', () => {
    const def = parsePuzzle({ ...json, grid: ['I1 L2 .', '. ~ .', '. ~ .'] });
    const r = traceLight(def, initialState(def));
    expect(r.dist[cellIndex(def, 0, 1)]).toBe(2);
    expect(r.dist[cellIndex(def, 1, 1)]).toBe(-1);
  });
  it('양면 거울은 두 빛을 섞지 않고 따로 꺾는다', () => {
    const def = parsePuzzle({
      id: 'm2', chapter: 't', name: 't', kind: 'normal', size: 1, grid: ['M0'],
      objects: [
        { type: 'source', r: 0, c: -1, open: 'E', color: 'amber' }, { type: 'source', r: 0, c: 1, open: 'W', color: 'rose' },
        { type: 'target', r: -1, c: 0, open: 'S', color: 'amber' }, { type: 'target', r: 1, c: 0, open: 'N', color: 'rose' },
      ],
    });
    const r = traceLight(def, initialState(def));
    expect(r.litTargets).toEqual([true, true]);
  });
});

describe('꽃잎 필터와 색 섞기', () => {
  it('섞기 규칙은 호박금빛 + 장밋빛 = 산호빛 하나', () => {
    expect(mixColor(A | R)).toBe(C);
    expect(mixColor(A)).toBe(A);
    expect(mixColor(R | C)).toBe(C);
    expect(mixColor(0)).toBe(0);
  });
  const base: PuzzleJson = {
    id: 'f', chapter: 't', name: 't', kind: 'normal', size: 1, grid: ['@'],
    objects: [
      { type: 'source', r: 0, c: -1, open: 'E', color: 'amber' },
      { type: 'filter', r: 0, c: 0, open: 'WE', color: 'rose' },
      { type: 'target', r: 0, c: 1, open: 'W', color: 'rose' },
    ],
  };
  it('꽃은 같은 색의 빛에만 핀다, 필터를 지나면 색이 바뀐다', () => {
    const def = parsePuzzle(base);
    expect(traceLight(def, initialState(def)).solved).toBe(true);
    const amberOnly = parsePuzzle({ ...base, objects: [base.objects[0], { ...base.objects[1], color: 'amber' } as never, base.objects[2]] });
    const r = traceLight(amberOnly, initialState(amberOnly));
    expect(r.dist[cellIndex(amberOnly, 0, 1)]).toBeGreaterThan(0);
    expect(r.solved).toBe(false);
  });
  it('두 빛이 만나면 산호빛 꽃이 핀다', () => {
    const def = parsePuzzle({
      id: 'c', chapter: 't', name: 't', kind: 'normal', size: 1, grid: ['T1'],
      objects: [
        { type: 'source', r: 0, c: -1, open: 'E', color: 'amber' }, { type: 'source', r: 0, c: 1, open: 'W', color: 'rose' },
        { type: 'target', r: 1, c: 0, open: 'N', color: 'coral' },
      ],
    });
    expect(traceLight(def, initialState(def)).solved).toBe(true);
  });
  it('깨어난 열매는 자기 색의 빛을 낸다', () => {
    const def = parsePuzzle({
      id: 'o', chapter: 't', name: 't', kind: 'normal', size: 2, grid: ['@ I0', '. .'],
      objects: [
        { type: 'source', r: 0, c: -1, open: 'E', color: 'amber' },
        { type: 'fruit', r: 0, c: 0, open: 'WE', color: 'rose' },
        { type: 'target', r: 0, c: 2, open: 'W', color: 'coral' },
      ],
    });
    let st = initialState(def);
    expect(settle(def, st).light.solved).toBe(false);
    st = tap(def, st, cellIndex(def, 0, 1));
    const res = settle(def, st);
    expect(res.woke).toEqual([0]);
    expect(res.light.solved).toBe(true);
  });
});
void N; void E; void S; void W;

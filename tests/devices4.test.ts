// 4장 장치: 종방울꽃(선율 순서), 바람꽃(바람개비 정렬), 날아온 씨앗
import { describe, expect, it } from 'vitest';
import { parsePuzzle, initialState, tap, cellIndex, cellMask, alignRot } from '../src/core/puzzle';
import { traceLight, settle } from '../src/core/light';
import { verifyPuzzle } from '../src/core/solver';
import { pickHint, buildHintTable } from '../src/core/hint';
import { pathToMelody } from '../src/core/melody';
import { E, N, S, W, type PuzzleJson } from '../src/core/types';

describe('종방울꽃', () => {
  // 광원 → (0,0) 꽃1 → (0,1) T → 위/아래 갈래. 꽃2는 (0,2), 꽃3은 (1,1)
  const json: PuzzleJson = {
    id: 'b', chapter: 't', name: 't', kind: 'normal', size: 3,
    grid: ['@ I1 @', '. . .', '. . .'],
    objects: [
      { type: 'source', r: 0, c: -1, open: 'E' },
      { type: 'bell', r: 0, c: 0, open: 'WE', note: 5, order: 1 },
      { type: 'bell', r: 0, c: 2, open: 'WE', note: 7, order: 2 },
      { type: 'target', r: 0, c: 3, open: 'W' },
    ],
  };
  it('순서대로 빛이 지나면 선율이 완성된다', () => {
    const def = parsePuzzle(json);
    const r = traceLight(def, initialState(def));
    expect(r.songOk).toBe(true);
    expect(r.solved).toBe(true);
  });
  it('순서가 거꾸로면 꽃이 피어도 완성되지 않는다', () => {
    const def = parsePuzzle({ ...json, objects: json.objects.map((o) => (o.type === 'bell' ? { ...o, order: o.c === 0 ? 2 : 1 } : o)) });
    const r = traceLight(def, initialState(def));
    expect(r.litTargets).toEqual([true]);
    expect(r.songOk).toBe(false);
    expect(r.solved).toBe(false);
  });
  it('꽃의 음은 완성 선율에 그대로 들어간다', () => {
    const def = parsePuzzle(json);
    const st = initialState(def);
    const notes = pathToMelody(def, st, traceLight(def, st));
    expect(notes.filter((n) => def.cells[n.cell].kind === 'bell').map((n) => n.degree)).toEqual([5, 7]);
  });
  it('순서 번호는 1부터 빠짐없이', () => {
    expect(() => parsePuzzle({ ...json, objects: json.objects.map((o) => (o.type === 'bell' ? { ...o, order: o.c === 0 ? 1 : 3 } : o)) })).toThrow();
  });
});

describe('바람꽃과 바람개비 돌판', () => {
  // (0,0) 바람꽃(처음 북쪽) → 동쪽으로 바꾸면 같은 줄 (0,1)(0,2) 바람개비가 가로로 정렬
  const json: PuzzleJson = {
    id: 'w', chapter: 't', name: 't', kind: 'normal', size: 3,
    grid: ['@ *I0 *L0', '. . I0', '. . I0'],
    objects: [
      { type: 'wind', r: 0, c: 0, dir: 'N' },
      { type: 'source', r: -1, c: 1, open: 'S' },
      { type: 'target', r: 3, c: 2, open: 'N' },
    ],
  };
  it('바람개비 돌판은 직접 돌릴 수 없다', () => {
    const def = parsePuzzle(json);
    const st = initialState(def);
    expect(tap(def, st, cellIndex(def, 0, 1))).toBe(st);
  });
  it('바람꽃을 탭하면 방향이 90도 바뀌고 그 줄의 바람개비가 바람 방향으로 정렬된다', () => {
    const def = parsePuzzle(json);
    const st = tap(def, initialState(def), cellIndex(def, 0, 0));
    expect(st.rot[cellIndex(def, 0, 0)]).toBe(1); // 동
    expect(st.rot[cellIndex(def, 0, 1)]).toBe(alignRot('I', 1));
    expect(st.rot[cellIndex(def, 0, 2)]).toBe(alignRot('L', 1));
    expect(cellMask(def, st, cellIndex(def, 0, 2))).toBe(E | S);
  });
  it('바위가 바람을 막는다', () => {
    const def = parsePuzzle({ ...json, grid: ['@ # *L0', '. . I0', '. . I0'], objects: [...json.objects.filter((o) => o.type !== 'source'), { type: 'source', r: 0, c: 3, open: 'W' }] });
    const st = tap(def, initialState(def), cellIndex(def, 0, 0));
    expect(st.rot[cellIndex(def, 0, 2)]).toBe(0);
  });
  it('검증기와 힌트는 바람의 효과까지 따라간다', () => {
    const j: PuzzleJson = { ...json, grid: ['@ . *L3', '. . I0', '. . I0'], objects: [json.objects[0], { type: 'source', r: 0, c: 3, open: 'W' }, json.objects[2]] };
    // L3(서북) → 바람 남쪽(L2: 남서)이면 광원(동쪽)과 안 맞고, 동쪽(L1: 동남)이면 맞는다
    const rep = verifyPuzzle(j);
    expect(rep.errors).toEqual([]);
    expect(rep.solvable).toBe(true);
    const def = parsePuzzle(j);
    const st = initialState(def);
    expect(pickHint(def, buildHintTable(def), st)).toBe(cellIndex(def, 0, 0));
    expect(settle(def, tap(def, st, cellIndex(def, 0, 0))).light.solved).toBe(true);
  });
});

describe('날아온 씨앗', () => {
  // 바람꽃이 동쪽으로 불 때만 (1,1)에 씨앗이 내려앉는다. 빛이 닿으면 자라 남는다
  const json: PuzzleJson = {
    id: 's', chapter: 't', name: 't', kind: 'normal', size: 3,
    grid: ['. I0 .', '@ @ .', '. v .'],
    objects: [
      { type: 'source', r: -1, c: 1, open: 'S' },
      { type: 'wind', r: 1, c: 0, dir: 'N' },
      { type: 'seed', r: 1, c: 1, open: 'N', grow: { open: 'NS', vines: [{ r: 2, c: 1, open: 'NS' }] }, land: { wind: 0, dir: 'E' } },
      { type: 'target', r: 3, c: 1, open: 'N' },
    ],
  };
  it('바람이 다른 쪽이면 씨앗이 없고, 맞으면 내려앉아 자란다. 자란 뒤에는 바람을 바꿔도 남는다', () => {
    const def = parsePuzzle(json);
    const w = cellIndex(def, 1, 0), sd = cellIndex(def, 1, 1);
    let st = initialState(def);
    expect(cellMask(def, st, sd)).toBe(0);
    const r = settle(def, tap(def, st, w));
    expect(r.state.grown).toEqual([true]);
    expect(r.light.solved).toBe(true);
    st = tap(def, r.state, w);
    expect(cellMask(def, st, sd)).toBe(N | S);
    void W; void S;
  });
});

// 3장 장치: 수정과 숨은 길 (반사광 수정, 색 수정, 문양)
import { describe, expect, it } from 'vitest';
import { parsePuzzle, initialState, tap, cellIndex, isHiddenNow } from '../src/core/puzzle';
import { traceLight, settle } from '../src/core/light';
import { verifyPuzzle } from '../src/core/solver';
import type { PuzzleJson } from '../src/core/types';

// 빛 → (0,0) 직선 → (0,1) 수정 → (0,2) 숨은 직선 → 오른쪽 꽃
const base: PuzzleJson = {
  id: 'c', chapter: 't', name: 't', kind: 'normal', size: 3,
  grid: ['I0 @ ?I0', '. . .', '. . .'],
  objects: [
    { type: 'source', r: 0, c: -1, open: 'E' },
    { type: 'crystal', r: 0, c: 1, open: 'WE', hidden: [{ r: 0, c: 2 }], marks: [{ r: 1, c: 1 }] },
    { type: 'target', r: 0, c: 3, open: 'W', glyph: 0 },
  ],
};

describe('수정과 숨은 길', () => {
  it('드러나기 전 숨은 돌판은 빛이 지나가지 않고 돌릴 수도 없다', () => {
    const def = parsePuzzle(base);
    const st = initialState(def);
    const h = cellIndex(def, 0, 2);
    expect(isHiddenNow(def, st, h)).toBe(true);
    expect(tap(def, st, h)).toBe(st);
    expect(traceLight(def, st).dist[h]).toBe(-1);
  });
  it('빛이 수정에 닿으면 숨은 돌판이 드러나고, 빛을 끊어도 유지된다', () => {
    const def = parsePuzzle(base);
    let st = tap(def, initialState(def), cellIndex(def, 0, 0)); // I0 → I1
    const r = settle(def, st);
    expect(r.revealedNow).toEqual([0]);
    expect(r.state.revealed).toEqual([true]);
    expect(r.light.solved).toBe(false); // 드러난 돌판은 아직 세로
    st = tap(def, r.state, cellIndex(def, 0, 2));
    expect(settle(def, st).light.solved).toBe(true);
    // 빛을 끊어도 드러난 길은 남는다
    st = tap(def, st, cellIndex(def, 0, 0));
    const r2 = settle(def, st);
    expect(r2.state.revealed).toEqual([true]);
    expect(isHiddenNow(def, r2.state, cellIndex(def, 0, 2))).toBe(false);
  });
  it('문양은 숨은 돌판·표시 칸·꽃에 같은 수정 번호로 새겨진다', () => {
    const def = parsePuzzle(base);
    expect(def.cells[cellIndex(def, 0, 2)].mark).toBe(0);
    expect(def.cells[cellIndex(def, 1, 1)].mark).toBe(0);
    expect(def.cells[cellIndex(def, 0, 3)].mark).toBe(0);
    expect(def.cells[cellIndex(def, 0, 3)].markBy).toBe(0);
    expect(def.cells[cellIndex(def, 1, 1)].markBy).toBe(0);
  });
  it('반사광 수정은 거울에서 꺾여 온 빛으로만 깨어난다', () => {
    const json: PuzzleJson = {
      id: 'cr', chapter: 't', name: 't', kind: 'normal', size: 3,
      grid: ['M1 . .', '@ . .', '?I0 . .'],
      objects: [
        { type: 'source', r: 0, c: -1, open: 'E' },
        { type: 'crystal', r: 1, c: 0, open: 'NS', reveal: 'reflect', hidden: [{ r: 2, c: 0 }] },
        { type: 'target', r: 3, c: 0, open: 'N' },
      ],
    };
    const def = parsePuzzle(json);
    expect(settle(def, initialState(def)).state.revealed).toEqual([true]);
    // 위에서 곧게 내려온 빛으로는 깨어나지 않는다
    const straight = parsePuzzle({ ...json, grid: ['I0 . .', '@ . .', '?I0 . .'], objects: [{ type: 'source', r: -1, c: 0, open: 'S' }, ...json.objects.slice(1)] });
    expect(settle(straight, initialState(straight)).state.revealed).toEqual([false]);
  });
  it('색 수정은 그 색의 빛으로만 깨어난다', () => {
    const json: PuzzleJson = {
      id: 'cc', chapter: 't', name: 't', kind: 'normal', size: 3,
      grid: ['I1 @ @', '. . ?I0', '. . .'],
      objects: [
        { type: 'source', r: 0, c: -1, open: 'E', color: 'amber' },
        { type: 'filter', r: 0, c: 1, open: 'WE', color: 'rose' },
        { type: 'crystal', r: 0, c: 2, open: 'WS', color: 'rose', hidden: [{ r: 1, c: 2 }] },
        { type: 'target', r: 3, c: 2, open: 'N' },
      ],
    };
    const def = parsePuzzle(json);
    expect(settle(def, initialState(def)).state.revealed).toEqual([true]);
    const amber = parsePuzzle({ ...json, objects: json.objects.map((o) => (o.type === 'filter' ? { ...o, color: 'amber' as const } : o)) });
    expect(settle(amber, initialState(amber)).state.revealed).toEqual([false]);
  });
  it('검증기는 숨은 길을 드러낸 뒤의 상태까지 탐색한다', () => {
    const rep = verifyPuzzle(base);
    expect(rep.errors).toEqual([]);
    expect(rep.solvable).toBe(true);
    expect(rep.needsTwoSteps).toBe(false);
  });
  it('숨은 돌판은 반드시 어느 수정에 속해야 한다', () => {
    expect(() => parsePuzzle({ ...base, objects: base.objects.filter((o) => o.type !== 'crystal'), grid: ['I0 . ?I0', '. . .', '. . .'] })).toThrow();
  });
});

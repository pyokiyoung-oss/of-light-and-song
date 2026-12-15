import { describe, expect, it } from 'vitest';
import { verifyPuzzle } from '../src/core/solver';
import type { PuzzleJson } from '../src/core/types';

const base: PuzzleJson = {
  id: 't', chapter: 't', name: 't', kind: 'normal', size: 2,
  grid: ['I0 I1', '. .'],
  objects: [
    { type: 'source', r: 0, c: -1, open: 'E' },
    { type: 'target', r: 0, c: 2, open: 'W' },
  ],
};

describe('퍼즐 검증기', () => {
  it('풀 수 있는 퍼즐과 해답 수', () => {
    const r = verifyPuzzle(base);
    expect(r.solvable).toBe(true);
    expect(r.solutions).toBe(1);
    expect(r.errors).toEqual([]);
  });
  it('풀 수 없는 퍼즐을 잡아낸다', () => {
    const r = verifyPuzzle({ ...base, grid: ['I0 ~', '. .'] });
    expect(r.solvable).toBe(false);
    expect(r.errors).toContain('풀 수 없음');
  });
  it('처음부터 완성된 퍼즐을 잡아낸다', () => {
    expect(verifyPuzzle({ ...base, grid: ['I1 I1', '. .'] }).errors).toContain('처음 배치가 이미 완성 상태');
  });
  it('해답이 여러 개인 경우를 센다', () => {
    const r = verifyPuzzle({
      ...base, size: 2, grid: ['T0 T0', 'T0 T0'],
      objects: [
        { type: 'source', r: 0, c: -1, open: 'E' },
        { type: 'target', r: 1, c: 2, open: 'W' },
      ],
    });
    expect(r.solvable).toBe(true);
    expect(r.solutions).toBeGreaterThan(1);
  });
  it('선택 목표 달성 가능 여부', () => {
    const ok = verifyPuzzle({ ...base, bonus: { type: 'visitAll', cells: [{ r: 0, c: 1 }] } });
    expect(ok.bonusReachable).toBe(true);
    const no = verifyPuzzle({ ...base, bonus: { type: 'visitAll', cells: [{ r: 1, c: 1 }] } });
    expect(no.bonusReachable).toBe(false);
    expect(no.errors).toContain('선택 목표를 달성할 수 없음');
  });
  it('잘못된 JSON은 오류로 보고한다', () => {
    expect(verifyPuzzle({ ...base, grid: ['I0 Q1', '. .'] }).errors[0]).toMatch(/알 수 없는 칸/);
  });
});

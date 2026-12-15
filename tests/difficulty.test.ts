// 1장 난이도 곡선 (기획서 5-6 장 내부 리듬, 5-8 난이도). 퍼즐을 고쳐도 이 곡선이 무너지지 않게 지킨다.
import { describe, expect, it } from 'vitest';
import { difficulty, type DifficultyReport } from '../src/core/difficulty';
import { parsePuzzle } from '../src/core/puzzle';
import { verifyPuzzle } from '../src/core/solver';
import { PUZZLES_BY_ID } from '../src/data/puzzles';

const R: Record<string, DifficultyReport> = {};
const rep = (id: string) => (R[id] ??= difficulty(parsePuzzle(PUZZLES_BY_ID[id]), 120));

describe('1장 난이도 곡선', () => {
  it('1-1 도입은 두세 번 만에 풀린다 (규칙을 10초 안에 이해)', () => {
    expect(rep('1-1').minTaps).toBeLessThanOrEqual(3);
  });
  it('1-5 쉼표는 짧고 쉽다', () => {
    expect(rep('1-5').minTaps).toBeLessThanOrEqual(6);
    expect(rep('1-5').followerSolved).toBe(1);
  });
  it.each(['1-2', '1-3', '1-4', '1-6'])('%s: 빛만 따라가서는 바로 안 풀린다 (한 번 멈칫하게)', (id) => {
    const r = rep(id);
    expect(r.minTaps).toBeGreaterThanOrEqual(8);
    expect(r.follower).toBeGreaterThanOrEqual(r.minTaps * 3);
  });
  it.each(['1-3', '1-4', '1-6'])('%s: 장치를 먼저 깨운 뒤 길을 바꿔야 풀린다', (id) => {
    expect(verifyPuzzle(PUZZLES_BY_ID[id]).needsTwoSteps).toBe(true);
  });
  it('1-6 피날레가 1장에서 가장 길다', () => {
    const max = Math.max(...['1-1', '1-2', '1-3', '1-4', '1-5'].map((id) => rep(id).minTaps));
    expect(rep('1-6').minTaps).toBeGreaterThan(max);
  });
});

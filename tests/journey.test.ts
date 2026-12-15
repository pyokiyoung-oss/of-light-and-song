import { describe, expect, it } from 'vitest';
import journeyJson from '../src/data/journey.json';
import { chapterAt, isEncoreUnlocked, journeyPuzzles, puzzlesOf, resolveEnding, type JourneyData } from '../src/core/journey';

const data = journeyJson as unknown as JourneyData;

describe('갈림길 → 엔딩 (기획서 4-2)', () => {
  it.each([
    ['A', 'A', 'ending1'],
    ['A', 'B', 'ending2'],
    ['B', 'A', 'ending3'],
    ['B', 'B', 'ending4'],
  ] as const)('%s + %s → %s', (f1, f2, end) => {
    expect(resolveEnding(data, { fork1: f1, fork2: f2 })).toBe(end);
  });
  it('두 번 다 고르기 전에는 엔딩이 없다', () => {
    expect(resolveEnding(data, { fork1: 'A' })).toBeNull();
  });
  it('엔딩 4개를 모두 보면 앙코르가 열린다', () => {
    expect(isEncoreUnlocked(data, ['ending1', 'ending2', 'ending3'])).toBe(false);
    expect(isEncoreUnlocked(data, ['ending4', 'ending2', 'ending3', 'ending1'])).toBe(true);
  });
});

describe('여행 경로', () => {
  it('갈림길 선택에 따라 장이 정해진다', () => {
    expect(chapterAt(data, 'ch2', {})).toBeNull();
    expect(chapterAt(data, 'ch2', { fork1: 'B' })).toBe('ch2B');
    expect(chapterAt(data, 'ch4', { fork1: 'B', fork2: 'A' })).toBe('ch4A');
    expect(chapterAt(data, 'ch3', {})).toBe('ch3');
  });
  it('3장·5장 퍼즐이 선택에 따라 바뀐다', () => {
    expect(puzzlesOf(data, 'ch3', { fork1: 'B' })).toEqual(['3-1', '3-2', '3-3', '3-4B', '3-5', '3-6B']);
    expect(puzzlesOf(data, 'ch5', { fork1: 'A', fork2: 'B' })).toEqual(['5-1', '5-2A', '5-3B', '5-4', '5-5', '5-6-2']);
  });
  it('한 번의 여행은 30퍼즐, 쉼표 5개', () => {
    for (const f1 of ['A', 'B'] as const)
      for (const f2 of ['A', 'B'] as const) {
        const list = journeyPuzzles(data, { fork1: f1, fork2: f2 });
        expect(list).toHaveLength(30);
        const rests = Object.values(data.chapters).flatMap((c) => c.rests ?? []);
        expect(list.filter((id) => rests.includes(id))).toHaveLength(5);
      }
  });
  it('본편 퍼즐은 모두 49개 (기획서 5-7 집계)', () => {
    const all = new Set<string>();
    for (const f1 of ['A', 'B'] as const)
      for (const f2 of ['A', 'B'] as const) journeyPuzzles(data, { fork1: f1, fork2: f2 }).forEach((id) => all.add(id));
    expect(all.size).toBe(49);
  });
});

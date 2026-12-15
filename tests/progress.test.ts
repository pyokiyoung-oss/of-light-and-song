import { describe, expect, it } from 'vitest';
import { nextStep, resolveStep, slotAfter, slotOfChapter } from '../src/core/progress';
import { isEncoreUnlocked, puzzlesOf, resolveEnding, type JourneyData } from '../src/core/journey';
import { chooseFork, freshJourney, freshSave, markSolved, recordEnding, restartFromFork, startNewJourney } from '../src/core/save';
import journeyJson from '../src/data/journey.json';

const data = journeyJson as unknown as JourneyData;
const CH1 = ['1-1', '1-2', '1-3', '1-4', '1-5', '1-6'];
const CH2A = ['2A-1', '2A-2', '2A-3', '2A-4', '2A-5', '2A-6'];
const CH2B = CH2A.map((id) => id.replace('A', 'B'));
const made = new Set([...CH1, ...CH2A, ...CH2B]);
const has = (id: string) => made.has(id);
const solveAll = (s: ReturnType<typeof freshSave>, ids: string[]) => ids.reduce((acc, id) => markSolved(acc, id, false), s);

describe('다음에 갈 곳', () => {
  it('새 여행은 첫 퍼즐부터', () => {
    expect(nextStep(freshJourney(), data, has)).toBe('1-1');
  });
  it('푼 퍼즐은 건너뛰고, 풀던 퍼즐이 있으면 그리로', () => {
    let s = markSolved(freshSave(), '1-1', false);
    expect(nextStep(s.journey, data, has)).toBe('1-2');
    s = { ...s, journey: { ...s.journey, puzzleId: '1-4' } };
    expect(nextStep(s.journey, data, has)).toBe('1-4');
  });
  it('1장 → 그림책·편지 → 갈림길 → 고른 물길의 2장 → 그림책·편지 → 3장은 준비 중', () => {
    let s = solveAll(freshSave(), CH1);
    expect(nextStep(s.journey, data, has)).toBe('STORY');
    s = { ...s, journey: { ...s.journey, slot: slotAfter(data, 'ch1') } };
    expect(nextStep(s.journey, data, has)).toBe('FORK');
    s = chooseFork(s, 'fork1', 'B');
    expect(nextStep(s.journey, data, has)).toBe('2B-1');
    s = { ...s, journey: { ...s.journey, slot: 'ch2' } };
    expect(resolveStep(s.journey, data, has)).toEqual({ step: '2B-1', slot: 'ch2', chapter: 'ch2B' });
    s = solveAll(s, CH2B);
    expect(nextStep(s.journey, data, has)).toBe('STORY');
    s = { ...s, journey: { ...s.journey, slot: slotAfter(data, 'ch2') } };
    expect(resolveStep(s.journey, data, has)).toEqual({ step: 'SOON', slot: 'ch3', chapter: 'ch3' });
  });
  it('2장 도중에 1장 퍼즐을 다시 풀어도 진행은 그대로', () => {
    let s = solveAll(freshSave(), CH1);
    s = chooseFork({ ...s, journey: { ...s.journey, slot: 'ch2' } }, 'fork1', 'A');
    s = markSolved(s, '2A-1', false);
    s = { ...s, journey: { ...s.journey, puzzleId: '1-3' } };
    expect(nextStep(s.journey, data, has)).toBe('2A-2');
  });
  it('장 id와 자리', () => {
    expect(slotOfChapter(data, 'ch2A')).toBe('ch2');
    expect(slotOfChapter(data, 'ch1')).toBe('ch1');
    expect(slotAfter(data, 'ch2')).toBe('ch3');
  });
  it('기억의 갈림길: 갈림길 1부터 다시 — 1장 기록은 남고 물길은 다시 고른다', () => {
    let s = solveAll(freshSave(), CH1);
    s = chooseFork({ ...s, journey: { ...s.journey, slot: 'ch2' } }, 'fork1', 'A');
    s = solveAll(s, CH2A);
    s = restartFromFork(s, 'fork1', 'fork1', CH1);
    expect(s.journey.forks).toEqual({});
    expect(Object.keys(s.journey.solved).sort()).toEqual(CH1);
    expect(nextStep(s.journey, data, has)).toBe('FORK');
    expect(s.permanent.everSolved).toContain('2A-6');
  });
  it('선택 목표(꽃)는 한 번 이루면 다시 풀어도 남는다', () => {
    let s = markSolved(freshSave(), '1-2', true);
    s = markSolved(s, '1-2', false);
    expect(s.journey.solved['1-2'].bonus).toBe(true);
  });
});

describe('5장 → 엔딩 → 여행의 끝', () => {
  const all = () => true;
  const walk = (f1: 'A' | 'B', f2: 'A' | 'B') => {
    let s = freshSave();
    for (let guard = 0; guard < 80; guard++) {
      const info = resolveStep(s.journey, data, all);
      if (info.step === 'ENDING' || info.step === 'END') return { s, info };
      if (info.step === 'FORK') s = chooseFork({ ...s, journey: { ...s.journey, slot: info.slot } }, info.slot as 'fork1' | 'fork2', info.slot === 'fork1' ? f1 : f2);
      else if (info.step === 'STORY') s = { ...s, journey: { ...s.journey, slot: slotAfter(data, info.slot) } };
      else s = { ...markSolved(s, info.step, false), journey: { ...markSolved(s, info.step, false).journey, slot: info.slot } };
      if (info.step === 'FORK') s = { ...s, journey: { ...s.journey, slot: slotAfter(data, info.slot) } };
    }
    throw new Error('끝나지 않음');
  };
  it('5장의 마지막 퍼즐은 엔딩마다 다르고, 다 풀면 그림책 대신 엔딩 장면', () => {
    const cases: ['A' | 'B', 'A' | 'B', string, string][] = [['A', 'A', '5-6-1', 'ending1'], ['A', 'B', '5-6-2', 'ending2'], ['B', 'A', '5-6-3', 'ending3'], ['B', 'B', '5-6-4', 'ending4']];
    for (const [f1, f2, last, ending] of cases) {
      const { s, info } = walk(f1, f2);
      expect(info).toEqual({ step: 'ENDING', slot: 'ch5', chapter: 'ch5' });
      expect(s.journey.solved[last]).toBeTruthy();
      expect(Object.keys(s.journey.solved)).toHaveLength(30);
      expect(resolveEnding(data, s.journey.forks)).toBe(ending);
      // 엔딩을 보고 나면 여행의 끝
      const done = { ...s, journey: { ...s.journey, slot: slotAfter(data, 'ch5') } };
      expect(resolveStep(done.journey, data, all)).toEqual({ step: 'END', slot: 'ending', chapter: null });
    }
  });
  it('엔딩 네 개를 모두 보면 앙코르가 열리고, 새 여행을 해도 남는다', () => {
    let s = freshSave();
    for (const e of ['ending1', 'ending2', 'ending3']) s = recordEnding(s, e);
    expect(isEncoreUnlocked(data, s.permanent.endingsSeen)).toBe(false);
    s = recordEnding(recordEnding(s, 'ending4'), 'ending4');
    expect(s.permanent.endingsSeen).toHaveLength(4);
    expect(s.permanent.songbook).toEqual(['ending1', 'ending2', 'ending3', 'ending4']);
    s = startNewJourney(s);
    expect(isEncoreUnlocked(data, s.permanent.endingsSeen)).toBe(true);
    expect(resolveStep(s.journey, data, all).step).toBe('1-1');
  });
  it('앙코르 퍼즐은 여행 순서 밖에 있다', () => {
    expect(data.sequence).not.toContain('encore');
    expect(puzzlesOf(data, 'encore', {})).toEqual(['encore']);
  });
});

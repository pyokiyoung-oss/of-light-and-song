import { describe, expect, it } from 'vitest';
import {
  addLantern, chooseFork, deserialize, freshSave, loadFrom, markSolved, needsOpening, recordEnding,
  restartFromFork, saveTo, serialize, startNewJourney, type StorageLike,
} from '../src/core/save';

function memoryStorage(): StorageLike & { data: Record<string, string> } {
  const data: Record<string, string> = {};
  return { data, getItem: (k) => data[k] ?? null, setItem: (k, v) => { data[k] = v; } };
}

describe('저장·불러오기', () => {
  it('저장한 그대로 불러온다', () => {
    let s = freshSave();
    s = markSolved(s, '1-1', false);
    s = { ...s, journey: { ...s.journey, puzzleId: '1-3', current: { rot: [0, 1, 2], grown: [true], awake: [] } } };
    const st = memoryStorage();
    expect(saveTo(st, s)).toBe(true);
    expect(loadFrom(st)).toEqual(s);
  });
  it('깨진 데이터는 새 저장으로', () => {
    expect(deserialize('{oops')).toEqual(freshSave());
    expect(deserialize(null)).toEqual(freshSave());
    expect(deserialize(JSON.stringify({ version: 999 }))).toEqual(freshSave());
  });
  it('옛 데이터에 없는 항목은 기본값으로 채운다', () => {
    const s = deserialize(JSON.stringify({ version: 1, settings: { vibration: false } }));
    expect(s.settings.vibration).toBe(false);
    expect(s.settings.volumeMusic).toBe(0.8);
    expect(s.permanent.endingsSeen).toEqual([]);
  });
  it('저장소가 없거나 막혀 있어도 멈추지 않는다', () => {
    const broken: StorageLike = { getItem: () => { throw new Error('x'); }, setItem: () => { throw new Error('x'); } };
    expect(loadFrom(broken)).toEqual(freshSave());
    expect(saveTo(broken, freshSave())).toBe(false);
    expect(saveTo(null, freshSave())).toBe(false);
  });
  it('선택 목표 기록은 한 번 달성하면 유지된다', () => {
    let s = markSolved(freshSave(), '1-3', true);
    s = markSolved(s, '1-3', false);
    expect(s.journey.solved['1-3'].bonus).toBe(true);
  });
});

describe('여행 진행', () => {
  it('갈림길 선택은 그 여행 안에서 되돌릴 수 없다', () => {
    let s = chooseFork(freshSave(), 'fork1', 'A');
    s = chooseFork(s, 'fork1', 'B');
    expect(s.journey.forks.fork1).toBe('A');
    expect(s.permanent.riversVisited).toEqual(['fork1:A']);
  });
  it('새 여행은 진행도만 처음으로, 영구 보존 항목은 유지', () => {
    let s = freshSave();
    s = markSolved(s, '1-1', true);
    s = chooseFork(s, 'fork1', 'B');
    s = addLantern(s, 'life');
    s = recordEnding(s, 'ending3');
    const n = startNewJourney(s);
    expect(n.journey.number).toBe(2);
    expect(n.journey.solved).toEqual({});
    expect(n.journey.forks).toEqual({});
    expect(n.permanent.lanterns).toEqual(['life']);
    expect(n.permanent.endingsSeen).toEqual(['ending3']);
    expect(n.permanent.songbook).toEqual(['ending3']);
    expect(n.permanent.everSolved).toEqual(['1-1']);
    expect(n.permanent.riversVisited).toEqual(['fork1:B']);
  });
  it('기억의 갈림길: 갈림길 2에서 다시 가면 갈림길 1 선택은 유지', () => {
    let s = chooseFork(freshSave(), 'fork1', 'A');
    s = chooseFork(s, 'fork2', 'B');
    const r2 = restartFromFork(s, 'fork2', 'fork2');
    expect(r2.journey.forks).toEqual({ fork1: 'A' });
    expect(r2.journey.slot).toBe('fork2');
    const r1 = restartFromFork(s, 'fork1', 'fork1');
    expect(r1.journey.forks).toEqual({});
  });
  it('직렬화 왕복', () => {
    const s = recordEnding(freshSave(), 'ending1');
    expect(deserialize(serialize(s))).toEqual(s);
  });
});

describe('오프닝', () => {
  it('처음 시작하는 여행에서만 보여 준다', () => {
    const s = freshSave();
    expect(needsOpening(s)).toBe(true);
    expect(needsOpening({ ...s, permanent: { ...s.permanent, openingSeen: true } })).toBe(false);
    expect(needsOpening(markSolved(s, '1-1', false))).toBe(false);
    expect(needsOpening({ ...s, journey: { ...s.journey, slot: 'ch1' } })).toBe(false);
  });
  it('새 여행에서는 다시 보여 주지 않는다', () => {
    const s = startNewJourney(markSolved(freshSave(), '1-1', false));
    expect(needsOpening(s)).toBe(false);
  });
  it('예전 저장에는 openingSeen 이 없어도 읽힌다', () => {
    const old = freshSave() as unknown as { permanent: Record<string, unknown> };
    delete old.permanent.openingSeen;
    const s = deserialize(JSON.stringify(old));
    expect(s.permanent.openingSeen).toBe(false);
  });
});

import { describe, expect, it } from 'vitest';
import REF from '../src/data/reference_melodies.json';
import { decodePhrase, encodePhrase, referencePhrase } from '../src/core/mysong';
import { parsePuzzle } from '../src/core/puzzle';
import { markSolved, freshSave, deserialize, serialize } from '../src/core/save';
import { LIVE, SONGS, chordPcs, degreePc, fitPhrase, personalize, slotPlan, themeForPhrase } from '../src/core/songs';
import { PUZZLES_BY_ID } from '../src/data/puzzles';

const forest = SONGS.forest;

describe('내 노래: 선율을 화음 칸에 앉히기', () => {
  it('음이름: 0 = D, 2 = F#, 조성만큼 옮겨진다', () => {
    expect(degreePc(0, 0)).toBe(2);
    expect(degreePc(2, 0)).toBe(6);
    expect(degreePc(5, 0)).toBe(2);
    expect(degreePc(0, 5)).toBe(7);
  });
  it('화음 칸(16)을 넘지 않고, 센박에서 화음과 반음으로 부딪히는 음은 옆 음으로 옮긴다', () => {
    const G = forest.chords[1]; // G: D G B A
    expect(chordPcs(G).has(degreePc(2, 0))).toBe(false); // F#는 G 화음 밖
    const fit = fitPhrase([{ degree: 2, beats: 4 }, { degree: 3, beats: 8 }, { degree: 4, beats: 8 }], G, 0);
    expect(fit[0].degree).toBe(1); // F# → E (G 화음 위에서 곱게)
    expect(Math.max(...fit.map((n) => n.at + n.len))).toBeLessThanOrEqual(16);
    expect(fit.map((n) => n.at)).toEqual([0, 4, 12]);
  });
  it('화음 밖이어도 부딪히지 않는 음은 그대로 (D 화음 위의 B)', () => {
    const fit = fitPhrase([{ degree: 3, beats: 4 }, { degree: 4, beats: 4 }], forest.chords[0], 0);
    expect(fit.map((n) => n.degree)).toEqual([3, 4]);
  });
  it('여린 박의 짧은 음은 그대로 둔다 (펜타토닉이라 거슬리지 않는다)', () => {
    const fit = fitPhrase([{ degree: 3, beats: 1 }, { degree: 2, beats: 1 }], forest.chords[1], 0);
    expect(fit[1].degree).toBe(2);
  });
  it('짧은 선율의 마지막 음은 조금 길게 여운을 준다', () => {
    const fit = fitPhrase([{ degree: 5, beats: 2 }, { degree: 5, beats: 2 }], forest.chords[0], 0);
    expect(fit[1].len).toBe(4);
  });
});

describe('내 노래: 곡 엮기', () => {
  it('숲의 노래에는 1장 퍼즐 자리가 있다', () => {
    expect(forest.mine?.flat(2)).toEqual(['1-1', '1-2', '1-3', '1-4', '1-6']);
  });
  it('푼 선율은 그 칸의 주제가 되고, 나머지 칸은 원래 주제 그대로', () => {
    const p = [{ degree: 7, beats: 2 }, { degree: 8, beats: 2 }, { degree: 5, beats: 4 }];
    const song = personalize(forest, { '1-2': p });
    const slot = (th: number, k: number, s = song) => s.themes[th].filter((n) => n.at >= k * 16 && n.at < k * 16 + 16);
    expect(slot(0, 1).map((n) => n.at - 16)).toEqual([0, 2, 4]);
    expect(slot(0, 0)).toEqual(slot(0, 0, forest));
    expect(slot(0, 2)).toEqual(slot(0, 2, forest));
    expect(song.themes[1]).toEqual(forest.themes[1]);
    // 원래 곡은 바뀌지 않는다
    expect(slot(0, 1, forest).length).toBeGreaterThan(3);
  });
  it('1-6(장의 마지막 퍼즐)은 주제 B의 끝 소절이 된다', () => {
    const song = personalize(forest, { '1-6': [{ degree: 0, beats: 4 }] });
    expect(song.themes[1].filter((n) => n.at >= 48)).toEqual([{ at: 48, len: 6, degree: 0 }]);
  });
  it('퍼즐 중에는 1·3번째 칸이 지금 선율, 2·4번째 칸은 곡이 대답한다', () => {
    expect([0, 1, 2, 3].map((k) => slotPlan(forest, 0, k, true))).toEqual([LIVE, 0, LIVE, 0]);
    expect([0, 1, 2, 3].map((k) => slotPlan(forest, 1, k, true))).toEqual([LIVE, 1, LIVE, 1]);
    expect(slotPlan(forest, 2, 1, false)).toBe(themeForPhrase(forest, 2));
  });
});

describe('내 노래: 저장', () => {
  it('선율을 납작하게 저장하고 되살린다', () => {
    const p = [{ degree: 5, beats: 2 }, { degree: 6, beats: 1 }];
    expect(decodePhrase(encodePhrase(p))).toEqual(p);
    expect(decodePhrase([1, 2, 3])).toBeUndefined();
    expect(decodePhrase('x')).toBeUndefined();
    expect(decodePhrase([1, 0])).toBeUndefined();
  });
  it('푼 퍼즐에 선율이 남고, 다시 풀면 새 선율로, 예전 저장도 읽힌다', () => {
    let s = markSolved(freshSave(), '1-1', false, [5, 2]);
    expect(s.journey.solved['1-1']).toEqual({ bonus: false, melody: [5, 2] });
    s = markSolved(s, '1-1', true, [7, 4]);
    expect(s.journey.solved['1-1']).toEqual({ bonus: true, melody: [7, 4] });
    s = markSolved(s, '1-1', false);
    expect(s.journey.solved['1-1'].melody).toEqual([7, 4]);
    const old = deserialize(serialize(markSolved(freshSave(), '1-2', false)));
    expect(old.journey.solved['1-2']).toEqual({ bonus: false });
  });
  it.each(['1-1', '1-2', '1-3', '1-4', '1-6'])('%s: 예전 저장을 위한 대신 선율 (목적지 음으로 끝난다)', (id) => {
    const p = referencePhrase(parsePuzzle(PUZZLES_BY_ID[id]));
    expect(p && p.length).toBeGreaterThanOrEqual(2);
    expect(p!.reduce((a, n) => a + n.beats, 0)).toBeLessThanOrEqual(16);
    expect([0, 5]).toContain(p![p!.length - 1].degree);
  });
});

describe('노래가 되는 선율', () => {
  it.each(['1-2', '1-3', '1-4', '1-6'])('%s: 음역 D4~B5, 두 마디 안, 같은 음만 되풀이하지 않는다', (id) => {
    const p = referencePhrase(parsePuzzle(PUZZLES_BY_ID[id]))!;
    expect(Math.min(...p.map((n) => n.degree))).toBeGreaterThanOrEqual(0);
    expect(Math.max(...p.map((n) => n.degree))).toBeLessThanOrEqual(9);
    expect(p.reduce((a, n) => a + n.beats, 0)).toBeLessThanOrEqual(16);
    expect(new Set(p.map((n) => n.degree)).size).toBeGreaterThanOrEqual(3);
  });
  it('곧게 이어진 길은 한 음으로 길게 이어진다 (1-1: 음 서너 개)', () => {
    const p = referencePhrase(parsePuzzle(PUZZLES_BY_ID['1-1']))!;
    expect(p.length).toBeLessThanOrEqual(4);
    expect(p[0].beats).toBeGreaterThanOrEqual(3);
  });
});

describe('내 노래: 모든 장', () => {
  it('장마다 쉼표를 뺀 퍼즐이 그 지역 곡에 한 자리씩 (갈림길·엔딩 퍼즐은 같은 자리의 후보)', async () => {
    const J = (await import('../src/data/journey.json')).default as unknown as {
      chapters: Record<string, { region?: string; puzzles: (string | Record<string, Record<string, string>>)[]; rests?: string[] }>;
    };
    for (const [ch, c] of Object.entries(J.chapters)) {
      if (!c.region || ch === 'encore' || !c.puzzles.length) continue;
      const all = c.puzzles.flatMap((e) => (typeof e === 'string' ? [e] : Object.values(e).flatMap((v) => Object.values(v))));
      const want = all.filter((id) => !(c.rests ?? []).includes(id)).sort();
      const song = SONGS[c.region];
      expect(song.mine, ch).toBeDefined();
      expect(song.mine!.flat(2).sort(), ch).toEqual(want);
      for (const id of want) expect(PUZZLES_BY_ID[id], id).toBeDefined();
    }
  });
});

describe('끝맺음', () => {
  it('모든 퍼즐의 선율이 으뜸음으로 끝나고, 바로 앞 음과 같은 높이가 아니다', () => {
    for (const [id, raw] of Object.entries(REF as Record<string, number[]>)) {
      const p = decodePhrase(raw)!;
      const [a, b] = p.slice(-2);
      expect([0, 5], id).toContain(b.degree);
      expect(a.degree, id).not.toBe(b.degree);
      expect(p.reduce((s, n) => s + n.beats, 0), id).toBeLessThanOrEqual(16);
    }
  });
});

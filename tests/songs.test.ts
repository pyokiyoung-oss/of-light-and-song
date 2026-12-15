import { describe, it, expect } from 'vitest';
import { noteToMidi, parseTheme, SONGS, themeForPhrase, layersFor, EIGHTHS_PER_CHORD } from '../src/core/songs';
import { degreeToMidi } from '../src/audio/engine';

describe('곡 데이터', () => {
  it('음 이름을 MIDI로', () => {
    expect(noteToMidi('C4')).toBe(60);
    expect(noteToMidi('F#4')).toBe(66);
    expect(noteToMidi('Bb3')).toBe(58);
    expect(noteToMidi('A1')).toBe(33);
  });
  it('주제를 읽는다 (쉼은 시간만)', () => {
    const { notes, length } = parseTheme('5:3 4:1 | r:2 -1:2');
    expect(length).toBe(8);
    expect(notes).toEqual([{ at: 0, len: 3, degree: 5 }, { at: 3, len: 1, degree: 4 }, { at: 6, len: 2, degree: -1 }]);
  });
  it('기획서 7-1의 곡이 모두 있다', () => {
    for (const id of ['title', 'cabin', 'forest', 'lake', 'mist', 'crystal', 'startree', 'windhill', 'isle']) expect(SONGS[id], id).toBeTruthy();
  });
  it('모든 곡: 주제 길이가 화음 한 바퀴와 같고, 주제가 둘 이상', () => {
    for (const s of Object.values(SONGS)) {
      expect(s.themes.length, s.id).toBeGreaterThanOrEqual(2);
      for (const th of s.themes) {
        const end = Math.max(...th.map((n) => n.at + n.len));
        expect(end, s.id).toBeLessThanOrEqual(s.chords.length * EIGHTHS_PER_CHORD);
      }
    }
  });
  it('화음: 낮은 현이 화음보다 아래, 화음은 4음', () => {
    for (const s of Object.values(SONGS)) for (const c of s.chords) {
      expect(c.pad.length, s.id).toBe(4);
      expect(c.bass, s.id).toBeLessThan(Math.min(...c.pad));
    }
  });
  it('선율 음역이 악기 녹음 범위 안 (플루트 60~96, 현악·허밍 45~84, 피아노 41~88)', () => {
    const range: Record<string, [number, number]> = { flute: [60, 96], strings: [45, 84], hum: [45, 84], piano: [41, 88] };
    for (const s of Object.values(SONGS)) for (const th of s.themes) for (const n of th) {
      const midi = degreeToMidi(n.degree) + s.key + 12 * s.melOct;
      const [lo, hi] = range[s.melody];
      expect(midi, `${s.id} ${n.degree}`).toBeGreaterThanOrEqual(lo);
      expect(midi, `${s.id} ${n.degree}`).toBeLessThanOrEqual(hi);
    }
  });
  it('주제 A, B, 쉼 순서로 돈다', () => {
    const s = SONGS.forest;
    expect([0, 1, 2, 3, 4, 5].map((p) => themeForPhrase(s, p))).toEqual([0, 1, -1, 0, 1, -1]);
  });
  it('층: 풍성할수록 더해지고 잠들기에서 빠진다', () => {
    const s = SONGS.forest;
    expect(layersFor(s, 0, 0)).toEqual({ padVoices: 2, bass: false, support: false, melody: false });
    expect(layersFor(s, 1, 0)).toEqual({ padVoices: 4, bass: true, support: true, melody: true });
    expect(layersFor(s, 1, 0.5).melody).toBe(false);
    expect(layersFor(s, 1, 0.6)).toEqual({ padVoices: 2, bass: false, support: false, melody: false });
    // 제목 화면처럼 바닥값이 있는 곡은 퍼즐 없이도 선율이 흐른다
    expect(layersFor(SONGS.title, 0, 0).melody).toBe(true);
  });
});

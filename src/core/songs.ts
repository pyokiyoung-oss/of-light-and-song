// 지역별 곡 데이터(src/data/music.json)를 엔진이 쓰기 좋은 꼴로 바꾼다. 순수 로직.
import MUSIC from '../data/music.json';

export type MelodyVoice = 'flute' | 'strings' | 'hum' | 'piano';
export type SupportVoice = 'piano' | 'glass' | 'none';
export type SupportPattern = 'arp' | 'sparse' | 'drops' | 'none';

export interface Chord { bass: number; pad: number[] }
/** 선율 음: 시작(8분음표, 주제 처음부터), 길이(8분음표), 음계 번호 */
export interface ThemeNote { at: number; len: number; degree: number }
export interface Song {
  id: string;
  name: string;
  key: number;
  floor: number;
  melody: MelodyVoice;
  melOct: number;
  support: SupportVoice;
  pattern: SupportPattern;
  chords: Chord[];
  themes: ThemeNote[][];
  /**
   * 내 노래 자리: mine[주제][화음] = 그 소절에 들어갈 퍼즐 후보들 (갈림길·엔딩에 따라 하나만 풀린다. 비면 원래 주제).
   * 이 곡이 흐르는 퍼즐에서는 '지금까지 이은 선율'이 곡 속에서 함께 자란다.
   */
  mine?: string[][][];
}

/** 플레이어가 만든 선율의 음 하나 (음계 번호, 8분음표 길이) */
export interface PhraseNote { degree: number; beats: number }

/** 화음 하나 = 2마디 = 8분음표 16개 */
export const EIGHTHS_PER_CHORD = 16;

/** D장조 펜타토닉(D E F# A B)의 반음 위치. 음계 번호 0 = D */
const PENTA = [0, 2, 4, 7, 9];

/** 음계 번호의 음이름(0~11, C = 0). key: 곡의 조성 (D장조에서 반음 몇 개) */
export function degreePc(deg: number, key: number): number {
  const k = ((deg % 5) + 5) % 5;
  return (((2 + PENTA[k] + key) % 12) + 12) % 12;
}

/** 화음을 이루는 음이름들 */
export function chordPcs(ch: Chord): Set<number> {
  return new Set([...ch.pad, ch.bass].map((m) => ((m % 12) + 12) % 12));
}

const NOTE: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** "F#4" → 66, "Bb3" → 58 (C4 = 60) */
export function noteToMidi(name: string): number {
  const m = name.trim().match(/^([A-G])([#b]?)(-?\d)$/);
  if (!m) throw new Error(`음 이름을 읽을 수 없음: ${name}`);
  const acc = m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0;
  return 12 * (Number(m[3]) + 1) + NOTE[m[1]] + acc;
}

/** "5:3 4:1 r:2 | ..." → 음 목록 (쉼은 빠지고 시간만 흐른다) */
export function parseTheme(text: string): { notes: ThemeNote[]; length: number } {
  const notes: ThemeNote[] = [];
  let at = 0;
  for (const tok of text.replace(/\|/g, ' ').split(/\s+/).filter(Boolean)) {
    const [d, l] = tok.split(':');
    const len = Number(l);
    if (!Number.isFinite(len) || len <= 0) throw new Error(`길이를 읽을 수 없음: ${tok}`);
    if (d !== 'r') {
      const degree = Number(d);
      if (!Number.isInteger(degree)) throw new Error(`음계 번호를 읽을 수 없음: ${tok}`);
      notes.push({ at, len, degree });
    }
    at += len;
  }
  return { notes, length: at };
}

type RawSong = {
  name: string; key: number; floor: number; melody: MelodyVoice; melOct: number;
  support: SupportVoice; pattern: SupportPattern;
  chords: { bass: string; pad: string }[]; themes: string[];
  /** 칸마다 퍼즐 id, 후보 목록, 또는 null */
  mine?: (string | string[] | null)[][];
};

export function buildSong(id: string, raw: RawSong): Song {
  const chords = raw.chords.map((c) => ({ bass: noteToMidi(c.bass), pad: c.pad.split(/\s+/).map(noteToMidi) }));
  const want = chords.length * EIGHTHS_PER_CHORD;
  const themes = raw.themes.map((t, k) => {
    const { notes, length } = parseTheme(t);
    if (length !== want) throw new Error(`${id} 주제 ${k + 1}: 길이 ${length} (화음 ${chords.length}개면 ${want})`);
    return notes;
  });
  if (raw.mine && (raw.mine.length > themes.length || raw.mine.some((row) => row.length > chords.length))) throw new Error(`${id} mine: 주제·화음 수보다 많음`);
  const mine = raw.mine?.map((row) => row.map((v) => (v === null ? [] : Array.isArray(v) ? v : [v])));
  return { id, name: raw.name, key: raw.key, floor: raw.floor, melody: raw.melody, melOct: raw.melOct, support: raw.support, pattern: raw.pattern, chords, themes, mine };
}

export const SONGS: Record<string, Song> = Object.fromEntries(
  Object.entries(MUSIC).filter(([k]) => !k.startsWith('_')).map(([k, v]) => [k, buildSong(k, v as RawSong)]),
);

/**
 * 몇 번째 선율 구간(= 화음 한 바퀴)에 무엇을 노래하는지: 주제 A, 주제 B, 쉼(보조 악기가 대신) 순서로 돈다.
 * 반환: 주제 번호, 쉬면 -1
 */
export function themeForPhrase(song: Song, phrase: number): number {
  const cycle = song.themes.length + 1;
  const k = ((phrase % cycle) + cycle) % cycle;
  return k < song.themes.length ? k : -1;
}

/**
 * 곡의 층 켜기 (기획서 7-2: 풍성해질수록 더해지되, 잠들기에서는 하나씩 빠진다).
 * richness: 퍼즐에서 빛이 이어진 정도 0~1, sleep: 잠들기 진행 0~1
 */
export function layersFor(song: Song, richness: number, sleep: number) {
  const r = Math.max(richness, song.floor);
  return {
    padVoices: sleep > 0.55 ? 2 : 2 + Math.round(Math.min(1, r) * 2),
    bass: r >= 0.3 && sleep < 0.4,
    support: song.support !== 'none' && r >= 0.35 && sleep < 0.3,
    melody: r >= 0.55 && sleep < 0.2,
  };
}

/** 화음 하나(2마디) 길이 */
export const SLOT_EIGHTHS = EIGHTHS_PER_CHORD;

/** 화음 음과 반음으로 부딪히는가 (예: G 화음 위의 F#). 펜타토닉의 다른 음은 화음 밖이어도 곱게 어울린다 */
function clashes(pcs: Set<number>, pc: number): boolean {
  if (pcs.has(pc)) return false;
  return pcs.has((pc + 1) % 12) || pcs.has((pc + 11) % 12);
}

/**
 * 플레이어의 선율을 화음 한 칸(8분음표 16개)에 앉힌다.
 * 센박(마디의 1·3박)이나 긴 음이 화음 음과 반음으로 부딪히면 옆 음으로 한 칸 옮긴다 (펜타토닉이라 대부분 그대로).
 * 넘치는 음은 자르고, 마지막 음은 자리가 남으면 조금 길게 여운을 준다.
 */
export function fitPhrase(notes: readonly PhraseNote[], chord: Chord, key: number, len = SLOT_EIGHTHS): ThemeNote[] {
  const pcs = chordPcs(chord);
  const out: ThemeNote[] = [];
  let at = 0;
  for (const n of notes) {
    if (at >= len) break;
    const l = Math.max(1, Math.min(n.beats, len - at));
    let deg = n.degree;
    const strong = at % 4 === 0 || l >= 3;
    if (strong && clashes(pcs, degreePc(deg, key))) {
      const near = [deg - 1, deg + 1, deg - 2, deg + 2].find((d) => !clashes(pcs, degreePc(d, key)));
      if (near !== undefined) deg = near;
    }
    out.push({ at, len: l, degree: deg });
    at += n.beats;
  }
  const last = out[out.length - 1];
  if (last) last.len = Math.min(len - last.at, last.len + 2);
  return out;
}

/** 내 노래: 곡의 mine 자리에 플레이어가 만든 선율을 넣은 곡 (선율이 없는 자리는 원래 주제 그대로) */
export function personalize(song: Song, phrases: Readonly<Record<string, readonly PhraseNote[] | undefined>>): Song {
  if (!song.mine) return song;
  const themes = song.themes.map((theme, ti) => {
    let notes = theme.slice();
    (song.mine![ti] ?? []).forEach((ids, ci) => {
      const p = ids.map((id) => phrases[id]).find((x) => x && x.length);
      if (!p) return;
      const lo = ci * SLOT_EIGHTHS, hi = lo + SLOT_EIGHTHS;
      notes = notes.filter((n) => n.at < lo || n.at >= hi)
        .concat(fitPhrase(p, song.chords[ci], song.key).map((n) => ({ ...n, at: n.at + lo })));
    });
    return notes.sort((a, b) => a.at - b.at);
  });
  return { ...song, themes };
}

/** slotPlan의 '지금 잇고 있는 선율' 표시 */
export const LIVE = -2;

/**
 * 화음 한 칸(2마디)에 무엇을 노래하는가.
 * 보통: 주제 A·B·쉼을 선율 구간(화음 한 바퀴)마다 차례로.
 * 퍼즐 중(live): 1·3번째 칸은 지금까지 이은 선율, 2·4번째 칸은 곡이 대답한다(주제 A·B를 번갈아).
 * 반환: 주제 번호, 쉬면 -1, 지금 선율이면 LIVE
 */
export function slotPlan(song: Song, cycle: number, slot: number, live: boolean): number {
  if (!live) return themeForPhrase(song, cycle);
  if (slot % 2 === 0) return LIVE;
  const n = song.themes.length;
  return n ? ((cycle % n) + n) % n : -1;
}

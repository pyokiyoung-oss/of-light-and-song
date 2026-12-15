// 내 노래: 풀어 낸 퍼즐의 선율을 저장하고 되살린다. 순수 로직.
import { buildHintTable, pickHint } from './hint';
import { settle } from './light';
import { pathToMelody } from './melody';
import { initialState, tap } from './puzzle';
import type { PhraseNote } from './songs';
import type { PuzzleDef } from './types';

/** 저장용으로 납작하게: [음계, 길이, 음계, 길이, ...] */
export function encodePhrase(notes: readonly PhraseNote[]): number[] {
  return notes.flatMap((n) => [n.degree, n.beats]);
}

/** 저장된 선율을 되살린다. 망가진 값은 버린다 */
export function decodePhrase(raw: unknown): PhraseNote[] | undefined {
  if (!Array.isArray(raw) || raw.length < 2 || raw.length % 2) return undefined;
  const out: PhraseNote[] = [];
  for (let k = 0; k < raw.length; k += 2) {
    const degree = raw[k], beats = raw[k + 1];
    if (!Number.isInteger(degree) || !Number.isInteger(beats) || beats < 1 || beats > 16 || Math.abs(degree) > 20) return undefined;
    out.push({ degree, beats });
  }
  return out;
}

/**
 * 선율을 저장하기 전에 푼 퍼즐(예전 저장)을 위해: 포롱의 힌트만 따라 풀었을 때의 선율.
 * 큰 퍼즐은 몇 초씩 걸리므로 게임 중에는 부르지 않는다: `npm run refmel`이 미리 계산해 src/data/reference_melodies.json에 둔다.
 */
export function referencePhrase(def: PuzzleDef, maxTaps = 80): PhraseNote[] | undefined {
  const table = buildHintTable(def);
  let st = settle(def, initialState(def)).state;
  for (let n = 0; n <= maxTaps; n++) {
    const res = settle(def, st);
    if (res.light.solved) return pathToMelody(def, res.state, res.light).map((m) => ({ degree: m.degree, beats: m.beats }));
    const i = pickHint(def, table, st);
    if (i < 0) return undefined;
    st = settle(def, tap(def, st, i)).state;
  }
  return undefined;
}



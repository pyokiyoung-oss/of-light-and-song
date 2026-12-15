// 예전 저장(선율을 저장하기 전에 푼 퍼즐)을 위한 대신 선율이 퍼즐과 맞는지.
// 퍼즐을 고치면 `npm run refmel`로 다시 만든다 (`npm run verify`에 함께 들어 있다).
import { describe, expect, it } from 'vitest';
import { encodePhrase, referencePhrase } from '../src/core/mysong';
import { parsePuzzle } from '../src/core/puzzle';
import { PUZZLES_BY_ID } from '../src/data/puzzles';
import REF from '../src/data/reference_melodies.json';

const env = (globalThis as unknown as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};

describe('대신 선율 (예전 저장용)', () => {
  it('모든 퍼즐의 대신 선율이 지금 퍼즐·선율 규칙과 같다', async () => {
    const now: Record<string, number[]> = {};
    for (const id of Object.keys(PUZZLES_BY_ID).sort()) {
      const p = referencePhrase(parsePuzzle(PUZZLES_BY_ID[id]));
      expect(p, id).toBeDefined();
      now[id] = encodePhrase(p!);
    }
    if (env.UPDATE_REFMEL) {
      const fs = (await import('node:' + 'fs')) as unknown as { writeFileSync(p: string, d: string): void };
      const body = '{\n' + Object.entries(now).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n') + '\n}\n';
      fs.writeFileSync('src/data/reference_melodies.json', body);
      return;
    }
    expect(REF, '퍼즐이나 선율 규칙이 바뀌었다면 npm run refmel').toEqual(now);
  }, 120_000);
});

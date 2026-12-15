import { describe, expect, it } from 'vitest';
import { buildHintTable, pickHint } from '../src/core/hint';
import { settle } from '../src/core/light';
import { initialState, parsePuzzle, tap } from '../src/core/puzzle';
import { PUZZLES_BY_ID } from '../src/data/puzzles';

/** 힌트만 따라 탭해서 끝까지 풀리는지 */
function followHints(id: string, maxTaps = 60) {
  const def = parsePuzzle(PUZZLES_BY_ID[id]);
  const table = buildHintTable(def);
  let st = settle(def, initialState(def)).state;
  for (let n = 0; n < maxTaps; n++) {
    if (settle(def, st).light.solved) return n;
    const i = pickHint(def, table, st);
    expect(i).toBeGreaterThanOrEqual(0);
    expect(def.rotatable).toContain(i);
    st = settle(def, tap(def, st, i)).state;
  }
  return -1;
}

describe('포롱 힌트', () => {
  it.each(['1-1', '1-2', '1-3', '1-4', '1-5', '1-6'])('%s: 힌트만 따라가도 풀린다', (id) => {
    expect(followHints(id)).toBeGreaterThan(0);
  });
  it('1-3: 처음에는 씨앗을 깨우는 쪽(갈림 돌판)을 가리킨다', () => {
    const def = parsePuzzle(PUZZLES_BY_ID['1-3']);
    const i = pickHint(def, buildHintTable(def), settle(def, initialState(def)).state);
    expect([def.cells[i].r, def.cells[i].c]).toEqual([1, 0]);
  });
  it('1-4: 처음에는 씨앗 쪽(두 단계의 첫 걸음)을 가리킨다', () => {
    const def = parsePuzzle(PUZZLES_BY_ID['1-4']);
    const table = buildHintTable(def);
    const st = settle(def, initialState(def)).state;
    const i = pickHint(def, table, st);
    expect([def.cells[i].r, def.cells[i].c]).toEqual([1, 0]);
  });
});

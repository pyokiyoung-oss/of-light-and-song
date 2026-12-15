import { describe, expect, it } from 'vitest';
import { settle } from '../src/core/light';
import { mainPath, pathToMelody, phraseSoFar } from '../src/core/melody';
import { cellIndex, parsePuzzle } from '../src/core/puzzle';
import type { PuzzleJson } from '../src/core/types';
import { PUZZLES_BY_ID } from '../src/data/puzzles';

// 선율 규칙 시험용 판 (예전 1-3 배치: 씨앗 덩굴이 물을 건너는 다리, 갈래 길이 여럿). 퍼즐 데이터가 바뀌어도 시험이 흔들리지 않게 따로 둔다.
const FIXTURE = {"id": "melody-fixture", "chapter": "ch1", "name": "잠들었던 씨앗", "kind": "normal", "size": 4, "grid": ["L0 @ v L0", "I1 I0 ~ I1", "T0 L3 ~ I1", "L0 I1 ~ L2"], "objects": [{"type": "source", "r": 2, "c": -1, "open": "E"}, {"type": "target", "r": 3, "c": 4, "open": "W"}, {"type": "seed", "r": 0, "c": 1, "open": "WS", "grow": {"open": "WSE", "vines": [{"r": 0, "c": 2, "open": "WE"}]}}], "bonus": {"type": "visitAll", "cells": [{"r": 3, "c": 0}, {"r": 3, "c": 1}]}} as PuzzleJson;

describe('내 풀이 = 내 연주', () => {
  const def = parsePuzzle(FIXTURE);
  const solve = (rot: Record<string, number>) => {
    const r = def.initialRot.slice();
    for (const [k, v] of Object.entries(rot)) { const [a, b] = k.split(',').map(Number); r[cellIndex(def, a, b)] = v; }
    // 씨앗을 먼저 깨운 뒤 완성 상태
    return settle(def, { rot: r, grown: [true], awake: [], revealed: [] });
  };
  const right = { '0,3': 2, '1,3': 0, '2,3': 0, '3,3': 0 };
  const a = solve({ ...right, '2,0': 2, '1,0': 0, '0,0': 1 });
  const b = solve({ ...right, '2,0': 3, '2,1': 3, '1,1': 0, '1,0': 1, '0,0': 0 });

  it('막다른 갈래는 연주하지 않는다', () => {
    expect(a.light.solved).toBe(true);
    const path = mainPath(def, a.light);
    expect(path.has(cellIndex(def, 3, 0))).toBe(false); // 아래로 샌 빛
    expect(path.has(def.targets[0])).toBe(true);
  });
  it('다른 길로 풀면 다른 선율이 나온다', () => {
    expect(b.light.solved).toBe(true);
    const ma = pathToMelody(def, a.state, a.light).map((n) => `${n.degree}/${n.beats}`).join(' ');
    const mb = pathToMelody(def, b.state, b.light).map((n) => `${n.degree}/${n.beats}`).join(' ');
    expect(ma).not.toBe(mb);
  });
  it('선율은 짧게, 목적지에서 끝난다', () => {
    const m = pathToMelody(def, a.state, a.light);
    expect(m.length).toBeLessThanOrEqual(12);
    expect(m[m.length - 1].cell).toBe(def.targets[0]);
  });
  it('지금까지의 선율: 빛이 멀리 갈수록 선율이 길어지고, 완성되면 완성 선율과 같다', () => {
    const d = parsePuzzle(PUZZLES_BY_ID['1-1']);
    const r0 = d.initialRot.slice();
    const at = (c: number) => cellIndex(d, 1, c);
    const st = (rots: number[]) => { const r = r0.slice(); rots.forEach((v, c) => (r[at(c)] = v)); return settle(d, { rot: r, grown: [], awake: [], revealed: [] }); };
    const none = st([0, 1, 0]); // 첫 돌판이 세로: 빛이 들어가지 않는다
    const one = st([1, 0, 0]);
    const two = st([1, 1, 0]);
    const all = st([1, 1, 1]);
    // 곧은 길은 한 음으로 길게 이어지므로 음표 수가 아니라 길이가 자란다
    const len = (x: ReturnType<typeof st>) => phraseSoFar(d, x.state, x.light).reduce((a, n) => a + n.beats, 0);
    expect(len(none)).toBe(0);
    expect(len(one)).toBeGreaterThan(0);
    expect(len(two)).toBeGreaterThan(len(one));
    expect(all.light.solved).toBe(true);
    expect(phraseSoFar(d, all.state, all.light)).toEqual(pathToMelody(d, all.state, all.light));
  });
});

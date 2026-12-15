// 퍼즐 검증기: src/data/puzzles 의 모든 퍼즐이 통과해야 한다. (npm run verify)
import { describe, expect, it } from 'vitest';
import { verifyPuzzle } from '../src/core/solver';
import { ALL_PUZZLES } from '../src/data/puzzles';

/** 퍼즐이 쓰는 장치 (이름순) */
function devicesOf(p: (typeof ALL_PUZZLES)[number]): string[] {
  const out = new Set<string>();
  if (p.grid.some((l) => /M\d/.test(l))) out.add('mirror');
  for (const o of p.objects) {
    if (o.type === 'filter' || ('color' in o && o.color && o.color !== 'plain')) out.add('color');
    if (o.type === 'crystal' || o.type === 'bell' || o.type === 'wind' || o.type === 'seed') out.add(o.type);
  }
  return [...out].sort();
}

describe('퍼즐 검증기', () => {
  const rows: string[] = [];
  for (const json of ALL_PUZZLES) {
    it(`${json.id} ${json.name}`, () => {
      const r = verifyPuzzle(json);
      rows.push(
        `${r.id.padEnd(5)} 풀이가능=${r.solvable ? 'O' : 'X'}  해답(빛의 길)=${String(r.solutions).padStart(3)}  ` +
          `두단계필요=${r.needsTwoSteps ? 'O' : '-'}  선택목표=${r.bonusReachable === null ? '없음' : r.bonusReachable ? '달성가능' : '불가'}  ` +
          `조합=${r.combos}${r.errors.length ? '  오류: ' + r.errors.join(', ') : ''}`,
      );
      expect(r.errors).toEqual([]);
      expect(r.solvable).toBe(true);
      expect(r.alwaysSolvable).toBe(true);
      expect(r.solvedAtStart).toBe(false);
    });
  }
  it('1장: 퍼즐 6개가 모두 있고, 선택 목표(또 하나의 선율)가 2개 이상', () => {
    const ch1 = ALL_PUZZLES.filter((p) => p.chapter === 'ch1');
    expect(ch1.map((p) => p.id)).toEqual(['1-1', '1-2', '1-3', '1-4', '1-5', '1-6']);
    expect(ch1.filter((p) => p.bonus).length).toBeGreaterThanOrEqual(2);
    expect(ch1.find((p) => p.id === '1-5')!.kind).toBe('rest');
    expect(ch1.find((p) => p.id === '1-6')!.kind).toBe('finale');
  });
  for (const [ch, pre] of [['ch2A', '2A'], ['ch2B', '2B'], ['ch4A', '4A'], ['ch4B', '4B']] as const) {
    it(`${ch}: 퍼즐 6개, 선택 목표 2개 이상, 5번은 쉼표·6번은 피날레`, () => {
      const list = ALL_PUZZLES.filter((p) => p.chapter === ch);
      expect(list.map((p) => p.id)).toEqual([1, 2, 3, 4, 5, 6].map((k) => `${pre}-${k}`));
      expect(list.filter((p) => p.bonus).length).toBeGreaterThanOrEqual(2);
      expect(list[4].kind).toBe('rest');
      expect(list[5].kind).toBe('finale');
    });
  }
  it('ch3: 공통 4개와 물길별 2개씩, 선택 목표 2개 이상, 3-5 쉼표, 3-6A·3-6B 피날레, 고르지 않은 장치는 쓰지 않음', () => {
    const list = ALL_PUZZLES.filter((p) => p.chapter === 'ch3');
    expect(list.map((p) => p.id).sort()).toEqual(['3-1', '3-2', '3-3', '3-4A', '3-4B', '3-5', '3-6A', '3-6B']);
    expect(list.filter((p) => p.bonus).length).toBeGreaterThanOrEqual(2);
    expect(list.find((p) => p.id === '3-5')!.kind).toBe('rest');
    for (const id of ['3-6A', '3-6B']) expect(list.find((p) => p.id === id)!.kind).toBe('finale');
    const usesMirror = (p: (typeof list)[number]) => p.grid.some((l) => /M\d/.test(l));
    const usesColor = (p: (typeof list)[number]) => p.objects.some((o) => o.type === 'filter' || ('color' in o && o.color && o.color !== 'plain'));
    for (const p of list) {
      if (!p.id.endsWith('B')) expect(usesColor(p), p.id).toBe(false);
      if (!p.id.endsWith('A')) expect(usesMirror(p), p.id).toBe(false);
      expect(p.objects.some((o) => o.type === 'crystal'), p.id).toBe(true);
    }
  });
  it('ch4: 4장-A는 종방울꽃 선율, 4장-B는 바람꽃을 쓰고 2장 장치(거울·색)는 쓰지 않는다', () => {
    for (const p of ALL_PUZZLES.filter((q) => q.chapter === 'ch4A' || q.chapter === 'ch4B')) {
      expect(p.grid.some((l) => /M\d/.test(l)), p.id).toBe(false);
      expect(p.objects.some((o) => o.type === 'filter' || ('color' in o && !!o.color)), p.id).toBe(false);
      const dev = p.chapter === 'ch4A' ? 'bell' : 'wind';
      expect(p.objects.some((o) => o.type === dev), p.id).toBe(true);
    }
  });
  it('ch5: 퍼즐 11개(공통 4 + 물길별 변형), 선택 목표 2개 이상, 5-5 쉼표, 5-6은 엔딩별 피날레 4종이고 지나온 물길의 장치만 쓴다', () => {
    const list = ALL_PUZZLES.filter((p) => p.chapter === 'ch5');
    expect(list.map((p) => p.id).sort()).toEqual(['5-1', '5-2A', '5-2B', '5-3A', '5-3B', '5-4', '5-5', '5-6-1', '5-6-2', '5-6-3', '5-6-4']);
    expect(list.filter((p) => p.bonus).length).toBeGreaterThanOrEqual(2);
    expect(list.find((p) => p.id === '5-5')!.kind).toBe('rest');
    const uses = devicesOf;
    // 5-2: 2장에서 고른 장치(A 거울, B 색) / 5-3: 4장에서 고른 장치(A 선율, B 바람)
    expect(uses(list.find((p) => p.id === '5-2A')!)).toEqual(['mirror']);
    expect(uses(list.find((p) => p.id === '5-2B')!)).toEqual(['color']);
    expect(uses(list.find((p) => p.id === '5-3A')!)).toEqual(['bell']);
    expect(uses(list.find((p) => p.id === '5-3B')!)).toEqual(['wind']);
    expect(uses(list.find((p) => p.id === '5-4')!)).toEqual(['crystal', 'seed']);
    const finale: Record<string, string[]> = { '5-6-1': ['bell', 'mirror'], '5-6-2': ['mirror', 'wind'], '5-6-3': ['bell', 'color'], '5-6-4': ['color', 'wind'] };
    for (const [id, dev] of Object.entries(finale)) {
      const p = list.find((q) => q.id === id)!;
      expect(p.kind, id).toBe('finale');
      expect(uses(p), id).toEqual(dev);
    }
  });
  it('앙코르: 퍼즐 1개에 성장·반사·색·숨은 길·선율·바람이 모두 나온다', () => {
    const p = ALL_PUZZLES.find((q) => q.id === 'encore')!;
    expect(p.chapter).toBe('encore');
    expect(devicesOf(p)).toEqual(['bell', 'color', 'crystal', 'mirror', 'seed', 'wind']);
  });
  it('보고서', () => {
    console.log('\n[퍼즐 검증 보고]\n' + rows.join('\n'));
  });
});

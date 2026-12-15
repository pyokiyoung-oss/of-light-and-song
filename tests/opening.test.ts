import { describe, it, expect } from 'vitest';
import { openingAt, openingRichness, OPENING_LENGTH, PAGE_DUR, FINALE } from '../src/game/opening';

describe('오프닝 영상의 흐름', () => {
  it('네 장 + 제목 장면, 전체 길이', () => {
    expect(OPENING_LENGTH).toBe(PAGE_DUR.reduce((a, b) => a + b, 0) + FINALE);
    expect(OPENING_LENGTH).toBeLessThanOrEqual(60); // 1분 안
  });
  it('시간에 따라 장이 넘어간다', () => {
    expect(openingAt(0).page).toBe(0);
    expect(openingAt(PAGE_DUR[0] + 0.1).page).toBe(1);
    expect(openingAt(PAGE_DUR[0] + PAGE_DUR[1] + 0.1).page).toBe(2);
    const last = OPENING_LENGTH - FINALE;
    expect(openingAt(last - 0.1).finale).toBeLessThan(0);
    expect(openingAt(last + 1)).toMatchObject({ page: 3, finale: 1 });
  });
  it('음악: 엘프의 노래에서 선율이 나오고, 고요한 장에서 잦아들었다가, 제목에서 가득 찬다', () => {
    expect(openingRichness(PAGE_DUR[0] + 3)).toBeGreaterThanOrEqual(0.55);
    const quiet = PAGE_DUR[0] + PAGE_DUR[1] + PAGE_DUR[2] + 1;
    expect(openingRichness(quiet)).toBeLessThan(0.3);
    expect(openingRichness(OPENING_LENGTH - 1)).toBe(1);
  });
});

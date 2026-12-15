import { describe, it, expect } from 'vitest';
import { pickSample, SAMPLE_FILES, type Sample } from '../src/audio/samples';

const fake = (midi: number): Sample => ({ midi, buf: { duration: 4 } as AudioBuffer });

describe('악기 녹음 고르기', () => {
  it('가장 가까운 녹음을 골라 음 높이를 맞춘다', () => {
    const list = [fake(55), fake(59), fake(62)];
    const a = pickSample(list, 60)!;
    expect(a.buf).toBe(list[1].buf);
    expect(a.rate).toBeCloseTo(Math.pow(2, 1 / 12));
    expect(pickSample(list, 62)!.rate).toBe(1);
  });
  it('녹음이 없으면 null (합성음으로 대신)', () => {
    expect(pickSample(undefined, 60)).toBeNull();
    expect(pickSample([], 60)).toBeNull();
  });
  it('목록의 모든 파일이 public/assets 에 있다', () => {
    const have = Object.keys(import.meta.glob('../public/assets/audio/**/*.mp3')).map((k) => k.replace('../public/assets/', ''));
    for (const list of Object.values(SAMPLE_FILES)) for (const f of list) expect(have, f).toContain(f);
  });
});

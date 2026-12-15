// 실제 악기 녹음 (VSCO 2 Community Edition, CC0 — 저작권 포기, 상업 이용 가능).
// 원본에서 art/process_audio.py 로 만든다. 파일 이름의 숫자는 실제 음 높이(MIDI 번호).
// 녹음이 아직 없거나 불러오는 중에는 엔진이 코드로 만든 소리로 대신한다.

export const SAMPLE_FILES = {
  harp: [
    'audio/harp/52.mp3', 'audio/harp/55.mp3', 'audio/harp/59.mp3', 'audio/harp/62.mp3', 'audio/harp/65.mp3',
    'audio/harp/69.mp3', 'audio/harp/72.mp3', 'audio/harp/76.mp3', 'audio/harp/79.mp3', 'audio/harp/83.mp3',
    'audio/harp/86.mp3', 'audio/harp/89.mp3', 'audio/harp/93.mp3',
  ],
  strings: [
    'audio/strings/36.mp3', 'audio/strings/40.mp3', 'audio/strings/43.mp3', 'audio/strings/47.mp3',
    'audio/strings/50.mp3', 'audio/strings/52.mp3', 'audio/strings/55.mp3', 'audio/strings/59.mp3',
    'audio/strings/62.mp3', 'audio/strings/65.mp3', 'audio/strings/69.mp3', 'audio/strings/72.mp3',
    'audio/strings/76.mp3', 'audio/strings/79.mp3',
  ],
  piano: [
    'audio/piano/41.mp3', 'audio/piano/45.mp3', 'audio/piano/49.mp3', 'audio/piano/53.mp3', 'audio/piano/57.mp3',
    'audio/piano/61.mp3', 'audio/piano/65.mp3', 'audio/piano/69.mp3', 'audio/piano/73.mp3', 'audio/piano/77.mp3',
    'audio/piano/81.mp3', 'audio/piano/85.mp3',
  ],
  flute: [
    'audio/flute/60.mp3', 'audio/flute/64.mp3', 'audio/flute/69.mp3', 'audio/flute/72.mp3', 'audio/flute/76.mp3',
    'audio/flute/81.mp3', 'audio/flute/84.mp3', 'audio/flute/88.mp3', 'audio/flute/93.mp3',
  ],
} as const;

export type Instrument = keyof typeof SAMPLE_FILES;
export interface Sample { midi: number; buf: AudioBuffer }
export type SampleBank = Partial<Record<Instrument, Sample[]>>;

/** 가장 가까운 녹음과 재생 속도(음 높이 맞춤). 없으면 null */
export function pickSample(list: Sample[] | undefined, midi: number): { buf: AudioBuffer; rate: number } | null {
  if (!list || list.length === 0) return null;
  let best = list[0];
  for (const s of list) if (Math.abs(s.midi - midi) < Math.abs(best.midi - midi)) best = s;
  return { buf: best.buf, rate: Math.pow(2, (midi - best.midi) / 12) };
}

/** 악기 하나씩 불러온다. 한 악기가 다 준비되면 onReady(악기, 녹음 목록). 실패한 파일은 건너뛴다 */
export async function loadSamples(ctx: BaseAudioContext, onReady: (inst: Instrument, list: Sample[]) => void): Promise<void> {
  const base = import.meta.env.BASE_URL;
  const inline = (globalThis as { __LF_ASSETS?: Record<string, string> }).__LF_ASSETS;
  for (const inst of ['harp', 'strings', 'piano', 'flute'] as Instrument[]) {
    const list = await Promise.all(SAMPLE_FILES[inst].map(async (name): Promise<Sample | null> => {
      try {
        const url = inline ? inline[name] : `${base}assets/${name}`;
        if (!url) return null;
        const res = await fetch(url);
        if (!res.ok) return null;
        const buf = await decode(ctx, await res.arrayBuffer());
        return { midi: Number(name.match(/(\d+)\.mp3$/)![1]), buf };
      } catch { return null; }
    }));
    const ok = list.filter((s): s is Sample => !!s);
    if (ok.length) onReady(inst, ok);
  }
}

/** 오래된 사파리는 decodeAudioData가 Promise를 돌려주지 않는다 */
function decode(ctx: BaseAudioContext, data: ArrayBuffer): Promise<AudioBuffer> {
  return new Promise((resolve, reject) => {
    const p = ctx.decodeAudioData(data, resolve, reject);
    if (p && typeof p.then === 'function') p.then(resolve, reject);
  });
}

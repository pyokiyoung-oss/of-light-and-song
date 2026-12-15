// Web Audio 소리 엔진. 하프·현악·플루트는 실제 악기 녹음(samples.ts)을 쓰고,
// 녹음을 불러오기 전이나 없을 때는 코드로 합성한 소리로 대신한다. 돌 소리·종·바람·자연음은 합성.
// 버스: music(패드·플루트) / puzzle(하프·돌 소리) / nature(자연음) / ui(메뉴음)
// 규칙: 하프는 퍼즐 조작에만. 메뉴음은 나무 두드림. 화면이 바뀌어도 음악은 계속.

import { loadSamples, pickSample, type Instrument, type SampleBank } from './samples';
import { LIVE, SONGS, fitPhrase, layersFor, slotPlan, type PhraseNote, type Song, type ThemeNote } from '../core/songs';

const BPM = 72;
const BEAT = 60 / BPM;
const EIGHTH = BEAT / 2;
const SIXTEENTH = BEAT / 4;
/** D장조 펜타토닉: D E F# A B */
const PENTA = [0, 2, 4, 7, 9];
const ROOT_MIDI = 50; // D3

/** 펜타토닉 음계 번호 → MIDI 음 */
export function degreeToMidi(deg: number): number {
  const oct = Math.floor(deg / 5);
  const k = ((deg % 5) + 5) % 5;
  return ROOT_MIDI + 12 + oct * 12 + PENTA[k];
}
const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

/** 화음 하나가 이어지는 마디 수 (곡 데이터는 src/data/music.json) */
const BARS_PER_CHORD = 2;

/** 합성음 음량 → 녹음 음량 맞춤 (녹음은 process_audio.py 에서 악기별로 고르게 맞춰 둠) */
const SAMPLE_GAIN: Record<Instrument, number> = { harp: 1.15, strings: 9, flute: 6.5, piano: 1.0 };

export interface Volumes { music: number; puzzle: number; nature: number; ui: number }

export class AudioEngine {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private bus!: Record<keyof Volumes, GainNode>;
  private reverbIn!: GainNode;
  private harpCache = new Map<number, AudioBuffer>();
  /** 실제 악기 녹음. 악기마다 준비되는 대로 채워진다 */
  private bank: SampleBank = {};
  private t0 = 0;
  private nextBarTime = 0;
  /** 지금 곡과, 다음 화음부터 바뀔 곡 */
  private song: Song = SONGS.title;
  private pendingSong: Song | null = null;
  /** 지금 곡을 시작한 뒤 몇 번째 마디인지 */
  private songBar = 0;
  /** 등불 감상: 모은 지역의 곡을 차례로 */
  private playlist: string[] | null = null;
  private playlistAt = 0;
  /** 이 시각까지는 배경 선율·보조 악기가 쉰다 (완성 선율·엔딩·물길 소리와 겹치지 않게) */
  private duckUntil = 0;
  private melOut!: GainNode;
  private pianoOut!: AudioNode;
  private timer: number | null = null;
  private richness = 0;
  private padFilter!: BiquadFilterNode;
  private lastHarpSlot = -1;
  private volumes: Volumes = { music: 0.8, puzzle: 0.8, nature: 0.6, ui: 0.6 };
  private muted = false;
  /** 지금 곡의 조성: D장조에서 반음 몇 개. 퍼즐 하프도 같은 조로 울린다 */
  private key = 0;
  /** 내 노래: 플레이어가 만든 선율이 들어간 곡 (곡 이름 → 곡) */
  private personal: Record<string, Song> = {};
  /** 퍼즐 중 지금까지 이은 선율 (내 노래 자리가 있는 곡에서만 곡과 주고받는다). 없으면 null */
  private live: PhraseNote[] | null = null;
  /** 지금 화음 칸(2마디)에 노래할 선율 (칸 처음부터 8분음표 단위) */
  private slotMel: ThemeNote[] = [];

  private songOf(id: string): Song | undefined { return this.personal[id] ?? SONGS[id]; }

  /** 곡을 바꾼다 (다음 화음부터, 음악을 끊지 않고). id: music.json의 곡 이름 */
  setSong(id: string) {
    this.playlist = null;
    const next = this.songOf(id) ?? this.songOf('forest')!;
    if (next !== this.song) this.pendingSong = next; else this.pendingSong = null;
  }
  /** 내 노래로 바꿔 둔다. 그 곡이 흐르는 중이면 다음 화음부터 (곡의 흐름은 이어서) */
  setPersonal(id: string, song: Song) {
    this.personal[id] = song;
    if (this.pendingSong?.id === id) this.pendingSong = song;
    else if (this.song.id === id && this.song !== song) this.pendingSong = song;
  }
  /** 퍼즐 중 지금까지 이은 선율 (퍼즐 밖이면 null) */
  setLivePhrase(notes: PhraseNote[] | null) { this.live = notes; }
  /** 등불 감상: 곡들을 한 바퀴(주제 A·B·쉼)씩 차례로 */
  setPlaylist(ids: string[]) {
    const list = ids.filter((id) => this.songOf(id));
    if (!list.length) return;
    this.playlist = list;
    this.playlistAt = 0;
    const first = this.songOf(list[0])!;
    if (first !== this.song) this.pendingSong = first;
  }
  private dm(deg: number) { return degreeToMidi(deg) + this.key; }

  get started() { return !!this.ctx && this.ctx.state === 'running'; }

  /** 첫 탭에서 호출 (휴대폰 브라우저는 사용자 동작 전에는 소리를 못 낸다) */
  async start(): Promise<void> {
    if (!this.ctx) {
      const AC: typeof AudioContext = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      // 아이폰: 무음(진동) 스위치가 켜져 있어도 음악 앱처럼 소리가 나게 (Safari 16.4+, 없으면 무시)
      const session = (navigator as unknown as { audioSession?: { type: string } }).audioSession;
      if (session) { try { session.type = 'playback'; } catch { /* 지원하지 않음 */ } }
      const ctx = new AC({ latencyHint: 'interactive' });
      this.ctx = ctx;
      this.master = ctx.createGain();
      this.master.gain.value = 0;
      // 귀를 피곤하게 하는 고음역을 살짝 깎는다
      const tame = ctx.createBiquadFilter();
      tame.type = 'highshelf'; tame.frequency.value = 6000; tame.gain.value = -3.5;
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -18; comp.ratio.value = 3;
      this.master.connect(tame).connect(comp).connect(ctx.destination);

      const reverb = ctx.createConvolver();
      reverb.buffer = this.makeImpulse(3.2);
      this.reverbIn = ctx.createGain();
      this.reverbIn.gain.value = 0.45;
      this.reverbIn.connect(reverb).connect(this.master);

      const mk = () => { const g = ctx.createGain(); g.connect(this.master); return g; };
      this.bus = { music: mk(), puzzle: mk(), nature: mk(), ui: mk() };
      this.padFilter = ctx.createBiquadFilter();
      this.padFilter.type = 'lowpass'; this.padFilter.frequency.value = 700; this.padFilter.Q.value = 0.3;
      this.padFilter.connect(this.bus.music);
      const padSend = ctx.createGain(); padSend.gain.value = 0.5;
      this.padFilter.connect(padSend).connect(this.reverbIn);
      // 배경 선율 (잔향을 넉넉히)
      this.melOut = ctx.createGain();
      this.melOut.connect(this.bus.music);
      const melSend = ctx.createGain(); melSend.gain.value = 0.6; this.melOut.connect(melSend).connect(this.reverbIn);
      // 펠트 피아노: 높은 소리를 깎아 부드럽게
      const felt = ctx.createBiquadFilter(); felt.type = 'lowpass'; felt.frequency.value = 3600; felt.Q.value = 0.3;
      felt.connect(this.melOut);
      this.pianoOut = felt;
      this.applyVolumes();
      this.startNature();
      // 실제 악기 녹음은 소리가 켜진 뒤 뒤에서 불러온다 (그동안은 합성음)
      void loadSamples(ctx, (inst, list) => { this.bank[inst] = list; if (inst === 'strings') this.setRichness(this.richness); });
    }
    // 누르는 순간에는 휴대폰이 허락하지 않을 수 있다: 기다리지 않고 진행하고, 손을 뗄 때 unlock()이 깨운다
    if (this.ctx.state !== 'running') void this.ctx.resume().catch(() => undefined);
    // 아주 짧은 무음 재생 (일부 iOS에서 오디오 잠금 해제)
    const b = this.ctx.createBuffer(1, 1, 22050);
    const s = this.ctx.createBufferSource(); s.buffer = b; s.connect(this.ctx.destination); s.start();

    if (this.timer === null) {
      const now = this.ctx.currentTime;
      this.t0 = now + 0.1;
      this.nextBarTime = this.t0;
      this.master.gain.cancelScheduledValues(now);
      this.master.gain.setValueAtTime(0, now);
      this.master.gain.linearRampToValueAtTime(this.muted ? 0 : 0.9, now + 4); // 음악이 서서히 시작된다
      this.timer = window.setInterval(() => this.schedule(), 120);
      this.schedule();
    }
  }

  /**
   * 휴대폰 소리 잠금 풀기. 휴대폰 브라우저는 손가락을 '뗄 때'(pointerup·touchend·click)만
   * 소리를 허락하므로, 그때마다 멈춰 있으면 다시 깨운다. 첫 탭(누를 때)에서 못 켰어도 여기서 켜진다.
   */
  unlock() {
    const ctx = this.ctx;
    if (!ctx || ctx.state === 'running' || this.hiddenPaused) return;
    void ctx.resume().catch(() => undefined);
    const b = ctx.createBuffer(1, 1, 22050);
    const s = ctx.createBufferSource(); s.buffer = b; s.connect(ctx.destination); s.start();
  }

  private sleepP = 0;
  /** 잠들기 진행 0~1 (0 = 깨어 있음). 악기가 하나씩 빠지고 마지막엔 자연음만 */
  setSleep(p: number) {
    const v = Math.max(0, Math.min(1, p));
    if (Math.abs(v - this.sleepP) < 0.01) return;
    this.sleepP = v;
    this.applyVolumes();
  }

  // ---------- 갈림길 미리 듣기 (기획서 4-3, 약 8초) ----------

  private riverOut: GainNode | null = null;

  /** 물길의 짧은 선율. A: 하프와 낮은 첼로(A장조) / B: 나무 플루트와 부드러운 현악(G장조). 반환: 길이(초) */
  playRiver(kind: 'A' | 'B', fork: 'fork1' | 'fork2' = 'fork1'): number {
    const ctx = this.ctx;
    const total = BEAT * 9;
    if (!ctx || ctx.state !== 'running') return total;
    this.stopRiver();
    const out = ctx.createGain(); out.gain.value = 1;
    out.connect(this.bus.music);
    const send = ctx.createGain(); send.gain.value = 0.5; out.connect(send).connect(this.reverbIn);
    this.riverOut = out;
    const t0 = this.nextEighth() + EIGHTH;
    this.duckUntil = Math.max(this.duckUntil, t0 + total);
    const pent = (root: number, deg: number) => root + Math.floor(deg / 5) * 12 + PENTA[((deg % 5) + 5) % 5];
    if (fork === 'fork2') {
      if (kind === 'A') {
        // 별이 내려앉는 물길: 하프와 멀리서 들리는 허밍
        const root = 57;
        const mel: [number, number][] = [[7, 2], [5, 1], [7, 1], [9, 2], [8, 2], [7, 3], [5, 1], [7, 4]];
        let t = t0;
        for (const [d, b] of mel) { this.harp(pent(root, d), t, 0.38, out); t += b * EIGHTH; }
        this.hum(pent(root - 12, 5), t0, 8 * EIGHTH, out);
        this.hum(pent(root - 12, 7), t0 + 8 * EIGHTH, 8 * EIGHTH, out);
      } else {
        // 바람이 부는 물길: 플루트와 바람 소리
        const root = 62;
        const mel: [number, number][] = [[5, 2], [6, 2], [7, 3], [9, 1], [8, 2], [7, 2], [6, 2], [5, 4]];
        let t = t0;
        for (const [d, b] of mel) { this.flute(pent(root, d), t, b * EIGHTH * 1.05, out, 0.05); t += b * EIGHTH; }
        this.windGust(t0 - EIGHTH, 6 * EIGHTH, out);
        this.windGust(t0 + 8 * EIGHTH, 8 * EIGHTH, out);
      }
      return t0 - ctx.currentTime + total;
    }
    if (kind === 'A') {
      const root = 57; // A3
      const mel: [number, number][] = [[5, 2], [7, 1], [8, 1], [9, 3], [8, 1], [7, 2], [5, 2], [4, 2], [5, 4]];
      let t = t0;
      for (const [d, b] of mel) { this.harp(pent(root, d), t, 0.42, out); t += b * EIGHTH; }
      [[45, 0, 4], [42, 4, 4], [40, 8, 4], [45, 12, 6]].forEach(([m, at, len]) => this.cello(m, t0 + at * EIGHTH, len * EIGHTH, out));
    } else {
      const root = 55; // G3
      const mel: [number, number][] = [[7, 3], [8, 1], [9, 2], [7, 2], [6, 3], [5, 1], [7, 4]];
      let t = t0;
      for (const [d, b] of mel) { this.flute(pent(root, d) + 12, t, b * EIGHTH * 1.05, out, 0.05); t += b * EIGHTH; }
      [[[55, 59, 62], 0, 8], [[52, 55, 59, 62], 8, 8]].forEach(([ms, at, len]) =>
        (ms as number[]).forEach((m) => this.strings(m, t0 + (at as number) * EIGHTH, (len as number) * EIGHTH, out)));
    }
    return t0 - ctx.currentTime + total;
  }

  /**
   * 엔딩 곡 (기획서 4-5). 1: 하프·첼로·허밍 A장조 / 2: 하프·나무 플루트·바람 D장조 /
   * 3: 나무 플루트·현악·하프 G장조 / 4: 플루트와 현악으로 시작해 악기가 하나씩 빠진다 (끝은 앱이 자연음만 남긴다)
   * encore: 네 엔딩의 선율을 엮고, 마지막 소절은 여행자가 이은 빛의 길(bar: 음 높이 목록).
   * 반환: 길이(초)
   */
  playEnding(id: string, bar: number[] = []): number {
    const ctx = this.ctx;
    const motif: Record<string, { root: number; mel: [number, number][] }> = {
      ending1: { root: 57, mel: [[5, 2], [7, 1], [8, 1], [9, 3], [8, 1], [7, 2], [5, 2], [7, 2], [9, 2], [10, 4], [9, 2], [7, 2], [5, 6]] },
      ending2: { root: 62, mel: [[5, 2], [6, 2], [7, 3], [9, 1], [8, 2], [7, 2], [9, 2], [10, 2], [9, 3], [7, 1], [6, 2], [5, 6]] },
      ending3: { root: 55, mel: [[7, 3], [8, 1], [9, 2], [7, 2], [6, 3], [5, 1], [7, 2], [8, 2], [9, 2], [10, 2], [9, 2], [7, 6]] },
      ending4: { root: 55, mel: [[7, 4], [6, 2], [5, 4], [4, 2], [5, 6], [7, 4], [5, 8]] },
    };
    const seq = id === 'encore' ? ['ending1', 'ending2', 'ending3', 'ending4'] : [id];
    const total = seq.reduce((s, k) => s + (motif[k]?.mel.reduce((a, [, b]) => a + b, 0) ?? 0) * (id === 'encore' ? 0.5 : 1), 0) * EIGHTH + bar.length * 2 * EIGHTH + 4;
    if (!ctx || ctx.state !== 'running') return total;
    this.stopRiver();
    const out = ctx.createGain(); out.gain.value = 1;
    out.connect(this.bus.music);
    const send = ctx.createGain(); send.gain.value = 0.55; out.connect(send).connect(this.reverbIn);
    this.riverOut = out;
    const pent = (root: number, deg: number) => root + Math.floor(deg / 5) * 12 + PENTA[((deg % 5) + 5) % 5];
    let t = this.nextEighth() + EIGHTH * 2;
    this.duckUntil = Math.max(this.duckUntil, t + total);
    for (const k of seq) {
      const m = motif[k];
      if (!m) continue;
      const enc = id === 'encore';
      // 앙코르는 네 선율의 앞 소절만 이어 부른다
      const mel = enc ? m.mel.slice(0, Math.ceil(m.mel.length / 2)) : m.mel;
      const t0 = t;
      const len = mel.reduce((a, [, b]) => a + b, 0) * EIGHTH;
      mel.forEach(([d, b], j) => {
        const midi = pent(m.root, d);
        if (k === 'ending1') this.harp(midi, t, 0.4, out);
        else if (k === 'ending2') { if (j % 2) this.harp(midi, t, 0.34, out); else this.flute(midi + 12, t, b * EIGHTH * 1.05, out, 0.045); }
        else if (k === 'ending3') { this.flute(midi + 12, t, b * EIGHTH * 1.05, out, 0.05); if (j % 3 === 2) this.harp(midi, t + 0.02, 0.26, out); }
        else if (k === 'ending4') { if (enc || t - t0 < len * 0.55) this.flute(midi + 12, t, b * EIGHTH * 1.05, out, 0.04 * (enc ? 1 : 1 - (t - t0) / len)); }
        t += b * EIGHTH;
      });
      if (k === 'ending1') {
        [[45, 0, 0.5], [42, 0.5, 0.5]].forEach(([mid, a, l]) => this.cello(mid, t0 + a * len, l * len, out));
        this.hum(pent(m.root - 12, 5), t0 + len * 0.25, len * 0.7, out);
      } else if (k === 'ending2') {
        this.windGust(t0, len * 0.4, out);
        this.windGust(t0 + len * 0.6, len * 0.4, out);
      } else if (k === 'ending3') {
        [[55, 59, 62], [52, 55, 59]].forEach((ms, h) => ms.forEach((mid) => this.strings(mid, t0 + h * len * 0.5, len * 0.5, out)));
      } else if (k === 'ending4') {
        // 현악이 먼저 빠지고, 플루트가 뒤따라 빠진다
        [55, 59, 62].forEach((mid) => this.strings(mid, t0, len * (enc ? 1 : 0.35), out));
        if (!enc) { this.windGust(t0 + len * 0.4, len * 0.5, out); this.windGust(t0 + len * 0.8, len * 0.5, out); }
      }
    }
    // 앙코르: 여행자가 이은 빛의 길이 곡의 마지막 소절이 된다 (모든 악기가 함께)
    bar.forEach((d, j) => {
      const midi = pent(57, d);
      this.harp(midi, t, 0.42, out);
      this.flute(midi + 12, t, EIGHTH * 2.1, out, 0.03);
      if (j === bar.length - 1) { this.cello(45, t, EIGHTH * 6, out); this.hum(pent(45, 5), t, EIGHTH * 6, out); }
      t += EIGHTH * 2;
    });
    return t - ctx.currentTime + 2;
  }

  stopRiver() {
    const ctx = this.ctx, out = this.riverOut;
    if (!ctx || !out) return;
    out.gain.setTargetAtTime(0, ctx.currentTime, 0.25);
    window.setTimeout(() => out.disconnect(), 2000);
    this.riverOut = null;
  }

  /** 낮은 첼로: 톱니파를 어둡게 거르고 천천히 부풀린다 */
  private cello(midi: number, t: number, dur: number, dest: AudioNode) {
    if (this.sustained('strings', midi, t, dur, 0.05, dest, 0.5, 0.9)) return;
    const ctx = this.ctx!;
    const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = mtof(midi);
    const vib = ctx.createOscillator(); vib.frequency.value = 5; const vg = ctx.createGain(); vg.gain.value = 4;
    vib.connect(vg).connect(o.detune);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 520; lp.Q.value = 0.4;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.05, t + 0.5);
    g.gain.setValueAtTime(0.05, t + dur - 0.1); g.gain.linearRampToValueAtTime(0, t + dur + 0.9);
    o.connect(lp).connect(g).connect(dest);
    o.start(t); vib.start(t); o.stop(t + dur + 1); vib.stop(t + dur + 1);
  }

  /** 부드러운 현악: 두 줄의 톱니파를 살짝 어긋나게 */
  private strings(midi: number, t: number, dur: number, dest: AudioNode) {
    if (this.sustained('strings', midi, t, dur, 0.03, dest, 1.0, 1.4)) return;
    const ctx = this.ctx!;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.022, t + 1.0);
    g.gain.setValueAtTime(0.022, t + dur - 0.2); g.gain.linearRampToValueAtTime(0, t + dur + 1.4);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1100;
    lp.connect(g).connect(dest);
    [-7, 6].forEach((det) => {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = mtof(midi); o.detune.value = det;
      o.connect(lp); o.start(t); o.stop(t + dur + 1.6);
    });
  }

  setVolumes(v: Volumes) { this.volumes = v; this.applyVolumes(); }
  private applyVolumes() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const curve = (x: number) => x * x; // 귀에 자연스러운 음량 곡선
    // 잠들기 끝무렵에는 음악이 사라지고 자연음만 남는다
    const sleepFade = Math.max(0, Math.min(1, (this.sleepP - 0.7) / 0.3));
    this.bus.music.gain.setTargetAtTime(curve(this.volumes.music) * 0.9 * (1 - sleepFade), t, sleepFade > 0 ? 3 : 0.1);
    this.bus.puzzle.gain.setTargetAtTime(curve(this.volumes.puzzle) * 1.0, t, 0.1);
    this.bus.nature.gain.setTargetAtTime(curve(this.volumes.nature) * 0.5, t, 0.1);
    this.bus.ui.gain.setTargetAtTime(curve(this.volumes.ui) * 0.7, t, 0.1);
  }

  /** 페이지가 숨겨지면 조용히, 돌아오면 다시 */
  private hiddenPaused = false;
  suspend() { this.hiddenPaused = true; void this.ctx?.suspend(); }
  resume() { this.hiddenPaused = false; if (this.ctx && this.timer !== null) void this.ctx.resume(); }

  /** 0~1: 빛의 길이 이어질수록 화음이 풍성해진다 */
  setRichness(v: number) {
    this.richness = Math.max(0, Math.min(1, v));
    if (!this.ctx) return;
    // 실제 현악은 합성음보다 거칠지 않아 필터를 더 연다
    const real = !!this.bank.strings;
    this.padFilter.frequency.setTargetAtTime(real ? 2000 + this.richness * 3200 : 800 + this.richness * 1000, this.ctx.currentTime, 1.2);
  }

  // ---------- 배경 음악 ----------

  private schedule() {
    if (!this.ctx) return;
    const ahead = this.ctx.currentTime + 0.6;
    while (this.nextBarTime < ahead) {
      this.playBar(this.nextBarTime);
      this.nextBarTime += BEAT * 4;
    }
  }

  private playBar(t: number) {
    // 곡 바꾸기·등불 감상 다음 곡: 화음이 바뀌는 자리에서
    if (this.songBar % BARS_PER_CHORD === 0) {
      const phraseBars = this.song.chords.length * BARS_PER_CHORD;
      if (this.playlist && this.songBar > 0 && this.songBar % (phraseBars * (this.song.themes.length + 1)) === 0) {
        this.playlistAt = (this.playlistAt + 1) % this.playlist.length;
        const next = this.songOf(this.playlist[this.playlistAt])!;
        if (next !== this.song) this.pendingSong = next;
      }
      if (this.pendingSong) {
        // 같은 곡의 내 노래로 바뀔 때는 흐름을 이어 간다
        if (this.pendingSong.id !== this.song.id) this.songBar = 0;
        this.song = this.pendingSong; this.pendingSong = null;
      }
      this.key = this.song.key;
    }
    const song = this.song;
    const bar = this.songBar++;
    const phraseBars = song.chords.length * BARS_PER_CHORD;
    const chord = song.chords[Math.floor(bar / BARS_PER_CHORD) % song.chords.length];
    const firstBar = bar % BARS_PER_CHORD === 0;
    const dur = BEAT * 4 * BARS_PER_CHORD;
    const L = layersFor(song, this.richness, this.sleepP);
    const quiet = t < this.duckUntil;

    // 1. 화성: 풍성함에 따라 2~4음. 2. 낮은 현
    if (firstBar) {
      chord.pad.slice(0, L.padVoices).forEach((m, k) => this.pad(m, t, dur, k === 0 ? 0.045 : 0.035));
      if (L.bass) this.pad(chord.bass, t, dur, 0.038, true);
    }

    // 3. 선율: 화음 칸(2마디)마다 무엇을 노래할지 정한다.
    //    보통은 주제 A, 주제 B, 쉼. 내 노래 자리가 있는 곡의 퍼즐에서는 지금까지 이은 선율과 곡이 번갈아 노래한다.
    if (firstBar) {
      const slot = Math.floor((bar % phraseBars) / BARS_PER_CHORD);
      const plan = slotPlan(song, Math.floor(bar / phraseBars), slot, !!this.live && !!song.mine);
      this.slotMel = [];
      if (plan === LIVE) {
        // 지금 선율은 풍성함과 상관없이 (판이 아직 어두워도 내 선율은 들린다). 두 음부터
        if (this.live && this.live.length >= 2 && this.sleepP < 0.2) this.slotMel = fitPhrase(this.live, chord, song.key);
      } else if (plan >= 0 && L.melody) {
        const lo = slot * BARS_PER_CHORD * 8;
        this.slotMel = song.themes[plan].filter((n) => n.at >= lo && n.at < lo + BARS_PER_CHORD * 8).map((n) => ({ ...n, at: n.at - lo }));
      }
    }
    const singing = this.slotMel.length > 0;
    if (singing && !quiet) {
      const from = (bar % BARS_PER_CHORD) * 8;
      for (const n of this.slotMel) {
        if (n.at < from || n.at >= from + 8) continue;
        const midi = this.dm(n.degree) + 12 * song.melOct;
        this.melodyNote(song, midi, t + (n.at - from) * EIGHTH, n.len * EIGHTH);
      }
    }

    // 4. 보조 악기: 선율이 쉬는 동안 대신 노래하고, 선율이 있을 때는 작게 (악기는 쌓이지 않고 교체된다)
    if (L.support && !quiet) this.supportBar(song, chord.pad, bar, t, singing ? 0.55 : 1);
  }

  /** 배경 선율이 울린 시각들 (오디오 시계). 등불 빛이 선율에 맞춰 숨 쉬게 한다 */
  private melodyTimes: number[] = [];
  /** 지금 선율이 얼마나 울리고 있는가 0~1 (막 울린 음일수록 크다) */
  melodyPulse(): number {
    const ctx = this.ctx;
    if (!ctx) return 0;
    const now = ctx.currentTime;
    this.melodyTimes = this.melodyTimes.filter((x) => x > now - 3);
    let v = 0;
    for (const x of this.melodyTimes) if (x <= now) v = Math.max(v, Math.exp(-(now - x) / 0.9));
    return v;
  }

  private melodyNote(song: Song, midi: number, t: number, dur: number) {
    this.melodyTimes.push(t);
    switch (song.melody) {
      case 'flute': this.flute(midi, t, dur * 1.05, this.melOut, 0.042); break;
      case 'piano': this.piano(midi, t, 0.32); break;
      case 'hum': this.hum(midi, t, dur, this.melOut, 0.04); break;
      case 'strings':
        if (!this.sustained('strings', midi, t, dur, 0.034, this.melOut, Math.min(0.5, dur * 0.3), 0.9)) this.hum(midi, t, dur, this.melOut, 0.04);
        break;
    }
  }

  /** 보조 악기 한 마디. pad: 지금 화음의 음들 */
  private supportBar(song: Song, pad: number[], bar: number, t: number, level: number) {
    const tones = [...pad].sort((a, b) => a - b);
    const voice = (midi: number, at: number, g: number) =>
      song.support === 'piano' ? this.piano(midi, t + at * EIGHTH, g * level) : this.glass(midi, t + at * EIGHTH, g * level);
    if (song.pattern === 'arp') {
      // 펼친 화음: 홀수 마디는 위에서 아래로, 박자를 조금씩 비켜서
      // 한 옥타브 위에서 반짝이게
      const up = bar % 2 === 0;
      const order = up ? tones : [...tones].reverse();
      const at = up ? [0, 2, 4, 6] : [1, 3, 4, 6];
      at.forEach((a, k) => voice(order[k % order.length] + 12, a, k === 0 ? 0.19 : 0.14));
    } else if (song.pattern === 'sparse') {
      // 드문드문 맑은 소리 (화음마다 한두 번)
      const top = tones[tones.length - 1] + 12;
      if (bar % 2 === 0) { voice(top, 2, 0.035); voice(tones[2] + 12, 5, 0.024); }
      else { voice(tones[1] + 12, 1, 0.026); voice(top, 5, 0.03); }
    } else if (song.pattern === 'drops') {
      // 수정동굴의 물방울: 정해진 듯 아닌 듯한 자리에 높은 음
      const at = (bar * 3) % 8;
      voice(this.dm(5 + ((bar * 7) % 5)) + 12, at, 0.03);
      if (bar % 3 === 1) voice(this.dm(8 + (bar % 2)) + 12, (at + 5) % 8, 0.02);
    }
  }

  /** 오프닝 장면 소리: 별이 물에 닿을 때·등불이 켜질 때·제목이 떠오를 때 맑은 차임 몇 음 (하프 아님) */
  sparkle(kind: 'star' | 'lantern' | 'title') {
    const ctx = this.ctx; if (!ctx || ctx.state !== 'running') return;
    const t = this.nextEighth();
    const seq = kind === 'star' ? [9, 7] : kind === 'lantern' ? [5, 7, 9] : [5, 7, 9, 10];
    seq.forEach((d, k) => this.glass(this.dm(d) + 12, t + k * EIGHTH * (kind === 'title' ? 1 : 1.5), kind === 'title' ? 0.045 : 0.04));
  }

  /** 유리 차임: 배경 음악용 맑은 종 (종방울꽃 소리보다 여리고 길다) */
  private glass(midi: number, t: number, level: number) {
    const ctx = this.ctx!;
    const f = mtof(midi);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(level, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0005, t + 3.4);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 4200;
    g.connect(lp).connect(this.melOut);
    [[1, 1], [3.01, 0.18], [5.2, 0.05]].forEach(([m, a]) => {
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f * m;
      const og = ctx.createGain(); og.gain.value = a;
      o.connect(og).connect(g); o.start(t); o.stop(t + 3.5);
    });
  }

  /** 펠트 피아노: 녹음이 있으면 녹음, 없으면 부드러운 합성음 */
  private piano(midi: number, t: number, gain: number) {
    const ctx = this.ctx!;
    const real = pickSample(this.bank.piano, midi);
    const g = ctx.createGain();
    g.connect(this.pianoOut);
    if (real) {
      const src = ctx.createBufferSource(); src.buffer = real.buf; src.playbackRate.value = real.rate;
      g.gain.value = gain * SAMPLE_GAIN.piano;
      src.connect(g); src.start(Math.max(t, ctx.currentTime));
      return;
    }
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain * 0.25, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0005, t + 2.2);
    const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = mtof(midi);
    o.connect(g); o.start(t); o.stop(t + 2.3);
  }

  private pad(midi: number, t: number, dur: number, gain: number, low = false) {
    // 아주 낮은 음은 녹음을 많이 낮추면 탁해지므로 한 옥타브 올린다
    if (this.sustained('strings', midi < 34 ? midi + 12 : midi, t, dur, gain * (low ? 1.1 : 0.9), this.padFilter, 2.2, 2.8)) return;
    const ctx = this.ctx!;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + 2.2);
    g.gain.setValueAtTime(gain, t + dur - 0.2);
    g.gain.linearRampToValueAtTime(0, t + dur + 2.8);
    g.connect(this.padFilter);
    const types: OscillatorType[] = low ? ['sine', 'triangle'] : ['triangle', 'sine'];
    types.forEach((type, k) => {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = mtof(midi);
      o.detune.value = k === 0 ? -4 : 5;
      o.connect(g);
      o.start(t); o.stop(t + dur + 3);
    });
  }

  /** 멀리서 들리는 허밍: 부드러운 세모파 두 겹, 높은 소리는 걸러 낸다 */
  private hum(midi: number, t: number, dur: number, dest: AudioNode, level = 0.035) {
    const ctx = this.ctx!;
    if (this.bank.strings) {
      // 멀리서 들리는 현악: 높은 소리를 걸러 허밍처럼
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2200; lp.connect(dest);
      if (this.sustained('strings', midi, t, dur, level * 0.8, lp, 0.5, 0.6)) return;
    }
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(level, t + 0.5);
    g.gain.linearRampToValueAtTime(level * 0.8, t + dur * 0.8);
    g.gain.linearRampToValueAtTime(0, t + dur + 0.6);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2200;
    lp.connect(g).connect(dest);
    [-6, 6].forEach((det) => {
      const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = mtof(midi); o.detune.value = det;
      o.connect(lp); o.start(t); o.stop(t + dur + 0.8);
    });
  }

  /** 지나가는 바람 한 줄기: 걸러 낸 잡음이 부풀었다 가라앉는다 */
  private windGust(t: number, dur: number, dest: AudioNode, level = 0.05) {
    const ctx = this.ctx!;
    if (!this.windCache) {
      const len = ctx.sampleRate * 3;
      const b = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = b.getChannelData(0);
      let lp = 0;
      for (let i = 0; i < len; i++) { lp = lp * 0.9 + (Math.random() * 2 - 1) * 0.1; d[i] = lp * 3; }
      this.windCache = b;
    }
    const src = ctx.createBufferSource(); src.buffer = this.windCache; src.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 0.8;
    bp.frequency.setValueAtTime(380, t); bp.frequency.linearRampToValueAtTime(820, t + dur * 0.5); bp.frequency.linearRampToValueAtTime(460, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(level, t + dur * 0.45); g.gain.linearRampToValueAtTime(0, t + dur);
    src.connect(bp).connect(g).connect(dest);
    src.start(t); src.stop(t + dur + 0.1);
  }
  private windCache: AudioBuffer | null = null;

  private flute(midi: number, t: number, dur: number, dest?: AudioNode, level = 0.045) {
    const ctx = this.ctx!;
    if (this.bank.flute) {
      const out = dest ?? this.bus.music;
      const send = ctx.createGain(); send.gain.value = 0.6; send.connect(this.reverbIn);
      const g = ctx.createGain(); g.connect(out); g.connect(send);
      if (this.sustained('flute', midi, t, dur, level, g, 0.12, 0.4)) return;
    }
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(level, t + 0.25);
    g.gain.linearRampToValueAtTime(level * 0.67, t + dur * 0.7);
    g.gain.linearRampToValueAtTime(0, t + dur + 0.4);
    const o = ctx.createOscillator();
    o.type = 'sine'; o.frequency.value = mtof(midi);
    const vib = ctx.createOscillator(); vib.frequency.value = 4.6;
    const vibG = ctx.createGain(); vibG.gain.value = 3;
    vib.connect(vibG).connect(o.detune);
    o.connect(g);
    g.connect(dest ?? this.bus.music);
    const send = ctx.createGain(); send.gain.value = 0.6; g.connect(send).connect(this.reverbIn);
    o.start(t); vib.start(t); o.stop(t + dur + 0.5); vib.stop(t + dur + 0.5);
  }

  private startNature() {
    const ctx = this.ctx!;
    // 갈색 잡음 → 낮은 통과 필터: 멀리서 부는 바람과 시냇물
    const len = ctx.sampleRate * 4;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = last * 3.2; }
    // 이음매가 들리지 않게 양 끝을 맞춘다
    for (let i = 0; i < 2000; i++) { const k = i / 2000; d[i] = d[i] * k + d[len - 2000 + i] * (1 - k); }
    const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 520;
    const g = ctx.createGain(); g.gain.value = 0.35;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.07;
    const lfoG = ctx.createGain(); lfoG.gain.value = 0.15;
    lfo.connect(lfoG).connect(g.gain);
    src.connect(lp).connect(g).connect(this.bus.nature);
    src.start(); lfo.start();
  }

  // ---------- 퍼즐 소리 ----------

  /** 탭 즉시: 돌이 맞물리는 부드러운 소리 */
  stoneClick() {
    const ctx = this.ctx; if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(190, t); o.frequency.exponentialRampToValueAtTime(90, t + 0.08);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.22, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
    o.connect(g).connect(this.bus.puzzle); o.start(t); o.stop(t + 0.15);
    const n = ctx.createBufferSource(); n.buffer = this.noiseBurst();
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 900; bp.Q.value = 1.2;
    const ng = ctx.createGain(); ng.gain.value = 0.05;
    n.connect(bp).connect(ng).connect(this.bus.puzzle); n.start(t);
  }

  /** 다음 16분음표 박자에 맞춰 하프 한 음. 8분음표 하나에 한 음만 (연타해도 겹치지 않음) */
  harpTap(degree: number, gain = 0.5): void {
    const ctx = this.ctx; if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime + 0.02;
    const slot = Math.ceil((now - this.t0) / SIXTEENTH);
    const eighthSlot = Math.floor(slot / 2);
    if (eighthSlot <= this.lastHarpSlot) return;
    this.lastHarpSlot = eighthSlot;
    this.harp(this.dm(degree), this.t0 + slot * SIXTEENTH, gain);
  }

  /** 다음 8분음표 박자의 시각 */
  nextEighth(): number {
    const ctx = this.ctx; if (!ctx) return 0;
    const now = ctx.currentTime + 0.05;
    return this.t0 + Math.ceil((now - this.t0) / EIGHTH) * EIGHTH;
  }

  /**
   * 선율을 박자에 맞춰 연주하고, 음마다 onNote(순서)를 화면 쪽에 알린다.
   * 반환: 연주가 끝나기까지 남은 초
   */
  playMelody(notes: { degree: number; beats: number; chord?: number[]; quiet?: boolean; color?: number }[], onNote?: (k: number) => void): number {
    const ctx = this.ctx;
    const total = notes.reduce((s, n) => s + n.beats, 0) * EIGHTH;
    if (!ctx || ctx.state !== 'running') {
      // 소리가 없어도 화면 연출은 같은 박자로
      let acc = 0;
      notes.forEach((n, k) => { window.setTimeout(() => onNote?.(k), acc * 1000); acc += n.beats * EIGHTH; });
      return total + 0.5;
    }
    const start = this.nextEighth() + EIGHTH;
    let t = start;
    notes.forEach((n, k) => {
      // 빛의 색이 바뀌면 음색이 바뀐다: 장밋빛은 나무 플루트, 산호빛은 하프와 플루트가 함께
      const rose = n.color === 4, coral = n.color === 8;
      this.harp(this.dm(n.degree), t, n.quiet ? 0.1 : rose ? 0.22 : 0.55);
      if ((rose || coral) && !n.quiet) this.flute(this.dm(n.degree) + 12, t, Math.max(1, n.beats) * EIGHTH * 1.1, this.bus.puzzle, rose ? 0.07 : 0.05);
      n.chord?.forEach((c) => this.harp(this.dm(c), t + 0.03, 0.3));
      const delay = (t - ctx.currentTime) * 1000;
      window.setTimeout(() => onNote?.(k), Math.max(0, delay));
      t += n.beats * EIGHTH;
    });
    this.lastHarpSlot = Math.floor((t - this.t0) / EIGHTH);
    this.duckUntil = Math.max(this.duckUntil, t + 0.5);
    return t - ctx.currentTime + 0.8;
  }

  /** 들꽃의 단서: 다음 8분음표에 아주 작고 높은 하프 소리 (빈도 제한과 따로) */
  /** 종방울꽃: 맑은 종소리 (사인파와 배음 몇 개, 천천히 사라진다). after: 몇 박자 뒤(8분음표 단위) */
  bellNote(degree: number, after = 0) {
    const ctx = this.ctx; if (!ctx || ctx.state !== 'running') return;
    const t = this.nextEighth() + EIGHTH * (1 + after);
    const f = mtof(this.dm(degree) + 12);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.09, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0008, t + 2.4);
    g.connect(this.bus.puzzle);
    const send = ctx.createGain(); send.gain.value = 0.7; g.connect(send).connect(this.reverbIn);
    [[1, 1], [2.76, 0.32], [5.4, 0.12]].forEach(([m, a]) => {
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f * m;
      const og = ctx.createGain(); og.gain.value = a;
      o.connect(og).connect(g); o.start(t); o.stop(t + 2.5);
    });
  }

  /** 바람꽃: 짧은 바람 한 줄기 */
  gust() {
    const ctx = this.ctx; if (!ctx || ctx.state !== 'running') return;
    this.windGust(ctx.currentTime + 0.02, 1.1, this.bus.puzzle, 0.06);
  }

  /** 퍼즐 완성 순간: 하프가 아래에서 위로 한 번 훑고, 따뜻한 화음이 부드럽게 부풀었다 사라진다 */
  solvedCue() {
    const ctx = this.ctx; if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime + 0.03;
    [0, 2, 4, 5, 7, 9].forEach((d, k) => this.harp(this.dm(d + 3), t + k * 0.055, 0.34 - k * 0.02));
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.05, t + 0.35); g.gain.linearRampToValueAtTime(0, t + 1.8);
    g.connect(this.bus.puzzle);
    const send = ctx.createGain(); send.gain.value = 0.6; g.connect(send).connect(this.reverbIn);
    [0, 4, 7].forEach((st) => {
      const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = mtof(this.dm(5) - 12 + st);
      o.connect(g); o.start(t); o.stop(t + 1.9);
    });
  }

  chime(degree: number) {
    const ctx = this.ctx; if (!ctx || ctx.state !== 'running') return;
    this.harp(this.dm(degree), this.nextEighth() + EIGHTH, 0.18);
  }

  /** 하프: 카플러스-스트롱 현 합성 (음마다 한 번 만들어 재사용) */
  private harp(midi: number, t: number, gain: number, dest?: AudioNode) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    const real = pickSample(this.bank.harp, midi);
    if (real) { src.buffer = real.buf; src.playbackRate.value = real.rate; gain *= SAMPLE_GAIN.harp; }
    else src.buffer = this.harpBuffer(midi);
    const g = ctx.createGain(); g.gain.value = gain;
    src.connect(g);
    g.connect(dest ?? this.bus.puzzle);
    const send = ctx.createGain(); send.gain.value = 0.5;
    g.connect(send).connect(this.reverbIn);
    src.start(Math.max(t, ctx.currentTime));
  }

  /**
   * 길게 켜는 녹음(현악·플루트)을 dur초 동안. 녹음이 짧으면 소리가 안정된 구간부터 다시 틀어
   * 1초 동안 겹쳐 이어 붙인다(이음매가 들리지 않게). attack·release는 부풀고 사라지는 시간.
   * 녹음이 없으면 false (부른 쪽이 합성음으로 대신한다)
   */
  private sustained(inst: Instrument, midi: number, t: number, dur: number, level: number, dest: AudioNode, attack: number, release: number): boolean {
    const p = pickSample(this.bank[inst], midi);
    if (!p) return false;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const g = ctx.createGain();
    const peak = level * SAMPLE_GAIN[inst];
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + attack);
    g.gain.setValueAtTime(peak, Math.max(t + attack, t + dur - 0.1));
    g.gain.linearRampToValueAtTime(0, t + dur + release);
    g.connect(dest);
    const end = t + dur + release + 0.05;
    const tail = 0.7;                       // 녹음 끝에 미리 넣어 둔 사라짐 구간
    const loopFrom = Math.min(1.5, p.buf.duration * 0.3); // 소리가 안정된 지점 (녹음 안의 초)
    const xf = 1.0;                         // 겹치는 시간
    let at = t, offset = 0;
    for (let k = 0; at < end && k < 12; k++) {
      const seg = (p.buf.duration - offset) / p.rate - tail; // 이 목소리가 낼 수 있는 길이(실제 초)
      const vg = ctx.createGain();
      const src = ctx.createBufferSource(); src.buffer = p.buf; src.playbackRate.value = p.rate;
      src.connect(vg).connect(g);
      if (k > 0) { vg.gain.setValueAtTime(0, at); vg.gain.linearRampToValueAtTime(1, at + xf); }
      const stopAt = Math.min(end, at + seg);
      if (stopAt < end) { vg.gain.setValueAtTime(1, stopAt - xf); vg.gain.linearRampToValueAtTime(0, stopAt); }
      const startAt = Math.max(at, now);
      src.start(startAt, offset + (startAt - at) * p.rate);
      src.stop(stopAt + 0.05);
      if (stopAt >= end || seg <= xf + 0.5) break;
      at = stopAt - xf; offset = loopFrom;
    }
    return true;
  }

  private harpBuffer(midi: number): AudioBuffer {
    const hit = this.harpCache.get(midi);
    if (hit) return hit;
    const ctx = this.ctx!;
    const sr = ctx.sampleRate;
    const len = Math.floor(sr * 2.6);
    const buf = ctx.createBuffer(1, len, sr);
    const out = buf.getChannelData(0);
    const period = sr / mtof(midi);
    const N = Math.max(2, Math.floor(period));
    const frac = period - N;
    const line = new Float32Array(N + 1);
    // 부드러운 퉁김: 저역 통과된 잡음으로 시작
    let prev = 0;
    for (let i = 0; i <= N; i++) { const r = Math.random() * 2 - 1; prev = prev * 0.55 + r * 0.45; line[i] = prev; }
    const decay = 0.9965 - Math.max(0, midi - 70) * 0.0006;
    let idx = 0;
    let last = 0;
    for (let i = 0; i < len; i++) {
      const a = line[idx];
      const b = line[(idx + 1) % (N + 1)];
      const v = (a * (1 - frac) + b * frac);
      const nv = decay * 0.5 * (v + last);
      last = v;
      line[idx] = nv;
      out[i] = v;
      idx = (idx + 1) % (N + 1);
    }
    // 시작 순간의 딸깍임을 줄이고 끝을 부드럽게
    for (let i = 0; i < 64; i++) out[i] *= i / 64;
    for (let i = 0; i < 4000; i++) out[len - 1 - i] *= i / 4000;
    let peak = 0; for (let i = 0; i < len; i++) peak = Math.max(peak, Math.abs(out[i]));
    if (peak > 0) for (let i = 0; i < len; i++) out[i] *= 0.6 / peak;
    this.harpCache.set(midi, buf);
    return buf;
  }

  // ---------- 메뉴 소리 (하프와 구분되는 나무 두드림) ----------

  uiTap() {
    const ctx = this.ctx; if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = 520;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.18, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2200;
    o.connect(lp).connect(g).connect(this.bus.ui); o.start(t); o.stop(t + 0.1);
  }

  // ---------- 도우미 ----------

  private noiseCache: AudioBuffer | null = null;
  private noiseBurst(): AudioBuffer {
    if (this.noiseCache) return this.noiseCache;
    const ctx = this.ctx!;
    const len = Math.floor(ctx.sampleRate * 0.05);
    const b = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
    return (this.noiseCache = b);
  }

  private makeImpulse(seconds: number): AudioBuffer {
    const ctx = this.ctx!;
    const len = Math.floor(ctx.sampleRate * seconds);
    const b = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        lp = lp * 0.6 + (Math.random() * 2 - 1) * 0.4; // 어두운 잔향
        d[i] = lp * Math.pow(1 - i / len, 2.6);
      }
    }
    return b;
  }
}

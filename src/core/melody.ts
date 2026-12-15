// 빛의 길 → 선율 해석 (기획서 5-3 「내 풀이 = 내 연주」). 순수 로직.
// 음높이는 '펜타토닉 음계 안의 몇 번째 음(degree)'으로만 정하고, 실제 조성은 소리 엔진이 정한다.
import { litOrder } from './light';
import type { LightResult, PuzzleDef, PuzzleState } from './types';

export interface MelodyNote {
  /** 이 음이 연주될 때 함께 빛나는 칸 */
  cell: number;
  /** 펜타토닉 음계 번호 (0 = 으뜸음, 5 = 한 옥타브 위) */
  degree: number;
  /** 길이 (8분음표 단위) */
  beats: number;
  /** 함께 울릴 음 (빛의 합류·덩굴·열매에서 화음) */
  chord?: number[];
  /** 빛의 색 비트(COLOR_BIT). 색이 바뀌면 음색이 바뀐다 (plain·없음은 하프) */
  color?: number;
}

const MIN_DEG = 2, MAX_DEG = 9;
const clamp = (v: number) => Math.max(MIN_DEG, Math.min(MAX_DEG, v));

/**
 * 빛이 흐른 경로를 선율로 (기획서 5-3 「내 풀이 = 내 연주」). 같은 퍼즐도 길이 다르면 다른 선율이 된다.
 * 이 선율은 완성 연주·악보 띠·지역 곡의 주제(내 노래)에 함께 쓰인다 — pathToSong 참고
 */
export function pathToMelody(def: PuzzleDef, st: PuzzleState, light: LightResult, maxNotes = 10, path?: Set<number>): MelodyNote[] {
  const onPath = path ?? mainPath(def, light);
  const order = litOrder(def, light).filter((i) => onPath.has(i) && def.cells[i].kind !== 'source' && def.cells[i].kind !== 'water');
  return joinRepeats(shorten(pathToSong(def, light, order, onPath), maxNotes));
}

/**
 * 줄이고 나서 같은 높이의 음이 붙어 있으면 (D D D처럼 제자리걸음하지 않게):
 * 합쳐도 4 이하면 한 음으로, 아니면 뒤 음을 다음 음 쪽으로 한 음 옮겨 지나가는 음으로. 마지막 음(끝맺음)은 그대로.
 */
function joinRepeats(notes: MelodyNote[]): MelodyNote[] {
  const out: MelodyNote[] = [];
  notes.forEach((n, k) => {
    const prev = out[out.length - 1];
    if (!prev || prev.degree !== n.degree || k === notes.length - 1) { out.push({ ...n }); return; }
    if (prev.beats + n.beats <= 4 && !(n.chord && prev.chord)) {
      out[out.length - 1] = { ...prev, beats: prev.beats + n.beats, chord: prev.chord ?? n.chord };
      return;
    }
    const next = notes[k + 1];
    const step = Math.sign(next.degree - n.degree) || (n.degree >= 7 ? -1 : 1);
    const degree = n.degree + step;
    out.push({ ...n, degree, chord: n.chord?.map((c) => c + step) });
  });
  // 끝맺음 음은 바로 앞에서 한 음 위에서 내려앉는다 (줄이다가 같은 음이 붙었을 때)
  const last = out[out.length - 1], before = out[out.length - 2];
  if (last && before && before.degree === last.degree) out[out.length - 2] = { ...before, degree: before.degree + 1, chord: before.chord?.map((c) => c + 1) };
  return out;
}

/**
 * 노래가 되는 선율 (기획서 5-3을 곡의 주제로 쓸 수 있게):
 * - 직선: 길고 부드러운 음. 곧게 이어지는 길은 한 음으로 길게 이어진다(붙임줄).
 * - 곡선: 빛이 왼쪽으로 꺾이면 한 음 위로, 오른쪽으로 꺾이면 한 음 아래로. 같은 판도 길을 다르게 돌면 선율이 달라진다.
 *   (앞쪽 음은 뒤에 이어질 길과 상관없이 정해진다: 길이 자라도 앞 소절이 그대로 남는다)
 * - 반사: 짧은 울림. 갈래(T)·합류·열매·씨앗·덩굴: 화음이 더해진다. 종방울꽃: 꽃의 음 그대로.
 * - 마지막 꽃: 가까운 으뜸음(D)으로 내려앉아 끝맺는다. 바로 앞 음이 같은 음이면 한 음 위에서 내려오게.
 * - 음역은 D4~B5, 시작은 A4. 너무 높거나 낮아지면 되돌아온다.
 */
function pathToSong(def: PuzzleDef, light: LightResult, order: number[], onPath: Set<number>): MelodyNote[] {
  const prevOf = new Map<number, number>(), nextOf = new Map<number, number>();
  for (const [a, b] of light.flow) {
    if (light.dist[a] !== light.dist[b] - 1) continue;
    if (!prevOf.has(b)) prevOf.set(b, a);
    if (onPath.has(b) && !nextOf.has(a)) nextOf.set(a, b);
  }
  const incoming = new Map<number, number>();
  for (const [, b] of light.flow) incoming.set(b, (incoming.get(b) ?? 0) + 1);
  /** 빛이 이 칸에서 꺾이는 방향: 1 왼쪽(위로), -1 오른쪽(아래로), 0 곧게(또는 알 수 없음) */
  const turnAt = (i: number): number => {
    const p = prevOf.get(i), q = nextOf.get(i);
    if (p === undefined || q === undefined) return 0;
    const a = def.cells[p], b = def.cells[i], c = def.cells[q];
    const cross = (b.c - a.c) * (c.r - b.r) - (b.r - a.r) * (c.c - b.c);
    return cross < 0 ? 1 : cross > 0 ? -1 : 0;
  };
  const LO = 0, HI = 9;
  const lastTarget = [...order].reverse().find((i) => def.cells[i].kind === 'target');
  const notes: MelodyNote[] = [];
  let deg = 3;
  let tied = false; // 바로 앞 음이 곧은 길의 긴 음인가 (이어 붙일 수 있는가)
  for (const i of order) {
    const cell = def.cells[i];
    if (cell.kind === 'target') {
      if (i === lastTarget) {
        const home = deg >= 3 ? 5 : 0;
        const prev = notes[notes.length - 1];
        if (prev && prev.degree === home) prev.degree = home + 1;
        notes.push({ cell: i, degree: home, beats: 4, chord: [home + 2, home + 5] });
      } else {
        notes.push({ cell: i, degree: deg, beats: 3, chord: [deg + 2] });
      }
      tied = i !== lastTarget;
      continue;
    }
    if (cell.kind === 'bell') {
      deg = clamp(cell.note ?? deg);
      notes.push({ cell: i, degree: deg, beats: 2, chord: [deg + 5] });
      tied = true;
      continue;
    }
    // 열매·씨앗·수정·빛의 합류: 화음이 더해진다. 앞 음이 같은 높이로 이어지고 있으면 새 음 대신 그 음에 화음을 얹는다
    const device = cell.kind === 'fruit' || cell.kind === 'seed' || cell.kind === 'crystal';
    if (device || (incoming.get(i) ?? 0) > 1) {
      const chord = device ? [deg + 2] : [deg - 2, deg + 3];
      const prev = notes[notes.length - 1];
      if (tied && prev && prev.degree === deg && !prev.chord) { prev.chord = chord; prev.beats = Math.min(4, prev.beats + 1); }
      else notes.push({ cell: i, degree: deg, beats: 2, chord });
      tied = true;
      continue;
    }
    const mirror = cell.kind === 'tile' && cell.shape === 'M';
    if (mirror) {
      // 반사: 짧은 울림. 꺾이는 방향으로 한 음 튀어 오르거나 내려가고, 한 옥타브 위가 함께 울린다
      const t = turnAt(i) || 1;
      if (deg + t > HI || deg + t < LO) deg -= t; else deg += t;
      notes.push({ cell: i, degree: deg, beats: 1, chord: [deg + 5] });
      tied = false;
      continue;
    }
    const turn = turnAt(i);
    if (turn === 0) {
      // 곧은 길(덩굴 포함): 앞 음에 이어 붙여 길게. 아주 길면 옆 음으로 살짝 옮겨 간다
      const prev = notes[notes.length - 1];
      if (tied && prev && prev.beats < 4) {
        prev.beats = Math.min(4, prev.beats + 2);
        if (cell.kind === 'vine' && !prev.chord) prev.chord = [prev.degree - 3];
        continue;
      }
      if (tied && prev) deg = deg + 1 > HI - 2 ? deg - 1 : deg + 1;
      notes.push({ cell: i, degree: deg, beats: 2, chord: cell.kind === 'vine' ? [deg - 3] : undefined });
      tied = true;
      continue;
    }
    const branch = cell.kind === 'tile' && cell.shape === 'T';
    let step = turn * (branch ? 2 : 1);
    if (deg + step > HI || deg + step < LO) step = -step;
    deg += step;
    // 꺾인 음은 짧게 시작하고, 뒤에 곧은 길이 오면 그만큼 길어진다
    notes.push({ cell: i, degree: deg, beats: 1, chord: branch ? [deg - 2] : undefined });
    tied = true;
  }
  notes.forEach((nt) => { if (nt.color === undefined && light.color[nt.cell] > 1) nt.color = light.color[nt.cell]; });
  return notes;
}

/** 짧은 선율로: 음 개수와 전체 길이(8분음표 16개 ≈ 7초)를 넘지 않게. 마지막 음(끝맺음)은 줄이지 않는다 */
function shorten(input: MelodyNote[], maxNotes: number, maxBeats = 16): MelodyNote[] {
  let notes = input;
  if (notes.length > maxNotes) notes = thin(notes, maxNotes);
  let total = notes.reduce((s, n) => s + n.beats, 0);
  for (let k = 0; total > maxBeats && k < notes.length - 1; k++) {
    const n = notes[k];
    if (n.beats > 1) { total -= n.beats - 1; notes[k] = { ...n, beats: 1 }; }
  }
  return notes;
}

/** 너무 길면 마지막 음(끝맺음)은 남기고 앞쪽 음을 순서대로 고르게 솎아 낸다 */
function thin(notes: MelodyNote[], maxNotes: number): MelodyNote[] {
  const body = notes.slice(0, -1);
  const keep = maxNotes - 1;
  const picked = Array.from({ length: keep }, (_, k) => body[Math.floor((k * body.length) / keep)]);
  return [...picked, notes[notes.length - 1]];
}

/**
 * 광원(또는 깨어난 열매)에서 목적지까지 실제로 이어진 칸들.
 * 막다른 갈래는 빼서 '내가 이은 길'만 연주한다.
 */
export function mainPath(def: PuzzleDef, light: LightResult): Set<number> {
  const prev = new Map<number, number[]>();
  for (const [a, b] of light.flow) {
    if (light.dist[a] === light.dist[b] - 1) prev.set(b, [...(prev.get(b) ?? []), a]);
  }
  const out = new Set<number>();
  const stack = def.targets.filter((i) => light.dist[i] >= 0);
  while (stack.length) {
    const i = stack.pop()!;
    if (out.has(i)) continue;
    out.add(i);
    // 첫 번째 앞 칸만 따라가면 한 줄기, 모두 따라가면 합류까지 포함
    for (const p of prev.get(i) ?? []) stack.push(p);
  }
  return out;
}

/**
 * 아직 다 잇지 못한 동안 '지금까지의 선율'이 되는 길: 빛이 가장 멀리 간 칸에서 광원까지 거슬러 간 한 줄기.
 * 완성되면 mainPath와 같은 길이 된다 (소리를 꺼도 악보 띠에서 선율이 자라는 것이 보이게).
 */
export function pathSoFar(def: PuzzleDef, light: LightResult): Set<number> {
  if (light.solved) return mainPath(def, light);
  const prev = new Map<number, number>();
  for (const [a, b] of light.flow) {
    if (light.dist[a] === light.dist[b] - 1 && !prev.has(b)) prev.set(b, a);
  }
  let far = -1;
  light.dist.forEach((d, i) => {
    const k = def.cells[i].kind;
    if (d < 0 || k === 'water') return;
    if (far < 0 || d > light.dist[far]) far = i;
  });
  const out = new Set<number>();
  for (let i = far; i >= 0 && !out.has(i); i = prev.get(i) ?? -1) out.add(i);
  return out;
}

/** 지금까지의 선율 (완성 전에는 빛이 닿은 데까지, 완성되면 완성 선율과 같다) */
export function phraseSoFar(def: PuzzleDef, st: PuzzleState, light: LightResult): MelodyNote[] {
  if (light.solved) return pathToMelody(def, st, light);
  return pathToMelody(def, st, light, 10, pathSoFar(def, light));
}

/** 돌판을 탭했을 때 울릴 음 (열 위치가 높을수록 높은 음, 빛이 닿으면 한 옥타브 위) */
export function tapDegree(def: PuzzleDef, cellIdx: number, lit: boolean): number {
  const cell = def.cells[cellIdx];
  const base = Math.round((cell.c / Math.max(1, def.size - 1)) * 3) + (def.size - 1 - cell.r) % 2;
  return base + (lit ? 5 : 2);
}

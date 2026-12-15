// 저장 데이터 구조와 순수 변환 함수. 실제 저장소(localStorage 등)는 StorageLike로 주입한다.
import type { ForkChoices, ForkId } from './journey';

export const SAVE_VERSION = 1;
export const SAVE_KEY = 'light-forest-save';

export interface Settings {
  /** 0~1 */
  volumeMusic: number;
  volumePuzzle: number;
  volumeNature: number;
  volumeUi: number;
  vibration: boolean;
  autoHint: boolean;
  reduceMotion: boolean;
  /** 오두막 소품 라벨 계속 표시 */
  alwaysShowLabels: boolean;
}

/** 진행 중인 퍼즐의 상태 (중간 저장) */
export interface PuzzleProgress {
  rot: number[];
  grown: boolean[];
  awake: boolean[];
  /** 3장 수정: 숨은 길이 드러났는가 (예전 저장에는 없을 수 있다) */
  revealed?: boolean[];
}

/** 이번 여행 — 새 여행을 시작하면 처음으로 돌아간다 */
export interface JourneyProgress {
  /** 몇 번째 여행인가 (1부터) */
  number: number;
  /** 지금 있는 순서상의 자리: sequence의 항목 */
  slot: string;
  /** 지금 풀고 있는 퍼즐 (없으면 null) */
  puzzleId: string | null;
  forks: ForkChoices;
  /** 이번 여행에서 푼 퍼즐 → 선택 목표 달성 여부(악보의 작은 꽃), 이은 선율([음계, 길이, ...], 예전 저장에는 없다) */
  solved: Record<string, { bonus: boolean; melody?: number[] }>;
  current: PuzzleProgress | null;
}

/** 영구 보존 — 새 여행을 시작해도 사라지지 않는다 (기획서 4-6) */
export interface PermanentProgress {
  lanterns: string[];
  letters: string[];
  pictures: string[];
  /** 엔딩별 완성곡 (여행 악보집) */
  songbook: string[];
  keepsakes: string[];
  endingsSeen: string[];
  encoreSeen: boolean;
  /** 첫 여행의 오프닝 그림책을 보았는가 (한 번만 보여 준다) */
  openingSeen: boolean;
  /** 한 번이라도 푼 퍼즐 (공통 장 건너뛰기용) */
  everSolved: string[];
  /** 가 본 물길 (지도 표시용): 'fork1:A' 형식 */
  riversVisited: string[];
}

export interface SaveData {
  version: number;
  journey: JourneyProgress;
  permanent: PermanentProgress;
  settings: Settings;
}

export const DEFAULT_SETTINGS: Settings = {
  volumeMusic: 0.8, volumePuzzle: 0.8, volumeNature: 0.6, volumeUi: 0.6,
  vibration: true, autoHint: true, reduceMotion: false, alwaysShowLabels: false,
};

export function freshJourney(number = 1): JourneyProgress {
  return { number, slot: 'prologue', puzzleId: null, forks: {}, solved: {}, current: null };
}

export function freshSave(): SaveData {
  return {
    version: SAVE_VERSION,
    journey: freshJourney(1),
    permanent: {
      lanterns: [], letters: [], pictures: [], songbook: [], keepsakes: [],
      endingsSeen: [], encoreSeen: false, openingSeen: false, everSolved: [], riversVisited: [],
    },
    settings: { ...DEFAULT_SETTINGS },
  };
}

const addUnique = (list: string[], v: string) => (list.includes(v) ? list : [...list, v]);

/** 퍼즐 하나를 풀었을 때. melody: 이번에 이은 선율 (다시 풀면 새 선율로 바뀐다) */
export function markSolved(save: SaveData, puzzleId: string, bonus: boolean, melody?: number[]): SaveData {
  const prev = save.journey.solved[puzzleId];
  const mel = melody ?? prev?.melody;
  return {
    ...save,
    journey: {
      ...save.journey,
      solved: { ...save.journey.solved, [puzzleId]: mel ? { bonus: bonus || !!prev?.bonus, melody: mel } : { bonus: bonus || !!prev?.bonus } },
      current: null,
    },
    permanent: { ...save.permanent, everSolved: addUnique(save.permanent.everSolved, puzzleId) },
  };
}

/** 갈림길에서 물길을 확정 — 그 여행 안에서는 되돌릴 수 없다 */
export function chooseFork(save: SaveData, fork: ForkId, branch: 'A' | 'B'): SaveData {
  if (save.journey.forks[fork]) return save;
  return {
    ...save,
    journey: { ...save.journey, forks: { ...save.journey.forks, [fork]: branch } },
    permanent: { ...save.permanent, riversVisited: addUnique(save.permanent.riversVisited, `${fork}:${branch}`) },
  };
}

/** 오프닝을 보여 줄 때: 첫 여행을 아직 시작하지 않았고, 오프닝을 본 적이 없을 때만 */
export function needsOpening(save: SaveData): boolean {
  const j = save.journey;
  return !save.permanent.openingSeen && j.number === 1 && j.slot === 'prologue' && !j.puzzleId && Object.keys(j.solved).length === 0;
}

/** 새 여행: 진행도는 처음으로, 영구 보존 항목과 설정은 유지 */
export function startNewJourney(save: SaveData): SaveData {
  return { ...save, journey: freshJourney(save.journey.number + 1) };
}

/**
 * 기억의 갈림길: 이미 지나간 갈림길에서 다시 출발.
 * fork2부터 다시 가면 fork1 선택은 유지된다. keep: 갈림길 앞 장들의 퍼즐 (악보 기록을 남긴다)
 */
export function restartFromFork(save: SaveData, fork: ForkId, slotOfFork: string, keep: readonly string[] = []): SaveData {
  const forks: ForkChoices = fork === 'fork2' && save.journey.forks.fork1 ? { fork1: save.journey.forks.fork1 } : {};
  const solved = Object.fromEntries(Object.entries(save.journey.solved).filter(([id]) => keep.includes(id)));
  return {
    ...save,
    journey: { ...freshJourney(save.journey.number + 1), slot: slotOfFork, forks, solved },
  };
}

export function recordEnding(save: SaveData, endingId: string): SaveData {
  return {
    ...save,
    permanent: {
      ...save.permanent,
      endingsSeen: addUnique(save.permanent.endingsSeen, endingId),
      songbook: addUnique(save.permanent.songbook, endingId),
    },
  };
}

export function addLantern(save: SaveData, lantern: string): SaveData {
  return { ...save, permanent: { ...save.permanent, lanterns: addUnique(save.permanent.lanterns, lantern) } };
}

// ---------- 직렬화 ----------

export function serialize(save: SaveData): string {
  return JSON.stringify(save);
}

/** 깨진 데이터나 옛 버전도 최대한 살려서 읽는다. 읽을 수 없으면 새 저장 */
export function deserialize(text: string | null | undefined): SaveData {
  const base = freshSave();
  if (!text) return base;
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return base; }
  if (!raw || typeof raw !== 'object') return base;
  const r = raw as Partial<SaveData>;
  if (typeof r.version !== 'number' || r.version > SAVE_VERSION) return base;
  return {
    version: SAVE_VERSION,
    journey: { ...base.journey, ...(r.journey ?? {}) },
    permanent: { ...base.permanent, ...(r.permanent ?? {}) },
    settings: { ...base.settings, ...(r.settings ?? {}) },
  };
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function loadFrom(storage: StorageLike | null): SaveData {
  try { return deserialize(storage?.getItem(SAVE_KEY)); } catch { return freshSave(); }
}

export function saveTo(storage: StorageLike | null, save: SaveData): boolean {
  try { storage?.setItem(SAVE_KEY, serialize(save)); return !!storage; } catch { return false; }
}

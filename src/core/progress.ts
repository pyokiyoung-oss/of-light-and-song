// 이번 여행에서 다음에 갈 곳을 정한다. 순수 로직 (저장 데이터와 여행 구조만 본다).
import { chapterAt, puzzlesOf, type ForkId, type JourneyData } from './journey';
import type { JourneyProgress } from './save';

/**
 * 퍼즐 번호, 또는 장 끝 그림책·편지(STORY) / 갈림길(FORK) / 아직 준비 중인 다음 장(SOON)
 * / 마지막 장을 마친 뒤의 엔딩 장면(ENDING) / 엔딩까지 본 여행의 끝(END)
 */
export type NextStep = string | 'STORY' | 'FORK' | 'SOON' | 'ENDING' | 'END';

export interface StepInfo {
  step: NextStep;
  /** 그 걸음이 속한 순서상의 자리 ('ch1', 'fork1', 'ch2', 'ch3' …) */
  slot: string;
  /** 장이면 실제 장 id ('ch2A' 등), 아니면 null */
  chapter: string | null;
}

/** 실제 장 id → 순서상의 자리 ('ch2A' → 'ch2') */
export function slotOfChapter(data: JourneyData, chapter: string): string {
  return data.sequence.includes(chapter) ? chapter : chapter.replace(/[AB]$/, '');
}

/** 순서상 다음 자리 */
export function slotAfter(data: JourneyData, slot: string): string {
  const k = data.sequence.indexOf(slot);
  return k >= 0 && k + 1 < data.sequence.length ? data.sequence[k + 1] : slot;
}

/**
 * 여행 순서를 따라 다음 걸음을 찾는다.
 * - 풀던 퍼즐(아직 안 푼)이 지금 장에 있으면 그 퍼즐로 돌아간다.
 * - slot은 지금 걷는 자리. 장의 퍼즐을 다 풀면 STORY, 그림책·편지를 보고 나면 앱이 slot을 다음 자리로 옮긴다.
 * - 갈림길 자리: 아직 고르지 않았으면 FORK, 골랐으면 다음 자리로.
 * - 퍼즐이 아직 만들어지지 않은 장이면 SOON.
 * - 순서의 마지막 자리('ending') 바로 앞 장을 다 풀면 그림책 대신 ENDING, 엔딩을 보고 나면 END.
 */
export function resolveStep(j: JourneyProgress, data: JourneyData, has: (id: string) => boolean): StepInfo {
  let k = Math.max(0, data.sequence.indexOf(j.slot === 'prologue' ? 'ch1' : j.slot));
  for (; k < data.sequence.length; k++) {
    const slot = data.sequence[k];
    if (k === data.sequence.length - 1 && !data.chapters[slot]) return { step: 'END', slot, chapter: null };
    if (slot in data.forks) {
      if (!j.forks[slot as ForkId]) return { step: 'FORK', slot, chapter: null };
      continue;
    }
    const chapter = chapterAt(data, slot, j.forks);
    const list = chapter ? puzzlesOf(data, chapter, j.forks) : [];
    if (!chapter || !list.length || !list.every(has)) return { step: 'SOON', slot, chapter };
    const cur = j.puzzleId;
    if (cur && list.includes(cur) && !j.solved[cur]) return { step: cur, slot, chapter };
    const open = list.find((id) => !j.solved[id]);
    const last = data.sequence[k + 1] === data.sequence[data.sequence.length - 1] && !data.chapters[data.sequence[k + 1]];
    return { step: open ?? (last ? 'ENDING' : 'STORY'), slot, chapter };
  }
  return { step: 'SOON', slot: data.sequence[data.sequence.length - 1], chapter: null };
}

export function nextStep(j: JourneyProgress, data: JourneyData, has: (id: string) => boolean): NextStep {
  return resolveStep(j, data, has).step;
}

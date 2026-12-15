// 여행 구조: 장 순서, 갈림길 선택 → 장·퍼즐·엔딩 결정. 데이터는 src/data/journey.json. 순수 로직.

export type ForkId = 'fork1' | 'fork2';
export type Branch = 'A' | 'B';
export type ForkChoices = Partial<Record<ForkId, Branch>>;

type PuzzleRef = string | { fork1?: Record<Branch, string>; fork2?: Record<Branch, string>; ending?: Record<string, string> };

export interface JourneyData {
  version: number;
  sequence: string[];
  chapters: Record<string, { name: string; common: boolean; lantern?: string; puzzles: PuzzleRef[]; rests?: string[] }>;
  forks: Record<ForkId, { after: string; options: Record<Branch, { river: string; to: string; preview: string; scene: string }> }>;
  endings: { id: string; name: string; when: Record<ForkId, Branch> }[];
  encore: { id: string; name: string; requires: string[] };
  lanterns: string[];
}

/** 두 선택의 조합 → 엔딩 (기획서 4-2 표). 아직 두 번 다 고르지 않았으면 null */
export function resolveEnding(data: JourneyData, choices: ForkChoices): string | null {
  if (!choices.fork1 || !choices.fork2) return null;
  const e = data.endings.find((x) => x.when.fork1 === choices.fork1 && x.when.fork2 === choices.fork2);
  return e ? e.id : null;
}

/** 엔딩 1~4를 모두 보면 특별 앙코르가 열린다 */
export function isEncoreUnlocked(data: JourneyData, endingsSeen: readonly string[]): boolean {
  return data.encore.requires.every((id) => endingsSeen.includes(id));
}

/** 순서상의 자리(예: 'ch2') → 실제 장 id (예: 'ch2A'). 아직 고르지 않은 갈림길 뒤라면 null */
export function chapterAt(data: JourneyData, slot: string, choices: ForkChoices): string | null {
  if (data.chapters[slot]) return slot;
  for (const [forkId, fork] of Object.entries(data.forks) as [ForkId, JourneyData['forks'][ForkId]][]) {
    const a = fork.options.A.to, b = fork.options.B.to;
    if (a.slice(0, -1) === slot && b.slice(0, -1) === slot) {
      const pick = choices[forkId];
      return pick ? fork.options[pick].to : null;
    }
  }
  return null;
}

/** 장 안의 퍼즐 목록을 지금까지의 선택에 맞춰 풀어 쓴다 */
export function puzzlesOf(data: JourneyData, chapterId: string, choices: ForkChoices): string[] {
  const ch = data.chapters[chapterId];
  if (!ch) return [];
  const ending = resolveEnding(data, choices);
  return ch.puzzles.flatMap((ref) => {
    if (typeof ref === 'string') return [ref];
    if (ref.fork1) return choices.fork1 ? [ref.fork1[choices.fork1]] : [];
    if (ref.fork2) return choices.fork2 ? [ref.fork2[choices.fork2]] : [];
    if (ref.ending) return ending ? [ref.ending[ending]] : [];
    return [];
  });
}

/** 한 번의 여행에서 지나는 퍼즐 전체 (선택이 다 정해졌을 때 30개) */
export function journeyPuzzles(data: JourneyData, choices: ForkChoices): string[] {
  return data.sequence.flatMap((slot) => {
    const ch = chapterAt(data, slot, choices);
    return ch ? puzzlesOf(data, ch, choices) : [];
  });
}

/** 어떤 갈림길이 어떤 장 뒤에 오는가 */
export function forkAfter(data: JourneyData, chapterId: string): ForkId | null {
  for (const [id, f] of Object.entries(data.forks) as [ForkId, JourneyData['forks'][ForkId]][]) {
    if (f.after === chapterId) return id;
  }
  return null;
}

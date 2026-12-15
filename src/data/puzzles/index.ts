// 퍼즐 JSON 목록. 새 퍼즐을 추가하면 여기에 넣고 `npm run verify`를 통과시킨다.
import type { PuzzleJson } from '../../core/types';

const modules = import.meta.glob<{ default: PuzzleJson }>('./*.json', { eager: true });

export const ALL_PUZZLES: PuzzleJson[] = Object.values(modules)
  .map((m) => m.default)
  .sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true }));

export const PUZZLES_BY_ID: Record<string, PuzzleJson> = Object.fromEntries(ALL_PUZZLES.map((p) => [p.id, p]));

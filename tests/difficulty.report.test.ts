// 난이도 보고 (npm run difficulty). 퍼즐 설계를 고칠 때 숫자로 비교한다.
import { it } from 'vitest';
import { difficulty } from '../src/core/difficulty';
import { parsePuzzle } from '../src/core/puzzle';
import { ALL_PUZZLES } from '../src/data/puzzles';

const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const only = (env.PUZZLES ?? 'ch1').split(',');
it('난이도 보고', () => {
  const rows = ALL_PUZZLES.filter((p) => only.includes(p.chapter) || only.includes(p.id) || only.includes('all')).map((p) => {
    const r = difficulty(parsePuzzle(p));
    return `${r.id.padEnd(6)} 돌판=${String(r.tiles).padStart(2)}  최소탭=${String(r.minTaps).padStart(3)}  빛따라가기=${String(r.follower).padStart(4)} (풂 ${Math.round(r.followerSolved * 100)}%)  아무렇게나=${String(r.random).padStart(5)}`;
  });
  console.log('\n[난이도 보고]\n' + rows.join('\n'));
}, 600_000);

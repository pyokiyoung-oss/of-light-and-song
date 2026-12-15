// 퍼즐 JSON → 실행용 정의, 돌판 모양/회전, 탭 처리. 순수 로직.
import { COLOR_BIT, E, N, S, W, type Cell, type PuzzleDef, type PuzzleJson, type PuzzleState, type Shape } from './types';

export const BASE_MASK: Record<Shape, number> = {
  I: N | S,
  L: N | E,
  T: N | E | S,
  X: N | E | S | W,
  M: N | E | S | W,
};

/** 모양별로 서로 다른 회전의 개수 (직선은 2, 네 갈래는 1) */
export const DISTINCT_ROTATIONS: Record<Shape, number> = { I: 2, L: 4, T: 4, X: 1, M: 2 };

/** 시계 방향 90도 회전을 times번 */
export function rotateMask(mask: number, times: number): number {
  let m = mask & 15;
  for (let i = 0; i < ((times % 4) + 4) % 4; i++) m = ((m << 1) | (m >> 3)) & 15;
  return m;
}

export function parseOpen(s: string): number {
  let m = 0;
  for (const ch of s.toUpperCase()) {
    if (ch === 'N') m |= N;
    else if (ch === 'E') m |= E;
    else if (ch === 'S') m |= S;
    else if (ch === 'W') m |= W;
    else throw new Error(`알 수 없는 방향 문자: ${ch}`);
  }
  return m;
}

export function opposite(d: number): number {
  return rotateMask(d, 2);
}

/** 방향 → 칸 이동량 */
export function step(d: number): [number, number] {
  switch (d) {
    case N: return [-1, 0];
    case E: return [0, 1];
    case S: return [1, 0];
    default: return [0, -1];
  }
}

export function cellIndex(def: { span: number }, r: number, c: number): number {
  return (r + 1) * def.span + (c + 1);
}

export function parsePuzzle(json: PuzzleJson): PuzzleDef {
  const size = json.size;
  const span = size + 2;
  const cells: Cell[] = [];
  for (let r = -1; r <= size; r++)
    for (let c = -1; c <= size; c++) cells.push({ kind: 'void', r, c, open: 0 });
  const idx = (r: number, c: number) => {
    if (r < -1 || c < -1 || r > size || c > size) throw new Error(`${json.id}: 판 밖 좌표 (${r},${c})`);
    return (r + 1) * span + (c + 1);
  };
  const inside = (r: number, c: number) => r >= 0 && c >= 0 && r < size && c < size;

  if (json.grid.length !== size) throw new Error(`${json.id}: grid 줄 수(${json.grid.length}) ≠ size(${size})`);
  const rotatable: number[] = [];
  const initialRot: number[] = new Array(span * span).fill(0);
  const placeholders = new Set<number>();
  const vineSoil = new Set<number>();
  const hiddenTiles = new Set<number>();

  json.grid.forEach((line, r) => {
    const toks = line.trim().split(/\s+/);
    if (toks.length !== size) throw new Error(`${json.id}: ${r}번째 줄 칸 수(${toks.length}) ≠ ${size}`);
    toks.forEach((tok, c) => {
      const i = idx(r, c);
      const cell = cells[i];
      if (tok === '.') cell.kind = 'moss';
      else if (tok === '~') cell.kind = 'water';
      else if (tok === '#') cell.kind = 'rock';
      else if (tok === 'v') { cell.kind = 'moss'; vineSoil.add(i); }
      else if (tok === '@') { cell.kind = 'moss'; placeholders.add(i); }
      else {
        const m = /^(\??)(\*?)(!?)([ILTXM])([0-3])$/.exec(tok);
        if (!m) throw new Error(`${json.id}: 알 수 없는 칸 "${tok}" (${r},${c})`);
        cell.kind = 'tile';
        if (m[1]) hiddenTiles.add(i);
        if (m[2]) cell.pinwheel = true;
        cell.fixed = m[3] === '!';
        cell.shape = m[4] as Shape;
        initialRot[i] = Number(m[5]);
        if (!cell.fixed && !cell.pinwheel) rotatable.push(i);
      }
    });
  });

  const sources: number[] = [], targets: number[] = [], seeds: number[] = [], fruits: number[] = [], crystals: number[] = [];
  const bells: number[] = [], winds: number[] = [];
  const pendingLand: [number, { wind: number; dir: string }][] = [];
  for (const o of json.objects) {
    const i = idx(o.r, o.c);
    const cell = cells[i];
    const isIn = inside(o.r, o.c);
    if (isIn && !placeholders.has(i)) throw new Error(`${json.id}: (${o.r},${o.c})에 장치를 두려면 grid에 @ 필요`);
    if (!isIn && cell.kind !== 'void') throw new Error(`${json.id}: 테두리 (${o.r},${o.c}) 중복`);
    placeholders.delete(i);
    cell.open = 'open' in o ? parseOpen(o.open) : 0;
    const color = 'color' in o && o.color ? COLOR_BIT[o.color] : undefined;
    if ('color' in o && o.color && !(o.color in COLOR_BIT)) throw new Error(`${json.id}: 알 수 없는 색 ${o.color}`);
    if (o.type === 'source') { cell.kind = 'source'; cell.ref = sources.length; cell.color = color ?? COLOR_BIT.plain; sources.push(i); }
    else if (o.type === 'target') {
      cell.kind = 'target'; cell.ref = targets.length; cell.color = color; targets.push(i);
      if (o.glyph !== undefined) cell.mark = o.glyph;
    } else if (o.type === 'bell') {
      if (!isIn) throw new Error(`${json.id}: 종방울꽃은 판 안에 있어야 함`);
      cell.kind = 'bell'; cell.note = o.note; cell.order = o.order ?? 0; bells.push(i);
    } else if (o.type === 'wind') {
      if (!isIn) throw new Error(`${json.id}: 바람꽃은 판 안에 있어야 함`);
      cell.kind = 'wind'; cell.open = 0; initialRot[i] = dirIndex(parseOpen(o.dir)); winds.push(i); rotatable.push(i);
    } else if (o.type === 'crystal') {
      if (!isIn) throw new Error(`${json.id}: 수정은 판 안에 있어야 함`);
      const k = crystals.length;
      const g = o.glyph ?? k; // 문양 모양 (기본은 수정 번호)
      cell.kind = 'crystal'; cell.ref = k; cell.color = color; cell.mark = g;
      if (o.reveal) cell.reveal = o.reveal;
      if (!o.hidden.length) throw new Error(`${json.id}: 수정 (${o.r},${o.c})이 드러낼 숨은 돌판이 없음`);
      for (const h of o.hidden) {
        const hi = idx(h.r, h.c);
        if (!hiddenTiles.has(hi)) throw new Error(`${json.id}: 숨은 돌판 (${h.r},${h.c})은 grid에서 ?로 시작해야 함`);
        hiddenTiles.delete(hi);
        cells[hi].hidden = k;
        cells[hi].mark = g; cells[hi].markBy = k;
      }
      for (const mk of o.marks ?? []) Object.assign(cells[idx(mk.r, mk.c)], { mark: g, markBy: k });
      crystals.push(i);
    }
    else if (o.type === 'fruit') {
      if (!isIn) throw new Error(`${json.id}: 열매는 판 안에 있어야 함`);
      cell.kind = 'fruit'; cell.ref = fruits.length; cell.color = color ?? COLOR_BIT.plain; fruits.push(i);
    } else if (o.type === 'filter') {
      if (!isIn) throw new Error(`${json.id}: 꽃잎 필터는 판 안에 있어야 함`);
      cell.kind = 'filter'; cell.color = color;
    } else if (o.type === 'seed') {
      if (!isIn) throw new Error(`${json.id}: 씨앗은 판 안에 있어야 함`);
      cell.kind = 'seed'; cell.ref = seeds.length; cell.grownOpen = parseOpen(o.grow.open);
      if (o.land) pendingLand.push([i, o.land]);
      for (const v of o.grow.vines) {
        const vi = idx(v.r, v.c);
        if (!vineSoil.has(vi)) throw new Error(`${json.id}: 덩굴 칸 (${v.r},${v.c})은 grid에서 v여야 함`);
        vineSoil.delete(vi);
        Object.assign(cells[vi], { kind: 'vine', open: parseOpen(v.open), ref: seeds.length });
      }
      seeds.push(i);
    }
  }
  if (placeholders.size) throw new Error(`${json.id}: 채워지지 않은 @ 칸이 있음`);
  for (const [i, land] of pendingLand) {
    if (!winds[land.wind] && winds[land.wind] !== 0) throw new Error(`${json.id}: 날아온 씨앗의 바람꽃 ${land.wind}이 없음`);
    cells[i].land = { wind: winds[land.wind], dir: dirIndex(parseOpen(land.dir)) };
  }
  const song = bells.filter((i) => cells[i].order).sort((a, b) => cells[a].order! - cells[b].order!);
  song.forEach((i, k) => { if (cells[i].order !== k + 1) throw new Error(`${json.id}: 종방울꽃 순서는 1부터 빠짐없이`); });
  // 꽃에 새긴 문양은 같은 문양의 수정이 깨어나면 또렷해진다
  for (const t of targets) {
    const g = cells[t].mark;
    if (g === undefined) continue;
    const k = crystals.findIndex((ci) => cells[ci].mark === g);
    if (k >= 0) cells[t].markBy = k;
  }
  if (hiddenTiles.size) throw new Error(`${json.id}: 어느 수정에도 속하지 않은 숨은 돌판이 있음`);
  if (vineSoil.size) throw new Error(`${json.id}: 어느 씨앗에도 속하지 않은 v 칸이 있음`);
  if (!sources.length || !targets.length) throw new Error(`${json.id}: 광원과 목적지가 하나 이상 필요`);

  let bonus: PuzzleDef['bonus'] = null;
  if (json.bonus?.type === 'visitAll') {
    bonus = { type: 'visitAll', cells: json.bonus.cells.map((p) => idx(p.r, p.c)) };
  }

  return {
    id: json.id, chapter: json.chapter, name: json.name, kind: json.kind,
    size, span, cells, rotatable, initialRot, sources, targets, seeds, fruits, crystals, bells, song, winds, bonus,
  };
}

export function initialState(def: PuzzleDef): PuzzleState {
  return {
    rot: def.initialRot.slice(),
    grown: def.seeds.map(() => false),
    awake: def.fruits.map(() => false),
    revealed: def.crystals.map(() => false),
  };
}

/** 방향 비트 → 번호 (북 0, 동 1, 남 2, 서 3) */
export function dirIndex(d: number): number {
  return d === N ? 0 : d === E ? 1 : d === S ? 2 : 3;
}
export const DIR_OF_INDEX = [N, E, S, W] as const;

/** 바람개비 돌판이 바람 방향 d(0~3)를 향할 때의 회전값 */
export function alignRot(shape: Shape, d: number): number {
  if (shape === 'I' || shape === 'M') return d % 2;
  return d;
}

/** 바람꽃 칸 i가 지금 바람을 보내는 줄의 칸들 (바람꽃 바로 옆부터 판 끝 또는 바위 앞까지) */
export function windLine(def: PuzzleDef, st: PuzzleState, i: number): number[] {
  const out: number[] = [];
  const [dr, dc] = step(DIR_OF_INDEX[st.rot[i] % 4]);
  let r = def.cells[i].r + dr, c = def.cells[i].c + dc;
  while (r >= 0 && c >= 0 && r < def.size && c < def.size) {
    const k = cellIndex(def, r, c);
    if (def.cells[k].kind === 'rock') break;
    out.push(k);
    r += dr; c += dc;
  }
  return out;
}

/** 숨은 돌판이 아직 드러나지 않았는가 */
export function isHiddenNow(def: PuzzleDef, st: PuzzleState, i: number): boolean {
  const h = def.cells[i].hidden;
  return h !== undefined && !st.revealed[h];
}

/** 현재 상태에서 칸의 열린 방향 */
export function cellMask(def: PuzzleDef, st: PuzzleState, i: number): number {
  const cell = def.cells[i];
  switch (cell.kind) {
    case 'tile': return cell.hidden !== undefined && !st.revealed[cell.hidden] ? 0 : rotateMask(BASE_MASK[cell.shape!], st.rot[i]);
    case 'source': case 'target': case 'fruit': case 'filter': case 'crystal': return cell.open;
    case 'seed':
      if (st.grown[cell.ref!]) return cell.grownOpen!;
      // 날아온 씨앗: 바람이 이쪽으로 불 때만 내려앉아 있다
      if (cell.land && st.rot[cell.land.wind] % 4 !== cell.land.dir) return 0;
      return cell.open;
    case 'bell': return cell.open;
    case 'vine': return st.grown[cell.ref!] ? cell.open : 0;
    default: return 0;
  }
}

/** 수정 거울: 들어온 쪽 → 나가는 쪽. 회전 짝수 '/' (서↔북, 남↔동), 홀수 '\\' (서↔남, 북↔동) */
export function mirrorExit(rot: number, inSide: number): number {
  if (rot % 2 === 0) return inSide === W ? N : inSide === N ? W : inSide === S ? E : S;
  return inSide === W ? S : inSide === S ? W : inSide === N ? E : N;
}

export function isMirror(def: PuzzleDef, i: number): boolean {
  const cell = def.cells[i];
  return cell.kind === 'tile' && cell.shape === 'M';
}

export function isRotatable(def: PuzzleDef, i: number): boolean {
  const cell = def.cells[i];
  return (cell.kind === 'tile' && !cell.fixed && !cell.pinwheel) || cell.kind === 'wind';
}

/** 돌판을 시계 방향으로 90도 돌린 새 상태 (원래 상태는 바꾸지 않음) */
export function tap(def: PuzzleDef, st: PuzzleState, i: number): PuzzleState {
  if (!isRotatable(def, i) || isHiddenNow(def, st, i)) return st;
  const rot = st.rot.slice();
  rot[i] = (rot[i] + 1) % 4;
  if (def.cells[i].kind === 'wind') {
    // 바람이 닿는 줄의 바람개비 돌판이 모두 바람 방향으로 정렬된다
    const next = { ...st, rot };
    for (const k of windLine(def, next, i)) {
      const c = def.cells[k];
      if (c.kind === 'tile' && c.pinwheel && !isHiddenNow(def, next, k)) rot[k] = alignRot(c.shape!, rot[i] % 4);
    }
    return next;
  }
  return { ...st, rot };
}

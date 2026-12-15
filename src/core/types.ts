// 순수 로직 공용 타입. DOM·Canvas·Audio에 의존하지 않는다.

/** 방향 비트: 북 1, 동 2, 남 4, 서 8 */
export const N = 1, E = 2, S = 4, W = 8;
export type Dir = typeof N | typeof E | typeof S | typeof W;
export const DIRS: readonly Dir[] = [N, E, S, W];

/** 돌판 모양. I 직선, L 곡선, T 세 갈래, X 네 갈래, M 수정 거울(양면, 빛을 90도로 꺾음) */
export type Shape = 'I' | 'L' | 'T' | 'X' | 'M';

/** 빛의 색 (2장-B). plain은 색 없는 그 지역의 빛 */
export type LightColor = 'plain' | 'amber' | 'rose' | 'coral';
/** 색 비트: 한 칸을 지나는 빛의 색 모음 */
export const COLOR_BIT: Record<LightColor, number> = { plain: 1, amber: 2, rose: 4, coral: 8 };

// ---------- 퍼즐 JSON (src/data/puzzles/*.json) ----------

export interface PuzzleJson {
  id: string;
  chapter: string;
  name: string;
  /** normal 일반, rest 쉼표, finale 장 피날레 */
  kind: 'normal' | 'rest' | 'finale';
  size: number;
  /**
   * 한 줄에 칸 하나씩 공백으로 구분.
   * `.` 이끼(빈칸) `~` 물 `#` 바위 `v` 덩굴이 자랄 흙 `@` 장치 자리(objects가 채움)
   * `I0`~`X0` 돌판(모양+회전 0~3), 앞에 `!`를 붙이면 고정 돌판
   * `M0`(/) `M1`(\\) 수정 거울: 탭하면 90도 돌아 꺾는 방향이 바뀐다
   * 앞에 `*`를 붙인 돌판(`*L0`)은 바람개비 돌판: 직접 돌릴 수 없고 바람꽃의 바람이 닿으면 바람 방향으로 정렬된다
   * 앞에 `?`를 붙인 돌판(`?L1`)은 숨은 돌판: 수정이 깨어나기 전에는 보이지 않고 빛도 지나가지 않는다
   */
  grid: string[];
  objects: PuzzleObjectJson[];
  /** 또 하나의 선율(선택 목표). 없으면 null */
  bonus?: BonusJson | null;
}

export type PuzzleObjectJson =
  | { type: 'source'; r: number; c: number; open: string; color?: LightColor }
  /** color가 있으면 같은 색의 빛에만 핀다 */
  | { type: 'target'; r: number; c: number; open: string; color?: LightColor; glyph?: number }
  /** land가 있으면 '날아온 씨앗': 그 바람꽃(wind 번호)이 dir쪽으로 불 때만 이 자리에 내려앉는다 (자라면 그대로 남는다) */
  | { type: 'seed'; r: number; c: number; open: string; grow: { open: string; vines: VineJson[] }; land?: { wind: number; dir: string } }
  /** 종방울꽃(4장-A): 고정 통로. 빛이 지나면 note 음이 울린다. order가 있으면 그 순서(1부터)대로 빛이 지나야 선율이 완성된다 */
  | { type: 'bell'; r: number; c: number; open: string; note: number; order?: number }
  /** 바람꽃(4장-B): 탭하면 바람 방향이 90도 바뀌고, 그 방향 줄의 바람개비 돌판이 모두 바람 방향으로 정렬된다. 빛은 지나가지 않는다 */
  | { type: 'wind'; r: number; c: number; dir: string }
  /** color: 깨어난 열매가 내는 빛의 색 */
  | { type: 'fruit'; r: number; c: number; open: string; color?: LightColor }
  /** 꽃잎 필터: 지나가는 빛을 이 색으로 물들인다 (고정된 통로) */
  | { type: 'filter'; r: number; c: number; open: string; color: LightColor }
  /**
   * 수정(3장 숨은 길): 고정된 통로. 빛이 닿으면 hidden 칸의 숨은 돌판이 드러나고(유지) marks 칸에 고대 문양이 떠오른다.
   * reveal 'reflect'면 거울에서 꺾여 온 빛으로만, color가 있으면 그 색의 빛으로만 깨어난다.
   */
  | { type: 'crystal'; r: number; c: number; open: string; reveal?: 'reflect'; color?: LightColor; glyph?: number; hidden: { r: number; c: number }[]; marks?: { r: number; c: number }[] };

export interface VineJson { r: number; c: number; open: string }

export type BonusJson =
  /** 빛이 지정한 칸들을 모두 지나며 완성 */
  | { type: 'visitAll'; cells: { r: number; c: number }[]; hint?: string };

// ---------- 실행용 퍼즐 정의 ----------

export type CellKind = 'void' | 'moss' | 'water' | 'rock' | 'tile' | 'source' | 'target' | 'seed' | 'vine' | 'fruit' | 'filter' | 'crystal' | 'bell' | 'wind';

export interface Cell {
  kind: CellKind;
  /** 판 좌표 (바깥 테두리는 -1 또는 size) */
  r: number;
  c: number;
  shape?: Shape;
  fixed?: boolean;
  /** source/target/fruit/seed(자라기 전)의 열린 방향, vine의 방향 */
  open: number;
  /** seed: 자란 뒤 열린 방향 */
  grownOpen?: number;
  /** vine: 어느 씨앗에서 자라는지(seed 번호) / seed·fruit·target·source: 자기 번호 */
  ref?: number;
  /** 바람개비 돌판 */
  pinwheel?: boolean;
  /** 종방울꽃: 울리는 음(펜타토닉 번호), 선율 속 순서(1부터, 없으면 0) */
  note?: number;
  order?: number;
  /** 날아온 씨앗: 이 바람꽃 칸이 이 방향(0 북 1 동 2 남 3 서)일 때만 내려앉아 있다 */
  land?: { wind: number; dir: number };
  /** 숨은 돌판: 어느 수정(crystal 번호)이 깨어나면 드러나는지 */
  hidden?: number;
  /** 문양이 새겨진 칸: 어느 수정의 문양인지 (target은 glyph로 지정) */
  mark?: number;
  /** 문양이 어느 수정(crystal 번호)이 깨어날 때 떠오르는지 */
  markBy?: number;
  /** crystal: 'reflect'면 거울에서 꺾여 온 빛으로만 깨어난다 */
  reveal?: 'reflect';
  /** source·fruit: 내는 빛의 색 비트, target: 피는 색 비트(없으면 아무 빛), filter: 물들이는 색 비트 */
  color?: number;
}

export interface PuzzleDef {
  id: string;
  chapter: string;
  name: string;
  kind: PuzzleJson['kind'];
  size: number;
  /** 바깥 테두리를 포함한 너비 = size + 2 */
  span: number;
  cells: Cell[];
  /** 회전 가능한 돌판의 칸 번호 */
  rotatable: number[];
  initialRot: number[];
  sources: number[];
  targets: number[];
  seeds: number[];
  fruits: number[];
  crystals: number[];
  /** 종방울꽃 칸들, 그중 빛이 지나야 할 순서대로의 칸 */
  bells: number[];
  song: number[];
  /** 바람꽃 칸들 (방향은 PuzzleState.rot에 0~3으로) */
  winds: number[];
  bonus: { type: 'visitAll'; cells: number[] } | null;
}

/** 플레이 중 바뀌는 상태. 저장 가능한 순수 데이터 */
export interface PuzzleState {
  /** 칸 번호별 회전값(0~3). 돌판이 아닌 칸은 0 */
  rot: number[];
  /** 씨앗 번호별: 덩굴이 자랐는가 (한 번 자라면 유지) */
  grown: boolean[];
  /** 열매 번호별: 두 번째 광원이 되었는가 (한 번 깨어나면 유지) */
  awake: boolean[];
  /** 수정 번호별: 숨은 길이 드러났는가 (한 번 드러나면 유지) */
  revealed: boolean[];
}

export interface LightResult {
  /** 칸 번호별 빛이 닿은 거리(광원 0). 닿지 않으면 -1 */
  dist: number[];
  /** 빛이 지나간 연결(칸 a → 칸 b) — 선율 해석과 그리기에 쓴다 */
  flow: [number, number][];
  litTargets: boolean[];
  solved: boolean;
  /** 칸 번호별 지나간 빛의 색(섞인 결과, COLOR_BIT 하나). 빛이 없으면 0 */
  color: number[];
  /** flow와 같은 순서: 그 연결을 지나간 빛의 색 */
  flowColor: number[];
  /** 수정 번호별: 깨어나는 조건(반사광·색)을 갖춘 빛이 닿았는가 */
  crystalLit: boolean[];
  /** 종방울꽃의 선율이 순서대로 완성되었는가 (선율이 없으면 true) */
  songOk: boolean;
}

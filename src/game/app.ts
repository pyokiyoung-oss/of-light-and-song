// 게임 본체: 화면 배치, 장면(타이틀·오두막·퍼즐), 입력, 소리·저장 연결.
// 그림은 src/render(art·backdrop)와 public/assets의 그림 파일이 맡고, 규칙은 src/core가 맡는다.
import { AudioEngine } from '../audio/engine';
import { t, type StringKey } from '../content/strings';
import { buildHintTable, pickHint, type HintTable } from '../core/hint';
import { chapterAt, isEncoreUnlocked, puzzlesOf, resolveEnding, type Branch, type ForkId, type JourneyData } from '../core/journey';
import { resolveStep, slotAfter, slotOfChapter, type NextStep } from '../core/progress';
import { addLantern, chooseFork, loadFrom, needsOpening, markSolved, recordEnding, restartFromFork, saveTo, startNewJourney, type SaveData, type Settings } from '../core/save';
import journeyJson from '../data/journey.json';
import { PUZZLES_BY_ID } from '../data/puzzles';
import regionsJson from '../data/regions.json';
import {
  SERIF, clamp01, drawFireflies, drawRune, drawFlicker, drawInkNote, drawMote, drawNoteFlower, drawParchment, drawWaterShimmer, ease, rgba, sprite, text, tinted,
  type Region,
  drawLogo,
} from '../render/art';
import type { MelodyNote } from '../core/melody';
import { decodePhrase, encodePhrase } from '../core/mysong';
import REF_MELODIES from '../data/reference_melodies.json';
import { SONGS, personalize, type PhraseNote } from '../core/songs';
import { assetStage, img, loadAssets } from '../render/assets';
import { Backdrop, drawBoardBed } from '../render/backdrop';
import { buzz, setVibration } from './haptics';
import { Opening } from './opening';
import { Porong } from './porong';
import { PuzzleView, type BoardRect } from './puzzleView';
import { SettingsPanel } from './settingsPanel';
import { browserStorage } from './storage';
import { drawButton, drawLetter, drawPaperPanel, drawWaningMoon, hangLantern, hintText, inRect, inkText, wrapLines, type Rect } from './ui';

const journey = journeyJson as unknown as JourneyData & { chapters: Record<string, { region?: string }> };
const REGIONS = regionsJson as unknown as Record<string, Region>;
const HAS = (id: string) => !!PUZZLES_BY_ID[id];
const restsOf = (ch: string) => journey.chapters[ch]?.rests ?? [];
const chapterName = (ch: string) => journey.chapters[ch]?.name ?? '';
/** 악보 음표를 탭했을 때 울릴 음 (장마다 선율의 윤곽이 조금씩 다르다) */
const SLOT_DEGREES: Record<string, number[]> = {
  ch1: [5, 6, 7, 8, 6, 5], ch2A: [5, 7, 8, 7, 6, 5], ch2B: [5, 6, 8, 9, 7, 5], ch3: [4, 5, 7, 6, 4, 5], ch4A: [5, 7, 9, 8, 7, 5], ch4B: [5, 6, 7, 9, 6, 5],
  ch5: [5, 7, 8, 9, 7, 5], encore: [5],
};
const degreesOf = (ch: string) => SLOT_DEGREES[ch] ?? SLOT_DEGREES.ch1;

/** 장 끝 그림책 한 장면: 1장은 그림 한 장, 2장은 지역 그림 위에 라엔의 잔상과 포롱을 겹쳐 그린다 */
const STORY: Record<string, { picture?: string; bg?: string; tint?: [number, number, number]; feet?: number; flower?: boolean; caption: StringKey; lantern: string;
  /** 라엔의 가로 위치(0~1)와 크기 배율 */ rx?: number; scale?: number;
  /** 3장: 벽의 문양이 둥글게 빛나며 그림이 드러난다 */ runes?: boolean;
  /** 전체 화면 장면에서 그림을 확대할 배율 (작은 인물을 가까이) */ zoom?: number;
  /** 라엔 없이 포롱만 (4장): 포롱의 가로 위치, 흥얼거림(꽃잎처럼 떠오르는 노래), 날아오는 지도 */
  alone?: boolean; px?: number; hum?: boolean; map?: boolean;
  /** 엔딩: 라엔을 잔상이 아닌 모습으로 (재회), 차례로 피어나는 꽃, 바람에 실려 오는 편지, 오두막의 여섯 등불 */
  reunion?: boolean; bloom?: string[]; letterFly?: boolean; cabin?: boolean }> = {
  ch1: { picture: 'story/ch1_storybook.jpg', caption: 'memory.picture', lantern: 'life' },
  ch2A: { bg: 'backgrounds/moon_lake.jpg', tint: [150, 214, 236], feet: 0.705, caption: 'memory.picture.ch2A', lantern: 'moon' },
  ch2B: { bg: 'backgrounds/mist_valley.jpg', tint: [240, 176, 196], feet: 0.77, flower: true, caption: 'memory.picture.ch2B', lantern: 'rainbow' },
  ch4A: { bg: 'backgrounds/star_tree.jpg', tint: [236, 186, 210], feet: 0.44, alone: true, px: 0.5, hum: true, zoom: 1.5, caption: 'memory.picture.ch4A', lantern: 'star' },
  ch4B: { bg: 'backgrounds/wind_hill.jpg', tint: [222, 232, 170], feet: 0.47, alone: true, px: 0.46, map: true, zoom: 1.45, caption: 'memory.picture.ch4B', lantern: 'wind' },
  ch3: { bg: 'backgrounds/crystal_cave.jpg', tint: [204, 190, 246], feet: 0.305, rx: 0.5, scale: 0.42, runes: true, zoom: 1.9, caption: 'memory.picture.ch3', lantern: 'memory' },
  // 엔딩 (기획서 4-5): 재회 장소마다 다른 그림과 연출. 등불은 얻지 않는다
  ending1: { picture: 'story/ending1.jpg', bg: 'backgrounds/moon_lake.jpg', tint: [170, 214, 240], feet: 0.705, rx: 0.36, px: 0.62, reunion: true, bloom: ['devices/flower_white.png', 'devices/flower_blue.png'], caption: 'memory.picture.ending1', lantern: '' },
  ending2: { picture: 'story/ending2.jpg', bg: 'backgrounds/song_isle.jpg', tint: [246, 212, 176], feet: 0.47, rx: 0.4, px: 0.6, scale: 0.62, zoom: 1.25, reunion: true, letterFly: true, caption: 'memory.picture.ending2', lantern: '' },
  ending3: { picture: 'story/ending3.jpg', bg: 'backgrounds/star_tree.jpg', tint: [236, 186, 210], feet: 0.44, rx: 0.42, px: 0.6, scale: 0.5, zoom: 1.5, reunion: true, flower: true, bloom: ['devices/flower_pink.png', 'devices/flower_violet.png', 'devices/flower_white.png', 'devices/flower_blue.png'], caption: 'memory.picture.ending3', lantern: '' },
  ending4: { picture: 'story/ending4.jpg', bg: 'backgrounds/wind_hill.jpg', tint: [222, 232, 170], feet: 0.47, rx: 0.4, px: 0.58, scale: 0.5, zoom: 1.45, reunion: true, caption: 'memory.picture.ending4', lantern: '' },
  encore: { picture: 'story/encore.jpg', bg: 'cabin/cabin_interior.jpg', tint: [255, 214, 150], feet: 0.735, rx: 0.4, px: 0.62, scale: 0.62, cabin: true, reunion: true, caption: 'memory.picture.encore', lantern: '' },
};
/** 그림책 한 장면 그림이 있고 불러와졌는가 (엔딩 그림이 아직 없으면 지역 그림 위에 인물을 겹쳐 그린다) */
const hasPicture = (st: { picture?: string }) => !!st.picture && !!img(st.picture);
/** 장·엔딩·앙코르의 이름 */
const sceneName = (id: string) => chapterName(id) || (journey.endings.find((e) => e.id === id)?.name ?? (id === journey.encore.id ? journey.encore.name : ''));

/** 개발·미리보기: 주소 끝에 #preview-lake 를 붙이면 호수 지역 그림으로 본다 */
function regionFor(chapter: string): Region {
  const m = location.hash.match(/preview-(\w+)/);
  const id = m && REGIONS[m[1]]?.ready ? m[1] : journey.chapters[chapter]?.region ?? 'forest';
  return REGIONS[id] ?? REGIONS.forest;
}

const TITLE_REGION: Region = {
  name: 'title', ready: true, background: 'backgrounds/title.jpg',
  light: [233, 178, 88], lightCore: [255, 238, 196], fog: [200, 206, 220],
  water: [[0, 0.62, 1, 0.8]],
  glows: [[0.523, 0.587, 0.022], [0.33, 0.62, 0.035], [0.795, 0.47, 0.04]],
  firefly: [236, 210, 140],
};

/** 오두막 그림(1024×2219, 원본 1024×1536을 위아래로 341px씩 이어 붙임) 위 소품 자리 — 그림 픽셀 좌표 */
const CABIN = {
  W: 1024, H: 2219,
  hooks: [[234, 590], [350, 590], [466, 590], [586, 590], [704, 590], [810, 590]] as [number, number][],
  tableLantern: [128, 1450] as [number, number],
  porong: { x: 800, feet: 1600, w: 190 },
  spots: {
    lanterns: [180, 491, 870, 671],
    window: [650, 621, 1000, 1161],
    shelf: [0, 721, 270, 1341], // 책장 (기억의 책)
    porong: [705, 1405, 895, 1600],
    score: [200, 1461, 720, 1681],
    settings: [0, 0, 0, 0], // 화면 오른쪽 아래 나뭇잎 버튼 (화면 좌표로 따로 잡는다)
  } as Record<CabinSpot, [number, number, number, number]>,
  river: [660, 941, 990, 1111],
};
type CabinSpot = 'lanterns' | 'window' | 'shelf' | 'porong' | 'score' | 'settings';
const SPOT_LABEL: Record<CabinSpot, StringKey | null> = {
  lanterns: 'cabin.lanterns', window: 'cabin.window', shelf: 'cabin.shelf', porong: null, score: 'cabin.score', settings: 'cabin.settings',
};
const TOUR: CabinSpot[] = ['score', 'lanterns', 'window', 'shelf', 'settings'];

type Scene = 'title' | 'opening' | 'cabin' | 'puzzle' | 'story' | 'fork' | 'soon' | 'ending' | 'voyage';
/** 아직 준비 중인 장의 풍경 */
const SOON_BG: Record<string, string> = { ch3: 'backgrounds/crystal_cave.jpg', ch4A: 'backgrounds/star_tree.jpg', ch4B: 'backgrounds/wind_hill.jpg', ch5: 'backgrounds/song_isle.jpg' };
const SLEEP_CHOICES: { key: StringKey; min: number }[] = [
  { key: 'lantern.min5', min: 5 }, { key: 'lantern.min15', min: 15 }, { key: 'lantern.min30', min: 30 },
  { key: 'lantern.min60', min: 60 }, { key: 'lantern.endless', min: Infinity },
];
/** 갈림길의 두 물길: 미리 보는 풍경 */
type ForkView = { bg: string; fx: number; fy: number; region: Region };
const view = (bg: string, fx: number, fy: number, light: [number, number, number], lightCore: [number, number, number]): ForkView =>
  ({ bg, fx, fy, region: { name: '', ready: true, background: bg, light, lightCore } });
const FORK_VIEW: Record<ForkId, Record<Branch, ForkView>> = {
  fork1: {
    A: view('backgrounds/moon_lake.jpg', 0.42, 0.21, [170, 220, 240], [230, 248, 255]),
    B: view('backgrounds/mist_valley.jpg', 0.7, 0.2, [236, 170, 190], [255, 230, 236]),
  },
  fork2: {
    A: view('backgrounds/star_tree.jpg', 0.5, 0.2, [214, 186, 240], [248, 240, 255]),
    B: view('backgrounds/wind_hill.jpg', 0.72, 0.19, [200, 226, 170], [244, 250, 228]),
  },
};

interface Btn { x: number; y: number; r: number; pressAt: number }

interface Layout {
  w: number; h: number;
  safeTop: number; safeBottom: number;
  topY: number; topH: number; midY: number; midH: number; botY: number; botH: number;
  board: BoardRect; boardSpan: number;
  strip: Rect;
}

interface Completion {
  start: number;
  melodyAt: number;
  moteAt: number;
  moteDur: number;
  doneAt: number;
  saved: boolean;
  melodyStarted: boolean;
}

interface Caption { text: string; at: number; dur: number }


export class App {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private dpr = 1;
  private L!: Layout;
  private audio = new AudioEngine();
  private storage = browserStorage();
  private save: SaveData;
  private scene: Scene = 'title';
  private view: PuzzleView | null = null;
  private region: Region = regionFor('ch1');
  private backdrop = new Backdrop(TITLE_REGION);
  private cabinBack = new Backdrop({ name: 'cabin', ready: true, background: 'cabin/cabin_interior.jpg', light: [240, 200, 140], lightCore: [255, 240, 210] });
  private porong = new Porong();
  private cabinPorong = new Porong();
  private hintTables = new Map<string, HintTable>();
  private completion: Completion | null = null;
  private slotFill = new Map<string, number>(); // 음표가 채워진 시각
  private fade = { from: 1, to: 0, start: 0, dur: 1.4 };
  private pendingSwap: { at: number; need: number; fn: () => void } | null = null;
  private time = 0;
  private lastFrame = 0;
  private lastInput = 0;
  private titleTapped = false;
  private loaded = 0;
  private activePointers = new Set<number>();
  private settings: SettingsPanel;
  private nameShownAt = -10;
  private menuBtn: Btn = { x: 0, y: 0, r: 30, pressAt: -10 };
  private hintBtn: Btn = { x: 0, y: 0, r: 30, pressAt: -10 };
  private sameTile = { cell: -1, count: 0 };
  private helpGlow = false;
  // 오두막
  private cabinEnteredAt = 0;
  private tourStart = -1;
  private toured = false;
  private listening = false;
  /** 등불 하나를 눌러 그 지역의 곡을 듣는 중이면 그 등불 번호 (기획서 8-3 숨 쉬는 등불) */
  private listenLantern = -1;
  private lanternGlow = 0;
  /** 악보 띠: 1이면 장의 음표(진행), 0이면 지금 퍼즐의 '지금까지의 선율' */
  private slotMix = 1;
  /** 지금까지의 선율 음표가 처음 나타난 시각 (칸 번호 → 시각) */
  private phraseBorn = new Map<number, number>();
  private phraseFor = '';
  private listenAt = -10;
  private caption: Caption | null = null;
  private spotPressed: { spot: CabinSpot; at: number } | null = null;
  private scoreOpen = false;
  private scoreOpenAt = 0;
  private scoreHits: { rect: Rect; act: () => void }[] = [];
  private a11y: HTMLElement;
  // 악보 첫 장 (프롤로그)
  private scorePage: 'dedication' | 'notes' = 'notes';
  private scorePageAt = 0;
  // 등불: 음악 감상 · 잠들기
  private lanternOpen = false;
  private lanternOpenAt = 0;
  private lanternHits: { rect: Rect; act: () => void }[] = [];
  private sleep: { start: number; total: number } | null = null;
  // 기억의 책
  private memoryOpen = false;
  private memoryOpenAt = 0;
  private memoryPage = 0;
  private memoryHits: { rect: Rect; act: () => void }[] = [];
  /** 악보에서 보고 있는 장 */
  private scoreChapter = 'ch1';
  /** 장 끝 그림책·편지를 보고 있는 장 */
  private storyChapter = 'ch1';
  // 장 끝 그림책·편지, 갈림길, 준비 중
  private storyBack = new Backdrop({ name: 'story', ready: true, background: 'story/ch1_storybook.jpg', light: [233, 178, 88], lightCore: [255, 238, 196] });
  private storyStep = 0;
  private storyAt = 0;
  private forkPick: Branch | null = null;
  private forkPickAt = 0;
  private forkPorong = new Porong();
  private opening = new Opening(TITLE_REGION, REGIONS.forest, REGIONS.startree ?? REGIONS.forest);
  private sceneHits: { rect: Rect; act: () => void; label?: string }[] = [];

  constructor(private stage: HTMLElement) {
    this.canvas = stage.querySelector('#game') as HTMLCanvasElement;
    this.ctx = this.canvas.getContext('2d')!;
    this.a11y = stage.querySelector('#a11y') as HTMLElement;
    this.save = loadFrom(this.storage);
    for (const id of Object.keys(this.save.journey.solved)) this.slotFill.set(id, -10);
    this.applySettings(this.save.settings);
    this.refreshSongs();
    this.settings = new SettingsPanel(
      stage.querySelector('#settings') as HTMLElement,
      () => this.save.settings,
      (s) => { this.save = { ...this.save, settings: s }; this.applySettings(s); this.persist(); },
      () => this.audio.uiTap(),
    );
    void loadAssets((p) => (this.loaded = p)).then(() => (this.loaded = 1));
    void document.fonts?.load(`700 20px "Gowun Batang"`);
    void document.fonts?.load(`600 20px "Cormorant Garamond"`);
    void document.fonts?.load(`italic 500 20px "Cormorant Garamond"`);
    this.resize();
    window.addEventListener('resize', () => this.resize());
    window.visualViewport?.addEventListener('resize', () => this.resize());
    this.bindInput();
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { this.persist(); this.audio.suspend(); } else this.audio.resume();
    });
    window.addEventListener('pagehide', () => this.persist());
    requestAnimationFrame((ts) => this.frame(ts));
  }

  private get reduce() { return this.save.settings.reduceMotion; }

  // ---------- 화면 배치 (세로 9:19.5 기준, 상단 20% · 중앙 55% · 하단 25%) ----------

  private resize() {
    const vw = window.innerWidth, vh = window.innerHeight;
    // 휴대폰(세로)은 화면 전체, 가로로 넓은 화면은 가운데 세로 화면
    const w = vw / vh < 0.8 ? vw : Math.round(vh * (9 / 19.5));
    this.stage.style.width = `${w}px`;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    this.canvas.width = Math.round(w * this.dpr);
    this.canvas.height = Math.round(vh * this.dpr);
    const probe = getComputedStyle(this.stage.querySelector('#safe') as HTMLElement);
    const safeTop = parseFloat(probe.paddingTop) || 0;
    const safeBottom = parseFloat(probe.paddingBottom) || 0;
    const h = vh;
    const usable = h - safeTop - safeBottom;
    const topY = safeTop, topH = usable * 0.2;
    const midY = topY + topH, midH = usable * 0.55;
    const botY = midY + midH, botH = usable * 0.25;

    const span = (this.view?.def.size ?? 4) + 2;
    const cell = Math.floor(Math.min((w * 0.98) / span, (midH * 0.96) / span, 92));
    const bw = cell * span;
    const board = { x: Math.round((w - bw) / 2), y: Math.round(midY + (midH - bw) / 2), cell };

    // 하단: [엘프 문양 메뉴] [양피지 악보] [누른 꽃 힌트] — 모두 지름 56px 이상
    const pad = Math.max(10, w * 0.03);
    const r = Math.round(Math.max(28, Math.min(36, w * 0.08)));
    const cy = botY + botH * 0.4;
    this.menuBtn = { ...this.menuBtn, x: pad + r, y: cy, r };
    this.hintBtn = { ...this.hintBtn, x: w - pad - r, y: cy, r };
    const sx = pad + r * 2 + 4, ex = w - pad - r * 2 - 4;
    const sh = Math.min(botH * 0.5, 92, (ex - sx) * 0.34);
    const strip = { x: sx, y: cy - sh / 2, w: ex - sx, h: sh };
    this.L = { w, h, safeTop, safeBottom, topY, topH, midY, midH, botY, botH, board, boardSpan: span, strip };
    this.placePorong();
    this.layoutA11y();
  }

  private placePorong() {
    const { board, boardSpan: span } = this.L;
    const cell = board.cell;
    // 퍼즐판 테두리의 빈 모서리 (오른쪽 아래를 먼저)
    const corners: [number, number][] = [[span - 1, span - 1], [span - 1, 0], [0, span - 1], [0, 0]];
    const used = new Set<number>();
    this.view?.def.cells.forEach((c, i) => { if (c.kind !== 'void') used.add(i); });
    const free = corners.find(([r, c]) => !used.has(r * span + c)) ?? corners[0];
    const ps = Math.min(cell * 1.08, 84);
    // 판 아래에 자리가 있으면: 돌 테두리 바로 앞 땅에 앉는다 (판과 겹치지 않게).
    // 아래 줄 꽃봉오리에서 먼 쪽 모서리를 고른다.
    const rimBottom = board.y + (span - 1) * cell + cell * 0.3;
    const py = rimBottom + ps * 0.22;
    if (py + ps * 0.48 <= this.L.botY + 4) {
      const bw = span * cell;
      const sides = [board.x + bw - ps * 0.42, board.x + ps * 0.42];
      const bottom = (this.view?.def.cells ?? []).filter((c) => c.kind !== 'void' && c.r === span - 2).map((c) => board.x + (c.c + 1.5) * cell);
      const score = (x: number) => Math.min(999, ...bottom.map((bx) => Math.abs(bx - x)));
      const px = score(sides[0]) >= Math.min(score(sides[1]), ps * 0.9) ? sides[0] : sides[1];
      this.porong.place(px, py, ps);
      return;
    }
    this.porong.place(board.x + (free[1] + 0.5) * cell, board.y + (free[0] + 0.42) * cell, ps);
  }

  /** 화면 읽기 프로그램용 보이지 않는 버튼 (손가락 입력은 캔버스가 받는다) */
  private layoutA11y() {
    const items: { label: string; rect: Rect; act: () => void }[] = [];
    const L = this.L;
    if (this.scene === 'puzzle') {
      const b = (btn: Btn) => ({ x: btn.x - btn.r, y: btn.y - btn.r, w: btn.r * 2, h: btn.r * 2 });
      items.push({ label: t('menu.cabin'), rect: b(this.menuBtn), act: () => this.goCabin() });
      items.push({ label: t('menu.hint'), rect: b(this.hintBtn), act: () => this.giveHint() });
    } else if (this.scene === 'cabin') {
      (Object.keys(CABIN.spots) as CabinSpot[]).forEach((k) => {
        const lab = SPOT_LABEL[k];
        items.push({ label: lab ? t(lab) : t('a11y.porong'), rect: this.spotRect(k), act: () => this.tapSpot(k) });
      });
    }
    if (this.scene === 'opening' || this.scene === 'story' || this.scene === 'fork' || this.scene === 'soon' || this.scene === 'ending' || this.scene === 'voyage') {
      for (const h of this.sceneHits) if (h.label) items.push({ label: h.label, rect: h.rect, act: h.act });
    }
    this.a11y.innerHTML = '';
    for (const it of items) {
      const el = document.createElement('button');
      el.setAttribute('aria-label', it.label);
      el.textContent = it.label;
      Object.assign(el.style, { left: `${it.rect.x}px`, top: `${it.rect.y}px`, width: `${it.rect.w}px`, height: `${it.rect.h}px` });
      el.addEventListener('click', (e) => { e.preventDefault(); it.act(); });
      this.a11y.appendChild(el);
    }
    this.canvas.setAttribute('aria-label', this.scene === 'puzzle' ? t('a11y.board') : t('title'));
    void L;
  }

  // ---------- 설정·저장 ----------

  private applySettings(s: Settings) {
    this.audio.setVolumes({ music: s.volumeMusic, puzzle: s.volumePuzzle, nature: s.volumeNature, ui: s.volumeUi });
    setVibration(s.vibration);
  }

  private persist() {
    if (this.view && !this.view.solved && this.scene === 'puzzle') {
      this.save = {
        ...this.save,
        journey: { ...this.save.journey, slot: this.save.journey.slot === 'prologue' ? 'ch1' : this.save.journey.slot, puzzleId: this.view.def.id, current: { ...this.view.st } },
      };
    }
    saveTo(this.storage, this.save);
    this.refreshSongs();
  }

  // ---------- 내 노래: 풀어 낸 선율이 그 지역 곡의 주제가 된다 ----------

  private songKey = '';

  /** 이번 여행에서 푼 선율로 내 노래 자리가 있는 곡들을 다시 엮는다 (바뀐 것이 있을 때만) */
  private refreshSongs() {
    const solved = this.save.journey.solved;
    const ref = REF_MELODIES as Record<string, number[]>;
    const phrases: Record<string, PhraseNote[] | undefined> = {};
    for (const song of Object.values(SONGS)) {
      for (const id of (song.mine ?? []).flat(2)) {
        // 선율을 저장하기 전에 푼 퍼즐(예전 저장)은 포롱의 힌트대로 풀었을 때의 선율로 대신
        if (solved[id]) phrases[id] = decodePhrase(solved[id].melody) ?? decodePhrase(ref[id]);
      }
    }
    const key = JSON.stringify(phrases);
    if (key === this.songKey) return;
    this.songKey = key;
    for (const song of Object.values(SONGS)) if (song.mine) this.audio.setPersonal(song.id, personalize(song, phrases));
  }

  /** 지금 퍼즐이 내 노래 자리가 있는 곡에서 풀리고 있는가 */
  private livePhrase(): PhraseNote[] | null {
    const v = this.view;
    if (!v || this.scene !== 'puzzle' || this.completion) return null;
    const region = journey.chapters[v.def.chapter]?.region;
    if (!region || !SONGS[region]?.mine) return null;
    return v.phrase();
  }

  // ---------- 장면 전환 (페이드, 음악은 끊지 않는다) ----------

  /** dur: 어두워졌다가 다시 밝아지기까지 전체 시간 (기획서: 장면 전환 0.8~1.5초) */
  /** need: 다음 장면에 필요한 그림 단계 (2: 1장까지, 3: 전부). 아직이면 어두운 채로 잠깐 기다린다 */
  private transition(fn: () => void, dur = 1.0, need = 2) {
    if (this.pendingSwap) return;
    const half = dur / 2;
    this.fade = { from: this.fadeAlpha(), to: 1, start: this.time, dur: half };
    this.pendingSwap = {
      at: this.time + half, need,
      fn: () => { fn(); this.fade = { from: 1, to: 0, start: this.time, dur: half }; },
    };
  }

  private fadeAlpha(): number {
    const p = ease(Math.min(1, (this.time - this.fade.start) / this.fade.dur));
    return this.fade.from + (this.fade.to - this.fade.from) * p;
  }

  private openPuzzle(id: string) {
    const json = PUZZLES_BY_ID[id];
    const saved = this.save.journey.puzzleId === id ? this.save.journey.current : null;
    this.view = new PuzzleView(json, saved, this.time);
    this.lastBells = '';
    if (this.view.def.song.length) { this.demoAt = this.time; this.view.startDemo(this.time + 2.2); }
    this.region = regionFor(json.chapter);
    this.backdrop.setRegion(this.region);
    this.audio.setSong(journey.chapters[json.chapter]?.region ?? 'forest');
    this.completion = null;
    this.scene = 'puzzle';
    this.scoreOpen = false;
    this.listening = false;
    this.listenLantern = -1;
    this.helpGlow = false;
    this.sameTile = { cell: -1, count: 0 };
    this.nameShownAt = this.time + 0.4;
    this.porong.hum(this.time, false);
    const slot = this.save.journey.slot === 'prologue' ? 'ch1' : this.save.journey.slot;
    this.save = { ...this.save, journey: { ...this.save.journey, slot, puzzleId: id, current: saved } };
    this.persist();
    this.resize();
    this.audio.setRichness(this.view.richness());
    // 힌트 표: 작은 퍼즐은 화면이 열린 뒤 한가할 때 미리, 큰 퍼즐은 힌트를 처음 청할 때 만든다 (휴대폰에서 멈칫하지 않게)
    const combos = this.view.def.rotatable.reduce((acc, i) => acc * (this.view!.def.cells[i].shape === 'L' || this.view!.def.cells[i].shape === 'T' ? 4 : 2), 1);
    if (combos <= 40000) window.setTimeout(() => this.hintTable(), 1500);
  }

  private hintTable(): HintTable | null {
    const v = this.view;
    if (!v) return null;
    let tb = this.hintTables.get(v.def.id);
    if (!tb) { tb = buildHintTable(v.def); this.hintTables.set(v.def.id, tb); }
    return tb;
  }

  private firstPuzzleToPlay(): NextStep {
    return resolveStep(this.save.journey, journey, HAS).step;
  }

  /** 지금 걷고 있는 장 (악보·오두막의 기준). 갈림길 앞이나 준비 중이면 마지막으로 걸은 장 */
  private currentChapter(): string {
    const info = resolveStep(this.save.journey, journey, HAS);
    if (info.chapter && puzzlesOf(journey, info.chapter, this.save.journey.forks).every(HAS)) return info.chapter;
    return this.traveledChapters().slice(-1)[0] ?? 'ch1';
  }

  /** 이번 여행에서 지나온(또는 걷고 있는) 장들 */
  private traveledChapters(): string[] {
    const j = this.save.journey;
    const out: string[] = [];
    for (const slot of journey.sequence) {
      if (slot === 'prologue' || slot in journey.forks) continue;
      const ch = chapterAt(journey, slot, j.forks);
      if (!ch || !puzzlesOf(journey, ch, j.forks).every(HAS)) break;
      out.push(ch);
      const reached = journey.sequence.indexOf(j.slot === 'prologue' ? 'ch1' : j.slot);
      if (journey.sequence.indexOf(slot) >= reached) break;
    }
    return out.length ? out : ['ch1'];
  }

  /** 장을 마쳤다: 그림책 한 장면 → 라엔의 편지. 기억(편지·그림)과 그 장의 등불을 얻는다 (영구 보존) */
  /** 첫 여행: 오두막에 닿기 전 그림책 네 장 */
  private enterOpening() {
    this.scene = 'opening';
    this.view = null;
    this.opening.start(this.time);
    this.openingRich = -1;
    this.audio.setSong('opening');
    this.resize();
  }
  private openingRich = -1;

  /** 오프닝이 끝났거나 건너뛰었다: 다시 보여 주지 않고 오두막으로 */
  private finishOpening() {
    this.opening.stopClips();
    if (this.scene !== 'opening' || this.pendingSwap) return;
    this.save = { ...this.save, permanent: { ...this.save.permanent, openingSeen: true } };
    this.persist();
    this.transition(() => this.enterCabin(t('cabin.welcome')), 1.4);
  }

  private enterStory(chapter: string) {
    this.scene = 'story';
    this.view = null;
    this.completion = null;
    this.storyStep = 0;
    this.storyAt = this.time;
    this.storyChapter = chapter;
    const st = STORY[chapter] ?? STORY.ch1;
    if (st.picture) this.storyBack.setRegion({ name: 'story', ready: true, background: st.picture, light: [233, 178, 88], lightCore: [255, 238, 196] });
    const pm = this.save.permanent;
    const add = (list: string[], v: string) => (list.includes(v) ? list : [...list, v]);
    this.save = { ...this.save, permanent: { ...pm, letters: add(pm.letters, chapter), pictures: add(pm.pictures, chapter) } };
    if (st.lantern) this.save = addLantern(this.save, st.lantern);
    this.save = { ...this.save, journey: { ...this.save.journey, puzzleId: null, current: null } };
    this.persist();
    this.audio.setRichness(0.4);
    // 4장-A: 포롱이 처음 흥얼거리고, 강 끝에서 하프가 같은 선율로 화답한다
    if (chapter === 'ch4A') window.setTimeout(() => this.audio.playRiver('A', 'fork2'), 1200);
    if (chapter === 'ch4B') window.setTimeout(() => this.audio.gust(), 700);
    this.resize();
  }

  /** 그림책·편지를 다 보면 다음 자리로 (1장 → 갈림길 1, 2장 → 3장 …) */
  private finishStory() {
    const slot = slotOfChapter(journey, this.storyChapter);
    this.save = { ...this.save, journey: { ...this.save.journey, slot: slotAfter(journey, slot) } };
    this.persist();
    this.goNext();
  }

  /** 마지막으로 새가 선율을 들려준 때, 지난 탭에서 빛이 지난 종방울꽃 */
  private demoAt = -100;
  private lastBells = '';
  /** 지금 서 있는 갈림길 */
  private forkId: ForkId = 'fork1';

  private enterFork(fork: ForkId = this.save.journey.slot === 'fork2' ? 'fork2' : 'fork1') {
    this.forkId = fork;
    this.scene = 'fork';
    this.view = null;
    this.completion = null;
    this.forkPick = null;
    this.save = { ...this.save, journey: { ...this.save.journey, slot: fork, puzzleId: null, current: null } };
    this.persist();
    this.audio.setSong('title');
    this.audio.setRichness(0.15);
    this.resize();
  }

  // ---------- 엔딩 (기획서 4-5): 엔딩 장면과 엔딩 곡 → 라엔의 마지막 편지 → 오두막 ----------

  /** 엔딩 장면에 들어온 시각, 앙코르 퍼즐에서 이은 빛의 길(마지막 소절) */
  private endingAt = 0;
  private encoreBar: number[] = [];

  private enterEnding(id: string) {
    this.enterStory(id);
    this.scene = 'ending';
    this.endingAt = this.time;
    this.audio.setSong('title');
    this.audio.setRichness(0.25);
    const bar = id === journey.encore.id ? this.encoreBar : [];
    window.setTimeout(() => { if (this.scene === 'ending') this.audio.playEnding(id, bar); }, 900);
  }

  private finishEnding() {
    const id = this.storyChapter;
    this.audio.setSleep(0);
    this.audio.stopRiver();
    if (id === journey.encore.id) {
      const pm = this.save.permanent;
      this.save = {
        ...this.save,
        permanent: { ...pm, encoreSeen: true, songbook: pm.songbook.includes(id) ? pm.songbook : [...pm.songbook, id] },
        journey: { ...this.save.journey, puzzleId: null, current: null },
      };
    } else {
      this.save = recordEnding(this.save, id);
      this.save = { ...this.save, journey: { ...this.save.journey, slot: slotAfter(journey, slotOfChapter(journey, 'ch5')), puzzleId: null, current: null } };
    }
    this.persist();
    this.enterCabin(t(id === journey.encore.id ? 'cabin.encoreSay' : 'cabin.endingSay'));
  }

  /** 창문: 여행 지도 (가 본 물길은 선명하게), 기억의 갈림길, 새 여행, 앙코르의 새 물길 */
  private enterVoyage() {
    this.scene = 'voyage';
    this.view = null;
    this.completion = null;
    this.storyAt = this.time;
    this.audio.setRichness(0.3);
    this.resize();
  }

  private encoreOpen(): boolean {
    return isEncoreUnlocked(journey, this.save.permanent.endingsSeen);
  }

  private enterSoon() {
    this.scene = 'soon';
    this.view = null;
    this.completion = null;
    this.audio.stopRiver();
    this.audio.setSong('title');
    this.audio.setRichness(0.35);
    this.resize();
  }

  /** 새 여행: 진행도는 처음으로 (등불·편지 같은 영구 보존 항목은 그대로) */
  private newJourney() {
    this.audio.uiTap();
    this.save = startNewJourney(this.save);
    this.slotFill.clear();
    this.persist();
    this.transition(() => this.enterCabin(t('cabin.welcome')), 1.2);
  }

  /**
   * 기억의 갈림길: 가장 최근에 지난 갈림길부터 다시 (그 앞의 장 기록은 남고, 물길을 다시 고른다.
   * 갈림길 2부터면 갈림길 1의 선택은 유지된다. 영구 보존 항목은 그대로)
   */
  private restartAtFork() {
    this.audio.uiTap();
    const j = this.save.journey;
    const fork: ForkId = j.forks.fork2 ? 'fork2' : 'fork1';
    const before = journey.sequence.slice(0, journey.sequence.indexOf(fork));
    const keep = before.flatMap((slot) => {
      const ch = chapterAt(journey, slot, j.forks);
      return ch ? puzzlesOf(journey, ch, j.forks) : [];
    });
    this.save = restartFromFork(this.save, fork, fork, keep);
    this.slotFill.clear();
    for (const id of Object.keys(this.save.journey.solved)) this.slotFill.set(id, -10);
    this.persist();
    this.transition(() => this.enterFork(fork), 1.2);
  }

  private enterCabin(say?: Caption['text']) {
    this.scene = 'cabin';
    this.view = null;
    this.completion = null;
    this.scoreOpen = false;
    this.cabinEnteredAt = this.time;
    this.audio.setRichness(0.35);
    this.audio.setSong('cabin');
    // 처음 들어오면: 포롱의 빛이 소품을 하나씩 찾아가며 이름을 알려 준다
    this.tourStart = !this.toured && Object.keys(this.save.journey.solved).length === 0 && this.save.journey.number === 1 ? this.time + 1.2 : -1;
    this.toured = true;
    if (!say && this.encoreOpen() && !this.save.permanent.encoreSeen) say = t('voyage.newRiver');
    this.caption = say ? { text: say, at: this.time + 1.0, dur: 5 } : null;
    this.resize();
  }

  private goCabin() {
    if (this.pendingSwap) return;
    this.audio.uiTap();
    this.persist();
    this.transition(() => this.enterCabin(), 1.0);
  }

  private goNext() {
    this.goStep(this.firstPuzzleToPlay());
  }

  private goStep(step: NextStep) {
    if (step === 'STORY') this.enterStory(resolveStep(this.save.journey, journey, HAS).chapter ?? 'ch1');
    else if (step === 'FORK') this.enterFork();
    else if (step === 'SOON') this.enterSoon();
    else if (step === 'ENDING') this.enterEnding(resolveEnding(journey, this.save.journey.forks) ?? journey.endings[0].id);
    else if (step === 'END') this.enterVoyage();
    else this.openPuzzle(step);
  }

  // ---------- 입력: 탭만 ----------

  private bindInput() {
    const c = this.canvas;
    c.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.activePointers.add(e.pointerId);
      // 멀티터치는 쓰지 않는다
      if (!e.isPrimary || this.activePointers.size > 1) return;
      const r = c.getBoundingClientRect();
      this.onTap(e.clientX - r.left, e.clientY - r.top);
    }, { passive: false });
    const up = (e: PointerEvent) => this.activePointers.delete(e.pointerId);
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    // 휴대폰은 손가락을 뗄 때만 소리를 허락한다: 그때마다 소리가 멈춰 있으면 깨운다
    const unlock = () => { if (this.titleTapped) this.audio.unlock(); };
    for (const ev of ['pointerup', 'touchend', 'click'] as const) document.addEventListener(ev, unlock, { capture: true, passive: true });
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
    document.addEventListener('gesturestart', (e) => e.preventDefault());
    document.addEventListener('dblclick', (e) => e.preventDefault());
  }

  private onTap(x: number, y: number) {
    this.lastInput = this.time;
    if (this.settings.isOpen || this.pendingSwap) return;
    if (this.scene === 'title') {
      if (this.titleTapped || assetStage() < 1) return;
      this.titleTapped = true;
      void this.audio.start(); // 휴대폰은 첫 탭에서만 소리를 켤 수 있다
      // 두 번째부터는 마지막 장소에서 이어 한다
      const j = this.save.journey;
      const resume = j.puzzleId && PUZZLES_BY_ID[j.puzzleId];
      this.transition(() => {
        if (resume) this.openPuzzle(j.puzzleId!);
        else if ((j.slot === 'fork1' || j.slot === 'fork2') && !j.forks[j.slot]) this.enterFork(j.slot);
        else if (needsOpening(this.save)) this.enterOpening();
        else this.enterCabin(j.slot === 'prologue' ? t('cabin.welcome') : undefined);
      }, 1.3, needsOpening(this.save) ? 1 : j.slot === 'prologue' || j.slot === 'ch1' ? 2 : 3);
      return;
    }
    if (this.scene === 'opening') {
      // 오프닝은 스스로 흘러간다. 건너뛰기만 받고, 다른 곳을 만지면 건너뛰기 버튼이 또렷해진다
      if (inRect(this.opening.skipRect(this.L.w, this.L.h), x, y)) { this.audio.uiTap(); this.finishOpening(); }
      else this.opening.poke(this.time);
      return;
    }
    if (this.scene === 'cabin') { this.onCabinTap(x, y); return; }
    if (this.scene === 'story' || this.scene === 'ending') { this.onStoryTap(); return; }
    if (this.scene === 'fork' || this.scene === 'soon' || this.scene === 'voyage') {
      const hit = this.sceneHits.find((h) => inRect(h.rect, x, y));
      if (hit) hit.act();
      return;
    }
    if (this.scene !== 'puzzle' || !this.view) return;
    // 완성 선율이 흐르는 동안 화면을 만지면 선율은 그대로 두고 조금 일찍 다음으로 간다
    const c = this.completion;
    if (c && c.melodyStarted && !c.saved && this.time > c.melodyAt + 1) { c.moteAt = Math.min(c.moteAt, this.time); return; }

    const hit = (b: Btn) => Math.hypot(x - b.x, y - b.y) <= Math.max(b.r, 26) + 8;
    if (hit(this.menuBtn)) { this.menuBtn.pressAt = this.time; this.goCabin(); return; }
    if (hit(this.hintBtn)) { this.hintBtn.pressAt = this.time; this.audio.uiTap(); this.giveHint(); return; }
    // 포롱을 탭해도 힌트
    const p = this.porong.home;
    if (Math.hypot(x - p.x, y - p.y) < p.s * 0.55 && !this.porong.pointing) { this.audio.uiTap(); this.giveHint(); return; }
    if (y >= this.L.botY) {
      // 악보의 음표를 탭하면 그 음이 울린다
      const ch = this.view.def.chapter;
      const k = this.slotMix > 0.5 ? this.slotAt(x, y) : -1;
      if (k >= 0 && this.save.journey.solved[this.slotsOf(ch)[k]]) this.playNote(ch, k);
      return;
    }

    const i = this.view.cellAt(this.L.board, x, y);
    const out = this.view.tapCell(i, this.time);
    if (!out) return;
    // 즉시: 돌 소리와 짧은 진동. 박자에 맞춰: 하프 한 음
    this.audio.stoneClick();
    buzz(15);
    this.audio.harpTap(out.degree, out.litGain > 0 ? 0.5 : 0.32);
    if (out.litGain > 0) this.porong.rustle(this.time);
    // 또 하나의 선율의 단서: 빛이 들꽃에 닿으면 작은 하프 소리
    if (out.bonusGain > 0) this.audio.chime(12);
    if (out.wind) this.audio.gust();
    // 빛이 지나는 종방울꽃이 바뀌면, 빛이 지나는 순서대로 울린다
    const bells = out.bells.join(',');
    if (bells !== this.lastBells) { out.bells.forEach((d, k) => this.audio.bellNote(d, 1 + k * 2)); this.lastBells = bells; }
    if (out.grew || out.woke || out.revealed) {
      this.porong.joy(this.time);
      window.setTimeout(() => this.audio.playMelody([{ degree: 7, beats: 1 }, { degree: 8, beats: 1 }, { degree: 10, beats: 2, chord: [5] }]), 350);
    }
    // 막힌 신호: 같은 돌판을 계속 돌리면 포롱이 살짝 빛난다 (시간만으로는 주지 않는다)
    if (out.litGain > 0 || out.grew || out.woke || out.revealed) this.sameTile = { cell: -1, count: 0 };
    else if (i === this.sameTile.cell) this.sameTile.count++;
    else this.sameTile = { cell: i, count: 1 };
    if (this.save.settings.autoHint && this.sameTile.count >= 6) this.helpGlow = true;
    this.audio.setRichness(this.view.richness());
    if (out.solved) {
      // 다 맞췄다는 확실한 느낌: 하프가 위로 훑고, 짧은 두 번 진동, 포롱이 기뻐한다 (섬광·흔들림 없이)
      this.helpGlow = false;
      this.audio.solvedCue();
      buzz([18, 70, 32]);
      this.porong.joy(this.time);
      this.beginCompletion();
    }
    this.persist();
  }

  /** 포롱이 먼저 돌려 볼 돌판 위로 날아가 앉는다. 글자는 쓰지 않는다 */
  private giveHint() {
    const v = this.view;
    if (!v || v.solved || this.porong.pointing) return;
    this.helpGlow = false;
    this.sameTile = { cell: -1, count: 0 };
    const tb = this.hintTable();
    const cell = tb ? pickHint(v.def, tb, v.st) : -1;
    if (cell < 0) { this.porong.joy(this.time); return; }
    const c = v.def.cells[cell], b = this.L.board;
    const cx = b.x + (c.c + 1.5) * b.cell, cy = b.y + (c.r + 1.5) * b.cell;
    v.hintCell = cell;
    v.hintAt = this.time + 0.8;
    // 포롱은 가리킨 돌판 위쪽 가장자리에 앉는다 (돌판 자체를 가리지 않게)
    this.porong.flyToHint(this.time, cx + b.cell * 0.3, cy - b.cell * 0.5 - this.porong.home.s * 0.4);
  }

  /** 살아 있는 악보: 음표 하나의 소리. 쉼표는 소리 대신 숨 한 번, 꽃 핀 음표는 화음 하나가 더해진다 */
  private slotsOf(ch: string): string[] {
    return puzzlesOf(journey, ch, this.save.journey.forks);
  }

  private playNote(ch: string, k: number) {
    const id = this.slotsOf(ch)[k];
    const deg = degreesOf(ch)[k];
    if (restsOf(ch).includes(id)) { this.audio.uiTap(); return; }
    const bonus = !!this.save.journey.solved[id]?.bonus;
    this.audio.playMelody([{ degree: deg, beats: 2, chord: bonus ? [deg + 4] : undefined }]);
  }

  /** 소절 전체: 채워진 음표를 차례로 (쉼표·빈칸은 쉰다) */
  private playMeasure(ch: string) {
    const D = degreesOf(ch);
    const notes = this.slotsOf(ch).map((id, k) => {
      const sv = this.save.journey.solved[id];
      if (!sv || restsOf(ch).includes(id)) return { degree: D[k], beats: 2, rest: true };
      return { degree: D[k], beats: 2, chord: sv.bonus ? [D[k] + 4] : undefined };
    });
    const played = notes.filter((n) => !('rest' in n)).length;
    if (!played) { this.audio.uiTap(); return; }
    // 쉼표 자리는 아주 작은 소리로 (박자는 그대로)
    this.audio.playMelody(notes.map((n) => ('rest' in n ? { degree: n.degree - 5, beats: n.beats, quiet: true } : n)));
  }

  private slotAt(x: number, y: number): number {
    const L = this.L;
    if (y < L.strip.y - 10 || y > L.strip.y + L.strip.h + 10) return -1;
    let best = -1, bd = 1e9;
    this.slotsOf(this.view?.def.chapter ?? 'ch1').forEach((_, k) => {
      const [nx] = this.notePos(k);
      const d = Math.abs(x - nx);
      if (d < bd) { bd = d; best = k; }
    });
    return bd < Math.max(24, L.strip.w / 12) ? best : -1;
  }

  // ---------- 완성: 결과창 없이 빛이 퍼지고, 이은 길이 선율이 된다 ----------

  private beginCompletion() {
    const now = this.time;
    this.completion = {
      start: now, melodyAt: now + 0.5, moteAt: Infinity, moteDur: 0.6, doneAt: Infinity, saved: false, melodyStarted: false,
    };
  }

  private updateCompletion() {
    const c = this.completion, v = this.view;
    if (!c || !v) return;
    const now = this.time;
    if (!c.melodyStarted && now >= c.melodyAt) {
      c.melodyStarted = true;
      v.bloomStart = now;
      this.audio.setRichness(1);
      const notes = v.melody();
      // 앙코르: 여행자가 이은 빛의 길이 그대로 곡의 마지막 소절이 된다
      if (v.def.id === journey.encore.id) this.encoreBar = notes.slice(0, 10).map((n) => n.degree);
      // 또 하나의 선율을 이루면 마지막 음에 화음 하나가 더해진다
      if (v.bonusMet && notes.length) {
        const last = notes[notes.length - 1];
        last.chord = [...(last.chord ?? []), last.degree + 4];
      }
      const dur = this.audio.playMelody(notes, (k) => {
        v.highlight(notes[k].cell, this.time);
        this.porong.rustle(this.time, 0.6);
      });
      // 포롱이 눈을 감고 콧노래
      this.porong.hum(now, true);
      // 선율의 끝무렵부터 다음으로 넘어갈 준비 (음악은 장면이 바뀌어도 끊기지 않는다)
      c.moteAt = now + Math.max(0.6, dur - 1.4);
    }
    if (now >= c.moteAt && !c.saved && now >= c.moteAt + c.moteDur) {
      c.saved = true;
      this.porong.hum(now, false);
      const id = v.def.id;
      if (id === journey.encore.id) {
        this.save = { ...this.save, journey: { ...this.save.journey, puzzleId: null, current: null } };
        this.persist();
        c.doneAt = now + 0.6;
        return;
      }
      this.save = markSolved(this.save, id, v.bonusMet, encodePhrase(v.melody()));
      this.slotFill.set(id, now);
      this.audio.harpTap(degreesOf(v.def.chapter)[this.slotsOf(v.def.chapter).indexOf(id)] ?? 5, 0.35);
      this.persist();
      c.doneAt = now + 0.5;
    }
    if (now >= c.doneAt && !this.pendingSwap) {
      c.doneAt = Infinity;
      const encore = v.def.id === journey.encore.id;
      this.transition(() => (encore ? this.enterEnding(journey.encore.id) : this.goNext()), encore ? 1.5 : 1.2);
    }
  }

  // ---------- 오두막 ----------

  private spotRect(k: CabinSpot): Rect {
    if (k === 'settings') { const b = this.hintBtn; return { x: b.x - b.r, y: b.y - b.r, w: b.r * 2, h: b.r * 2 }; }
    const [x0, y0, x1, y1] = CABIN.spots[k];
    const [ax, ay] = this.cabinBack.at(x0 / CABIN.W, y0 / CABIN.H);
    const [bx, by] = this.cabinBack.at(x1 / CABIN.W, y1 / CABIN.H);
    return { x: ax, y: ay, w: bx - ax, h: by - ay };
  }

  private onCabinTap(x: number, y: number) {
    // 잠든 동안에는 어디를 만져도 조용히 깨어난다
    if (this.sleep) { this.wake(); return; }
    if (this.lanternOpen) {
      const hit = this.lanternHits.find((h) => inRect(h.rect, x, y));
      if (hit) hit.act();
      else { this.audio.uiTap(); this.lanternOpen = false; }
      return;
    }
    if (this.memoryOpen) {
      const hit = this.memoryHits.find((h) => inRect(h.rect, x, y));
      if (hit) hit.act();
      else { this.audio.uiTap(); this.memoryOpen = false; }
      return;
    }
    if (this.scoreOpen && this.scorePage === 'dedication') {
      if (this.time - this.scorePageAt < 0.8) return;
      this.audio.uiTap();
      this.scorePage = 'notes'; this.scorePageAt = this.time;
      this.save = { ...this.save, journey: { ...this.save.journey, slot: 'ch1' } };
      this.persist();
      return;
    }
    if (this.scoreOpen) {
      const hit = this.scoreHits.find((h) => x >= h.rect.x && x <= h.rect.x + h.rect.w && y >= h.rect.y && y <= h.rect.y + h.rect.h);
      if (hit) hit.act();
      else { this.audio.uiTap(); this.scoreOpen = false; }
      return;
    }
    // 걸린 등불 하나하나: 그 지역의 노래 (빈 고리 쪽은 등불 창)
    const lk = this.save.permanent.lanterns.findIndex((_, k) => k < CABIN.hooks.length && inRect(this.lanternRect(k), x, y));
    if (lk >= 0) { this.tapLantern(lk); return; }
    // 겹치면 작은 소품이 먼저 (포롱 → 설정 → 악보 → 나머지)
    const order: CabinSpot[] = ['porong', 'settings', 'score', 'lanterns', 'window', 'shelf'];
    const k = order.find((s) => { const r = this.spotRect(s); return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h; });
    if (k) this.tapSpot(k);
  }

  private tapSpot(k: CabinSpot) {
    this.spotPressed = { spot: k, at: this.time };
    this.tourStart = -1;
    this.audio.uiTap();
    switch (k) {
      case 'score':
        this.scoreOpen = true; this.scoreOpenAt = this.time;
        // 프롤로그: 처음 펼치면 라엔이 남긴 첫 장
        this.scorePage = this.save.journey.slot === 'prologue' ? 'dedication' : 'notes';
        this.scorePageAt = this.time;
        this.scoreChapter = this.currentChapter();
        break;
      case 'settings': this.hintBtn.pressAt = this.time; this.settings.open(); break;
      case 'lanterns': this.lanternOpen = true; this.lanternOpenAt = this.time; break;
      case 'window': this.transition(() => this.enterVoyage(), 1.0); break;
      case 'shelf':
        if (this.save.permanent.letters.length) { this.memoryOpen = true; this.memoryOpenAt = this.time; this.memoryPage = this.save.permanent.letters.length - 1; }
        else this.say(t('cabin.shelfSay'));
        break;
      case 'porong': {
        this.cabinPorong.joy(this.time);
        const lines: StringKey[] = ['cabin.porong1', 'cabin.porong2', 'cabin.porong3'];
        this.say(t(lines[Math.floor(this.time * 7) % 3]));
        break;
      }
    }
  }

  private say(s: string) { this.caption = { text: s, at: this.time, dur: 4.5 }; }

  private playSlot(id: string) {
    this.audio.uiTap();
    this.transition(() => {
      // 다시 풀기: 처음 배치에서
      if (this.save.journey.solved[id]) this.save = { ...this.save, journey: { ...this.save.journey, puzzleId: null, current: null } };
      this.openPuzzle(id);
    }, 1.0);
  }

  // ---------- 그리기 ----------

  private frame(ts: number) {
    const sec = ts / 1000;
    const dt = this.lastFrame ? Math.min(0.1, sec - this.lastFrame) : 0.016;
    this.lastFrame = sec;
    this.time += dt;
    if (this.pendingSwap && this.time >= this.pendingSwap.at && assetStage() >= this.pendingSwap.need) {
      const s = this.pendingSwap; this.pendingSwap = null; s.fn(); this.layoutA11y();
    }
    this.view?.update(this.time, dt);
    if (this.view && this.scene === 'puzzle') {
      // 새가 들려주는 선율 (종방울꽃이 차례로 울린다). 한참 손을 놓고 있으면 한 번 더 들려준다
      for (const d of this.view.popDemo(this.time)) this.audio.bellNote(d);
      if (this.view.def.song.length && !this.view.solved && !this.view.demoing && this.time - this.lastInput > 14 && this.time - this.demoAt > 24) {
        this.demoAt = this.time;
        this.view.startDemo(this.time);
      }
    }
    if (this.scene === 'opening' && !this.pendingSwap) {
      const o = this.opening.update(this.time);
      if (o.cue) this.audio.sparkle(o.cue as 'star' | 'lantern' | 'title');
      const r = Math.round(this.opening.richness(this.time) * 20) / 20;
      if (r !== this.openingRich) { this.openingRich = r; this.audio.setRichness(r); }
      if (o.done) this.finishOpening();
    }
    this.porong.update(this.time);
    this.audio.setLivePhrase(this.livePhrase());
    this.updateCompletion();
    this.draw();
    requestAnimationFrame((t2) => this.frame(t2));
  }

  private draw() {
    const ctx = this.ctx, L = this.L;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    if (this.scene === 'title') this.drawTitle();
    else if (this.scene === 'opening') {
      this.opening.draw(this.ctx, this.L.w, this.L.h, this.dpr, this.time, this.reduce, this.L.botY + this.L.botH * 0.22);
      this.sceneHits = [{ rect: this.opening.skipRect(this.L.w, this.L.h), act: () => this.finishOpening(), label: t('opening.skip') }];
    }
    else if (this.scene === 'cabin') this.drawCabin();
    else if (this.scene === 'story' || this.scene === 'ending') this.drawStory();
    else if (this.scene === 'voyage') this.drawVoyage();
    else if (this.scene === 'fork') this.drawFork();
    else if (this.scene === 'soon') this.drawSoon();
    else this.drawPuzzle();
    const a = this.fadeAlpha();
    if (a > 0.001) { ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); ctx.fillStyle = `rgba(10,14,22,${a})`; ctx.fillRect(0, 0, L.w, L.h); }
    // 다음 장면 그림을 아직 받는 중: 어두운 채로 금빛 실 하나가 천천히 오간다
    const ps = this.pendingSwap;
    if (ps && this.time > ps.at + 0.3 && assetStage() < ps.need) {
      const w = L.w * 0.4, x0 = L.w / 2 - w / 2, y = L.botY + L.botH * 0.55;
      const u = this.reduce ? 0.5 : 0.5 + 0.5 * Math.sin(this.time * 1.2);
      ctx.fillStyle = 'rgba(246,236,214,0.12)'; ctx.fillRect(x0, y, w, 2);
      ctx.fillStyle = 'rgba(240,206,140,0.75)'; ctx.fillRect(x0 + (w - w * 0.25) * u, y, w * 0.25, 2);
    }
  }

  private drawTitle() {
    const ctx = this.ctx, L = this.L, now = this.time;
    this.backdrop.setRegion(TITLE_REGION);
    this.backdrop.prepare(L.w, L.h, this.dpr);
    this.backdrop.draw(ctx, this.dpr, now, this.reduce, 0);
    // 글이 잘 보이게 위쪽을 살짝 가라앉힌다
    const g = ctx.createLinearGradient(0, 0, 0, L.h * 0.45);
    g.addColorStop(0, 'rgba(10,14,26,0.55)'); g.addColorStop(1, 'rgba(10,14,26,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, L.w, L.h * 0.45);
    this.backdrop.vignette(ctx, L.botY);
    // 제목 로고: 영어 제목 + 한글 부제
    drawLogo(ctx, t('titleEn'), t('title'), L.w / 2, L.topY + L.topH * 0.72, L.w, 1);
    if (assetStage() >= 1) {
      const pulse = 0.5 + 0.4 * (0.5 + 0.5 * Math.sin(now * 1.4));
      text(ctx, t('touchToStart'), L.w / 2, L.botY + L.botH * 0.55, Math.round(Math.min(L.w * 0.045, 18)),
        `rgba(246,236,214,${this.titleTapped ? 0.25 : pulse})`);
    } else {
      // 그림을 불러오는 동안: 가는 금빛 실 한 줄
      const w = L.w * 0.4;
      ctx.fillStyle = 'rgba(246,236,214,0.15)'; ctx.fillRect(L.w / 2 - w / 2, L.botY + L.botH * 0.55, w, 2);
      ctx.fillStyle = 'rgba(240,206,140,0.8)'; ctx.fillRect(L.w / 2 - w / 2, L.botY + L.botH * 0.55, w * this.loaded, 2);
    }
  }

  private drawPuzzle() {
    const ctx = this.ctx, L = this.L, now = this.time, v = this.view!;
    const R = this.region, c = this.completion;
    const awaken = c && c.melodyStarted ? ease(clamp01((now - v.bloomStart) / 2.5)) : 0;
    this.backdrop.prepare(L.w, L.h, this.dpr);
    this.backdrop.draw(ctx, this.dpr, now, this.reduce, awaken);
    this.backdrop.vignette(ctx, L.botY);

    // 장·퍼즐 이름: 잠깐 보였다가 사라진다 (상단 풍경 위, 버튼 없음)
    const na = clamp01((now - this.nameShownAt) / 0.8) * clamp01(1 - (now - this.nameShownAt - 4) / 1.5);
    if (na > 0) {
      drawTitleCard(ctx, R.name, v.def.name, L.w / 2, L.topY + L.topH * 0.62, L.w, na, R.light);
    }

    const b = L.board;
    drawBoardBed(ctx, b.x + b.cell, b.y + b.cell, v.def.size, b.cell, this.dpr, R);
    v.draw(ctx, b, now, this.reduce, R, this.dpr);

    // 포롱 (막힌 신호가 있으면 살짝 빛난다)
    if (this.helpGlow && !this.porong.pointing) {
      const p = this.porong.home;
      drawFlicker(ctx, p.x, p.y, p.s * 1.1, now, 1, R.light, 1.6);
    }
    this.porong.draw(ctx, now, { idle: now - this.lastInput, reduce: this.reduce, light: R.light, core: R.lightCore });
    this.backdrop.drawNear(ctx, now, this.reduce);

    this.drawBottomUI();

    // 음표가 된 빛이 악보로 흘러간다
    if (c && now >= c.moteAt && !c.saved) {
      const p = ease(clamp01((now - c.moteAt) / c.moteDur));
      const tc = v.def.cells[v.targetCell()];
      const sx = b.x + (tc.c + 1.5) * b.cell, sy = b.y + (tc.r + 1.5) * b.cell;
      const [nx, ny] = this.notePos(this.slotsOf(v.def.chapter).indexOf(v.def.id));
      const x = sx + (nx - sx) * p;
      const y = sy + (ny - sy) * p - Math.sin(p * Math.PI) * b.cell * 1.2;
      drawMote(ctx, x, y, 18, 0.95, R.light, R.lightCore);
      // 꼬리
      for (let k = 1; k <= 5; k++) {
        const q = Math.max(0, p - k * 0.035);
        drawMote(ctx, sx + (nx - sx) * q, sy + (ny - sy) * q - Math.sin(q * Math.PI) * b.cell * 1.2, 10 - k, 0.5 - k * 0.08, R.light, R.lightCore);
      }
    }
  }

  /** 악보 띠 위 k번째 음표 자리 */
  private notePos(k: number): [number, number] {
    const s = this.L.strip;
    const ch = this.view?.def.chapter ?? 'ch1';
    const n = this.slotsOf(ch).length || 6;
    const x = s.x + s.w * (0.17 + (0.66 * (k + 0.5)) / n);
    const y = s.y + s.h * (0.56 - ((degreesOf(ch)[k] ?? 6) - 6.5) * 0.08);
    return [x, y];
  }

  private drawBottomUI() {
    const ctx = this.ctx, L = this.L, now = this.time, R = this.region;
    const v = this.view;
    const s = L.strip;
    drawParchment(ctx, s.x, s.y, s.w, s.h);
    // 다섯 줄 악보를 먹으로 옅게
    ctx.save();
    ctx.strokeStyle = 'rgba(96,72,44,0.32)'; ctx.lineWidth = 0.8;
    for (let k = 0; k < 5; k++) {
      const y = s.y + s.h * (0.3 + k * 0.11);
      ctx.beginPath(); ctx.moveTo(s.x + s.w * 0.12, y);
      ctx.bezierCurveTo(s.x + s.w * 0.4, y - 1.5, s.x + s.w * 0.6, y + 1.5, s.x + s.w * 0.88, y); ctx.stroke();
    }
    ctx.restore();
    const r = Math.max(4, s.h * 0.075);
    const ch = v?.def.chapter ?? 'ch1';
    // 지금까지의 선율: 빛이 닿은 데까지가 악보 띠 위에 음표로 자란다 (소리를 꺼도 선율이 보이게).
    // 아직 빛이 없을 때와 완성 뒤 음표가 악보 빈칸으로 들어갈 때는 장의 음표들이 보인다.
    const phrase = v && this.scene === 'puzzle' ? v.phrase() : [];
    if (v && this.phraseFor !== v.def.id) { this.phraseFor = v.def.id; this.phraseBorn.clear(); }
    const wantSlots = !v || phrase.length === 0 || (this.completion?.saved ?? false) ? 1 : 0;
    this.slotMix = this.reduce ? wantSlots : this.slotMix + (wantSlots - this.slotMix) * 0.07;
    if (this.slotMix < 0.995 && v) {
      const pa = 1 - this.slotMix;
      const total = Math.max(14, phrase.reduce((acc, n) => acc + Math.min(2, n.beats), 0));
      let cum = 0;
      const pts: [number, number, number, MelodyNote][] = [];
      const alive = new Set<number>();
      for (const n of phrase) {
        const x = s.x + s.w * (0.17 + (0.66 * (cum + Math.min(2, n.beats) / 2)) / total);
        const y = s.y + s.h * (0.66 - (Math.max(0, Math.min(10, n.degree)) - 2) * 0.052);
        cum += Math.min(2, n.beats);
        if (!this.phraseBorn.has(n.cell)) this.phraseBorn.set(n.cell, now);
        alive.add(n.cell);
        pts.push([x, y, clamp01((now - this.phraseBorn.get(n.cell)!) / 0.35), n]);
      }
      for (const c of [...this.phraseBorn.keys()]) if (!alive.has(c)) this.phraseBorn.delete(c);
      // 음표를 잇는 빛의 실 (선율의 흐름)
      if (pts.length > 1) {
        ctx.save();
        ctx.strokeStyle = rgba(R.light, 0.45 * pa); ctx.lineWidth = 1.2; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
        for (let k = 1; k < pts.length; k++) {
          const [x0, y0] = pts[k - 1], [x1, y1, a1] = pts[k];
          const mx = (x0 + x1) / 2;
          ctx.bezierCurveTo(mx, y0, mx, y1, x0 + (x1 - x0) * Math.max(0.05, a1), y0 + (y1 - y0) * Math.max(0.05, a1));
        }
        ctx.stroke(); ctx.restore();
      }
      const nr = r * 0.8;
      for (const [x, y, a, n] of pts) {
        ctx.save(); ctx.globalAlpha = pa;
        // 완성 선율이 연주될 때 그 음표가 차례로 살짝 떠오르며 빛난다
        const hl = ease(clamp01(1 - (now - v.highlightTime(n.cell)) / 0.6));
        if (hl > 0) drawFlicker(ctx, x, y, nr * 3.4, now, n.cell, R.light, 1 + hl * 1.5);
        drawInkNote(ctx, x, y - (this.reduce ? 0 : nr * 0.9 * hl), nr * (1 + 0.3 * hl), a, false, R.light, this.reduce ? 0 : now);
        ctx.restore();
      }
    }
    ctx.save(); ctx.globalAlpha = this.slotMix;
    this.slotsOf(ch).forEach((id, k) => {
      const [x, y] = this.notePos(k);
      const at = this.slotFill.get(id);
      const filled = at === undefined ? 0 : clamp01((now - at) / 0.8);
      drawInkNote(ctx, x, y, r, filled, restsOf(ch).includes(id), R.light, this.reduce ? 0 : now);
      if (this.save.journey.solved[id]?.bonus) drawNoteFlower(ctx, x, y, r, filled);
      // 지금 걷는 자리: 아주 옅은 빛
      if (v && id === v.def.id && filled === 0) {
        const a = 0.35 + 0.2 * Math.sin(now * 2);
        ctx.fillStyle = rgba(R.light, a * 0.5);
        ctx.beginPath(); ctx.arc(x, y, r * 1.6, 0, Math.PI * 2); ctx.fill();
      }
    });
    ctx.restore();
    this.drawIconButton(this.menuBtn, 'ui/glyph_menu.png', t('menu.cabin'));
    this.drawIconButton(this.hintBtn, 'ui/pressed_flower.png', t('menu.hint'), this.helpGlow);
  }

  private drawIconButton(btn: Btn, name: string, label: string, glow = false) {
    const ctx = this.ctx, now = this.time;
    const press = clamp01(1 - (now - btn.pressAt) / 0.25);
    const sc = 1 - press * 0.08;
    if (glow) drawFlicker(ctx, btn.x, btn.y, btn.r * 1.6, now, 3, this.region.light, 1.4);
    ctx.save();
    ctx.shadowColor = 'rgba(4,8,12,0.6)'; ctx.shadowBlur = 8; ctx.shadowOffsetY = 2;
    sprite(ctx, name, btn.x, btn.y, btn.r * 2.1 * sc);
    ctx.restore();
    text(ctx, label, btn.x, btn.y + btn.r + 12, 12, 'rgba(240,232,214,0.82)');
  }

  private drawCabin() {
    const ctx = this.ctx, L = this.L, now = this.time;
    const t0 = this.reduce ? 0 : now;
    const back = this.cabinBack;
    back.prepare(L.w, L.h, this.dpr);
    back.draw(ctx, this.dpr, now, this.reduce, 0);
    const at = (x: number, y: number) => back.at(x / CABIN.W, y / CABIN.H);
    const scale = back.at(1, 0)[0] - back.at(0, 0)[0];

    // 창밖 별빛 강의 물결
    {
      const [x0, y0, x1, y1] = CABIN.river;
      const [ax, ay] = at(x0, y0), [bx, by] = at(x1, y1);
      drawWaterShimmer(ctx, ax, ay, bx - ax, by - ay, t0, 7);
      // 엔딩 네 개를 모두 보면 창밖에 새 물길이 나타난다
      if (this.encoreOpen()) {
        for (let k = 0; k < 9; k++) {
          const u = this.reduce ? k / 9 : (t0 * 0.05 + k / 9) % 1;
          const x = ax + (bx - ax) * u, y = ay + (by - ay) * (0.55 + 0.25 * Math.sin(u * Math.PI * 2 + 1));
          drawMote(ctx, x, y, scale * 0.012, 0.8 * Math.sin(Math.PI * u), [255, 214, 150], [255, 246, 226]);
        }
      }
    }
    // 등불 걸이: 아직 등불이 없는 빈 고리. 감상 중에는 작은 빛이 고리마다 내려앉고 방이 따뜻해진다
    const listen = this.listening ? ease(clamp01((now - this.listenAt) / 1.2)) : 1 - ease(clamp01((now - this.listenAt) / 1.2));
    // 선율 맥박을 부드럽게 따라간다 (급한 깜빡임 없이)
    this.lanternGlow += (this.audio.melodyPulse() - this.lanternGlow) * 0.06;
    if (listen > 0.01) {
      CABIN.hooks.forEach(([x, y], k) => {
        const [px, py] = at(x, y);
        drawMote(ctx, px, py + Math.sin(t0 * 0.8 + k) * 2, scale * 0.03, 0.85 * listen, [255, 214, 150], [255, 244, 220]);
      });
      const [lx, ly] = at(512, 1000);
      const g = ctx.createRadialGradient(lx, ly, 0, lx, ly, scale * 0.9);
      g.addColorStop(0, `rgba(255,200,130,${0.14 * listen})`); g.addColorStop(1, 'rgba(255,200,130,0)');
      ctx.save(); ctx.globalCompositeOperation = 'soft-light'; ctx.fillStyle = g; ctx.fillRect(0, 0, L.w, L.h); ctx.restore();
    }
    // 모은 등불은 빈 고리에 하나씩 걸린다 (영구 보존)
    this.save.permanent.lanterns.forEach((id, k) => {
      const hook = CABIN.hooks[k];
      if (!hook) return;
      const [hx, hy] = at(hook[0], hook[1] - 18);
      const w = scale * 0.085;
      // 숨 쉬는 등불: 고른 등불의 빛이 선율이 울릴 때마다 천천히 부풀었다 가라앉는다 (움직임 줄이기면 은은하게 고정)
      const mine = this.listenLantern === k;
      const lv = this.listenLantern >= 0 && !mine ? listen * 0.3 : listen;
      const pulse = mine ? (this.reduce ? 0.35 : this.lanternGlow) : 0;
      const others = this.listenLantern >= 0 && !mine ? 1 - 0.35 * listen : 1;
      drawFlicker(ctx, hx, hy + w * 0.95, w * (1.1 + lv * 0.5 + (mine ? 0.5 * listen : 0) + pulse * 0.9), t0, k * 1.7, [255, 214, 150], (1 + lv * 0.8 + (mine ? 0.6 * listen : 0) + pulse * 1.2) * others);
      hangLantern(ctx, `lanterns/${id}.png`, hx, hy, w, t0, k);
      if (mine) {
        // 등불 속 빛: 선율에 맞춰 천천히 차오른다 (부드러운 덧빛, 섬광 없이)
        const cy = hy + w * 0.95, rr = w * (1.3 + pulse * 0.5);
        const gg = ctx.createRadialGradient(hx, cy, 0, hx, cy, rr);
        gg.addColorStop(0, `rgba(255,232,180,${(0.28 + 0.3 * pulse) * listen})`);
        gg.addColorStop(1, 'rgba(255,214,150,0)');
        ctx.save(); ctx.globalCompositeOperation = 'screen'; ctx.fillStyle = gg;
        ctx.beginPath(); ctx.arc(hx, cy, rr, 0, Math.PI * 2); ctx.fill(); ctx.restore();
      }
    });
    {
      const [px, py] = at(...CABIN.tableLantern);
      drawFlicker(ctx, px, py, scale * 0.16, t0, 9, [255, 210, 140], 1 + listen * 0.5);
    }
    // 포롱: 탁자 오른쪽에서 숨쉬고 눈을 깜빡인다 (오두막 그림에는 포롱이 없다)
    {
      const P = CABIN.porong;
      const [px, feet] = at(P.x, P.feet);
      const s = scale * (P.w / CABIN.W);
      this.cabinPorong.place(px, feet - s / 2, s);
      this.cabinPorong.update(now);
      this.cabinPorong.draw(ctx, now, { idle: now - this.lastInput, reduce: this.reduce, light: [240, 200, 140], core: [255, 240, 210] });
    }
    // 설정: 오른쪽 아래 나뭇잎 버튼
    this.drawIconButton(this.hintBtn, 'ui/leaf_settings.png', t('cabin.settings'));
    // 따뜻한 먼지 빛
    for (let k = 0; k < (this.reduce ? 4 : 12); k++) {
      const x = ((k * 97.3 + t0 * (3 + (k % 3))) % L.w);
      const y = L.h * (0.15 + ((k * 0.137) % 0.6)) + Math.sin(t0 * 0.4 + k) * 12;
      const a = 0.25 * Math.max(0, Math.sin(t0 * 0.3 + k * 1.3));
      drawMote(ctx, x, y, 5, a, [255, 220, 170], [255, 244, 220]);
    }

    // 소품 이름: 처음 왔을 때(그리고 설정에서 늘 보기로 했을 때)
    const tourStep = this.tourStart >= 0 ? Math.floor((now - this.tourStart) / 1.4) : -1;
    if (tourStep >= TOUR.length + 2) this.tourStart = -1;
    const labelA = this.save.settings.alwaysShowLabels ? 0.85 : clamp01(1 - (now - this.cabinEnteredAt - 7) / 1.5) * 0.85;
    (Object.keys(SPOT_LABEL) as CabinSpot[]).forEach((k) => {
      const lab = SPOT_LABEL[k];
      if (!lab) return;
      const r = this.spotRect(k);
      const ti = TOUR.indexOf(k);
      const tourA = tourStep >= 0 && ti >= 0 ? (tourStep === ti ? 1 : tourStep > ti ? 0.85 : 0) : -1;
      const a = tourA >= 0 ? tourA : labelA;
      const pr = this.spotPressed?.spot === k ? clamp01(1 - (now - this.spotPressed.at) / 0.3) : 0;
      if (tourStep === ti || pr > 0) {
        // 포롱의 빛이 소품 앞에 머문다
        const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
        drawFlicker(ctx, cx, cy, Math.max(r.w, r.h) * 0.6, now, k.length, [255, 226, 170], 1.2 + pr);
        if (tourStep === ti) drawMote(ctx, cx + Math.sin(now * 2) * 8, cy - r.h * 0.2 + Math.cos(now * 1.6) * 5, 14, 0.9, [233, 200, 120], [255, 244, 214]);
      }
      if (a > 0.01 && k !== 'settings') {
        const lx = r.x + r.w / 2, ly = Math.min(r.y + r.h + 4, L.h - L.safeBottom - 14);
        ctx.save();
        ctx.font = `14px ${SERIF}`;
        const tw = ctx.measureText(t(lab)).width + 18;
        ctx.fillStyle = `rgba(36,28,22,${0.55 * a})`;
        ctx.beginPath(); ctx.roundRect(lx - tw / 2, ly - 11, tw, 22, 11); ctx.fill();
        ctx.restore();
        text(ctx, t(lab), lx, ly, 14, `rgba(250,238,214,${a})`, { shadow: 0 });
      }
    });

    // 짧은 말 (포롱의 마음, 글자 최소)
    const cap = this.caption;
    if (cap) {
      const a = clamp01((now - cap.at) / 0.5) * clamp01(1 - (now - cap.at - cap.dur) / 0.8);
      if (now > cap.at + cap.dur + 0.8) this.caption = null;
      else if (a > 0) this.drawCaption(cap.text, L.topY + L.topH * 0.08 + 28, a);
    }
    if (this.scoreOpen) this.drawScoreBook();
    if (this.lanternOpen) this.drawLanternPanel();
    if (this.memoryOpen) this.drawMemoryBook();
    if (this.sleep) this.drawSleep();
  }

  // ---------- 등불: 음악 감상 · 잠들기 (기획서 8-3, 9) ----------

  private drawLanternPanel() {
    const ctx = this.ctx, L = this.L, now = this.time;
    const a = ease(clamp01((now - this.lanternOpenAt) / 0.3));
    ctx.fillStyle = `rgba(10,10,16,${0.4 * a})`; ctx.fillRect(0, 0, L.w, L.h);
    const pw = Math.min(L.w * 0.92, 420), ph = 300;
    const r: Rect = { x: (L.w - pw) / 2, y: L.h - L.safeBottom - ph - 14 + (1 - a) * 20, w: pw, h: ph };
    drawPaperPanel(ctx, r, a);
    this.lanternHits = [];
    inkText(ctx, t('lantern.title'), L.w / 2, r.y + 30, 18, a, true);
    const listenBtn: Rect = { x: r.x + 16, y: r.y + 56, w: pw - 32, h: 52 };
    drawButton(ctx, listenBtn, this.listening ? t('lantern.listenStop') : t('lantern.listen'), this.listening ? 'chosen' : 'plain', a);
    this.lanternHits.push({ rect: listenBtn, act: () => this.toggleListening() });
    inkText(ctx, t('lantern.sleep'), L.w / 2, r.y + 132, 14, a);
    const gap = 6, bw = (pw - 32 - gap * 4) / 5;
    SLEEP_CHOICES.forEach((c, k) => {
      const b: Rect = { x: r.x + 16 + k * (bw + gap), y: r.y + 152, w: bw, h: 52 };
      drawButton(ctx, b, t(c.key), 'plain', a);
      this.lanternHits.push({ rect: b, act: () => this.startSleep(c.min) });
    });
    const close: Rect = { x: r.x + 16, y: r.y + ph - 72, w: pw - 32, h: 52 };
    drawButton(ctx, close, t('lantern.close'), 'primary', a);
    this.lanternHits.push({ rect: close, act: () => { this.audio.uiTap(); this.lanternOpen = false; } });
  }

  private toggleListening() {
    this.audio.uiTap();
    this.listening = !this.listening;
    this.listenLantern = -1;
    this.listenAt = this.time;
    this.audio.setRichness(this.listening ? 1 : 0.35);
    // 등불 감상: 이번 여행에서 지나온 지역의 곡을 차례로 (없으면 이끼숲)
    if (this.listening) {
      const regions = [...new Set(this.traveledChapters().map((ch) => journey.chapters[ch]?.region).filter((r): r is string => !!r))];
      this.audio.setPlaylist(regions.length ? regions : ['forest']);
    } else this.audio.setSong('cabin');
    this.lanternOpen = false;
    this.say(this.listening ? t('cabin.lanternsOn') : t('cabin.lanternsOff'));
  }

  /** 걸린 등불 k의 자리 (탭 영역, 48px 이상) */
  private lanternRect(k: number): Rect {
    const back = this.cabinBack;
    const scale = back.at(1, 0)[0] - back.at(0, 0)[0];
    const [hx, hy] = back.at(CABIN.hooks[k][0] / CABIN.W, (CABIN.hooks[k][1] - 18) / CABIN.H);
    const w = Math.max(48, scale * 0.085 * 1.5), h = Math.max(56, scale * 0.085 * 2.2);
    return { x: hx - w / 2, y: hy - 6, w, h };
  }

  /** 등불 하나를 누르면 그 지역의 곡이 흐른다. 같은 등불을 다시 누르면 오두막 곡으로 */
  private tapLantern(k: number) {
    this.audio.uiTap();
    this.spotPressed = { spot: 'lanterns', at: this.time };
    this.tourStart = -1;
    if (this.listening && this.listenLantern === k) {
      this.listening = false; this.listenLantern = -1; this.listenAt = this.time;
      this.audio.setRichness(0.35); this.audio.setSong('cabin');
      this.say(t('cabin.lanternsOff'));
      return;
    }
    const id = this.save.permanent.lanterns[k];
    const ch = Object.keys(journey.chapters).find((c) => journey.chapters[c].lantern === id);
    const region = ch ? journey.chapters[ch].region : undefined;
    if (!this.listening) this.listenAt = this.time;
    this.listening = true; this.listenLantern = k;
    this.audio.setRichness(1);
    this.audio.setSong(region ?? 'forest');
    this.say(`${ch ? chapterName(ch) : ''}${t('lantern.playSay')}`);
  }

  private startSleep(minutes: number) {
    this.audio.uiTap();
    this.lanternOpen = false;
    this.caption = null;
    this.sleep = { start: this.time, total: minutes * 60 };
    this.persist();
  }

  private wake() {
    this.sleep = null;
    this.audio.setSleep(0);
    this.lastInput = this.time;
  }

  /** 잠들기: 달이 기울고 남은 시간이 보인다. 악기가 하나씩 빠지고 화면이 어두워진 뒤 자연음만 남는다 */
  private drawSleep() {
    const ctx = this.ctx, L = this.L, now = this.time, sl = this.sleep!;
    const el = now - sl.start;
    const endless = !isFinite(sl.total);
    // 제한 없음: 음악을 조금 덜어낸 채로 계속, 화면은 반쯤만 어둡게
    const p = endless ? Math.min(0.3, el / 120) : clamp01(el / sl.total);
    this.audio.setSleep(p);
    const enter = ease(clamp01(el / 1.5));
    const dark = enter * (endless ? 0.35 + 0.2 * clamp01(el / 120) : 0.3 + 0.6 * ease(p));
    ctx.fillStyle = `rgba(6,8,14,${dark})`; ctx.fillRect(0, 0, L.w, L.h);
    const my = L.topY + L.topH * 0.45;
    drawWaningMoon(ctx, L.w / 2, my, Math.min(L.w * 0.07, 30), endless ? 0.15 : p, enter * (1 - 0.5 * p));
    const left = endless ? t('sleep.endless') : `${Math.max(1, Math.ceil((sl.total - el) / 60))}${t('sleep.left')}`;
    hintText(ctx, left, L.w / 2, my + Math.min(L.w * 0.07, 30) + 24, enter * (1 - 0.6 * p), 14);
    hintText(ctx, t('sleep.wake'), L.w / 2, L.botY + L.botH * 0.5, enter * clamp01(1 - (el - 5) / 1.5), 13);
  }

  // ---------- 기억의 책 (책장): 모은 편지와 그림책 장면 ----------

  private drawMemoryBook() {
    const ctx = this.ctx, L = this.L, now = this.time;
    const a = ease(clamp01((now - this.memoryOpenAt) / 0.3));
    ctx.fillStyle = `rgba(10,10,16,${0.5 * a})`; ctx.fillRect(0, 0, L.w, L.h);
    const pw = Math.min(L.w * 0.92, 420), ph = Math.min(L.h * 0.8, 660);
    const r: Rect = { x: (L.w - pw) / 2, y: (L.h - ph) / 2 + (1 - a) * 16, w: pw, h: ph };
    drawPaperPanel(ctx, r, a);
    inkText(ctx, t('memory.title'), L.w / 2, r.y + 30, 18, a, true);
    const list = this.save.permanent.letters;
    const ch = list[Math.min(this.memoryPage, list.length - 1)] ?? 'ch1';
    const st = STORY[ch] ?? STORY.ch1;
    // 그림책 장면 (가운데를 잘라 액자처럼) + 편지
    const fw = pw - 48, fh = Math.min(ph * 0.4, fw * 0.8);
    const fx = r.x + 24, fy = r.y + 56;
    ctx.save(); ctx.globalAlpha = a;
    ctx.beginPath(); ctx.roundRect(fx, fy, fw, fh, 10); ctx.clip();
    this.drawChapterScene(ch, { x: fx, y: fy, w: fw, h: fh }, hasPicture(st) ? 0.52 : (st.feet ?? 0.7) - 0.11);
    ctx.restore();
    inkText(ctx, `${sceneName(ch)} · ${t(st.caption)}`, L.w / 2, fy + fh + 20, 13, a * 0.8);
    const font = `15px ${SERIF}`;
    const lines = wrapLines(ctx, t(`letter.${ch}` as StringKey), font, pw * 0.78);
    lines.forEach((l, k) => inkText(ctx, l, L.w / 2, fy + fh + 56 + k * 26, 15, a));
    ctx.save(); ctx.font = `14px ${SERIF}`; ctx.textAlign = 'right'; ctx.fillStyle = `rgba(74,54,32,${0.75 * a})`;
    ctx.fillText(t('letter.sign'), r.x + pw - 34, fy + fh + 64 + lines.length * 26); ctx.restore();
    this.memoryHits = [];
    if (st.reunion) {
      // 여행 악보집: 엔딩 그림을 만지면 그 엔딩 곡이 다시 흐른다
      inkText(ctx, t('memory.listen'), L.w / 2, fy + fh - 14, 12, a * 0.7);
      this.memoryHits.push({ rect: { x: fx, y: fy, w: fw, h: fh }, act: () => { this.audio.uiTap(); this.audio.playEnding(ch); } });
    }
    const by = r.y + ph - 70;
    const close = () => { this.audio.uiTap(); this.memoryOpen = false; };
    if (list.length > 1) {
      const bw = (pw - 44) / 2;
      const next: Rect = { x: r.x + 16, y: by, w: bw, h: 52 }, shut: Rect = { x: r.x + 28 + bw, y: by, w: bw, h: 52 };
      drawButton(ctx, next, t('memory.next'), 'plain', a);
      drawButton(ctx, shut, t('memory.close'), 'primary', a);
      this.memoryHits.push({ rect: next, act: () => { this.audio.uiTap(); this.memoryPage = (this.memoryPage + 1) % list.length; this.memoryOpenAt = this.time - 0.15; } });
      this.memoryHits.push({ rect: shut, act: close });
    } else {
      const shut: Rect = { x: r.x + 16, y: by, w: pw - 32, h: 52 };
      drawButton(ctx, shut, t('memory.close'), 'primary', a);
      this.memoryHits.push({ rect: shut, act: close });
    }
  }

  /**
   * 장 끝 그림책 장면을 r 안에 그린다. focusY: 그림의 어느 높이를 가운데에 둘지 (0~1).
   * 2장은 지역 그림 위에 라엔의 잔상(빛에 물든 반투명)과 물에 비친 모습, 포롱을 겹친다.
   */
  private drawChapterScene(ch: string, r: Rect, focusY: number, full = false) {
    const ctx = this.ctx, now = this.reduce ? 0 : this.time;
    const st = STORY[ch] ?? STORY.ch1;
    const im = img((hasPicture(st) ? st.picture : st.bg) ?? '');
    if (!im) { ctx.fillStyle = '#1a2030'; ctx.fillRect(r.x, r.y, r.w, r.h); return; }
    const sc = Math.max(r.w / im.naturalWidth, r.h / im.naturalHeight) * (full ? st.zoom ?? 1 : 1);
    const dw = im.naturalWidth * sc, dh = im.naturalHeight * sc;
    const ox = r.x + (r.w - dw) / 2 + (0.5 - (st.rx ?? 0.5)) * (dw - r.w);
    const oy = Math.min(r.y, Math.max(r.y + r.h - dh, r.y + r.h / 2 - focusY * dh));
    ctx.drawImage(im, ox, oy, dw, dh);
    if (hasPicture(st)) return;
    const at = (fx: number, fy: number): [number, number] => [ox + fx * dw, oy + fy * dh];
    const tint = st.tint!;
    const [rx, feet] = at(st.rx ?? 0.4, st.feet!);
    const rh = dw * 0.62 * (st.scale ?? 1), rw = rh * (512 / 768);
    if (st.runes) {
      // 작업실 벽: 라엔이 남긴 문양이 둥글게 차례로 빛나며 '휴식의 계절' 그림을 감싼다
      const cy = feet - rh * 0.52, R = rh * 0.66;
      const halo = ctx.createRadialGradient(rx, cy, 0, rx, cy, R * 1.25);
      halo.addColorStop(0, rgba(tint, 0.32)); halo.addColorStop(1, rgba(tint, 0));
      ctx.fillStyle = halo; ctx.fillRect(rx - R * 1.3, cy - R * 1.3, R * 2.6, R * 2.6);
      ctx.save(); ctx.strokeStyle = rgba([240, 234, 255], 0.35); ctx.lineWidth = Math.max(1, R * 0.015);
      ctx.beginPath(); ctx.arc(rx, cy, R, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
      for (let k = 0; k < 9; k++) {
        const ang = -Math.PI / 2 + (k * Math.PI * 2) / 9;
        const glowK = this.reduce ? 0.85 : 0.55 + 0.35 * Math.sin(now * 0.9 - k * 0.7);
        drawRune(ctx, rx + Math.cos(ang) * R, cy + Math.sin(ang) * R, R * 0.07, k, [244, 238, 255], glowK);
      }
    }
    const breathe = Math.sin(now * 0.8) * 0.04;
    const el = full ? this.time - this.storyAt + (this.scene === 'ending' && this.storyStep === 1 ? 99 : 0) : 99;
    if (st.cabin) {
      // 앙코르: 오두막에 걸린 여섯 등불이 하나씩 모두 빛난다
      CABIN.hooks.forEach(([hx, hy], k) => {
        const [x, y] = at(hx / CABIN.W, (hy - 18) / CABIN.H);
        const lw = dw * 0.085, on = this.reduce ? 1 : ease(clamp01((el - 0.8 - k * 0.7) / 1.2));
        drawFlicker(ctx, x, y + lw * 0.95, lw * (1.2 + 0.8 * on), now, k * 1.7, [255, 214, 150], 1 + on);
        hangLantern(ctx, `lanterns/${journey.lanterns[k]}.png`, x, y, lw, now, k);
      });
      const warm = ctx.createRadialGradient(rx, feet - rh * 0.6, 0, rx, feet - rh * 0.6, dw * 0.8);
      warm.addColorStop(0, rgba(tint, 0.22)); warm.addColorStop(1, rgba(tint, 0));
      ctx.fillStyle = warm; ctx.fillRect(r.x, r.y, r.w, r.h);
    }
    if (st.reunion) {
      // 재회: 라엔은 더는 잔상이 아니다. 따뜻한 빛 속에 또렷하게 서 있다
      const glow = ctx.createRadialGradient(rx, feet - rh * 0.5, 0, rx, feet - rh * 0.5, rh * 0.75);
      glow.addColorStop(0, rgba(tint, 0.34)); glow.addColorStop(1, rgba(tint, 0));
      ctx.fillStyle = glow; ctx.fillRect(rx - rh, feet - rh * 1.25, rh * 2, rh * 1.5);
      const raen = img('characters/raen.png');
      if (raen) {
        ctx.save(); ctx.globalAlpha = full ? ease(clamp01(el / 1.6)) : 1;
        ctx.drawImage(raen, rx - rw / 2, feet - rh * (1 + breathe * 0.05), rw, rh);
        ctx.restore();
      }
    }
    // 물에 비친 잔상 (뒤집어서 아주 옅게, 물결에 흔들린다)
    const ghost = st.alone || st.reunion ? null : tinted('characters/raen.png', tint, 0.55);
    if (ghost) {
      ctx.save();
      ctx.beginPath(); ctx.rect(r.x, feet, r.w, r.y + r.h - feet); ctx.clip();
      ctx.translate(rx, feet);
      ctx.scale(1 + Math.sin(now * 1.3) * 0.01, -0.85);
      ctx.globalAlpha = 0.22 + breathe;
      ctx.drawImage(ghost, -rw / 2, -rh, rw, rh);
      ctx.restore();
      // 라엔의 잔상: 빛 번짐 위에 반투명하게
      const glow = ctx.createRadialGradient(rx, feet - rh * 0.5, 0, rx, feet - rh * 0.5, rh * 0.7);
      glow.addColorStop(0, rgba(tint, 0.3)); glow.addColorStop(1, rgba(tint, 0));
      ctx.fillStyle = glow; ctx.fillRect(rx - rh, feet - rh * 1.2, rh * 2, rh * 1.4);
      ctx.save(); ctx.globalAlpha = 0.62 + breathe;
      ctx.drawImage(ghost, rx - rw / 2, feet - rh, rw, rh);
      ctx.restore();
      if (st.flower) sprite(ctx, 'devices/flower_pink.png', rx - rw * 0.12, feet - rh * 0.93, rw * 0.2, 0.9);
    }
    if (!st.alone && !st.cabin && (!st.reunion || st.bloom?.length === 2)) drawWaterShimmer(ctx, r.x, feet, r.w, Math.min(dh * (st.runes ? 0.03 : 0.08), r.y + r.h - feet), now, 21);
    // 포롱: 오른쪽 앞에서 바라본다 (호수: 잎사귀가 살랑, 안개계곡: 머리에 같은 꽃 한 송이)
    const [px, py] = at(st.px ?? 0.7, st.feet! + 0.02);
    const ps = dw * (st.alone ? 0.15 : 0.17) * (st.scale ? 0.7 : 1);
    if (st.bloom) {
      // 선율이 흐르는 자리마다 꽃이 차례로 피어난다
      const n = 11;
      for (let k = 0; k < n; k++) {
        const u = (k + 0.5) / n;
        const x = r.x + r.w * u + Math.sin(k * 2.3) * r.w * 0.03;
        const y = feet + ps * (0.15 + 0.35 * ((k * 0.618) % 1)) - (k % 2) * ps * 0.1;
        const on = this.reduce ? 1 : ease(clamp01((el - 1.2 - Math.abs(u - (st.rx ?? 0.5)) * 6) / 1.4));
        if (on > 0) sprite(ctx, st.bloom[k % st.bloom.length], x, y, ps * (0.28 + 0.12 * ((k * 0.37) % 1)) * (0.6 + 0.4 * on), on, Math.sin(now * 0.7 + k) * 0.05);
      }
    }
    if (st.hum) {
      // 포롱이 처음 흥얼거린다: 노래가 꽃잎처럼 떠올라 강 끝 쪽(왼쪽 위)으로 흘러간다
      for (let k = 0; k < 7; k++) {
        const u = this.reduce ? (k + 0.5) / 7 : ((now * 0.12 + k / 7) % 1);
        const x = px - u * dw * 0.32 + Math.sin(u * 6 + k) * ps * 0.25, y = py - ps * 0.9 - u * dh * 0.16;
        const a = Math.sin(Math.PI * u) * 0.9;
        drawMote(ctx, x, y, ps * 0.28, a * 0.85, tint, [255, 244, 250]);
        sprite(ctx, 'devices/flower_pink.png', x, y, ps * 0.3, a, u * 3);
      }
    }
    if (full) {
      this.forkPorong.place(px, py - ps * 0.5, ps);
      this.forkPorong.rustle(this.time, 0.5);
      this.forkPorong.update(this.time);
      this.forkPorong.draw(ctx, this.time, { idle: 0, reduce: this.reduce, light: tint, core: [255, 246, 236] });
    } else {
      sprite(ctx, 'characters/porong_content.png', px, py - ps * 0.5, ps);
    }
    if (st.flower && st.reunion) {
      // 포롱이 라엔에게 어울리는 꽃 한 송이를 다시 건넨다
      const p = this.reduce ? 1 : ease(clamp01((el - 3) / 2.5));
      sprite(ctx, 'devices/flower_pink.png', px - (px - rx) * 0.45 * p, py - ps * (0.55 + 0.25 * p), ps * 0.34, 0.95, Math.sin(now) * 0.06);
    } else if (st.flower) sprite(ctx, 'devices/flower_pink.png', px + ps * 0.05, py - ps * 0.98, ps * 0.32, 0.95, Math.sin(now) * 0.06);
    if (st.letterFly) {
      // 둘이 떠난 뒤 바람이 편지 한 장을 여행자에게 실어 온다
      const p = this.reduce ? 1 : ease(clamp01((el - 2.5) / 4));
      const lx = r.x + r.w * (0.92 - 0.42 * p) + Math.sin(p * 8) * ps * 0.3 * (1 - p);
      const ly = r.y + r.h * (0.18 + 0.5 * p);
      drawEnvelope(ctx, lx, ly, ps * 0.7, (1 - p) * Math.sin(p * 9) * 0.7 - 0.1, Math.min(1, el));
    }
    if (st.map) {
      // 언덕 위로 종이 지도가 날아와 포롱 앞에 떨어진다. 지도에는 강 끝의 섬
      const p = this.reduce ? 1 : ease(clamp01((el - 0.6) / 3.2));
      const mx = px + ps * 0.9 - (1 - p) * dw * 0.3 + Math.sin(p * 9) * ps * 0.3 * (1 - p);
      const my = py - ps * 0.1 - (1 - p) * dh * 0.22;
      drawMap(ctx, mx, my, ps * 0.95, (1 - p) * Math.sin(p * 7) * 0.6 - 0.12, Math.min(1, el * 2));
    }
  }

  // ---------- 장 끝: 그림책 한 장면 → 라엔의 편지 (기획서 3-4, 4-4) ----------

  private onStoryTap() {
    const el = this.time - this.storyAt;
    const ending = this.scene === 'ending';
    if (this.storyStep === 0) {
      // 엔딩 장면은 곡이 조금 흐른 뒤에 넘길 수 있다
      if (el < (ending ? 5 : 1.2)) return;
      this.audio.uiTap();
      this.storyStep = 1; this.storyAt = this.time;
    } else {
      if (el < (ending ? 2.5 : 1.5)) return;
      this.audio.uiTap();
      this.transition(() => (ending ? this.finishEnding() : this.finishStory()), 1.5);
    }
  }

  private drawStory() {
    const ctx = this.ctx, L = this.L, now = this.time;
    const ch = this.storyChapter, st = STORY[ch] ?? STORY.ch1;
    if (hasPicture(st)) {
      const back = this.storyBack;
      back.prepare(L.w, L.h, this.dpr);
      back.draw(ctx, this.dpr, now, this.reduce, this.storyStep === 0 ? 0.4 : 0);
    } else {
      this.drawChapterScene(ch, { x: 0, y: 0, w: L.w, h: L.h }, st.zoom ? (st.feet ?? 0.5) - 0.04 : 0.5, true);
      drawFireflies(ctx, L.w, L.h * 0.2, L.h * 0.6, this.reduce ? 0 : now, this.reduce ? 6 : 14, st.tint ?? [230, 220, 180]);
    }
    const el = now - this.storyAt;
    // 기억의 잔상처럼 가장자리는 옅은 안개
    const v = ctx.createRadialGradient(L.w / 2, L.h * 0.5, L.w * 0.3, L.w / 2, L.h * 0.5, L.h * 0.62);
    v.addColorStop(0, 'rgba(10,14,22,0)'); v.addColorStop(1, 'rgba(10,14,22,0.55)');
    ctx.fillStyle = v; ctx.fillRect(0, 0, L.w, L.h);
    if (this.storyStep === 1) {
      const a = ease(clamp01(el / 1.2));
      ctx.fillStyle = `rgba(10,12,18,${0.55 * a})`; ctx.fillRect(0, 0, L.w, L.h);
      drawLetter(ctx, L.w / 2, L.midY + L.midH * 0.5, Math.min(L.w * 0.86, 380), L.midH * 1.05, t(`letter.${ch}` as StringKey), t('letter.sign'), a);
    }
    let turn = t('story.turn'), wait = 3;
    if (this.scene === 'ending') {
      turn = t(this.storyStep === 0 ? 'ending.turn' : 'ending.home');
      wait = this.storyStep === 0 ? 7 : 3;
      // 엔딩 이름이 천천히 떠오른다
      const na = this.storyStep === 0 ? ease(clamp01((el - 2) / 1.5)) : 0;
      if (na > 0) {
        const g = ctx.createLinearGradient(0, 0, 0, L.topY + L.topH * 1.4);
        g.addColorStop(0, `rgba(10,12,20,${0.5 * na})`); g.addColorStop(1, 'rgba(10,12,20,0)');
        ctx.fillStyle = g; ctx.fillRect(0, 0, L.w, L.topY + L.topH * 1.4);
        ctx.save(); ctx.globalAlpha = na; ctx.shadowColor = 'rgba(255,220,160,0.4)'; ctx.shadowBlur = 16;
        text(ctx, sceneName(ch), L.w / 2, L.topY + L.topH * 0.62, Math.round(Math.min(L.w * 0.075, 30)), '#f6e8c8', { bold: true });
        ctx.restore();
      }
      // 엔딩 4: 악기가 하나씩 빠지고 마지막엔 바람·물·새 소리만 남는다
      if (ch === 'ending4') this.audio.setSleep(clamp01((now - this.endingAt - 8) / 22));
    }
    hintText(ctx, turn, L.w / 2, L.botY + L.botH * 0.62, clamp01((el - wait) / 1.2) * (0.75 + 0.25 * Math.sin(now * 1.4)));
    this.sceneHits = [{ rect: { x: 0, y: 0, w: L.w, h: L.h }, act: () => this.onStoryTap(), label: turn }];
  }

  // ---------- 갈림길 1: 두 물길 미리 듣기 → '이 물길로' (기획서 4-3) ----------

  private pickRiver(b: Branch) {
    this.forkPick = b;
    this.forkPickAt = this.time;
    const dur = this.audio.playRiver(b, this.forkId);
    this.forkPorong.hum(this.time, true);
    const at = this.time;
    window.setTimeout(() => { if (this.forkPickAt === at) this.forkPorong.hum(this.time, false); }, dur * 1000);
  }

  private confirmRiver() {
    const b = this.forkPick;
    if (!b || this.pendingSwap) return;
    this.audio.uiTap();
    this.save = chooseFork(this.save, this.forkId, b);
    this.save = { ...this.save, journey: { ...this.save.journey, slot: slotAfter(journey, this.forkId) } };
    this.persist();
    this.forkPorong.joy(this.time);
    this.audio.stopRiver();
    this.transition(() => this.goNext(), 1.4);
  }

  private drawFork() {
    const ctx = this.ctx, L = this.L, now = this.time;
    // 밤의 별빛 강
    const g = ctx.createLinearGradient(0, 0, 0, L.h);
    g.addColorStop(0, '#141a2c'); g.addColorStop(0.6, '#1c2538'); g.addColorStop(1, '#0e131c');
    ctx.fillStyle = g; ctx.fillRect(0, 0, L.w, L.h);
    text(ctx, t('fork.title'), L.w / 2, L.topY + L.topH * 0.55, Math.round(Math.min(L.w * 0.06, 24)), '#f0e2c0', { bold: true });
    const fork = journey.forks[this.forkId].options;
    const pad = 14, gap = 12;
    const pw = (L.w - pad * 2 - gap) / 2, ph = L.midH * 0.8;
    const py = L.midY + L.midH * 0.02;
    this.sceneHits = [];
    (['A', 'B'] as Branch[]).forEach((b, k) => {
      const r: Rect = { x: pad + k * (pw + gap), y: py, w: pw, h: ph };
      const view = FORK_VIEW[this.forkId][b];
      const im = img(view.bg);
      const chosen = this.forkPick === b;
      const other = this.forkPick !== null && !chosen;
      const sel = chosen ? ease(clamp01((now - this.forkPickAt) / 0.3)) : 0;
      ctx.save();
      ctx.beginPath(); ctx.roundRect(r.x, r.y, r.w, r.h, 18); ctx.clip();
      if (im) {
        // 미리 보는 풍경: 그림의 위쪽 풍경 부분을 세로 창으로
        const sh = im.naturalHeight * 0.36, sw = (sh * r.w) / r.h;
        const sx = Math.max(0, Math.min(im.naturalWidth - sw, im.naturalWidth * view.fx - sw / 2));
        const sy = im.naturalHeight * view.fy - sh * 0.45;
        ctx.drawImage(im, sx, Math.max(0, sy), sw, sh, r.x, r.y, r.w, r.h);
      }
      drawWaterShimmer(ctx, r.x, r.y + r.h * 0.62, r.w, r.h * 0.3, this.reduce ? 0 : now, 11 + k);
      const shade = ctx.createLinearGradient(0, r.y + r.h * 0.55, 0, r.y + r.h);
      shade.addColorStop(0, 'rgba(8,10,16,0)'); shade.addColorStop(1, 'rgba(8,10,16,0.75)');
      ctx.fillStyle = shade; ctx.fillRect(r.x, r.y, r.w, r.h);
      if (other) { ctx.fillStyle = 'rgba(8,10,16,0.45)'; ctx.fillRect(r.x, r.y, r.w, r.h); }
      ctx.restore();
      if (sel > 0) {
        ctx.save(); ctx.strokeStyle = rgba(view.region.lightCore, 0.75 * sel); ctx.lineWidth = 2;
        ctx.beginPath(); ctx.roundRect(r.x + 1, r.y + 1, r.w - 2, r.h - 2, 17); ctx.stroke(); ctx.restore();
      }
      const lines = wrapLines(ctx, fork[b].river, `15px ${SERIF}`, r.w * 0.84);
      lines.forEach((l, j) => text(ctx, l, r.x + r.w / 2, r.y + r.h - 22 - (lines.length - 1 - j) * 20, 15, `rgba(250,242,222,${other ? 0.6 : 0.95})`));
      this.sceneHits.push({ rect: r, act: () => { this.audio.uiTap(); this.pickRiver(b); }, label: fork[b].river });
    });
    // 포롱은 두 물길 사이를 오가며 귀를 기울인다 (고르지 않는다)
    const s = Math.min(L.w * 0.2, 80);
    const lean = this.forkPick ? (this.forkPick === 'A' ? -1 : 1) * L.w * 0.1 * ease(clamp01((now - this.forkPickAt) / 0.8)) : Math.sin(now * 0.4) * L.w * 0.03;
    this.forkPorong.place(L.w / 2 + lean, py + ph + s * 0.75, s);
    this.forkPorong.update(now);
    this.forkPorong.draw(ctx, now, { idle: now - this.lastInput, reduce: this.reduce, light: [233, 178, 88], core: [255, 238, 196] });
    if (!this.forkPick) {
      hintText(ctx, t('fork.listen'), L.w / 2, L.botY + L.botH * 0.45, clamp01((now - this.lastInput - 1) / 1) * 0.9);
    } else {
      const a = ease(clamp01((now - this.forkPickAt) / 0.3));
      const bw = Math.min(L.w * 0.7, 300);
      const btn: Rect = { x: (L.w - bw) / 2, y: L.botY + L.botH * 0.3, w: bw, h: 56 };
      drawButton(ctx, btn, t('fork.confirm'), 'primary', a);
      this.sceneHits.push({ rect: btn, act: () => this.confirmRiver(), label: t('fork.confirm') });
    }
  }

  // ---------- 창문: 여행 지도 (기획서 4-6, 8-3) ----------

  private drawVoyage() {
    const ctx = this.ctx, L = this.L, now = this.time, t0 = this.reduce ? 0 : now;
    const g = ctx.createLinearGradient(0, 0, 0, L.h);
    g.addColorStop(0, '#141a2c'); g.addColorStop(0.6, '#1c2538'); g.addColorStop(1, '#0e131c');
    ctx.fillStyle = g; ctx.fillRect(0, 0, L.w, L.h);
    drawFireflies(ctx, L.w, L.h * 0.1, L.h * 0.7, t0, this.reduce ? 6 : 16, [236, 222, 190]);
    const enter = ease(clamp01((now - this.storyAt) / 0.8));
    text(ctx, t('voyage.title'), L.w / 2, L.topY + L.topH * 0.55, Math.round(Math.min(L.w * 0.06, 24)), '#f0e2c0', { bold: true });
    // 별빛 강의 지도: 가 본 물길은 선명하게, 아직 가 보지 않은 물길은 흐릿하게
    const pm = this.save.permanent, j = this.save.journey;
    const went = (fork: ForkId, b: Branch) => pm.riversVisited.includes(`${fork}:${b}`) || j.forks[fork] === b;
    const mx = (u: number) => L.w * (0.5 + (u - 0.5) * 0.78);
    const my = (v: number) => L.midY + L.midH * (0.02 + v * 0.78);
    const N: Record<string, [number, number]> = { ch1: [0.5, 0], ch2A: [0.24, 0.25], ch2B: [0.76, 0.25], ch3: [0.5, 0.5], ch4A: [0.24, 0.75], ch4B: [0.76, 0.75], ch5: [0.5, 1] };
    const edges: [string, string, ForkId, Branch][] = [
      ['ch1', 'ch2A', 'fork1', 'A'], ['ch1', 'ch2B', 'fork1', 'B'], ['ch2A', 'ch3', 'fork1', 'A'], ['ch2B', 'ch3', 'fork1', 'B'],
      ['ch3', 'ch4A', 'fork2', 'A'], ['ch3', 'ch4B', 'fork2', 'B'], ['ch4A', 'ch5', 'fork2', 'A'], ['ch4B', 'ch5', 'fork2', 'B'],
    ];
    ctx.save(); ctx.lineCap = 'round';
    for (const [a, b, f, br] of edges) {
      const on = went(f, br);
      const [ax, ay] = [mx(N[a][0]), my(N[a][1])], [bx, by] = [mx(N[b][0]), my(N[b][1])];
      ctx.strokeStyle = on ? `rgba(244,214,150,${0.8 * enter})` : `rgba(200,206,226,${0.22 * enter})`;
      ctx.lineWidth = on ? 3 : 2;
      ctx.setLineDash(on ? [] : [4, 7]);
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.bezierCurveTo(ax, (ay + by) / 2, bx, (ay + by) / 2, bx, by); ctx.stroke();
      if (on && !this.reduce) {
        // 물길 위를 흐르는 작은 빛
        const q = (t0 * 0.2 + N[a][0] + N[b][1]) % 1;
        const x = (1 - q) ** 3 * ax + 3 * (1 - q) ** 2 * q * ax + 3 * (1 - q) * q * q * bx + q ** 3 * bx;
        const y = (1 - q) ** 3 * ay + 3 * (1 - q) ** 2 * q * ((ay + by) / 2) + 3 * (1 - q) * q * q * ((ay + by) / 2) + q ** 3 * by;
        drawMote(ctx, x, y, 7, 0.7 * enter * Math.sin(Math.PI * q), [244, 214, 150], [255, 244, 220]);
      }
    }
    ctx.restore();
    const reached = (ch: string) => ch === 'ch1' || (ch === 'ch3' ? went('fork1', 'A') || went('fork1', 'B') : ch === 'ch5' ? went('fork2', 'A') || went('fork2', 'B')
      : went(ch.startsWith('ch2') ? 'fork1' : 'fork2', ch.slice(-1) as Branch));
    for (const [ch, [u, v]] of Object.entries(N)) {
      const on = reached(ch);
      const x = mx(u), y = my(v);
      drawMote(ctx, x, y, on ? 12 : 8, (on ? 0.95 : 0.35) * enter, on ? [244, 214, 150] : [190, 196, 220], [255, 246, 226]);
      // 물길 선이 글자를 가로지르지 않게 이름 뒤에 밤하늘색 바탕을 깐다
      ctx.save(); ctx.font = `13px ${SERIF}`;
      const lw = ctx.measureText(chapterName(ch)).width + 14;
      ctx.fillStyle = `rgba(22,29,46,${0.9 * enter})`;
      ctx.beginPath(); ctx.roundRect(x - lw / 2, y + 12, lw, 20, 10); ctx.fill(); ctx.restore();
      text(ctx, chapterName(ch), x, y + 22, 13, `rgba(240,232,214,${(on ? 0.92 : 0.5) * enter})`);
    }
    // 들은 노래 (엔딩별 완성곡)
    const songs = pm.songbook.filter((id) => id !== journey.encore.id).map((id) => sceneName(id));
    if (songs.length) {
      const sy = L.midY + L.midH * 0.95;
      ctx.save(); ctx.font = `13px ${SERIF}`;
      const lines = wrapLines(ctx, `${t('voyage.songs')} · ${songs.join(' · ')}`, `13px ${SERIF}`, L.w * 0.86);
      ctx.restore();
      lines.forEach((l, k) => text(ctx, l, L.w / 2, sy + k * 18, 13, `rgba(244,226,190,${0.85 * enter})`));
    }
    // 앙코르: 섬 너머로 새 물길이 흐른다
    const encore = this.encoreOpen();
    if (encore) {
      const [ex, ey] = [mx(N.ch5[0]), my(N.ch5[1])];
      ctx.save(); ctx.strokeStyle = `rgba(255,226,170,${0.75 * enter})`; ctx.lineWidth = 3; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(ex, ey); ctx.quadraticCurveTo(L.w * 0.86, ey, L.w * 0.86, ey - L.midH * 0.16); ctx.stroke(); ctx.restore();
      drawMote(ctx, L.w * 0.86, ey - L.midH * 0.16, 14, enter * (0.8 + 0.2 * Math.sin(t0 * 1.3)), [255, 226, 170], [255, 250, 236]);
      text(ctx, journey.encore.name, L.w * 0.86, ey - L.midH * 0.16 - 22, 13, `rgba(255,236,200,${0.95 * enter})`);
    }
    // 버튼: 화면 아래쪽 (두 줄)
    const items: { label: string; act: () => void; kind: 'primary' | 'glass' }[] = [
      { label: t('soon.cabin'), act: () => this.goCabin(), kind: 'primary' },
    ];
    if (encore) items.push({ label: t('voyage.encore'), act: () => { this.audio.uiTap(); this.transition(() => { this.save = { ...this.save, journey: { ...this.save.journey, puzzleId: null, current: null } }; this.openPuzzle(journey.encore.id); }, 1.2); }, kind: 'primary' });
    if (j.forks.fork1) items.push({ label: t('soon.fork'), act: () => this.restartAtFork(), kind: 'glass' });
    items.push({ label: t('score.again'), act: () => this.newJourney(), kind: 'glass' });
    const tw = Math.min(L.w * 0.92, 420), x0 = (L.w - tw) / 2, gap = 10, bh = 52;
    const cols = 2, bw = (tw - gap) / cols;
    const rows = Math.ceil(items.length / cols);
    const y0 = L.botY + Math.max(4, (L.botH - rows * bh - (rows - 1) * gap) * 0.35);
    this.sceneHits = [];
    items.forEach((it, k) => {
      const row = Math.floor(k / cols), col = k % cols;
      const last = k === items.length - 1 && items.length % cols === 1;
      const rect: Rect = { x: last ? x0 : x0 + col * (bw + gap), y: y0 + row * (bh + gap), w: last ? tw : bw, h: bh };
      drawButton(ctx, rect, it.label, it.kind, enter);
      this.sceneHits.push({ rect, act: it.act, label: it.label });
    });
  }

  // ---------- 2장 이후: 준비 중 ----------

  private drawSoon() {
    const ctx = this.ctx, L = this.L, now = this.time;
    const info = resolveStep(this.save.journey, journey, HAS);
    const ch = info.chapter ?? info.slot;
    const bg = SOON_BG[ch] ?? FORK_VIEW.fork1[this.save.journey.forks.fork1 ?? 'A'].bg;
    const back = this.backdrop;
    back.setRegion({ name: '', ready: true, background: bg, light: [200, 190, 230], lightCore: [240, 234, 255] });
    back.prepare(L.w, L.h, this.dpr);
    back.draw(ctx, this.dpr, now, this.reduce, 0);
    ctx.fillStyle = 'rgba(8,10,18,0.5)'; ctx.fillRect(0, 0, L.w, L.h);
    text(ctx, t('soon.ahead'), L.w / 2, L.topY + L.topH * 0.5, 14, 'rgba(236,230,214,0.8)');
    text(ctx, chapterName(ch), L.w / 2, L.topY + L.topH * 0.75, Math.round(Math.min(L.w * 0.065, 26)), '#f3e4c2', { bold: true });
    text(ctx, t('soon.line1'), L.w / 2, L.midY + L.midH * 0.42, 16, 'rgba(248,240,222,0.95)');
    text(ctx, t('soon.line2'), L.w / 2, L.midY + L.midH * 0.42 + 28, 14, 'rgba(236,228,210,0.8)');
    const tw = Math.min(L.w * 0.92, 420), x0 = (L.w - tw) / 2, gap = 10;
    const y = L.botY + L.botH * 0.12;
    const canFork = !!this.save.journey.forks.fork1;
    const bw = canFork ? (tw - gap) / 2 : tw;
    const cabin: Rect = { x: x0, y, w: bw, h: 52 };
    const again: Rect = { x: x0, y: y + 52 + gap, w: tw, h: 52 };
    drawButton(ctx, cabin, t('soon.cabin'), 'primary', 1);
    drawButton(ctx, again, t('score.again'), 'glass', 1);
    this.sceneHits = [
      { rect: cabin, act: () => this.goCabin(), label: t('soon.cabin') },
      { rect: again, act: () => this.newJourney(), label: t('score.again') },
    ];
    if (canFork) {
      const fork: Rect = { x: x0 + bw + gap, y, w: bw, h: 52 };
      drawButton(ctx, fork, t('soon.fork'), 'glass', 1);
      this.sceneHits.push({ rect: fork, act: () => this.restartAtFork(), label: t('soon.fork') });
    }
  }

  private drawCaption(s: string, y: number, a: number) {
    const ctx = this.ctx, L = this.L;
    ctx.save();
    ctx.font = `15px ${SERIF}`;
    // 두 줄까지 나눈다
    const words = s.split(' ');
    const lines: string[] = [''];
    for (const wd of words) {
      const tryLine = lines[lines.length - 1] ? `${lines[lines.length - 1]} ${wd}` : wd;
      if (ctx.measureText(tryLine).width > L.w * 0.78 && lines[lines.length - 1]) lines.push(wd);
      else lines[lines.length - 1] = tryLine;
    }
    const bw = Math.min(L.w * 0.88, Math.max(...lines.map((l) => ctx.measureText(l).width)) + 36);
    const bh = lines.length * 22 + 20;
    ctx.fillStyle = `rgba(28,24,30,${0.62 * a})`;
    ctx.beginPath(); ctx.roundRect(L.w / 2 - bw / 2, y - 10, bw, bh, 16); ctx.fill();
    ctx.restore();
    lines.forEach((l, k) => text(ctx, l, L.w / 2, y + 11 + k * 22, 15, `rgba(250,240,220,${a})`, { shadow: 0 }));
  }

  /** 펼쳐진 악보: 음표를 탭하면 그 퍼즐로 간다 (레벨 선택·진행 상황·다시 풀기) */
  private drawScoreBook() {
    const ctx = this.ctx, L = this.L, now = this.time;
    const a = ease(clamp01((now - this.scoreOpenAt) / 0.3));
    ctx.fillStyle = `rgba(10,10,16,${0.45 * a})`; ctx.fillRect(0, 0, L.w, L.h);
    const pw = Math.min(L.w * 0.92, 420);
    const ph = Math.min(L.h * 0.5, 420);
    const px = (L.w - pw) / 2;
    const py = L.h - L.safeBottom - ph - 14 + (1 - a) * 20;
    ctx.save();
    ctx.globalAlpha = a;
    ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 24;
    const g = ctx.createLinearGradient(0, py, 0, py + ph);
    g.addColorStop(0, '#efe2c4'); g.addColorStop(1, '#dccaa3');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.roundRect(px, py, pw, ph, 18); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(120,92,56,0.35)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.roundRect(px + 6, py + 6, pw - 12, ph - 12, 14); ctx.stroke();
    // 가운데 접힌 자리
    if (this.scorePage === 'notes') {
      ctx.strokeStyle = 'rgba(120,92,56,0.18)';
      ctx.beginPath(); ctx.moveTo(L.w / 2, py + 96); ctx.lineTo(L.w / 2, py + ph - 84); ctx.stroke();
    }
    ctx.restore();
    this.scoreHits = [];
    const ink = (al: number) => `rgba(74,54,32,${al * a})`;
    const title = (s: string, y: number, px2: number, bold = false) => {
      ctx.save(); ctx.font = `${bold ? '700 ' : ''}${px2}px ${SERIF}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = ink(0.9); ctx.fillText(s, L.w / 2, y); ctx.restore();
    };
    title(t('score.title'), py + 30, 18, true);
    if (this.scorePage === 'dedication') {
      // 프롤로그: 악보 첫 장에 라엔이 남긴 말 (기획서 3-3)
      const pa = a * ease(clamp01((now - this.scorePageAt) / 1.0));
      const lines = wrapLines(ctx, t('prologue.inscription'), `16px ${SERIF}`, pw * 0.72);
      const top = py + ph * 0.42 - (lines.length * 30) / 2;
      lines.forEach((l, k) => inkText(ctx, l, L.w / 2, top + k * 30, 16, pa * clamp01(1.4 - k * 0.15)));
      ctx.save(); ctx.font = `14px ${SERIF}`; ctx.textAlign = 'right'; ctx.fillStyle = `rgba(74,54,32,${0.75 * pa})`;
      ctx.fillText(t('letter.sign'), px + pw * 0.8, top + lines.length * 30 + 6); ctx.restore();
      inkText(ctx, t('prologue.turn'), L.w / 2, py + ph - 40, 12, pa * 0.6 * clamp01((now - this.scorePageAt - 1.5) / 1));
      this.scoreHits = [];
      return;
    }
    // 장 이름(소절)을 탭하면 그 소절이 연주된다. 지나온 장이 여럿이면 장 이름이 책갈피가 된다
    const chs = this.traveledChapters();
    if (!chs.includes(this.scoreChapter)) this.scoreChapter = chs[chs.length - 1];
    const sch = this.scoreChapter;
    const tabW = (pw - 32) / chs.length;
    chs.forEach((c, k) => {
      const rect = { x: px + 16 + k * tabW, y: py + 44, w: tabW, h: 48 };
      const on = c === sch;
      if (chs.length > 1 && on) { ctx.fillStyle = ink(0.08); ctx.beginPath(); ctx.roundRect(rect.x + 3, rect.y + 6, rect.w - 6, rect.h - 12, 12); ctx.fill(); }
      ctx.save(); ctx.font = `${on ? '700 ' : ''}13px ${SERIF}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = ink(on ? 0.9 : 0.5); ctx.fillText(chapterName(c), rect.x + rect.w / 2, rect.y + rect.h / 2); ctx.restore();
      this.scoreHits.push({ rect, act: () => { if (on) this.playMeasure(c); else { this.audio.uiTap(); this.scoreChapter = c; } } });
    });
    // 여섯 음표: 두 줄 세 칸
    const cw = (pw - 32) / 3, chh = Math.min(78, (ph - 196) / 2);
    const rests = restsOf(sch);
    this.slotsOf(sch).forEach((id, k) => {
      const col = k % 3, row = Math.floor(k / 3);
      const cx = px + 16 + cw * (col + 0.5), cy = py + 96 + chh * (row + 0.5);
      const json = PUZZLES_BY_ID[id];
      const solved = !!this.save.journey.solved[id];
      drawInkNote(ctx, cx, cy - 10, 7, solved ? a : 0, rests.includes(id), this.region.light, now);
      if (this.save.journey.solved[id]?.bonus) drawNoteFlower(ctx, cx, cy - 10, 7, a);
      ctx.save(); ctx.font = `12px ${SERIF}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = ink(json ? 0.85 : 0.35);
      ctx.fillText(json ? json.name : t('score.sleeping'), cx, cy + 20);
      ctx.restore();
      const rect = { x: cx - cw / 2 + 4, y: cy - chh / 2 + 2, w: cw - 8, h: chh - 4 };
      if (json) {
        ctx.save(); ctx.strokeStyle = ink(0.15); ctx.beginPath(); ctx.roundRect(rect.x, rect.y, rect.w, rect.h, 12); ctx.stroke(); ctx.restore();
        this.scoreHits.push({ rect, act: () => { if (solved) this.playNote(sch, k); this.playSlot(id); } });
      }
    });
    // 아래 버튼 두 개 (높이 52px)
    const by = py + ph - 70, bw = (pw - 44) / 2;
    const next = this.firstPuzzleToPlay();
    const go = () => { this.audio.uiTap(); this.transition(() => this.goStep(next), 1.0); };
    const primary = next === 'SOON'
      ? { label: t('score.next'), act: go }
      : next === 'STORY' || next === 'FORK'
        ? { label: t('score.continue'), act: go }
        : { label: t('score.continue'), act: () => this.playSlot(next) };
    const btns = [
      { label: t('score.close'), act: () => { this.audio.uiTap(); this.scoreOpen = false; }, x: px + 16, fill: 'rgba(120,96,64,0.16)', color: ink(0.85) },
      { label: primary.label, act: primary.act, x: px + 28 + bw, fill: `rgba(120,150,96,${0.85 * a})`, color: `rgba(28,36,22,${a})` },
    ];
    for (const b of btns) {
      const rect = { x: b.x, y: by, w: bw, h: 52 };
      ctx.fillStyle = b.fill; ctx.beginPath(); ctx.roundRect(rect.x, rect.y, rect.w, rect.h, 16); ctx.fill();
      ctx.save(); ctx.font = `15px ${SERIF}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = b.color;
      ctx.fillText(b.label, rect.x + rect.w / 2, rect.y + rect.h / 2); ctx.restore();
      this.scoreHits.push({ rect, act: b.act });
    }
  }
}

/** 라엔이 바람에 띄운 여행 지도: 누른 종이에 강줄기와 강 끝의 섬 */
/** 바람에 실려 오는 편지 한 장 (엔딩 2) */
function drawEnvelope(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, rot: number, a: number) {
  if (a <= 0) return;
  const h = w * 0.64;
  ctx.save();
  ctx.translate(x, y); ctx.rotate(rot); ctx.globalAlpha = a;
  ctx.shadowColor = 'rgba(0,0,0,0.3)'; ctx.shadowBlur = w * 0.08; ctx.shadowOffsetY = w * 0.03;
  ctx.fillStyle = '#f1e6cc';
  ctx.fillRect(-w / 2, -h / 2, w, h);
  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = 'rgba(110,84,52,0.7)'; ctx.lineWidth = Math.max(1, w * 0.02);
  ctx.beginPath(); ctx.moveTo(-w / 2, -h / 2); ctx.lineTo(0, h * 0.08); ctx.lineTo(w / 2, -h / 2); ctx.stroke();
  // 누른 나뭇잎 봉인
  ctx.fillStyle = 'rgba(120,150,96,0.9)';
  ctx.beginPath(); ctx.ellipse(0, h * 0.08, w * 0.07, w * 0.04, -0.5, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function drawMap(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, rot: number, a: number) {
  if (a <= 0) return;
  const h = w * 0.72;
  ctx.save();
  ctx.translate(x, y); ctx.rotate(rot); ctx.globalAlpha = a;
  ctx.shadowColor = 'rgba(0,0,0,0.35)'; ctx.shadowBlur = w * 0.08; ctx.shadowOffsetY = w * 0.03;
  ctx.fillStyle = '#efe2c2';
  ctx.beginPath(); ctx.moveTo(-w / 2, -h / 2); ctx.lineTo(w / 2, -h / 2 + w * 0.02); ctx.lineTo(w / 2 - w * 0.02, h / 2); ctx.lineTo(-w / 2 + w * 0.01, h / 2 - w * 0.02); ctx.closePath(); ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = 'rgba(96,72,44,0.8)'; ctx.lineWidth = Math.max(1, w * 0.018); ctx.lineCap = 'round';
  // 강줄기
  ctx.beginPath(); ctx.moveTo(-w * 0.42, -h * 0.3);
  ctx.bezierCurveTo(-w * 0.1, -h * 0.35, -w * 0.25, h * 0.1, w * 0.12, h * 0.05);
  ctx.stroke();
  // 강 끝의 섬과 작은 나무
  ctx.beginPath(); ctx.ellipse(w * 0.26, h * 0.12, w * 0.12, h * 0.1, 0, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(w * 0.26, h * 0.1); ctx.lineTo(w * 0.26, h * 0.0); ctx.arc(w * 0.26, -h * 0.03, w * 0.035, 0, Math.PI * 2); ctx.stroke();
  // 점선 여정
  ctx.setLineDash([w * 0.02, w * 0.03]);
  ctx.beginPath(); ctx.moveTo(-w * 0.3, h * 0.3); ctx.quadraticCurveTo(0, h * 0.38, w * 0.18, h * 0.2); ctx.stroke();
  ctx.restore();
}

/** 지역·퍼즐 이름: 동화책 제목처럼. 뒤에 옅은 어둠, 지역 이름 아래 잎 장식 선 */
function drawTitleCard(ctx: CanvasRenderingContext2D, region: string, name: string, cx: number, y: number, W: number, a: number, light: [number, number, number]) {
  const small = Math.round(Math.min(W * 0.034, 14)), big = Math.round(Math.min(W * 0.06, 25));
  ctx.save();
  const g = ctx.createRadialGradient(cx, y + big * 0.4, 0, cx, y + big * 0.4, W * 0.42);
  g.addColorStop(0, `rgba(10,14,24,${0.42 * a})`); g.addColorStop(1, 'rgba(10,14,24,0)');
  ctx.translate(cx, y + big * 0.4); ctx.scale(1, 0.34); ctx.translate(-cx, -(y + big * 0.4));
  ctx.fillStyle = g; ctx.fillRect(cx - W * 0.45, y + big * 0.4 - W * 0.45, W * 0.9, W * 0.9);
  ctx.restore();
  ctx.save();
  ctx.font = `${small}px 'Gowun Batang', serif`;
  ctx.letterSpacing = `${Math.round(small * 0.25)}px`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(6,10,20,0.9)'; ctx.shadowBlur = 6;
  ctx.fillStyle = `rgba(${Math.round(200 + light[0] * 0.2)},${Math.round(190 + light[1] * 0.2)},${Math.round(160 + light[2] * 0.2)},${0.85 * a})`;
  ctx.fillText(region, cx, y - big * 0.55);
  ctx.restore();
  // 잎 장식 선: ── ◇ ──
  ctx.save();
  const ly = y - big * 0.05, lw = Math.min(W * 0.18, 70);
  ctx.strokeStyle = `rgba(226,206,160,${0.55 * a})`; ctx.lineWidth = 1; ctx.lineCap = 'round';
  for (const sx of [-1, 1]) {
    ctx.beginPath(); ctx.moveTo(cx + sx * 9, ly); ctx.lineTo(cx + sx * (9 + lw), ly); ctx.stroke();
    ctx.beginPath(); ctx.arc(cx + sx * (12 + lw), ly, 1.4, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.translate(cx, ly);
  ctx.beginPath(); ctx.moveTo(-6, 0); ctx.quadraticCurveTo(0, -4.5, 6, 0); ctx.quadraticCurveTo(0, 4.5, -6, 0); ctx.stroke();
  ctx.restore();
  ctx.save();
  ctx.font = `700 ${big}px 'Gowun Batang', serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(6,10,20,0.85)'; ctx.shadowBlur = big * 0.45;
  ctx.fillStyle = `rgba(252,244,224,${0.97 * a})`;
  ctx.fillText(name, cx, y + big * 0.65);
  ctx.shadowBlur = big * 0.9; ctx.shadowColor = `rgba(${light[0]},${light[1]},${light[2]},${0.35 * a})`;
  ctx.fillText(name, cx, y + big * 0.65);
  ctx.restore();
}


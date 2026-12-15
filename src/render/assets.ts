// 그림 에셋 불러오기. 경로는 public/assets 기준이며 art/ASSETS.md 의 목록과 같다.
// 그림을 바꿀 때는 같은 경로에 같은 이름의 파일을 덮어쓰면 된다. 2장 이후 그림(갈림길 미리보기용 안개계곡 배경 제외)은 public/assets 에만 있고 아직 불러오지 않는다.

export const ASSET_FILES = [
  'backgrounds/title.jpg', 'ui/logo.png',
  'backgrounds/moss_forest.jpg',
  'backgrounds/moon_lake.jpg',
  'cabin/cabin_interior.jpg',
  'environments/stream_water.jpg',
  'tiles/stone_1.png', 'tiles/stone_2.png', 'tiles/stone_3.png', 'tiles/stone_4.png',
  'devices/source_runestone.png',
  'devices/bud.png', 'devices/flower_blue.png', 'devices/flower_white.png', 'devices/flower_violet.png',
  'devices/flower_pink.png', 'devices/seed.png', 'devices/sprout.png',
  'devices/fruit.png', 'devices/fruit_lantern.png',
  'characters/porong_awake_body.png', 'characters/porong_awake_leaves.png',
  'characters/porong_content_body.png', 'characters/porong_content_leaves.png',
  'characters/porong_surprised_body.png', 'characters/porong_surprised_leaves.png',
  'characters/porong_point.png', 'characters/porong_sleep.png',
  'ui/parchment.png', 'ui/glyph_menu.png', 'ui/pressed_flower.png', 'ui/leaf_settings.png',
  // 1장 끝·갈림길 1
  'story/ch1_storybook.jpg', 'ui/letter_paper.png', 'lanterns/life.png', 'backgrounds/mist_valley.jpg',
  // 2장: 꽃잎 필터, 장 끝 장면(라엔의 잔상·포롱), 등불, 3장 준비 중 풍경
  'devices/petal_filter_amber.png', 'devices/petal_filter_rose.png',
  'characters/raen.png', 'characters/porong_content.png',
  'lanterns/moon.png', 'lanterns/rainbow.png', 'backgrounds/crystal_cave.jpg',
  // 3장: 수정, 기억의 등불, 갈림길 2 미리보기와 4장 준비 중 풍경
  'devices/crystal.png', 'lanterns/memory.png', 'backgrounds/star_tree.jpg', 'backgrounds/wind_hill.jpg',
  // 4장: 종방울꽃, 바람꽃, 별빛·바람의 등불, 5장 섬 풍경
  'devices/bellflower.png', 'devices/windflower.png', 'lanterns/star.png', 'lanterns/wind.png', 'backgrounds/song_isle.jpg',
  // 엔딩 그림 4장과 앙코르 (없으면 지역 그림 위에 인물을 겹쳐 그린다)
  'story/ending1.jpg', 'story/ending2.jpg', 'story/ending3.jpg', 'story/ending4.jpg', 'story/encore.jpg',
  'story/opening1.jpg', 'story/opening2.jpg', 'story/opening3.jpg', 'story/opening4.jpg',
] as const;

export type AssetName = (typeof ASSET_FILES)[number];

/**
 * 오프닝 영상 (선택). 그림 네 장을 AI 영상 도구로 움직이게 만든 클립을 art/process_video.py로 다듬어 넣는다.
 * 파일이 없으면 지금처럼 그림 위 카메라·빛 연출로 흐른다. 방법은 art/OPENING_VIDEO.md.
 */
export const VIDEO_FILES = ['story/opening1.mp4', 'story/opening2.mp4', 'story/opening3.mp4', 'story/opening4.mp4'] as const;
const videos = new Map<string, HTMLVideoElement>();

/** 바로 재생할 수 있게 받아 둔 영상 (없으면 null) */
export function video(name: string): HTMLVideoElement | null {
  const v = videos.get(name);
  return v && v.readyState >= 3 && !v.error ? v : null;
}

function loadVideo(name: string, src: string): Promise<void> {
  return new Promise((resolve) => {
    const v = document.createElement('video');
    v.muted = true; v.playsInline = true; v.preload = 'auto';
    v.setAttribute('muted', ''); v.setAttribute('playsinline', '');
    let done = false;
    const finish = () => { if (!done) { done = true; resolve(); } };
    v.addEventListener('canplaythrough', finish, { once: true });
    v.addEventListener('error', () => { videos.delete(name); finish(); }, { once: true });
    window.setTimeout(finish, 20000); // 느린 연결: 기다리지 않고 다음으로 (준비되면 그때부터 쓴다)
    v.src = src;
    v.load();
    videos.set(name, v);
  });
}

const images = new Map<string, HTMLImageElement>();

export function img(name: AssetName | string): HTMLImageElement | null {
  const im = images.get(name);
  return im && im.complete && im.naturalWidth > 0 ? im : null;
}

/**
 * 불러오는 순서 (휴대폰 데이터로 처음 열 때 기다리지 않게).
 *  1단계: 첫 화면과 오프닝 첫 장면 → 이것만 있으면 "화면을 살짝 만져 주세요"
 *  2단계: 오프닝 나머지·오두막·포롱·1장 퍼즐·1장 끝·갈림길 1 → 오프닝(48초)이 흐르는 동안 받는다
 *  3단계: 2장 이후 그림과 엔딩 → 1장을 하는 동안 뒤에서 받는다
 */
/** 제목 로고 그림. 시안 비교용 페이지는 window.__LF_LOGO로 다른 파일을 고를 수 있다 */
export const LOGO_FILE: string = (globalThis as { __LF_LOGO?: string }).__LF_LOGO ?? 'ui/logo.png';
export const FIRST_ASSETS: AssetName[] = ['backgrounds/title.jpg', LOGO_FILE as AssetName, 'story/opening1.jpg'];
export const CORE_ASSETS: AssetName[] = [
  'story/opening2.jpg', 'story/opening3.jpg', 'story/opening4.jpg',
  'cabin/cabin_interior.jpg',
  'characters/porong_awake_body.png', 'characters/porong_awake_leaves.png',
  'characters/porong_content_body.png', 'characters/porong_content_leaves.png',
  'characters/porong_surprised_body.png', 'characters/porong_surprised_leaves.png',
  'characters/porong_point.png', 'characters/porong_sleep.png',
  'ui/parchment.png', 'ui/glyph_menu.png', 'ui/pressed_flower.png', 'ui/leaf_settings.png',
  'backgrounds/moss_forest.jpg', 'environments/stream_water.jpg',
  'tiles/stone_1.png', 'tiles/stone_2.png', 'tiles/stone_3.png', 'tiles/stone_4.png',
  'devices/source_runestone.png', 'devices/bud.png', 'devices/flower_blue.png', 'devices/flower_white.png',
  'devices/flower_violet.png', 'devices/flower_pink.png', 'devices/seed.png', 'devices/sprout.png',
  'devices/fruit.png', 'devices/fruit_lantern.png',
  'story/ch1_storybook.jpg', 'ui/letter_paper.png', 'lanterns/life.png',
  'backgrounds/moon_lake.jpg', 'backgrounds/mist_valley.jpg',
];

/** 단계별로 다 받았는지 (0: 아직, 1: 첫 화면, 2: 1장까지, 3: 전부) */
let stage = 0;
export function assetStage(): number { return stage; }

async function exists(url: string): Promise<boolean> {
  try { const r = await fetch(url, { method: 'HEAD' }); return r.ok && !(r.headers.get('content-type') ?? '').includes('text/html'); } catch { return false; }
}

/** 모든 그림을 단계 순서대로 불러온다. onProgress(0~1)는 1단계 진행률 */
export function loadAssets(onProgress?: (p: number) => void): Promise<void> {
  const base = import.meta.env.BASE_URL;
  // 파일 하나짜리 판(npm run build:single)은 그림을 HTML 안에 담아 둔다. 없는 그림은 건너뛴다
  const inline = (globalThis as { __LF_ASSETS?: Record<string, string> }).__LF_ASSETS;
  const one = (name: string) =>
    new Promise<void>((resolve) => {
      if (inline && !inline[name]) { resolve(); return; }
      const im = new Image();
      im.decoding = 'async';
      im.onload = im.onerror = () => resolve();
      im.src = inline ? inline[name] : `${base}assets/${name}`;
      images.set(name, im);
    });
  /** 한꺼번에 너무 많이 열지 않고 순서대로 (앞 단계가 먼저 끝나게) */
  const batch = async (names: readonly string[], each?: () => void) => {
    let next = 0;
    const worker = async () => { while (next < names.length) { await one(names[next++]); each?.(); } };
    await Promise.all([worker(), worker(), worker(), worker()]);
  };
  const rest = ASSET_FILES.filter((n) => !FIRST_ASSETS.includes(n) && !CORE_ASSETS.includes(n));
  let done = 0;
  return (async () => {
    await batch(FIRST_ASSETS, () => onProgress?.(++done / FIRST_ASSETS.length));
    stage = 1;
    // 오프닝 영상(있으면): 첫 화면 다음부터 장면 순서대로 하나씩, 그림과 나란히 받는다. 준비 안 된 장면은 그림 연출로 흐른다
    void (async () => {
      for (const name of VIDEO_FILES) {
        if (inline && !inline[name]) continue;
        if (!inline && !(await exists(`${base}assets/${name}`))) continue;
        await loadVideo(name, inline ? inline[name] : `${base}assets/${name}`);
      }
    })();
    await batch(CORE_ASSETS);
    stage = 2;
    await batch(rest);
    stage = 3;
  })();
}

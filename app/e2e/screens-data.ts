// 화면 갤러리가 여는 화면과 환경의 표(screens.spec.ts가 검사하고 shots.spec.ts가 찍는다). 이 파일은 Playwright가 Node에서 읽는다:
// 화면 글자는 모두 e2e/copy.ts(copy deck)에서 오고, 데이터는 합성이다(실제 채널·영상 값 아님).
import type { Page, Locator } from '@playwright/test';
import type { AuthStatusDto, ChannelRefDto, LibraryRecordDto, Os, UpdateInfoDto } from '../src/lib/bindings';
import { check as outputCheck, libraryRecord, resolved, vodResolved, worstCaseResolved, WORST_TITLE } from '../src/test/fixtures';
import { channelClips, channelVideo, channelVideos } from '../src/test/channelFixtures';
import { finishedSet, job, jobStateSet, liveProg, MY_CHANNEL_ID, prog, SAME_PREFIX_TITLES } from '../src/test/jobFixtures';
import { formatClock } from '../src/lib/format/duration';
import { CHECK_DEBOUNCE_MS, revealLabel, t, tRegex, type CopyKey } from './copy';
import { openPane } from './settings-nav';
import { expect, openDownload, openJobs, pickMenu, type App } from './fixtures';
import type { ChannelScenario, Scenario } from './mock/backend';
import { jobRowName } from '../src/test/jobRow';
import { listOf, pick } from './select';

export type { App };

// ───────────────────────── 환경 행렬 ─────────────────────────

export interface Env {
  name: string;
  vp: { width: number; height: number };
  scheme: 'light' | 'dark';
  forced?: boolean;
  contrast?: 'more';
  /** reduce 해제(전환이 실제로 도는 환경). 기본은 reduce(playwright.config.ts) */
  motion?: boolean;
  xlarge?: boolean;
  os: Os;
  /** 시간을 흘려보낸다(스냅샷의 가짜 시계). 실제 시계로 도는 검사에서는 없다 */
  tick?: (ms: number) => Promise<void>;
}

export const V960 = { width: 960, height: 700 };
export const V720 = { width: 720, height: 520 };
export const V320 = { width: 320, height: 231 };

/** 한 번에 한 축씩 바꾼 환경(최소 선택: 곱집합이 아니다). 축마다 OS가 돌아가며 macOS·Windows·Linux를 모두 지난다 */
export const ENVS: Env[] = [
  { name: '라이트 960', vp: V960, scheme: 'light', os: 'macos' },
  { name: '라이트 720', vp: V720, scheme: 'light', os: 'windows' },
  { name: '라이트 320', vp: V320, scheme: 'light', os: 'macos' },
  { name: '다크 960', vp: V960, scheme: 'dark', os: 'linux' },
  { name: '다크 720', vp: V720, scheme: 'dark', os: 'macos' },
  { name: 'forced-colors 960', vp: V960, scheme: 'light', forced: true, os: 'windows' },
  { name: '다크+contrast 720', vp: V720, scheme: 'dark', contrast: 'more', os: 'linux' },
  { name: 'reduce 해제 960', vp: V960, scheme: 'light', motion: true, os: 'linux' },
  { name: '아주 크게 720', vp: V720, scheme: 'light', xlarge: true, os: 'windows' },
  { name: '아주 크게 320 다크', vp: V320, scheme: 'dark', xlarge: true, os: 'macos' },
];

// ───────────────────────── 고정 데이터 ─────────────────────────

const EMPTY_AUTH = { channelId: null, channelName: null, reason: null, pending: null, offline: null, verifiedAt: null, canReconnect: false, isAdmin: false, delegatedChannels: [] as ChannelRefDto[], delegationsCheckedAt: null } as const;
const auth = (over: Partial<AuthStatusDto> & Pick<AuthStatusDto, 'state'>): AuthStatusDto => ({ ...EMPTY_AUTH, ...over });
const SIGNED_IN = auth({ state: 'signedIn', channelId: MY_CHANNEL_ID, channelName: '테스트 채널', verifiedAt: 1_767_322_800 });
const AVAILABLE: UpdateInfoDto = { version: '9.9.9', current: '0.0.0-e2e', notes: null, pubDate: null };
// 합성 문구(실제 채널·영상·시각 없음). 공유 AVAILABLE은 바꾸지 않는다: 설정 장면과 D5 기준선을 지키려는 것
const AVAILABLE_NOTES: UpdateInfoDto = {
  ...AVAILABLE,
  notes: '구간을 고르는 화면이 빨라졌어요\n받기가 멈추면 바로 알려 줘요\n목록에서 파일 이름이 잘리지 않아요',
};

const R = resolved();
// 편집자 위임 화면용 합성 채널 ID(실제 값 아님)
const EDITOR_ID = '000000000000000000000000000000b2';
const EDITOR2_ID = '000000000000000000000000000000d4';
const DELEGATED_ID = '000000000000000000000000000000c3';
const NOT_OWN = resolved({
  url: 'https://chzzk.naver.com/video/7654321',
  content: { kind: 'video', videoNo: 7654321 },
  ownership: 'notOwn',
  meta: { ...R.meta, title: '남의 방송', channelName: '다른 채널', channelId: DELEGATED_ID },
});
const WORST = worstCaseResolved();
// 일반 VOD 카드: 맨 끝의 "오디오만" 행(audio-only.md §6.1)
const VOD = vodResolved();
/** 빠른 다시보기 미리보기 장면의 자리표시 playlist 주소(응답은 오지 않는다) */
const HLS_PLAYLIST = 'http://watch.example.invalid/pl.m3u8';
const SLOW_URL = 'https://chzzk.naver.com/video/7777777';

// ───────────────────────── 화면 목록 ─────────────────────────

export interface Screen {
  id: string;
  /** 스냅샷 파일 이름에 쓰는 ASCII 이름 */
  slug: string;
  /** `now`는 시나리오가 쓰는 현재 시각(초). 스냅샷은 고정 시각을 넘겨 글자가 실행마다 같게 한다 */
  scenario(env: Env, now: number): Scenario;
  /** 이 화면의 OS(없으면 환경의 OS). 설정의 OS별 행 확인에 쓴다 */
  os?: Os;
  /** 화면마다 더 확인할 것 */
  extra?(page: Page, os: Os): Promise<void>;
  /** 열고 난 뒤 화면을 그 모습으로 만든다 */
  drive?(app: App, env: Env): Promise<void>;
  /** 이 화면이 다 그려졌다는 표지 */
  ready(page: Page): Locator;
  /** 그려진 뒤 잴 자리로 스크롤한다(토스트·sticky 줄이 가리는 위치를 피해 잰다) */
  settle?(page: Page, env: Env): Promise<void>;
  /** 토스트가 떠 있을 때 정렬선을 잰 상자 */
  alignedToast?: string[];
  /** 정렬선을 실제로 잰 상자(없는 요소를 건너뛰어 검사가 빈 채 통과하지 않게). 툴바 첫 요소는 늘 잰다 */
  aligned?: string[];
  /** 대화상자가 열려 있다 */
  dialog?: boolean;
  /** 토스트를 띄우는 동작(마지막 행 가림 검사). 토스트 전의 화면은 위 검사를 모두 받고, 토스트는 따로 잰다 */
  toastAction?: (app: App) => Promise<void>;
  /** 로그인 화면: 네 요소(와 버튼)가 720×520 기본 글자에서 뷰포트 안 */
  login?: boolean;
  /** 다운로드 창이 열려 있다: 바닥의 주 단추가 720×520 기본 글자에서 뷰포트 안이고, 채움 단추는 그것 하나다 */
  card?: boolean;
  /** 이 환경들에서만(이름 목록). 없으면 전부 */
  only?: string[];
}

export const open = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

/** 주소를 넣고 불러오기까지만 누른다(불러오는 중에 머무는 화면) */
const loadUrl = async (app: App, url: string) => {
  await app.page.getByLabel(t('url.label')).fill(url);
  await open(app.page, t('common.load')).click();
};

/** 다운로드 창(patterns.md §6.6)과 그 바닥의 주 단추 */
export const downloadWindow = (page: Page) => page.getByRole('dialog').filter({ has: page.locator('.download') });
export const downloadGo = (page: Page) => downloadWindow(page).locator('.download-foot .btn-primary');

/** 주소로 다운로드 창을 열고 이름 검사가 불릴 때까지 시간을 흘린다(검사가 끝나기 전에는 주 단추가 막혀 있다) */
const openWindow = async (app: App, env: Env, url: string) => {
  await openDownload(app, url);
  await env.tick?.(CHECK_DEBOUNCE_MS + 50);
};
/** 검사가 끝나 주 단추가 켜진 뒤의 모습 */
const enabled = (app: App) => expect(downloadGo(app.page)).not.toHaveAttribute('aria-disabled', 'true');
const blocked = (page: Page) => expect(downloadGo(page), '구간이 정해지지 않으면 다운로드가 막힌다').toHaveAttribute('aria-disabled', 'true');

// 한 열로 쌓인 창은 통째로 스크롤된다. 바닥 단추 줄이 붙어 있어 멈춘 자리에 따라 칸을 반쯤 덮으면 axe가 대상 크기(가려짐)로 잡는다:
// 맨 위에서 잰다. 나머지는 스크롤로 닿는지 따로 본다(screens.spec의 expectReachable)
const settleWindowTop = async (page: Page) => {
  await downloadWindow(page).locator('.download').evaluate((el) => el.scrollTo(0, 0));
};

/** 구간을 고르는 창: 아주 낮은 창에서는 바닥 줄이 타임라인을 반쯤 덮는 자리라, 타임라인을 맨 위로 올려 잰다 */
const settleRange = async (page: Page, env: Env) => {
  await settleWindowTop(page);
  const timeline = downloadWindow(page).locator('[data-timeline]');
  if (env.vp.height > 0 && env.vp.height < 400 && (await timeline.count())) await timeline.evaluate((el) => el.scrollIntoView({ block: 'start' }));
};

/** 설정 › 정보 절 머리를 화면 위로(F3-M4 장면): 절 제목이 뷰포트 맨 위에 오게 스크롤한다 */
const settleAbout = async (page: Page) => {
  await page.getByRole('heading', { name: t('settings.about.title'), level: 2 }).evaluate((el) => el.scrollIntoView({ block: 'start' }));
};

/** 다운로드 창에서 [구간]을 고른다. 구간은 따로 화면이 없고 이 창 안에서 정한다(patterns.md §6.6) */
const openRange = async (app: App, env: Env, url: string) => {
  await openWindow(app, env, url);
  const radio = downloadWindow(app.page).getByRole('radio', { name: t('range.label'), exact: true });
  await downloadWindow(app.page).getByText(t('range.label'), { exact: true }).first().click();
  await expect(radio).toBeChecked();
};
const rangeHandle = (page: Page, which: 'start' | 'end') => downloadWindow(page).getByRole('slider', { name: t(`download.handle.${which}`), exact: true });
/** 시작·끝 시각을 적고 확정한다. 이름 검사가 새 이름으로 다시 불릴 만큼 시간을 흘린다 */
const setTimes = async (app: App, env: Env, start: string, end: string) => {
  await downloadWindow(app.page).getByRole('textbox', { name: t('download.start'), exact: true }).fill(start);
  const last = downloadWindow(app.page).getByRole('textbox', { name: t('download.end'), exact: true });
  await last.fill(end);
  await last.press('Enter');
  await env.tick?.(CHECK_DEBOUNCE_MS + 50);
};
const watchStart = (page: Page) => downloadWindow(page).getByRole('button', { name: t('watch.start.a11y', { title: '\u0000' }).split('\u0000')[1] });
/** 재생 단추를 눌러 hls.js 경로로 붙인다(playlist 응답은 끝내 쥐고 있는다) */
const startWatch = async (app: App) => {
  await app.page.route(HLS_PLAYLIST, () => new Promise<void>(() => {}));
  await watchStart(app.page).click();
  await expect(downloadWindow(app.page).locator('video')).toBeVisible();
};
/** 메타데이터가 읽혔고 길이·재생 위치가 있는 것처럼 만든다(실제 재생은 하지 않는다). 자리를 옮기면 옮겨 간 것으로 답한다 */
const loadMeta = (page: Page, time: number) =>
  downloadWindow(page)
    .locator('video')
    .evaluate((v: HTMLVideoElement, tm: number) => {
      let at = tm;
      Object.defineProperty(v, 'duration', { value: 11565, configurable: true });
      Object.defineProperty(v, 'currentTime', {
        configurable: true,
        get: () => at,
        set: (x: number) => {
          at = x;
          queueMicrotask(() => ['seeked', 'timeupdate'].forEach((e) => v.dispatchEvent(new Event(e))));
        },
      });
      v.dispatchEvent(new Event('loadedmetadata'));
    }, time);
const seekTo = async (page: Page, secs: number) => {
  await downloadWindow(page)
    .locator('video')
    .evaluate((v: HTMLVideoElement, x: number) => {
      v.currentTime = x;
    }, secs);
  await expect(downloadWindow(page).getByRole('slider', { name: t('rangeEditor.position.label'), exact: true })).toHaveAttribute('aria-valuenow', String(secs));
};

/** 타임라인을 Ctrl+휠로 확대한다(트랙 칸의 `at` 비율 x가 중심). 실제 휠 대신 이벤트를 쏜다: 스냅샷이 마우스 위치에 기대지 않게 */
export const zoomEditor = (page: Page, at: number, deltaY = -900) =>
  downloadWindow(page)
    .locator('[data-timeline] .track')
    .evaluate(
      (el, [ratio, dy]: readonly [number, number]) => {
        const r = el.getBoundingClientRect();
        el.closest('[data-timeline]')!.dispatchEvent(
          new WheelEvent('wheel', { deltaY: dy, ctrlKey: true, clientX: r.left + r.width * ratio, clientY: r.top + 10, bubbles: true, cancelable: true }),
        );
      },
      [at, deltaY] as const,
    );

/** 다운로드 목록 안의 단추(카드의 단추와 이름이 같을 수 있다) */
const jobButton = (page: Page, name: string) => page.locator('#download-panel').getByRole('button', { name, exact: true });

export const SCREENS: Screen[] = [
  {
    id: '홈 빈 상태(첫 실행)',
    slug: 'home-first',
    scenario: (_env, now) => ({}),
    ready: (p) => p.getByText(t('list.empty.title')),
    aligned: ['주소 칸 왼쪽', '주소 칸 오른쪽', '툴바 끝 요소'],
  },
  {
    id: '홈 빈 상태(비운 뒤)',
    slug: 'home-cleared',
    // 다운로드한 기록은 있고 목록은 비었다
    scenario: () => ({ library: [libraryRecord(1)] }),
    ready: (p) => p.getByText(t('list.cleared')),
  },
  {
    // 채널 홈의 카드(ADR-0809). 최근 영상 목록은 없어졌고 이 격자가 그 자리다
    id: '홈 영상 카드',
    slug: 'home-videos',
    scenario: () => ({
      auth: SIGNED_IN,
      channels: { [MY_CHANNEL_ID]: { videos: channelVideos([1, 2, 3, 4], { videos: [channelVideo(5, { title: WORST_TITLE, adult: true }), ...[4, 3, 2, 1].map((n) => channelVideo(n))] }) } },
      library: [libraryRecord(1, { content: { kind: 'video', videoNo: 1 }, channelId: MY_CHANNEL_ID }), libraryRecord(2, { content: { kind: 'video', videoNo: 2 }, channelId: MY_CHANNEL_ID, range: { startMs: 60_000, endMs: 120_000 } })],
      jobs: [job(1, { title: '받는 중인 영상', status: 'running', progress: prog() })],
    }),
    ready: (p) => p.locator('[data-card-title]', { hasText: WORST_TITLE }),
    aligned: ['주소 칸 왼쪽', '주소 칸 오른쪽', '툴바 끝 요소', '카드 격자 왼쪽', '카드 격자 오른쪽'],
  },
  {
    id: '홈 찾은 것 없음',
    slug: 'home-no-match',
    scenario: () => channelScenario(),
    drive: async (app) => {
      await app.page.getByRole('searchbox', { name: t('home.search.videos') }).fill('없는 말');
    },
    ready: (p) => p.getByText(t('home.noMatch', { query: '없는 말' })).first(),
  },
  // 생방송 탭(ADR-0810): 위에 지금 방송, 아래에 녹화한 방송(하나는 파일이 없다)
  {
    id: '홈 생방송 탭',
    slug: 'home-live',
    scenario: () => ({
      ...channelScenario({ live: { liveId: 77, title: WORST_TITLE, openDate: '2025-12-31 20:02:00', adult: false, thumbnail: null } }),
      library: [recordedLive(24), recordedLive(20)],
      libraryFiles: { 20: 'missing' },
    }),
    drive: async (app) => {
      await app.page.getByRole('tab', { name: t('kind.live'), exact: true }).click();
    },
    ready: (p) => p.getByRole('button', { name: t('card.live.start'), exact: true }),
    aligned: ['카드 격자 왼쪽', '카드 격자 오른쪽'],
  },
  // 처음 안내(ADR-0811): 카드 → 영상 → 손잡이 → 마침 띠, 그리고 영상이 없는 채널
  {
    id: '처음 안내 카드',
    slug: 'guide-card',
    scenario: () => ({ ...channelScenario(), guide: 'installed' }),
    ready: (p) => p.getByRole('dialog', { name: t('guide.installed.title') }),
  },
  {
    id: '업데이트 알림(영상이 없는 채널)',
    slug: 'guide-news',
    scenario: () => ({ ...channelScenario({ videos: channelVideos([]) }), guide: 'updated' }),
    ready: (p) => p.getByRole('dialog', { name: t('guide.updated.title') }),
  },
  {
    id: '처음 안내: 영상 고르기',
    slug: 'guide-video',
    scenario: () => ({ ...channelScenario(), guide: 'updated' }),
    drive: (app, env) => guideTo(app, env, ['guide.video.title']),
    ready: (p) => p.locator('.guide-ring'),
  },
  {
    id: '처음 안내: 손잡이',
    slug: 'guide-handle',
    scenario: () => ({ ...channelScenario(), guide: 'updated' }),
    drive: (app, env) => guideTo(app, env, ['guide.video.title', 'guide.range.title', 'guide.handle.title']),
    ready: (p) => p.locator('.guide-ring'),
    card: true,
  },
  {
    id: '처음 안내: 마침 띠',
    slug: 'guide-done',
    scenario: () => ({ ...channelScenario({}, OTHER_CHANNELS), guide: 'updated' }),
    drive: async (app, env) => {
      await guideTo(app, env, ['guide.video.title', 'guide.range.title', 'guide.handle.title', 'guide.account.title']);
      await open(app.page, t('guide.skip')).click();
    },
    ready: (p) => p.getByRole('group', { name: t('guide.done.title') }),
  },
  {
    id: '홈 영상이 없는 채널',
    slug: 'home-no-videos',
    scenario: () => ({ ...channelScenario({ videos: channelVideos([]) }, OTHER_CHANNELS), guide: 'noticed', guideTipSeen: false }),
    ready: (p) => p.locator('.callout').getByRole('heading', { name: t('guide.hint.title') }),
  },
  {
    id: '홈 불러오는 중',
    slug: 'home-loading',
    scenario: (_env, now) => ({ resolveHold: [SLOW_URL] }),
    drive: async (app) => {
      await loadUrl(app, SLOW_URL);
    },
    // 스피너와 한 줄은 LOADER_DELAY_MS 뒤에 나타난다
    ready: (p) => p.getByText(t('resolve.loading')),
  },
  // ── 다운로드 창(patterns.md §6.6). slug는 기준선·다른 spec이 쓰는 이름이라 옛것 그대로 둔다(card-* = 영상 전체, editor-* = 구간) ──
  {
    id: '다운로드 창 최악 조합',
    slug: 'card-worst',
    scenario: (_env, now) => ({
      resolve: { [WORST.url]: WORST },
      outputs: { [WORST.suggestedFileName]: outputCheck({ exists: true, freeFileName: `${WORST.suggestedFileName} (1)` }) },
      jobs: [job(1, { title: '지난번에 받다 멈춘 영상', status: 'interrupted', partialBytes: 1024, progress: prog() })],
    }),
    drive: async (app, env) => {
      await openWindow(app, env, WORST.url);
      // 같은 이름 경고까지 그려진 뒤의 모습(check_output은 CHECK_DEBOUNCE_MS 뒤에 불린다)
      await expect(app.page.getByText(t('conflict.exists'))).toBeVisible();
      await enabled(app);
    },
    ready: (p) => downloadWindow(p).getByRole('heading', { name: WORST_TITLE }),
    settle: settleWindowTop,
    aligned: ['주소 칸 왼쪽', '배너 왼쪽', '배너 오른쪽', '창 왼쪽', '창 오른쪽'],
    card: true,
  },
  {
    id: '다운로드 창 일반 VOD 오디오만',
    slug: 'card-vod-audio',
    scenario: () => ({ resolve: { [VOD.url]: VOD } }),
    drive: async (app, env) => {
      await openWindow(app, env, VOD.url);
      const quality = downloadWindow(app.page).getByRole('combobox', { name: new RegExp(`^${t('quality.title')}`) });
      await quality.click();
      await listOf(quality).getByRole('option', { name: new RegExp(t('quality.audioOnly')) }).click();
      await expect(listOf(quality)).toHaveCount(0);
      await env.tick?.(CHECK_DEBOUNCE_MS + 50);
      await enabled(app);
    },
    // 이름 줄의 확장자가 바뀐 모습
    ready: (p) => downloadWindow(p).getByRole('button', { name: t('download.name.a11y', { name: `${VOD.suggestedFileName}.m4a` }), exact: true }),
    settle: settleWindowTop,
    card: true,
  },
  {
    id: '다운로드 창 영상 열기 전',
    slug: 'card-watch-idle',
    scenario: () => ({ resolve: { [VOD.url]: VOD } }),
    drive: async (app, env) => {
      await openWindow(app, env, VOD.url);
      await enabled(app);
    },
    ready: watchStart,
    // 창을 여는 것만으로는 영상을 열지 않는다(PS6·PS8)
    extra: async (p) => {
      expect(await p.evaluate(() => window.__e2e.calls.filter((c) => c.cmd === 'watch_open').length)).toBe(0);
    },
    settle: settleWindowTop,
    card: true,
  },
  {
    id: '다운로드 창 영상 전체(빠른 다시보기)',
    slug: 'card-rewind-default',
    scenario: () => ({ resolve: { [R.url]: R } }),
    drive: async (app, env) => {
      await openWindow(app, env, R.url);
      await enabled(app);
    },
    // 처음에는 [영상 전체]이고 타임라인은 없다
    ready: (p) => downloadWindow(p).getByRole('radio', { name: t('download.whole'), exact: true, checked: true }),
    extra: async (p) => {
      await expect(downloadWindow(p).getByRole('slider')).toHaveCount(0);
    },
    settle: settleWindowTop,
    card: true,
  },
  {
    id: '다운로드 창 영상 보는 중',
    slug: 'card-watch',
    scenario: () => ({ resolve: { [VOD.url]: VOD }, watchSrc: 'data:video/mp4;base64,AAAA' }),
    drive: async (app, env) => {
      await openWindow(app, env, VOD.url);
      // 실제 재생은 하지 않는다: 웹뷰가 mp4를 읽는다고 하고, 자리표시 주소의 media 오류를 앱이 보기 전에 삼킨다
      await app.page.evaluate(() => {
        HTMLMediaElement.prototype.canPlayType = () => 'maybe';
        window.addEventListener('error', (e) => e.target instanceof HTMLMediaElement && e.stopImmediatePropagation(), true);
      });
      await enabled(app);
      await watchStart(app.page).click();
    },
    ready: (p) => downloadWindow(p).locator('video'),
    settle: settleWindowTop,
    card: true,
  },
  {
    id: '다운로드 창 영상을 열지 못함',
    slug: 'card-watch-failed',
    scenario: () => ({ resolve: { [VOD.url]: VOD }, watch: 'error' }),
    drive: async (app, env) => {
      await openWindow(app, env, VOD.url);
      await enabled(app);
      await watchStart(app.page).click();
    },
    ready: (p) => downloadWindow(p).getByText(t('watch.error.body')),
    settle: settleWindowTop,
    card: true,
  },
  {
    id: '다운로드 창 구간을 정함',
    slug: 'card-range',
    scenario: () => ({ resolve: { [R.url]: R } }),
    drive: async (app, env) => {
      await openRange(app, env, R.url);
      // 두 손잡이가 떨어져 있게 넓은 구간을 고른다(붙은 손잡이는 axe 대상 크기 간격에 걸린다)
      await setTimes(app, env, '0:10:00', '2:30:00');
      await enabled(app);
    },
    ready: (p) => downloadWindow(p).getByRole('button', { name: t('download.name.a11y', { name: `${R.suggestedFileName} (0.10.00~2.30.00).mp4` }), exact: true }),
    settle: settleRange,
    card: true,
  },
  {
    // 예약(DC-F7.11, AC-F7-12): 채움은 바닥 줄 [다운로드] 하나이고, 확정 단추가 따로 없다
    id: '다운로드 창 예약',
    slug: 'card-schedule-open',
    scenario: () => ({ resolve: { [R.url]: R } }),
    drive: async (app, env) => {
      await openWindow(app, env, R.url);
      await enabled(app);
      const when = downloadWindow(app.page).getByRole('combobox', { name: new RegExp(`^${t('download.when')}`) });
      await when.click();
      await listOf(when).getByRole('option', { name: t('schedule.confirm'), exact: true }).click();
      await downloadWindow(app.page).getByRole('group', { name: t('download.when.at') }).waitFor();
    },
    ready: (p) => downloadWindow(p).locator('.download-status', { hasText: tRegex('schedule.startsAt') }),
    settle: settleWindowTop,
    card: true,
    extra: async (page) => {
      await expect(downloadWindow(page).getByRole('group', { name: t('download.when.at') }).getByRole('combobox')).toHaveCount(2);
    },
  },
  {
    id: '구간 고르기(재생 전)',
    slug: 'editor-idle',
    scenario: () => ({ resolve: { [R.url]: R }, watchSrc: HLS_PLAYLIST }),
    drive: (app, env) => openRange(app, env, R.url),
    // 그림과 재생 단추, meta 길이로 그린 타임라인, 양 끝 시각과 전체 길이, 할 일 안내
    ready: (p) => downloadWindow(p).getByText(t('download.need')),
    extra: async (p) => {
      await expect(watchStart(p)).toBeVisible();
      await expect(downloadWindow(p).locator('.download-length')).toContainText(formatClock(R.meta.durationSecs!));
      await blocked(p);
    },
    settle: settleRange,
    card: true,
  },
  {
    id: '구간 고르기(영상과 결합)',
    slug: 'editor-coupled',
    scenario: () => ({ resolve: { [R.url]: R }, watchSrc: HLS_PLAYLIST }),
    drive: async (app, env) => {
      await openRange(app, env, R.url);
      await startWatch(app);
      await loadMeta(app.page, 3000);
      await seekTo(app.page, 3000);
      await downloadWindow(app.page).getByRole('button', { name: t('watch.mark.start') }).click();
      await seekTo(app.page, 8400);
      await downloadWindow(app.page).getByRole('button', { name: t('watch.mark.end') }).click();
      await seekTo(app.page, 5400);
      await env.tick?.(CHECK_DEBOUNCE_MS + 50);
      await expect(rangeHandle(app.page, 'start')).toHaveAttribute('aria-valuenow', '3000');
      await enabled(app);
    },
    ready: (p) => rangeHandle(p, 'end').and(p.locator('[aria-valuenow="8400"]')),
    settle: settleRange,
    card: true,
  },
  {
    id: '구간 고르기(조작 줄·반복 켜짐)',
    slug: 'editor-loop-on',
    scenario: () => ({ resolve: { [R.url]: R }, watchSrc: HLS_PLAYLIST }),
    drive: async (app, env) => {
      await openRange(app, env, R.url);
      await startWatch(app);
      await loadMeta(app.page, 3000);
      await setTimes(app, env, '0:50:00', '1:20:00');
      await downloadWindow(app.page).getByRole('button', { name: t('watch.range.loop.label') }).click();
      await enabled(app);
    },
    // 영상에 겹친 조작 줄 일곱과 반복 켜짐(forced는 Highlight 면). 960·720·320
    ready: (p) => downloadWindow(p).getByRole('button', { name: t('watch.range.loop.label') }).and(p.locator('[aria-pressed="true"]')),
    settle: settleRange,
    card: true,
    only: ['라이트 960', '다크 720', 'forced-colors 960', '라이트 320', '아주 크게 320 다크'],
  },
  {
    id: '구간 고르기(조작 줄 coarse, 720×520 확대)',
    slug: 'editor-controls-coarse',
    scenario: () => ({ resolve: { [R.url]: R }, watchSrc: HLS_PLAYLIST }),
    drive: async (app, env) => {
      await openRange(app, env, R.url);
      await startWatch(app);
      await loadMeta(app.page, 3000);
      // 이 Chromium 컨텍스트는 any-pointer: coarse를 켜지 않는다: tokens.css [coarse] 블록과 같은 값을 직접 건다
      await app.page.evaluate(() => {
        const r = document.documentElement.style;
        r.setProperty('--control-h', '40px');
        r.setProperty('--control-h-sm', '40px');
        r.setProperty('--hit-min', '40px');
      });
      await setTimes(app, env, '1:00:00', '2:00:00');
      await zoomEditor(app.page, 0.47, -700);
      await enabled(app);
    },
    // 조작 줄이 영상 폭을 넘치지 않는지(창 안의 가로 스크롤 0은 screens.spec의 공통 검사가 본다)
    ready: (p) => downloadWindow(p).getByRole('scrollbar'),
    extra: async (p) => {
      const out = await downloadWindow(p)
        .locator('.controls')
        .evaluate((el) => {
          const box = el.closest('.download-video')!.getBoundingClientRect();
          return [el, ...el.querySelectorAll('button:not(.download-step)')].filter((e) => e.getBoundingClientRect().left < box.left - 0.5 || e.getBoundingClientRect().right > box.right + 0.5).length;
        });
      expect(out, '영상 밖으로 나간 조작 단추').toBe(0);
    },
    card: true,
    only: ['라이트 720'],
  },
  {
    id: '구간 고르기(타임라인 확대)',
    slug: 'editor-zoomed',
    scenario: () => ({ resolve: { [R.url]: R } }),
    drive: async (app, env) => {
      await openRange(app, env, R.url);
      await setTimes(app, env, '1:00:00', '2:00:00');
      // 구간 가운데(전체의 약 47%)를 중심으로 확대: 범위 막대가 나오고 [타임라인 축소]가 켜지고 두 손잡이가 보이는 범위 안에 있다
      await zoomEditor(app.page, 0.47, -700);
      await enabled(app);
    },
    ready: (p) => downloadWindow(p).getByRole('scrollbar'),
    extra: async (p) => {
      await expect(downloadWindow(p).getByRole('button', { name: t('download.zoomOut') })).not.toHaveAttribute('aria-disabled', 'true');
      for (const h of ['start', 'end'] as const) await expect(rangeHandle(p, h)).toHaveAttribute('data-placement', 'inside');
    },
    settle: settleRange,
    card: true,
  },
  {
    id: '구간 고르기(손잡이 하나가 화면 밖)',
    slug: 'editor-offscreen-end',
    scenario: () => ({ resolve: { [R.url]: R } }),
    drive: async (app, env) => {
      await openRange(app, env, R.url);
      await setTimes(app, env, '0:05:00', '2:30:00');
      // 왼쪽 끝을 중심으로 확대하면 끝 손잡이(2:30:00)는 보이는 범위 오른쪽 밖에서 가장자리에 붙는다
      await zoomEditor(app.page, 0.02, -1200);
      await enabled(app);
    },
    ready: (p) => rangeHandle(p, 'end').and(p.locator('[data-placement="after"]')),
    settle: settleRange,
    card: true,
  },
  {
    id: '구간 고르기(손잡이 둘이 같은 쪽 밖)',
    slug: 'editor-offscreen-both',
    scenario: () => ({ resolve: { [R.url]: R } }),
    drive: async (app, env) => {
      await openRange(app, env, R.url);
      await setTimes(app, env, '0:10:00', '0:40:00');
      // 오른쪽 끝을 중심으로 확대하면 두 손잡이가 모두 왼쪽 밖이라 시간 순서대로 가로로 나란히 선다(DC-46 ②: 시작 칩이 가장자리)
      await zoomEditor(app.page, 0.98, -1200);
      await enabled(app);
    },
    ready: (p) => rangeHandle(p, 'start').and(p.locator('[data-pair="edge"]')),
    settle: settleRange,
    card: true,
  },
  {
    id: '구간 고르기(시각 오류)',
    slug: 'editor-error',
    scenario: () => ({ resolve: { [R.url]: R } }),
    drive: async (app, env) => {
      await openRange(app, env, R.url);
      await setTimes(app, env, '2:00:00', '0:20:00');
    },
    // 오류는 타임라인 아래 안내 줄(role=status)이 말하고 틀린 칸이 가리킨다
    ready: (p) => downloadWindow(p).getByRole('status').filter({ hasText: t('range.error.order') }),
    extra: async (p) => {
      const bad = downloadWindow(p).locator('input[aria-invalid="true"]');
      await expect(bad).toHaveCount(1);
      await expect(bad).toHaveAccessibleDescription(t('range.error.order'));
      await blocked(p);
    },
    settle: settleRange,
    card: true,
  },
  {
    id: '구간 고르기(네이티브 m3u8 대체)',
    slug: 'editor-native',
    scenario: () => ({ resolve: { [R.url]: R }, watchSrc: HLS_PLAYLIST }),
    drive: async (app, env) => {
      await openRange(app, env, R.url);
      // 네이티브 경로는 playlist 주소를 video src로 쓴다: 응답을 끝내 쥐고 있어 이름 풀이 실패가 console.error로 남지 않게 한다
      await app.page.route(HLS_PLAYLIST, () => new Promise<void>(() => {}));
      // hls.js를 못 쓰고 네이티브 m3u8을 읽는 웹뷰를 흉내 낸다(media 오류는 앱이 보기 전에 삼킨다)
      await app.page.evaluate(() => {
        (window as unknown as { MediaSource?: unknown }).MediaSource = undefined;
        HTMLMediaElement.prototype.canPlayType = (type: string) => (type === 'application/vnd.apple.mpegurl' ? 'maybe' : '');
        window.addEventListener('error', (e) => e.target instanceof HTMLMediaElement && e.stopImmediatePropagation(), true);
      });
      await watchStart(app.page).click();
    },
    ready: (p) => downloadWindow(p).getByText(t('rangeEditor.uncoupled.body')),
    settle: settleRange,
    card: true,
  },
  {
    id: '구간 고르기(영상을 열지 못함)',
    slug: 'editor-failed',
    scenario: () => ({ resolve: { [R.url]: R }, watch: 'error' }),
    drive: async (app, env) => {
      await openRange(app, env, R.url);
      await watchStart(app.page).click();
    },
    ready: (p) => downloadWindow(p).getByText(t('watch.error.body')),
    settle: settleRange,
    card: true,
  },
  {
    id: '구간 고르기(길이 모름)',
    slug: 'editor-no-length',
    scenario: () => {
      const r = resolved({ meta: { ...R.meta, durationSecs: null } });
      return { resolve: { [r.url]: r } };
    },
    drive: (app, env) => openRange(app, env, R.url),
    ready: (p) => downloadWindow(p).getByText(t('rangeEditor.noLength.body')),
    settle: settleRange,
    card: true,
  },
  {
    id: '다운로드 창 영상 전체(길이 모름)',
    slug: 'card-range-unknown',
    scenario: () => {
      const r = resolved({ meta: { ...R.meta, durationSecs: null } });
      return { resolve: { [r.url]: r } };
    },
    drive: async (app, env) => {
      await openWindow(app, env, R.url);
      await enabled(app);
    },
    // 길이를 몰라도 구간을 고를 수 있다
    ready: (p) => downloadWindow(p).getByRole('radio', { name: t('range.label'), exact: true, disabled: false }),
    settle: settleWindowTop,
    card: true,
  },
  {
    id: '작업 목록 구간',
    slug: 'jobs-range',
    scenario: () => ({
      jobs: [
        job(1, { title: '구간 받는 영상', status: 'running', progress: prog(), range: { startMs: 600000, endMs: 1200000 } }),
        job(2, { title: '끝까지 받은 구간', status: 'completed', range: { startMs: 600000, endMs: null } }),
      ],
    }),
    drive: openJobs,
    ready: (p) => p.getByRole('article', { name: jobRowName('구간 받는 영상') }),
  },
  {
    id: '작업 목록(상태 전부)',
    slug: 'jobs-all',
    // 잠자기 방지 줄(UI 개편 DC-58)도 이 장면에서 본다: 셸이 보호를 얻은 상태(keep-awake true)
    // 받는 중 생방송 행 하나를 더한다([녹화 마치기]가 ⋯ 밖·[취소] 앞, UI 개편 DC-69 T69.6)
    scenario: (_env, now) => ({
      auth: SIGNED_IN,
      jobs: [...jobStateSet(true, now), job(30, { title: '녹화 중인 방송', kind: 'live', playbackKind: 'live', status: 'running', progress: liveProg() })],
      keepAwake: true,
    }),
    drive: openJobs,
    ready: (p) => p.getByRole('article', { name: jobRowName(SAME_PREFIX_TITLES[0]) }),
    aligned: ['배너 왼쪽', '배너 오른쪽', '툴바 끝 요소', '다운로드 목록 왼쪽', '다운로드 목록 오른쪽'],
  },
  {
    id: '작업 목록(완료 12개 접힘)',
    slug: 'jobs-folded',
    scenario: (_env, now) => ({ jobs: finishedSet(12) }),
    drive: openJobs,
    ready: (p) => p.getByRole('button', { name: new RegExp(`^${t('list.group.finished', { n: 12 })}`) }),
  },
  {
    id: '작업 목록(완료 12개 펼침)',
    slug: 'jobs-open',
    scenario: (_env, now) => ({ jobs: finishedSet(12) }),
    drive: async (app) => {
      await openJobs(app);
      await app.page.getByRole('button', { name: new RegExp(`^${t('list.group.finished', { n: 12 })}`) }).click();
    },
    ready: (p) => p.getByRole('article', { name: jobRowName('완료한 영상 1') }),
  },
  {
    id: '작업 목록(토스트)',
    slug: 'jobs-toast',
    scenario: (_env, now) => ({ jobs: jobStateSet(false, now) }),
    drive: openJobs,
    ready: (p) => p.getByRole('article', { name: jobRowName(SAME_PREFIX_TITLES[0]) }),
    // 목록 맨 위 행의 [⋯] › 주소 복사 → 토스트 하나(목록을 지우지 않는다). 복사 성공은 토스트가 없으므로(DC-16 T16.2) 실패 토스트(danger)를 띄운다
    toastAction: async (app) => {
      // 클립보드 권한은 러너마다 다르다: 쓰기를 늘 실패로 고정해 촬영을 결정적으로 만든다
      await app.page.evaluate(() => {
        Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: () => Promise.reject(new Error('합성 거부')) } });
      });
      // 전에는 첫 화면 아래에 있는 행(SAME_PREFIX_TITLES[0], 목록 맨 끝)의 [⋯]를 눌렀다. Playwright click의 자체 스크롤
      // (scrollIntoViewIfNeeded)이 앞 단계가 남긴 자리에 따라 멈추는 곳이 달라 sticky/cut이 3~13으로 흔들렸다(M2b 리뷰 넘김).
      // 목록 맨 위 행의 [⋯]를 사용자 Tab과 같은 브라우저 포커스 스크롤로 보이게 한 뒤 누른다(보이면 스크롤 0). 그 뒤 메뉴 닫힘·포커스 복귀·
      // 토스트 바닥 여백이 만든 목록 자리는 되돌리지 않고 그대로 잰다(M9 리뷰 D8: 결과를 지우면 토스트 때문에 목록이 튀는 퇴행을 못 본다)
      const moreName = new RegExp(`${t('a11y.more', { title: '\u0000' }).split('\u0000')[1]}$`);
      const more = app.page.locator('.job-list > li').first().getByRole('button', { name: moreName });
      await more.evaluate((el) => (el as HTMLElement).focus());
      await more.click();
      await app.page.getByRole('menuitem', { name: t('action.copyUrl') }).click();
      await app.page.locator('.notice-toast').first().waitFor();
    },
    alignedToast: ['토스트 왼쪽', '토스트 오른쪽'],
  },
  {
    id: '설정',
    slug: 'settings',
    scenario: (_env, now) => ({ auth: SIGNED_IN, update: { available: AVAILABLE } }),
    drive: async (app) => {
      await open(app.page, t('header.settings')).click();
    },
    ready: (p) => p.getByRole('heading', { name: t('header.settings'), level: 1 }),
    extra: async (p) => {
      await expect(p.getByText(t('settings.theme'), { exact: true })).toHaveCount(1);
    },
  },
  ...(['macos', 'linux', 'windows'] as const).map(
    (os): Screen => ({
      id: `설정(${os})`,
      slug: `settings-${os}`,
      os,
      scenario: () => ({ auth: SIGNED_IN, update: { available: AVAILABLE } }),
      drive: async (app) => {
        await open(app.page, t('header.settings')).click();
      },
      ready: (p) => p.getByRole('heading', { name: t('header.settings'), level: 1 }),
      extra: async (p) => {
        await expect(p.getByText(t('settings.theme'), { exact: true })).toHaveCount(1);
        await expect(p.getByRole('button', { name: revealLabel(os), exact: true })).toBeVisible();
      },
      only: ['라이트 720', '다크 960'],
    }),
  ),
  ...(['view', 'notifications'] as const).map(
    (pane): Screen => ({
      id: `설정(${pane})`,
      slug: `settings-${pane}`,
      scenario: () => ({ auth: SIGNED_IN }),
      drive: async (app) => {
        await open(app.page, t('header.settings')).click();
        await openPane(app.page, pane);
      },
      ready: (p) => p.locator(`[data-settings-pane="${pane}"]`),
    }),
  ),
  {
    id: '설정(편집자)',
    slug: 'settings-editors',
    scenario: (_env, now) => ({
      auth: { ...SIGNED_IN, delegatedChannels: [{ channelId: DELEGATED_ID, channelName: '맡긴 채널' }] },
      editors: {
        editors: [
          { channelId: EDITOR_ID, channelName: '편집자 하나', since: now - 13 * 86400, status: 'active' },
          { channelId: EDITOR2_ID, channelName: '편집자 둘', since: now - 86400, status: 'pending' },
        ],
        delegatedChannels: [{ channelId: DELEGATED_ID, channelName: '맡긴 채널', since: now - 13 * 86400 }],
        pendingInviteUntil: null,
        editorsMax: 10,
        delegationsMax: 20,
      },
    }),
    drive: async (app) => {
      await open(app.page, t('header.settings')).click();
      await openPane(app.page, 'account');
      await open(app.page, t('editors.invite.make')).click();
    },
    ready: (p) => p.getByRole('textbox', { name: t('editors.invite.label') }),
    only: ['라이트 720', '다크 960', '아주 크게 320 다크'],
  },
  {
    id: '다운로드 창(남의 영상)',
    slug: 'card-not-own',
    scenario: (_env, now) => ({
      auth: { ...SIGNED_IN, delegationsCheckedAt: now - 3600 },
      resolve: { [NOT_OWN.url]: NOT_OWN },
    }),
    drive: (app, env) => openWindow(app, env, NOT_OWN.url),
    ready: (p) => downloadWindow(p).getByRole('heading', { name: NOT_OWN.meta.title }),
    // 내 채널 영상이 아니면 막힌다
    extra: async (p) => {
      await expect(downloadGo(p)).toHaveAttribute('aria-disabled', 'true');
    },
    settle: settleWindowTop,
    card: true,
  },
  {
    // slug는 기준선·하네스 비교를 이어 가려고 그대로 둔다('고급' 절은 UI 개편 DC-74로 없어졌고 지금은 계정 절의 쿠키 펼침 행)
    id: '설정(네이버 로그인 정보 펼침)',
    slug: 'settings-advanced',
    scenario: (_env, now) => ({}),
    drive: async (app) => {
      await open(app.page, t('header.settings')).click();
      await openPane(app.page, 'account');
      await app.page.locator('summary', { hasText: t('dialog.legacy.item.cookies') }).click();
    },
    ready: (p) => p.getByLabel('NID_AUT', { exact: true }),
    only: ['라이트 720', '다크 960', '아주 크게 320 다크'],
  },
  // 설정 › 정보 [복사할 내용] 펼침(F3-M4, DC-F3.3 AC-F3-07): 접힘·펼침 두 장면. 정보 절을 화면 위로 올려 잰다
  {
    id: '설정 정보(복사할 내용 접힘)',
    slug: 'about-diag',
    scenario: (_env, now) => ({ auth: SIGNED_IN }),
    drive: async (app) => {
      await open(app.page, t('header.settings')).click();
      await openPane(app.page, 'about');
    },
    ready: (p) => p.locator('summary', { hasText: t('about.preview.title') }),
    settle: settleAbout,
  },
  {
    id: '설정 정보(복사할 내용 펼침)',
    slug: 'about-diag-open',
    scenario: (_env, now) => ({ auth: SIGNED_IN }),
    drive: async (app) => {
      await open(app.page, t('header.settings')).click();
      await openPane(app.page, 'about');
      await app.page.locator('summary', { hasText: t('about.preview.title') }).click();
    },
    ready: (p) => p.locator('pre.report-block'),
    settle: settleAbout,
  },
  // B6 비정상 종료 안내(f1 F1-M4, AC-F1-15: 하네스 banner-b6의 axe·one-line/wrap·target-size). 자동 보내기 꺼짐 + 미정 기록이라
  // [관리자에게 보내기…](C-f1-10, F2-M4)가 붙은 모양(동작 둘 + ✕). 제목 한 줄은 넓은 창 한 줄 목록(ONE_LINE_WIDE, C-f1-1)이 본다
  {
    id: '비정상 종료 안내(B6)',
    slug: 'banner-b6',
    scenario: (_env, now) => ({
      auth: SIGNED_IN,
      info: { crashNotice: { crash: { exit: 'panic', panickedAt: now - 3600, location: 'crates/shell/src/app.rs:42' }, acknowledged: false, send: 'pending', autoEligible: true } },
    }),
    ready: (p) => p.getByText(t('crash.banner.title'), { exact: true }),
    aligned: ['주소 칸 왼쪽', '배너 왼쪽', '배너 오른쪽'],
  },
  {
    id: '로그인 처음',
    slug: 'login-idle',
    scenario: (_env, now) => ({ auth: auth({ state: 'signedOut' }) }),
    ready: (p) => p.getByRole('heading', { name: t('auth.signedOut.title') }),
    login: true,
  },
  {
    id: '로그인 대기',
    slug: 'login-pending',
    scenario: (_env, now) => ({
      auth: auth({ state: 'pending', pending: { expiresAt: now + 590 } }),
      jobs: [job(1, { title: '받는 중인 영상', status: 'running', progress: prog() })],
    }),
    ready: (p) => p.getByRole('heading', { name: t('auth.pending.title') }),
  },
  {
    id: '로그인 대기(지연)',
    slug: 'login-stuck',
    scenario: (_env, now) => ({ auth: auth({ state: 'pending', pending: { expiresAt: now + 500 } }) }),
    ready: (p) => p.getByText(t('auth.pending.stuck')),
  },
  {
    id: '로그인 거부',
    slug: 'login-denied',
    scenario: (_env, now) => ({ auth: auth({ state: 'denied', channelName: '테스트 채널' }) }),
    ready: (p) => p.getByRole('heading', { name: t('auth.denied.title') }),
  },
  {
    id: '로그인 거부(하루 상한)',
    slug: 'login-daily-limit',
    scenario: (_env, now) => ({ auth: auth({ state: 'denied', reason: 'dailyLimit', channelName: '테스트 채널' }) }),
    ready: (p) => p.getByRole('heading', { name: t('auth.dailyLimit.title') }),
  },
  {
    id: '로그인 거부(차단)',
    slug: 'login-blocked',
    scenario: (_env, now) => ({ auth: auth({ state: 'denied', reason: 'blocked', channelName: '테스트 채널' }) }),
    ready: (p) => p.getByRole('heading', { name: t('auth.blocked.title') }),
  },
  {
    id: 'D1 닫기 확인',
    slug: 'dialog-d1',
    scenario: (_env, now) => ({}),
    drive: async (app) => {
      await app.ctl((c, p) => c.emit('close-requested', p), { running: 2 });
    },
    ready: (p) => p.getByRole('alertdialog', { name: t('dialog.close.title') }),
    dialog: true,
  },
  {
    id: 'D2 취소 확인',
    slug: 'dialog-d2',
    scenario: (_env, now) => ({ jobs: [job(1, { title: '받는 중인 영상', status: 'running', progress: prog(), partialBytes: 2_469_606_195 })] }),
    drive: async (app) => {
      await openJobs(app);
      await pickMenu(app.page.locator('article[data-job-id]').first(), t('common.cancel'));
    },
    ready: (p) => p.getByRole('alertdialog', { name: t('dialog.cancel.title', { title: '받는 중인 영상' }) }),
    dialog: true,
  },
  {
    id: 'D8 녹화 마치기 확인',
    slug: 'dialog-d8',
    scenario: (_env, now) => ({
      jobs: [job(1, { title: '녹화 중인 방송', kind: 'live', playbackKind: 'live', status: 'running', progress: liveProg() })],
    }),
    drive: async (app) => {
      await openJobs(app);
      await jobButton(app.page, t('action.stopRecording')).click();
    },
    ready: (p) => p.getByRole('alertdialog', { name: t('dialog.stopLive.title', { title: '녹화 중인 방송' }) }),
    dialog: true,
  },
  {
    // f6 D9(DC-F6.13, AC-F6-17 갤러리 1장): 셸 1초 틱을 멈춰 점검·촬영 도중 남은 초가 줄거나 실행돼 닫히지 않게 한다
    id: 'D9 끝난 뒤 끄기 카운트다운',
    slug: 'dialog-d9',
    scenario: () => ({ afterAction: { choice: 'shutDown', freeze: true } }),
    drive: async (app) => {
      await app.ctl((c) => c.fireAfterAction(), null);
    },
    ready: (p) => p.getByRole('alertdialog', { name: t('dialog.afterDoneShutdown.title') }),
    dialog: true,
  },
  {
    // f6 목록 제목 줄 Select(DC-F6.1·F6.4, AC-F6-16): 잠재우기를 고른 채 끄기는 고를 수 없음(Linux logind 허락 없음) → 이유 줄 + 상태 줄
    id: '목록 제목 줄 모두 마친 뒤 동작',
    slug: 'jobs-after-action',
    os: 'linux',
    scenario: () => ({
      afterAction: { choice: 'sleep', shutDown: 'notPermitted' },
      jobs: [
        job(1, { title: '받는 중인 영상', status: 'running', progress: prog() }),
        job(2, { title: '받은 영상', status: 'completed', finalBytes: 1_234_567_890 }),
      ],
    }),
    drive: openJobs,
    ready: (p) => p.getByRole('combobox', { name: t('afterDone.label') }),
  },
  {
    // UI 개편 DC-71: 예전 설정 가져오기는 대화상자가 아니라 홈 안 알림이다(옛 장면 dialog-d3)
    id: '홈 예전 설정 가져오기 알림',
    slug: 'home-legacy',
    scenario: (_env, now) => ({ info: { legacyCandidate: { dir: '/e2e/legacy', hasCookies: true, cookiesOff: false } } }),
    ready: (p) => p.locator('.legacy-notice'),
  },
  {
    id: 'D4 로그아웃 확인',
    slug: 'dialog-d4',
    // 받는 작업이 있을 때(본문 두 조각, DC-72). 없을 때는 하네스 x-dialog-d4-no-jobs
    scenario: (_env, now) => ({ auth: SIGNED_IN, jobs: [job(1, { title: '받는 중인 영상', status: 'running', progress: prog() })] }),
    drive: async (app) => {
      // 툴바 계정 메뉴 › [로그아웃…](app.md 구현 중 변경 960)
      await app.page.locator('header [data-account-button]').click();
      await app.page.getByRole('menuitem', { name: t('account.logout') }).click();
    },
    ready: (p) => p.getByRole('alertdialog', { name: t('dialog.logout.title') }),
    dialog: true,
  },
  {
    id: 'D5 업데이트 확인',
    slug: 'dialog-d5',
    scenario: (_env, now) => ({ auth: SIGNED_IN, update: { available: AVAILABLE, running: 1 } }),
    drive: async (app) => {
      await open(app.page, t('update.install')).click();
    },
    ready: (p) => p.getByRole('alertdialog', { name: t('dialog.update.title') }),
    dialog: true,
  },
  {
    id: '업데이트 바뀐 점 펼침',
    slug: 'update-notes',
    scenario: (_env, now) => ({ auth: SIGNED_IN, update: { available: AVAILABLE_NOTES } }),
    drive: async (app) => {
      // 접는 줄은 네이티브 <summary>라 버튼 역할이 아니다
      await app.page.getByText(t('update.notes.title'), { exact: true }).click();
    },
    ready: (p) => p.getByRole('listitem').filter({ hasText: '구간을 고르는 화면이 빨라졌어요' }),
  },
  {
    id: 'D7 덮어쓰기 확인',
    slug: 'dialog-d7',
    scenario: (_env, now) => ({ jobs: [job(1, { title: '같은 이름이 있어 받지 않은 영상', status: 'skipped', output: '/e2e/videos/같은 이름.mp4', finishedAt: 1_767_322_800 })] }),
    drive: async (app) => {
      await openJobs(app);
      await pickMenu(app.page.locator('article[data-job-id]').first(), t('action.overwriteAndDownload'));
    },
    ready: (p) => p.getByRole('alertdialog', { name: t('dialog.overwrite.title') }),
    dialog: true,
  },
  // D10 크래시 보고 동의 이번 건 판(f2 F2-M4, AC-F2-17·19: 하네스 dialog/*·axe·overflow/fixed-y). B6 [관리자에게 보내기…]로 연다
  {
    id: 'D10 크래시 보고 동의',
    slug: 'dialog-d10',
    scenario: (_env, now) => ({
      auth: SIGNED_IN,
      info: { crashNotice: { crash: { exit: 'panic', panickedAt: now - 3600, location: 'crates/shell/src/app.rs:42' }, acknowledged: false, send: 'pending', autoEligible: true } },
    }),
    drive: async (app) => {
      await open(app.page, t('crash.review')).click();
    },
    ready: (p) => p.getByRole('alertdialog', { name: t('crash.consent.title') }),
    dialog: true,
  },
  // 내 파일(app.md 구현 중 변경 990): 줄 상태 다섯, 찾은 것 없음, 파일 창
  {
    id: '내 파일',
    slug: 'files',
    scenario: (_env, now) => filesScenario(now),
    drive: openFiles,
    ready: (p) => p.getByRole('heading', { name: t('files.title'), level: 1 }),
  },
  {
    id: '내 파일: 찾은 것 없음',
    slug: 'files-none',
    scenario: (_env, now) => filesScenario(now),
    drive: async (app) => {
      await openFiles(app);
      await pick(app.page.getByRole('combobox', { name: t('common.kind') }), t('kind.clip'));
      await app.page.getByRole('searchbox', { name: t('files.search') }).fill('없는 말');
    },
    ready: (p) => p.getByRole('heading', { name: t('files.empty.title') }),
  },
  {
    id: '파일 창: 파일 없음',
    slug: 'files-window',
    scenario: (_env, now) => filesScenario(now),
    drive: async (app) => {
      await openFiles(app);
      const lost = app.page.getByRole('button', { name: t('file.notFound') });
      // 화면에 들어온 줄만 확인한다
      await app.page.locator('[data-file="4"]').scrollIntoViewIfNeeded();
      await lost.click();
    },
    ready: (p) => p.getByRole('dialog', { name: t('file.dialog.title') }),
  },
];

/** 안내의 닉네임 단계와 말풍선은 고를 채널이 더 있을 때만 나온다 */
const OTHER_CHANNELS: ChannelRefDto[] = [{ channelId: DELEGATED_ID, channelName: '맡은 채널' }];
/** 영상 넷과 클립 둘이 있는 본인 채널. 첫 영상은 주소로도 열린다(다운로드 창) */
function channelScenario(over: ChannelScenario = {}, delegatedChannels: ChannelRefDto[] = []): Scenario {
  const nos = [4, 3, 2, 1];
  return {
    auth: { ...SIGNED_IN, delegatedChannels },
    channels: { [MY_CHANNEL_ID]: { videos: channelVideos(nos), clips: [{ clips: channelClips(['a', 'b']).clips }], ...over } },
    resolve: Object.fromEntries(
      nos.map((n) => {
        const url = `https://chzzk.naver.com/video/${n}`;
        return [url, resolved({ url, content: { kind: 'video', videoNo: n }, ownership: 'own' })];
      }),
    ),
  };
}
const recordedLive = (id: number) =>
  libraryRecord(id, {
    title: `녹화한 방송 ${id}`,
    content: { kind: 'live', channelId: MY_CHANNEL_ID },
    channelId: MY_CHANNEL_ID,
    origin: 'recorded',
    playbackKind: 'live',
    broadcastAt: `2025-12-${id} 20:00:00`,
    live: { liveId: id, startedAt: null, end: { reason: 'ended', gaps: 0 } },
  });
/** 둘러보기를 시작해 [건너뛰기]로 마지막에 적은 단계까지 간다. 말풍선은 다음 프레임에 자리를 잡으므로 가짜 시계에서는 흘려보낸다 */
async function guideTo(app: App, env: Env, steps: CopyKey[]): Promise<void> {
  await open(app.page, t('guide.start')).click();
  for (const [i, key] of steps.entries()) {
    if (i > 0) await open(app.page, t('guide.skip')).click();
    const heading = app.page.locator('.callout').getByRole('heading', { name: t(key), exact: true });
    await expect(async () => {
      await env.tick?.(100);
      await expect(heading).toBeVisible({ timeout: 200 });
    }).toPass({ timeout: 10_000 });
  }
}
function filesScenario(now: number): Scenario {
  const rec = (id: number, title: string, over: Partial<LibraryRecordDto> = {}) =>
    libraryRecord(id, { title, channelName: '테스트 채널', channelId: MY_CHANNEL_ID, drive: 'E:', finishedAt: now + id, broadcastAt: '2025-12-20 20:00:00', ...over });
  return {
    auth: SIGNED_IN,
    library: [
      rec(5, WORST_TITLE, { range: { startMs: 60_000, endMs: 120_000 } }),
      rec(4, '옮긴 파일'),
      rec(3, '다른 영상으로 바뀐 파일'),
      rec(2, '드라이브를 뺀 파일'),
      rec(1, '녹화한 방송', { origin: 'recorded', playbackKind: 'live', content: { kind: 'live', channelId: MY_CHANNEL_ID } }),
    ],
    libraryFiles: { 4: 'missing', 3: 'different', 2: 'driveMissing' },
  };
}
async function openFiles(app: App): Promise<void> {
  await app.page.locator('[data-view-button="files"]').click();
}


export function scenarioFor(screen: Screen, env: Env, now = Math.floor(Date.now() / 1000)): Scenario {
  const s = screen.scenario(env, now);
  return { ...s, platform: screen.os ?? env.os, settings: { ...s.settings, textScale: env.xlarge ? 'x-large' : 'default' } };
}

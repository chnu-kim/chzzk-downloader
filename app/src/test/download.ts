// 다운로드 창 시험의 도우미: 가짜 셸 명령, 가짜 hls.js, jsdom에 없는 영상 재생. 창은 스토어로 연다(카드가 하는 일과 같다).
import { mockIPC } from '@tauri-apps/api/mocks';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { tick } from 'svelte';
import { expect, vi } from 'vitest';
import type { AppError, EnqueueRequest, ResolvedDto, SettingsDto } from '../lib/bindings';
import DownloadDialog from '../lib/components/download/DownloadDialog.svelte';
import { t } from '../lib/copy/ko';
import { channels } from '../lib/stores/channels.svelte';
import { download } from '../lib/stores/download.svelte';
import { emptyJobs } from '../lib/stores/jobs.apply';
import { jobs } from '../lib/stores/jobs.svelte';
import { library } from '../lib/stores/library.svelte';
import { platform } from '../lib/stores/platform.svelte';
import { resolver } from '../lib/stores/resolve.svelte';
import { settings } from '../lib/stores/settings.svelte';
import { toasts } from '../lib/stores/toast.svelte';
import { ui } from '../lib/stores/ui.svelte';
import { check, resolved, settingsDto } from './fixtures';

export const SID = 'ab'.repeat(16);
export const appError = (code: AppError['code'], over: Partial<AppError> = {}): AppError => ({ code, message: code, stage: null, resumable: false, payload: null, ...over });

// ---- 셸 ----
type Args = Record<string, unknown>;
type Answer = (args: Args) => unknown;
let answers: Record<string, Answer> = {};
let log: { cmd: string; args: Args }[] = [];

/** 그 명령의 답을 바꾼다. 던지면 거절이다 */
export const on = (cmd: string, answer: Answer) => (answers[cmd] = answer);
export const fail = (cmd: string, code: AppError['code'], over: Partial<AppError> = {}) =>
  on(cmd, () => {
    throw appError(code, over);
  });
/** 그 명령을 부른 인자들 */
export const sent = <T = Args>(cmd: string): T[] => log.filter((c) => c.cmd === cmd).map((c) => c.args as T);
export const enqueued = () => sent<{ req: EnqueueRequest }>('enqueue').map((a) => a.req);

/** 시험마다 처음으로: beforeEach에서 부른다 */
export function reset(over: Partial<SettingsDto> = {}) {
  log = [];
  hls.length = 0;
  FakeHls.supported = true;
  settings.dto = settingsDto(over);
  answers = {
    resolve: (a) => resolved({ url: a.url as string }),
    check_output: (a) => check({ fileName: a.fileName as string }),
    enqueue: () => null,
    get_settings: () => settings.dto,
    update_settings: (a) => ({ ...settings.dto, ...(a.patch as object) }),
    pick_folder: () => null,
    watch_open: () => ({ id: SID, kind: 'hls', src: `watch://localhost/${SID}/pl.m3u8` }),
    check_library_files: () => [],
  };
  mockIPC((cmd, args) => {
    log.push({ cmd, args: (args ?? {}) as Args });
    return answers[cmd]?.((args ?? {}) as Args) ?? null;
  });
  jobs.state = emptyJobs();
  library.records = [];
  channels.reset();
  platform.set('linux');
  void toasts.clear();
}
/** afterEach에서 부른다(cleanup 뒤) */
export function done() {
  download.close({ quiet: true });
  resolver.close();
  ui.downloadOpen = false;
  ui.view = 'home';
  vi.restoreAllMocks();
}

// ---- hls.js ----
export class FakeHls {
  static supported = true;
  static isSupported = () => FakeHls.supported;
  static Events = { ERROR: 'hlsError', LEVEL_LOADED: 'hlsLevelLoaded' };
  #handlers = new Map<string, (event: string, data: unknown) => void>();
  currentLevel = -1;
  loadSource = vi.fn();
  attachMedia = vi.fn();
  destroy = vi.fn();
  constructor() {
    hls.push(this);
  }
  on(event: string, handler: (event: string, data: unknown) => void) {
    this.#handlers.set(event, handler);
  }
  emit(event: string, data: unknown) {
    this.#handlers.get(event)?.(event, data);
  }
}
/** 만들어진 순서대로 */
export const hls: FakeHls[] = [];

// ---- 창 ----
let nextNo = 7_000_000;
/** 처음 여는 영상. 번호가 매번 달라 앞 시험에서 고르던 값(영상마다 앱이 켜진 동안 남는다)이 따라오지 않는다 */
export function fresh(over: Partial<ResolvedDto> = {}, make: (over: Partial<ResolvedDto>) => ResolvedDto = resolved): ResolvedDto {
  const videoNo = (nextNo += 1);
  return make({ url: `https://chzzk.naver.com/video/${videoNo}`, content: { kind: 'video', videoNo }, ...over });
}
/** 주소로 연 것처럼 띄운다. 넣기 전의 다시 확인도 같은 영상을 돌려준다(다른 답은 띄운 뒤 `on('resolve')`로) */
export async function openDialog(view: ResolvedDto = fresh()) {
  on('resolve', () => view);
  const user = userEvent.setup();
  const utils = render(DownloadDialog);
  download.openResolved(view);
  await screen.findByRole('dialog');
  await tick();
  return { user, ...utils };
}
export const dialog = () => screen.getByRole('dialog');
export const goButton = (name: string = t('card.download')) => within(document.querySelector<HTMLElement>('.download-foot')!).getByRole('button', { name });
/** 이름 검사까지 끝나 누를 수 있을 때까지 기다린다 */
export async function ready(name?: string) {
  await waitFor(() => expect(goButton(name)).not.toHaveAttribute('aria-disabled', 'true'));
  return goButton(name);
}
export const rangeRadio = () => screen.getByRole('radio', { name: t('range.label') });
export const wholeRadio = () => screen.getByRole('radio', { name: t('download.whole') });
export const field = (which: 'start' | 'end') => screen.getByRole('textbox', { name: t(`download.${which}`) }) as HTMLInputElement;
export const handle = (which: 'start' | 'end') => screen.getByRole('slider', { name: t(`download.handle.${which}`) });
export const position = () => screen.getByRole('slider', { name: t('rangeEditor.position.label') });
export const hint = () => document.querySelector<HTMLElement>('.hint')!;

/** 시각을 적고 칸을 떠난다 */
export async function typeTimes(start: string | null, end: string | null) {
  for (const [f, text] of [['start', start], ['end', end]] as const) {
    if (text === null) continue;
    await fireEvent.focus(field(f));
    await fireEvent.input(field(f), { target: { value: text } });
    await fireEvent.blur(field(f));
  }
}

/** jsdom은 배치를 하지 않는다: 모든 요소가 왼쪽 0, 폭 600이라 10분짜리 영상의 1px이 1초다 */
export function flatRects() {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
    () => ({ left: 0, top: 0, right: 600, bottom: 24, width: 600, height: 24, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect,
  );
}

// ---- 영상 ----
/** `currentTime` 쓰기를 세는 가짜 재생. 부른 `play`·`pause`는 브라우저처럼 이벤트로 돌아온다 */
export function fakeVideo(duration = 600, time = 0) {
  const v = document.querySelector('video')!;
  let at = time;
  let paused = true;
  let ended = false;
  const writes: number[] = [];
  Object.defineProperty(v, 'currentTime', { configurable: true, get: () => at, set: (x: number) => (writes.push(x), (at = x)) });
  Object.defineProperty(v, 'duration', { configurable: true, get: () => duration });
  Object.defineProperty(v, 'ended', { configurable: true, get: () => ended });
  Object.defineProperty(v, 'paused', { configurable: true, get: () => paused });
  const play = vi.fn(() => {
    paused = false;
    v.dispatchEvent(new Event('play'));
    return Promise.resolve();
  });
  const pause = vi.fn(() => {
    paused = true;
    v.dispatchEvent(new Event('pause'));
  });
  Object.assign(v, { play, pause });
  return {
    v,
    writes,
    play,
    pause,
    /** 재생이 그 시각에 닿았다 */
    async at(secs: number, event: 'timeupdate' | 'seeked' | 'ended' | 'pause' = 'timeupdate') {
      at = secs;
      if (event === 'ended') ended = true;
      await fireEvent(v, new Event(event));
    },
  };
}

/** 재생 단추로 열고 메타데이터까지 읽은 상태 */
export async function watch(user: ReturnType<typeof userEvent.setup>, duration = 600, time = 0) {
  await user.click(screen.getByRole('button', { name: new RegExp(`${t('watch.start.label')}$`) }));
  return attached(duration, time);
}
/** 이미 여는 중인 영상이 붙고 메타데이터를 읽었다 */
export async function attached(duration = 600, time = 0) {
  await waitFor(() => expect(hls.at(-1)?.attachMedia).toHaveBeenCalled());
  // 창이 스스로 부르는 재생까지 지나간 뒤에 바꿔 낀다
  await new Promise((ok) => setTimeout(ok));
  const m = fakeVideo(duration, time);
  await fireEvent(m.v, new Event('loadedmetadata'));
  return m;
}
export const controls = () => screen.getByRole('group', { name: t('rangeEditor.controls.label') });
export const control = (name: string) => within(controls()).getByRole('button', { name });

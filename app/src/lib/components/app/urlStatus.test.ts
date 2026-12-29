// 주소 칸과 그 아래 면(계약 30 가-3). 위 막대째 그려 본다: 두 부품이 불러오는 중을 함께 판단한다.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MINE, THEIRS } from '../../../test/channelFixtures';
import { resolved, settingsDto } from '../../../test/fixtures';
import { err, signedInAs } from '../../../test/jobFixtures';
import type { ErrorCode } from '../../bindings';
import { actionLabel, errorCopy } from '../../copy/errors';
import { t } from '../../copy/ko';
import { URL_STATUS_ID, URL_STATUS_SLOT_ID, urlFieldInvalid } from '../../receive';
import { LOADER_DELAY_MS } from '../../timing';

vi.mock('../../api', () => ({
  resolve: vi.fn(),
  clipboardLink: vi.fn(),
  editorsList: vi.fn(async () => ({})),
  listChannels: vi.fn(async () => []),
}));
const api = await import('../../api');
const { default: AppHeader } = await import('./AppHeader.svelte');
const { default: GlobalShortcuts } = await import('./GlobalShortcuts.svelte');
const { forgetUrlStatus } = await import('./UrlStatus.svelte');
const { auth } = await import('../../stores/auth.svelte');
const { channels } = await import('../../stores/channels.svelte');
const { download } = await import('../../stores/download.svelte');
const { jobs } = await import('../../stores/jobs.svelte');
const { resolver } = await import('../../stores/resolve.svelte');
const { settings } = await import('../../stores/settings.svelte');
const { ui } = await import('../../stores/ui.svelte');

const URL = 'https://chzzk.naver.com/video/1';
const LINK = 'https://chzzk.naver.com/video/42';
const show = () => render(AppHeader, { view: ui.view, locked: false, onsettings: () => {}, onback: () => {} });
const input = () => screen.getByLabelText<HTMLInputElement>(t('url.label'));
const load = () => screen.getByRole('button', { name: t('common.load') });
const status = () => document.getElementById(URL_STATUS_ID)!;
const slot = () => document.getElementById(URL_STATUS_SLOT_ID)!;
const band = () => screen.queryByRole('group', { name: t('url.clipboard.title') });

let open: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(api.clipboardLink).mockResolvedValue(null);
  vi.mocked(api.resolve).mockResolvedValue(resolved());
  forgetUrlStatus();
  resolver.finish();
  settings.dto = settingsDto();
  auth.status = signedInAs(MINE.channelId);
  channels.reset();
  ui.goHome();
  ui.downloadOpen = false;
  open = vi.spyOn(download, 'openResolved').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('주소 칸', () => {
  it('이름은 칸이 스스로 갖고, 면이 없으면 설명이 없다', () => {
    show();
    expect(input().id).toBe('url-input');
    expect(input()).toHaveAttribute('aria-label', t('url.label'));
    expect(input()).toHaveAttribute('placeholder', t('url.label'));
    expect(input()).not.toHaveAttribute('aria-describedby');
    expect(document.querySelector('form.urlbar button[type=submit]')).toBe(load());
    expect(document.querySelector('label')).toBeNull();
  });

  it('빈 칸의 [불러오기]는 꺼져 있지 않고, 누르면 칸에 초점만 간다', async () => {
    show();
    expect(load()).not.toHaveAttribute('aria-disabled');
    await userEvent.setup().click(load());
    expect(input()).toHaveFocus();
    expect(api.resolve).not.toHaveBeenCalled();
    expect(resolver.state.kind).toBe('idle');
  });

  it('빈 칸이나 전체 선택에 붙여넣으면 바로 불러오고, 글 중간이면 붙이기만 한다', async () => {
    const user = userEvent.setup();
    show();
    await user.click(input());
    await user.paste(URL);
    expect(api.resolve).toHaveBeenLastCalledWith(URL);
    await waitFor(() => expect(resolver.state.kind).toBe('ready'));
    input().setSelectionRange(input().value.length, input().value.length);
    await user.paste('0');
    expect(api.resolve).toHaveBeenCalledTimes(1);
    expect(input()).toHaveValue(`${URL}0`);
  });
});

describe('불러오는 중', () => {
  it('300ms 뒤에야 같은 단추가 [취소]가 되고 면이 뜬다. Enter는 아무 일 없고 [취소]는 글을 남긴다', async () => {
    vi.useFakeTimers();
    vi.mocked(api.resolve).mockReturnValue(new Promise(() => {}));
    show();
    const button = load();
    void resolver.load(URL);
    await vi.advanceTimersByTimeAsync(LOADER_DELAY_MS - 1);
    expect(load()).toBe(button);
    expect(slot()).not.toHaveAttribute('data-open');
    expect(input()).toHaveAttribute('readonly');
    await vi.advanceTimersByTimeAsync(2);
    expect(screen.getByRole('button', { name: t('common.cancel') })).toBe(button);
    expect(button).toHaveAttribute('type', 'button');
    expect(button.querySelector('.label-swap')!.children).toHaveLength(2);
    expect(status()).toHaveAttribute('role', 'status');
    expect(status()).toHaveTextContent(t('resolve.loading'));
    expect(input()).toHaveAccessibleDescription(t('resolve.loading'));
    await fireEvent.submit(document.querySelector('form')!);
    expect(api.resolve).toHaveBeenCalledTimes(1);
    await fireEvent.click(button);
    await vi.advanceTimersByTimeAsync(0);
    expect(resolver.state.kind).toBe('idle');
    expect(input()).toHaveValue(URL);
    expect(input()).toHaveFocus();
    expect(status()).toBeEmptyDOMElement();
  });

  it('300ms 안에 끝나면 글도 [취소]도 보이지 않는다', async () => {
    vi.useFakeTimers();
    vi.mocked(api.resolve).mockImplementation(() => new Promise((r) => setTimeout(() => r(resolved()), 100)));
    show();
    void resolver.load(URL);
    await vi.advanceTimersByTimeAsync(110);
    expect(resolver.state.kind).toBe('ready');
    expect(screen.queryByRole('button', { name: t('common.cancel') })).toBeNull();
    expect(slot()).not.toHaveAttribute('data-open');
  });

  it('Esc로 취소하면 늦게 온 결과를 버린다', async () => {
    let finish!: (v: ReturnType<typeof resolved>) => void;
    vi.mocked(api.resolve).mockReturnValue(new Promise((r) => (finish = r)));
    show();
    void resolver.load(URL);
    await tick();
    expect(ui.escape()).toBe(true);
    finish(resolved());
    await tick();
    expect(open).not.toHaveBeenCalled();
    expect(input()).toHaveValue(URL);
  });

  // [취소]를 누르고 떼는 사이 불러오기가 끝나도 그 click은 [불러오기]가 되지 않는다(M6 리뷰 D1)
  describe('[취소] 누름 도중 응답 도착', () => {
    async function slow(outcome: 'ready' | 'error') {
      vi.useFakeTimers();
      let done: () => void = () => {};
      vi.mocked(api.resolve).mockReturnValue(new Promise((res, rej) => (done = () => (outcome === 'ready' ? res(resolved()) : rej(err('network'))))));
      show();
      void resolver.load(URL);
      await vi.advanceTimersByTimeAsync(LOADER_DELAY_MS + 1);
      const button = screen.getByRole('button', { name: t('common.cancel') });
      return {
        button,
        finish: async () => {
          done();
          await vi.advanceTimersByTimeAsync(0);
          await tick();
          expect(resolver.state.kind).toBe(outcome);
          expect(button).toHaveAttribute('type', 'submit');
        },
      };
    }

    it.each(['ready', 'error'] as const)('포인터: 누름 → %s → 뗌이면 다시 불러오지 않는다', async (outcome) => {
      const { button, finish } = await slow(outcome);
      await fireEvent.pointerDown(button);
      await finish();
      await fireEvent.pointerUp(button);
      await fireEvent.click(button);
      expect(api.resolve).toHaveBeenCalledTimes(1);
      expect(resolver.state.kind).toBe(outcome);
    });

    it('Space도 같다', async () => {
      const { button, finish } = await slow('ready');
      await fireEvent.keyDown(button, { key: ' ' });
      await finish();
      await fireEvent.keyUp(button, { key: ' ' });
      await fireEvent.click(button);
      expect(api.resolve).toHaveBeenCalledTimes(1);
    });

    it('단추 밖에서 떼면 다음 누름은 그대로 불러온다', async () => {
      const { button, finish } = await slow('error');
      await fireEvent.pointerDown(button);
      await fireEvent.pointerUp(window);
      await finish();
      await vi.advanceTimersByTimeAsync(20);
      await fireEvent.click(button);
      expect(api.resolve).toHaveBeenCalledTimes(2);
    });
  });
});

describe('성공하면 다운로드 창', () => {
  it('결과마다 한 번만 연다', async () => {
    const { unmount } = show();
    await resolver.load(URL);
    await tick();
    expect(open).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith(expect.objectContaining({ url: resolved().url }));
    ui.downloadOpen = true;
    await tick();
    ui.downloadOpen = false;
    await tick();
    unmount();
    show();
    await tick();
    expect(open).toHaveBeenCalledTimes(1);
    await resolver.load(URL);
    await tick();
    expect(open).toHaveBeenCalledTimes(2);
  });

  it('창이 이미 열려 있으면 열지 않는다', async () => {
    show();
    ui.downloadOpen = true;
    await resolver.load(URL);
    await tick();
    expect(open).not.toHaveBeenCalled();
  });
});

describe('오류', () => {
  const fail = async (e = err('network')) => {
    vi.mocked(api.resolve).mockRejectedValue(e);
    await resolver.load(URL);
    await tick();
    await tick();
  };
  // 표 전체는 receive.test.ts가 urlFieldInvalid로 본다
  it.each(['invalidUrl', 'network', 'notOwnContent', 'internal'] satisfies ErrorCode[])('%s: 형식 오류만 칸을 지목하고 초점을 옮긴다', async (code) => {
    show();
    load().focus();
    await fail(err(code));
    expect(slot()).toContainElement(document.getElementById('resolve-error'));
    expect(input()).toHaveAttribute('aria-describedby', URL_STATUS_SLOT_ID);
    expect(input()).toHaveValue(URL);
    const own = urlFieldInvalid(code);
    expect(own).toBe(code === 'invalidUrl');
    expect(input().getAttribute('aria-invalid')).toBe(own ? 'true' : null);
    expect(own ? input() : load()).toHaveFocus();
    if (own) expect([input().selectionStart, input().selectionEnd]).toEqual([0, URL.length]);
  });

  it('원문은 [자세히] 안에 접혀 있고 알림으로 읽지 않는다. 원문이 없으면 줄도 없다', async () => {
    show();
    const e = err('http', { payload: { type: 'http', status: 404, requestKind: 'api' } });
    const detail = errorCopy(e, { place: 'resolve', cookiesEnabled: false }).detail!;
    await fail(e);
    expect(screen.getByRole('alert')).not.toHaveTextContent(detail);
    const raw = within(slot()).getByText(detail);
    expect(raw).not.toBeVisible();
    await fireEvent.click(within(slot()).getByText(t('common.details')));
    expect(raw).toBeVisible();
    await fail(err('invalidUrl'));
    expect(within(slot()).queryByText(t('common.details'))).toBeNull();
  });

  it('형식 오류는 글이 치지직 주소가 되면 저절로 닫히고, 다른 오류는 남는다', async () => {
    show();
    vi.mocked(api.resolve).mockRejectedValue(err('invalidUrl'));
    await resolver.load('https://example.com/1');
    await tick();
    await fireEvent.input(input(), { target: { value: 'https://example.com/12' } });
    expect(resolver.state.kind).toBe('error');
    await fireEvent.input(input(), { target: { value: URL } });
    expect(resolver.state.kind).toBe('idle');
    await fail();
    await fireEvent.input(input(), { target: { value: LINK } });
    expect(resolver.state.kind).toBe('error');
  });

  it('✕와 Esc로 닫으면 초점이 칸으로 온다', async () => {
    show();
    await fail();
    await fireEvent.click(screen.getByRole('button', { name: t('common.close') }));
    await waitFor(() => expect(input()).toHaveFocus());
    expect(screen.queryByRole('alert')).toBeNull();
    load().focus();
    await fail();
    expect(ui.escape()).toBe(true);
    await waitFor(() => expect(input()).toHaveFocus());
    expect(ui.escape()).toBe(false);
  });

  it('[다시 시도]는 같은 주소로 다시 부른다', async () => {
    show();
    await fail();
    await fireEvent.click(screen.getByRole('button', { name: t('action.retry') }));
    expect(vi.mocked(api.resolve).mock.calls).toEqual([[URL], [URL]]);
  });

  it('[다시 시도]를 눌러 면이 바뀌면 초점은 칸으로 온다', async () => {
    show();
    await fail();
    vi.mocked(api.resolve).mockReturnValue(new Promise(() => {}));
    const retry = screen.getByRole('button', { name: t('action.retry') });
    retry.focus();
    await fireEvent.click(retry);
    await waitFor(() => expect(input()).toHaveFocus());
  });

  it('펼친 다운로드 목록 안에 초점이 있으면 Esc는 면보다 목록이 먼저다', async () => {
    show();
    await fail();
    const bar = document.body.appendChild(document.createElement('section'));
    bar.className = 'download-panel';
    bar.append(document.createElement('button'));
    bar.querySelector('button')!.focus();
    jobs.panelOpen = true;
    expect(ui.escape()).toBe(false);
    expect(resolver.state.kind).toBe('error');
    jobs.panelOpen = false;
    expect(ui.escape()).toBe(true);
    bar.remove();
  });

  it('로그인 정보 오류의 [켜기]는 설정의 스위치로 간다', async () => {
    settings.dto = settingsDto({ naverCookiesSaved: true, useNaverCookies: false });
    show();
    await fail(err('authRequired', { stage: 'resolve' }));
    await fireEvent.click(screen.getByRole('button', { name: actionLabel('enableCookies') }));
    expect(ui.view).toBe('settings');
    expect(ui.cookieFocus).toBe('switch');
  });

  it('목록에 이미 있으면 면을 닫고 그 작업으로 간다', async () => {
    const go = vi.spyOn(jobs, 'reveal').mockImplementation(() => {});
    const e = err('duplicateOutput', { payload: { type: 'duplicateOutput', jobId: 7 } as never });
    show();
    await fail(e);
    expect(errorCopy(e, { place: 'resolve' }).actions).toContain('showInList');
    await fireEvent.click(screen.getByRole('button', { name: actionLabel('showInList') }));
    expect(go).toHaveBeenCalledWith(7);
    expect(resolver.state.kind).toBe('idle');
  });

  it('설정으로 가거나 채널을 바꾸면 닫히고 글은 남는다', async () => {
    channels.current = MINE;
    const { unmount } = show();
    await fail();
    channels.current = THEIRS;
    await tick();
    expect(resolver.state.kind).toBe('idle');
    await fail();
    unmount();
    expect(resolver.state.kind).toBe('idle');
    expect(resolver.input).toBe(URL);
  });

  it('처음 채널이 정해지는 것으로는 닫히지 않는다', async () => {
    show();
    await fail();
    channels.current = MINE;
    await tick();
    expect(resolver.state.kind).toBe('error');
  });
});

describe('클립보드 제안', () => {
  beforeEach(() => void vi.mocked(api.clipboardLink).mockResolvedValue(LINK));

  it('누르면 불러오고, 불러온 주소는 다시 권하지 않는다', async () => {
    show();
    await waitFor(() => expect(band()).not.toBeNull());
    expect(slot()).toHaveAttribute('data-open');
    expect(band()).toHaveTextContent('chzzk.naver.com/video/42');
    expect(document.activeElement).toBe(document.body);
    await fireEvent.click(within(band()!).getByRole('button', { name: t('common.load') }));
    expect(api.resolve).toHaveBeenCalledWith(LINK);
    resolver.finish();
    await fireEvent.focus(window);
    await waitFor(() => expect(api.clipboardLink).toHaveBeenCalledTimes(2));
    await tick();
    expect(band()).toBeNull();
  });

  it('닫은 주소는 화면을 오가도 다시 권하지 않고, 다른 주소는 권한다. 글을 치면 사라진다', async () => {
    const { unmount } = show();
    await waitFor(() => expect(band()).not.toBeNull());
    await fireEvent.click(within(band()!).getByRole('button', { name: t('common.close') }));
    expect(band()).toBeNull();
    unmount();
    show();
    await waitFor(() => expect(api.clipboardLink).toHaveBeenCalledTimes(2));
    await tick();
    expect(band()).toBeNull();
    vi.mocked(api.clipboardLink).mockResolvedValue('https://chzzk.naver.com/video/43');
    await fireEvent.focus(window);
    await waitFor(() => expect(band()).not.toBeNull());
    await fireEvent.input(input(), { target: { value: 'a' } });
    expect(band()).toBeNull();
  });

  it('Esc로 닫는다', async () => {
    show();
    await waitFor(() => expect(band()).not.toBeNull());
    expect(ui.escape()).toBe(true);
    await tick();
    expect(band()).toBeNull();
    expect(ui.escape()).toBe(false);
  });

  it('칸에 글이 있으면 묻지 않는다', async () => {
    resolver.input = 'abc';
    show();
    await fireEvent.focus(window);
    expect(api.clipboardLink).not.toHaveBeenCalled();
  });

  it('누르고 있는 동안에는 띄우지 않고 뗀 뒤 띄운다', async () => {
    vi.mocked(api.clipboardLink).mockResolvedValue(null);
    show();
    await waitFor(() => expect(api.clipboardLink).toHaveBeenCalledTimes(1));
    vi.mocked(api.clipboardLink).mockResolvedValue(LINK);
    await fireEvent.pointerDown(document.body);
    await fireEvent.focus(window);
    await waitFor(() => expect(api.clipboardLink).toHaveBeenCalledTimes(2));
    await tick();
    expect(band()).toBeNull();
    await fireEvent.pointerUp(document.body);
    expect(band()).toBeNull();
    await fireEvent.click(document.body);
    expect(band()).not.toBeNull();
  });
});

describe('끌어다 놓기와 창 붙여넣기', () => {
  const dt = (data: Record<string, string>, types = Object.keys(data)) => ({ types, getData: (k: string) => data[k] ?? '', dropEffect: 'none' });
  const drop = async (data: ReturnType<typeof dt>, on: Element | Window = window) => {
    await fireEvent.dragEnter(on, { dataTransfer: data });
    const cover = screen.queryByText(t('url.dropHere')) !== null;
    await fireEvent.drop(on, { dataTransfer: data });
    return cover;
  };
  const text = { 'text/plain': `이거 ${LINK} 봐` };

  it('주소를 놓으면 불러온다', async () => {
    show();
    expect(await drop(dt(text))).toBe(true);
    expect(screen.queryByText(t('url.dropHere'))).toBeNull();
    expect(api.resolve).toHaveBeenCalledWith(LINK);
  });

  it('파일·창 안에서 끈 글은 받지 않는다', async () => {
    show();
    expect(await drop(dt({ 'text/plain': 'x' }, ['Files']))).toBe(false);
    const data = dt(text);
    await fireEvent.dragStart(input(), { dataTransfer: data });
    expect(await drop(data, input())).toBe(false);
    await fireEvent.dragEnd(input(), { dataTransfer: data });
    expect(api.resolve).not.toHaveBeenCalled();
  });

  it.each([
    ['설정', () => ui.goSettings()],
    ['다운로드 창', () => (ui.downloadOpen = true)],
  ])('%s에서는 덮개도 뜨지 않는다', async (_n, enter) => {
    enter();
    show();
    expect(await drop(dt(text))).toBe(false);
    expect(api.resolve).not.toHaveBeenCalled();
  });

  it('바쁠 때는 진짜 치지직 주소만 받는다', async () => {
    vi.mocked(api.resolve).mockRejectedValueOnce(err('network'));
    show();
    await resolver.load(URL);
    await drop(dt({ 'text/plain': 'abc' }));
    expect(api.resolve).toHaveBeenCalledTimes(1);
    await drop(dt(text));
    expect(api.resolve).toHaveBeenLastCalledWith(LINK);
  });

  it('입력 칸 밖에 붙여넣으면 칸에 넣고 불러온다', async () => {
    render(GlobalShortcuts);
    show();
    await fireEvent.paste(document.body, { clipboardData: dt({ 'text/plain': LINK }) });
    expect(api.resolve).toHaveBeenCalledWith(LINK);
    expect(input()).toHaveValue(LINK);
  });
});

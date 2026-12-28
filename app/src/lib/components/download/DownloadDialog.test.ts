// 다운로드 창의 껍데기(계약 10 §1.1·§1.7·§5.1): 불러오는 중·실패·다시 시도, 제목과 메타, Esc의 차례, 초점, 떨어질 때의 정리.
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ContentRef, ResolvedDto } from '../../bindings';
import { libraryRecord, resolved } from '../../../test/fixtures';
import * as d from '../../../test/download';
import { actionLabel, errorCopy } from '../../copy/errors';
import { t } from '../../copy/ko';
import { auth } from '../../stores/auth.svelte';
import { channels } from '../../stores/channels.svelte';
import { download } from '../../stores/download.svelte';
import { library } from '../../stores/library.svelte';
import { ui } from '../../stores/ui.svelte';
import { LOADER_DELAY_MS } from '../../timing';
import GlobalShortcuts from '../app/GlobalShortcuts.svelte';
import DownloadDialog from './DownloadDialog.svelte';

vi.mock('hls.js/light', async () => ({ default: (await import('../../../test/download')).FakeHls }));

const heading = () => document.querySelector<HTMLElement>('#download-title');
const meta = () => document.querySelector('.download-side .meta')?.textContent;
const cancel = () => d.goButton(t('common.cancel'));
let opener: HTMLButtonElement;
let ref: Extract<ContentRef, { kind: 'video' }>;
let give!: (v: ResolvedDto) => void;
let deny!: (e: unknown) => void;

/** 카드로 열되 답은 붙들어 둔다 */
async function fromCard(o: { known?: boolean } = {}) {
  ref = d.fresh().content as typeof ref;
  if (o.known) library.records = [libraryRecord(1, { content: ref, title: '아는 제목', durationSecs: 3661, publishedAt: '2026-10-03 21:00:00', thumb: 'thumb:1' })];
  d.on('resolve', () => new Promise((ok, no) => ((give = ok as never), (deny = no))));
  const user = userEvent.setup();
  render(DownloadDialog);
  opener.focus();
  download.openCard(ref, opener);
  await screen.findByRole('dialog');
  await tick();
  return user;
}

beforeEach(() => {
  d.reset();
  opener = document.createElement('button');
  opener.textContent = '카드';
  document.body.append(opener);
});
afterEach(() => {
  cleanup();
  d.done();
  opener.remove();
  auth.status = null;
});

describe('치지직이 준 글', () => {
  it('제목과 채널 이름의 방향 제어·보이지 않는 글자를 지우고, 제목은 따로 가둔다', async () => {
    const view = d.fresh();
    channels.current = { channelId: 'x', channelName: '내 채널', own: true, photo: null };
    await d.openDialog({ ...view, meta: { ...view.meta, title: '겨울\u202E밤\u200B 노래', channelName: '이웃\u202E 채널' } });
    expect(heading()!.querySelector('bdi')?.textContent).toBe('겨울밤 노래');
    expect(d.dialog()).toHaveAccessibleName('겨울밤 노래');
    expect(screen.getByRole('button', { name: t('watch.start.a11y', { title: '겨울밤 노래' }) })).toBeInTheDocument();
    expect(meta()).toMatch(/^이웃 채널 · /);
  });

  it('지우고 나면 빈 제목은 종류로 부른다', async () => {
    const view = d.fresh();
    await d.openDialog({ ...view, meta: { ...view.meta, title: '\u200B' } });
    expect(heading()!.textContent).toMatch(new RegExp(`^(${t('kind.upload')}|${t('kind.replay')})$`));
  });
});

describe('받은 기록이 창보다 늦게 올 때', () => {
  afterEach(() => (library.error = null));
  const openUnread = async () => {
    library.records = null;
    const view = d.fresh();
    await d.openDialog(view);
    expect(d.wholeRadio()).toBeChecked();
    return [libraryRecord(1, { content: view.content })];
  };

  it('전체를 받은 영상이었으면 구간으로 바꾼다', async () => {
    library.records = await openUnread();
    await tick();
    expect(d.rangeRadio()).toBeChecked();
  });

  it('읽지 못했다는 답이 왔으면 정해진 것이다. 나중에 읽혀도 고르던 화면이 넘어가지 않는다', async () => {
    const records = await openUnread();
    library.error = d.appError('settings');
    await tick();
    library.records = records;
    library.error = null;
    await tick();
    expect(d.wholeRadio()).toBeChecked();
  });
});

describe('불러오는 중', () => {
  it('아는 것부터 보이고 초점은 제목이다. 답이 오면 그 자리에서 채운다', async () => {
    await fromCard({ known: true });
    expect(d.dialog()).toHaveAccessibleName('아는 제목');
    expect(document.activeElement).toBe(heading());
    expect(meta()).toContain('1:01:01');
    expect(document.querySelector('.download-video .poster')).toHaveAttribute('src', 'thumb:1');
    expect(cancel()).toBeInTheDocument();

    give(resolved({ content: ref }));
    await waitFor(() => expect(d.dialog()).toHaveAccessibleName(resolved().meta.title));
    expect(document.activeElement).toBe(heading());
    expect(d.sent('resolve')).toEqual([{ url: `https://chzzk.naver.com/video/${ref.videoNo}` }]);
  });

  it('아는 것이 없으면 기다리는 글이 창의 이름이다. 글은 늦어질 때만 눈에 보인다', async () => {
    await fromCard();
    expect(d.dialog()).toHaveAccessibleName(t('resolve.loading'));
    const line = screen.getByText(t('resolve.loading'));
    expect(line).toHaveAttribute('data-early');
    await waitFor(() => expect(line).not.toHaveAttribute('data-early'), { timeout: LOADER_DELAY_MS + 500 });
  });

  it('[취소]에 초점이 있었으면 채워진 뒤에도 [취소]에 있다', async () => {
    await fromCard();
    cancel().focus();
    give(resolved({ content: ref }));
    await waitFor(() => expect(d.goButton()).toBeInTheDocument());
    await waitFor(() => expect(document.activeElement).toBe(cancel()));
  });

  it('닫으면 카드로 초점이 돌아가고 늦은 답이 창을 되살리지 않는다', async () => {
    const user = await fromCard();
    await user.click(cancel());
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.activeElement).toBe(opener);
    give(resolved({ content: ref }));
    await tick();
    expect(download.phase).toBe('closed');
  });
});

describe('실패', () => {
  it('까닭과 [닫기]·[다시 시도]를 보이고, 다시 시도하면 같은 주소를 부른다', async () => {
    const user = await fromCard({ known: true });
    deny(d.appError('network'));
    const copy = errorCopy(d.appError('network'), { place: 'resolve' });
    expect(await screen.findByText(copy.title)).toBeInTheDocument();
    expect(heading()).toHaveTextContent('아는 제목');
    expect(d.goButton(t('common.close'))).toBeInTheDocument();
    await user.click(d.goButton(t('action.retry')));
    expect(screen.getByText(t('resolve.loading'))).toBeInTheDocument();
    give(resolved({ content: ref }));
    // 받은 적이 있는 영상이라 [구간]부터다
    await waitFor(() => expect(d.goButton(t('download.startRange'))).toBeInTheDocument());
    expect(d.sent('resolve')).toHaveLength(2);
    expect(d.dialog()).toContainElement(document.activeElement as HTMLElement);
  });

  it('제목을 모르는 채 [다시 시도]를 눌러도 초점이 창 안에 남는다', async () => {
    const user = await fromCard();
    deny(d.appError('network'));
    await user.click(await screen.findByRole('button', { name: t('action.retry') }));
    await waitFor(() => expect(screen.getByText(t('resolve.loading'))).toBeInTheDocument());
    await tick();
    await new Promise((ok) => setTimeout(ok));
    expect(d.dialog()).toContainElement(document.activeElement as HTMLElement);
  });

  it('다시 시도할 수 없는 오류면 [닫기]만 있다', async () => {
    await fromCard();
    deny(d.appError('encrypted'));
    await screen.findByText(errorCopy(d.appError('encrypted'), { place: 'resolve' }).title);
    expect([...document.querySelectorAll('.download-foot button')].map((b) => b.textContent?.trim())).toEqual([t('common.close')]);
  });

  it('네이버 로그인 정보가 필요하면 창을 닫고 설정으로 가며 초점을 카드로 되돌리지 않는다', async () => {
    const user = await fromCard();
    deny(d.appError('authRequired'));
    const first = errorCopy(d.appError('authRequired'), { place: 'resolve', cookiesEnabled: false, naverCookiesSaved: false }).actions[0];
    await user.click(await screen.findByRole('button', { name: actionLabel(first) }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(ui.view).toBe('settings');
    expect(document.activeElement).not.toBe(opener);
  });
});

describe('제목과 메타', () => {
  it('종류·날짜·길이를 적고, 보던 채널의 영상이 아닐 때만 채널 이름을 앞에 둔다', async () => {
    const view = d.fresh();
    const a = await d.openDialog(view);
    expect(meta()).toMatch(new RegExp(`^${t('kind.replay')} · .+ · 3:12:45$`));
    a.unmount();
    vi.spyOn(channels, 'current', 'get').mockReturnValue({ channelId: 'other', channelName: '보던 채널' } as never);
    await d.openDialog(d.fresh({ ownership: 'delegated' }));
    expect(meta()).toMatch(new RegExp(`^채널이름 · ${t('delegated.title')} · `));
  });
});

describe('Esc', () => {
  it('이름 칸 → 창의 차례로 닫는다. 길게 누르거나 조합 중이면 듣지 않는다', async () => {
    const { user } = await d.openDialog();
    await d.ready();
    await user.click(screen.getByRole('button', { name: /^파일 이름 .*, 고치기$/ }));
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('textbox', { name: t('filename.label') })).toBeNull();
    expect(download.phase).toBe('ready');
    await fireEvent.keyDown(document.activeElement!, { key: 'Escape', repeat: true });
    await fireEvent.keyDown(document.activeElement!, { key: 'Escape', isComposing: true });
    expect(download.phase).toBe('ready');
    await user.keyboard('{Escape}');
    expect(download.phase).toBe('closed');
  });

  it('[취소]는 차례를 밟지 않는다: 이름 칸이 열려 있어도 한 번에 닫는다', async () => {
    const { user } = await d.openDialog();
    await d.ready();
    await user.click(screen.getByRole('button', { name: /^파일 이름 .*, 고치기$/ }));
    await user.clear(screen.getByRole('textbox', { name: t('filename.label') }));
    await user.click(cancel());
    expect(download.phase).toBe('closed');
  });

  it('열린 목록이 있으면 목록만 닫는다', async () => {
    const { user } = await d.openDialog();
    await user.click(screen.getByRole('combobox', { name: new RegExp(`^${t('quality.title')}`) }));
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(download.phase).toBe('ready');
  });

  it('전체 화면을 푸는 Esc는 창을 닫지 않는다. 푸는 것은 웹뷰라 기본 동작은 두고 전파만 막는다', async () => {
    await d.openDialog();
    Object.defineProperty(document, 'fullscreenElement', { value: document.body, configurable: true });
    const reached = vi.fn();
    window.addEventListener('keydown', reached);
    try {
      expect(await fireEvent.keyDown(heading()!, { key: 'Escape' })).toBe(true);
      expect(download.phase).toBe('ready');
      expect(reached).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener('keydown', reached);
      Object.defineProperty(document, 'fullscreenElement', { value: null, configurable: true });
    }
  });

  it('초점이 창 밖으로 떨어진 채 전체 화면을 푸는 Esc도 기본 동작을 막지 않는다', async () => {
    render(GlobalShortcuts);
    await d.openDialog();
    (document.activeElement as HTMLElement).blur();
    Object.defineProperty(document, 'fullscreenElement', { value: document.body, configurable: true });
    try {
      expect(await fireEvent.keyDown(document.body, { key: 'Escape' })).toBe(true);
      expect(download.phase).toBe('ready');
    } finally {
      Object.defineProperty(document, 'fullscreenElement', { value: null, configurable: true });
    }
    expect(await fireEvent.keyDown(document.body, { key: 'Escape' })).toBe(false);
    expect(download.phase).toBe('closed');
  });

  it('초점이 창 밖으로 떨어졌어도 앱의 Esc가 창을 닫는다', async () => {
    await d.openDialog();
    (document.activeElement as HTMLElement).blur();
    expect(ui.escape()).toBe(true);
    expect(download.phase).toBe('closed');
  });
});

describe('창의 자리', () => {
  it('열린 동안만 열렸다고 표시하고, 제목에서 Shift+Tab은 마지막 단추로 돈다', async () => {
    const { user } = await d.openDialog();
    expect(ui.downloadOpen).toBe(true);
    expect(document.activeElement).toBe(heading());
    await d.ready();
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(d.goButton());
    await user.click(cancel());
    await waitFor(() => expect(ui.downloadOpen).toBe(false));
  });

  it('주소로 연 창을 닫으면 주소 칸으로 간다', async () => {
    const field = document.createElement('input');
    document.body.append(field);
    ui.urlTarget = field as never;
    const { user } = await d.openDialog();
    await user.click(cancel());
    await waitFor(() => expect(document.activeElement).toBe(field));
    field.remove();
    ui.urlTarget = null;
  });
});

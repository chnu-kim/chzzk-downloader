// 다운로드 창의 고르기와 넣기(계약 10 §1.3~§1.6·§3~§6): 화질·폴더·이름·충돌·막힘, 넣기 전 다시 확인, 구간 이어 넣기, 폴더 묻기, 소유권, 오류.
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OutputCheck, ResolvedDto } from '../../bindings';
import { audioQuality, check, libraryRecord, liveResolved, quality, resolved, vodResolved } from '../../../test/fixtures';
import * as d from '../../../test/download';
import { signedInAs } from '../../../test/jobFixtures';
import { openOptions, readOptions, shownValue } from '../../../test/select';
import { actionLabel, errorCopy, helpLinkLabel } from '../../copy/errors';
import { t } from '../../copy/ko';
import { revealLabel } from '../../platform';
import { auth } from '../../stores/auth.svelte';
import { download } from '../../stores/download.svelte';
import { jobs } from '../../stores/jobs.svelte';
import { library } from '../../stores/library.svelte';
import { settings } from '../../stores/settings.svelte';
import { toasts } from '../../stores/toast.svelte';
import { ui } from '../../stores/ui.svelte';
import { CHECK_DEBOUNCE_MS } from '../../receive';
import { modalLayer } from '../ui/modalLayer';
import { LOADER_DELAY_MS } from '../../timing';

vi.mock('hls.js/light', async () => ({ default: (await import('../../../test/download')).FakeHls }));

const NAME = check().fileName;
const START = t('download.startRange');
const qualityBox = () => screen.getByRole('combobox', { name: new RegExp(`^${t('quality.title')}`) });
const folderRow = () => screen.getByRole('button', { name: /^저장 폴더 .*, 변경$/ });
const nameRow = () => screen.getByRole('button', { name: /^파일 이름 .*, 고치기$/ });
const nameArea = () => screen.getByRole('textbox', { name: t('filename.label') }) as HTMLTextAreaElement;
const status = () => document.querySelector('.download-foot .download-status')!.textContent;
const side = () => within(document.querySelector<HTMLElement>('.download-side')!);
const radio = (name: string) => screen.getByRole('radio', { name });
const wait = (ms = CHECK_DEBOUNCE_MS + 30) => new Promise((ok) => setTimeout(ok, ms));
type User = Awaited<ReturnType<typeof d.openDialog>>['user'];
/** 화질 목록의 그 줄을 고른다 */
const pickQuality = async (user: User, i: number) => user.click((await openOptions(user, qualityBox()))[i]);
/** 이름은 부탁한 그대로 돌려주고 나머지만 바꾼 검사 */
const checks = (over: Partial<OutputCheck>) => d.on('check_output', (a) => check({ fileName: a.fileName as string, ...over }));
const blocked = (btn: HTMLElement, why: string) => {
  expect(btn).toHaveAttribute('aria-disabled', 'true');
  expect(btn).toHaveAccessibleDescription(why);
};

beforeEach(() => d.reset());
afterEach(() => {
  cleanup();
  d.done();
  auth.status = null;
});

describe('화질', () => {
  it('기본 화질이 골라져 있고 예상 크기는 전체 길이로 잰다. 모르면 모른다고 한다', async () => {
    const { user } = await d.openDialog();
    expect(shownValue(qualityBox())).toContain('1080p60');
    const list = await readOptions(user, qualityBox());
    expect(list).toHaveLength(3);
    expect(list[0]).toMatch(new RegExp(`^1080p60 ${t('quality.best')}.*11\\.6GB$`));
    expect(list[2]).toContain(t('quality.sizeUnknown'));
    expect(list.filter((x) => x.includes(t('quality.best')))).toHaveLength(1);
  });

  it('[구간]이면 고른 길이로 크기를 잰다', async () => {
    const { user } = await d.openDialog();
    await user.click(d.rangeRadio());
    await d.typeTimes('0:10:00', '0:20:00');
    expect((await readOptions(user, qualityBox()))[0]).toContain('600.0MB');
  });

  it('바꾸면 그 화질로 다시 검사하고 넣는다. 검사가 올 때까지는 누를 수 없다', async () => {
    const { user } = await d.openDialog();
    const btn = await d.ready();
    await pickQuality(user, 1);
    expect(btn).toHaveAttribute('aria-disabled', 'true');
    await d.ready();
    expect(d.sent('check_output').at(-1)).toMatchObject({ qualityId: 'q720' });
    await user.click(btn);
    await waitFor(() => expect(d.enqueued()).toHaveLength(1));
    expect(d.enqueued()[0]).toMatchObject({ qualityId: 'q720', qualityLabel: '720p' });
  });

  it('지난번에 고른 화질이 없으면 알리고, 화질을 고르면 사라진다', async () => {
    settings.dto = { ...settings.dto!, lastQualityLabel: '1440p' };
    const { user } = await d.openDialog();
    const note = t('download.qualityGone', { quality: '1440p' });
    expect(screen.getByText(note)).toBeInTheDocument();
    await pickQuality(user, 1);
    expect(screen.queryByText(note)).toBeNull();
  });
});

describe('오디오만', () => {
  const vod = (over: Partial<ResolvedDto> = {}) => d.fresh(over, vodResolved);

  it('맨 아래에 있고, 고르면 이름의 꼬리가 .m4a가 되어 그 이름과 화질로 넣는다', async () => {
    const { user } = await d.openDialog(vod());
    const list = await readOptions(user, qualityBox());
    expect(list.at(-1)).toContain(t('quality.audioOnly'));
    await pickQuality(user, 2);
    await d.ready();
    expect(nameRow()).toHaveAccessibleName(t('download.name.a11y', { name: `${NAME}.m4a` }));
    await user.click(d.goButton());
    await waitFor(() => expect(d.enqueued()[0]).toMatchObject({ qualityId: 'audio', qualityLabel: t('quality.audioOnly') }));
  });

  it('[구간]에는 없고, 다녀와도 두 값이 그대로다', async () => {
    const { user } = await d.openDialog(vod());
    const list = await readOptions(user, qualityBox());
    await pickQuality(user, 1);
    await pickQuality(user, 2);
    await user.click(d.rangeRadio());
    expect(shownValue(qualityBox())).toContain('720p');
    expect(await openOptions(user, qualityBox())).toHaveLength(2);
    await user.keyboard('{Escape}');
    await d.typeTimes('0:10:00', '0:20:00');
    await user.click(d.wholeRadio());
    expect(shownValue(qualityBox())).toContain(t('quality.audioOnly'));
    await user.click(d.rangeRadio());
    expect(d.field('start')).toHaveValue('0:10:00');
    expect(shownValue(qualityBox())).toContain('720p');
  });
});

describe('저장 폴더', () => {
  it('바꾸면 설정도 바뀌고 그 폴더로 다시 검사한다. 취소하면 그대로다', async () => {
    const { user } = await d.openDialog();
    await d.ready();
    await user.click(folderRow());
    expect(d.sent('pick_folder')).toEqual([{ initial: '/Movies/VOD Clip Downloader' }]);
    expect(d.sent('update_settings')).toEqual([]);
    d.on('pick_folder', () => '/Volumes/외장');
    await user.click(folderRow());
    expect(folderRow()).toHaveAccessibleName(t('download.folder.a11y', { path: '/Volumes/외장' }));
    expect(d.sent('update_settings')).toEqual([{ patch: { downloadFolder: '/Volumes/외장' } }]);
    await d.ready();
    expect(d.sent('check_output').at(-1)).toMatchObject({ folder: '/Volumes/외장' });
  });
});

describe('파일 이름', () => {
  const edit = async (user: User, text: string) => {
    await user.click(nameRow());
    await user.clear(nameArea());
    if (text) await user.type(nameArea(), text);
  };

  it('누르면 칸이 열리고 Enter로 저장한다. 꼬리는 칸에 없고 따로 말한다', async () => {
    const { user } = await d.openDialog();
    await d.ready();
    await user.click(nameRow());
    expect(nameArea()).toHaveValue(NAME);
    expect(document.activeElement).toBe(nameArea());
    expect(nameArea()).toHaveAccessibleDescription(expect.stringContaining(t('download.nameTail', { tail: '.mp4' })));
    await user.clear(nameArea());
    await user.type(nameArea(), '새 이름{Enter}');
    expect(document.activeElement).toBe(nameRow());
    await d.ready();
    expect(nameRow()).toHaveAccessibleName(t('download.name.a11y', { name: '새 이름.mp4' }));
    await user.click(d.goButton());
    await waitFor(() => expect(d.enqueued()[0]).toMatchObject({ fileName: '새 이름' }));
  });

  it('Esc는 고치기 전으로 되돌리고 창은 남는다. 바깥을 누르면 저장한다', async () => {
    const { user } = await d.openDialog();
    await d.ready();
    await edit(user, '버릴 이름{Escape}');
    expect(nameRow()).toHaveAccessibleName(t('download.name.a11y', { name: `${NAME}.mp4` }));
    expect(download.phase).toBe('ready');
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    await edit(user, '밖을 누름');
    await user.click(d.wholeRadio());
    expect(nameRow()).toHaveAccessibleName(t('download.name.a11y', { name: '밖을 누름.mp4' }));
  });

  it('조합 중의 Enter와 Esc는 글자 칸이 쓴다', async () => {
    const { user } = await d.openDialog();
    await user.click(nameRow());
    await fireEvent.keyDown(nameArea(), { key: 'Enter', isComposing: true });
    await fireEvent.keyDown(nameArea(), { key: 'Escape', isComposing: true });
    expect(nameArea()).toBeInTheDocument();
  });

  it('붙여 넣은 줄바꿈은 빈칸이 되고, 끝에 적은 확장자는 한 번만 남는다', async () => {
    const { user } = await d.openDialog();
    await user.click(nameRow());
    await fireEvent.input(nameArea(), { target: { value: ' 첫 줄\n둘째 줄.MP4 ' } });
    await user.type(nameArea(), '{Enter}');
    await d.ready();
    expect(nameRow()).toHaveAccessibleName(t('download.name.a11y', { name: '첫 줄 둘째 줄.mp4' }));
  });

  it('[원래 이름으로]는 고쳤을 때만 있다', async () => {
    const { user } = await d.openDialog();
    await user.click(nameRow());
    expect(screen.queryByRole('button', { name: t('filename.reset') })).toBeNull();
    // 보이지 않아도 자리는 있다: 나타날 때 치던 칸이 밀리지 않는다
    expect(screen.getByText(t('filename.reset'))).toBeInTheDocument();
    await user.type(nameArea(), '2');
    await user.click(screen.getByRole('button', { name: t('filename.reset') }));
    expect(nameArea()).toHaveValue(NAME);
    expect(document.activeElement).toBe(nameArea());
  });

  it('비우면 칸이 닫히지 않고, 넣기는 까닭과 함께 막힌다', async () => {
    const { user } = await d.openDialog();
    const btn = await d.ready();
    await edit(user, '{Enter}');
    expect(nameArea()).toBeInTheDocument();
    expect(nameArea()).toHaveAccessibleDescription(expect.stringContaining(t('filename.empty.help')));
    blocked(btn, t('filename.empty.help'));
    expect(status()).toBe('');
    await user.click(btn);
    await user.keyboard('{Control>}{Enter}{/Control}');
    expect(d.enqueued()).toEqual([]);
    await user.type(nameArea(), '이름{Enter}');
    await d.ready();
  });

  it('끝에 빈칸이나 확장자를 적은 채 바로 [다운로드]를 눌러도 한 번에 넣는다', async () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    const { user } = await d.openDialog();
    await d.ready();
    await edit(user, '고친 이름.mp4 ');
    await user.click(await d.ready());
    await waitFor(() => expect(d.enqueued()).toHaveLength(1));
    expect(d.enqueued()[0]).toMatchObject({ fileName: '고친 이름' });
    // 정리하면 같은 이름이라 다시 묻지 않았다
    expect(d.sent('check_output').filter((a) => a.fileName === '고친 이름')).toHaveLength(1);
  });

  it('비운 채 닫으면 비운 것은 남지 않는다: 다시 열면 제안한 이름이다', async () => {
    const view = d.fresh();
    const { user } = await d.openDialog(view);
    await d.ready();
    await edit(user, '');
    await user.click(d.goButton(t('common.cancel')));
    expect(download.phase).toBe('closed');
    download.openResolved(view);
    await waitFor(() => expect(nameRow()).toHaveAccessibleName(t('download.name.a11y', { name: `${NAME}.mp4` })));
  });

  it('구간 시각과 번호는 꼬리로 붙고, 바뀐 까닭은 줄 아래에 적는다', async () => {
    d.on('check_output', (a) => {
      const fileName = a.range ? `${NAME} (0.10.00~0.20.00)` : NAME;
      return check({ fileName, exists: true, freeFileName: `${fileName} (2)`, nameChanges: ['cleaned', 'truncated'] });
    });
    const { user } = await d.openDialog();
    await d.ready();
    expect(nameRow().querySelector('.tail')).toHaveTextContent('(2).mp4');
    expect(screen.getByText(`${t('filename.reason.cleaned')} ${t('filename.reason.truncated')}`)).toBeInTheDocument();
    await user.click(d.rangeRadio());
    await d.typeTimes('0:10:00', '0:20:00');
    await d.ready(START);
    expect(nameRow().querySelector('.ellipsis')).toHaveTextContent(NAME);
    expect(nameRow().querySelector('.tail')).toHaveTextContent('(0.10.00~0.20.00) (2).mp4');
    await user.click(nameRow());
    expect(nameArea()).toHaveValue(NAME);
  });

  it('바뀐 이름의 줄을 다시 열면 줄에 보이던 이름이 있고, 고치지 않고 닫으면 처음 적은 것이 남는다', async () => {
    d.on('check_output', (a) => {
      const name = a.fileName as string;
      const fileName = name.replace(/[:?*]/g, '_');
      return check({ fileName, nameChanges: fileName === name ? [] : ['cleaned'] });
    });
    const { user } = await d.openDialog();
    await d.ready();
    await edit(user, 'a:b?c*.mp4{Enter}');
    await d.ready();
    expect(nameRow()).toHaveAccessibleName(t('download.name.a11y', { name: 'a_b_c_.mp4' }));
    await user.click(nameRow());
    expect(nameArea()).toHaveValue('a_b_c_');
    await user.keyboard('{Enter}');
    await d.ready();
    expect(screen.getByText(t('filename.reason.cleaned'))).toBeInTheDocument();
    await user.click(nameRow());
    await user.type(nameArea(), 'd{Enter}');
    await d.ready();
    expect(nameRow()).toHaveAccessibleName(t('download.name.a11y', { name: 'a_b_c_d.mp4' }));
  });
});

describe('같은 이름과 받다 만 파일', () => {
  it('같은 이름이 있으면 번호를 붙이는 쪽이 기본이고 묻지 않는다', async () => {
    checks({ exists: true, freeFileName: 'x (2)' });
    const { user } = await d.openDialog();
    const btn = await d.ready();
    expect(radio(t('conflict.number'))).toBeChecked();
    await user.click(btn);
    await waitFor(() => expect(d.enqueued()[0]).toMatchObject({ fileName: 'x (2)', onExisting: 'skip' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('덮어쓰기는 한 번 더 묻고, 그대로 두면 넣지 않은 채 누른 단추로 돌아온다', async () => {
    checks({ exists: true, freeFileName: 'x (2)' });
    const { user } = await d.openDialog();
    await d.ready();
    await user.click(radio(t('conflict.overwrite')));
    await user.click(d.goButton());
    const ask = await screen.findByRole('alertdialog');
    expect(ask).toHaveTextContent(`${NAME}.mp4`);
    // 묻는 동안의 Mod+Enter는 넣지 않는다
    await fireEvent.keyDown(window, { key: 'Enter', ctrlKey: true });
    await user.click(within(ask).getByRole('button', { name: t('dialog.cancel.keepPaused') }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(d.enqueued()).toEqual([]);
    await waitFor(() => expect(document.activeElement).toBe(d.goButton()));

    await user.click(d.goButton());
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: t('dialog.overwrite.confirm') }));
    await waitFor(() => expect(d.enqueued()).toHaveLength(1));
    expect(d.enqueued()[0]).toMatchObject({ fileName: NAME, onExisting: 'overwrite' });
  });

  it('받다 만 같은 영상은 이어 가는 쪽이 기본이고, 처음부터를 고르면 그렇게 넣는다', async () => {
    checks({ partial: { bytes: 1_288_490_188, sameJob: true, recording: false } });
    const { user } = await d.openDialog();
    await d.ready();
    expect(radio(t('action.resume'))).toBeChecked();
    await user.click(radio(t('action.restartFresh')));
    await user.click(await d.ready());
    await waitFor(() => expect(d.enqueued()[0]).toMatchObject({ restart: true }));
  });

  it('번호를 붙일 이름이 없으면 까닭과 함께 막히고, 덮어쓰기를 고르면 풀린다', async () => {
    checks({ exists: true, freeFileName: null });
    const { user } = await d.openDialog();
    await screen.findByRole('radio', { name: t('conflict.overwrite') });
    blocked(d.goButton(), t('conflict.noFreeName.body'));
    expect(status()).toBe('');
    await user.click(radio(t('conflict.overwrite')));
    expect(d.goButton()).not.toHaveAttribute('aria-disabled', 'true');
    expect(status()).toBe('');
  });

  it('마치지 못한 녹화와 이름이 같으면 번호 이름으로 넣는다', async () => {
    checks({ partial: { bytes: 10, sameJob: false, recording: true }, freeFileName: 'x (2)' });
    const { user } = await d.openDialog();
    await user.click(await d.ready());
    await waitFor(() => expect(d.enqueued()[0]).toMatchObject({ fileName: 'x (2)', restart: false }));
  });

  it('목록에 이미 있으면 막고, [목록에서 보기]는 창을 닫고 그 줄로 간다', async () => {
    checks({ duplicateJobId: 7 });
    const reveal = vi.spyOn(jobs, 'reveal').mockImplementation(() => {});
    const { user } = await d.openDialog();
    const go = await screen.findByRole('button', { name: actionLabel('showInList') });
    blocked(d.goButton(), t('conflict.inQueue'));
    expect(status()).toBe('');
    await user.click(d.goButton());
    expect(d.enqueued()).toEqual([]);
    await user.click(go);
    expect(download.phase).toBe('closed');
    await waitFor(() => expect(reveal).toHaveBeenCalledExactlyOnceWith(7));
  });
});

describe('바닥 글', () => {
  it('검사가 늦으면 확인하는 중이라고 말한다. 곧 끝나면 말하지 않는다', async () => {
    let give!: (c: OutputCheck) => void;
    d.on('check_output', () => new Promise((ok) => (give = ok as never)));
    await d.openDialog();
    await wait();
    expect(status()).toBe('');
    await wait(LOADER_DELAY_MS);
    blocked(d.goButton(), t('card.download.checking'));
    give(check());
    await d.ready();
    expect(status()).toBe('');
  });

  it('구간을 정하지 않으면 왼쪽 안내가 막힌 까닭이고 바닥에는 쓰지 않는다', async () => {
    const { user } = await d.openDialog();
    await d.ready();
    const asked = d.sent('check_output').length;
    await user.click(d.rangeRadio());
    blocked(d.goButton(START), t('download.need'));
    expect(status()).toBe('');
    await user.click(d.goButton(START));
    await wait();
    expect(d.sent('check_output')).toHaveLength(asked);
    expect(d.enqueued()).toEqual([]);
    // 키로 눌렀으면 정할 칸으로 데려간다
    await user.keyboard('{Control>}{Enter}{/Control}');
    await waitFor(() => expect(document.activeElement).toBe(d.field('start')));
  });
});

describe('넣기', () => {
  it('전체를 넣으면 창이 닫히고 알린다', async () => {
    const { user } = await d.openDialog();
    await user.click(await d.ready());
    await waitFor(() => expect(download.phase).toBe('closed'));
    expect(d.enqueued()).toHaveLength(1);
    expect(d.enqueued()[0]).not.toHaveProperty('range');
    expect(d.enqueued()[0]).not.toHaveProperty('scheduledAt');
    expect(toasts.visible.map((x) => x.message)).toEqual([t('card.added')]);
    expect(download.lastClose).toBe('enqueue');
  });

  it('구간을 넣으면 창이 남고 시각이 비어 이어서 넣을 수 있다. 토스트는 없다', async () => {
    const { user } = await d.openDialog();
    await user.click(d.rangeRadio());
    await d.typeTimes('0:10:00', '0:20:00');
    await user.click(await d.ready(START));
    await waitFor(() => expect(d.enqueued()).toHaveLength(1));
    expect(d.enqueued()[0].range).toEqual({ startMs: 600_000, endMs: 1_200_000 });
    await waitFor(() => expect(d.field('start')).toHaveValue('0:00:00'));
    expect(document.activeElement).toBe(d.field('start'));
    expect(status()).toBe(t('download.addedStatus', { n: 1, range: '0:10:00~0:20:00' }));
    expect(d.goButton(t('common.close'))).toBeInTheDocument();
    expect(toasts.visible).toEqual([]);

    await d.typeTimes('0:30:00', '0:40:00');
    await user.click(await d.ready(START));
    await waitFor(() => expect(d.enqueued()).toHaveLength(2));
    expect(d.enqueued()[1].range).toEqual({ startMs: 1_800_000, endMs: 2_400_000 });
    await waitFor(() => expect(status()).toBe(t('download.addedStatus', { n: 2, range: '0:30:00~0:40:00' })));
  });

  it('실패하면 창과 고른 값이 남고, [다시 시도]로 한 번 더 넣는다', async () => {
    d.fail('enqueue', 'network');
    const { user } = await d.openDialog();
    await user.click(await d.ready());
    const retry = await screen.findByRole('button', { name: actionLabel('retry') });
    expect(download.phase).toBe('ready');
    await d.ready();
    d.on('enqueue', () => null);
    await user.click(retry);
    await waitFor(() => expect(download.phase).toBe('closed'));
    expect(d.enqueued()).toHaveLength(2);
  });

  it('Mod+Enter도 같은 길이다. 조합 중이거나 길게 누른 것은 거른다', async () => {
    const { user } = await d.openDialog();
    await d.ready();
    await fireEvent.keyDown(window, { key: 'Enter', ctrlKey: true, isComposing: true });
    await fireEvent.keyDown(window, { key: 'Enter', ctrlKey: true, repeat: true });
    await wait(20);
    expect(d.enqueued()).toEqual([]);
    await user.keyboard('{Control>}{Enter}{/Control}');
    await waitFor(() => expect(d.enqueued()).toHaveLength(1));
  });

  it('이름을 고치다 누른 Mod+Enter는 저장하고 검사가 온 뒤 그 이름으로 넣는다', async () => {
    const { user } = await d.openDialog();
    await d.ready();
    await user.click(nameRow());
    await user.clear(nameArea());
    await user.type(nameArea(), '고친 이름{Control>}{Enter}{/Control}');
    await waitFor(() => expect(d.enqueued()).toHaveLength(1));
    expect(d.enqueued()[0]).toMatchObject({ fileName: '고친 이름' });
  });

  it('넣는 동안 다시 눌러도 한 번이다', async () => {
    let give!: (v: unknown) => void;
    const { user } = await d.openDialog();
    d.on('enqueue', () => new Promise((ok) => (give = ok)));
    const btn = await d.ready();
    await user.click(btn);
    await waitFor(() => expect(d.enqueued()).toHaveLength(1));
    expect(btn).toHaveAttribute('aria-busy', 'true');
    await user.click(btn);
    await user.keyboard('{Control>}{Enter}{/Control}');
    give(null);
    await waitFor(() => expect(download.phase).toBe('closed'));
    expect(d.enqueued()).toHaveLength(1);
  });
});

describe('겹친 동작', () => {
  /** 답을 붙들어 둔다 */
  const hold = (cmd: string) => {
    let give!: (v: unknown) => void;
    d.on(cmd, () => new Promise((ok) => (give = ok)));
    return (v: unknown) => give(v);
  };
  const submitKey = '{Control>}{Enter}{/Control}';

  it('다시 확인하는 동안 한 번 더 누른 Mod+Enter는 멈춘 뒤에 저절로 넣지 않는다', async () => {
    const view = d.fresh();
    const { user } = await d.openDialog(view);
    await d.ready();
    const give = hold('resolve');
    await user.keyboard(submitKey);
    await waitFor(() => expect(d.sent('resolve')).toHaveLength(1));
    await user.keyboard(submitKey);
    give({ ...view, playbackKind: 'progressive', qualities: [quality({ id: 'v720', label: '720p', resolution: 720 }), quality({ id: 'v480', label: '480p', resolution: 480 })] });
    await screen.findByText(t('download.qualityGone', { quality: '1080p' }));
    await d.ready();
    await wait();
    expect(d.enqueued()).toEqual([]);
  });

  it('다시 확인하는 동안 화질을 바꾸면 그 화질로 이어서 넣는다', async () => {
    const view = d.fresh();
    const { user } = await d.openDialog(view);
    await d.ready();
    const give = hold('resolve');
    await user.keyboard(submitKey);
    await waitFor(() => expect(d.sent('resolve')).toHaveLength(1));
    await pickQuality(user, 1);
    d.on('resolve', () => view);
    give(view);
    await waitFor(() => expect(d.enqueued()).toHaveLength(1));
    expect(d.enqueued()[0]).toMatchObject({ qualityId: view.qualities[1].id });
  });

  it('넣기에 실패했을 때도 겹쳐 누른 키가 저절로 다시 넣지 않는다', async () => {
    const { user } = await d.openDialog();
    await d.ready();
    let refuse!: (e: unknown) => void;
    d.on('enqueue', () => new Promise((_, no) => (refuse = no)));
    await user.keyboard(submitKey);
    await waitFor(() => expect(d.enqueued()).toHaveLength(1));
    await user.keyboard(submitKey);
    refuse(d.appError('network'));
    await screen.findByRole('button', { name: actionLabel('retry') });
    await d.ready();
    await wait();
    expect(d.enqueued()).toHaveLength(1);
  });

  it('넣는 사이 창을 닫아도 넣은 것은 알리고, 넣은 영상의 고르던 값은 지운다', async () => {
    const view = d.fresh();
    const { user } = await d.openDialog(view);
    await d.ready();
    await pickQuality(user, 1);
    const give = hold('enqueue');
    await user.click(await d.ready());
    await waitFor(() => expect(d.enqueued()).toHaveLength(1));
    await user.click(d.goButton(t('common.cancel')));
    expect(download.phase).toBe('closed');
    give(null);
    await waitFor(() => expect(toasts.visible.map((x) => x.message)).toEqual([t('card.added')]));
    download.openResolved(view);
    await waitFor(() => expect(shownValue(qualityBox())).toContain('1080p'));
  });

  it('넣는 사이 창을 닫았는데 실패했으면 그 까닭을 알린다', async () => {
    const { user } = await d.openDialog();
    let refuse!: (e: unknown) => void;
    d.on('enqueue', () => new Promise((_, no) => (refuse = no)));
    await user.click(await d.ready());
    await waitFor(() => expect(d.enqueued()).toHaveLength(1));
    download.close();
    refuse(d.appError('diskFull'));
    await waitFor(() => expect(toasts.visible.map((x) => x.message)).toEqual([errorCopy(d.appError('diskFull'), { place: 'other' }).title]));
  });

  it('[다시 시도]를 이름 검사가 끝나기 전에 눌러도 검사가 온 뒤 이어진다', async () => {
    d.fail('enqueue', 'network');
    const { user } = await d.openDialog();
    const btn = await d.ready();
    const give = hold('check_output');
    await user.click(btn);
    const retry = await screen.findByRole('button', { name: actionLabel('retry') });
    d.on('enqueue', () => null);
    await waitFor(() => expect(d.sent('check_output')).toHaveLength(2));
    await user.click(retry);
    expect(d.enqueued()).toHaveLength(1);
    give(check());
    await waitFor(() => expect(d.enqueued()).toHaveLength(2));
  });

  it('창 위에 다른 창이 떠 있으면 단축키를 듣지 않는다', async () => {
    const { user } = await d.openDialog();
    await user.click(d.rangeRadio());
    await d.typeTimes('0:10:00', '0:20:00');
    await d.ready(START);
    const top = document.createElement('div');
    const off = modalLayer(top, { opener: null });
    try {
      await user.keyboard(submitKey);
      await fireEvent.keyDown(document.body, { key: 'i', code: 'KeyI' });
      await wait();
      expect(d.enqueued()).toEqual([]);
      expect(d.sent('resolve')).toEqual([]);
      expect(d.field('start')).toHaveValue('0:10:00');
    } finally {
      off();
    }
  });

  it('덮어쓸지 묻는 동안의 Mod+Enter는 거른다', async () => {
    checks({ exists: true, freeFileName: 'x (2)' });
    const { user } = await d.openDialog();
    await user.click(await screen.findByRole('radio', { name: t('conflict.overwrite') }));
    await user.click(await d.ready());
    await screen.findByRole('alertdialog');
    await fireEvent.keyDown(window, { key: 'Enter', ctrlKey: true });
    await wait();
    expect(d.enqueued()).toEqual([]);
    expect(d.sent('resolve')).toHaveLength(1);
  });
});

describe('넣기 전에 다시 확인', () => {
  const vodOf = (view: ResolvedDto, over: Partial<ResolvedDto> = {}): ResolvedDto => ({ ...view, playbackKind: 'progressive', ...over });

  it('그대로면 바로 넣는다', async () => {
    const view = d.fresh();
    const { user } = await d.openDialog(view);
    await user.click(await d.ready());
    await waitFor(() => expect(d.enqueued()).toHaveLength(1));
    expect(d.sent('resolve')).toEqual([{ url: view.url }]);
  });

  it('형식이 바뀌었지만 같은 화질로 될 때는 새 형식으로 넣는다', async () => {
    const view = d.fresh();
    const { user } = await d.openDialog(view);
    await d.ready();
    d.on('resolve', () => vodOf(view, { qualities: [quality({ id: 'v1080' })] }));
    await user.click(d.goButton());
    await waitFor(() => expect(d.enqueued()).toHaveLength(1));
    expect(d.enqueued()[0]).toMatchObject({ qualityId: 'v1080', expectedKind: 'progressive' });
    expect(d.sent('check_output').at(-1)).toMatchObject({ qualityId: 'v1080', expectedKind: 'progressive' });
  });

  it('고른 화질이 없어졌으면 멈추고 알린다. 한 번 더 누르면 새 화질로 넣는다', async () => {
    const view = d.fresh();
    const { user } = await d.openDialog(view);
    await d.ready();
    const next = vodOf(view, { qualities: [quality({ id: 'v720', label: '720p', resolution: 720 }), quality({ id: 'v480', label: '480p', resolution: 480 })] });
    d.on('resolve', () => next);
    await user.click(d.goButton());
    expect(await screen.findByText(t('download.qualityGone', { quality: '1080p' }))).toBeInTheDocument();
    expect(d.enqueued()).toEqual([]);
    expect(document.activeElement).toBe(d.goButton());
    await user.click(await d.ready());
    await waitFor(() => expect(d.enqueued()[0]).toMatchObject({ qualityId: 'v720' }));
  });

  it('구간을 쓸 수 없는 형식이 되면 멈추고, 정해 둔 구간을 적어 둔 채 전체로 바꾼다', async () => {
    const view = d.fresh();
    const { user } = await d.openDialog(view);
    await user.click(d.rangeRadio());
    await d.typeTimes('0:10:00', '0:20:00');
    await d.ready(START);
    d.on('resolve', () => ({ ...view, playbackKind: 'live' }));
    await user.click(d.goButton(START));
    const note = await screen.findByText(t('download.kept', { range: '0:10:00~0:20:00' }));
    expect(note.closest('[role="status"]')).toHaveTextContent(t('download.changed'));
    expect(d.enqueued()).toEqual([]);
    expect(screen.queryByRole('radio', { name: t('range.label') })).toBeNull();
  });

  it('확인에 실패하면 막지 않고 넣는다', async () => {
    const { user } = await d.openDialog();
    await d.ready();
    d.fail('resolve', 'network');
    await user.click(d.goButton());
    await waitFor(() => expect(d.enqueued()).toHaveLength(1));
  });

  it('그사이 내 영상이 아니게 되었으면 막는다', async () => {
    const { user } = await d.openDialog();
    await d.ready();
    d.fail('resolve', 'notOwnContent');
    await user.click(d.goButton());
    await waitFor(() => blocked(d.goButton(), errorCopy(d.appError('notOwnContent'), { place: 'resolve' }).title));
    expect(d.enqueued()).toEqual([]);
    expect(qualityBox()).toBeDisabled();
  });

  it('클립은 다시 확인하지 않는다', async () => {
    const clip = resolved({ url: 'https://chzzk.naver.com/clips/c1', content: { kind: 'clip', clipId: 'c1' }, playbackKind: 'progressive', meta: { ...resolved().meta, kind: 'clip' } });
    const { user } = await d.openDialog(clip);
    expect(screen.getByText(t('download.wholeOnly'))).toBeInTheDocument();
    await user.click(await d.ready());
    await waitFor(() => expect(d.enqueued()).toHaveLength(1));
    expect(d.sent('resolve')).toEqual([]);
  });
});

describe('다운로드할 때마다 폴더 묻기', () => {
  const DEFAULT = '/Movies/VOD Clip Downloader';
  const OTHER = '/Volumes/외장/영상';
  const exists = { exists: true, freeFileName: 'x (2)' };
  const once = () => screen.queryByText(t('card.askFolder.once'));
  function ask(byFolder: Record<string, Partial<OutputCheck>> = {}, over = {}) {
    settings.dto = { ...settings.dto!, askDownloadFolder: true, ...over };
    d.on('check_output', (a) => check({ fileName: a.fileName as string, ...byFolder[(a.folder as string | null) ?? DEFAULT] }));
    d.on('pick_folder', () => OTHER);
  }

  it('누르면 한 번 묻고 그 폴더로 넣는다. 기본 저장 폴더는 그대로 두고 마지막 폴더만 기억한다', async () => {
    ask();
    const { user } = await d.openDialog();
    await user.click(await d.ready());
    await waitFor(() => expect(d.enqueued()).toHaveLength(1));
    expect(d.sent('pick_folder')).toEqual([{ initial: DEFAULT, title: t('pickFolder.askTitle') }]);
    expect(d.enqueued()[0]).toMatchObject({ folder: OTHER });
    expect(d.sent('update_settings')).toEqual([{ patch: { lastAskFolder: OTHER } }]);
  });

  it('구간을 넣고 창이 남으면 이번에 고른 폴더는 버린다. 다음 구간은 다시 원래 저장 폴더다', async () => {
    ask();
    const { user } = await d.openDialog();
    await user.click(d.rangeRadio());
    await d.typeTimes('0:10:00', '0:20:00');
    await user.click(await d.ready(START));
    await waitFor(() => expect(status()).toBe(t('download.addedStatus', { n: 1, range: '0:10:00~0:20:00' })));
    expect(d.enqueued()[0]).toMatchObject({ folder: OTHER });
    expect(folderRow()).toHaveAccessibleName(t('download.folder.a11y', { path: DEFAULT }));
    expect(once()).toBeNull();
  });

  it('멈췄다가 넣은 구간도 고른 폴더를 남기지 않는다. 그사이 직접 바꾼 폴더는 남는다', async () => {
    ask({ [OTHER]: exists });
    const { user } = await d.openDialog();
    await user.click(d.rangeRadio());
    await d.typeTimes('0:10:00', '0:20:00');
    await user.click(await d.ready(START));
    await waitFor(() => expect(once()).toBeInTheDocument());
    await user.click(await d.ready(START));
    await waitFor(() => expect(d.enqueued()).toHaveLength(1));
    await waitFor(() => expect(folderRow()).toHaveAccessibleName(t('download.folder.a11y', { path: DEFAULT })));

    d.on('pick_folder', () => '/새 폴더');
    await user.click(folderRow());
    await d.typeTimes('0:30:00', '0:40:00');
    await user.click(await d.ready(START));
    await waitFor(() => expect(d.enqueued()).toHaveLength(2));
    expect(folderRow()).toHaveAccessibleName(t('download.folder.a11y', { path: '/새 폴더' }));
  });

  it('폴더를 고르는 사이 창이 사라졌으면(로그아웃) 넣지 않는다', async () => {
    ask();
    let give!: (v: string | null) => void;
    d.on('pick_folder', () => new Promise((ok) => (give = ok)));
    const { user } = await d.openDialog();
    await user.click(await d.ready());
    await waitFor(() => expect(d.sent('pick_folder')).toHaveLength(1));
    download.close({ quiet: true });
    give(OTHER);
    await wait();
    expect(d.enqueued()).toEqual([]);
    expect(d.sent('update_settings')).toEqual([]);
  });

  it('묻는 창은 지난번에 고른 폴더에서 시작한다', async () => {
    ask({}, { lastAskFolder: '/지난/폴더' });
    const { user } = await d.openDialog();
    await user.click(await d.ready());
    await waitFor(() => expect(d.sent('pick_folder')).toMatchObject([{ initial: '/지난/폴더' }]));
  });

  it('취소하면 넣지 않고 초점은 누른 단추에 있다. 고르는 동안은 확인 중이라고 하지 않는다', async () => {
    ask();
    let give!: (v: string | null) => void;
    d.on('pick_folder', () => new Promise((ok) => (give = ok)));
    const { user } = await d.openDialog();
    const btn = await d.ready();
    await user.click(btn);
    await waitFor(() => expect(d.sent('pick_folder')).toHaveLength(1));
    await wait(LOADER_DELAY_MS + 50);
    expect(status()).toBe('');
    await user.click(btn);
    give(null);
    await waitFor(() => expect(document.activeElement).toBe(btn));
    expect(d.sent('pick_folder')).toHaveLength(1);
    expect(d.enqueued()).toEqual([]);
  });

  it.each([
    ['받다 만 파일', { partial: { bytes: 10, sameJob: false, recording: false }, freeFileName: 'x (2)' }],
    ['같은 이름', exists],
    ['다르게 정리된 이름', { fileName: '짧은 이름' }],
  ])('고른 폴더에 %s이 있으면 멈추고 새 안내를 보인다. 고르던 것은 기본으로 돌아간다', async (_, over) => {
    ask({ [DEFAULT]: exists, [OTHER]: over });
    const { user } = await d.openDialog();
    await user.click(await screen.findByRole('radio', { name: t('conflict.overwrite') }));
    await user.click(await d.ready());
    await waitFor(() => expect(once()).toBeInTheDocument());
    expect(folderRow()).toHaveAccessibleName(t('download.folder.a11y', { path: OTHER }));
    expect(d.enqueued()).toEqual([]);
    expect(screen.queryByRole('radio', { name: t('conflict.overwrite') })?.matches(':checked') ?? false).toBe(false);
    expect(document.activeElement).toBe(d.goButton());
    // 다시 누르면 방금 고른 폴더에서 시작하고, 같은 폴더면 넣는다
    await user.click(await d.ready());
    await waitFor(() => expect(d.enqueued()).toHaveLength(1));
    expect(d.sent('pick_folder').at(-1)).toMatchObject({ initial: OTHER });
  });

  it('멈추면 새 안내를 화면에 들이고, 키보드로 눌렀을 때만 돌아온 초점의 테두리를 보인다', async () => {
    ask({ [OTHER]: exists });
    const shown: Element[] = [];
    Element.prototype.scrollIntoView = function () {
      shown.push(this);
    };
    const focus = vi.spyOn(HTMLElement.prototype, 'focus');
    const last = () => focus.mock.calls.at(-1)?.[0];
    const { user } = await d.openDialog();
    await user.click(await d.ready());
    await waitFor(() => expect(once()).toBeInTheDocument());
    expect(shown.at(-1)).toContainElement(screen.getByRole('radio', { name: t('conflict.number') }));
    expect(last()).toMatchObject({ preventScroll: true, focusVisible: false });
    await d.ready();
    d.on('pick_folder', () => null);
    const before = shown.length;
    await fireEvent.keyDown(window, { key: 'Enter', ctrlKey: true });
    await waitFor(() => expect(last()).toMatchObject({ preventScroll: true, focusVisible: true }));
    // 취소는 새로 생긴 안내가 없으니 화면을 움직이지 않는다
    expect(shown).toHaveLength(before);
    Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
  });

  it('덮어쓰기 확인은 같은 폴더를 골랐을 때만 묻는다', async () => {
    ask({ [DEFAULT]: exists });
    const { user } = await d.openDialog();
    await user.click(await screen.findByRole('radio', { name: t('conflict.overwrite') }));
    d.on('pick_folder', () => DEFAULT);
    await user.click(await d.ready());
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: t('dialog.cancel.keepPaused') }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    d.on('pick_folder', () => OTHER);
    await user.click(d.goButton());
    await waitFor(() => expect(d.enqueued()).toHaveLength(1));
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('지금 폴더 때문에 막혔어도 묻는 설정이면 누를 수 있다. 이름이 비었으면 아니다', async () => {
    ask({ [DEFAULT]: { duplicateJobId: 7 } });
    const { user } = await d.openDialog();
    await user.click(await d.ready());
    await waitFor(() => expect(d.enqueued()[0]).toMatchObject({ folder: OTHER }));
    cleanup();
    await d.openDialog();
    await d.ready();
    await user.click(nameRow());
    await user.clear(nameArea());
    await user.click(d.goButton());
    expect(d.sent('pick_folder')).toHaveLength(1);
  });

  it('창을 열지 못하거나 그 폴더를 확인하지 못하면 까닭을 보이고 넣지 않는다', async () => {
    ask();
    d.fail('pick_folder', 'io');
    const { user } = await d.openDialog();
    await user.click(await d.ready());
    expect(await screen.findByText(errorCopy(d.appError('io'), { place: 'resolve' }).title)).toBeInTheDocument();
    d.on('pick_folder', () => OTHER);
    d.on('check_output', (a) => {
      if (a.folder === OTHER) throw d.appError('diskFull');
      return check();
    });
    await user.click(d.goButton());
    expect((await screen.findAllByText(errorCopy(d.appError('diskFull'), { place: 'resolve' }).title)).length).toBeGreaterThan(0);
    expect(d.enqueued()).toEqual([]);
    expect(document.activeElement).toBe(d.goButton());
  });
});

describe('오류의 다음 행동', () => {
  it('원문은 [자세히] 안에 접혀 있고, [문제 보고용 정보 복사]를 누르면 그 단추가 복사했다고 한다', async () => {
    d.fail('enqueue', 'internal', { message: '셸 원문' });
    const { user } = await d.openDialog();
    await user.click(await d.ready());
    const raw = await screen.findByText(/셸 원문/);
    expect(raw).not.toBeVisible();
    expect(screen.getByRole('alert')).not.toHaveTextContent('셸 원문');
    const notice = raw.closest<HTMLElement>('.notice')!;
    await user.click(within(notice).getByText(t('common.details')));
    expect(raw).toBeVisible();
    await user.click(within(notice).getByRole('button', { name: actionLabel('copyReport') }));
    expect(await within(notice).findByRole('button', { name: t('action.copied') })).toBeInTheDocument();
  });

  it('저장 폴더가 문제면 폴더를 바꾸게 하고 그 폴더로 다시 검사한다', async () => {
    d.fail('check_output', 'diskFull');
    const { user } = await d.openDialog();
    const b = await screen.findByRole('button', { name: actionLabel('changeFolder') });
    blocked(d.goButton(), errorCopy(d.appError('diskFull'), { place: 'resolve' }).title);
    expect(status()).toBe('');
    checks({});
    d.on('pick_folder', () => '/새 폴더');
    await user.click(b);
    await d.ready();
    expect(d.sent('check_output').at(-1)).toMatchObject({ folder: '/새 폴더' });
    expect(screen.queryByRole('button', { name: actionLabel('changeFolder') })).toBeNull();
  });

  it('네이버 로그인 정보를 고쳐야 하면 창을 닫고 설정으로 간다. 다시 열면 고르던 값이 있다', async () => {
    const view = d.fresh();
    d.fail('enqueue', 'authRequired');
    const { user } = await d.openDialog(view);
    await d.ready();
    await pickQuality(user, 1);
    await user.click(await d.ready());
    const labels = errorCopy(d.appError('authRequired'), { place: 'resolve', cookiesEnabled: false, naverCookiesSaved: false }).actions.map((a) => actionLabel(a));
    await user.click(await screen.findByRole('button', { name: labels[0] }));
    expect(download.phase).toBe('closed');
    expect(ui.view).toBe('settings');
    download.openResolved(view);
    await waitFor(() => expect(shownValue(qualityBox())).toContain('720p'));
  });
});

describe('소유권', () => {
  const OTHER = `${'0'.repeat(31)}c`;
  const meta = { ...resolved().meta, channelName: '다른 채널', channelId: OTHER };
  const notOwn = (over: Partial<ResolvedDto> = {}) => d.fresh({ ownership: 'notOwn', meta, ...over });
  const recheck = () => screen.getByRole('button', { name: t('action.reresolve') });
  const title = () => errorCopy(d.appError('notOwnContent'), { place: 'resolve', channelName: '다른 채널', myChannel: '내 채널' }).title;

  beforeEach(() => {
    auth.status = { ...signedInAs('a1', '내 채널'), delegationsCheckedAt: 1_760_000_000 };
  });

  it('내 영상이 아니면 줄은 그대로 보이되 꺼져 있고, 막힌 단추의 설명은 알림의 제목이다', async () => {
    const { user } = await d.openDialog(notOwn());
    expect(side().getByText(title())).toBeInTheDocument();
    for (const el of [qualityBox(), folderRow(), nameRow(), d.wholeRadio(), d.rangeRadio()]) expect(el).toBeDisabled();
    blocked(d.goButton(), title());
    expect(status()).toBe('');
    await user.click(d.goButton());
    await user.keyboard('{Control>}{Enter}{/Control}');
    expect(d.enqueued()).toEqual([]);
    expect(d.sent('check_output')).toEqual([]);
    expect(side().getByRole('link', { name: helpLinkLabel('editors') })).toBeInTheDocument();
  });

  it('[다시 불러오기]는 한 번만 묻고, 맡은 채널이 되었으면 막힘이 풀린다', async () => {
    let give!: (v: ResolvedDto) => void;
    d.on('ownership_recheck', () => new Promise((ok) => (give = ok as never)));
    const view = notOwn();
    const { user } = await d.openDialog(view);
    await user.click(recheck());
    await waitFor(() => expect(recheck()).toHaveAttribute('aria-busy', 'true'));
    await user.click(recheck());
    expect(d.sent('ownership_recheck')).toEqual([{ url: view.url }]);
    give({ ...view, ownership: 'delegated' });
    await d.ready();
    expect(screen.queryByRole('button', { name: t('action.reresolve') })).toBeNull();
    expect(qualityBox()).toBeEnabled();
  });

  it('연결하지 못하면 그렇다고 하고 막힌 채로 둔다', async () => {
    d.fail('ownership_recheck', 'network');
    const { user } = await d.openDialog(notOwn());
    await user.click(recheck());
    expect(await screen.findByText(t('receive.recheck.offline'))).toBeInTheDocument();
    expect(d.goButton()).toHaveAttribute('aria-disabled', 'true');
  });

  it('확인하지 못한 영상도 막는다', async () => {
    await d.openDialog(d.fresh({ ownership: 'unknown' }));
    blocked(d.goButton(), errorCopy(d.appError('ownershipUnknown'), { place: 'resolve' }).title);
    expect(status()).toBe('');
  });

  it('관리자는 안내만 받고 넣을 수 있다', async () => {
    await d.openDialog(d.fresh({ ownership: 'adminOverride', meta }));
    expect(document.querySelector('.ownership .notice')).not.toBeNull();
    await d.ready();
  });

  it('맡은 채널의 생방송은 막다른 길이라 단추가 없고, 녹화 안내도 없다', async () => {
    auth.status = { ...auth.status!, delegatedChannels: [{ channelId: OTHER, channelName: '다른 채널' }] };
    await d.openDialog(liveResolved({ ownership: 'notOwn', meta: { ...liveResolved().meta, channelName: '다른 채널', channelId: OTHER } }));
    const copy = errorCopy(d.appError('notOwnContent'), { place: 'resolve', channelName: '다른 채널', delegatedLive: true });
    const notice = side().getByText(copy.title).closest<HTMLElement>('.notice')!;
    expect(within(notice).queryAllByRole('button')).toEqual([]);
    expect(screen.queryByText(t('card.live.body'))).toBeNull();
    expect(d.goButton(t('card.live.start'))).toHaveAttribute('aria-disabled', 'true');
  });

  it('넣다가 거절되면 오류의 [다시 불러오기]가 같은 것을 묻는다', async () => {
    d.fail('enqueue', 'notOwnContent');
    const view = d.fresh();
    d.on('ownership_recheck', () => view);
    const { user } = await d.openDialog(view);
    await user.click(await d.ready());
    await user.click(await screen.findByRole('button', { name: t('action.reresolve') }));
    await waitFor(() => expect(d.sent('ownership_recheck')).toHaveLength(1));
  });
});

describe('이미 다운로드한 것', () => {
  it('전체를 받은 영상은 [구간]부터 고르고, 폴더 단추는 그 파일을 보인다. [영상 전체]로 바꾸면 다시 받는다', async () => {
    const view = d.fresh();
    const content = view.content;
    library.records = [libraryRecord(1, { content })];
    const { user } = await d.openDialog(view);
    expect(d.rangeRadio()).toBeChecked();
    blocked(d.goButton(START), t('download.need'));
    const had = t('download.had', { quality: '1080p' });
    expect(side().getByText(had)).toBeInTheDocument();
    const reveal = revealLabel('linux');
    await user.click(screen.getByRole('button', { name: t('download.reveal.a11y', { had, reveal }) }));
    expect(d.sent('reveal_library_file')).toEqual([{ id: 1 }]);
    await user.click(d.wholeRadio());
    await user.click(await d.ready());
    await waitFor(() => expect(d.enqueued()).toHaveLength(1));
  });

  it('파일이 없어졌으면 전체부터 고르고 폴더 단추가 없다', async () => {
    const view = d.fresh();
    library.records = [libraryRecord(1, { content: view.content })];
    d.on('check_library_files', () => [{ id: 1, state: 'missing' }]);
    await d.openDialog(view);
    await waitFor(() => expect(d.wholeRadio()).toBeChecked());
    expect(screen.queryByRole('button', { name: new RegExp(revealLabel('linux')) })).toBeNull();
  });
});

describe('창이 떠 있는 동안 바뀐 기록', () => {
  it('고르던 쪽이 저절로 넘어가지 않는다: 받던 것이 끝나도, 파일을 다시 확인해도', async () => {
    const view = d.fresh();
    const { user } = await d.openDialog(view);
    await d.ready();
    await user.click(nameRow());
    library.records = [libraryRecord(1, { content: view.content })];
    await screen.findByText(t('download.had', { quality: '1080p' }));
    await waitFor(() => expect(library.fileState(1)).not.toBeUndefined());
    await wait(20);
    expect(d.wholeRadio()).toBeChecked();
    expect(nameArea()).toBeInTheDocument();
  });

  it('파일이 있는지 늦게 알아도(느린 드라이브) 그사이 무엇이든 고쳤으면 그대로 둔다', async () => {
    const view = d.fresh();
    library.records = [libraryRecord(91, { content: view.content })];
    let give!: (v: unknown) => void;
    d.on('check_library_files', () => new Promise((ok) => (give = ok)));
    const { user } = await d.openDialog(view);
    expect(d.rangeRadio()).toBeChecked();
    await pickQuality(user, 1);
    give([{ id: 91, state: 'missing' }]);
    await waitFor(() => expect(library.fileState(91)).toBe('missing'));
    await wait(20);
    expect(d.rangeRadio()).toBeChecked();
  });
});

describe('생방송', () => {
  it('부분도 시작 시점도 고르지 않고 [녹화하기] 하나다', async () => {
    const { user } = await d.openDialog(liveResolved({ qualities: [quality(), audioQuality()].slice(0, 1) }));
    expect(screen.getByText(t('card.live.body'))).toBeInTheDocument();
    expect(screen.queryByRole('radiogroup', { name: t('download.part.label') })).toBeNull();
    expect(screen.queryByRole('combobox', { name: new RegExp(`^${t('download.when')}`) })).toBeNull();
    await user.click(await d.ready(t('card.live.start')));
    await waitFor(() => expect(d.enqueued()).toHaveLength(1));
  });
});

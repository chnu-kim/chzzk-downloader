import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { libraryRecord as rec } from '../../../test/fixtures';
import type { LibraryFileState } from '../../bindings';
import { t } from '../../copy/ko';
import { revealLabel } from '../../platform';
import { platform } from '../../stores/platform.svelte';
import { ICONS } from '../ui/icons';
import FileRow from './FileRow.svelte';

const now = { y: 2026, mo: 12, d: 28, h: 12, mi: 0 };
const base = rec(1, { title: '금요일 밤', channelName: '별마루', drive: 'E:' });

function show(state: LibraryFileState | null, record = base) {
  const props = { record, state, now, onopen: vi.fn(), onreveal: vi.fn(), ondragout: vi.fn(async () => {}), onforget: vi.fn(), ontrash: vi.fn(), picked: false, onpick: vi.fn(), onlost: vi.fn() };
  return { ...render(FileRow, props), props };
}
const folderName = () => t('a11y.file.reveal', { title: '금요일 밤', what: t('files.whole'), action: revealLabel(platform.os) });
/** 줄의 단추 가운데 [⋯]가 아닌 것 */
const main = () => screen.queryAllByRole('button').filter((b) => !b.hasAttribute('aria-haspopup'));
const text = (c: HTMLElement) => c.textContent!.replace(/\u00a0/g, ' ');

describe('FileRow', () => {
  it.each([null, 'present', 'unknown'] as const)('%s: 폴더 단추만 있고 문제라고 말하지 않는다', async (state) => {
    const { container, props } = show(state);
    const [button, ...rest] = main();
    expect(rest).toEqual([]);
    expect(button).toHaveAccessibleName(folderName());
    expect(button).toHaveAttribute('title', revealLabel(platform.os));
    expect(text(container)).toContain(`${t('files.whole')} · 1080p`);
    expect(text(container)).toContain(t('files.drive', { drive: 'E:' }));
    await userEvent.click(button);
    expect(props.onreveal).toHaveBeenCalledOnce();
  });

  it.each([
    ['missing', 'file.notFound'],
    ['different', 'file.different'],
  ] as const)('%s: 폴더 단추 대신 파일 창을 여는 단추, 드라이브는 뺀다', async (state, key) => {
    const { container, props } = show(state);
    const [button, ...rest] = main();
    expect(rest).toEqual([]);
    expect(button).toHaveAccessibleName(`${t(key)} 금요일 밤 ${t('files.whole')}\u00a0· 1080p`);
    expect(text(container)).not.toContain(t('files.drive', { drive: 'E:' }));
    await userEvent.click(button);
    expect(props.onopen).toHaveBeenCalledWith(button);
  });

  it('driveMissing: 파일을 여는 단추가 없고 드라이브 이름은 남는다', () => {
    const { container } = show('driveMissing');
    expect(main()).toEqual([]);
    expect(text(container)).toContain(t('file.driveGone'));
    expect(text(container)).toContain(t('files.drive', { drive: 'E:' }));
  });

  it.each([
    ['영상', base, 'image'],
    ['클립', { ...base, content: { kind: 'clip' as const, clipId: 'c' } }, 'image'],
    ['녹화', { ...base, origin: 'recorded' as const, content: { kind: 'live' as const, channelId: 'c' } }, 'video'],
  ])('그림이 없는 %s 줄의 아이콘은 종류를 따른다', (_, record, icon) => {
    const { container } = show('present', { ...record, thumb: null });
    const drawn = [...container.querySelectorAll('[data-thumb] path')].map((p) => p.getAttribute('d'));
    expect(drawn).toEqual([...ICONS[icon as 'image' | 'video'].paths]);
  });

  it('줄 자체를 눌러도 아무 일이 없다', async () => {
    const { props } = show('missing');
    await userEvent.click(screen.getByText('금요일 밤', { selector: '.title' }));
    expect(props.onopen).not.toHaveBeenCalled();
  });

  it('초점이 있던 단추가 사라지면 같은 줄에 남은 단추로 옮기게 알린다', async () => {
    const { rerender, props } = show('present');
    main()[0].focus();
    await rerender({ state: 'present' });
    expect(props.onlost).not.toHaveBeenCalled();
    await rerender({ state: 'missing' });
    expect(props.onlost).toHaveBeenCalledOnce();
  });

  it('초점이 다른 곳에 있으면 상태가 바뀌어도 옮기지 않는다', async () => {
    const { rerender, props } = show('present');
    await rerender({ state: 'missing' });
    expect(props.onlost).not.toHaveBeenCalled();
  });

  it.each([
    ['present', base, 'file.forget'],
    ['missing', base, 'file.forget'],
    ['driveMissing', { ...base, origin: 'recorded' as const, content: { kind: 'live' as const, channelId: 'c' } }, 'file.forget.recording'],
  ] as const)('%s: [⋯]에서 기록을 지운다', async (state, record, key) => {
    const { props } = show(state, record);
    await userEvent.click(screen.getByRole('button', { name: t('a11y.more', { title: '금요일 밤' }) }));
    await userEvent.click(screen.getByRole('menuitem', { name: t(key) }));
    expect(props.onforget).toHaveBeenCalledOnce();
  });

  it.each([
    ['present', true],
    [null, true],
    ['missing', false],
    ['different', false],
    ['driveMissing', false],
  ] as const)('%s: 파일이 있을 때만 휴지통으로 보낼 수 있다', async (state, can) => {
    const { props } = show(state);
    await userEvent.click(screen.getByRole('button', { name: t('a11y.more', { title: '금요일 밤' }) }));
    const item = screen.queryByRole('menuitem', { name: t('file.trash') });
    expect(item !== null).toBe(can);
    if (!item) return;
    await userEvent.click(item);
    expect(props.ontrash).toHaveBeenCalledOnce();
    expect(props.onforget).not.toHaveBeenCalled();
  });

  it('크기를 모르면 비운다', () => {
    const { container } = show('present', { ...base, bytes: null });
    expect(container.querySelector('.size')).toHaveTextContent(/^$/);
  });
});

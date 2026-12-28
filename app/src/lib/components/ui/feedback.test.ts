import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TOAST_MS } from '../../timing';
import { toasts } from '../../stores/toast.svelte';
import Toaster from '../app/Toaster.svelte';
import ConfirmDialog from './ConfirmDialog.svelte';
import { dialogFront } from './dialogQueue.svelte';
import { leaveMotion } from './focus';
import DialogHarness from './test/DialogHarness.svelte';
import NoticeHarness from './test/NoticeHarness.svelte';
import Icon from './Icon.svelte';
import { TONE_ICON } from './Notice.svelte';
import { TONE } from './vocab';
import Toast from './Toast.svelte';

const SRC = join(__dirname, '..', '..', '..');

/** inert가 아닌 층(대화상자가 열린 동안 사용자가 닿는 곳) */
function liveLayer(): HTMLElement {
  const layers = [...document.body.children].filter((c) => !c.hasAttribute('inert')) as HTMLElement[];
  expect(layers).toHaveLength(1);
  return layers[0];
}

describe('Dialog', () => {
  it('열면 primary에 포커스, Tab을 가두고, Esc는 onclose만 부르고 연 요소로 돌아간다', async () => {
    const user = userEvent.setup();
    render(DialogHarness);
    const opener = screen.getByRole('button', { name: '열기' });
    await user.click(opener);

    const dialog = screen.getByRole('alertdialog', { name: '다운로드를 멈추고 닫을까요?' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveAttribute('data-focus-container');
    const keep = screen.getByRole('button', { name: '다운로드 계속' });
    const close = screen.getByRole('button', { name: '닫기' });
    await waitFor(() => expect(keep).toHaveFocus());

    await user.tab(); // 끝에서 처음으로
    expect(close).toHaveFocus();
    await user.tab({ shift: true }); // 처음에서 끝으로
    expect(keep).toHaveFocus();
    await user.tab({ shift: true });
    expect(close).toHaveFocus();

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(screen.getByTestId('closed')).toHaveTextContent('1');
    expect(screen.getByTestId('primary-runs')).toHaveTextContent('0');
    expect(screen.getByTestId('secondary-runs')).toHaveTextContent('0');
    expect(opener).toHaveFocus();
  });

  it('연 요소가 닫힐 때 사라졌으면 returnFocus를 부르고, 남아 있으면 부르지 않는다', async () => {
    const returnFocus = vi.fn();
    const base = { title: '확인', body: '본문', primary: { id: 'ok', label: '확인', onclick: () => {} }, onclose: () => {} };
    const opener = document.createElement('button');
    document.body.append(opener);
    opener.focus();
    const view = render(ConfirmDialog, { ...base, open: true, returnFocus });
    await waitFor(() => expect(screen.getByRole('button', { name: '확인' })).toHaveFocus());
    opener.remove();
    await view.rerender({ ...base, open: false, returnFocus });
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(returnFocus).toHaveBeenCalledTimes(1);
    view.unmount();

    const stay = document.createElement('button');
    document.body.append(stay);
    stay.focus();
    const again = render(ConfirmDialog, { ...base, open: true, returnFocus });
    await waitFor(() => expect(screen.getByRole('button', { name: '확인' })).toHaveFocus());
    await again.rerender({ ...base, open: false, returnFocus });
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(returnFocus).toHaveBeenCalledTimes(1);
    expect(stay).toHaveFocus();
    stay.remove();
  });

  it('opener="app"이면 첫 포커스에 링 표식을 달고 포커스가 떠나면 뗀다, 기본(user)은 표식이 없다(DC-09 09.4)', async () => {
    const base = { title: '확인', body: '본문', primary: { id: 'ok', label: '확인', onclick: () => {} }, secondary: { id: 'run', label: '실행', onclick: () => {} }, onclose: () => {} };
    const app = render(ConfirmDialog, { ...base, open: true, opener: 'app' });
    const ok = screen.getByRole('button', { name: '확인' });
    await waitFor(() => expect(ok).toHaveFocus());
    expect(ok).toHaveAttribute('data-focus-ring');
    screen.getByRole('button', { name: '실행' }).focus();
    expect(ok).not.toHaveAttribute('data-focus-ring');
    ok.focus();
    expect(ok).not.toHaveAttribute('data-focus-ring');
    await app.rerender({ ...base, open: false, opener: 'app' });
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    app.unmount();

    const user = render(ConfirmDialog, { ...base, open: true });
    await waitFor(() => expect(screen.getByRole('button', { name: '확인' })).toHaveFocus());
    expect(screen.getByRole('button', { name: '확인' })).not.toHaveAttribute('data-focus-ring');
    await user.rerender({ ...base, open: false });
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    user.unmount();
  });

  it('앱이 스스로 여는 대화상자(D1 창 닫기)는 opener="app"이다. D3(예전 설정)는 대화상자가 아니다(DC-71)', () => {
    const src = (rel: string) => readFileSync(join(SRC, rel), 'utf8');
    expect(src('lib/components/app/CloseGuard.svelte')).toMatch(/<ConfirmDialog[^>]*\sopener="app"/);
    expect(existsSync(join(SRC, 'lib/components/settings/LegacyFound.svelte'))).toBe(false);
    expect(src('lib/components/receive/LegacyNotice.svelte')).not.toMatch(/<(Confirm)?Dialog\b/);
  });

  it('inert 아닌 층에 .btn-primary가 정확히 1개이고 DOM 마지막 버튼이다', async () => {
    const user = userEvent.setup();
    render(DialogHarness);
    await user.click(screen.getByRole('button', { name: '열기' }));
    const layer = liveLayer();
    const primaries = layer.querySelectorAll('.btn-primary');
    expect(primaries).toHaveLength(1);
    const buttons = layer.querySelectorAll('button');
    expect(buttons[buttons.length - 1]).toBe(primaries[0]);
    expect(buttons[0]).toHaveTextContent('닫기');
  });

  it('primary 위 Enter는 primary.onclick, 버튼이 아닌 곳의 Enter는 아무것도 하지 않는다', async () => {
    const user = userEvent.setup();
    render(DialogHarness);
    await user.click(screen.getByRole('button', { name: '열기' }));
    const dialog = screen.getByRole('alertdialog');

    dialog.focus();
    await user.keyboard('{Enter}');
    expect(screen.getByTestId('primary-runs')).toHaveTextContent('0');
    expect(screen.getByTestId('secondary-runs')).toHaveTextContent('0');
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();

    screen.getByRole('button', { name: '다운로드 계속' }).focus();
    await user.keyboard('{Enter}');
    expect(screen.getByTestId('primary-runs')).toHaveTextContent('1');
    expect(screen.getByTestId('secondary-runs')).toHaveTextContent('0');
  });

  it('scrim을 눌러도 닫히지 않는다', async () => {
    const user = userEvent.setup();
    render(DialogHarness);
    await user.click(screen.getByRole('button', { name: '열기' }));
    await user.click(document.querySelector('.scrim') as HTMLElement);
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    expect(screen.getByTestId('closed')).toHaveTextContent('0');
  });

  it('danger secondary에는 tone-danger, neutral이면 없다', async () => {
    const user = userEvent.setup();
    const danger = render(DialogHarness, { secondaryTone: 'danger' });
    await user.click(screen.getByRole('button', { name: '열기' }));
    expect(screen.getByRole('button', { name: '닫기' })).toHaveClass('tone-danger');
    await user.click(screen.getByRole('button', { name: '닫기' }));
    danger.unmount();

    render(DialogHarness, { secondaryTone: 'neutral' });
    await user.click(screen.getByRole('button', { name: '열기' }));
    expect(screen.getByRole('button', { name: '닫기' })).not.toHaveClass('tone-danger');
  });

  it('위험 단추를 떼는 auto 여백은 뒤따르는 기본 단추의 시작 쪽에 있다: 감기면 두 단추가 같은 끝 열에 쌓인다(검증 v3 visual2-1)', () => {
    const css = readFileSync(join(__dirname, '../../../styles/ui.css'), 'utf8');
    expect(css).toMatch(/\.dialog > \.actions > \.tone-danger \+ \.btn \{\s*margin-inline-start: auto;\s*\}/);
    // 위험 단추 끝 쪽 auto는 감긴 줄에서 위험 단추를 윗줄 왼쪽에 남겨 계단을 만든다
    expect(css).not.toMatch(/\.dialog > \.actions > \.tone-danger \{\s*margin-inline-end: auto/);
    expect(css).toMatch(/\.dialog > \.actions \{[^}]*justify-content: flex-end;/);
  });

  it('열린 동안 body의 다른 자식은 inert이고, 닫으면 원래대로 돌아온다', async () => {
    const user = userEvent.setup();
    const { container } = render(DialogHarness);
    const sibling = document.createElement('div');
    sibling.setAttribute('inert', 'prev');
    document.body.append(sibling);
    await user.click(screen.getByRole('button', { name: '열기' }));

    const scrim = document.querySelector('.scrim') as HTMLElement;
    expect(scrim.parentElement).toBe(document.body);
    expect(scrim.hasAttribute('inert')).toBe(false);
    expect(container.parentElement).toBe(document.body);
    expect(container.hasAttribute('inert')).toBe(true);
    expect(sibling.getAttribute('inert')).toBe('');

    await user.click(screen.getByRole('button', { name: '다운로드 계속' }));
    await waitFor(() => expect(document.querySelector('.scrim')).toBeNull());
    expect(container.hasAttribute('inert')).toBe(false);
    expect(sibling.getAttribute('inert')).toBe('prev');
    sibling.remove();
  });

  it('길게 누른 Esc(repeat)는 닫지 않는다. 전파도 막아 아래 층이 이어서 닫히지 않는다(RE16)', async () => {
    const user = userEvent.setup();
    render(DialogHarness);
    await user.click(screen.getByRole('button', { name: '열기' }));
    const dialog = screen.getByRole('alertdialog');
    const reached = vi.fn();
    window.addEventListener('keydown', reached);
    // fireEvent는 취소되지 않은 이벤트에 true를 돌려준다
    const notPrevented = await fireEvent.keyDown(dialog, { key: 'Escape', repeat: true });
    window.removeEventListener('keydown', reached);
    expect(notPrevented).toBe(false);
    expect(reached).not.toHaveBeenCalled();
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    expect(screen.getByTestId('closed')).toHaveTextContent('0');
    // 처음 누른 Esc는 그대로 닫는다
    await fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(screen.getByTestId('closed')).toHaveTextContent('1');
  });

  it('버튼으로 닫아도 연 요소로 포커스가 돌아간다', async () => {
    const user = userEvent.setup();
    render(DialogHarness);
    const opener = screen.getByRole('button', { name: '열기' });
    await user.click(opener);
    await user.click(screen.getByRole('button', { name: '닫기' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(opener).toHaveFocus();
  });

  it('둘째 대화상자는 첫째가 닫힐 때까지 뜨지 않는다', async () => {
    const user = userEvent.setup();
    render(DialogHarness, { second: true });
    await user.click(screen.getByRole('button', { name: '열기' }));
    // 첫째가 떠 있어 둘째 열기 버튼은 inert 층에 있지만 상태는 직접 바꾼다
    screen.getByRole('button', { name: '둘째 열기', hidden: true }).click();
    await Promise.resolve();
    expect(screen.queryByRole('alertdialog', { name: '둘째 대화상자' })).toBeNull();
    expect(screen.getAllByRole('alertdialog')).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: '다운로드 계속' }));
    const second = await screen.findByRole('alertdialog', { name: '둘째 대화상자' });
    expect(second).toBeInTheDocument();
    expect(screen.getAllByRole('alertdialog')).toHaveLength(1);
    // 본문이 없으면 aria-describedby도 없다
    expect(second).not.toHaveAttribute('aria-describedby');
  });

  it('보이는 대화상자 신호(dialogFront): 대기열 맨 앞에서 실제로 보이는 것의 kind, [aria-modal=true]는 늘 하나(DC-73, T73.4·T73.6 몫)', async () => {
    const user = userEvent.setup();
    render(DialogHarness, { second: true });
    expect(dialogFront.kind).toBeNull();
    await user.click(screen.getByRole('button', { name: '열기' }));
    screen.getByRole('button', { name: '둘째 열기', hidden: true }).click();
    await Promise.resolve();
    // 둘째는 대기열에 있다: 보이는 것은 첫째
    expect(dialogFront.kind).toBe('first');
    expect(document.querySelectorAll('[aria-modal="true"]')).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: '다운로드 계속' }));
    await screen.findByRole('alertdialog', { name: '둘째 대화상자' });
    expect(dialogFront.kind).toBe('second');
    expect(document.querySelectorAll('[aria-modal="true"]')).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: '확인' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(dialogFront.kind).toBeNull();
  });

  it('막(바깥) 누름은 닫지 않고 포커스는 대화상자 안에 남는다(DC-73, T73.3)', async () => {
    const user = userEvent.setup();
    render(DialogHarness);
    await user.click(screen.getByRole('button', { name: '열기' }));
    const d = await screen.findByRole('alertdialog');
    await waitFor(() => expect(within(d).getByRole('button', { name: '다운로드 계속' })).toHaveFocus());
    await user.click(document.querySelector('.scrim') as HTMLElement);
    expect(screen.getByRole('alertdialog')).toBe(d);
    expect(d.contains(document.activeElement)).toBe(true);
    expect(screen.getByTestId('closed')).toHaveTextContent('0');
  });

  // UI 개편 DC-67 67.4(T67.2): role alertdialog·aria-modal·제목 h2·설명 = 본문 첫 문단 하나(목록은 설명에 넣지 않는다)
  it('role=alertdialog·aria-modal·labelledby = 글자 있는 h2·describedby = 본문 첫 문단 하나, role=dialog 0', async () => {
    const user = userEvent.setup();
    render(DialogHarness);
    await user.click(screen.getByRole('button', { name: '열기' }));
    const dialog = screen.getByRole('alertdialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    const h2 = document.getElementById(dialog.getAttribute('aria-labelledby') ?? '');
    expect(h2?.tagName).toBe('H2');
    expect(h2?.textContent?.trim()).toBeTruthy();
    const ids = (dialog.getAttribute('aria-describedby') ?? '').split(' ').filter(Boolean);
    expect(ids).toHaveLength(1);
    const p = document.getElementById(ids[0]);
    expect(p?.tagName).toBe('P');
    expect(p?.parentElement).toHaveClass('dialog-body');
    expect(p?.parentElement?.firstElementChild).toBe(p);
    expect(p?.querySelectorAll('ul, ol, input, details, a')).toHaveLength(0);
    expect(dialog).toHaveAccessibleDescription('본문');
    expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(0);
  });

  // T67.1: 채움 1개·DOM 마지막·첫 포커스·Enter는 오른쪽(primary)·Esc는 onclose. OS 값을 바꿔도 같다(OS 분기 없음, W4)
  it.each(['windows', 'macos', 'linux'] as const)('단추 줄 규칙은 OS(%s)와 무관하다', async (os) => {
    const { platform } = await import('../../stores/platform.svelte');
    const before = platform.known;
    platform.set(os);
    try {
      const user = userEvent.setup();
      render(DialogHarness);
      await user.click(screen.getByRole('button', { name: '열기' }));
      const dialog = screen.getByRole('alertdialog');
      const buttons = within(dialog).getAllByRole('button');
      expect(dialog.querySelectorAll('.btn-primary')).toHaveLength(1);
      expect(buttons.at(-1)).toHaveClass('btn-primary');
      expect(buttons.at(-1)).toHaveTextContent('다운로드 계속');
      await waitFor(() => expect(buttons.at(-1)).toHaveFocus());
      await user.keyboard('{Enter}');
      await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
      expect(screen.getByTestId('primary-runs')).toHaveTextContent('1');
      expect(screen.getByTestId('secondary-runs')).toHaveTextContent('0');
      await user.click(screen.getByRole('button', { name: '열기' }));
      await screen.findByRole('alertdialog');
      await user.keyboard('{Escape}');
      await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
      expect(screen.getByTestId('closed')).toHaveTextContent('1');
      expect(screen.getByTestId('secondary-runs')).toHaveTextContent('0');
    } finally {
      platform.set(before);
    }
  });

  // T67.3(T14.7과 같은 원천): 대화상자 안 danger 실행 단추는 넷 — D2 [취소하고 지우기]·D7 [덮어쓰고 받기]·편집자 그만두기(DC-54)·
  // 편집기 초안 버리기(DC-48, M19b, T48.10). 나머지(D1 세 분기·D4·D5·D8·D10) 실행은 neutral. 빨간 실행 단추의 본문은 비가역 문장 키
  it('정적: 대화상자의 danger 실행 단추 집합 = 넷(D2·D7·편집자 그만두기·초안 버리기), 그 밖 실행 단추는 neutral', () => {
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const p = join(dir, e.name);
        if (e.isDirectory()) {
          if (e.name !== 'test' && e.name !== 'gallery') walk(p);
        } else if (e.name.endsWith('.svelte')) files.push(p);
      }
    };
    walk(join(SRC, 'lib'));
    const danger: string[] = [];
    for (const p of files) {
      const src = readFileSync(p, 'utf8');
      for (const m of src.matchAll(/<(?:Confirm)?Dialog\b[\s\S]*?\n\s*\/?>/g)) {
        const sec = /secondary=\{\{([^}]*)\}\}/.exec(m[0]);
        if (sec && /tone: 'danger'/.test(sec[1])) danger.push(/label: t\('([^']+)'/.exec(sec[1])?.[1] ?? '?');
      }
    }
    expect(danger.sort()).toEqual(['delegated.leave', 'dialog.cancel.confirm', 'dialog.overwrite.confirm', 'rangeEditor.discard.confirm'].sort());
    const read = (rel: string) => readFileSync(join(SRC, rel), 'utf8');
    for (const rel of ['lib/components/app/CloseGuard.svelte', 'lib/components/app/LogoutDialog.svelte', 'lib/components/app/UpdateDialog.svelte']) {
      expect(read(rel)).not.toMatch(/tone: 'danger'/);
    }
    expect(existsSync(join(SRC, 'lib/components/settings/LegacyFound.svelte'))).toBe(false);
  });

  it('loading인 버튼은 aria-busy이고 누른 동작을 실행하지 않는다', async () => {
    const user = userEvent.setup();
    const onclick = vi.fn();
    render(ConfirmDialog, {
      open: true,
      title: '앱을 닫을까요?',
      body: '받는 중인 파일은 이어받을 수 있어요.',
      primary: { id: 'keep', label: '다운로드 계속', onclick: () => {} },
      secondary: { id: 'close', label: '닫기', onclick, loading: true },
      onclose: () => {},
    });
    const close = await screen.findByRole('button', { name: '닫기' });
    expect(close).toHaveAttribute('aria-busy', 'true');
    await user.click(close);
    expect(onclick).not.toHaveBeenCalled();
    expect(screen.getByRole('alertdialog')).toHaveAccessibleDescription('받는 중인 파일은 이어받을 수 있어요.');
  });

  it('IME 조합 중의 Esc는 닫지 않는다', async () => {
    const user = userEvent.setup();
    render(DialogHarness);
    await user.click(screen.getByRole('button', { name: '열기' }));
    const dialog = screen.getByRole('alertdialog');
    dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, isComposing: true }));
    expect(screen.getByTestId('closed')).toHaveTextContent('0');
    expect(dialog).toBeInTheDocument();
  });
});

describe('leaveMotion', () => {
  it('전환이 없으면 곧바로 끝낸다', () => {
    const el = document.createElement('div');
    document.body.append(el);
    const done = vi.fn();
    leaveMotion(el, done);
    expect(done).toHaveBeenCalledOnce();
    el.remove();
  });

  it('전환이 있으면 자기 transitionend를 기다리고 자식의 것은 무시한다', () => {
    const el = document.createElement('div');
    const child = document.createElement('span');
    el.append(child);
    document.body.append(el);
    const spy = vi.spyOn(window, 'getComputedStyle').mockReturnValue({ transitionDuration: '0.15s' } as CSSStyleDeclaration);
    const done = vi.fn();
    leaveMotion(el, done);
    expect(el.dataset.motion).toBe('leave');
    child.dispatchEvent(new Event('transitionend', { bubbles: true }));
    expect(done).not.toHaveBeenCalled();
    el.dispatchEvent(new Event('transitionend'));
    el.dispatchEvent(new Event('transitionend'));
    expect(done).toHaveBeenCalledOnce();
    spy.mockRestore();
    el.remove();
  });

  it('전환 시간이 있어도 퇴장 값이 지금 값과 같아 전환이 생기지 않으면(등장 직후 닫기) 곧바로 끝낸다(app.md 구현 중 변경 912)', () => {
    const el = document.createElement('div');
    document.body.append(el);
    const spy = vi.spyOn(window, 'getComputedStyle').mockReturnValue({ transitionDuration: '0.2s' } as CSSStyleDeclaration);
    const running: Animation[] = [];
    el.getAnimations = () => running;
    const done = vi.fn();
    leaveMotion(el, done);
    expect(done).toHaveBeenCalledOnce();
    // 전환이 생겼으면 transitionend를 기다린다
    const el2 = document.createElement('div');
    document.body.append(el2);
    el2.getAnimations = () => [{} as Animation];
    const done2 = vi.fn();
    leaveMotion(el2, done2);
    expect(done2).not.toHaveBeenCalled();
    el2.dispatchEvent(new Event('transitionend'));
    expect(done2).toHaveBeenCalledOnce();
    spy.mockRestore();
    el.remove();
    el2.remove();
  });
});

describe('Notice', () => {
  // tone × variant → role (라이브 영역은 inline에만, 나머지는 role 없음: 낭독은 상주 LiveAnnouncer, ADR-0033)
  const tones = TONE;
  const variants = ['inline', 'banner', 'toast', 'row'] as const;
  const cases = tones.flatMap((tone) => variants.map((variant) => [tone, variant] as const));

  it.each(cases)('tone=%s variant=%s의 role(라이브 영역은 inline에만, ADR-0033)', (tone, variant) => {
    const { container } = render(NoticeHarness, { tone, variant });
    const text = container.querySelector('.notice-text') as HTMLElement;
    if (variant === 'inline') {
      expect(text).toHaveAttribute('aria-atomic', 'true');
      expect(text).toHaveAttribute('role', tone === 'danger' ? 'alert' : 'status');
    } else {
      expect(text.hasAttribute('role')).toBe(false);
      expect(text.hasAttribute('aria-atomic')).toBe(false);
    }
    expect(container.querySelector('.notice')).toHaveClass(`notice-${variant}`, `tone-${tone}`);
  });

  // T16.1(DC-16): 톤은 넷뿐이고 톤마다 아이콘이 하나로 정해져 있다. 렌더된 모든 .notice에 아이콘이 정확히 하나
  it('톤 어휘는 info·success·warning·danger 넷이고 neutral이 없다', () => {
    expect([...TONE].sort()).toEqual(['danger', 'info', 'success', 'warning']);
    expect(TONE_ICON).toEqual({ info: 'info', success: 'circle-check', warning: 'triangle-alert', danger: 'circle-x' });
  });

  it.each(cases)('tone=%s variant=%s에 톤 아이콘이 정확히 하나', (tone, variant) => {
    const { container } = render(NoticeHarness, { tone, variant });
    const icons = container.querySelectorAll('.notice > svg.icon');
    expect(icons).toHaveLength(1);
    // 같은 모양의 아이콘을 직접 그린 것과 path가 같다
    const ref = render(Icon, { name: TONE_ICON[tone] });
    expect(icons[0].innerHTML).toBe(ref.container.querySelector('svg')?.innerHTML);
  });

  it.each(['clipboard-paste', 'folder'] as const)('제안의 예외(glyph %s)만 info 톤에서 다른 아이콘을 쓴다', (glyph) => {
    const { container } = render(NoticeHarness, { glyph });
    expect(container.querySelector('.notice')).toHaveClass('tone-info');
    const ref = render(Icon, { name: glyph });
    expect(container.querySelector('.notice > svg')?.innerHTML).toBe(ref.container.querySelector('svg')?.innerHTML);
  });

  it('row의 아이콘은 sm이다', () => {
    const row = render(NoticeHarness, { tone: 'info', variant: 'row' });
    const svg = row.container.querySelector('.notice > svg') as SVGElement;
    expect(svg).not.toHaveClass('icon-md');
  });

  it('title이 있으면 600 제목 요소가 따로 있다', () => {
    const { container } = render(NoticeHarness, { title: '제목' });
    expect(container.querySelector('.notice-title')).toHaveTextContent('제목');
  });

  it('banner는 section[aria-labelledby]이고 제목이 없으면 본문 요소가 이름이다', () => {
    const titled = render(NoticeHarness, { variant: 'banner', title: '저장하지 못했어요' });
    const region = titled.container.querySelector('section') as HTMLElement;
    expect(region.getAttribute('aria-labelledby')).toBe(titled.container.querySelector('.notice-title')?.id);
    expect(screen.getByRole('region', { name: '저장하지 못했어요' })).toBe(region);
    titled.unmount();

    const plain = render(NoticeHarness, { variant: 'banner' });
    const section = plain.container.querySelector('section') as HTMLElement;
    const target = document.getElementById(section.getAttribute('aria-labelledby') ?? '');
    expect(target).toHaveTextContent('본문 글');
    expect(target?.closest('.notice-text')).not.toBeNull();
  });

  it('actions는 secondary sm 버튼이고 누르면 실행한다. 닫기는 onclose를 부른다', async () => {
    const user = userEvent.setup();
    const retry = vi.fn();
    const onclose = vi.fn();
    const { container } = render(NoticeHarness, {
      actions: [
        { id: 'retry', label: '다시 시도', onclick: retry },
        { id: 'help', label: '도움말', onclick: () => {} },
      ],
      onclose,
    });
    const group = container.querySelector('.notice-actions') as HTMLElement;
    const buttons = within(group).getAllByRole('button');
    expect(buttons.map((b) => b.textContent?.trim())).toEqual(['다시 시도', '도움말', '']);
    for (const b of buttons.slice(0, 2)) {
      expect(b).toHaveClass('btn-sm');
      expect(b).not.toHaveClass('btn-primary', 'btn-ghost');
    }
    // 라이브 영역 밖에 있다
    expect(container.querySelector('.notice-text')?.contains(buttons[0])).toBe(false);
    await user.click(buttons[0]);
    expect(retry).toHaveBeenCalledOnce();
    await user.click(screen.getByRole('button', { name: '닫기' }));
    expect(onclose).toHaveBeenCalledOnce();
  });

  it('동작 loading은 aria-busy·aria-disabled로 보이고 눌러도 실행하지 않는다(포커스는 남는다)', async () => {
    const user = userEvent.setup();
    const run = vi.fn();
    const { container } = render(NoticeHarness, {
      actions: [{ id: 'install', label: '지금 업데이트', loading: true, onclick: run }],
    });
    const btn = within(container.querySelector('.notice-actions') as HTMLElement).getByRole('button', { name: '지금 업데이트' });
    expect(btn).toHaveAttribute('aria-busy', 'true');
    expect(btn).toHaveAttribute('aria-disabled', 'true');
    await user.click(btn);
    expect(run).not.toHaveBeenCalled();
  });

  it('help는 동작 줄·라이브 영역과 분리된 줄의 웹 링크 하나이고 누르면 실행한다(L2, DC-15)', async () => {
    const user = userEvent.setup();
    const open = vi.fn();
    const { container } = render(NoticeHarness, {
      tone: 'danger',
      actions: [{ id: 'retry', label: '다시 시도', onclick: () => {} }],
      help: { label: '도움말 보기: 주제', onclick: open },
    });
    const line = container.querySelector('.notice > .notice-help') as HTMLElement;
    const link = within(line).getByRole('link', { name: '도움말 보기: 주제' });
    expect(link).toHaveClass('text-link');
    // 웹 링크라 바깥 아이콘이 글자 뒤에 있다(이름에는 들지 않는다)
    expect(link.querySelector('svg.icon')).not.toBeNull();
    expect(container.querySelector('.notice-actions')?.contains(link)).toBe(false);
    expect(container.querySelector('.notice-text')?.contains(link)).toBe(false);
    // 동작 줄 뒤에 온다
    expect(container.querySelector('.notice')?.lastElementChild).toBe(line);
    await user.click(link);
    expect(open).toHaveBeenCalledOnce();
    // 없으면 그 줄도 없다
    const plain = render(NoticeHarness, { tone: 'danger' });
    expect(plain.container.querySelector('.notice-help')).toBeNull();
  });

  it('details는 동작 줄 뒤·help 앞의 자기 줄이고 라이브 영역 밖이다. 없으면 그 줄도 없다(D69)', () => {
    const { container } = render(NoticeHarness, {
      variant: 'banner',
      actions: [{ id: 'install', label: '지금 업데이트', onclick: () => {} }],
      help: { label: '도움말', onclick: () => {} },
      detailsText: '바뀐 점 글',
    });
    const line = container.querySelector('.notice > .notice-details') as HTMLElement;
    expect(line).toHaveTextContent('바뀐 점 글');
    expect(container.querySelector('.notice-text')?.contains(line)).toBe(false);
    expect(container.querySelector('.notice-actions')?.contains(line)).toBe(false);
    const kids = [...(container.querySelector('.notice') as HTMLElement).children];
    expect(kids.indexOf(line)).toBeGreaterThan(kids.indexOf(container.querySelector('.notice-actions') as HTMLElement));
    expect(kids.indexOf(line)).toBeLessThan(kids.indexOf(container.querySelector('.notice-help') as HTMLElement));
    // 이름은 본문 요소가 맡고 details 글은 섞이지 않는다
    expect(screen.getByRole('region', { name: '본문 글' })).toBeInTheDocument();
    const plain = render(NoticeHarness, { variant: 'banner' });
    expect(plain.container.querySelector('.notice-details')).toBeNull();
  });

  it('동작이 3개를 넘으면 앞 3개만 보인다', () => {
    const actions = ['a', 'b', 'c', 'd'].map((id) => ({ id, label: id, onclick: () => {} }));
    const { container } = render(NoticeHarness, { actions });
    expect(container.querySelectorAll('.notice-actions .btn')).toHaveLength(3);
  });
});

describe('Toast', () => {
  it('Toast에는 role이 없다(낭독은 토스트 store가 상주 영역으로). 동작 버튼은 실행하고 닫는다', async () => {
    const user = userEvent.setup();
    const run = vi.fn();
    const onclose = vi.fn();
    const { unmount } = render(Toast, {
      item: { id: 1, kind: 'danger', message: '파일을 찾을 수 없어요', action: { label: '폴더 열기', run } },
      onclose,
    });
    expect(document.querySelector('.notice-toast')).toHaveTextContent('파일을 찾을 수 없어요');
    expect(document.querySelector('.notice-toast')).toHaveClass('tone-danger');
    await user.click(screen.getByRole('button', { name: '폴더 열기' }));
    expect(run).toHaveBeenCalledOnce();
    expect(onclose).toHaveBeenCalledOnce();
    unmount();

    render(Toast, { item: { id: 2, kind: 'success', message: '완료' }, onclose });
    expect(document.querySelector('.notice-toast')).toHaveTextContent('완료');
    expect(document.querySelector('[role="alert"],[role="status"]')).toBeNull();
    // 완료 = success 톤(체크 아이콘, DC-16·DF-X17)
    expect(document.querySelector('.notice-toast')).toHaveClass('tone-success');
  });

  it('되돌리기 토스트의 [되돌리기]만 Mod+Z를 툴팁·aria-keyshortcuts로 알린다(T08.8·T08.9, Z 키 요소 ≤ 1)', async () => {
    const { platform } = await import('../../stores/platform.svelte');
    for (const os of ['windows', 'macos', 'linux'] as const) {
      platform.set(os);
      const mac = os === 'macos';
      const { unmount } = render(Toast, {
        item: { id: 1, kind: 'info', message: '목록에서 지웠어요', undo: true, action: { label: '되돌리기', run: () => {} } },
        onclose: () => {},
      });
      const btn = screen.getByRole('button', { name: '되돌리기' });
      expect(btn).toHaveAttribute('aria-keyshortcuts', mac ? 'Meta+Z' : 'Control+Z');
      expect(btn).toHaveAttribute('title', mac ? '되돌리기(⌘Z)' : '되돌리기(Ctrl+Z)');
      unmount();
    }
    // undo가 아닌 동작은 단축키를 달지 않는다
    render(Toast, { item: { id: 2, kind: 'danger', message: '없어요', action: { label: '폴더 열기', run: () => {} } }, onclose: () => {} });
    expect(screen.getByRole('button', { name: '폴더 열기' })).not.toHaveAttribute('aria-keyshortcuts');
    expect(screen.getByRole('button', { name: '폴더 열기' })).not.toHaveAttribute('title');
  });


  it('[✕]는 동작 줄 밖 자기 자리(첫 줄 끝)이고, 동작 없는 토스트에는 동작 줄이 없다(DC-60 ⑬, T61.8)', () => {
    const { unmount } = render(Toast, { item: { id: 1, kind: 'success', message: '가져왔어요' }, onclose: () => {} });
    const box = document.querySelector('.notice-toast') as HTMLElement;
    expect(box.querySelector(':scope > .notice-actions')).toBeNull();
    expect(box.querySelector(':scope > .notice-close')).not.toBeNull();
    unmount();
    render(Toast, { item: { id: 2, kind: 'success', message: '지웠어요', undo: true, action: { label: '되돌리기', run: () => {} } }, onclose: () => {} });
    const b2 = document.querySelector('.notice-toast') as HTMLElement;
    // DOM 순서: 글 → 동작 → [✕](읽기 순서), [✕]는 .notice-actions 밖
    const kids = [...b2.children].map((c) => c.className.toString());
    expect(kids.findIndex((c) => c.includes('notice-actions'))).toBeLessThan(kids.findIndex((c) => c.includes('notice-close')));
    expect(b2.querySelector('.notice-actions .notice-close')).toBeNull();
  });

  it('포커스가 토스트 안일 때 Esc = 그 토스트 닫기(dismiss), 이벤트는 창으로 올라가지 않는다(DC-60 ⑰, T61.12)', async () => {
    const user = userEvent.setup();
    const onclose = vi.fn();
    const outer = vi.fn();
    window.addEventListener('keydown', outer);
    try {
      render(Toast, { item: { id: 1, kind: 'success', message: '지웠어요', undo: true, action: { label: '되돌리기', run: () => {} } }, onclose });
      screen.getByRole('button', { name: '되돌리기' }).focus();
      await user.keyboard('{Escape}');
      expect(onclose).toHaveBeenCalledExactlyOnceWith('dismiss');
      expect(outer).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener('keydown', outer);
    }
  });
});

describe('Toaster', () => {
  afterEach(() => {
    toasts.clear();
    toasts.space = null;
    toasts.measure = null;
  });

  it('되돌리기 토스트 둘이 보이면 Z 키 aria-keyshortcuts 요소는 가장 최근 [되돌리기] 하나다(T08.9 둘째 단계, T60.6)', async () => {
    toasts.push('A 지웠어요', 'success', { undo: true, action: { label: '되돌리기', run: () => {} } });
    toasts.push('B 지웠어요', 'success', { undo: true, action: { label: '되돌리기', run: () => {} } });
    render(Toaster);
    await waitFor(() => expect(document.querySelectorAll('.notice-toast')).toHaveLength(2));
    const z = document.querySelectorAll('[aria-keyshortcuts$="+Z"]');
    expect(z).toHaveLength(1);
    expect(z[0].closest('.notice-toast')).toHaveTextContent('B 지웠어요');
  });

  it('여러 장을 쌓아 보인다: 새 것이 아래, 대기 개수 표시가 없다(DC-60 ①·②·⑨, T60.1·T60.8)', async () => {
    toasts.push('첫째 오류', 'danger');
    toasts.push('둘째 오류', 'danger');
    toasts.push('셋째 오류', 'danger');
    toasts.push('넷째 오류', 'danger');
    const { container } = render(Toaster);
    await waitFor(() => expect(container.querySelectorAll('.notice-toast')).toHaveLength(3));
    const texts = [...container.querySelectorAll('.notice-toast')].map((n) => n.textContent);
    expect(texts[0]).toContain('둘째 오류'); // 넷째가 오며 가장 오래 보인 첫째가 보류됐다(⑯)
    expect(texts[2]).toContain('넷째 오류');
    expect(container.textContent).not.toMatch(/\+\d/);
  });

  it('닫힌 장 안의 포커스는 남은 장의 같은 자리 단추로 간다(DC-60 ⑦, T60.7)', async () => {
    const user = userEvent.setup();
    toasts.push('첫째 오류', 'danger');
    toasts.push('둘째 오류', 'danger');
    const { container } = render(Toaster);
    await waitFor(() => expect(container.querySelectorAll('.notice-toast')).toHaveLength(2));
    const closes = screen.getAllByRole('button', { name: '닫기' });
    await user.click(closes[1]);
    await waitFor(() => expect(container.querySelectorAll('.toast-card:not([data-leaving]) .notice-toast')).toHaveLength(1));
    await waitFor(() => expect(document.activeElement).not.toBe(document.body));
    expect(document.activeElement?.closest('.notice-toast')).toHaveTextContent('첫째 오류');
    expect(document.activeElement).toHaveClass('notice-close');
  });

  it('남은 장이 없으면 포커스는 사건 전 자리로 돌아간다(DC-60 ⑦)', async () => {
    const user = userEvent.setup();
    const before = document.createElement('button');
    before.textContent = '앞 자리';
    document.body.append(before);
    try {
      toasts.push('오류', 'danger');
      render(Toaster);
      before.focus();
      await user.tab();
      expect(document.activeElement).toHaveClass('notice-close');
      await user.keyboard('{Enter}');
      await waitFor(() => expect(document.activeElement).toBe(before));
    } finally {
      before.remove();
    }
  });

  it('M9 리뷰 D1: store가 교체로 뺀 정보 장 안의 포커스도 body로 떨어지지 않는다(남은 장의 닫기로)', async () => {
    const before = document.createElement('button');
    before.textContent = '앞 자리';
    document.body.append(before);
    try {
      toasts.push('오류', 'danger');
      toasts.push('최신 버전이에요', 'info');
      const { container } = render(Toaster);
      await waitFor(() => expect(container.querySelectorAll('.notice-toast')).toHaveLength(2));
      const closes = screen.getAllByRole('button', { name: '닫기' });
      closes[1].focus();
      expect(document.activeElement?.closest('.notice-toast')).toHaveTextContent('최신 버전이에요');
      // 받던 영상이 끝나 새 정보 토스트가 옛 것을 교체한다(사용자는 아무것도 누르지 않음)
      toasts.push('받기를 마쳤어요', 'success');
      await waitFor(() => expect(container.querySelectorAll('.toast-card[data-leaving]')).toHaveLength(0));
      await waitFor(() => expect(document.activeElement).not.toBe(document.body));
      expect(document.activeElement).toHaveClass('notice-close');
      expect(document.activeElement?.closest('.toast-card')?.hasAttribute('inert')).toBe(false);
    } finally {
      before.remove();
    }
  });

  it('M9 리뷰 D1: 보류로 빠진 장 안의 포커스는 새로 보인 장으로 간다(좁은 레이아웃 n = 1)', async () => {
    const { container } = render(Toaster);
    toasts.space = { narrow: true, band: 98, limit: 98 };
    toasts.measure = () => 64;
    toasts.push('지웠어요', 'success', { undo: true, action: { label: '되돌리기', run: () => {} } });
    await waitFor(() => expect(container.querySelectorAll('.notice-toast')).toHaveLength(1));
    screen.getByRole('button', { name: /되돌리기/ }).focus();
    toasts.push('복사하지 못했어요', 'danger');
    await waitFor(() => expect(document.activeElement).not.toBe(document.body));
    expect(document.activeElement?.closest('.notice-toast')).toHaveTextContent('복사하지 못했어요');
    expect(document.activeElement).toHaveClass('notice-close');
  });

  it('정보 토스트는 새 정보 토스트가 오면 바로 대체된다', async () => {
    const { container } = render(Toaster);
    toasts.push('가져왔어요', 'success');
    await waitFor(() => expect(container.querySelector('.notice-toast')).toHaveTextContent('가져왔어요'));
    toasts.push('저장했어요', 'info');
    await waitFor(() => expect(container.querySelectorAll('.toast-card:not([data-leaving]) .notice-toast')).toHaveLength(1));
    expect(container.querySelector('.toast-card:not([data-leaving]) .notice-toast')).toHaveTextContent('저장했어요');
  });

  it('아래 막대(.main 밖)가 있으면 그 높이만큼 올라가고, 스크롤 영역 끝에 비울 몫에는 넣지 않는다. 막대가 사라지면 내려온다', async () => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    const app = document.body.appendChild(document.createElement('div'));
    app.innerHTML = '<main class="main"></main><section class="download-bar"></section>';
    const bar = app.querySelector<HTMLElement>('.download-bar')!;
    bar.getBoundingClientRect = () => ({ top: 704, bottom: 768, left: 0, right: 0, width: 0, height: 64, x: 0, y: 0 }) as DOMRect;
    try {
      const { container } = render(Toaster);
      const toaster = container.querySelector<HTMLElement>('.toaster')!;
      await waitFor(() => expect(toaster.style.getPropertyValue('--p')).toBe('64px'));
      expect(toasts.lift).toBe(0);
      bar.remove();
      await waitFor(() => expect(toaster.style.getPropertyValue('--p')).toBe(''));
    } finally {
      app.remove();
      vi.unstubAllGlobals();
    }
  });

  it('넘친 묶음 안에 포커스 요소가 없을 때만 스크롤 영역이 tabindex 0·이름을 갖는다(DC-60 ⑭, T60.19)', () => {
    const src = readFileSync(join(SRC, 'lib', 'components', 'app', 'Toaster.svelte'), 'utf8');
    // jsdom은 레이아웃이 없어 넘침을 만들 수 없다: 갈래를 소스로 고정하고 실제 넘침은 하네스 axe scrollable-region-focusable이 본다
    expect(src).toMatch(/if \(overflow && !focusable\) \{\s*el\.tabIndex = 0;/);
    expect(src).toContain("querySelectorAll<HTMLElement>('.notice-text > [id]')");
  });
});

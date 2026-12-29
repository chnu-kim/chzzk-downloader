import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MyChannelDto } from '../bindings';
import { channels } from './channels.svelte';
import { home } from './home.svelte';
import { NavStore } from './nav.svelte';
import { ui } from './ui.svelte';

const ch = (id: string) => ({ channelId: id, channelName: id, own: id === 'a' }) as unknown as MyChannelDto;
let nav: NavStore;
const here = () => `${ui.view}:${channels.current?.channelId}`;
/** App이 하는 일: 자리가 바뀌면 적는다 */
const note = () => nav.visit({ view: ui.view, channelId: channels.current?.channelId ?? null });
const open = (id: string) => {
  channels.current = ch(id);
  note();
};
const go = (f: () => void) => {
  f();
  note();
};

beforeEach(() => {
  nav = new NavStore();
  channels.list = ['a', 'b'].map(ch);
  channels.current = ch('a');
  ui.goHome();
  vi.spyOn(channels, 'select').mockImplementation(async (id) => {
    channels.current = ch(id);
  });
  note();
});

describe('뒤로·앞으로', () => {
  it('지나온 화면을 차례로 오가고 끝에서는 아무 일도 없다', () => {
    go(() => ui.goFiles());
    go(() => ui.goSettings());
    const seen = [nav.back, nav.back, nav.back, nav.forward, nav.forward, nav.forward].map((f) => {
      go(() => f.call(nav));
      return here();
    });
    expect(seen).toEqual(['files:a', 'home:a', 'home:a', 'files:a', 'settings:a', 'settings:a']);
  });

  it('[←]·Esc로 나온 뒤에도 앞으로 갈 수 있다', () => {
    go(() => ui.goSettings());
    go(() => ui.leaveSettings());
    go(() => nav.forward());
    expect(here()).toBe('settings:a');
    go(() => nav.back());
    expect(here()).toBe('home:a');
  });

  it('뒤로 간 다음 다른 곳으로 가면 앞의 기록을 버린다', () => {
    go(() => ui.goFiles());
    go(() => nav.back());
    go(() => ui.goSettings());
    go(() => nav.forward());
    expect(here()).toBe('settings:a');
    go(() => nav.back());
    expect(here()).toBe('home:a');
  });

  it('채널을 바꾼 것도 되돌리고, 거르기와 찾는 말은 처음으로 돌린다', () => {
    open('b');
    open('a');
    home.query = '찾는 말';
    go(() => nav.back());
    expect(here()).toBe('home:b');
    expect(home.query).toBe('');
    go(() => nav.back());
    expect(here()).toBe('home:a');
  });

  it('더는 맡지 않는 채널은 건너뛴다', () => {
    go(() => ui.goSettings());
    go(() => ui.goHome());
    open('b');
    open('a');
    channels.list = [ch('a')];
    go(() => nav.back());
    expect(here()).toBe('home:a');
    expect(channels.select).not.toHaveBeenCalled();
  });

  it('채널 목록이 온 것은 자리로 세지 않고, 비우면 갈 곳이 없다', () => {
    nav.reset();
    channels.current = null;
    note();
    open('a');
    go(() => nav.back());
    expect(here()).toBe('home:a');
    go(() => ui.goFiles());
    nav.reset();
    go(() => nav.back());
    expect(here()).toBe('files:a');
  });

  it('고를 채널이 없어도 화면은 오간다', () => {
    nav.reset();
    channels.list = [];
    channels.current = null;
    note();
    go(() => ui.goSettings());
    go(() => nav.back());
    expect(ui.view).toBe('home');
    go(() => nav.forward());
    expect(ui.view).toBe('settings');
  });
});

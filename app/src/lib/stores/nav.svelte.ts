// 뒤로·앞으로 가기의 기록(마우스 옆 단추, Alt+←/→, ⌘[/⌘]). 화면(홈·내 파일·설정)과 고른 채널이 한 자리다.
// 홈의 탭과 설정의 묶음은 자리로 세지 않는다: 설정에서 뒤로 가면 Esc·[←]처럼 한 번에 나온다.
// 화면을 바꾸는 곳마다 부르지 않고 App이 지금 자리가 바뀔 때 `visit`으로 알린다.
import { t } from '../copy/ko';
import { cleanDisplayText } from '../format/display';
import { announcer } from './announce.svelte';
import { channels } from './channels.svelte';
import { home } from './home.svelte';
import { ui, type View } from './ui.svelte';

export interface Place {
  view: View;
  channelId: string | null;
}

const same = (a: Place, b: Place) => a.view === b.view && a.channelId === b.channelId;

export class NavStore {
  #places: Place[] = [];
  #at = -1;

  /** 지금 자리를 적는다. 뒤로·앞으로로 온 자리면 이미 그 칸이라 아무 일도 없다 */
  visit(place: Place): void {
    const now = this.#places[this.#at];
    if (!now) {
      this.#places = [place];
      this.#at = 0;
      return;
    }
    if (same(now, place)) return;
    // 채널 목록이 온 것은 옮겨 간 것이 아니다
    if (now.channelId === null && now.view === place.view) {
      this.#places[this.#at] = place;
      return;
    }
    // 화면의 [←]·Esc로 바로 앞 자리에 돌아왔다: 새로 쌓지 않아 '앞으로'가 남는다
    const prev = this.#places[this.#at - 1];
    if (prev && prev.channelId === now.channelId && same(prev, place)) {
      this.#at--;
      return;
    }
    this.#places = [...this.#places.slice(0, this.#at + 1), place];
    this.#at++;
  }

  back(): void {
    this.#move(-1);
  }

  forward(): void {
    this.#move(1);
  }

  /** 잠기면 비운다: 다음에 로그인한 사람이 앞 사람의 자리로 가지 않게 */
  reset(): void {
    this.#places = [];
    this.#at = -1;
  }

  #move(step: -1 | 1): void {
    const now: Place = { view: ui.view, channelId: channels.current?.channelId ?? null };
    for (let i = this.#at + step; i >= 0 && i < this.#places.length; i += step) {
      const to = this.#places[i];
      // 그사이 맡지 않게 된 채널은 건너뛴다
      const channel = channels.list.find((c) => c.channelId === to.channelId);
      if ((to.channelId !== null && !channel) || same(to, now)) continue;
      this.#at = i;
      if (channel && to.channelId !== now.channelId) {
        void channels.select(channel.channelId);
        home.reset();
        announcer.say(t('home.switched', { name: cleanDisplayText(channel.channelName) }));
      }
      if (to.view === now.view) return;
      if (to.view === 'settings') ui.goSettings();
      else if (to.view === 'files') ui.goFiles();
      else ui.goHome();
      return;
    }
  }
}

export const nav = new NavStore();

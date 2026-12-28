// 처음 안내 카드·둘러보기·닉네임 말풍선이 떠야 하는지(계약 50 §1~§3·§5.2). DOM을 읽지 않는다: 화면에서만 알 수 있는 것은 GuideLayer가 알려 준다.
import { untrack } from 'svelte';
import * as api from '../api';
import type { SettingsPatch } from '../bindings';
import { rangeCapable } from '../download/rules';
import { nextStep, type GuideStep } from '../guide/steps';
import { auth } from './auth.svelte';
import { banners } from './banners.svelte';
import { channels } from './channels.svelte';
import { download } from './download.svelte';
import { home } from './home.svelte';
import { jobs } from './jobs.svelte';
import { library } from './library.svelte';
import { resolver } from './resolve.svelte';
import { settings } from './settings.svelte';
import { ui } from './ui.svelte';

export class GuideStore {
  /** 지금 보일 첫 카드. 처음 설치했는가, 앞 버전에서 올라왔는가. `news`는 둘러볼 영상이 없어 바뀐 것만 알린다 */
  card: 'installed' | 'updated' | 'news' | null = $state(null);
  step: GuideStep | null = $state(null);
  /** 말풍선을 잠깐 숨긴다(구간을 넣고 창이 남았다) */
  hidden = $state(false);
  /** 손잡이 단계에서 정한 구간. 한 번 정하면 되돌려도 남는다: '끈 뒤' 글의 시각이다 */
  range: { start: number; end: number } | null = $state.raw(null);
  /** 채널 메뉴가 열려 있다(GuideLayer가 적는다) */
  menuOpen = $state(false);
  /** 지금 단계가 짚는 요소(GuideLayer가 적는다) */
  target: HTMLElement | null = null;

  /** 카드를 다음에 켤 때로 미뤘다. 설정에는 쓰지 않는다 */
  #held = $state(false);
  /** 이 실행에서 답했다. 저장에 실패해도 다시 묻지 않는다 */
  #answered = $state(false);
  /** 이 실행에서 바뀐 것을 알렸다. 저장에 실패해도 다시 알리지 않는다 */
  #told = $state(false);
  #tipDone = $state(false);
  /** 홈에서 목록이 오기를 기다렸다가 시작한다 */
  #waiting = $state(false);
  #withAccount = $state(false);
  /** 손잡이 단계에 들어왔을 때의 값. `undefined`면 아직 손잡이가 보이지 않았다 */
  #before: { start: number; end: number } | null | undefined = $state.raw(undefined);
  /** 구간을 고를 수 없는 창이 열렸다 */
  #stuck = $state(false);

  #atVideos = $derived(auth.unlocked && ui.view === 'home' && home.tab === 'videos');
  #ready = $derived(settings.dto !== null && settings.info !== null && jobs.ready && !jobs.autoResumeSettling);

  steps: readonly GuideStep[] = $derived(this.#withAccount && channels.list.length > 1 ? ['video', 'range', 'handle', 'account'] : ['video', 'range', 'handle']);

  /** 닉네임 단추 옆 말풍선. 모달이 떠 있는지는 GuideLayer가 본다 */
  hint: boolean = $derived(
    this.#atVideos &&
      this.#ready &&
      home.listState === 'ok' &&
      home.videoCards.length === 0 &&
      channels.list.length > 1 &&
      settings.dto?.guideTipSeen === false &&
      // 화면이 바뀐 것을 먼저 알린다
      (settings.dto.guide !== 'updated' || this.#held || this.#answered || this.#told) &&
      !this.#tipDone &&
      this.card === null &&
      this.step === null &&
      !this.#waiting &&
      banners.which === null,
  );

  /** 둘러보기 중이거나 곧 시작한다 */
  touring: boolean = $derived(this.step !== null || this.#waiting);

  /** 설정의 [둘러보기]를 누를 수 있다: 짚을 영상이 있거나 아직 모른다 */
  canTour: boolean = $derived(home.downloadable >= 1 || home.listState === 'loading');

  /**
   * GuideLayer가 붙어 있는 동안 상태를 따라간다. 돌려준 함수로 멈춘다.
   * `busy`: 모달이나 주소 줄의 안내가 떠 있다(스토어에는 없는 화면의 일이라 물어본다)
   */
  follow(busy: () => boolean): () => void {
    const off = $effect.root(() => {
      $effect(() => {
        if (ui.downloadOpen) this.#held = true;
      });
      $effect(() => this.#offer(busy));
      $effect(() => this.#begin());
      $effect(() => {
        if (download.phase === 'ready' && download.view) this.#stuck = !rangeCapable(download.view);
        else if (download.phase !== 'closed') this.#stuck = false;
      });
      $effect(() => this.#advance());
      $effect(() => {
        const { selection } = download;
        if (this.step !== 'handle' || this.#before === undefined) return;
        const before = this.#before;
        const moved = selection?.start !== before?.start || selection?.end !== before?.end;
        untrack(() => {
          if (moved || this.range) this.range = selection ?? this.range ?? before;
        });
      });
    });
    return () => {
      off();
      // 잠기면 App이 GuideLayer를 뗀다: 다시 들어왔을 때 앞 사람의 안내가 남지 않게
      this.#clear();
    };
  }

  #offer(busy: () => boolean) {
    const kind = settings.dto?.guide;
    if (this.card !== null || this.#held || this.#answered || this.step !== null || this.#waiting) return;
    if (!kind || kind === 'done' || !this.#atVideos || !this.#ready || channels.list.length === 0) return;
    const list = home.listState;
    if (list === 'failed' || list === 'saved') {
      this.#held = true;
      return;
    }
    const tour = home.downloadable >= 1;
    if (list !== 'ok' || (!tour && (kind !== 'updated' || this.#told || home.videoCards.length > 0))) return;
    if (banners.which !== null || settings.legacyCandidate || resolver.state.kind !== 'idle' || busy()) this.#held = true;
    else if (!tour) this.card = 'news';
    // 바뀐 것은 이미 알렸다: 고르는 방법만 말한다
    else this.card = kind === 'noticed' || this.#told ? 'installed' : kind;
  }

  #begin() {
    if (!this.#waiting) return;
    if (ui.view !== 'home') {
      this.#waiting = false;
      return;
    }
    // 무엇을 받았는지 알아야 안 받은 영상부터 짚는다
    if (home.listState === 'loading' || library.unread) return;
    this.#waiting = false;
    if (home.downloadable >= 1) this.#go('video');
  }

  #advance() {
    const { step } = this;
    if (!step) return;
    const next = nextStep({
      step,
      steps: this.steps,
      windowOpen: download.phase !== 'closed',
      lastClose: download.lastClose,
      enqueuedCount: download.enqueuedCount,
      mode: download.mode,
      selection: download.selection,
      menuOpen: this.menuOpen,
      stuck: this.#stuck,
    });
    untrack(() => {
      this.hidden = next.hidden;
      if (next.step !== step) this.#go(next.step);
    });
  }

  #go(step: GuideStep) {
    this.step = step;
    this.hidden = false;
    this.range = null;
    this.#before = undefined;
    // 채널 바꾸기를 여기서 이미 말했다
    if (step === 'account' || step === 'done') this.#sawTip();
  }

  /** 손잡이가 보인다. 이때 값과 달라지면 끈 것이다(정해 둔 구간이 되살아나는 것은 끈 것이 아니다) */
  mark(): void {
    if (this.step === 'handle' && this.#before === undefined) this.#before = download.selection;
  }

  start(): void {
    this.card = null;
    this.step = null;
    this.menuOpen = false;
    ui.goHome();
    home.setTab('videos');
    home.setFilter('all');
    home.query = '';
    this.#withAccount = channels.list.length > 1;
    this.#waiting = true;
  }

  /** 지금 단계의 단추([건너뛰기]·[다음]·[닫기]): 그 일을 대신 한다 */
  skip(): void {
    switch (this.step) {
      case 'video':
        this.target?.querySelector<HTMLElement>('[data-card-title]')?.click();
        break;
      case 'range':
        download.setMode('range');
        break;
      case 'handle':
        download.close();
        break;
      case 'account':
        this.#go('done');
        break;
      case 'done':
        this.stop();
    }
  }

  stop(): void {
    this.step = null;
    this.hidden = false;
    this.range = null;
    this.#waiting = false;
  }

  closeCard(): void {
    const news = this.card === 'news';
    this.card = null;
    if (news) {
      this.#told = true;
      void this.#save({ guide: 'noticed' });
    } else this.#answer();
  }

  /** 다른 대화상자에 자리를 내준다. 답이 아니다: 다음에 켤 때 다시 뜬다 */
  yieldCard(): void {
    this.card = null;
    this.#held = true;
  }

  /** 설정의 [둘러보기]·카드의 [둘러보기] */
  openTour(): void {
    // 카드가 떠 있는 사이 영상 없는 채널로 바뀌었다: 답한 것으로 치지 않고 물러난다
    if (!this.canTour) return this.card === null ? undefined : this.yieldCard();
    this.#answer();
    this.start();
  }

  closeHint(): void {
    this.#sawTip();
  }

  #answer() {
    if (this.#answered) return;
    this.#answered = true;
    if (settings.dto?.guide !== 'done') void this.#save({ guide: 'done' });
  }

  #sawTip() {
    if (this.#tipDone) return;
    this.#tipDone = true;
    if (settings.dto?.guideTipSeen !== true) void this.#save({ guideTipSeen: true });
  }

  /** 실패해도 알리지 않는다: 다음에 켤 때 한 번 더 뜰 뿐이다 */
  async #save(patch: SettingsPatch) {
    try {
      await api.updateSettings(patch);
      await settings.refresh();
    } catch {
      // 이 실행에서는 답한 것으로 본다
    }
  }

  #clear() {
    this.stop();
    this.card = null;
    this.menuOpen = false;
    this.target = null;
  }
}

export const guide = new GuideStore();

// 다운로드 창 왼쪽의 상태(channel-library.md §4, ADR-0807): 미리 보기 세션, 고른 구간, 타임라인의 보이는 범위, 구간 반복.
// 영상 자리(Stage)와 구간 면(RangePanel)이 하나를 나눠 쓴다. [영상 전체]와 [구간]을 오가도 같은 세션이다.
// 세션은 사람이 영상을 보려 하거나 손잡이를 옮길 때 연다. 그 전에는 `cue`가 지금 위치를 대신한다.
import { onDestroy, tick, untrack } from 'svelte';
import type { AppError, ResolvedDto } from '../../bindings';
import { t } from '../../copy/ko';
import type { Times } from '../../download/rules';
import {
  consumeOwnSeek,
  mark as markFields,
  moveHandle,
  nudge,
  playStep,
  reachesEnd,
  seekTargetOf,
  selection,
  timelineLength,
  type Handle,
  type HandlePair,
  type PlayMode,
} from '../../rangeEdit';
import { KEY_ZOOM_FACTOR, MIN_VIEW_SECS, follow, fullView, retargetView, reveal, zoomAnchor, zoomAt, zoomed, type View, type ZoomKey } from '../../rangeView';
import { effectiveRange, rangeError, type RangeError } from '../../receive';
import { announcer } from '../../stores/announce.svelte';
import { WatchSession } from '../receive/watchSession.svelte';

export interface PlayerOptions {
  view: () => ResolvedDto;
  /** [구간]을 고른 동안 참 */
  range: () => boolean;
  /** 미리 보기를 열 수 있는 영상인가 */
  watchable: () => boolean;
  times: Times;
  /** 구간을 고쳤다 */
  onchange: () => void;
  /** 소유권 문이 닫혔다 / 열렸다 */
  ondenied: (code: AppError['code']) => void;
  onallowed: () => void;
  /** 초점을 쥔 것이 사라졌다 */
  onfocuslost: () => void;
}

export class Player {
  readonly session: WatchSession;
  video: HTMLVideoElement | null = $state.raw(null);
  /** 재생 단추(여는 동안에도 남는다) */
  startEl: HTMLElement | null = null;
  /** 끌기를 취소하는 길(타임라인이 준다) */
  cancelDrag: () => boolean = () => false;

  /** 시각 칸의 글자. 빈 글은 그쪽 끝이다 */
  times: Times = $state({ start: '', end: '' });
  /** 고치고 있는 칸과 그 글자. 다 고칠 때까지 틀렸다고 말하지 않는다 */
  typing: { field: Handle; text: string } | null = $state(null);
  /** 말한 오류 */
  #said: RangeError | null = $state(null);

  metaReady = $state(false);
  /** 영상이 준비되기 전의 지금 위치: 마지막으로 옮긴 손잡이 시각 */
  cue = $state(0);
  #position = $state(0);
  #videoSecs: number | null = $state(null);
  playing = $state(false);
  muted = $state(false);
  loop = $state(false);
  view: View = $state({ start: 0, span: 0 });
  dragging = $state(false);

  #mode: PlayMode = 'off';
  /** 우리가 옮긴 자리와 우리가 건 일시정지. 한 번 쓰고 버린다 */
  #ownSeek: number | null = null;
  #ownPause = false;
  #following = true;
  #wantPlay = false;
  /** 끌기 전의 시각(취소하면 돌아간다) */
  #before: Times | null = null;
  /** 끄는 동안의 탐색은 하나씩: 앞의 것이 끝난 뒤 마지막 값만 낸다 */
  #seeking = false;
  #next: number | null = null;
  /** 길게 누르는 동안 미룬 탐색이 있는 칸 */
  #held: Handle | null = null;
  #focusText = '';
  readonly #o: PlayerOptions;

  constructor(o: PlayerOptions) {
    this.#o = o;
    this.times = { ...o.times };
    this.#said = this.error;
    this.session = new WatchSession({
      initialOpen: true,
      target: () => ({ url: o.view().url, content: o.view().content }),
      video: () => this.video,
      onready: () => {
        if (!this.#wantPlay) return;
        const a = document.activeElement;
        if (!a || a === document.body || this.startEl?.contains(a)) this.video?.focus();
        this.#play();
      },
      onfailed: () => this.#keepFocus(),
      onclosed: () => {
        if (this.metaReady) this.cue = Math.floor(this.#position);
        this.metaReady = false;
        this.playing = false;
        this.muted = false;
        this.#mode = 'off';
        this.#ownSeek = null;
        this.#ownPause = false;
        this.#seeking = false;
        this.#next = null;
        this.#position = 0;
        this.#videoSecs = null;
        this.#keepFocus();
      },
    });
    onDestroy(() => this.session.destroy());

    let last: number | null = this.length;
    this.view = fullView(last ?? 0);
    $effect.pre(() => {
      const next = this.length;
      untrack(() => {
        if (next === last) return;
        this.view = retargetView(this.view, last, next, MIN_VIEW_SECS);
        last = next;
      });
    });
    $effect.pre(() => {
      const s = this.sel;
      if (!s?.band) return;
      untrack(() => {
        if (this.#valid?.start !== s.start || this.#valid.end !== s.end) this.#valid = { start: s.start, end: s.end };
      });
    });
    $effect(() => {
      const { gateError, phase } = this.session;
      untrack(() => {
        if (phase === 'ready') o.onallowed();
        else if (gateError) o.ondenied(gateError.code);
      });
    });
    // [구간]을 떠나면 반복도 끝난다
    $effect(() => {
      if (o.range()) return;
      untrack(() => {
        this.loop = false;
        this.#mode = 'off';
        this.typing = null;
      });
    });
  }

  // ---- 읽는 값 ----

  readonly #len = $derived.by(() => timelineLength(this.#o.view().meta.durationSecs, this.#videoSecs));
  /** 타임라인의 길이(초). 모르면 null */
  readonly length: number | null = $derived(this.#len?.secs ?? null);
  /** 앱이 조작할 수 있게 붙었는가 */
  readonly coupled: boolean = $derived.by(() => this.session.controllable && this.metaReady);
  /** 보이지만 앱이 조작할 수 없는 길(웹뷰가 스스로 읽는 m3u8) */
  readonly nativeOnly: boolean = $derived.by(() => this.session.phase === 'ready' && !this.session.controllable);
  /** 지금 위치(초) */
  readonly now: number = $derived(this.metaReady ? this.#position : this.cue);

  /** 마지막으로 맞았던 구간. 칸이 틀린 동안 손잡이가 여기 남는다 */
  #valid: HandlePair | null = $state.raw(null);
  readonly sel = $derived(this.length === null ? null : selection(this.times, this.length, this.#valid));

  readonly error: RangeError | null = $derived.by(() => rangeError({ open: true, ...this.times }, this.#o.view().meta.durationSecs));
  /** 보일 오류. 고쳐서 맞아지면 바로 사라진다 */
  readonly shownError: RangeError | null = $derived(this.error ? this.#said : null);
  /** 받을 구간. 정하지 않았거나 틀렸거나 전체와 같으면 null */
  readonly range = $derived.by(() => effectiveRange({ open: true, ...this.times }, this.#o.view().meta.durationSecs));
  /** 아직 정하지 않았다. 고치다 만 칸은 앞의 판단을 그대로 둔다 */
  readonly needs: boolean = $derived.by(() => {
    if (!this.error) return this.range === null;
    return this.#valid === null || (this.#valid.start === 0 && this.#valid.end >= Math.floor(this.length ?? 0));
  });
  /** 고른 길이(초). 모르거나 틀렸으면 null */
  readonly selectedSecs: number | null = $derived.by(() => {
    if (this.shownError) return null;
    if (this.sel) {
      const at = this.sel.band ? this.sel : (this.#valid ?? this.sel);
      return at.end - at.start;
    }
    return this.range?.endMs == null ? null : Math.floor((this.range.endMs - this.range.startMs) / 1000);
  });

  /** 시각 칸에 보일 글. 비어 있으면 손잡이가 선 시각을 보인다 */
  fieldText(f: Handle, format: (secs: number) => string): string {
    if (this.typing?.field === f) return this.typing.text;
    return this.times[f].trim() || !this.sel ? this.times[f] : format(this.sel[f]);
  }

  // ---- 구간 ----

  #set(next: Times) {
    this.times = { start: next.start, end: next.end };
    this.typing = this.typing && { ...this.typing, text: next[this.typing.field] };
    this.#said = this.error;
    this.#o.onchange();
  }

  clear() {
    this.#valid = null;
    this.typing = null;
    this.#set({ start: '', end: '' });
  }

  /** 틀린 까닭을 지금 말한다. 틀린 칸을 돌려준다 */
  say(): Handle | null {
    this.#said = this.error;
    return this.error?.field ?? null;
  }

  /** 손잡이를 옮긴다. 놓거나 키로 옮겼으면(`commit`) 영상도 그 시각으로 간다 */
  move(h: Handle, secs: number, phase: 'drag' | 'commit') {
    if (!this.#len) return;
    this.#mode = 'off';
    const next = moveHandle(this.times, h, secs, this.#len);
    if (!next) return;
    this.#set(next);
    const at = selection(next, this.#len.secs)[h];
    if (phase === 'commit') {
      this.open();
      this.seek(at);
    } else this.#scrubTo(at);
  }

  drag(active: boolean) {
    this.dragging = active;
    if (active) {
      this.#before = { ...this.times };
      this.open();
      this.#mode = 'off';
      this.#next = null;
      if (this.playing) this.#pause();
    }
    this.session.scrub(active);
  }

  /** 끌기를 취소했다: 끌기 전으로 */
  restore() {
    if (this.#before) this.#set(this.#before);
  }

  /** 지금 위치를 시작이나 끝으로 정한다 */
  mark(f: Handle) {
    if (!this.nativeOnly) this.#set(markFields(this.times, f, Math.floor(this.now)));
  }

  // ---- 시각 칸 ----

  focusField(f: Handle, text: string) {
    this.#focusText = text;
    this.typing = { field: f, text };
  }

  type(f: Handle, text: string) {
    if (this.typing?.field !== f) this.typing = { field: f, text };
    else if (this.typing.text === text) return;
    else this.typing.text = text;
    this.times[f] = text;
    this.#o.onchange();
  }

  /** 다 고쳤다(초점을 옮겼거나 Enter): 틀렸으면 말하고, 바뀌었으면 영상을 그 시각으로 보낸다 */
  commitField(f: Handle, seek = true) {
    const text = this.typing?.field === f ? this.typing.text : this.times[f];
    this.#flush(f);
    this.#said = this.error;
    if (text === this.#focusText) return;
    this.#focusText = text;
    if (!seek || this.length === null) return;
    const secs = seekTargetOf(text, this.length, f);
    if (secs !== null) this.seek(secs);
  }

  blurField(f: Handle, seek: boolean) {
    this.commitField(f, seek);
    if (this.typing?.field === f) this.typing = null;
  }

  /** ↑/↓: 1초. 길게 누르면 영상은 뗄 때 한 번 간다 */
  nudgeField(f: Handle, delta: number, repeat: boolean) {
    const next = nudge(this.times, f, delta, this.#len);
    if (!next) return;
    this.#set(next);
    this.#focusText = next[f];
    this.#held = f;
    if (!repeat) this.#flush(f);
  }

  releaseField(f: Handle) {
    this.#flush(f);
  }

  #flush(f: Handle) {
    if (this.#held !== f) return;
    this.#held = null;
    if (this.length === null) return;
    const text = this.times[f];
    const secs = f === 'end' && text.trim() === '' ? Math.floor(this.length) : seekTargetOf(text, this.length, f);
    if (secs !== null) this.seek(secs);
  }

  // ---- 영상 ----

  /** 아직 열지 않았으면 연다. 열리면 마지막 손잡이 시각에 멈춰 있다 */
  open() {
    if (this.session.phase === 'idle' && this.#o.watchable()) this.#start(false);
  }

  start() {
    this.#start(true);
  }

  #start(play: boolean) {
    this.#wantPlay = play;
    announcer.say(t('watch.opening'));
    void this.session.start();
  }

  #clamp(secs: number): number {
    const d = this.video?.duration ?? NaN;
    const hi = this.metaReady && Number.isFinite(d) && d > 0 ? d : (this.length ?? Infinity);
    return Math.min(Math.max(secs, 0), hi);
  }

  /** 사람이 옮긴 자리로 간다(구간 반복은 멈춘다) */
  seek(secs: number) {
    if (Number.isNaN(secs)) return;
    this.#mode = 'off';
    this.#next = null;
    const at = this.#clamp(secs);
    this.cue = at;
    if (!this.video || !this.coupled) return;
    this.video.currentTime = at;
    this.#position = at;
  }

  /** 타임라인에서 지금 위치를 옮긴다 */
  track(secs: number, phase: 'drag' | 'commit') {
    if (phase === 'commit') {
      this.open();
      return this.seek(secs);
    }
    this.#mode = 'off';
    this.#scrubTo(secs);
  }

  #scrubTo(secs: number) {
    const at = this.#clamp(secs);
    this.cue = at;
    if (!this.video || !this.coupled) return;
    this.#position = at;
    if (this.#seeking) {
      this.#next = at;
      return;
    }
    this.#seeking = true;
    this.video.currentTime = at;
  }

  #seekOwn(secs: number) {
    if (!this.video) return;
    const at = this.#clamp(secs);
    this.#ownSeek = at;
    this.video.currentTime = at;
    this.#position = at;
  }

  #play() {
    const v = this.video;
    if (!v) return;
    try {
      void Promise.resolve(v.play()).catch(() => (this.#mode = 'off'));
    } catch {
      this.#mode = 'off';
    }
  }

  #pause() {
    if (!this.video || this.video.paused) return;
    this.#ownPause = true;
    this.video.pause();
  }

  togglePlay() {
    if (this.session.phase === 'idle') {
      if (this.#o.watchable()) this.start();
      return;
    }
    if (!this.video || !this.coupled) return;
    if (this.video.paused) this.#play();
    else this.video.pause();
  }

  toggleMute() {
    if (!this.video || !this.coupled) return;
    this.video.muted = !this.video.muted;
    this.muted = this.video.muted;
  }

  toggleLoop() {
    this.loop = !this.loop;
    if (!this.video || !this.coupled || this.video.paused) return;
    const g = this.#loopSpan();
    if (g) this.#step(playStep(this.#mode, { kind: 'toggle', on: this.loop }, g), g.start);
    else this.#mode = 'off';
  }

  stepBy(delta: number) {
    this.seek(this.now + delta);
    this.#following = true;
    this.#show(this.now);
  }

  toStart() {
    if (!this.video || !this.coupled || !this.sel) return;
    this.#mode = this.loop && !this.video.paused && this.#loopSpan() ? 'loop' : 'off';
    this.#seekOwn(this.sel.start);
    this.#following = true;
    this.#show(this.#position);
  }

  toEnd() {
    if (!this.video || !this.coupled || !this.sel || this.length === null) return;
    this.#mode = 'off';
    this.#pause();
    this.#seekOwn(reachesEnd(this.sel, this.times.end, this.length) ? Math.floor(this.length) : this.sel.end);
    this.#following = true;
    this.#show(this.#position);
  }

  // ---- 구간 반복 ----

  #loopSpan() {
    if (!this.#o.range() || !this.coupled || !this.sel?.band || this.length === null) return null;
    return { start: this.sel.start, end: this.sel.end, toEnd: reachesEnd(this.sel, this.times.end, this.length) };
  }

  #step(r: ReturnType<typeof playStep>, start: number) {
    this.#mode = r.mode;
    if (r.action === 'restart') this.#seekOwn(start);
  }

  // ---- <video>의 이벤트 ----

  onmeta = () => {
    this.metaReady = true;
    this.ondur();
    // 여는 사이 손잡이를 옮겼으면 그 자리로
    if (this.#o.range() && this.cue > 0 && this.coupled) this.#seekOwn(this.cue);
  };

  /** 길이만 읽는다. hls.js는 메타데이터를 읽기 전에도 알린다 */
  ondur = () => {
    const d = this.video?.duration;
    this.#videoSecs = d !== undefined && Number.isFinite(d) && d > 0 ? d : null;
    if (this.metaReady) this.#position = this.video?.currentTime ?? 0;
  };

  ontime = () => {
    if (!this.video || this.#seeking) return;
    this.#position = this.video.currentTime;
    this.#follow();
    const g = this.#loopSpan();
    if (g) this.#step(playStep(this.#mode, { kind: 'time', t: this.#position, byUs: false }, g), g.start);
  };

  onseeked = () => {
    if (!this.video) return;
    this.#seeking = false;
    if (this.#next !== null) {
      const at = this.#next;
      this.#next = null;
      return this.#scrubTo(at);
    }
    this.#position = this.video.currentTime;
    this.#follow();
    const { byUs } = consumeOwnSeek(this.#ownSeek, this.#position);
    this.#ownSeek = null;
    const g = this.#loopSpan();
    if (g) this.#step(playStep(this.#mode, { kind: 'seeked', t: this.#position, byUs }, g), g.start);
    else this.#mode = 'off';
  };

  onplay = () => {
    this.playing = true;
    this.#following = true;
    const g = this.#loopSpan();
    if (g && this.video) this.#step(playStep(this.#mode, { kind: 'play', t: this.video.currentTime, loop: this.loop }, g), g.start);
    else this.#mode = 'off';
  };

  onpause = () => {
    this.playing = false;
    const byUs = this.#ownPause;
    this.#ownPause = false;
    // 끝에 닿아 멈춘 것은 곧 오는 ended가 이어받는다
    if (this.video?.ended) return;
    const g = this.#loopSpan();
    if (g) this.#step(playStep(this.#mode, { kind: 'pause', t: this.#position, byUs }, g), g.start);
    else this.#mode = 'off';
  };

  onended = () => {
    this.playing = false;
    const g = this.#loopSpan();
    if (!g) return void (this.#mode = 'off');
    const r = playStep(this.#mode, { kind: 'ended', t: this.#position, byUs: false }, g);
    this.#step(r, g.start);
    if (r.action === 'restart') this.#play();
  };

  // ---- 보이는 범위 ----

  readonly zoomed: boolean = $derived(this.length !== null && zoomed(this.view, this.length));
  readonly canZoomIn: boolean = $derived(this.length !== null && this.view.span > MIN_VIEW_SECS);

  setView(v: View) {
    this.view = v;
  }

  setFollowing(on: boolean) {
    this.#following = on;
  }

  zoom(k: ZoomKey) {
    if (this.length === null || this.dragging) return;
    if (k === 'fit') {
      this.view = fullView(this.length);
      this.#following = true;
      return;
    }
    if (this.length < MIN_VIEW_SECS) return;
    this.view = zoomAt(this.view, k === 'in' ? KEY_ZOOM_FACTOR : 1 / KEY_ZOOM_FACTOR, zoomAnchor(this.view, this.now), this.length, MIN_VIEW_SECS);
    this.#following = false;
  }

  #show(secs: number) {
    if (this.zoomed && this.length !== null) this.view = reveal(this.view, secs, this.length);
  }

  #follow() {
    if (!this.#following || this.dragging || this.length === null || !this.coupled || !this.video || this.video.paused) return;
    this.view = follow(this.view, this.#position, this.length);
  }

  // ---- 초점 ----

  /** 초점을 쥔 단추·손잡이가 사라져 초점이 떨어졌으면 부모가 옮긴다 */
  #keepFocus() {
    const had = document.activeElement;
    if (!had || had === document.body) return;
    void tick().then(() => {
      if (!had.isConnected && (!document.activeElement || document.activeElement === document.body)) this.#o.onfocuslost();
    });
  }
}

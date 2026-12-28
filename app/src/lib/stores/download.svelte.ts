// 다운로드 창 하나의 상태(channel-library.md §4, ADR-0807). 여는 길은 둘이다: 카드(여기서 불러온다)와 주소 칸(이미 불러온 결과).
import type { AppError, ContentRef, ResolvedDto } from '../bindings';
import { contentUrl } from '../chzzkUrl';
import { contentKey, initialMode, rangeCapable, type DownloadMode, type Times } from '../download/rules';
import { channels } from './channels.svelte';
import { jobs } from './jobs.svelte';
import { library } from './library.svelte';
import { resolver, ResolveStore } from './resolve.svelte';
import { ui } from './ui.svelte';

export type { DownloadMode };

/** 불러오기 전에 아는 것(목록·받은 기록) */
export interface DownloadPreview {
  title: string;
  thumb: string | null;
  durationSecs: number | null;
  /** 올린 날(치지직이 준 글자 그대로). 기록에서 왔으면 모른다 */
  date: string | null;
  /** 목록이 말한 종류. 카드와 창이 같은 이름을 쓴다 */
  kind: 'replay' | 'upload' | 'clip' | null;
}

/** 영상마다 남기는 고른 값(앱이 켜진 동안). 예약·충돌 선택·묻기로 고른 폴더는 그 다운로드의 것이라 남기지 않는다 */
export interface DownloadDraft extends Times {
  /** 직접 고른 영상 화질. 고르지 않았으면 null */
  qualityId: string | null;
  audio: boolean;
  /** 고친 이름. 제안 그대로면 null */
  fileName: string | null;
}

export interface CloseOptions {
  /** 초점을 옮기지 않는다(잠기거나 설정으로 갈 때) */
  quiet?: boolean;
  /** 이 작업의 줄로 초점을 보낸다([목록에서 보기]) */
  job?: number;
}

function lookUp(ref: ContentRef): DownloadPreview | null {
  const v = ref.kind === 'video' ? channels.videos?.videos.find((x) => x.videoNo === ref.videoNo) : undefined;
  if (v) return { title: v.title, thumb: v.thumbnail, durationSecs: v.durationSecs, date: v.publishDate, kind: v.replay ? 'replay' : 'upload' };
  const c = ref.kind === 'clip' ? channels.clips?.clips.find((x) => x.clipId === ref.clipId) : undefined;
  if (c) return { title: c.title, thumb: c.thumbnail, durationSecs: c.durationSecs, date: c.createdDate, kind: 'clip' };
  const r = library.byContent(ref)[0];
  return r ? { title: r.title, thumb: r.thumb, durationSecs: r.durationSecs, date: r.publishedAt, kind: ref.kind === 'clip' ? 'clip' : null } : null;
}

export class DownloadStore {
  /** 카드로 연 창의 불러오기. 주소 칸의 글을 바꾸지 않으려고 전역과 따로 둔다 */
  #own = new ResolveStore();
  target: { key: string; ref: ContentRef; opener: HTMLElement | null } | null = $state.raw(null);
  /** 지금 창이 쓰는 불러오기. 다시 불러오기·다시 확인이 한 길로 간다 */
  source: ResolveStore = $state.raw(this.#own);
  preview: DownloadPreview | null = $state.raw(null);
  mode: DownloadMode = $state('whole');
  /** 정한 구간(초). 전체이거나 정하지 않았으면 null */
  selection: { start: number; end: number } | null = $state.raw(null);
  /** 창을 연 뒤 넣은 수 */
  enqueuedCount = $state(0);
  /** 창을 닫은 까닭 */
  lastClose: 'cancel' | 'enqueue' | null = $state(null);

  phase: 'closed' | 'loading' | 'ready' | 'error' = $derived.by(() => {
    if (!this.target) return 'closed';
    const kind = this.source.state.kind;
    return kind === 'ready' || kind === 'error' ? kind : 'loading';
  });
  view: ResolvedDto | null = $derived(this.target && this.source.state.kind === 'ready' ? this.source.state.view : null);
  error: AppError | null = $derived(this.target && this.source.state.kind === 'error' ? this.source.state.error : null);

  #drafts = new Map<string, DownloadDraft>();
  /** 닫힌 창이 초점을 돌려줄 곳. null이면 옮기지 않는다 */
  #return: { opener: HTMLElement | null; job?: number } | null = null;

  /** 쪽이 정해졌다: 사람이 골랐거나, 무엇을 넣었거나, 받은 파일이 있는지까지 알고 골랐다. 이제 스스로 바꾸지 않는다 */
  #settled = false;

  /** 지금 영상의 초안 */
  get draft(): DownloadDraft | null {
    return (this.target && this.#drafts.get(this.target.key)) ?? null;
  }

  /** 늦은 쓰기가 닫힌 창의 초안을 되살리지 않게 지금 영상의 것만 받는다 */
  saveDraft(key: string, draft: DownloadDraft) {
    if (this.target?.key === key) this.#drafts.set(key, draft);
  }

  openCard(ref: ContentRef, opener: HTMLElement) {
    this.#begin(ref, opener, this.#own);
    void this.#load(contentUrl(ref));
  }

  openResolved(view: ResolvedDto) {
    const known = resolver.state.kind === 'ready' && contentKey(resolver.state.view.content) === contentKey(view.content);
    this.#begin(view.content, null, known ? resolver : this.#own);
    if (!known) this.#own.show(view);
    this.#start();
  }

  retry(): Promise<void> {
    const s = this.source.state;
    return this.target && s.kind === 'error' ? this.#load(s.url) : Promise.resolve();
  }

  /** 사람이 무엇이든 고쳤다: 고른 쪽은 이제 그대로다 */
  settle() {
    this.#settled = true;
  }

  setMode(mode: DownloadMode) {
    if (!this.view || (mode === 'range' && !rangeCapable(this.view))) return;
    this.#settled = true;
    this.mode = mode;
  }

  /**
   * 받은 파일이 있는지 늦게 알았을 때 처음 고른 쪽을 다시 정한다. 한 번 정해지면 바꾸지 않는다:
   * 창이 떠 있는 동안 받던 것이 끝나거나 드라이브가 빠져도 고르던 화면이 넘어가지 않는다
   */
  reguess() {
    if (!this.#settled) this.#start();
  }

  /** 목록에 넣었다. 구간은 이어서 더 넣을 수 있게 창을 남긴다 */
  added(mode: DownloadMode) {
    this.enqueuedCount += 1;
    this.#settled = true;
    if (mode === 'range' || !this.target) return;
    this.#drafts.delete(this.target.key);
    this.#close('enqueue', {});
  }

  /** 닫힌 창이 넣던 것이 들어갔다. 그 영상을 다시 열어 고르고 있으면 그 값은 둔다 */
  forget(key: string) {
    if (this.target?.key !== key) this.#drafts.delete(key);
  }

  close(opts: CloseOptions = {}) {
    if (this.target) this.#close('cancel', opts);
  }

  /** 창이 떨어진 뒤(뒤 화면이 다시 눌리는 때)에 부른다 */
  returnFocus() {
    const to = this.#return;
    this.#return = null;
    if (!to) return;
    if (to.job !== undefined) return jobs.reveal(to.job);
    if (to.opener) {
      for (const el of [to.opener, document.querySelector<HTMLElement>('.download-bar [aria-controls="download-panel"]')]) {
        // body는 연 자리를 모른다는 뜻이다: 초점을 준 것처럼 보이지만 아무 데도 없다
        if (!el || el === document.body) continue;
        el.focus();
        if (document.activeElement === el) return;
      }
    }
    ui.urlTarget?.focus();
  }

  #begin(ref: ContentRef, opener: HTMLElement | null, source: ResolveStore) {
    // 주소로 연 창 위에 다른 창을 여는 경우까지 앞 창의 뒷정리를 빠뜨리지 않는다
    if (this.target && this.source !== source) this.#settle();
    this.source = source;
    this.target = { key: contentKey(ref), ref, opener };
    this.preview = lookUp(ref);
    this.mode = 'whole';
    this.#settled = false;
    this.selection = null;
    this.enqueuedCount = 0;
    this.lastClose = null;
  }

  async #load(url: string) {
    const { target } = this;
    await this.source.load(url);
    // 늦은 답은 불러오기가 버린다. 그사이 다른 영상이 되었으면 그 창이 고른 쪽을 건드리지 않는다
    if (target === this.target) this.#start();
  }

  #start() {
    const { target, view } = this;
    if (!target || !view) return;
    const records = library.byContent(target.ref);
    this.mode = initialMode(view, this.draft, records, (id) => library.fileState(id));
    this.#settled = !library.unread && records.every((r) => library.fileState(r.id) !== null);
  }

  #close(why: 'cancel' | 'enqueue', { quiet = false, job }: CloseOptions) {
    this.#return = quiet ? null : { opener: this.target?.opener ?? null, job };
    this.lastClose = why;
    this.#settle();
    this.target = null;
    this.selection = null;
  }

  /** 불러온 것을 놓는다. 주소로 열었으면 하나라도 넣었을 때만 주소 칸을 비운다 */
  #settle() {
    if (this.source === resolver && this.enqueuedCount > 0) resolver.finish();
    else this.source.close();
  }
}

export const download = new DownloadStore();

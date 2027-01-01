// 받은 기록(channel-library.md §5). 셸의 `library.json`이 원천이고 여기는 그 사본과 "파일이 지금 있는가"를 갖는다.
// 못 읽었으면 `records`가 빈 목록이 아니라 null이다: 빈 목록은 "받은 것이 없다"는 말이 된다.
import * as api from '../api';
import type { AppError, ContentRef, LibraryFileState, LibraryRecordDto, TrashFailure } from '../bindings';
import { t, type CopyKey } from '../copy/ko';
import { clipGraphemes } from '../format/display';
import { formatCount } from '../format/duration';
import { isRecording } from '../library/status';
import { LIBRARY_RELOAD_MS, NOTIFY_TITLE_MAX_GRAPHEMES } from '../timing';
import { fileErrorCopy } from './files.svelte';
import { removedManyText } from './jobs.svelte';
import { toasts } from './toast.svelte';

/** 셸 `check_library_files`가 한 번에 받는 수 */
const CHECK_MAX = 200;

/** 파일이 그새 없어진 것은 줄에 '찾을 수 없음'으로 나타나므로 까닭을 따로 말하지 않는다 */
const TRASH_FAILED: Record<TrashFailure, CopyKey> = {
  noTrash: 'toast.trash.noTrash',
  busy: 'toast.trash.busy',
  missing: 'toast.trash.failed',
  failed: 'toast.trash.failed',
};

/** 기록을 콘텐츠로 찾는 열쇠. 녹화는 들어가지 않는다 */
function contentKey(ref: ContentRef): string {
  return ref.kind === 'video' ? `v${ref.videoNo}` : ref.kind === 'clip' ? `c${ref.clipId}` : `l${ref.channelId}`;
}

export class LibraryStore {
  /** 최근 것부터. 아직 읽지 않았거나 못 읽었으면 null */
  records: LibraryRecordDto[] | null = $state.raw(null);
  error: AppError | null = $state.raw(null);
  /** 아직 답을 받지 못했다. 무엇을 받았는지는 이것이 거짓이 된 뒤에 말한다 */
  unread: boolean = $derived(this.records === null && this.error === null);
  /** 지금 `records`를 부른 때(unix 초). 이보다 늦게 끝난 다운로드는 아직 들어 있지 않다. 못 읽었으면 무한대 */
  readAt = $state(Infinity);

  #files: ReadonlyMap<number, LibraryFileState> = $state.raw(new Map());
  /** 보고 있는 기록 → 보는 곳의 수(카드와 창이 함께 볼 수 있다) */
  #watching = new Map<number, number>();
  /** 다음 확인에 함께 물을 기록 */
  #pending = new Set<number>();
  /** 기록마다 마지막 물음의 번호: 뒤에 물은 답이 이긴다 */
  #asked = new Map<number, number>();
  #ask = 0;
  #loadSeq = 0;
  #timer: ReturnType<typeof setTimeout> | undefined;

  #index = $derived.by(() => {
    const byContent = new Map<string, LibraryRecordDto[]>();
    const byVideo = new Map<number, LibraryRecordDto[]>();
    const add = <K>(m: Map<K, LibraryRecordDto[]>, k: K, r: LibraryRecordDto) => {
      const list = m.get(k);
      if (list) list.push(r);
      else m.set(k, [r]);
    };
    for (const r of this.records ?? []) {
      if (isRecording(r)) {
        if (r.linkedVideo !== null) add(byVideo, r.linkedVideo, r);
        continue;
      }
      const own = contentKey(r.content);
      add(byContent, own, r);
      if (r.linkedVideo !== null && `v${r.linkedVideo}` !== own) add(byContent, `v${r.linkedVideo}`, r);
    }
    return { byContent, byVideo };
  });

  /** 그 콘텐츠를 받은 기록(번호가 바뀐 영상 포함, 녹화 제외). 최근 것부터 */
  byContent(ref: ContentRef): readonly LibraryRecordDto[] {
    return this.#index.byContent.get(contentKey(ref)) ?? [];
  }

  /** 그 영상과 같은 방송을 녹화한 기록 */
  recordingsOf(videoNo: number): readonly LibraryRecordDto[] {
    return this.#index.byVideo.get(videoNo) ?? [];
  }

  /** 파일이 지금 어떤가. 아직 확인하지 않았으면 null(문제로 적지 않는다) */
  fileState(id: number): LibraryFileState | null {
    return this.#files.get(id) ?? null;
  }

  /** 앱 수명 동안 한 번. 셸이 기록을 바꿀 때마다 다시 읽는다(여러 번 오면 묶는다). 돌려준 함수로 그만 듣는다 */
  async start(): Promise<() => void> {
    const off = await api.onLibraryChanged(() => {
      this.#timer ??= setTimeout(() => {
        this.#timer = undefined;
        void this.reload();
      }, LIBRARY_RELOAD_MS);
    });
    return () => {
      clearTimeout(this.#timer);
      this.#timer = undefined;
      off();
    };
  }

  async reload(): Promise<void> {
    const n = ++this.#loadSeq;
    const at = Math.floor(Date.now() / 1000); // 셸의 finishedAt도 초 아래를 버린 값이다
    try {
      const records = await api.listLibrary();
      if (n !== this.#loadSeq) return;
      this.#forgetStale(records);
      this.records = records;
      this.readAt = at;
      this.error = null;
      this.wake();
    } catch (e) {
      if (n !== this.#loadSeq) return;
      this.records = null;
      this.readAt = Infinity;
      this.error = e as AppError;
    }
  }

  /** 없어진 기록과 파일이 바뀐 기록의 상태는 잊는다: 옛 파일의 답이 새 파일의 것으로 보이지 않게 */
  #forgetStale(next: readonly LibraryRecordDto[]) {
    const before = new Map(this.records?.map((r) => [r.id, r]));
    const kept = new Map<number, LibraryFileState>();
    for (const r of next) {
      const state = this.#files.get(r.id);
      const old = before.get(r.id);
      if (state && (!old || (old.output === r.output && old.replaced === r.replaced))) kept.set(r.id, state);
      else this.#asked.delete(r.id);
    }
    this.#files = kept;
  }

  /** 보이는 동안 파일을 확인한다. 돌려준 함수로 푼다 */
  watch(ids: readonly number[]): () => void {
    for (const id of ids) {
      this.#watching.set(id, (this.#watching.get(id) ?? 0) + 1);
      this.#queue(id);
    }
    let on = true;
    return () => {
      if (!on) return;
      on = false;
      for (const id of ids) {
        const n = (this.#watching.get(id) ?? 0) - 1;
        if (n > 0) this.#watching.set(id, n);
        else {
          this.#watching.delete(id);
          this.#pending.delete(id);
        }
      }
    };
  }

  /** 창이 앞으로 왔다: 보고 있는 것을 다시 확인한다(파일을 옮기거나 드라이브를 꽂고 돌아왔을 수 있다) */
  wake(): void {
    for (const id of this.#watching.keys()) this.#queue(id);
  }

  /** 함께 화면에 들어온 카드들을 한 번에 묻는다 */
  #queue(id: number) {
    if (this.#pending.size === 0) {
      queueMicrotask(() => {
        const ids = [...this.#pending];
        this.#pending.clear();
        void this.recheck(ids);
      });
    }
    this.#pending.add(id);
  }

  /** 지금 다시 확인한다. 드라이브마다 따로 부른다: 멈춘 드라이브가 다른 드라이브의 답을 늦추지 않는다 */
  async recheck(ids: readonly number[]): Promise<void> {
    const drives = new Map(this.records?.map((r) => [r.id, r.drive ?? '']));
    const groups = new Map<string, number[]>();
    for (const id of new Set(ids)) {
      const drive = drives.get(id);
      if (drive === undefined) continue;
      const g = groups.get(drive);
      if (g) g.push(id);
      else groups.set(drive, [id]);
    }
    const calls: Promise<void>[] = [];
    for (const g of groups.values()) for (let i = 0; i < g.length; i += CHECK_MAX) calls.push(this.#check(g.slice(i, i + CHECK_MAX)));
    await Promise.all(calls);
  }

  async #check(ids: number[]) {
    const n = ++this.#ask;
    for (const id of ids) this.#asked.set(id, n);
    try {
      const states = await api.checkLibraryFiles(ids);
      const next = new Map(this.#files);
      for (const f of states) if (this.#asked.get(f.id) === n) next.set(f.id, f.state);
      this.#files = next;
    } catch {
      // 확인하지 못한 것은 문제가 아니다: 알던 상태를 그대로 둔다
    }
  }

  /**
   * 기록 지우기(파일은 둔다). 셸이 먼저 목록에서 빼고(`hold`), [되돌리기] 토스트가 닫히면 실제로 지운다(`commit`).
   * 앱이 그사이 꺼져도 셸이 지운다. `hold`를 거부하면(기록을 쓸 수 없음) 오류를 던진다: 부른 자리에서 알린다
   */
  async forget(...recs: readonly LibraryRecordDto[]): Promise<void> {
    const held: LibraryRecordDto[] = [];
    try {
      for (const rec of recs) {
        await api.removeLibraryRecord(rec.id, 'hold');
        held.push(rec);
      }
    } finally {
      // 도중에 거부돼도 이미 뺀 것은 되돌릴 수 있어야 한다
      if (held.length > 0) this.#removed(held);
    }
  }

  /** 파일을 휴지통으로 보내고 기록도 지운다. 보내지 못한 것은 그대로 두고 까닭을 알린다. 통째로 거부되면 오류를 던진다 */
  async trash(recs: readonly LibraryRecordDto[]): Promise<void> {
    const done = await api.trashLibraryFiles(recs.map((r) => r.id));
    const gone = new Set<number>();
    const kept: number[] = [];
    const failed = new Map<CopyKey, number>();
    for (const { id, failure } of done) {
      if (failure === null) {
        gone.add(id);
        continue;
      }
      kept.push(id);
      const key = TRASH_FAILED[failure];
      failed.set(key, (failed.get(key) ?? 0) + 1);
    }
    this.records = this.records?.filter((r) => !gone.has(r.id)) ?? null;
    if (gone.size > 0) {
      const one = gone.size === 1 ? recs.find((r) => gone.has(r.id)) : undefined;
      toasts.push(
        one ? t('toast.trashed', { title: clipGraphemes(one.title, NOTIFY_TITLE_MAX_GRAPHEMES) }) : t('toast.trashedMany', { n: formatCount(gone.size) }),
        'success',
      );
    }
    for (const [key, n] of failed) toasts.push(t(key, { n: formatCount(n) }), 'danger');
    if (kept.length > 0) void this.recheck(kept);
  }

  #removed(recs: readonly LibraryRecordDto[]) {
    const ids = recs.map((r) => r.id);
    const gone = new Set(ids);
    this.records = this.records?.filter((r) => !gone.has(r.id)) ?? null;
    const text = recs.length === 1 ? t('toast.removed', { title: clipGraphemes(recs[0].title, NOTIFY_TITLE_MAX_GRAPHEMES) }) : removedManyText(recs.length);
    toasts.push(text, 'success', {
      undo: true,
      merge: { key: 'library.forget', count: recs.length, message: removedManyText },
      action: { label: t('action.undo'), run: () => void this.#settle(ids, 'undo') },
      // 종료 전 비움(CloseGuard)이 기다리게 Promise를 돌려준다
      onclose: (reason) => (reason === 'action' ? undefined : this.#settle(ids, 'commit')),
    });
  }

  /** 로그인 화면에 있는 동안 거절된 마무리. 셸은 로그인 전에는 기록을 고치지 않는다 */
  #owed = new Map<number, 'undo' | 'commit'>();

  /** 로그인했다: 밀린 마무리부터 하고 목록을 읽는다 */
  async unlocked(): Promise<void> {
    const owed = [...this.#owed];
    this.#owed.clear();
    for (const [id, stage] of owed) await api.removeLibraryRecord(id, stage).catch(() => {});
    await this.reload();
  }

  async #settle(ids: readonly number[], stage: 'undo' | 'commit') {
    let failed: unknown;
    for (const id of ids) {
      try {
        await api.removeLibraryRecord(id, stage);
      } catch (e) {
        const locked = (e as AppError).code === 'notLoggedIn';
        if (locked) this.#owed.set(id, stage);
        // 지우기는 로그인한 뒤에 하면 되므로 알리지 않는다
        if (!locked || stage === 'undo') failed ??= e;
      }
    }
    if (failed !== undefined) toasts.push(fileErrorCopy(failed).title, 'danger');
    if (stage === 'undo' || failed !== undefined) await this.reload();
  }
}

export const library = new LibraryStore();

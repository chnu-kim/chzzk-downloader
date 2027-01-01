// 설정 › 계정의 편집자·맡은 채널(delegation.md §4·§5.6). 화면이 열릴 때 editors_list로 읽고,
// 편집자 빼기는 지연 회수(patterns.md §4): 토스트가 사는 동안 숨기기만 하고 닫힐 때(동작 버튼 말고) editors_remove.
// 지연 빼기는 시작한 계정에 묶인다(app.md 구현 중 변경 81 (나)): 계정이 바뀌면 보내지 않고, 보내기 직전에도 다시 본다.
import { SvelteMap, SvelteSet } from 'svelte/reactivity';
import * as api from '../api';
import type { AppError, AuthStatusDto, ChannelRefDto, DelegatedChannelDto, EditorDto, EditorsDto, InviteDto } from '../bindings';
import { toAppError } from '../copy/errors';
import { t, type CopyKey } from '../copy/ko';
import { cleanDisplayText, clipGraphemes } from '../format/display';
import { formatCount } from '../format/duration';
import { NOTIFY_TITLE_MAX_GRAPHEMES } from '../timing';
import { announcer } from './announce.svelte';
import { auth } from './auth.svelte';
import { toasts } from './toast.svelte';

export type EditorsLoad = 'idle' | 'loading' | 'ready' | 'failed';

/** 창을 오갈 때마다 묻지 않는다 */
const REFRESH_MIN_MS = 5_000;

const lc = (s: string) => s.toLowerCase();

/** 토스트·접근 이름 안의 외부 이름: 위생 처리 뒤 자소 경계로 자른다 */
export const shownName = (s: string) => clipGraphemes(cleanDisplayText(s), NOTIFY_TITLE_MAX_GRAPHEMES);

/** 편집자를 둘 이상 뺀 뒤 합친 토스트 글(copy-table E-1, DC-61 합치기) */
export const editorRemovedManyText = (n: number) => t('toast.editorRemovedMany', { n: formatCount(n) });

/** 지금 같은 계정인가(보내기 직전 대조). checking 등 signedIn이 아니면 null */
function ownerOf(s: AuthStatusDto | null): string | null {
  return s?.state === 'signedIn' && s.channelId ? lc(s.channelId) : null;
}

/** 실패 줄 글자. `unsupported`는 아직 쓸 수 없음(79 (마)), 초대 만들기의 `invalidInput`은 상한(409) */
function failText(e: AppError, fallback: CopyKey, max?: number): string {
  if (e.code === 'unsupported') return t('editors.notReady');
  if (e.code === 'invalidInput' && fallback === 'editors.invite.failed') return t('editors.limit', { n: max ?? 10 });
  return t(fallback);
}

export class EditorsStore {
  /** 마지막으로 받은 목록(이 계정, 이번 실행) */
  dto: EditorsDto | null = $state(null);
  load: EditorsLoad = $state('idle');
  /** 만든 직후의 주소. 화면을 닫으면 비운다(저장하지 않는다) */
  invite: InviteDto | null = $state(null);
  inviting = $state(false);
  inviteError: string | null = $state(null);
  /** 보낸 초대 취소 중 */
  cancelling = $state(false);
  /** 지연 빼기로 숨긴 편집자 ID(소문자) */
  hidden = new SvelteSet<string>();
  /** pending 편집자 즉시 빼기 중 */
  removing = new SvelteSet<string>();
  /** 그만두기 중 */
  leaving = new SvelteSet<string>();
  /** 편집자 ID → 실패 줄 */
  rowError = new SvelteMap<string, string>();
  /** 맡은 채널 ID → 실패 줄 */
  leaveError = new SvelteMap<string, string>();

  /** 이 상태가 속한 계정(소문자) */
  #owner: string | null = null;
  /** 대기 중인 지연 빼기 */
  #pending = new Map<string, { toastId: number; owner: string }>();
  /** checking 중에 토스트가 닫혀 미룬 빼기. 다음 signedIn에서 같은 계정이면 보내고, 아니면 버린다 */
  #deferred = new Map<string, { ed: EditorDto; owner: string }>();
  /** 늦은 `editors_list` 응답 버리기 */
  #loadSeq = 0;
  #loadedAt = 0;
  /** 화면 세대: closeView·계정 바뀜에 올린다. 초대 응답은 같은 세대일 때만 적용한다(화면 수명, delegation.md §4.2) */
  #viewGen = 0;
  /** 이번 읽기를 시작한 뒤 회수에 성공한 ID(소문자). 늦게 온 옛 목록에서 걸러 낸다. 편집자·맡은 채널은 같은 ID가 양쪽에 있을 수 있어 따로 둔다 */
  #goneEditors = new Set<string>();
  #goneDelegated = new Set<string>();

  get editors(): EditorDto[] {
    return (this.dto?.editors ?? []).filter((e) => !this.hidden.has(lc(e.channelId)));
  }

  get delegated(): DelegatedChannelDto[] {
    if (this.dto) return this.dto.delegatedChannels;
    return (auth.status?.delegatedChannels ?? []).map((c: ChannelRefDto) => ({ ...c, since: null }));
  }

  /** App.svelte effect가 auth.status가 바뀔 때마다 부른다 */
  onAuth(s: AuthStatusDto | null) {
    if (s?.state === 'checking') return; // 지나가는 상태: 아무것도 하지 않는다
    const owner = ownerOf(s);
    if (owner === this.#owner) {
      // checking을 지나 같은 계정으로 돌아왔다: 미룬 빼기를 보낸다(#send가 다시 대조한다)
      const ds = [...this.#deferred.values()];
      this.#deferred.clear();
      for (const d of ds) void this.#send(d.ed, d.owner);
      return;
    }
    this.#deferred.clear();
    // 계정이 바뀌었거나 로그인을 벗어났다: 대기 중인 빼기는 보내지 않는다(행은 다음에 다시 보인다).
    // onclose가 #pending에 항목이 없음을 보고 보내지 않도록 먼저 지우고 닫는다
    const ps = [...this.#pending.values()];
    this.#pending.clear();
    for (const p of ps) toasts.dismiss(p.toastId, 'clear');
    this.#resetView();
    this.#owner = owner;
  }

  #resetView() {
    this.hidden.clear();
    this.removing.clear();
    this.leaving.clear();
    this.rowError.clear();
    this.leaveError.clear();
    this.dto = null;
    this.load = 'idle';
    this.invite = null;
    this.inviteError = null;
    this.inviting = false;
    this.cancelling = false;
    this.#loadSeq++;
    this.#viewGen++;
    this.#goneEditors.clear();
    this.#goneDelegated.clear();
  }

  /** 설정 화면이 열릴 때 */
  async openView() {
    // 실패 줄은 여기서 지우지 않는다: 설정 밖에서 실패한 지연 빼기·그만두기를 다시 들어왔을 때 보이게(closeView가 지운다)
    this.inviteError = null;
    const current = ownerOf(auth.status);
    if (!current || auth.status?.offline) return; // 오프라인이면 묻지 않는다
    // App effect(onAuth)보다 먼저 불렸으면 지금 계정으로 먼저 맞춘다(그 뒤 onAuth가 응답을 버리지 않게)
    if (current !== this.#owner) this.onAuth(auth.status);
    const seq = ++this.#loadSeq;
    const owner = this.#owner;
    if (this.load !== 'ready') this.load = 'loading';
    this.#goneEditors.clear();
    this.#goneDelegated.clear();
    try {
      const d = await api.editorsList();
      if (!d) throw new Error('empty editors_list');
      if (seq !== this.#loadSeq || owner !== this.#owner) return;
      // 읽는 사이 회수에 성공한 행은 옛 스냅샷에 남아 있어도 다시 그리지 않는다
      this.dto = {
        ...d,
        editors: d.editors.filter((e) => !this.#goneEditors.has(lc(e.channelId))),
        delegatedChannels: d.delegatedChannels.filter((c) => !this.#goneDelegated.has(lc(c.channelId))),
      };
      this.load = 'ready';
      this.#loadedAt = Date.now();
    } catch {
      if (seq !== this.#loadSeq) return;
      // 값이 있으면 그대로 둔다
      this.load = this.dto == null ? 'failed' : 'ready';
    }
  }

  closeView() {
    this.#viewGen++; // 진행 중인 초대 만들기의 응답을 버린다
    this.invite = null;
    this.inviting = false;
    this.inviteError = null;
    this.rowError.clear();
    this.leaveError.clear();
  }

  async createInvite() {
    if (this.cancelling) return;
    if (this.inviting) return;
    this.inviting = true;
    this.inviteError = null;
    const owner = this.#owner;
    const gen = this.#viewGen;
    const same = () => gen === this.#viewGen && owner === this.#owner;
    try {
      const inv = await api.editorsInvite();
      if (!same()) return;
      this.invite = inv;
      if (this.dto) this.dto = { ...this.dto, pendingInviteUntil: inv.expiresAt };
      announcer.say(t('editors.invite.made'));
    } catch (e) {
      if (same()) this.inviteError = failText(toAppError(e), 'editors.invite.failed', this.dto?.editorsMax);
    } finally {
      // 화면이 닫혔다 다시 열렸으면 새 요청의 표시를 건드리지 않는다
      if (gen === this.#viewGen) this.inviting = false;
    }
  }

  /** 창으로 돌아왔을 때: 그 사이 초대를 수락한 편집자가 보인다. 방금 읽었거나 쓰는 중이면 읽지 않는다 */
  refreshIfStale() {
    if (this.load !== 'ready' || this.inviting || this.cancelling || this.removing.size > 0 || this.leaving.size > 0) return;
    if (Date.now() - this.#loadedAt < REFRESH_MIN_MS) return;
    void this.openView();
  }

  /** 보낸 초대를 거둔다. 거뒀으면 true. 거둘 것이 없었으면(그 사이 수락함) 목록만 다시 읽는다 */
  async cancelInvite(): Promise<boolean> {
    if (this.inviting || this.cancelling) return false;
    this.cancelling = true;
    this.inviteError = null;
    const owner = this.#owner;
    try {
      const did = await api.editorsInviteCancel();
      if (owner !== this.#owner) return false;
      this.invite = null;
      if (this.dto) this.dto = { ...this.dto, pendingInviteUntil: null };
      if (did) toasts.push(t('editors.invite.cancelled'), 'success');
      // 먼저 보낸 읽기가 늦게 와 거둔 초대를 다시 보이지 않게 새로 읽는다
      await this.openView();
      return did;
    } catch (e) {
      if (owner === this.#owner) this.inviteError = failText(toAppError(e), 'editors.invite.cancelFailed');
      return false;
    } finally {
      if (owner === this.#owner) this.cancelling = false;
    }
  }

  /** 행이 화면에서 빠졌으면 true(지연 빼기는 곧바로, 기다리는 편집자는 서버가 받은 뒤). 포커스 이동이 이것을 본다 */
  async remove(ed: EditorDto): Promise<boolean> {
    const id = lc(ed.channelId);
    const owner = this.#owner;
    if (!owner || this.hidden.has(id) || this.removing.has(id)) return false;
    this.rowError.delete(id);
    if (ed.status === 'pending') return this.#removeNow(ed, owner);
    this.hidden.add(id);
    // 입력 방식과 무관하게 시간 제한 되돌리기다(sticky가 아니다, ADR-0033): 권한 회수가 닫을 때까지 밀리면
    // 화면에서는 빠졌는데 서버에서는 아직 권한이 있어 보안 상태가 사용자 인식과 어긋난다
    const toastId = toasts.push(t('toast.editorRemoved', { name: shownName(ed.channelName) }), 'success', {
      undo: true,
      // DC-61 예외: 동작이 있어도 TOAST_MS에 닫혀 회수를 확정한다(올려 두기·포커스 동안은 멈춘다)
      timed: true,
      // 되돌리기 토스트가 보이는 동안 또 빼면 한 장으로 합쳐 개수 글로 바꾸고 [되돌리기]·Mod+Z는 합친 빼기를 모두 되돌린다(DC-61, E-1).
      // 합쳐도 빼기마다 제 TOAST_MS에 확정한다(T61.6): 앞 빼기의 회수를 늦추지 않고 뒤 빼기의 되돌리기 창도 줄이지 않는다.
      // 앞 빼기가 확정되면 글이 남은 수로 줄고, 장은 마지막 빼기가 확정될 때 닫힌다(app.md 구현 중 변경 181 ⑥)
      merge: { key: 'editors.remove', count: 1, message: editorRemovedManyText },
      action: {
        label: t('action.undo'),
        run: () => {
          this.#pending.delete(id);
          this.hidden.delete(id);
        },
      },
      onclose: (reason) => {
        if (reason === 'action') return;
        const p = this.#pending.get(id);
        if (!p) return; // 계정 전환으로 취소됐다
        this.#pending.delete(id);
        // 종료 전 비움(CloseGuard)이 보내기가 끝날 때까지 기다릴 수 있게 Promise를 돌려준다
        return this.#send(ed, p.owner);
      },
    });
    this.#pending.set(id, { toastId, owner });
    return true;
  }

  async #send(ed: EditorDto, owner: string) {
    const id = lc(ed.channelId);
    // checking(다시 연결 등) 중이면 판단하지 않고 미룬다: 다음 signedIn에서 onAuth가 다시 부른다(행은 숨긴 채)
    if (auth.status?.state === 'checking' && owner === this.#owner) {
      this.#deferred.set(id, { ed, owner });
      return;
    }
    // 보내기 직전 대조(Z1 ②): 지금 같은 계정이 아니면 보내지 않고 행을 되돌린다
    if (ownerOf(auth.status) !== owner || owner !== this.#owner) {
      this.hidden.delete(id);
      return;
    }
    try {
      await api.editorsRemove(ed.channelId);
      if (owner !== this.#owner) return;
      this.#dropEditor(id);
      this.hidden.delete(id);
    } catch (e) {
      if (owner !== this.#owner) return;
      this.hidden.delete(id); // 행을 다시 보이고 그 아래 실패 줄
      this.rowError.set(id, failText(toAppError(e), 'editors.remove.failed'));
    }
  }

  async #removeNow(ed: EditorDto, owner: string): Promise<boolean> {
    const id = lc(ed.channelId);
    this.removing.add(id);
    try {
      if (ownerOf(auth.status) !== owner || owner !== this.#owner) return false;
      await api.editorsRemove(ed.channelId);
      if (owner !== this.#owner) return false;
      this.#dropEditor(id);
      toasts.push(t('toast.editorRemoved', { name: shownName(ed.channelName) }), 'success');
      return true;
    } catch (e) {
      if (owner === this.#owner) this.rowError.set(id, failText(toAppError(e), 'editors.remove.failed'));
      return false;
    } finally {
      this.removing.delete(id);
    }
  }

  #dropEditor(id: string) {
    this.#goneEditors.add(id);
    if (this.dto) this.dto = { ...this.dto, editors: this.dto.editors.filter((e) => lc(e.channelId) !== id) };
  }

  /** 행이 화면에서 빠졌으면 true */
  async leave(ch: DelegatedChannelDto | ChannelRefDto): Promise<boolean> {
    const id = lc(ch.channelId);
    const owner = this.#owner;
    if (!owner || this.leaving.has(id)) return false;
    this.leaving.add(id);
    this.leaveError.delete(id);
    try {
      await api.delegationsLeave(ch.channelId);
      if (owner !== this.#owner) return false;
      this.#goneDelegated.add(id);
      if (this.dto) {
        this.dto = { ...this.dto, delegatedChannels: this.dto.delegatedChannels.filter((d) => lc(d.channelId) !== id) };
      }
      toasts.push(t('toast.delegationLeft', { name: shownName(ch.channelName) }), 'success');
      return true;
    } catch (e) {
      if (owner === this.#owner) this.leaveError.set(id, failText(toAppError(e), 'delegated.leave.failed'));
      return false;
    } finally {
      this.leaving.delete(id);
    }
  }

  /** 테스트용: 모든 상태 초기화(토스트는 건드리지 않는다) */
  reset() {
    this.#pending.clear();
    this.#deferred.clear();
    this.#resetView();
    this.#owner = null;
  }
}

export const editors = new EditorsStore();

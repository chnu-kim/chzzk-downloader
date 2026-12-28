// 불러오기 상태(ResolveStore): idle | loading | ready | error.
// 취소는 세대 번호를 올려 늦게 온 결과를 버리는 것이다(patterns.md §14.2 (b)). Rust 요청은 코어 타임아웃까지 혼자 끝난다.
import * as api from '../api';
import type { AppError, ResolvedDto, TimeRangeDto } from '../bindings';
import type { CardChoices } from '../receive';
import { toAppError } from '../copy/errors';
import { settings } from './settings.svelte';

export type ResolveState =
  | { kind: 'idle' }
  | { kind: 'loading'; gen: number; url: string }
  | { kind: 'ready'; gen: number; view: ResolvedDto }
  | {
      kind: 'error';
      gen: number;
      url: string;
      error: AppError;
      /** 실패했을 때 네이버 로그인 정보를 보냈는가(오류 문구의 갈래를 그때 상태로 정한다) */
      cookiesAtFailure: boolean;
    };

/**
 * 카드에서 고른 값(UI 개편 MV1, 검증 v1 ux-1·DC-06 "홈 → 설정 → 홈 왕복에서 카드 상태 유지").
 * 설정으로 가면 홈이 언마운트되어 카드의 지역 상태가 사라지므로 카드 gen에 묶어 여기에 둔다. 다른 gen(새 카드)에는 넘어가지 않는다
 */
export interface CardDraft {
  /** 확정 구간(null = 전체) */
  applied: TimeRangeDto | null;
  qualityIndex: number;
  /** null = 설정의 저장 폴더 */
  folder: string | null;
  fileName: string;
  choices: CardChoices;
  /** f5 묻기로 마지막에 고른 폴더·든 폴더 */
  askPicked: string | null;
  askHeld: string | null;
  /** 미리보기·구간 편집 게이트 거부로 알게 된 소유권(DC-39). 왕복 뒤에도 막힌 카드가 풀리지 않게 함께 둔다(MV1 리뷰 D3) */
  deniedOwnership: 'notOwn' | 'unknown' | null;
}

/** `ResolveStore.recheck`의 결과 */
export type RecheckOutcome = 'changed' | 'same' | 'failed' | 'skipped';

export class ResolveStore {
  /** URL 입력줄의 글. 최근 VOD·드롭·클립보드 제안·붙여넣기가 함께 쓴다 */
  input = $state('');
  state: ResolveState = $state({ kind: 'idle' });
  #gen = 0;
  /** 지금 ready 카드를 불러온 주소(입력한 글 그대로, 앞뒤 공백만 걷음). view.url과 표기가 다를 수 있다 */
  #readyUrl: string | null = null;
  /** [다시 불러오기] 중인 카드의 gen(없으면 null) */
  recheckGen: number | null = $state(null);
  /** 지금 카드(gen)의 고른 값. 반응 상태가 아니다: 카드가 쓰고 다시 붙을 때 한 번 읽는다 */
  #draft: { gen: number; draft: CardDraft } | null = null;
  /** 마지막 [다시 불러오기] 실패(그 카드 gen에서만 보인다) */
  #recheckError: { gen: number; error: AppError } | null = $state(null);

  get idle(): boolean {
    return this.state.kind === 'idle';
  }

  /** 입력줄에 넣고 불러온다. 새로 시작하면 앞선 요청의 결과는 버린다. */
  async load(url: string): Promise<void> {
    const trimmed = url.trim();
    this.input = trimmed;
    if (!trimmed) return;
    const gen = ++this.#gen;
    this.state = { kind: 'loading', gen, url: trimmed };
    // 셸은 요청을 받은 그때의 클라이언트로 보낸다(services.rs `resolve_checked`). 도는 동안 켜고 꺼도 이 요청과 상관없다
    const sent = settings.cookiesEnabled;
    try {
      const view = await api.resolve(trimmed);
      if (gen === this.#gen) {
        this.#readyUrl = trimmed;
        this.state = { kind: 'ready', gen, view };
      }
    } catch (e) {
      if (gen === this.#gen) this.state = { kind: 'error', gen, url: trimmed, error: e as AppError, cookiesAtFailure: sent };
    }
  }

  /**
   * 붙여넣기(입력줄 밖 Mod+V·입력줄에 전체 붙여넣기)로 불러온다. 붙인 주소가 지금 열린 카드의 주소와 같으면 다시 불러오지 않는다:
   * 다시 불러오면 새 카드(gen)라 고른 구간·화질·파일 이름이 모두 처음 값으로 돌아간다(검증 v2 ux-1, app.md 구현 중 변경 804).
   * 다른 주소면 load와 같다(카드가 바뀌고 고른 값은 새 카드의 처음 값, range.md R62). 주소 비교는 앞뒤 공백만 걷는다
   */
  paste(url: string): Promise<void> {
    const trimmed = url.trim();
    if (this.state.kind === 'ready' && trimmed !== '' && (trimmed === this.state.view.url || trimmed === this.#readyUrl)) {
      this.input = trimmed;
      return Promise.resolve();
    }
    return this.load(trimmed);
  }

  /** 열린 카드의 주소를 다시 불러온다(소유권 확인 못 함 Notice의 [다시 불러오기], DC-35). 카드가 없으면 아무것도 하지 않는다 */
  reload(): Promise<void> {
    return this.state.kind === 'ready' ? this.load(this.state.view.url) : Promise.resolve();
  }

  /** 이 카드(gen)가 앞서 적어 둔 고른 값(설정에 다녀온 뒤 다시 붙을 때). 다른 카드의 값은 주지 않는다 */
  draftFor(gen: number): CardDraft | null {
    const live = this.state.kind === 'ready' && this.state.gen === gen;
    return live && this.#draft?.gen === gen ? this.#draft.draft : null;
  }

  /** 카드가 고른 값을 적는다. 지금 카드(gen)일 때만 받는다(떨어지는 앞 카드의 늦은 쓰기가 새 카드에 남지 않게) */
  saveDraft(gen: number, draft: CardDraft) {
    if (this.state.kind === 'ready' && this.state.gen === gen) this.#draft = { gen, draft };
  }

  get rechecking(): boolean {
    return this.state.kind === 'ready' && this.recheckGen === this.state.gen;
  }

  get recheckFailure(): AppError | null {
    return this.state.kind === 'ready' && this.#recheckError?.gen === this.state.gen ? this.#recheckError.error : null;
  }

  /**
   * 막힌 카드의 [다시 불러오기](delegation.md §5.1): 셸이 맡은 채널을 서버에 묻고 같은 주소를 다시 불러온다.
   * 판정이 같으면 카드를 그대로 둔다(caption "마지막 확인"만 auth-changed로 바뀐다). 바뀌면 새 카드로 다시 그린다
   * ({#key gen}: 제목 포커스·a11y.resolved 낭독은 카드가 한다). 카드 하나에 한 번에 하나(single-flight).
   * 결과: `changed` 새 카드, `same` 판정이 같아 카드를 그대로 둠, `failed` 실패 글(recheckFailure), `skipped` 부르지 않았거나 버린 응답.
   * 미리보기 게이트 거부 알림은 `same`이면 미리보기를 다시 연다(카드가 그대로라 알림이 다시 그려지지 않는다, 리뷰 M3 D8)
   */
  async recheck(): Promise<RecheckOutcome> {
    // 카드(gen)마다 한 번에 하나: 앞 카드의 늦은 요청이 새 카드의 누름을 막지 않는다(늦은 응답은 gen이 달라 버린다)
    if (this.state.kind !== 'ready' || this.recheckGen === this.state.gen) return 'skipped';
    const { gen, view } = this.state;
    this.recheckGen = gen;
    this.#recheckError = null;
    try {
      const next = await api.ownershipRecheck(view.url);
      if (gen !== this.#gen) return 'skipped';
      if (next.ownership === view.ownership) return 'same';
      const g = ++this.#gen;
      this.state = { kind: 'ready', gen: g, view: next };
      return 'changed';
    } catch (e) {
      if (gen !== this.#gen) return 'skipped';
      this.#recheckError = { gen, error: toAppError(e) };
      return 'failed';
    } finally {
      if (this.recheckGen === gen) this.recheckGen = null;
    }
  }

  /** 다른 곳에서 불러온 영상을 그대로 보인다 */
  show(view: ResolvedDto) {
    this.state = { kind: 'ready', gen: ++this.#gen, view };
  }

  /** 넣기 직전에 다시 확인한 정보로 바꾼다. 고른 값을 쥔 화면이 새로 그려지지 않게 gen은 그대로다 */
  replace(view: ResolvedDto) {
    if (this.state.kind === 'ready') this.state = { ...this.state, view };
  }

  /** 불러오는 중 취소: 입력은 그대로 두고 처음 상태로. */
  cancel() {
    this.#gen++;
    this.state = { kind: 'idle' };
  }

  /** 카드·오류 닫기. */
  close() {
    this.#gen++;
    this.state = { kind: 'idle' };
  }

  /** 다운로드 목록에 넣은 뒤: 카드를 접고 입력줄을 비운다(patterns.md §9 F-6). */
  finish() {
    this.close();
    this.input = '';
  }
}

export const resolver = new ResolveStore();

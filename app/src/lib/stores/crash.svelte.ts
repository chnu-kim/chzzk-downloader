// 비정상 종료 안내(f1 B6·설정 › 정보 흔적 줄, DC-F1.4·F1.5). 기록은 `AppInfo.crashNotice`(사양 보충 S-1)로만 받는다.
// B6는 확인하지 않은 기록이 있을 때 후보이고, [×]는 셸에 확인 표시를 쓴다(재시작해도 다시 안 보임, AF-04).
// 쓰기에 실패해도 이번 실행 동안은 숨긴다(다음 실행에 다시 보이는 쪽이 정보를 잃지 않는다, 사양 보충 S-2).
import * as api from '../api';
import type { CrashBody } from '../banners';
import type { CrashNoticeDto, CrashReportDecision } from '../bindings';
import { errorCopy, toAppError } from '../copy/errors';
import { t } from '../copy/ko';
import { settings } from './settings.svelte';
import { toasts } from './toast.svelte';

/**
 * Worker가 보낸 기록을 두는 날수(D10 C-f2-4 `{days}`, DC-F2.7). 원천은 Worker `core/crash.ts` `CRASH_KEEP_DAYS`이고
 * 두 값이 같은지는 `crashConsent.test.ts`가 Worker 소스를 읽어 본다(한쪽만 고치지 않는다)
 */
export const CRASH_KEEP_DAYS = 30;

/** D10 판(f2 DC-F2.4·F2.5): 이번 건 = B6 [관리자에게 보내기…], 자동 = 설정 스위치를 켬 */
export type ConsentKind = 'once' | 'auto';

/**
 * B6 본문 갈래(C-f1-2): 문장이 이 기록의 송신 사실과 맞게 고른다(앱 설계 구현 중 변경 171, 170 ④를 고침).
 * 참 = (나) "보내요": 이미 보냈거나(`sent`), 자동 보내기가 켜져 있고 셸이 이 기록을 자동 규칙으로 보내는 동안(`autoEligible`).
 * 거짓 = (가) "보내지 않았어요": 안 보냄·건별 실패·실패 상한·Worker 없는 빌드·자동 꺼짐.
 */
export function crashBodyAuto(notice: Pick<CrashNoticeDto, 'send' | 'autoEligible'>, crashReportAuto: boolean): boolean {
  return notice.send === 'sent' || (crashReportAuto && notice.autoEligible);
}

/**
 * B6 본문 셋째 갈래(E-13, 개정 25 ②): 보냈고(`sent`, Worker가 받은 뒤에만 쓰인다) 자동 보내기가 꺼져 있으면 '보냈어요'
 * (D10 이번 건 [보내기]·확인란 해제로 보낸 뒤, 또는 보낸 뒤 스위치를 끈 경우). 미정·실패는 그대로 (가)·(나)(`crashBodyAuto`)
 */
export function crashBody(notice: Pick<CrashNoticeDto, 'send' | 'autoEligible'>, crashReportAuto: boolean): CrashBody {
  if (notice.send === 'sent' && !crashReportAuto) return 'sent';
  return crashBodyAuto(notice, crashReportAuto) ? 'auto' : 'local';
}

class CrashStore {
  /** 이번 실행에서 [×]를 눌렀다 */
  dismissed = $state(false);
  /**
   * 이번 실행에서 D10 이번 건 판을 골랐다(보내기·보내지 않기·Esc). B6는 남고 보내기 단추만 곧바로 사라진다(DC-F1.5).
   * 셸 기록(송신 상태·자동 대기열 표시)이 다시 읽혀도 같은 결과지만, 읽기 전에도 단추가 남지 않게 한다
   */
  decided = $state(false);
  /** 열린 D10 판(없으면 닫힘) */
  consent: ConsentKind | null = $state(null);
  /** D10 이번 건 판의 확인란 "앞으로 자동으로 보내기"(C-f2-19, 열 때마다 해제) */
  autoFuture = $state(false);
  /** 스위치 끔을 셸에 쓰는 중(끝나기 전 다시 눌러도 끔을 두 번 보내지 않는다, F2-M4 리뷰 nit 2) */
  private turningOff = false;
  /**
   * 지금 기록을 보낸다면 보낼 본문(셸 `crash_report_preview`, 보내는 바이트와 같은 JSON 한 줄, DC-F2.12). D10 '보낼 내용' 펼침과
   * 설정 › 정보 자동 판 미리 보기(M-4)가 함께 읽는다. 없거나 읽지 못하면 null이고 펼침을 그리지 않는다
   */
  preview: string | null = $state(null);
  private previewSeq = 0;

  /** 남아 있는 기록(확인과 무관, 7일). 없으면 null — 흔적 줄·보고 크래시 줄이 읽는다 */
  get notice(): CrashNoticeDto | null {
    return settings.info?.crashNotice ?? null;
  }

  /** B6 후보(순위·로그인 화면은 `AppBanners`가 본다) */
  get showBanner(): boolean {
    const n = this.notice;
    return n !== null && !n.acknowledged && !this.dismissed;
  }

  /** B6 본문 갈래(`crashBody`). 기록이 없으면 (가) */
  get body(): CrashBody {
    const n = this.notice;
    return n === null ? 'local' : crashBody(n, settings.info?.crashReportAuto ?? false);
  }

  /**
   * B6 [관리자에게 보내기…](C-f1-10)를 보이는가. 사양 조건 = Worker 있는 빌드 ∧ 이 OS에서 보낼 수 있음(`features.crashReport`,
   * app.md 구현 중 변경 654) ∧ 자동 보내기 꺼짐 ∧ 송신 상태 미정(F1 (3)).
   * 미정이어도 셸이 자동 대기열에서 뺀 기록(이번 건 [보내기]로 이 실행에만 넣은 것, 철회로 빠진 것)과 보고를 만들 수 없는
   * OS·빌드는 `autoEligible`이 거짓이라 묻지 않는다: 셸 `resolve_crash_report` 이번 건 입력이 받는 기록과 같은 조건이다
   */
  get canReview(): boolean {
    const n = this.notice;
    const info = settings.info;
    if (!n || !info?.features.auth || !info.features.crashReport || info.crashReportAuto || this.decided) return false;
    return n.send === 'pending' && n.autoEligible;
  }

  /** D10을 연다(이번 건: B6 단추, 자동: 설정 스위치를 켬). 확인란은 늘 해제로 연다. 보낼 내용은 열 때 다시 읽는다 */
  openConsent(kind: ConsentKind): void {
    this.autoFuture = false;
    this.consent = kind;
    void this.loadPreview();
  }

  /**
   * 보낼 본문을 셸에서 다시 읽는다(로컬 파일 읽기, 네트워크 없음). 실패는 알리지 않고 펼침을 숨긴다(보내기 자체는 막히지 않는다).
   * 늦게 온 앞 응답이 뒤 응답을 덮지 않게 마지막 호출만 쓴다
   */
  async loadPreview(): Promise<void> {
    const seq = ++this.previewSeq;
    let text: string | null = null;
    try {
      text = await api.crashReportPreview();
    } catch {
      text = null;
    }
    if (seq === this.previewSeq) this.preview = text;
  }

  /**
   * D10에서 고른 것(F2 (1) 결과 전이 표). [보내지 않기]·Esc는 `send = false`. 대화상자는 곧바로 닫고 셸에 쓴 뒤 정보를 다시 읽는다.
   * 자동 판 [보내지 않기]는 바뀌는 것이 없어 셸을 부르지 않는다(스위치는 꺼진 채). 셸 쓰기(설정·기록) 실패는 오류 토스트 한 줄로
   * 알린다(F2-M4 리뷰 D3: 숨기는 규칙 C-f2-13은 송신 실패 몫이고 이것은 송신 전 결정 쓰기다. 글은 다른 command 실패와 같은
   * `errorCopy` 제목). 이번 건 판이 실패하면 기록이 그대로 미정이므로 B6 보내기 단추를 되살려 다시 고를 수 있게 한다
   */
  async decide(send: boolean): Promise<void> {
    const kind = this.consent;
    if (kind === null) return;
    this.consent = null;
    let decision: CrashReportDecision;
    if (kind === 'once') {
      this.decided = true;
      decision = { kind: 'once', send, autoFuture: send && this.autoFuture };
    } else {
      if (!send) return;
      decision = { kind: 'auto', send: true };
    }
    try {
      await api.resolveCrashReport(decision);
    } catch (e) {
      if (kind === 'once') this.decided = false;
      failed(e);
    }
    await settings.loadInfo();
  }

  /**
   * 설정 스위치 끔(철회, DC-F2.5·F2.7): 대화상자 없이 곧바로, 끈 뒤 C-f2-12 토스트. 실패하면 오류 토스트(D3)와 함께
   * 다시 읽은 정보가 실제 상태(켜짐)를 보인다. 쓰는 동안 다시 누른 끔은 버린다(한 번만 보내고 토스트도 한 장)
   */
  async turnOff(): Promise<void> {
    if (this.turningOff) return;
    this.turningOff = true;
    try {
      const r = await api.resolveCrashReport({ kind: 'off' });
      if (!r.crashReportAuto) toasts.push(t('toast.crashReportOff'), 'success');
    } catch (e) {
      failed(e);
    } finally {
      this.turningOff = false;
    }
    await settings.loadInfo();
  }

  /** B6 [×]. 곧바로 숨기고 확인 표시를 쓴다. 실패는 알리지 않는다(다음 실행에 다시 보인다) */
  async acknowledge(): Promise<void> {
    this.dismissed = true;
    try {
      await api.acknowledgeCrash();
    } catch {
      // 사양 보충 S-2: 이번 실행만 숨김
    }
  }
}

/** 결정 쓰기 실패 한 줄(다른 command 실패 토스트와 같은 글, `help.ts` `openHelp`와 같은 처리). 대화상자 안 처리방침 링크 실패는 D10이 인라인으로 낸다(#347) */
function failed(e: unknown): void {
  toasts.push(errorCopy(toAppError(e), { place: 'other' }).title, 'danger');
}

export const crash = new CrashStore();

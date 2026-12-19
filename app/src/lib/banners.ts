// 배너 자리(열의 첫 요소) 판정의 순수 함수(system/patterns.md §1.4). 한 번에 하나만 보이고 오류가 먼저다.
// 컴포넌트(AppBanners)와 설정 › 계정 행(오프라인 배너가 보이는지에 따라 글이 갈린다, UI 개편 DC-04 ④)이 같은 판정을 쓰도록
// 컴포넌트 밖에 둔다(stores/banners.svelte.ts가 지금 상태로 부른다).
//
// 순위(UI 개편 DC-04 ② — 개정 10 Z3로 DC-66 ④도 이 표):
//   ① B2 설정 저장 실패 → ② B4 업데이트 실패 → ③ B4 진행(받는 중·설치 중) → (④ B5 서비스 공지 block·warn: 자리만) →
//   ⑤ 오프라인(로그인 서버에 연결 못 함, 유예 중) → ⑥ 웹 구성요소 미달 경고(platform.md §5, 이번 실행만 닫을 수 있다) →
//   ⑦ B1 이어서 다운로드할 수 있는 영상 → ⑦′ B6 비정상 종료 안내(f1, B1 바로 다음·B4 새 버전 앞, DC-F1.9) → ⑧ B4 새 버전 → (⑨ B5 info: 자리만).
// 가려진 배너의 닫힘 상태는 각 store가 따로 들고 있어 위 배너가 끝나면 그대로 보인다(T60.9).
import { t } from './copy/ko';
import { noticeSpeech } from './spoken';
import type { BannerShape, Tone } from './components/ui/vocab';

export type BannerKind = 'settings' | 'updateFailed' | 'update' | 'offline' | 'engine' | 'interrupted' | 'crash';

export interface BannerState {
  /** 설정 저장 실패(B2) */
  settingsError: boolean;
  /** 설치 실패(B4 실패) */
  updateFailure: boolean;
  /** 받는 중·설치 중(B4 진행) */
  updateBusy: boolean;
  /** 오프라인(유예 중)이고 이번 오프라인 동안 닫지 않았다(DC-04 ③) */
  offline: boolean;
  /** 웹뷰 엔진 프로브가 하나라도 false이고 닫지 않았다 */
  engineOld: boolean;
  /** 이어받을 수 있는 중단 작업이 있고 닫지 않았다(B1) */
  interrupted: boolean;
  /** 확인하지 않은 크래시 기록이 있고 이번 실행에 닫지 않았다(B6, f1 DC-F1.4·F1.5) */
  crash: boolean;
  /** 새 버전이 있고 닫지 않았다(B4 새 버전) */
  updateAvailable: boolean;
}

/** 지금 보일 배너 하나. 없으면 null */
export function pickBanner(s: BannerState): BannerKind | null {
  if (s.settingsError) return 'settings';
  if (s.updateFailure) return 'updateFailed';
  if (s.updateBusy) return 'update';
  // (B5 block·warn 자리: Worker 공지 데이터가 생기면 여기)
  if (s.offline) return 'offline';
  if (s.engineOld) return 'engine';
  if (s.interrupted) return 'interrupted';
  if (s.crash) return 'crash';
  if (s.updateAvailable) return 'update';
  return null;
}

/**
 * 배너 톤(T60.10): 설정 저장 실패 danger · 업데이트 실패 warning(서명 확인 실패 danger) · 진행 info · 오프라인 warning ·
 * 웹 구성요소 warning · B1 info · B6 info · 새 버전 info. 톤마다 아이콘이 하나다(Notice TONE_ICON)
 */
export function bannerTone(which: BannerKind, failure: 'failed' | 'untrusted' | null = null): Tone {
  switch (which) {
    case 'settings':
      return 'danger';
    case 'updateFailed':
      return failure === 'untrusted' ? 'danger' : 'warning';
    case 'offline':
    case 'engine':
      return 'warning';
    case 'update':
    case 'interrupted':
    case 'crash':
      return 'info';
  }
}

/**
 * 배너 모양(UI 개편 DC-25 ③, vocab `BANNER_SHAPE`): 톤 × 동작 수 × ✕. 갤러리 견본이 이 값마다 하나씩 있다.
 * B2 = 동작 둘, 엔진 = 도움말 링크, B4 진행(받는 중·설치 중·설치 요청 중) = 막힌 동작 하나에 ✕ 없음, 나머지 = 동작 하나 + ✕.
 * `retryPending`: [다시 시도]로 시작한 요청이 첫 진행 이벤트 전이라 B4가 실패 모양(warning, 회전하는 [다시 시도], ✕ 없음)으로 남은 때.
 * `crashReview`: B6에 [관리자에게 보내기…](f2 C-f1-10)가 붙은 때 = 동작 둘 + ✕
 */
export function bannerShape(which: BannerKind, failure: 'failed' | 'untrusted' | null, progress: boolean, retryPending = false, crashReview = false): BannerShape {
  switch (which) {
    case 'settings':
      return 'danger-2-close';
    case 'updateFailed':
      return failure === 'untrusted' ? 'danger-1-close' : 'warning-1-close';
    case 'offline':
      return 'warning-1-close';
    case 'engine':
      return 'warning-link-close';
    case 'update':
      if (retryPending) return 'warning-1-noclose';
      return progress ? 'info-1-noclose' : 'info-1-close';
    case 'interrupted':
      return 'info-1-close';
    case 'crash':
      return crashReview ? 'info-2-close' : 'info-1-close';
  }
}

/** B1 단추 라벨(DC-33 ②): 하나면 행 단추와 같은 [이어받기], 둘 이상이면 [모두 이어받기] */
export function resumeLabel(n: number): string {
  return t(n === 1 ? 'action.resume' : 'banner.resumeAll');
}

/** B6 본문 갈래(C-f1-2·E-13): (가) 이 컴퓨터에만 있음 · (나) 자동 보내기로 보냄 · 보냄(이번 건만 보냈고 자동 꺼짐) */
export type CrashBody = 'local' | 'auto' | 'sent';

/** B6 본문(C-f1-2): 갈래는 `crash.body`(송신 사실) */
export function crashBodyText(body: CrashBody): string {
  return t(`crash.banner.body.${body}`);
}

/** 업데이트 실패 배너를 읽을 글: 화면의 두 칸(제목 + 본문 `common.keepUsing`). 서명 확인 실패는 제목이 `update.untrusted`(DC-65 R65-2) */
export function updateFailedText(failure: 'failed' | 'untrusted' | null): string {
  return `${failure === 'untrusted' ? t('update.untrusted') : t('update.failed')}. ${t('common.keepUsing')}`;
}

export interface BannerSpeechInput {
  which: BannerKind | null;
  updateVersion: string;
  /** 받는 중·설치 중 낭독 문구(25% 단위). 없으면 null */
  updateStatus: string | null;
  updateFailure: 'failed' | 'untrusted' | null;
  /** 실패 배너 동작 이름([다시 시도] 또는 [업데이트 확인]) */
  updateFailedAction: string;
  /** 실패 배너에서 [업데이트 확인]이 같은 결과를 다시 냈을 때마다 늘린다(R65-5: 같은 배너를 한 번 다시 읽는다) */
  updateRecheck: number;
  resumableCount: number;
  /** B1 단추 라벨(누르는 동안 n이 줄어도 처음 라벨 그대로, DC-33 ②) */
  resumeLabel: string;
  /** 오프라인 배너 글(유예 끝 시각 포함). 낭독 `text`에만 쓰고 `key`에는 넣지 않는다(시각을 다시 계산해도 다시 읽지 않게, DC-04 ⑤) */
  offlineText: string;
  /** B6 본문 갈래(C-f1-2·E-13, `crash.body`) */
  crashBody: CrashBody;
}

/**
 * 배너를 읽을 문장(ADR-0033). `key`가 바뀔 때만 읽는다: 배너가 처음 보이거나 다른 배너로 바뀔 때, 업데이트 진행 문구가 바뀔 때.
 * B1의 개수가 줄어드는 것(모두 이어받기 중)은 다시 읽지 않는다. 동작이 하나면 그 이름을 함께 읽고, 둘 이상(B2)이면 글만 읽는다
 */
export function bannerSpeech(s: BannerSpeechInput): { key: string; text: string; urgent: boolean } | null {
  switch (s.which) {
    case null:
      return null;
    case 'update':
      return s.updateStatus !== null
        ? { key: `update:${s.updateStatus}`, text: s.updateStatus, urgent: false }
        : {
            key: 'update',
            text: noticeSpeech(t('update.banner', { version: s.updateVersion }), t('update.install')),
            urgent: false,
          };
    case 'updateFailed':
      return {
        key: `updateFailed:${s.updateFailure}:${s.updateRecheck}`,
        text: noticeSpeech(updateFailedText(s.updateFailure), s.updateFailedAction),
        urgent: s.updateFailure === 'untrusted',
      };
    case 'settings':
      return { key: 'settings', text: t('banner.settingsError'), urgent: true };
    case 'offline':
      // 시각은 `text`에만: 60초마다 다시 계산한 시각으로 다시 읽지 않는다(DC-04 ⑤, alert 아님)
      return { key: 'offline', text: noticeSpeech(s.offlineText, t('auth.reconnect')), urgent: false };
    case 'engine':
      return { key: 'engine', text: t('engine.old.title'), urgent: false };
    case 'interrupted':
      return {
        key: 'interrupted',
        text: noticeSpeech(t('banner.resumable', { n: s.resumableCount }), s.resumeLabel),
        urgent: false,
      };
    case 'crash':
      // 동작이 둘 이상이 될 수 있어(f2 보내기 단추) 동작 이름은 함께 읽지 않는다(patterns.md §1.4 낭독)
      return { key: `crash:${s.crashBody}`, text: `${t('crash.banner.title')}. ${crashBodyText(s.crashBody)}`, urgent: false };
  }
}

/** 업데이트 진행 단계(받는 중·설치 중) */
export interface UpdateProgressInput {
  phase: 'idle' | 'confirm' | 'downloading' | 'installing';
  received: number;
  total: number | null;
}

/**
 * 업데이트 진행 글(UI 개편 DC-64 ①②): 배너와 설정 › 정보 결과 줄이 같은 함수로 같은 문자열을 만든다.
 * 받는 중 = `update.downloading`(총량을 알면 퍼센트, 모르면 받은 바이트), 설치 중 = `update.installing`. 그 밖은 null
 */
export function updateProgressText(p: UpdateProgressInput, formatBytes: (n: number) => string, formatPct: (r: number, t: number) => string): string | null {
  if (p.phase === 'installing') return t('update.installing');
  if (p.phase !== 'downloading') return null;
  return t('update.downloading', { percent: p.total ? formatPct(p.received, p.total) : formatBytes(p.received) });
}

/** 진행 막대 값: 총량을 알면 화면 퍼센트와 같은 정수(99 상한, `formatPercent`와 같은 규칙), 모르거나 설치 중이면 null(값 모름) */
export function updateProgressValue(p: UpdateProgressInput): number | null {
  if (p.phase !== 'downloading' || !p.total || p.total <= 0) return null;
  return Math.min(99, Math.floor((p.received * 100) / p.total));
}

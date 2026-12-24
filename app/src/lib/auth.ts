// 로그인 화면의 순수 판단(worker.md 구현 중 변경 62 (나)). 상태·사유 → 제목·설명·버튼 표 하나.
import type { AuthStatusDto } from './bindings';
import type { LinkedHelpId } from './copy/errors';
import { t } from './copy/ko';
import { AUTH_CHECK_TIMEOUT_MS, PENDING_STUCK_REMAINING_SECS } from './timing';

/** 로그인 기한(셸이 로그인을 시작해 마쳐야 하는 시간, Rust와 같은 값). `auth.loginTimeout.body`의 `{mins}`가 이 값에서 나온다 */
export const LOGIN_TIMEOUT_SECS = 600;

/** 로그인 화면의 동작: login → authLogin, reconnect → authRetry */
export type LoginAction = 'login' | 'reconnect';

export interface LoginButton {
  action: LoginAction;
  label: string;
  /** 링크 모양 단추는 없다(DC-14·DC-15: 로그인은 동작이라 단추). 주 단추가 아니면 secondary */
  variant: 'primary' | 'secondary';
}

export interface LoginScreen {
  /** 'pending'·'checking'은 LoginView가 따로 그린다(회전 표시·대기 단추) */
  kind: 'message' | 'pending' | 'checking';
  title: string;
  /** 설명. 없으면 null(pending은 LoginView가 대기 안내를 그린다. 60일 만료는 본문 없음, DC-84 ⑤) */
  body: string | null;
  /** 거부·허가 취소 화면의 `로그인한 채널: ‘이름’` 행(채널 이름을 모르면 null) */
  channelRow: string | null;
  /** 거부 화면의 편집자 안내 한 줄(delegation.md §5.4). 없으면 null */
  hint: string | null;
  /**
   * 같은 화면 안 다음 행동인 L2 도움말 링크의 주제(UI 개편 DC-27). 관리자에게 보내는 거부 네 화면(허가 없음·차단·허가 취소·하루 상한)만
   * `login-denied`이고 그 밖은 null. 자리는 네 화면 모두 힌트 다음·[차단: 조건 문장]·단추 묶음 앞이다(DC-84 ③, 3.2.6 같은 상대 순서)
   */
  help: LinkedHelpId | null;
  /**
   * '문제' 화면이면 true(빨간 ⊗ + 본문 role=alert, DC-82): 사용자가 하지 않은 일로 이미 생긴 실패·거부.
   * 만료 중 60일 만료·10분 기한 끝·오프라인 유예 끝은 문제가 아니다(시각으로 정해진 종결)
   */
  problem: boolean;
  /** 왼쪽부터 */
  buttons: LoginButton[];
  /**
   * 다른 계정으로 로그인하는 길(네이버 로그아웃) 안내 `auth.otherAccount.help`의 자리(DC-84 ①②③).
   * link: 단추 묶음 뒤에 안내 문장 + [다른 계정으로 로그인] sm 단추(허가 없음·허가 취소·하루 상한. 드문 길이라 주 단추와 같은 무게로 두지 않는다).
   * condition: 단추 묶음 바로 앞의 조건 문장(차단. 채운 단추가 [다른 계정으로 로그인]이고 `aria-describedby`가 이 문장이다).
   * 대기 화면에는 없다(DC-83 83-4)
   */
  otherAccount: 'link' | 'condition' | null;
  /**
   * [다시 로그인]·[다시 연결]이 함께 보이면 [다시 연결]의 결과를 말하는 도움말 한 줄(`auth.reconnect.help`, DC-84 ⑥ C-84-4).
   * 단추 묶음 뒤 첫 비-Notice 형제. 한쪽만 있으면 null
   */
  buttonsHelp: string | null;
  /** pending이고 기다린 지 90초가 지났다(브라우저가 수신기에 닿지 못했을 수 있다): [다시 로그인]을 더 보인다. pending이 아니면 늘 false */
  stuck: boolean;
}

// pending이 이 남은 시간(초) 이하이면 stuck이다. 값은 timing.ts(foundations §14)가 갖고, 옛 import 경로를 위해 다시 내보낸다.
export { PENDING_STUCK_REMAINING_SECS };

const login = (key: Parameters<typeof t>[0], variant: LoginButton['variant']): LoginButton => ({
  action: 'login',
  label: t(key),
  variant,
});

function message(
  title: Parameters<typeof t>[0],
  body: string | null,
  problem: boolean,
  buttons: LoginButton[],
  otherAccount: LoginScreen['otherAccount'] = null,
  channelRow: string | null = null,
  hint: string | null = null,
): LoginScreen {
  return { kind: 'message', title: t(title), body, channelRow, hint, help: null, problem, buttons, otherAccount, buttonsHelp: null, stuck: false };
}

/** 두 동작([다시 로그인] 계열·[다시 연결])이 함께 보이면 [다시 연결] 도움말 줄을 단다(DC-84 ⑥) */
function withButtonsHelp(screen: LoginScreen | null): LoginScreen | null {
  if (!screen || screen.kind !== 'message') return screen;
  const both = screen.buttons.some((b) => b.action === 'login') && screen.buttons.some((b) => b.action === 'reconnect');
  return { ...screen, buttonsHelp: both ? t('auth.reconnect.help') : null };
}

/**
 * 저장 세션이 있으면(`canReconnect`) 메시지 화면에 [다시 연결](secondary)을 붙인다(A4, 구현 중 변경 66 (바)).
 * 로그인이 취소 아닌 종결로 끝나도 저장 세션이 남아 있으면 로그인 없이 복구된다. 이미 있으면 더하지 않는다.
 */
function withReconnect(screen: LoginScreen | null, s: AuthStatusDto): LoginScreen | null {
  if (!screen || screen.kind !== 'message' || !s.canReconnect) return screen;
  if (screen.buttons.some((b) => b.action === 'reconnect')) return screen;
  return {
    ...screen,
    buttons: [...screen.buttons, { action: 'reconnect', label: t('auth.reconnect'), variant: 'secondary' }],
  };
}

/** 잠긴 상태(disabled·signedIn이 아닌 상태)의 화면. disabled·signedIn이면 null */
export function loginScreen(s: AuthStatusDto, nowMs: number = Date.now()): LoginScreen | null {
  return withButtonsHelp(withReconnect(baseScreen(s, nowMs), s));
}

function baseScreen(s: AuthStatusDto, nowMs: number): LoginScreen | null {
  const name = s.channelName;
  switch (s.state) {
    case 'disabled':
    case 'signedIn':
      return null;
    case 'signedOut':
    // 브라우저 쪽 취소는 셸이 앱 [취소]와 같은 끝 상태로 보낸다(DC-84 ⑨): '로그인을 취소했어요' 화면은 없다.
    // DTO에 남은 cancelled가 오더라도(옛 셸) 같은 첫 화면이다
    case 'cancelled':
      return message('auth.signedOut.title', t('auth.intro'), false, [login('auth.login', 'primary')]);
    case 'checking':
      return {
        kind: 'checking',
        title: t('auth.checking'),
        body: t('auth.checking.body', { secs: AUTH_CHECK_TIMEOUT_MS / 1000 }),
        channelRow: null,
        hint: null,
        help: null,
        problem: false,
        buttons: [login('auth.relogin', 'secondary')],
        otherAccount: null,
        buttonsHelp: null,
        stuck: false,
      };
    case 'pending':
      // 기한 없는 pending은 그릴 것이 없다: 버튼 없는 화면이 되지 않게 [다시 로그인]으로 갈 길을 둔다(원인은 단정하지 않는다)
      if (!s.pending) {
        return message('auth.unknown.title', t('auth.unknown.body'), true, [login('auth.relogin', 'primary')]);
      }
      return {
        kind: 'pending',
        title: t('auth.pending.title'),
        body: null,
        channelRow: null,
        hint: null,
        help: null,
        problem: false,
        buttons: [],
        otherAccount: null,
        buttonsHelp: null,
        stuck: remainingSecs(s.pending.expiresAt, nowMs) <= PENDING_STUCK_REMAINING_SECS,
      };
    case 'denied':
      // 관리자에게 보내는 거부 네 화면은 모두 같은 자리에 L2 도움말 링크를 단다(DC-27)
      return { ...deniedScreen(s.reason, name), help: 'login-denied' };
    case 'expired':
      switch (s.reason) {
        case 'loginTimeout':
          // 10분 기한 끝은 시각으로 정해진 종결이라 문제가 아니다(DC-82)
          return message('auth.loginTimeout.title', t('auth.loginTimeout.body', { mins: LOGIN_TIMEOUT_SECS / 60 }), false, [login('auth.relogin', 'primary')]);
        case 'revoked':
          return message('auth.revoked.title', t('auth.revoked.body'), true, [login('auth.relogin', 'primary')]);
        case 'reuseDetected':
          return message('auth.revoked.title', t('auth.reuse.body'), true, [login('auth.relogin', 'primary')]);
        case 'graceExpired':
          // 오프라인 유예 끝도 시각으로 정해진 종결이다(DC-82). 연결 실패는 error.network가 따로 말한다
          return message('auth.graceExpired.title', t('auth.graceExpired.body'), false, [
            { action: 'reconnect', label: t('auth.reconnect'), variant: 'primary' },
            login('auth.relogin', 'secondary'),
          ]);
        default:
          // 60일마다 누구나 보는 화면이라 문제로 그리지 않는다(§11.7). 본문은 단추를 되풀이할 뿐이라 없다(DC-84 ⑤)
          return message('auth.sessionExpired.title', null, false, [login('auth.relogin', 'primary')]);
      }
    case 'error':
      switch (s.reason) {
        // 단추 이름 = 본문이 부르는 이름(DC-84 ④): 본문이 '다시 시도'를 말하면 [다시 시도]
        case 'network':
          return message('auth.network.title', t('auth.network.body'), true, [login('action.retry', 'primary')]);
        case 'loginLost':
          return message('auth.lost.title', t('auth.lost.body'), true, [login('auth.relogin', 'primary')]);
        case 'receiver':
          return message('auth.receiver.title', t('auth.receiver.body'), true, [login('auth.relogin', 'primary')]);
        case 'server':
          return message('auth.server.title', t('auth.server.body'), true, [login('action.retry', 'primary')]);
        default:
          // 사유 없음(상태를 묻지 못함 등): 원인을 단정하지 않는다
          return message('auth.unknown.title', t('auth.unknown.body'), true, [login('auth.relogin', 'primary')]);
      }
  }
}

/** 거부(denied) 화면: 사유별 제목·본문·단추(DC-84 ①②) */
function deniedScreen(reason: AuthStatusDto['reason'], name: string | null): LoginScreen {
  // 거부된 사람 대부분은 자기 채널로 허가를 받으려 한다: 허가를 받은 뒤 누를 [다시 시도]가 주 버튼이다
  // 채널 이름은 문장 안이 아니라 `라벨: 값` 행으로 따로 보인다(content.md §6.4)
  if (reason === 'removedFromAllowlist') {
    return message('auth.removed.title', t('auth.removed.body'), true, [login('action.retry', 'primary')], 'link', channelRow(name));
  }
  // 거부 이유가 있으면 이유별 화면(허용목록 자동 허가 명세 §5.1): 상한은 자정 뒤 다시, 차단은 다른 채널이나 관리자에게. 이유가 없으면(부트스트랩·상한 0·옛 Worker) 지금 안내
  if (reason === 'dailyLimit') {
    return message('auth.dailyLimit.title', t('auth.dailyLimit.body'), true, [login('action.retry', 'primary')], 'link', channelRow(name), t('auth.dailyLimit.editorHint'));
  }
  if (reason === 'blocked') {
    // 차단은 다시 해도 같은 결과다: [다시 시도]를 두지 않고 대안 길 [다른 계정으로 로그인]을 채운다(DC-84 ①).
    // 조건(네이버 로그아웃 먼저)은 단추 바로 앞 문장이고 단추의 aria-describedby다
    return message('auth.blocked.title', t('auth.blocked.body'), true, [login('auth.otherAccount', 'primary')], 'condition', channelRow(name));
  }
  return message('auth.denied.title', t('auth.denied.body'), true, [login('action.retry', 'primary')], 'link', channelRow(name), t('auth.denied.editorHint'));
}

/** `로그인한 채널: ‘이름’` 행. 이름을 모르면 null */
export function channelRow(name: string | null): string | null {
  return name ? `${t('auth.channelLabel')}: ‘${name}’` : null;
}

/** 남은 초(0 이상). expiresAt은 유닉스 초, nowMs는 Date.now() 값 */
export function remainingSecs(expiresAt: number, nowMs: number): number {
  return Math.max(0, expiresAt - Math.floor(nowMs / 1000));
}

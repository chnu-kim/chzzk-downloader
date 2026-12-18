import { describe, expect, it } from 'vitest';
import { PENDING_STUCK_REMAINING_SECS, loginScreen, remainingSecs } from './auth';
import type { AuthReason, AuthState, AuthStatusDto } from './bindings';
import { ko, t } from './copy/ko';

const st = (state: AuthState, reason: AuthReason | null = null, channelName: string | null = null): AuthStatusDto => ({
  state,
  reason,
  channelName,
  channelId: null,
  pending: null,
  offline: null,
  verifiedAt: null,
  canReconnect: false,
  isAdmin: false,
  delegatedChannels: [],
  delegationsCheckedAt: null,
});

type Row = [
  AuthStatusDto,
  { kind: string; title: string; body: string | null; channelRow?: string; problem: boolean; buttons: [string, string, string][]; help: 'link' | 'condition' | null; stuck: boolean },
];

const L = 'login';
const R = 'reconnect';
const RETRY: [string, string, string] = [L, ko['action.retry'], 'primary'];
const RELOGIN: [string, string, string] = [L, ko['auth.relogin'], 'primary'];

// 상태 × 사유 표(DC-82 문제 분류·DC-84 단추 구성). AuthReason 전 값이 한 번 이상 나온다(아래 '전 값' 시험)
const rows: Row[] = [
  [st('signedOut'), { kind: 'message', title: ko['auth.signedOut.title'], body: ko['auth.intro'], problem: false, buttons: [[L, ko['auth.login'], 'primary']], help: null, stuck: false }],
  // 브라우저 쪽 취소는 셸이 cancel_login과 같은 끝 상태로 보낸다. DTO에 남은 cancelled가 와도 첫 화면이다(DC-84 ⑨)
  [st('cancelled'), { kind: 'message', title: ko['auth.signedOut.title'], body: ko['auth.intro'], problem: false, buttons: [[L, ko['auth.login'], 'primary']], help: null, stuck: false }],
  [st('checking'), { kind: 'checking', title: ko['auth.checking'], body: t('auth.checking.body', { secs: 40 }), problem: false, buttons: [[L, ko['auth.relogin'], 'secondary']], help: null, stuck: false }],
  // 대기 화면: 다른 계정 안내 없음(DC-83 83-4), 단추는 LoginView가 그린다(빈 배열 회귀 고정)
  [{ ...st('pending'), pending: { expiresAt: 1 } }, { kind: 'pending', title: ko['auth.pending.title'], body: null, problem: false, buttons: [], help: null, stuck: true }],
  // 기한 없는 pending: 버튼 없는 화면이 되지 않게 [다시 로그인](문제)
  [st('pending'), { kind: 'message', title: ko['auth.unknown.title'], body: ko['auth.unknown.body'], problem: true, buttons: [RELOGIN], help: null, stuck: false }],
  [st('denied', 'removedFromAllowlist', '테스트 채널'), { kind: 'message', title: ko['auth.removed.title'], body: ko['auth.removed.body'], channelRow: `${ko['auth.channelLabel']}: ‘테스트 채널’`, problem: true, buttons: [RETRY], help: 'link', stuck: false }],
  [st('denied', 'removedFromAllowlist'), { kind: 'message', title: ko['auth.removed.title'], body: ko['auth.removed.body'], problem: true, buttons: [RETRY], help: 'link', stuck: false }],
  [st('denied', null, '테스트 채널'), { kind: 'message', title: ko['auth.denied.title'], body: ko['auth.denied.body'], channelRow: `${ko['auth.channelLabel']}: ‘테스트 채널’`, problem: true, buttons: [RETRY], help: 'link', stuck: false }],
  [st('denied'), { kind: 'message', title: ko['auth.denied.title'], body: ko['auth.denied.body'], problem: true, buttons: [RETRY], help: 'link', stuck: false }],
  [st('denied', 'dailyLimit', '테스트 채널'), { kind: 'message', title: ko['auth.dailyLimit.title'], body: ko['auth.dailyLimit.body'], channelRow: `${ko['auth.channelLabel']}: ‘테스트 채널’`, problem: true, buttons: [RETRY], help: 'link', stuck: false }],
  // 차단: [다시 시도] 없이 채운 [다른 계정으로 로그인] 하나, 조건 문장은 단추 앞(R84-1)
  [st('denied', 'blocked', '테스트 채널'), { kind: 'message', title: ko['auth.blocked.title'], body: ko['auth.blocked.body'], channelRow: `${ko['auth.channelLabel']}: ‘테스트 채널’`, problem: true, buttons: [[L, ko['auth.otherAccount'], 'primary']], help: 'condition', stuck: false }],
  [st('denied', 'dailyLimit'), { kind: 'message', title: ko['auth.dailyLimit.title'], body: ko['auth.dailyLimit.body'], problem: true, buttons: [RETRY], help: 'link', stuck: false }],
  // 10분 기한 끝·오프라인 유예 끝은 시각으로 정해진 종결이라 문제가 아니다(DC-82)
  [st('expired', 'loginTimeout'), { kind: 'message', title: ko['auth.loginTimeout.title'], body: t('auth.loginTimeout.body', { mins: 10 }), problem: false, buttons: [RELOGIN], help: null, stuck: false }],
  [st('expired', 'revoked'), { kind: 'message', title: ko['auth.revoked.title'], body: ko['auth.revoked.body'], problem: true, buttons: [RELOGIN], help: null, stuck: false }],
  [st('expired', 'reuseDetected'), { kind: 'message', title: ko['auth.revoked.title'], body: ko['auth.reuse.body'], problem: true, buttons: [RELOGIN], help: null, stuck: false }],
  [st('expired', 'graceExpired'), { kind: 'message', title: ko['auth.graceExpired.title'], body: ko['auth.graceExpired.body'], problem: false, buttons: [[R, ko['auth.reconnect'], 'primary'], [L, ko['auth.relogin'], 'secondary']], help: null, stuck: false }],
  // 60일 만료: 본문 없음(제목 + [다시 로그인], R84-5)
  [st('expired', 'sessionExpired'), { kind: 'message', title: ko['auth.sessionExpired.title'], body: null, problem: false, buttons: [RELOGIN], help: null, stuck: false }],
  [st('expired'), { kind: 'message', title: ko['auth.sessionExpired.title'], body: null, problem: false, buttons: [RELOGIN], help: null, stuck: false }],
  // 본문이 '다시 시도'를 말하면 단추도 [다시 시도](R84-4)
  [st('error', 'network'), { kind: 'message', title: ko['auth.network.title'], body: ko['auth.network.body'], problem: true, buttons: [RETRY], help: null, stuck: false }],
  [st('error', 'loginLost'), { kind: 'message', title: ko['auth.lost.title'], body: ko['auth.lost.body'], problem: true, buttons: [RELOGIN], help: null, stuck: false }],
  [st('error', 'receiver'), { kind: 'message', title: ko['auth.receiver.title'], body: ko['auth.receiver.body'], problem: true, buttons: [RELOGIN], help: null, stuck: false }],
  [st('error', 'server'), { kind: 'message', title: ko['auth.server.title'], body: ko['auth.server.body'], problem: true, buttons: [RETRY], help: null, stuck: false }],
  [st('error'), { kind: 'message', title: ko['auth.unknown.title'], body: ko['auth.unknown.body'], problem: true, buttons: [RELOGIN], help: null, stuck: false }],
];

describe('loginScreen 표', () => {
  it.each(rows)('%j', (status, want) => {
    const s = loginScreen(status, 0);
    expect(s).not.toBeNull();
    expect({
      kind: s!.kind,
      title: s!.title,
      body: s!.body,
      channelRow: s!.channelRow ?? undefined,
      problem: s!.problem,
      buttons: s!.buttons.map((b) => [b.action, b.label, b.variant]),
      help: s!.otherAccount,
      stuck: s!.stuck,
    }).toEqual(want);
  });

  it('AuthReason 전 값이 표에 한 번 이상 나온다(T82.1)', () => {
    const all: AuthReason[] = ['removedFromAllowlist', 'dailyLimit', 'blocked', 'loginTimeout', 'revoked', 'reuseDetected', 'graceExpired', 'sessionExpired', 'network', 'loginLost', 'receiver', 'server'];
    const seen = new Set(rows.map(([s]) => s.reason));
    for (const r of all) expect(seen, r).toContain(r);
  });

  it('문제 분류(DC-82): 문제 = 거부 넷·revoked·reuse·오류 다섯·기한 없는 pending, 문제 아님 = 60일·10분·유예 끝·첫 화면·확인 중·대기', () => {
    const problem = (s: AuthStatusDto) => loginScreen(s, 0)!.problem;
    for (const s of [st('denied'), st('denied', 'removedFromAllowlist'), st('denied', 'dailyLimit'), st('denied', 'blocked'), st('expired', 'revoked'), st('expired', 'reuseDetected'), st('error', 'network'), st('error', 'server'), st('error', 'receiver'), st('error', 'loginLost'), st('error'), st('pending')]) {
      expect(problem(s), `${s.state}:${s.reason}`).toBe(true);
    }
    for (const s of [st('expired', 'sessionExpired'), st('expired', 'loginTimeout'), st('expired', 'graceExpired'), st('cancelled'), st('signedOut'), st('checking'), { ...st('pending'), pending: { expiresAt: 1 } }]) {
      expect(problem(s), `${s.state}:${s.reason}`).toBe(false);
    }
  });

  it('저장 세션이 있으면(canReconnect) 메시지 화면에 [다시 연결]을 마지막 secondary로 붙인다', () => {
    const buttons = (status: AuthStatusDto) => loginScreen({ ...status, canReconnect: true })!.buttons.map((b) => [b.action, b.label, b.variant]);
    const rc = ['reconnect', ko['auth.reconnect'], 'secondary'];
    for (const status of [st('expired', 'loginTimeout'), st('error', 'receiver'), st('error'), st('denied'), st('error', 'network')]) {
      const first = loginScreen(status)!.buttons[0];
      expect(buttons(status)).toEqual([[first.action, first.label, first.variant], rc]);
      // 세션이 없으면 그대로 하나
      expect(loginScreen({ ...status, canReconnect: false, isAdmin: false })!.buttons).toHaveLength(1);
    }
  });

  it('유예 만료는 [다시 연결]이 이미 있어 중복하지 않는다', () => {
    const s = loginScreen({ ...st('expired', 'graceExpired'), canReconnect: true })!;
    expect(s.buttons.filter((b) => b.action === 'reconnect')).toHaveLength(1);
  });

  it('pending·checking은 그대로다(빈 배열·[다시 로그인] 하나 회귀 고정, R84-6)', () => {
    const p = { ...st('pending'), pending: { expiresAt: 1 }, canReconnect: true };
    expect(loginScreen(p)!.buttons).toEqual([]);
    expect(loginScreen(p)!.buttonsHelp).toBeNull();
    const c = loginScreen({ ...st('checking'), canReconnect: true })!;
    expect(c.buttons.map((b) => [b.action, b.variant])).toEqual([[L, 'secondary']]);
    expect(c.buttonsHelp).toBeNull();
  });

  it('disabled·signedIn은 화면이 없다', () => {
    expect(loginScreen(st('disabled'))).toBeNull();
    expect(loginScreen(st('signedIn'))).toBeNull();
  });

  it('세션 만료·서버 문구는 원인을 단정하지 않는다(401 invalid_token도 같은 화면, Worker 형식 4xx도 server)', () => {
    expect(ko['auth.sessionExpired.title']).not.toMatch(/오래|30일|60일/);
    for (const k of ['auth.server.title', 'auth.server.body'] as const) {
      expect(ko[k]).not.toMatch(/문제|고장|오류/);
    }
  });

  it('revoked 문구는 원인을 단정하지 않는다(관리자 탓으로 읽히지 않게)', () => {
    for (const k of ['auth.revoked.title', 'auth.revoked.body', 'auth.reuse.body'] as const) {
      expect(ko[k]).not.toContain('관리자');
    }
  });
});

/** 상태 × 사유 × canReconnect 전부(T84.1·T84.5 순회) */
const ALL_STATUSES: AuthStatusDto[] = (() => {
  const reasons: (AuthReason | null)[] = [null, 'removedFromAllowlist', 'dailyLimit', 'blocked', 'loginTimeout', 'revoked', 'reuseDetected', 'graceExpired', 'sessionExpired', 'network', 'loginLost', 'receiver', 'server'];
  const states: AuthState[] = ['signedOut', 'checking', 'pending', 'denied', 'expired', 'cancelled', 'error'];
  const out: AuthStatusDto[] = [];
  for (const state of states)
    for (const reason of reasons)
      for (const canReconnect of [false, true])
        for (const pending of state === 'pending' ? [null, { expiresAt: 1 }] : [null]) out.push({ ...st(state, reason, '테스트 채널'), canReconnect, pending });
  return out;
})();
const tag = (s: AuthStatusDto) => `${s.state}:${s.reason}:${s.canReconnect}:${s.pending ? 'p' : '-'}`;

describe('DC-84 결과 화면 단추 규칙(상태 × 사유 × canReconnect 전부)', () => {
  it('R84-1: 차단 = [다른 계정으로 로그인] primary login(+ canReconnect면 [다시 연결] secondary), [다시 시도] 0, 링크형 다른 계정 줄 0', () => {
    for (const canReconnect of [false, true]) {
      const s = loginScreen({ ...st('denied', 'blocked', '테스트 채널'), canReconnect })!;
      const want = [[L, ko['auth.otherAccount'], 'primary'], ...(canReconnect ? [[R, ko['auth.reconnect'], 'secondary']] : [])];
      expect(s.buttons.map((b) => [b.action, b.label, b.variant])).toEqual(want);
      expect(s.buttons.some((b) => b.label === ko['action.retry'])).toBe(false);
      expect(s.otherAccount).toBe('condition');
    }
  });

  it('E-2(M12 리뷰 D8): 차단 화면에서 [다른 계정으로 로그인]을 부르는 글은 단추와 그 조건 문장 둘뿐(본문은 원인과 관리자에게 알리기만)', () => {
    for (const canReconnect of [false, true]) {
      const s = loginScreen({ ...st('denied', 'blocked', '테스트 채널'), canReconnect })!;
      const texts = [s.title, s.body, s.channelRow, s.hint, ko['auth.otherAccount.help'], ...s.buttons.map((b) => b.label)];
      expect(texts.filter((x) => x?.includes('다른 계정')).length).toBe(2);
      expect(s.body).toBe(ko['auth.blocked.body']);
      expect(s.body).not.toContain('다른 계정');
      expect(s.body).toContain('관리자에게 채널 이름을 알려 주세요');
    }
  });

  it('R84-2: 허가 없음·허가 취소·하루 상한 buttons[0] = [다시 시도] primary + 링크형 다른 계정 줄', () => {
    for (const reason of [null, 'removedFromAllowlist', 'dailyLimit'] as const)
      for (const canReconnect of [false, true]) {
        const s = loginScreen({ ...st('denied', reason), canReconnect })!;
        expect([s.buttons[0].label, s.buttons[0].variant, s.buttons[0].action]).toEqual([ko['action.retry'], 'primary', L]);
        expect(s.otherAccount).toBe('link');
      }
  });

  it('R84-4: 본문이 부르는 이름 = 단추 이름(다시 시도·다시 로그인·다시 연결), network·server buttons[0] = [다시 시도]', () => {
    const NAMES: [string, string][] = [
      ['다시 시도', ko['action.retry']],
      ['다시 로그인', ko['auth.relogin']],
      ['다시 연결', ko['auth.reconnect']],
    ];
    for (const status of ALL_STATUSES) {
      const s = loginScreen(status, 0)!;
      if (s.kind !== 'message' || !s.body) continue;
      const labels = s.buttons.map((b) => b.label);
      for (const [word, label] of NAMES) if (s.body.includes(word)) expect(labels, `${tag(status)} '${word}'`).toContain(label);
    }
    for (const reason of ['network', 'server'] as const) expect(loginScreen(st('error', reason))!.buttons[0].label).toBe(ko['action.retry']);
  });

  it('R84-5: 단추 라벨을 담은 본문 문장마다 조건절·이유절이 있다(허용 7키는 문장 고정), 60일 만료 본문 없음, auth.relogin.help 키 없음', () => {
    // 허용(문장 고정): 결정 행의 7키 + C-84-3(`auth.receiver.body`, 확정 문구표가 정한 문장. 구현 중 변경 303)
    const FIXED = ['auth.denied.body', 'auth.dailyLimit.body', 'auth.graceExpired.body', 'auth.network.body', 'auth.server.body', 'auth.unknown.body', 'auth.reuse.body', 'auth.receiver.body'];
    const LABEL = /다시 (시도|로그인|연결)/;
    const COND = /(뒤|면|위해|잠시 뒤)/;
    const bodies = new Map<string, string>();
    for (const status of ALL_STATUSES) {
      const s = loginScreen(status, 0)!;
      if (s.kind === 'message' && s.body) bodies.set(s.body, tag(status));
    }
    const fixedValues = new Set(FIXED.map((k) => ko[k as keyof typeof ko] as string));
    for (const [body, where] of bodies) {
      for (const sentence of body.split(/(?<=\.)\s+/)) {
        if (!LABEL.test(sentence)) continue;
        if (fixedValues.has(body)) continue;
        expect(sentence, where).toMatch(COND);
      }
    }
    // 고정 7키도 지금 문구로 녹색이다(조건·이유가 있다). receiver는 둘째 문장(계속되면)이 조건이다
    for (const k of FIXED.filter((k) => k !== 'auth.receiver.body')) expect(ko[k as keyof typeof ko], k).toMatch(COND);
    expect(loginScreen(st('expired', 'sessionExpired'))!.body).toBeNull();
    expect(Object.keys(ko)).not.toContain('auth.relogin.help');
    expect(Object.keys(ko)).not.toContain('auth.cancelled.title');
    expect(Object.keys(ko)).not.toContain('auth.pending.remaining');
  });

  it('R84-6: 메시지 화면은 primary 정확히 1·맨 앞, 유예 끝 = [다시 연결] 채움, 그 밖 [다시 연결]은 secondary·마지막, 두 동작 함께면 도움말 줄', () => {
    for (const status of ALL_STATUSES) {
      const s = loginScreen(status, 0)!;
      if (s.kind !== 'message') continue;
      const where = tag(status);
      expect(s.buttons.filter((b) => b.variant === 'primary'), where).toHaveLength(1);
      expect(s.buttons[0].variant, where).toBe('primary');
      const rc = s.buttons.findIndex((b) => b.action === 'reconnect');
      if (status.state === 'expired' && status.reason === 'graceExpired') {
        expect(s.buttons[0].action, where).toBe('reconnect');
      } else if (rc >= 0) {
        expect(s.buttons[rc].variant, where).toBe('secondary');
        expect(rc, where).toBe(s.buttons.length - 1);
      }
      const both = s.buttons.some((b) => b.action === 'login') && s.buttons.some((b) => b.action === 'reconnect');
      expect(s.buttonsHelp, where).toBe(both ? ko['auth.reconnect.help'] : null);
    }
  });
});

// T27.2(DC-27): 관리자에게 보내는 거부 네 화면(허가 없음·차단·허가 취소·하루 상한)만 L2 도움말 링크 login-denied가 있다. 그 밖은 null
describe('DC-27 거부 화면의 도움말 링크', () => {
  it('거부(denied) 화면은 사유·canReconnect와 관계없이 help = login-denied, 그 밖의 화면은 null', () => {
    let denied = 0;
    for (const s of ALL_STATUSES) {
      const sc = loginScreen(s, 0);
      if (!sc) continue;
      if (s.state === 'denied') denied++;
      expect(sc.help, tag(s)).toBe(s.state === 'denied' ? 'login-denied' : null);
    }
    expect(denied).toBeGreaterThanOrEqual(8);
  });

  it('링크를 거는 상태는 넷(허가 없음·차단·허가 취소·하루 상한)이고 login-denied.md 항목 넷과 짝이다(worker reading 시험이 항목 쪽을 본다)', () => {
    const four = [null, 'blocked', 'removedFromAllowlist', 'dailyLimit'] as const;
    expect(four.map((r) => loginScreen(st('denied', r), 0)!.help)).toEqual(['login-denied', 'login-denied', 'login-denied', 'login-denied']);
  });
});

describe('stuck 경계', () => {
  it('남은 511초는 false, 510초는 true, pending이 아니면 늘 false', () => {
    expect(PENDING_STUCK_REMAINING_SECS).toBe(510);
    const p = { ...st('pending'), pending: { expiresAt: 1000 } };
    expect(loginScreen(p, (1000 - 511) * 1000)!.stuck).toBe(false);
    expect(loginScreen(p, (1000 - 510) * 1000)!.stuck).toBe(true);
    expect(loginScreen(st('signedOut'), 0)!.stuck).toBe(false);
  });
});

describe('remainingSecs', () => {
  it('유닉스 초 기한까지 남은 초(0 이상, 소수 ms는 내림)', () => {
    expect(remainingSecs(1600, 1_000_000)).toBe(600);
    expect(remainingSecs(1600, 1_000_999)).toBe(600);
    expect(remainingSecs(1600, 1_001_000)).toBe(599);
    expect(remainingSecs(1000, 2_000_000)).toBe(0);
  });
});

describe('loginScreen: 거부 화면의 편집자 안내 한 줄(Z6)', () => {
  it('일반 거부에만 hint가 있다', () => {
    expect(loginScreen(st('denied'), 0)!.hint).toBe(t('auth.denied.editorHint'));
    expect(loginScreen(st('denied', null, '테스트 채널'), 0)!.hint).toBe(t('auth.denied.editorHint'));
  });
  it('하루 상한 거부에는 다음 로그인에 편집자가 된다는 hint가, 차단·허가에서 빠진 거부에는 없다', () => {
    expect(loginScreen(st('denied', 'dailyLimit'), 0)!.hint).toBe(t('auth.dailyLimit.editorHint'));
    expect(loginScreen(st('denied', 'blocked'), 0)!.hint).toBeNull();
  });
  it('허가에서 빠진 거부·그 밖의 화면은 hint가 null이다', () => {
    expect(loginScreen(st('denied', 'removedFromAllowlist'), 0)!.hint).toBeNull();
    expect(loginScreen(st('signedOut'), 0)!.hint).toBeNull();
    expect(loginScreen(st('checking'), 0)!.hint).toBeNull();
    expect(loginScreen({ ...st('pending'), pending: { expiresAt: 1 } }, 0)!.hint).toBeNull();
    expect(loginScreen(st('expired', 'revoked'), 0)!.hint).toBeNull();
  });
});

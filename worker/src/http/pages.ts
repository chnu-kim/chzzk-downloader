// 안내·결과·확인 페이지(docs/design/system/web.md §6, ADR-0046, spec-ia S12~S14·S19). 모든 페이지가 layout.ts의 한 골격을 쓴다.
// 상태 셸 판(.status-card) 하나: 제목(아이콘 + 명사형) → 본문(왜 + 다음 할 일) → 동작 → 다음 할 일 링크(상황별 + 처음으로) → 문의 메일 한 줄.
// 모든 값은 HTML 태그드 템플릿을 거쳐 이스케이프된다(이스케이프 없는 삽입 함수는 쓰지 않는다).
// 이 모듈은 라우터·저장소·핸들러 파일을 값으로 가져오지 않는다(순수 렌더 함수가 Node에서도 돈다, 계약 §2.1).
import type { Config } from "../config";
import type { EntryContext } from "../core/entry";
import { html, type SafeHtml } from "../core/html";
import type { DoneView, EraseCode, TermsView } from "../store/types";
import { COPY } from "./copy";
import { formatDate, kst } from "./format";
import { HELP } from "./help.generated";
import { linkWords } from "./markup";
import { icon, type WorkerIconName } from "./icon";
import { htmlPage, type Nav } from "./layout";
import { termsState } from "./terms-state";
import { disclosure, errorSummary, linkButton, notice } from "./ui";

export type DoneR = "ok" | "denied" | "cancelled" | "failed";

/** 거부 페이지 [초대 취소]의 폼 주소(routes.ts의 POST 행과 같다) */
export const CLAIM_CANCEL_PATH = "/auth/claim/cancel";

type Tone = "muted" | "warning" | "danger";

/** 상태 판의 다음 할 일 링크 하나 */
export interface StatusLink {
  readonly href: string;
  readonly label: string;
}

/** 도움말 절로 가는 링크. 이름은 생성 모듈의 절 제목이다(도움말 원천이 제목을 바꿔도 따라간다). 모르는 id는 생성 단계에서 막힌다 */
function helpLink(id: string): StatusLink {
  const t = HELP.find((h) => h.id === id);
  if (t === undefined) throw new Error(`도움말 절이 없다: ${id}`);
  return { href: `/help#${id}`, label: `${COPY.helpTitle}: ${t.title}` };
}

/**
 * 상황별 다음 할 일 링크 표(spec-ia §7.6). 앵커는 문서·도움말 원천의 영구 id다(spec-ia §4.2).
 * 처음으로는 판마다 맨 끝에 늘 붙으므로 여기에 없다
 */
export const NEXT = {
  appLogin: { href: "/docs/start#login", label: COPY.loginGuide },
  update: { href: "/docs/install#update", label: COPY.updateGuide },
  editors: { href: "/docs/editors", label: COPY.editorsDoc },
  me: { href: "/me", label: COPY.accountTitle },
  admin: { href: "/admin", label: COPY.reloadAdmin },
  help: { href: "/help", label: COPY.helpTitle },
  loginDenied: helpLink("login-denied"),
  // 로그인을 마치지 못했을 때: 브라우저는 이미 열려 있으므로 브라우저 도움말이 아니라 문제 보고 절이다
  report: helpLink("report"),
  install: { href: "/download", label: COPY.getInstaller },
} as const satisfies Record<string, StatusLink>;

const HOME: StatusLink = { href: "/", label: COPY.home };

/** 상태 제목(h1): 아이콘이 제목 앞에 온다. 색은 톤 클래스(site.css)가 정한다. 색만으로 전하지 않는다: 제목 글자가 상태를 말한다 */
export function statusTitle(name: WorkerIconName, tone: Tone, title: string): SafeHtml {
  return html`<h1 class="status status-${tone}">${icon(name)}<span>${title}</span></h1>`;
}

/** 문의 메일 한 줄(상태 판의 끝, WCAG 3.2.6 일관된 도움). 메일 주소는 글자 그대로 보인다.
 * 메일 초안 버튼(mailDraftAction)이 있는 판은 그 버튼과 대체 주소 줄이 같은 도움을 같은 자리에 주므로 이 줄을 뺀다(사이트 개편 5회차 status-mail-repeated) */
export const CONTACT_LINE: SafeHtml = html`<p class="status-contact">${COPY.contactMail} <a href="mailto:${COPY.contactEmail}">${COPY.contactEmail}</a></p>`;

/**
 * 상태 판(ADR-0046). links는 상황별 다음 할 일(0~2개)이고 [처음으로]가 늘 끝에 붙는다(home: false면 빼고 links만).
 * actions는 독립 버튼 묶음(폼·버튼 모양 링크)이고, after는 버튼 바로 뒤에 읽혀야 하는 문단이다(초대의 다른 계정 길).
 * tail은 링크 뒤·문의 줄 앞의 보조 영역이다(편집자 완료의 되돌리기처럼 다음 할 일보다 뒤에 와야 하는 동작)
 */
export function statusCard(o: { head: SafeHtml; body: SafeHtml; actions?: SafeHtml; after?: SafeHtml; links?: readonly StatusLink[]; home?: boolean; tail?: SafeHtml }): SafeHtml {
  const links = [...(o.links ?? []), ...(o.home === false ? [] : [HOME])];
  const actions = o.actions === undefined ? "" : html`<div class="actions">${o.actions}</div>`;
  const nav = links.length === 0 ? "" : html`<ul class="status-links">${links.map((l) => html`<li><a href="${l.href}">${l.label}</a></li>`)}</ul>`;
  const inner = html`${o.head}${o.body}${actions}${o.after ?? ""}${nav}${o.tail ?? ""}`;
  const contact = String(inner).includes(MAIL_DRAFT_MARK) ? "" : CONTACT_LINE;
  return html`<div class="status-card">${inner}${contact}</div>`;
}

export interface NoticeOpts {
  /**
   * 머리글(ADR-0046 사이트 개편 5회차). 기본값이 없다: 부르는 쪽이 흐름에 따라 고른다(누락을 타입으로 막는다).
   * 로그인 흐름 화면은 auth(메뉴 없음), 흐름 밖에서 닿는 판(서버 오류·혼잡·요청 과다·초대·404)은 anon, 로그인한 화면의 오류는 member
   */
  readonly nav: Nav;
  readonly headers?: HeadersInit;
  /** 상황별 다음 할 일(spec-ia §7.6). [처음으로] 앞에 놓인다 */
  readonly links?: readonly StatusLink[];
  /** 원래 화면을 새로 여는 링크(관리 POST 거절 등). links 맨 앞에 놓인다 */
  readonly back?: StatusLink;
  /** 제목 아이콘을 바꾼다(기본: 4xx·200은 triangle-alert, 5xx는 circle-x). 정보 상태(자기 초대)는 info */
  readonly icon?: "info";
  /** 본문 두 번째 문단(다음 할 일). 첫 문단은 body(왜) */
  readonly next?: string;
}

/**
 * 안내·오류 페이지(S19): h1은 무슨 일인지(상태별 명사형 제목), 본문은 왜와 다음 할 일, 링크는 상황별 1~2개 + [처음으로], 끝에 문의 메일.
 * 4xx는 triangle-alert(warning), 5xx는 circle-x(danger), 200인 옛 앱 안내도 triangle-alert다. 상태 코드 숫자는 쓰지 않는다.
 * 오류 응답의 <title> 접두는 htmlPage가 붙인다(여기서 붙이면 "오류: 오류: "가 된다). nav는 부르는 쪽이 늘 넘긴다(NoticeOpts.nav)
 */
export function noticePage(config: Config, status: number, title: string, body: string | null, o: NoticeOpts): Response {
  const head =
    o.icon === "info"
      ? statusTitle("info", "muted", title)
      : status >= 500
        ? statusTitle("circle-x", "danger", title)
        : statusTitle("triangle-alert", "warning", title);
  const text = html`${body === null ? "" : html`<p>${body}</p>`}${o.next === undefined ? "" : html`<p>${o.next}</p>`}`;
  const links = [...(o.back === undefined ? [] : [o.back]), ...(o.links ?? [])];
  return htmlPage(config, status, title, statusCard({ head, body: text, links }), {
    shell: "status",
    nav: o.nav,
    ...(o.headers === undefined ? {} : { headers: o.headers }),
  });
}

/** 로그인 주소 만료(404)·이미 씀(409): 로그인 흐름 화면이라 메뉴 없는 머리글(auth). 핸들러와 design-worker 갤러리가 같이 쓴다 */
export const linkGonePage = (config: Config): Response =>
  noticePage(config, 404, COPY.linkGone.title, COPY.linkGone.body, { nav: { kind: "auth" }, next: COPY.appRetry.body, links: [NEXT.appLogin] });
export const linkUsedPage = (config: Config): Response =>
  noticePage(config, 409, COPY.linkUsed.title, COPY.linkUsed.body, { nav: { kind: "auth" }, next: COPY.appRetry.body, links: [NEXT.appLogin] });

/** Retry-After 초 → 화면의 기다릴 시간(분 단위로 올림, 1분 미만은 초) */
export function retryWait(sec: number): string {
  return sec < 60 ? COPY.retryWait(Math.max(1, Math.ceil(sec)), false) : COPY.retryWait(Math.ceil(sec / 60), true);
}

/**
 * 요청 잦음(429): 왜(짧은 시간에 요청이 많음) → 기다릴 시간(알면 숫자, spec-ia §7.6) → 계속되면 문제 보고(WCAG 3.3.3). Retry-After 헤더를 함께 낸다.
 * 흐름 밖에서 닿는 판이라 공개 머리글이다(ADR-0046 사이트 개편 5회차)
 */
export function rateLimitedPage(config: Config, retryAfterSec: number): Response {
  return noticePage(config, 429, COPY.rateLimited.title, COPY.rateLimited.body, {
    nav: { kind: "anon" },
    next: COPY.retryIn(retryWait(retryAfterSec)),
    links: [NEXT.report],
    headers: { "Retry-After": String(retryAfterSec) },
  });
}

/** 로그인 요청이 몰림(503): 기다릴 시간을 모른다. 공개 머리글 */
export function busyPage(config: Config): Response {
  return noticePage(config, 503, COPY.busy.title, COPY.retryLater.body, { nav: { kind: "anon" }, links: [NEXT.report] });
}

/** 처리하지 못한 서버 오류(5xx 공통). 웹 화면 경로의 예외만 이 페이지이고, API는 JSON internal이다(routes.ts PAGE_ROUTES). 공개 머리글 */
export function serverErrorPage(config: Config): Response {
  return noticePage(config, 500, COPY.serverError.title, COPY.serverError.body, { nav: { kind: "anon" }, links: [NEXT.help] });
}

/** 옛 앱 안내(S13, 200): 설치 파일 다운로드가 이 페이지의 유일한 채움 버튼이고, 업데이트 방법을 함께 준다 */
export function outdatedPage(config: Config): Response {
  const head = statusTitle("triangle-alert", "warning", COPY.outdatedApp.title);
  const actions = linkButton("/download", COPY.getInstaller, { primary: true, lg: true });
  return htmlPage(config, 200, COPY.outdatedApp.title, statusCard({ head, body: html`<p>${COPY.outdatedApp.body}</p>`, actions, links: [NEXT.update] }), {
    shell: "status",
    nav: { kind: "auth" },
  });
}

/** 지금 시행 중인 이용약관의 시행일(D49 형식) */
export function termsEffective(now: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(termsState(now).version);
  if (m === null) throw new Error("이용약관 시행일이 없다");
  return formatDate({ y: Number(m[1]), mo: Number(m[2]), d: Number(m[3]), h: 0, mi: 0 });
}

/** 로그인 전 고지 네 줄(받는 정보·쓰는 곳·받지 않는 정보·끊는 길) + 처리방침 링크. 내 기기·초대·앱 로그인 확인이 같이 쓴다 */
export function consentBlock(now: number, use: string = COPY.landing.consent.use, revoke: string = COPY.landing.consent.revoke): SafeHtml {
  const c = COPY.landing.consent;
  // 로그인 직전에 약관 동의와 두 문서를 함께 보인다(이용약관 제3조 ②, 처리방침 제3조·제7조). 약관 시행일을 적어 약관이 바뀌면 다음 로그인 화면이 알린다(제4조 ③)
  // 동의 문장 바로 아래가 주 버튼이다(사이트 개편 3회차: 문서 링크 묶음이 문장과 버튼 사이에 끼어 버튼이 묻혔다). 약관은 문장 안 링크, 처리방침은 버튼 아래 보조 줄(consentAfter)
  return html`<h2>${COPY.consentTitle}</h2><ul><li>${c.collect}</li><li>${use}</li><li>${c.keep}</li><li>${c.exclude}</li><li>${revoke}</li></ul>${termsState(now).gate !== null ? "" : html`<p>${linkWords(c.terms(termsEffective(now)), [[COPY.termsTitle, "/terms"]])}</p>`}`;
}

/** 동의 블록의 버튼 아래 보조 줄: 처리방침 링크(동의 문장의 약관 링크와 짝) */
export const consentAfter = (): SafeHtml => html`<p class="meta"><a href="/privacy">${COPY.privacyTitle}</a></p>`;

/**
 * 앱 로그인 확인(S12): 제목 → 무슨 일이 이어지는지 단계 셋 → 경고(정적, 라이브 영역 아님) → 고지 → [계속].
 * 폼에 action 속성이 없어(현재 주소로 POST) handle이 본문에 나오지 않는다. [계속]이 이 페이지의 유일한 채움 버튼이다
 */
export function loginConfirmPage(config: Config, now: number): Response {
  const s = COPY.loginSteps;
  const head = html`<h1>${COPY.loginTitle}</h1>`;
  // 흐름 화면은 다른 곳으로 새는 링크를 두지 않는다(머리글도 도움말 하나, spec-ia §2.1): 링크 묶음 없이 문의 줄만
  const body = html`<ol class="steps" aria-label="${s.a11y}"><li>${s.chzzk}</li><li>${s.signIn}</li><li>${s.back}</li></ol>${notice({ tone: "warning", body: COPY.loginWarning, role: "none" })}${consentBlock(now)}`;
  const actions = html`<form method="post"><button type="submit" class="btn btn-primary btn-lg">${COPY.loginContinue}</button></form>`;
  return htmlPage(config, 200, COPY.loginTitle, statusCard({ head, body, actions, after: consentAfter(), home: false }), {
    shell: "status",
    nav: { kind: "auth" },
    loopbackFormAction: true,
  });
}

/** 동의 화면의 주소(routes.ts의 두 행과 같다) */
export const TERMS_PATH = "/auth/terms";

/**
 * 이용약관 동의(ADR-0802): 제목 → 채널 한 줄(다시 동의면 바뀐 요지, 초대면 한 줄) → [필수] 체크 둘(나이·약관과 ‘보기’) → 중요한 내용 한 줄 → 버튼 둘.
 * 체크는 required라 브라우저가 먼저 막고, 빠진 채 온 답은 서버가 오류 요약과 함께 다시 보인다(missing). [동의하지 않음]은 검사하지 않는다(formnovalidate)
 * 숨은 칸 flow·version은 이 화면이 보인 흐름과 판이다. 앱 흐름의 답은 루프백으로 가므로 폼 주소에 루프백을 허용한다(앱 로그인 확인과 같다)
 */
export function termsPage(config: Config, v: TermsView, now: number, answered?: { readonly age: boolean; readonly terms: boolean }): Response {
  const c = COPY.termsPage;
  const s = termsState(now);
  const again = v.kind === "again" && s.change !== null ? html`<p>${s.change} <a href="/terms#history">${COPY.legalChange.link(COPY.termsTitle)}</a></p>` : "";
  const invite = v.inviteOwnerName === null ? "" : html`<p>${c.invite(v.inviteOwnerName)}</p>`;
  const body = html`<p>${c.lead[v.kind](v.channelName)}</p>${again}${invite}`;
  const check = (id: "age" | "terms", after: SafeHtml | "" = ""): SafeHtml =>
    html`<div class="terms-check"><label class="checkbox"><input type="checkbox" id="terms-${id}" name="${id}" value="yes" required${answered?.[id] === true ? html` checked` : ""}><span>${c[id]}</span></label>${after}</div>`;
  const checks = html`${check("age")}${check("terms", html`<a href="/terms" target="_blank" rel="noopener" aria-label="${c.viewA11y}">${c.view}</a>`)}<p class="meta">${c.important}</p>`;
  const missing = answered === undefined ? [] : (["age", "terms"] as const).filter((k) => !answered[k]).map((k) => ({ fieldId: `terms-${k}`, message: c.missing[k] }));
  const title = c.title[v.kind];
  const form = html`<form method="post" action="${TERMS_PATH}"><input type="hidden" name="flow" value="${v.flowId}"><input type="hidden" name="version" value="${s.version}">${checks}<div class="actions"><button type="submit" name="choice" value="agree" class="btn btn-primary btn-lg">${c.agree}</button><button type="submit" name="choice" value="decline" formnovalidate class="btn btn-lg">${c.decline}</button></div></form>`;
  const md = COPY.mailDraft;
  // 웹 로그인이 끝난 기존 이용자는 동의하지 않으면 내 계정을 열 수 없다: 삭제를 요청하는 길을 여기에 둔다(처리방침 제10조)
  const erase =
    v.erase === null
      ? undefined
      : disclosure(
          c.erase.title,
          html`<p>${c.erase.body}</p>${eraseCodeSummary(v.erase.code)}${mailDraftAction(md.eraseButton, mailDraftHref(md.eraseSubject, [[md.channelName, v.channelName], [COPY.channelIdLabel, v.erase.channelId], [COPY.meDelete.codeLabel, v.erase.code.code]]))}`,
        );
  return htmlPage(config, missing.length === 0 ? 200 : 400, title, statusCard({ head: html`${missing.length === 0 ? "" : errorSummary(missing)}<h1>${title}</h1>`, body: html`${body}${form}`, ...(erase === undefined ? {} : { after: erase }), home: false }), {
    shell: "status",
    nav: { kind: "auth" },
    loopbackFormAction: true,
  });
}

/** 이미 답했거나 시간이 지난 동의 화면(두 번 누르기·뒤로 가기·다른 탭에서 채널이 바뀜). 아무것도 다시 발급하지 않는다 */
export const termsGonePage = (config: Config): Response =>
  noticePage(config, 409, COPY.termsPage.gone.title, COPY.termsPage.gone.body, { nav: { kind: "auth" }, next: COPY.termsPage.gone.next, links: [NEXT.me, NEXT.appLogin] });

/**
 * 제목과 본문(‘이름: 값’ 줄)을 채운 문의 메일 주소(RFC 6068). 값을 모르는 줄도 ‘이름: ’으로 남긴다(사이트 개편 5회차: 값이 없으면
 * 본문이 비어 무엇을 적을지 알 수 없었다). 줄바꿈은 CRLF(%0D%0A)
 */
export function mailDraftHref(subject: string, lines: readonly (readonly [string, string | null])[]): string {
  const body = lines.map(([k, v]) => `${k}: ${v ?? ""}`).join("\r\n");
  return `mailto:${COPY.contactEmail}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(`${body}\r\n`)}`;
}

/** 채운 메일 버튼(테두리 lg) + 메일 앱이 없을 때 쓸 주소 한 줄. 그 절의 주 동작이다 */
/** 메일 초안 묶음의 표지(statusCard가 문의 줄을 뺄지 본다) */
const MAIL_DRAFT_MARK = 'class="meta mail-fallback"';
export function mailDraftAction(label: string, href: string): SafeHtml {
  return html`<p class="actions">${linkButton(href, label, { lg: true })}</p><p class="meta mail-fallback">${COPY.mailDraft.fallback} <a href="mailto:${COPY.contactEmail}">${COPY.contactEmail}</a></p>`;
}

/** 삭제 요청 확인 값 요약(값 · 쓸 수 있는 기한, 처리방침 제10조). 내 기기와 로그인 거부 판이 같이 쓴다 */
export function eraseCodeSummary(e: EraseCode): SafeHtml {
  const d = COPY.meDelete;
  return html`<dl class="summary"><dt>${d.codeLabel}</dt><dd><code class="selectable">${e.code}</code></dd><dt>${d.validLabel}</dt><dd>${kst(e.validUntil)}</dd></dl>`;
}

/** 결과 판 조각: 제목·<title>·본문·동작·링크 */
interface DoneParts {
  readonly title: string;
  readonly head: SafeHtml;
  readonly body: SafeHtml;
  readonly actions?: SafeHtml;
  readonly links: readonly StatusLink[];
}

/** 웹 흐름의 다시 로그인(테두리 lg, 내 기기로). 채움이 아니다: 결과 페이지의 채움 버튼은 0개다(spec-ia S14) */
const RELOGIN: SafeHtml = linkButton("/me", COPY.relogin, { lg: true });

/** 상태별 제목(h1·<title>)·아이콘·본문·동작. 흐름 종류는 F 쿠키로 찾은 view.kind이고, 모르면 앱 흐름 문구다(앱 사용자가 다수다) */
function doneParts(config: Config, r: DoneR, view: DoneView | null, entry: EntryContext): DoneParts {
  const status = view?.status ?? r;
  const web = view?.kind === "web";
  switch (status) {
    case "ok": {
      // 앱 흐름은 앱으로 돌아가라는 다음 할 일만(웹 로그인은 따로라 내 기기로 보내지 않는다). 웹 흐름은 내 기기
      const head = statusTitle("circle-check", "muted", COPY.doneOk.title);
      return web
        ? { title: COPY.doneOk.title, head, body: html`<p>${COPY.doneOk.webBody}</p>`, links: [NEXT.me] }
        : { title: COPY.doneOk.title, head, body: html`<p>${COPY.doneOk.body}</p>`, links: [] };
    }
    case "denied": {
      // 본인에게 비밀이 아닌 채널 정보(worker.md §8.3): 요약 dl(채널 · 채널 ID)
      const who = view?.channelId
        ? html`<dl class="summary"><dt>${COPY.channelLabel}</dt><dd>${view.channelName ?? ""}</dd><dt>${COPY.channelIdLabel}</dt><dd><span class="mono num">${view.channelId}</span></dd></dl>`
        : html``;
      // 이유 한 문장(맨 앞) → 초대 줄(이유별) → 할 일 목록(하루 상한이면 기다리기 → 메일 한 번 → 다른 계정) → 자동 결정 고지 한 줄
      // → (초대로 들어왔으면) 다른 채널로 로그인했을 때의 순서 + [초대 취소] → 삭제 요청 확인 값(사이트 개편 3·5회차).
      // 메일 안내는 허가와 다시 검토를 한 번에 말한다. ?? null이 옛 DO(필드 없음)의 응답을 받는다(allowlist-open.md §4.3)
      const dd = COPY.doneDenied;
      const reason = view?.denyReason ?? null;
      const d = reason === "daily_limit" ? dd.dailyLimit : reason === "blocked" ? dd.blocked : null;
      const title = d?.title ?? dd.title;
      // 초대로 들어온 거부: 청구는 기록됐다. 무엇이 되면 편집자가 되는지는 거부 이유마다 다르다(하루 상한은 다음 날 자동 허가, 차단은 이어지지 않는다)
      const owner = view?.inviteOwnerName ?? null;
      const inviteLine = owner === null ? html`` : html`<p>${reason === "daily_limit" ? dd.inviteDaily(owner) : reason === "blocked" ? dd.inviteBlocked(owner) : dd.invite(owner)}</p>`;
      // 잘못된 계정으로 들어온 사람의 순서(초대 취소 → 네이버 로그아웃 → 새 초대 주소)와 그 첫 동작 [초대 취소]를 한 묶음으로 둔다.
      // 테두리 버튼(채움 아님, 위험 아님: 초대 기록만 지운다). 폼은 세션이 없어 F 쿠키와 같은 출처 검사가 증거다(106 (차) ②)
      const wrong =
        owner === null
          ? html``
          : html`<h2>${dd.wrongAccount.title}</h2><ol class="steps"><li>${dd.wrongAccount.cancel}</li><li>${dd.wrongAccount.logout}</li><li>${dd.wrongAccount.reopen}</li></ol><form class="actions" method="post" action="${CLAIM_CANCEL_PATH}"><button type="submit" class="btn btn-lg">${COPY.cancelInvite}</button></form>`;
      const todo = html`<h2>${dd.todoTitle}</h2><ul>${reason === "daily_limit" ? html`<li>${dd.dailyLimit.wait}</li>` : ""}<li>${dd.mail}</li>${owner === null ? html`<li>${dd.otherAccount}</li>` : ""}</ul>`;
      // 할 일 바로 아래 주 동작: 채널 이름·ID를 채운 허가 요청 메일(카드 아래 문의 줄보다 앞, 4회차)
      const md = COPY.mailDraft;
      const name = view?.channelName ?? null;
      const id = view?.channelId ?? null;
      const accessMail = mailDraftAction(md.accessButton, mailDraftHref(md.accessSubject, [[md.channelName, name], [COPY.channelIdLabel, id]]));
      // 자동화된 결정 고지(처리방침 #automated): 링크 글자는 목적지 절의 제목이다
      const auto = html`<p class="meta">${dd.auto} <a href="/privacy#automated">${COPY.privacyTitle}: ${dd.autoLink}</a></p>`;
      // 로그인이 거부된 채널은 ‘내 기기’를 열 수 없다: 삭제를 요청할 때 쓸 확인 값을 이 판에서 보인다. 옛 DO의 응답에는 없다
      const code = view?.eraseCode;
      const erase =
        code === undefined || code === null
          ? html``
          : html`<h2>${COPY.meDelete.title}</h2><p>${dd.erase}</p>${eraseCodeSummary(code)}${mailDraftAction(md.eraseButton, mailDraftHref(md.eraseSubject, [[md.channelName, name], [COPY.channelIdLabel, id], [COPY.meDelete.codeLabel, code.code]]))}`;
      return {
        title,
        head: statusTitle("circle-x", "danger", title),
        body: html`${who}<p>${d?.body ?? dd.body}</p>${inviteLine}${todo}${accessMail}${auto}${wrong}${erase}`,
        links: [NEXT.loginDenied],
      };
    }
    case "cancelled": {
      // 앱 흐름은 ‘앱으로 돌아가 …’가 첫 문장이다(ADR-0046). 웹 흐름은 [다시 로그인].
      // 흐름 종류를 모르면(흐름 만료 뒤 새로고침 등) 두 길을 함께 안내한다(사이트 개편 5회차 done-page-refresh-loses-context)
      const head = statusTitle("info", "muted", COPY.doneCancelled.title);
      const why = view?.termsDeclined === true ? COPY.termsPage.declined : COPY.doneCancelled.body;
      if (web) return { title: COPY.doneCancelled.title, head, body: html`<p>${why}</p>`, actions: RELOGIN, links: [] };
      if (view === null) return { title: COPY.doneCancelled.title, head, body: html`<p>${COPY.doneCancelled.body}</p><p>${COPY.unknownRetry.body}</p>`, actions: RELOGIN, links: [NEXT.appLogin] };
      return { title: COPY.doneCancelled.title, head, body: html`<p>${COPY.doneCancelled.body}</p><p>${COPY.appRetry.body}</p>`, links: [NEXT.appLogin] };
    }
    case "failed": {
      // 본문은 이유 → 다음 행동 순서다(ADR-0046). 카카오톡 안이면(웹 흐름) 그 안에서 다시 로그인해도 같은 실패가 되풀이되므로,
      // [다시 로그인] 대신 기본 브라우저에서 내 기기 주소를 여는 순서를 먼저 말한다(사이트 개편 5회차 kakao-failed-steps-conflict). 주소는 글자 그대로 보인다
      const head = statusTitle("circle-x", "danger", COPY.doneFailed.title);
      const kakao = entry.inApp === "kakao";
      const meUrl = `${new URL("/me", config.publicOrigin).href}`;
      const kakaoSteps = html`<p>${COPY.doneFailed.body}</p>${notice({ tone: "info", body: COPY.inAppHint, role: "none" })}<ol class="steps"><li>${COPY.inAppSteps.copy}<br><code class="selectable">${meUrl}</code></li><li>${COPY.inAppSteps.open}</li></ol>`;
      if (web) {
        return kakao
          ? { title: COPY.doneFailed.title, head, body: kakaoSteps, links: [NEXT.help] }
          : { title: COPY.doneFailed.title, head, body: html`<p>${COPY.doneFailed.webBody}</p>`, actions: RELOGIN, links: [NEXT.help] };
      }
      // 흐름 종류를 모르면 두 길을 함께 안내한다
      if (view === null) {
        const hint = kakao ? notice({ tone: "info", body: COPY.inAppHint, role: "none" }) : html``;
        return { title: COPY.doneFailed.title, head, body: html`<p>${COPY.doneFailed.body}</p><p>${COPY.unknownRetry.body}</p>${hint}`, actions: RELOGIN, links: [NEXT.appLogin, NEXT.report] };
      }
      const hint = kakao ? notice({ tone: "info", body: COPY.inAppHint, role: "none" }) : html``;
      return { title: COPY.doneFailed.title, head, body: html`<p>${COPY.doneFailed.body}</p><p>${COPY.appRetry.body}</p>${hint}`, links: [NEXT.appLogin, NEXT.report] };
    }
  }
}

/** 완료 페이지(S14). view(F 쿠키로 찾은 흐름)가 있으면 그 상태를, 없으면 쿼리의 r을 따른다. clearFlowCookie가 있으면 F를 지운다 */
export function donePage(config: Config, r: DoneR, view: DoneView | null, clearFlowCookie: string | null, entry: EntryContext): Response {
  const p = doneParts(config, r, view, entry);
  const failed = (view?.status ?? r) === "failed";
  return htmlPage(config, 200, p.title, statusCard({ head: p.head, body: p.body, ...(p.actions === undefined ? {} : { actions: p.actions }), links: p.links }), {
    shell: "status",
    nav: { kind: "auth" },
    // 실패는 200이어도 <title>에 오류 접두를 붙인다(web.md §6.1)
    error: failed,
    ...(clearFlowCookie === null ? {} : { headers: { "Set-Cookie": clearFlowCookie } }),
  });
}

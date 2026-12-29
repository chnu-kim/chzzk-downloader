// 관리 화면·차단 확인 페이지 렌더러(docs/design/worker.md §8.1, 구현 중 변경 38, docs/design/system/web.md §6.3·§7·§8).
// 순수 함수: 모든 출력은 HTML 태그드 템플릿을 거치고, 라우터·저장소·핸들러 파일을 값으로 가져오지 않는다(Node에서도 돈다, design-worker).
// 채널 이름·메모·기기 정보는 공격자가 정하는 문자열이다: 값으로만 넣어 이스케이프된다(저장 때 store가 제어·bidi 문자를 지운다).
import type { Config } from "../config";
import { ADMIN_LIST_MAX, AUTO_ALLOW_CAP_MAX } from "../core/auto-allow";
import { html, type SafeHtml } from "../core/html";
import type { AdminView } from "../store/types";
import { COPY } from "./copy";
import type { FlashKind } from "./flash";
import { auditLabel, deviceLabel, kst, shortSessionId } from "./format";
import { htmlPage, type Nav } from "./layout";
import { csrfInput, dataTable, disclosure, errorSummary, field, linkButton, postButton, type TableRow, when } from "./ui";

type Allow = AdminView["allowlist"][number];
type Denied = AdminView["denied"][number];
type Session = AdminView["sessions"][number];
type Audit = AdminView["audit"][number];
type Blocked = AdminView["blocked"][number];

/** 관리 화면이 읽는 것. 핸들러가 DO에서 읽어 채운다 */
export interface AdminModel {
  readonly view: AdminView;
  readonly admins: readonly string[];
  readonly csrf: string;
  readonly nav: Nav;
}

/** 허가 추가 폼의 채널 ID 입력 칸 id. 오류 요약의 링크가 이 id로 간다 */
export const ALLOW_CHANNEL_FIELD = "allow-channel-id";
const ALLOW_NOTE_FIELD = "allow-note";
/** 하루 상한 입력 칸 id. 오류 요약의 링크가 이 id로 간다 */
export const AUTO_CAP_FIELD = "auto-allow-cap";

export interface AdminOpts {
  /** 400이면 검증 오류를 다시 그린다. 오류와 flash는 함께 오지 않는다(오류가 있으면 flash를 그리지 않는다) */
  readonly status?: 400;
  readonly errors?: readonly { readonly fieldId: string; readonly message: string }[];
  /** 다시 채울 입력값 */
  readonly values?: { readonly channelId: string; readonly note: string };
  /** 하루 상한 입력 칸에 다시 채울 값(저장 오류 때) */
  readonly capValue?: string;
  readonly flash?: FlashKind | null;
  /** Set-Cookie(flash 지움 등) */
  readonly headers?: HeadersInit;
}

// 채널 ID 모양(32자리 소문자 hex). 관리 기록의 대상이 채널인지 세션 앞 6자인지 가른다(store를 값으로 가져오지 않는다)
const CHANNEL_ID_FORM = /^[0-9a-f]{32}$/;

/** 행 머리의 채널 이름. 모르면 차단 확인 페이지와 같은 말(‘—’는 화면 낭독기가 읽지 않거나 ‘대시’로 읽는다) */
const nameOr = (v: string | null): string => (v === null || v === "" ? COPY.nameUnknown : v);

/** 빈 칸: 화면은 ‘—’, 보조 기술에는 ‘없음’ */
const emptyCell = (): SafeHtml => html`<span aria-hidden="true">—</span><span class="sr-only">${COPY.none}</span>`;


/** 절 앵커(목차·요약 링크의 대상). 한 번 정한 id는 바꾸지 않는다(처리 결과 링크가 가리킨다) */
type SectionId = "denied" | "auto" | "allowed" | "blocked" | "sessions" | "audit" | "admins";

/** 이름 붙은 절의 여는 태그와 h2. 닫는 태그는 호출하는 쪽이 붙인다 */
const sectionOpen = (id: SectionId, title: string): SafeHtml => html`<section aria-labelledby="${id}"><h2 id="${id}">${title}</h2>`;

/** 가끔만 보는 절(관리 기록·관리자): 제목만 보이고 눌러서 연다. 앵커는 접힘 자신에 있다 */
const foldedSection = (id: SectionId, title: string, body: SafeHtml): SafeHtml => disclosure(html`<h2>${title}</h2>`, body, { id });

/** 첫 열 둘째 줄: 채널 ID(보조 정보, 고정폭 숫자, 넓은 화면에서는 한 줄) */
const idLine = (id: string): SafeHtml => html`<br><span class="meta"><span class="mono num id-line">${id}</span></span>`;

/** 표 caption: 이름은 절 h2와 같아 보조 기술에만 둔다. 시간대 안내는 요약 아래 한 번이다 */
const timed = (title: string): { caption: string; captionHidden: true } => ({ caption: title, captionHidden: true });

/** 행 이름을 품은 버튼 이름(같은 글자 버튼이 여럿이라 버튼 목록에서 구별되게, 보이는 글자를 앞에 둔다 WCAG 2.5.3) */
// 버튼 이름의 말줄임표(‘차단…’)는 접근 가능한 이름에서 뺀다: 문장부호를 읽는 설정에서 ‘줄임표 콜론’으로 들린다(4회차)
const rowA11y = (label: string, name: string | null, id: string): string => `${label.replace(/…$/, "")}: ‘${name ?? id}’`;

/** 채널 칸: 이름(모르면 그 이유) 한 줄 + 채널 ID 둘째 줄. 관리자·관리 기록·허가 표가 한 형식이다(사이트 개편 3회차) */
const channelCell = (id: string, name: string | null | undefined): SafeHtml => html`${nameOr(name ?? null)}${idLine(id)}`;

function adminsSection(admins: readonly string[], names: ReadonlyMap<string, string>): SafeHtml {
  const rows: TableRow[] = admins.map((id) => ({ head: channelCell(id, names.get(id)), cells: [] }));
  return foldedSection("admins", COPY.adminsTitle, html`<p>${COPY.adminsNote}</p>${dataTable({ id: "tbl-admins", caption: COPY.adminsTitle, captionHidden: true, head: [COPY.channelLabel], rows })}`);
}

function allowRow(a: Allow, admins: readonly string[], names: ReadonlyMap<string, string>): TableRow {
  // 관리자 채널은 서버 설정에서만 바꾼다: 글자만 둔다. 그 밖은 확인 페이지로 가는 링크 버튼(D54)
  const action = admins.includes(a.channelId)
    ? html`<span class="muted">${COPY.adminsTitle}</span>`
    : html`<div class="actions">${linkButton(`/admin/${a.channelId}/disallow`, COPY.disallow, { a11y: rowA11y(COPY.disallow, a.channelName, a.channelId) })}</div>`;
  // 자동 허가 행의 추가한 사람은 관리자 ID가 아니라 'auto'다(채널 ID 정규식과 겹치지 않는다, allowlist-open.md §3.7).
  // 관리자는 이름을 알면 이름으로, 모르면 ID를 한 줄로 줄여 둔다(전체 ID는 title. 32자 ID가 칸 안에서 끊기지 않게)
  const admin = names.get(a.addedBy);
  const how =
    a.addedBy === "auto"
      ? html`${COPY.autoTitle}`
      : admin === undefined
        ? html`${COPY.adminsTitle}<br><span class="meta"><span class="mono num id-clip" title="${a.addedBy}">${a.addedBy}</span></span>`
        : html`${COPY.adminsTitle}<br><span class="meta cell-who">${admin}</span>`;
  return {
    head: html`${nameOr(a.channelName)}${idLine(a.channelId)}`,
    cells: [a.note === null || a.note === "" ? emptyCell() : html`<span class="cell-note">${a.note}</span>`, how, when(a.addedAt), html`<span class="num">${a.activeSessions}</span>`],
    action,
  };
}

/** 추가 폼. 페이지의 유일한 채움 버튼이다 */
function addForm(csrf: string, o: AdminOpts): SafeHtml {
  const error = o.errors?.find((e) => e.fieldId === ALLOW_CHANNEL_FIELD)?.message;
  const channel = field({
    id: ALLOW_CHANNEL_FIELD,
    name: "channelId",
    label: COPY.channelIdLabel,
    help: COPY.channelIdHelp,
    mono: true,
    required: true,
    maxlength: 32,
    pattern: "[0-9a-f]{32}",
    title: COPY.badChannelId,
    autocomplete: "off",
    ...(o.values === undefined ? {} : { value: o.values.channelId }),
    ...(error === undefined ? {} : { error }),
  });
  const note = field({
    id: ALLOW_NOTE_FIELD,
    name: "note",
    label: COPY.noteLabel,
    maxlength: 64,
    autocomplete: "off",
    ...(o.values === undefined ? {} : { value: o.values.note }),
  });
  return html`<form method="post" action="/admin/allow">${csrfInput(csrf)}${channel}${note}<div class="actions"><button type="submit" class="btn btn-primary">${COPY.allow}</button></div></form>`;
}

/** 표가 최근 행만 보일 때 위에 적는 한 줄. 옛 DO의 응답(전체 수 없음)이면 적지 않는다 */
function totalLine(total: unknown, shown: number): SafeHtml {
  return typeof total === "number" && total > shown ? html`<p class="meta">${COPY.listTotal(total, ADMIN_LIST_MAX)}</p>` : html``;
}

function allowSection(rows: readonly Allow[], total: number, admins: readonly string[], names: ReadonlyMap<string, string>, csrf: string, o: AdminOpts): SafeHtml {
  const table =
    rows.length === 0
      ? html`<p>${COPY.allowEmpty}</p>`
      : dataTable({
          id: "tbl-allow",
          ...timed(COPY.allowTitle),
          // 채널 ID는 이름 아래 둘째 줄. 허가 방식은 자동 허가 또는 허가한 관리자(ID 둘째 줄)
          head: [COPY.colName, COPY.colNote, COPY.colAllowedHow, COPY.colAddedAt, COPY.colActive],
          // 수 열(활성 로그인 수)은 오른쪽 정렬·같은 폭 숫자(admin-allowed-table-wrapping)
          numCols: [3],
          actions: true,
          rows: rows.map((a) => allowRow(a, admins, names)),
        });
  return html`${sectionOpen("allowed", COPY.allowTitle)}${totalLine(total, rows.length)}${table}<h3>${COPY.addTitle}</h3>${addForm(csrf, o)}</section>`;
}

function deniedRow(d: Denied, csrf: string): TableRow {
  // 유효한 초대로 들어온 시도의 꼬리표(Badge가 아니라 .meta 글자). typeof가 옛 DO(필드 없음)의 응답을 받는다
  const tag = typeof d.invitedBy === "string" ? html`<br><span class="meta">${COPY.invitedBy(d.invitedBy)}</span>` : "";
  // 차단된 채널의 꼬리표. 옛 DO의 응답(필드 없음)에는 없다. 이미 차단된 행에는 [차단…]을 두지 않는다
  const blocked = d.blocked === true;
  const blockTag = blocked ? html`<br><span class="meta">${COPY.blockedTag}</span>` : "";
  const a11y = (label: string) => rowA11y(label, d.channelName, d.channelId);
  // 카드로 쌓이면 [허가] 한 줄 + [차단…]·[지우기] 두 칸(site.css .actions-split). [차단…]은 확인 판으로 가는 링크라 위험 톤이 아니다
  // (위험 톤은 되돌릴 수 없는 최종 버튼에만, D54·web.md §7.2. 구별은 자리·크기로 한다)
  const block = blocked ? "" : linkButton(`/admin/${d.channelId}/disallow`, COPY.disallow, { a11y: a11y(COPY.disallow) });
  return {
    head: html`${nameOr(d.channelName)}${idLine(d.channelId)}${tag}${blockTag}`,
    cells: [html`<span class="num">${d.attempts}</span>`, when(d.firstAt), when(d.lastAt)],
    action: html`<div class="actions actions-split">${postButton(`/admin/denied/${d.channelId}/allow`, csrf, COPY.allow, { a11y: a11y(COPY.allow) })}${block}${postButton(`/admin/denied/${d.channelId}/dismiss`, csrf, COPY.dismiss, { a11y: a11y(COPY.dismiss) })}</div>`,
  };
}

function deniedSection(rows: readonly Denied[], csrf: string): SafeHtml {
  const table =
    rows.length === 0
      ? html`<p>${COPY.deniedEmpty}</p>`
      : dataTable({
          id: "tbl-denied",
          ...timed(COPY.deniedTitle),
          head: [COPY.colName, COPY.colAttempts, COPY.colFirstAt, COPY.colLastAt],
          numCols: [0],
          actions: true,
          rows: rows.map((d) => deniedRow(d, csrf)),
        });
  return html`${sectionOpen("denied", COPY.deniedTitle)}${table}</section>`;
}

/** 자동 허가 절(allowlist-open.md §3.7): 오늘 센 수, 날짜 안내, 하루 상한 폼, 마지막으로 바꾼 관리자 */
function autoSection(auto: AdminView["autoAllow"] | undefined, csrf: string, o: AdminOpts, names: ReadonlyMap<string, string>): SafeHtml {
  // 옛 DO의 응답에는 없다: 절 전체를 그리지 않는다
  if (auto === undefined) return html``;
  const error = o.errors?.find((e) => e.fieldId === AUTO_CAP_FIELD)?.message;
  const cap = field({
    id: AUTO_CAP_FIELD,
    name: "cap",
    label: COPY.autoCapLabel(AUTO_ALLOW_CAP_MAX),
    help: COPY.autoOff,
    required: true,
    autocomplete: "off",
    number: { min: 0, max: AUTO_ALLOW_CAP_MAX },
    title: COPY.badCap(AUTO_ALLOW_CAP_MAX),
    value: o.capValue ?? String(auto.cap),
    ...(error === undefined ? {} : { error }),
  });
  const by = auto.capBy === null || auto.capAt === null ? "" : html`<p class="meta">${COPY.autoCapBy(names.get(auto.capBy) ?? auto.capBy, kst(auto.capAt))}</p>`;
  // 수치(본문, 굵게) 한 줄과 자정 안내(보조 글자) 한 줄을 나눈다: 한 문장처럼 이어 보이지 않게
  return html`${sectionOpen("auto", COPY.autoTitle)}<p class="stat">${COPY.autoToday(auto.today, auto.cap)}</p><p class="meta">${COPY.autoDayNote}</p><form class="form-inline" method="post" action="/admin/auto-allow">${csrfInput(csrf)}${cap}<div class="actions"><button type="submit" class="btn">${COPY.save}</button></div></form>${by}</section>`;
}

function blockedRow(b: Blocked, csrf: string, names: ReadonlyMap<string, string>): TableRow {
  return {
    head: html`${b.erased === true ? COPY.nameErased : nameOr(b.channelName)}${idLine(b.channelId)}`,
    cells: [channelCell(b.blockedBy, names.get(b.blockedBy)), when(b.blockedAt)],
    action: html`<div class="actions">${postButton("/admin/allow", csrf, COPY.allow, { fields: { channelId: b.channelId }, a11y: rowA11y(COPY.allow, b.channelName, b.channelId) })}</div>`,
  };
}

function blockedSection(rows: readonly Blocked[] | undefined, total: number, csrf: string, names: ReadonlyMap<string, string>): SafeHtml {
  // 옛 DO의 응답에는 없다: 절 전체를 그리지 않는다
  if (rows === undefined) return html``;
  const table =
    rows.length === 0
      ? html`<p>${COPY.blockedEmpty}</p>`
      : dataTable({
          id: "tbl-blocked",
          ...timed(COPY.blockedTitle),
          head: [COPY.colName, COPY.colBlockedBy, COPY.colBlockedAt],
          actions: true,
          rows: rows.map((b) => blockedRow(b, csrf, names)),
        });
  return html`${sectionOpen("blocked", COPY.blockedTitle)}${totalLine(total, rows.length)}${table}</section>`;
}

/**
 * 로그인 복구 횟수 열은 복구된 세션이 하나라도 있을 때만 그린다(모두 0이면 빈 열이 끊기 버튼 열의 머리처럼 읽힌다).
 * 기기 칸 둘째 줄에 이름표 ‘로그인 번호’와 세션 앞 6자를 보인다: 같은 채널·같은 기기·같은 분의 로그인도 버튼 이름이 갈리고,
 * 관리 기록의 로그인 끊기 대상과 대조할 수 있다(삭제 요청 확인 값과는 다른 값이다)
 */
function sessionRow(s: Session, csrf: string, recovered: boolean): TableRow {
  const device = deviceLabel(s.kind, s.client);
  const sid = shortSessionId(s.id);
  return {
    head: html`${nameOr(s.channelName)}${idLine(s.channelId)}`,
    cells: [html`${device}<br><span class="meta">${COPY.sessionNoLabel} <span class="mono">${sid}</span></span>`, when(s.createdAt), when(s.lastSeenAt), ...(recovered ? [html`<span class="num">${s.recovered}</span>`] : [])],
    action: html`<div class="actions">${postButton(`/admin/sessions/${s.id}/revoke`, csrf, COPY.revoke, { a11y: COPY.adminRevokeA11y(nameOr(s.channelName), device, sid) })}</div>`,
  };
}

function sessionsSection(rows: readonly Session[], csrf: string): SafeHtml {
  const recovered = rows.some((s) => s.recovered > 0);
  const table =
    rows.length === 0
      ? html`<p>${COPY.sessionsEmpty}</p>`
      : dataTable({
          id: "tbl-sessions",
          ...timed(COPY.colActive),
          head: [COPY.channelLabel, COPY.colDevice, COPY.colCreated, COPY.colLastSeen, ...(recovered ? [COPY.colRecovered] : [])],
          numCols: recovered ? [3] : [],
          actions: true,
          rows: rows.map((s) => sessionRow(s, csrf, recovered)),
        });
  return html`${sectionOpen("sessions", COPY.colActive)}${table}</section>`;
}

/** 감사 기록의 채널 ID → 이름(이 화면에 실린 허가·차단·거부·활성 로그인 행에서 안다). 모르면 ID만 */
function namesOf(v: AdminView): ReadonlyMap<string, string> {
  const m = new Map<string, string>();
  const note = (id: string, name: string | null) => {
    if (name !== null && name !== "" && !m.has(id)) m.set(id, name);
  };
  // 삭제 요청으로 이름을 지운 채널은 그 사실을 이름 자리에 쓴다(‘아직 로그인한 적 없음’이 아니다, 사이트 개편 5회차)
  for (const b of v.blocked ?? []) if (b.erased === true) m.set(b.channelId, COPY.nameErased);
  for (const a of v.allowlist) note(a.channelId, a.channelName);
  for (const b of v.blocked ?? []) note(b.channelId, b.channelName);
  for (const d of v.denied) note(d.channelId, d.channelName);
  for (const s of v.sessions) note(s.channelId, s.channelName);
  return m;
}

/**
 * 감사 기록 칸의 주체·대상: 채널이면 이름(모르면 그 이유) 한 줄 + ID 둘째 줄(허가 표와 같은 형식). 자동 처리(auto)는 글자 그대로,
 * 로그인 끊기의 대상(세션 앞 6자)은 이름표 ‘로그인 번호’와 함께
 */
function who(id: string | null, names: ReadonlyMap<string, string>): SafeHtml | string {
  if (id === null || id === "") return emptyCell();
  if (id === "auto") return COPY.autoTitle;
  if (CHANNEL_ID_FORM.test(id)) return channelCell(id, names.get(id));
  return html`${COPY.sessionNoLabel} <span class="mono">${id}</span>`;
}

function auditRow(a: Audit, names: ReadonlyMap<string, string>): TableRow {
  // 삭제 요청 처리는 차단과 따로 보인다: 이용자 본인이 지웠으면 ‘내 정보 지우기’, 관리자가 처리했으면 ‘삭제 요청 처리’(처리방침 제3조 관리 기록의 종류)
  const label = a.action === "disallow" && a.erase === true ? (a.actor === a.target ? COPY.meDelete.title : COPY.confirmDisallow.eraseSubmit) : auditLabel(a.action);
  return { head: when(a.at), cells: [who(a.actor, names), label, who(a.target, names)] };
}

function auditSection(rows: readonly Audit[], names: ReadonlyMap<string, string>): SafeHtml {
  const table =
    rows.length === 0
      ? html`<p>${COPY.auditEmpty}</p>`
      : dataTable({ id: "tbl-audit", ...timed(COPY.auditTitle), head: [COPY.colAt, COPY.colActor, COPY.colAction, COPY.colTarget], rows: rows.map((a) => auditRow(a, names)) });
  return foldedSection("audit", COPY.auditTitle, table);
}

/** 전체 수(옛 DO의 응답에 없으면 보인 행 수) */
const totalOf = (total: unknown, shown: number): number => (typeof total === "number" ? total : shown);

/**
 * 이 페이지에서(목차 겸 요약, spec-ia §7.5): 절 이름 + 수를 그 절로 가는 링크로. 숫자에 문맥이 붙는다(“거부된 시도 3”).
 * 자동 허가는 오늘 센 수 / 상한, 감사 기록·관리자는 이름만. 옛 DO의 응답(새 절 없음)이면 그 항목을 뺀다
 */
function pageToc(m: AdminModel): SafeHtml {
  const v = m.view;
  // [절, 이름, 수]
  const items: [SectionId, string, string][] = [
    ["denied", COPY.deniedTitle, String(v.denied.length)],
    ...(v.autoAllow === undefined ? [] : [["auto", COPY.autoTitle, COPY.autoCount(v.autoAllow.today, v.autoAllow.cap)] as [SectionId, string, string]]),
    ["allowed", COPY.allowTitle, String(totalOf(v.allowlistTotal, v.allowlist.length))],
    ...(v.blocked === undefined ? [] : [["blocked", COPY.blockedTitle, String(totalOf(v.blockedTotal, v.blocked.length))] as [SectionId, string, string]]),
    ["sessions", COPY.colActive, v.sessions.length >= ADMIN_LIST_MAX ? COPY.atLeast(ADMIN_LIST_MAX) : String(v.sessions.length)],
  ];
  return html`<nav aria-label="${COPY.tocTitle}"><ul class="stats">${items.map(([id, label, n]) => html`<li><a href="#${id}"><strong class="num">${n}</strong> <span>${label}</span></a></li>`)}</ul></nav><p class="meta">${COPY.adminTimeNote}</p>`;
}

/**
 * 관리 화면. 400이면 오류 요약이 main의 첫 자식이고(flash는 그리지 않는다) 입력값을 채워 둔다.
 * h1 → 이 페이지에서(목차 겸 요약) → 절 일곱을 할 일이 많은 순서로(spec-ia §7.5):
 * 거부된 시도 · 자동 허가 · 허가한 채널(추가 폼) · 차단한 채널 · 활성 로그인 · 감사 기록 · 관리자
 */
export function renderAdmin(config: Config, m: AdminModel, o: AdminOpts = {}): Response {
  const errors = o.errors ?? [];
  const summary = errors.length === 0 ? "" : errorSummary(errors);
  const names = namesOf(m.view);
  const body = html`${summary}<h1>${COPY.adminLink}</h1>${pageToc(m)}${deniedSection(m.view.denied, m.csrf)}${autoSection(m.view.autoAllow, m.csrf, o, names)}${allowSection(m.view.allowlist, m.view.allowlistTotal, m.admins, names, m.csrf, o)}${blockedSection(m.view.blocked, m.view.blockedTotal, m.csrf, names)}${sessionsSection(m.view.sessions, m.csrf)}${auditSection(m.view.audit, names)}${adminsSection(m.admins, names)}`;
  return htmlPage(config, o.status ?? 200, COPY.adminLink, body, {
    shell: "ui",
    nav: m.nav,
    // 머리글 ‘내 기기’ 구역 표시(aria-current="true")
    path: "/admin",
    flash: errors.length === 0 ? (o.flash ?? null) : null,
    ...(o.headers === undefined ? {} : { headers: o.headers }),
  });
}

/** 삭제 요청 처리판의 확인 값 입력 칸 id. 오류 요약의 링크가 이 id로 간다 */
export const ERASE_CODE_FIELD = "erase-code";

/**
 * 차단 확인 페이지(예전의 허가 빼기, D54, web.md §7.3, spec-ia S18): 질문 제목 → 대상 요약 → 차단하면 생기는 일 목록 →
 * [차단](위험 lg, 유일한 위험 버튼) → [취소](테두리 lg 링크, 관리 화면). DOM 순서는 설명 → 차단 → 취소다. 채움 버튼 없음, 폼은 최종 버튼의 것 하나.
 * 보통 판은 버튼 아래 따로 절(이용자의 삭제 요청일 때)에서 무엇이 다른지 설명하고 삭제 요청 처리판으로 가는 링크를 둔다(주 동작 옆 보조 동작처럼 보이지 않게, 사이트 개편 3회차).
 * 삭제 요청 처리판은 확인 값 입력 칸이 폼 안에 있고(필수), 값이 틀리면 400으로 오류 요약과 함께 다시 그린다
 */
export function renderDisallowConfirm(
  config: Config,
  m: {
    readonly channelId: string;
    readonly channelName: string | null;
    readonly activeSessions: number;
    readonly csrf: string;
    readonly nav: Nav;
    readonly erase?: boolean;
    /** 삭제 요청 처리판의 확인 값 오류(400) */
    readonly codeError?: boolean;
    readonly codeValue?: string;
  },
): Response {
  const c = COPY.confirmDisallow;
  const erase = m.erase === true;
  const title = erase ? c.eraseTitle : c.title;
  // 대상 요약은 이름–값 목록(휴대폰에서 열 머리가 잘리지 않는다, K7). 이름을 모르면(아직 로그인 전) 그 이유를 적는다
  const target = html`<h2 id="target">${erase ? c.eraseCaption : c.caption}</h2><dl class="summary"><dt>${COPY.colName}</dt><dd>${m.channelName ?? COPY.nameUnknown}</dd><dt>${COPY.channelIdLabel}</dt><dd><span class="mono num">${m.channelId}</span></dd><dt>${COPY.colActive}</dt><dd><span class="num">${m.activeSessions}</span></dd></dl>`;
  const sessions = m.activeSessions === 0 ? c.noSessions : c.sessions(m.activeSessions);
  // 끊길 기기가 없으면 ‘다시 로그인해야 한다’ 줄도 없다(앞 줄과 어긋난다)
  const effects = html`<h2>${erase ? c.eraseEffectsTitle : c.effectsTitle}</h2><ul><li>${sessions}</li><li>${c.delegations}</li>${erase ? html`<li>${c.eraseNames}</li>` : ""}<li>${erase ? c.eraseKept : c.kept}</li>${m.activeSessions === 0 ? "" : html`<li>${c.relogin}</li>`}</ul>`;
  const cancel = linkButton("/admin", COPY.cancel, { lg: true });
  if (!erase) {
    const button = postButton("/admin/disallow", m.csrf, COPY.audit.disallow, { tone: "danger", lg: true, fields: { channelId: m.channelId } });
    const other = html`<section class="status-aside" aria-labelledby="erase-option"><h2 id="erase-option">${c.eraseOptionTitle}</h2><p>${c.eraseOptionBody}</p><p><a href="/admin/${m.channelId}/disallow?erase=1">${c.eraseLink}</a></p></section>`;
    const body = html`<div class="status-card"><h1>${title}</h1>${target}${effects}<div class="actions">${button}${cancel}</div>${other}</div>`;
    return htmlPage(config, 200, title, body, { shell: "status", nav: m.nav, path: `/admin/${m.channelId}/disallow` });
  }
  const error = m.codeError === true ? c.badEraseCode : undefined;
  const code = field({
    id: ERASE_CODE_FIELD,
    name: "code",
    label: COPY.meDelete.codeLabel,
    help: c.eraseCodeHelp,
    mono: true,
    required: true,
    maxlength: 16,
    autocomplete: "off",
    ...(m.codeValue === undefined ? {} : { value: m.codeValue }),
    ...(error === undefined ? {} : { error }),
  });
  // 위험 버튼과 확인 값 칸이 한 폼이다(값 없이 누를 수 없다: required). 폼 하나에 버튼 하나
  const form = html`<form method="post" action="/admin/disallow">${csrfInput(m.csrf)}<input type="hidden" name="channelId" value="${m.channelId}"><input type="hidden" name="erase" value="1">${code}<div class="actions"><button type="submit" class="btn btn-lg tone-danger">${c.eraseSubmit}</button>${cancel}</div></form>`;
  const summary = error === undefined ? "" : errorSummary([{ fieldId: ERASE_CODE_FIELD, message: error }]);
  const body = html`${summary}<div class="status-card"><h1>${title}</h1>${target}${effects}${form}</div>`;
  return htmlPage(config, error === undefined ? 200 : 400, title, body, { shell: "status", nav: m.nav, path: `/admin/${m.channelId}/disallow` });
}

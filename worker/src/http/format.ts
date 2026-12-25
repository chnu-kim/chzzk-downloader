// 화면 표시 형식(docs/design/worker.md 구현 중 변경 38 (바), docs/design/system/content.md D49).
// 시각은 KST(UTC+9)의 12시간 표기 `2026. 10. 3. 오후 9:00`, 날짜만은 `2026. 10. 3.`(끝 마침표 포함)이다.
// 앱 format(`app/src/lib/format/date.ts`)과 같은 골든(design/format/date.json·datetime.json)을 vitest가 읽는다.
import type { AuditAction } from "../store/types";
import { COPY } from "./copy";

export const KST_OFFSET_MS = 9 * 3_600_000;

/** 벽시계 시각(시간대 없음). mo는 1~12 */
export interface Wall {
  readonly y: number;
  readonly mo: number;
  readonly d: number;
  readonly h: number;
  readonly mi: number;
}

/** epoch ms → KST 벽시계 */
export function kstWall(ms: number): Wall {
  const t = new Date(ms + KST_OFFSET_MS);
  return { y: t.getUTCFullYear(), mo: t.getUTCMonth() + 1, d: t.getUTCDate(), h: t.getUTCHours(), mi: t.getUTCMinutes() };
}

/** `2026. 10. 3.`(끝 마침표 포함) */
export function formatDate(w: Wall): string {
  return `${w.y}. ${w.mo}. ${w.d}.`;
}

/** `2026. 10. 3. 오후 9:00`(0시는 오전 12:00, 12시는 오후 12:00) */
export function formatDateTime(w: Wall): string {
  const ampm = w.h < 12 ? "오전" : "오후";
  return `${formatDate(w)} ${ampm} ${w.h % 12 || 12}:${String(w.mi).padStart(2, "0")}`;
}

/** 날짜와 시각을 두 덩어리로(표 칸에서 날짜·시각 사이에서만 줄이 바뀌게 한다). `kst`와 같은 글자다 */
export function kstParts(ms: number): { readonly date: string; readonly time: string } {
  const w = kstWall(ms);
  return { date: formatDate(w), time: formatDateTime(w).slice(formatDate(w).length + 1) };
}

/** 날짜와 시각 */
export function kst(ms: number): string {
  return formatDateTime(kstWall(ms));
}

/** 얼마 전(방금 · N분 전 · N시간 전 · N일 전). 앞의 셋은 앱 formatAgo와 같은 골든(design/format/ago.json)을 읽는다. 하루부터는 날수다 */
export function ago(at: number, now: number): string {
  const min = Math.floor((now - at) / 60_000);
  if (min < 1) return COPY.ago.now;
  if (min < 60) return COPY.ago.minutes(min);
  const h = Math.floor(min / 60);
  return h < 24 ? COPY.ago.hours(h) : COPY.ago.days(Math.floor(h / 24));
}

/** 날짜만 */
export function kstDate(ms: number): string {
  return formatDate(kstWall(ms));
}

// 앱이 보내는 client "app/{버전} {os}"의 운영체제 낱말 → 사람이 읽는 이름(crates/shell auth base.rs). 모르는 낱말은 그대로 둔다
const OS_NAMES: Readonly<Record<string, string>> = { macos: "macOS", windows: "Windows", linux: "Linux" };
const APP_CLIENT = /^app\/[0-9A-Za-z.+-]{1,32} ([a-z0-9_-]{1,32})$/;

/**
 * 사람이 읽는 기기 이름(spec-ia §7.3): 앱은 "앱 · Windows", 웹 세션은 브라우저 정보를 받지 않아 "웹 브라우저".
 * client의 버전은 로그인할 때 값이라 앱을 업데이트해도 그대로다. 지금 버전으로 읽히므로 보이지 않는다(worker.md 구현 중 변경 129).
 * 모양이 다른 client(옛 앱·손으로 만든 값)는 종류 이름 + 원문이다. 값은 화면에서 이스케이프된다
 */
/** 세션 표시용 짧은 ID(로그인 번호): 관리 기록의 로그인 끊기 대상과 같은 앞 6자. 삭제 요청 확인 값과는 무관하다(사이트 개편 3회차). /me와 관리 화면이 함께 쓴다(4회차) */
export const shortSessionId = (id: string): string => id.slice(0, 6);

export function deviceLabel(kind: "app" | "web", client: string | null): string {
  if (kind === "web") return COPY.webDevice;
  const m = client === null ? null : APP_CLIENT.exec(client);
  if (m === null) return client === null ? COPY.kindApp : `${COPY.kindApp} · ${client}`;
  const [, os = ""] = m;
  return COPY.appDevice(OS_NAMES[os] ?? os);
}

export function auditLabel(a: AuditAction): string {
  return COPY.audit[a];
}

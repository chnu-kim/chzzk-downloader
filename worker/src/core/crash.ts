// 크래시 보고 본문 검사와 상수(UI 개편 F2-M1, 결정 DC-F2.2·F2.3·F2.7·F2.8·F2.9, worker.md 구현 중 변경 122).
//
// 앱이 동의한 크래시 보고만 POST /api/crash로 보낸다. 본문은 허용 목록 필드만 담은 JSON 객체 하나이고 키 집합이 정확히 같아야 한다
// (모르는 키·빠진 키는 거부). 값마다 모양을 정규식·닫힌 집합으로 본다: 경로·시각·설치 ID·세션·채널·자유 문장이 들어올 자리가 없다.
// 저장 열 이름도 여기서 고정한다(열 이름 고정 목록 비교 테스트의 원천).

/** 본문 상한(바이트). 넘으면 413 */
export const CRASH_BODY_MAX = 4096;
/** 서버 보유 기간(일). 받은 날(UTC)부터 이 일수가 지나면 청소가 지운다. 처리방침 생성물의 기간도 이 값이다(F2-M2) */
export const CRASH_KEEP_DAYS = 30;
/** 표 전체 행 상한. 넘으면 오래된 행부터 지운다 */
export const CRASH_ROW_CAP = 5000;
/** 하루(UTC) 전체 수신 상한 = 그날 받은 행 수 */
export const CRASH_DAILY_MAX = 500;
/** 세션당 하루 상한. DO 메모리 계수(최선 노력: DO가 쫓겨나거나 LRU에서 밀려나면 처음부터 센다) */
export const CRASH_SESSION_DAILY_MAX = 5;
/** 세션 계수 LRU 크기 */
export const CRASH_SESSION_KEYS_MAX = 1024;
/** 보고 형식 판(앱 직렬화 함수의 판). 아는 판만 받는다 */
export const CRASH_FORMATS: readonly number[] = [1];

export const CRASH_OS = ["windows", "macos", "linux"] as const;
export const CRASH_KINDS = ["panic", "unknown"] as const;

/** 저장 표 crash_report의 열(이 순서 그대로). 기기 식별자·세션·채널·IP·클라이언트 시각 열은 없다(DC-F2.8) */
export const CRASH_COLUMNS = ["id", "day", "format", "app_version", "os", "os_version", "arch", "kind", "location"] as const;

/** 본문 키(이 집합과 정확히 같아야 한다) */
export const CRASH_BODY_KEYS = ["format", "appVersion", "os", "osVersion", "arch", "kind", "location"] as const;

export type CrashOs = (typeof CRASH_OS)[number];
export type CrashKind = (typeof CRASH_KINDS)[number];

export interface CrashReport {
  readonly format: number;
  readonly appVersion: string;
  readonly os: CrashOs;
  /** 앞쪽 숫자·점만(못 맞추면 "unknown") */
  readonly osVersion: string;
  readonly arch: string;
  readonly kind: CrashKind;
  /** 작업 공간 상대 위치 `crates/…:줄`·`app/src-tauri/…:줄`, 밖이면 "external", 모르면 null */
  readonly location: string | null;
}

/** 저장된 행 하나(관리자 조회 응답). day는 받은 날 UTC "YYYY-MM-DD" */
export interface CrashRow extends CrashReport {
  readonly day: string;
}

const APP_VERSION = /^(0|[1-9][0-9]{0,5})\.(0|[1-9][0-9]{0,5})\.(0|[1-9][0-9]{0,5})(-[0-9A-Za-z-]{1,20}(\.[0-9A-Za-z-]{1,20}){0,3})?$/;
const OS_VERSION = /^(unknown|[0-9]{1,9}(\.[0-9]{1,9}){0,3})$/;
const ARCH = /^[a-z0-9_]{1,16}$/;
// 작업 공간 접두사 둘 아래의 .rs 파일과 줄 번호. 마디는 영숫자·_·-·. 로 시작하지 않는 이름(..·빈 마디 불가)
const SEG = "[A-Za-z0-9_-][A-Za-z0-9_.-]{0,63}";
const LOCATION = new RegExp(`^(external|(crates|app/src-tauri)(/${SEG}){1,12}\\.rs:[1-9][0-9]{0,6})$`);
const LOCATION_MAX = 200;

const isOneOf = <T extends string>(set: readonly T[], v: unknown): v is T => typeof v === "string" && (set as readonly string[]).includes(v);

/**
 * JSON.parse 결과 → 보고(허용 목록 밖이면 null). 키 집합이 정확히 같아야 하고 값마다 모양을 본다.
 * location은 패닉 위치를 모르는 경우(kind unknown 포함) null이다. ".." 마디는 SEG가 막는다(첫 글자가 . 일 수 없다)
 */
export function parseCrashReport(v: unknown): CrashReport | null {
  if (v === null || typeof v !== "object" || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  const keys = Object.keys(o);
  if (keys.length !== CRASH_BODY_KEYS.length || !CRASH_BODY_KEYS.every((k) => Object.hasOwn(o, k))) return null;
  const { format, appVersion, os, osVersion, arch, kind, location } = o;
  if (typeof format !== "number" || !CRASH_FORMATS.includes(format)) return null;
  if (typeof appVersion !== "string" || !APP_VERSION.test(appVersion)) return null;
  if (!isOneOf(CRASH_OS, os)) return null;
  if (typeof osVersion !== "string" || !OS_VERSION.test(osVersion)) return null;
  if (typeof arch !== "string" || !ARCH.test(arch)) return null;
  if (!isOneOf(CRASH_KINDS, kind)) return null;
  if (location !== null && (typeof location !== "string" || location.length > LOCATION_MAX || !LOCATION.test(location))) return null;
  return { format, appVersion, os, osVersion, arch, kind, location };
}

const DAY_MS = 86_400_000;

/** epoch ms → UTC 일 번호(1970-01-01 = 0) */
export const utcDay = (ms: number): number => Math.floor(ms / DAY_MS);

/** UTC 일 번호 → "YYYY-MM-DD" */
export const dayString = (day: number): string => new Date(day * DAY_MS).toISOString().slice(0, 10);

/** 받은 날이 day인 행이 지워지는 시각(epoch ms): 그날 0시(UTC) + 보유 일수 */
export const crashExpiresAt = (day: number): number => (day + CRASH_KEEP_DAYS) * DAY_MS;

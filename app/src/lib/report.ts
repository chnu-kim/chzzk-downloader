// 보고 글(§9 "문제 보고용 정보 복사")은 이 파일의 빌더 하나가 만든다(DC-F1.12·DC-F3.9, content.md §15.4).
// 줄 순서: `kind` → `app`·`os`·`webview` → 종류별 줄 → `time`. 비밀 값은 들어가지 않는다
// (AppError.message는 코어 불변식상 비밀이 없다). 오류 보고에는 경로가 들어갈 수 있어 복사 때 토스트로 알린다.
import type { AppError, AppInfo } from './bindings';
import { t } from './copy/ko';
import { toasts } from './stores/toast.svelte';

/** 보고 줄의 필드 이름은 전부 영문이고 모르는 값은 `unknown`이다(개발자가 읽는 글이라 deck이 아니다, content.md §15.4) */
const UNKNOWN = 'unknown';

/**
 * 모든 보고 첫 줄 `kind: <값>`의 값 집합(DC-F3.9). 값은 이 목록 하나에서만 온다.
 * 크래시 보고의 값은 F1-M3이 더한다(크래시 종류 필드 이름은 `kind`가 아니다).
 */
export const REPORT_KINDS = ['error', 'about'] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];

/** 모든 보고가 함께 쓰는 환경 줄: 앱·코어 버전, OS 종류·버전·CPU 구조, 웹뷰 버전 */
function envLines(info: AppInfo | null): string[] {
  // 앱 정보가 없으면(AppInfo = null) 세 줄 모두 `unknown`이고 줄 수는 같다
  return [
    `app: ${info ? `${info.version} (core ${info.coreVersion})` : UNKNOWN}`,
    `os: ${info ? `${info.platform} ${info.osVersion ?? UNKNOWN} (${info.arch})` : UNKNOWN}`,
    `webview: ${info?.webviewVersion ?? UNKNOWN}`,
  ];
}

/** 단일 빌더: 종류별 줄(`body`)을 정해진 순서 자리에 끼운다 */
function buildReport(kind: ReportKind, info: AppInfo | null, body: readonly string[], now: Date): string {
  return [`kind: ${kind}`, ...envLines(info), ...body, `time: ${now.toISOString()}`].join('\n');
}

/** 오류 "자세히"의 보고: 종류별 줄은 `code`·`status`(http일 때만)·`stage`·`message` */
export function buildErrorReport(err: AppError, info: AppInfo | null, now = new Date()): string {
  const status = err.payload?.type === 'http' ? String(err.payload.status) : null;
  const body = [`code: ${err.code}`, ...(status ? [`status: ${status}`] : []), `stage: ${err.stage ?? '-'}`, `message: ${err.message}`];
  return buildReport('error', info, body, now);
}

export function reportHasPath(err: AppError): boolean {
  return err.payload?.type === 'path' || /[\\/]/.test(err.message);
}

/**
 * 사용자 제스처(버튼 클릭) 안에서 부른다. 복사가 끝나면 토스트는 한 장이다: 경로가 들어 있으면 `toast.reportHasPath`가
 * `toast.copied`를 대신한다(한 사건 한 토스트: 둘을 잇달아 올리면 경고가 바로 대체된다, patterns.md §1.1-1).
 */
export async function copyReport(err: AppError, info: AppInfo | null): Promise<void> {
  try {
    await navigator.clipboard.writeText(buildErrorReport(err, info));
  } catch {
    toasts.push(t('toast.copyFailed'), 'danger');
    return;
  }
  if (reportHasPath(err)) toasts.push(t('toast.reportHasPath'), 'info');
  else toasts.push(t('action.copied'), 'copied');
}

/**
 * 설정 > 정보의 "문제 보고용 정보 복사"(`kind: about`): 지금은 환경 줄과 시각만. 진단 본문(허용 목록)은 F3-M3이 더한다.
 * 경로는 넣지 않는다(사용자 이름이 들어갈 수 있다).
 */
export function buildAboutReport(info: AppInfo | null, now = new Date()): string {
  return buildReport('about', info, [], now);
}

export async function copyAboutReport(info: AppInfo | null): Promise<void> {
  try {
    await navigator.clipboard.writeText(buildAboutReport(info));
    toasts.push(t('action.copied'), 'copied');
  } catch {
    toasts.push(t('toast.copyFailed'), 'danger');
  }
}

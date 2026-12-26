// 오류 L2 도움말 링크(patterns.md §10.1, app.md 구현 중 변경 84): 웹 도움말의 그 주제(`/help#<id>`)를 기본 브라우저로 연다.
import * as api from './api';
import type { AppError, AppInfo } from './bindings';
import type { NoticeAction, NoticeHelp } from './components/ui/vocab';
import type { CopiedLabel } from './copyFeedback.svelte';
import { actionLabel, errorCopy, helpLinkLabel, toAppError, type ErrorCopy, type LinkedHelpId } from './copy/errors';
import { copyReport } from './report';
import { toasts } from './stores/toast.svelte';

/** 그 주제의 웹 도움말을 연다. 실패는 토스트 한 줄(대화상자 밖 웹 링크 실패와 같은 처리. 대화상자 안이면 인라인, patterns.md §1.2) */
export function openHelp(id: LinkedHelpId): Promise<void> {
  return api
    .openWebPage('help', id)
    .catch((e: unknown) => {
      toasts.push(errorCopy(toAppError(e), { place: 'other' }).title, 'danger');
    });
}

/** Notice `help` 값. 주제가 없으면 `undefined`(링크를 그리지 않는다) */
export function noticeHelp(id: LinkedHelpId | null): NoticeHelp | undefined {
  return id == null ? undefined : { label: helpLinkLabel(id), onclick: () => void openHelp(id) };
}

/**
 * 동작 줄이 따로 없는 설정 오류 Notice(쿠키 저장·옛 설정 가져오기·파일 이름 규칙 저장)의 L0 동작.
 * 관리자에게 보내라는 갈래(UI 개편 DC-27)의 [문제 보고용 정보 복사] 하나만 그린다: 그 밖의 동작(다시 시도 등)은 같은 자리의 단추가 이미 맡는다.
 * 성공 피드백은 누른 단추의 라벨 전환이다(DC-16, 토스트 없음). M12 리뷰 D2
 */
export function reportActions(copy: ErrorCopy | null, err: AppError | null, info: AppInfo | null, copied: CopiedLabel): NoticeAction[] {
  if (!copy || !err || !copy.actions.includes('copyReport')) return [];
  return [
    {
      id: 'copyReport',
      label: actionLabel('copyReport'),
      copied: copied.on,
      onclick: () => void copyReport(err, info).then((ok) => ok && copied.flash()),
    },
  ];
}

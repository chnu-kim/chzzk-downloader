// 미리보기 게이트 거부 Notice의 동작(DC-35 35-R1): `errorCopy(...).actions`에서 [닫기]만 빼고 모두 그린다.
// 카드(WatchPanel)와 구간 편집 화면(RangeEditor)이 같은 표를 쓴다. 게이트 코드는 notLoggedIn·notOwnContent·ownershipUnknown이다
// (watchSession GATE_CODES): [로그인] = 로그인 시작, [다시 불러오기](recheck) = 소유권 재확인(실패 글은 단추 바로 뒤),
// [다시 시도](retry) = 미리보기를 다시 연다
import { actionLabel, recheckStatus, type ErrorCopy } from '../../copy/errors';
import { auth } from '../../stores/auth.svelte';
import { resolver } from '../../stores/resolve.svelte';
import type { NoticeAction } from '../ui/vocab';

export function gateActions(copy: ErrorCopy, retry: () => void): NoticeAction[] {
  return copy.actions
    .filter((a) => a !== 'close')
    .map((a): NoticeAction => {
      if (a === 'recheck')
        return { id: a, label: actionLabel(a), loading: resolver.rechecking, status: recheckStatus(resolver.recheckFailure), onclick: () => void resolver.recheck() };
      if (a === 'login') return { id: a, label: actionLabel(a), onclick: () => void auth.login() };
      return { id: a, label: actionLabel(a), onclick: retry };
    });
}

// 미리보기 게이트 거부 Notice의 동작(DC-35 35-R1): `errorCopy(...).actions`에서 [닫기]만 빼고 모두 그린다.
// 카드(WatchPanel)와 구간 편집 화면(RangeEditor)이 같은 표를 쓴다. 게이트 코드는 notLoggedIn·notOwnContent·ownershipUnknown이다
// (watchSession GATE_CODES): [로그인] = 로그인 시작, [다시 불러오기](recheck) = 소유권 재확인(실패 글은 단추 바로 뒤),
// 그 밖(retry·reresolve) = 미리보기를 다시 연다. 재확인의 판정이 같으면 카드가 그대로라 알림도 그대로 남으므로 미리보기를 다시 연다
// (게이트가 다시 판정한다. 아무 반응 없이 끝나지 않게, 리뷰 M3 D8)
import { actionLabel, recheckStatus, type ErrorCopy } from '../../copy/errors';
import { auth } from '../../stores/auth.svelte';
import { resolver, type ResolveStore } from '../../stores/resolve.svelte';
import type { NoticeAction } from '../ui/vocab';

export function gateActions(copy: ErrorCopy, retry: () => void, store: ResolveStore = resolver): NoticeAction[] {
  return copy.actions
    .filter((a) => a !== 'close')
    .map((a): NoticeAction => {
      if (a === 'recheck')
        return { id: a, label: actionLabel(a), loading: store.rechecking, status: recheckStatus(store.recheckFailure), onclick: () => void store.recheck().then((r) => r === 'same' && retry()) };
      if (a === 'login') return { id: a, label: actionLabel(a), onclick: () => void auth.login() };
      return { id: a, label: actionLabel(a), onclick: retry };
    });
}

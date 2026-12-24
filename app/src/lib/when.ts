// 시각 표시의 입구(content.md §7 D49). 사용자 시간대를 분 단위 오프셋으로 받아 `format/date.ts`의 순수 함수를 부른다.
// 화면 컴포넌트·스토어·e2e spec이 같은 함수로 기대값을 만든다. `Intl`·지역 시간 서식을 쓰지 않는다.
import { formatMonthDay, formatWhen, wallOf } from './format/date';
import { LOCAL_OFFSET_RESEND_MS } from './timing';

/** 지금 실행 환경의 시간대 오프셋(분, UTC 기준 +). 한국은 540 */
export function localOffsetMin(): number {
  return -new Date().getTimezoneOffset();
}

/**
 * 현지 오프셋(분)을 셸에 보낸다(f7 DC-F7.10): 시작 때 한 번, `visibilitychange`마다, `LOCAL_OFFSET_RESEND_MS`마다.
 * 셸은 이 값으로 시간대별 속도 제한을 판정하고, 아직 못 받았으면 시간대를 꺼짐으로 본다. 서머타임이 바뀌면 다음 전송이
 * 새 오프셋을 싣는다. 보내기 실패는 무시한다(셸은 앞 값을 쓴다). 돌려준 함수가 타이머·리스너를 푼다.
 */
export function syncLocalOffset(
  send: (minutes: number) => Promise<unknown>,
  offset: () => number = localOffsetMin,
  doc: Document = document,
): () => void {
  const push = () => {
    send(offset()).catch(() => {});
  };
  push();
  const timer = setInterval(push, LOCAL_OFFSET_RESEND_MS);
  doc.addEventListener('visibilitychange', push);
  return () => {
    clearInterval(timer);
    doc.removeEventListener('visibilitychange', push);
  };
}

/** unix 초 시각을 최근 표기로: 올해는 `10월 3일 오후 9:00`, 어제, `N분 전` 등. `nowMs`는 Date.now() 값 */
export function whenText(unixSecs: number, nowMs: number, offsetMin: number = localOffsetMin()): string {
  return formatWhen(wallOf(unixSecs, offsetMin), wallOf(Math.floor(nowMs / 1000), offsetMin));
}

/** unix 초 시각을 날짜만: 같은 해는 `10월 23일`, 다른 해는 `2027년 1월 2일`(편집자 행·초대 기한) */
export function dayText(unixSecs: number, nowMs: number, offsetMin: number = localOffsetMin()): string {
  return formatMonthDay(wallOf(unixSecs, offsetMin), wallOf(Math.floor(nowMs / 1000), offsetMin));
}

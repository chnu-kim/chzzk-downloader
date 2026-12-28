// 아래 막대에 보일 작업 고르기(계약 00 §1.3, 레인 H). 순수 함수. 지금은 자리만 있다.
import type { JobDto, JobId } from '../bindings';

/** `held`: 포인터나 초점이 막대 안이라 바꾸지 않는다 */
export function pickBarJob(_jobs: readonly JobDto[], _currentId: JobId | null, _held: boolean): JobId | null {
  return null;
}

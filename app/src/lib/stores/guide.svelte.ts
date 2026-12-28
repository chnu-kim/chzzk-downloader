// 처음 안내와 둘러보기(계약 50 §5.2, 레인 G). 지금은 자리만 있다.
import type { GuideStep } from '../guide/steps';

export class GuideStore {
  /** 지금 보일 첫 카드. 처음 설치했는가, 앞 버전에서 올라왔는가 */
  card: 'installed' | 'updated' | null = $state(null);
  step: GuideStep | null = $state(null);
  /** 닉네임 단추 옆 말풍선 */
  hint = $state(false);

  start(): void {}
  /** 지금 단계를 넘긴다 */
  skip(): void {}
  stop(): void {}
  closeCard(): void {}
  /** 설정의 [둘러보기]·카드의 [둘러보기] */
  openTour(): void {}
  closeHint(): void {}
}

export const guide = new GuideStore();

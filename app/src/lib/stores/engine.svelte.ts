// 웹뷰 엔진 미달 경고(platform.md §5·§15). 프로브(`lib/probe.ts`)가 하나라도 false면 `old`가 true다.
// 앱을 막지 않는다: 배너 하나(닫을 수 있음, 이번 실행만)로 알린다.
// 모자란 기능 이름(`missing`)은 진단 보고(설정 › 정보, DC-F3.1)가 읽는다.
import type { EngineProbe } from '../bindings';

class EngineStore {
  /** 프로브가 하나라도 false였다 */
  old = $state(false);
  /** 모자란 기능 이름(프로브 키). 프로브 전이면 null(보고에는 `unknown`) */
  missing: (keyof EngineProbe)[] | null = $state(null);
  /** 배너를 이번 실행 동안 닫았다 */
  dismissed = $state(false);

  get showBanner(): boolean {
    return this.old && !this.dismissed;
  }

  dismiss() {
    this.dismissed = true;
  }
}

export const engine = new EngineStore();

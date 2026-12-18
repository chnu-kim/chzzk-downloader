// 비정상 종료 안내(f1 B6·설정 › 정보 흔적 줄, DC-F1.4·F1.5). 기록은 `AppInfo.crashNotice`(사양 보충 S-1)로만 받는다.
// B6는 확인하지 않은 기록이 있을 때 후보이고, [×]는 셸에 확인 표시를 쓴다(재시작해도 다시 안 보임, AF-04).
// 쓰기에 실패해도 이번 실행 동안은 숨긴다(다음 실행에 다시 보이는 쪽이 정보를 잃지 않는다, 사양 보충 S-2).
import * as api from '../api';
import type { CrashNoticeDto } from '../bindings';
import { settings } from './settings.svelte';

class CrashStore {
  /** 이번 실행에서 [×]를 눌렀다 */
  dismissed = $state(false);

  /** 남아 있는 기록(확인과 무관, 7일). 없으면 null — 흔적 줄·보고 크래시 줄이 읽는다 */
  get notice(): CrashNoticeDto | null {
    return settings.info?.crashNotice ?? null;
  }

  /** B6 후보(순위·로그인 화면은 `AppBanners`가 본다) */
  get showBanner(): boolean {
    const n = this.notice;
    return n !== null && !n.acknowledged && !this.dismissed;
  }

  /** B6 [×]. 곧바로 숨기고 확인 표시를 쓴다. 실패는 알리지 않는다(다음 실행에 다시 보인다) */
  async acknowledge(): Promise<void> {
    this.dismissed = true;
    try {
      await api.acknowledgeCrash();
    } catch {
      // 사양 보충 S-2: 이번 실행만 숨김
    }
  }
}

export const crash = new CrashStore();

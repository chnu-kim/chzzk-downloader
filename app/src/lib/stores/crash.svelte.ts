// 비정상 종료 안내(f1 B6·설정 › 정보 흔적 줄, DC-F1.4·F1.5). 기록은 `AppInfo.crashNotice`(사양 보충 S-1)로만 받는다.
// B6는 확인하지 않은 기록이 있을 때 후보이고, [×]는 셸에 확인 표시를 쓴다(재시작해도 다시 안 보임, AF-04).
// 쓰기에 실패해도 이번 실행 동안은 숨긴다(다음 실행에 다시 보이는 쪽이 정보를 잃지 않는다, 사양 보충 S-2).
import * as api from '../api';
import type { CrashNoticeDto } from '../bindings';
import { settings } from './settings.svelte';

/**
 * B6 본문 갈래(C-f1-2): 문장이 이 기록의 송신 사실과 맞게 고른다(앱 설계 구현 중 변경 404, 403 ④를 고침).
 * 참 = (나) "보내요": 이미 보냈거나(`sent`), 자동 보내기가 켜져 있고 셸이 이 기록을 자동 규칙으로 보내는 동안(`autoEligible`).
 * 거짓 = (가) "보내지 않았어요": 안 보냄·건별 실패·실패 상한·Worker 없는 빌드·자동 꺼짐.
 */
export function crashBodyAuto(notice: Pick<CrashNoticeDto, 'send' | 'autoEligible'>, crashReportAuto: boolean): boolean {
  return notice.send === 'sent' || (crashReportAuto && notice.autoEligible);
}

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

  /** B6 본문이 (나)인가(`crashBodyAuto`). 기록이 없으면 거짓 */
  get bodyAuto(): boolean {
    const n = this.notice;
    return n !== null && crashBodyAuto(n, settings.info?.crashReportAuto ?? false);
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

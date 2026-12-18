// 지금 보이는 배너 하나(UI 개편 DC-04 ②, patterns.md §1.4). 판정은 순수 함수 `pickBanner`(lib/banners.ts)이고 여기서는 store 값을 모은다.
// AppBanners가 그리고, 설정 › 계정 행이 "오프라인 배너가 보이는가"로 글을 고른다(DC-04 ④: 보이는 유예 끝 시각은 화면에 하나).
import { pickBanner, type BannerKind } from '../banners';
import { auth } from './auth.svelte';
import { crash } from './crash.svelte';
import { engine } from './engine.svelte';
import { jobs } from './jobs.svelte';
import { settings } from './settings.svelte';
import { update } from './update.svelte';

class BannerStore {
  /**
   * 오프라인 배너를 닫은 그 오프라인의 시작 시각(`offline.since`). 오프라인 한 번에 한 번(DC-04 ③): 온라인이 되었다가 다시
   * 오프라인이 되면 시작 시각이 달라 새로 뜬다. 앱을 다시 켜면(메모리) 다시 뜬다
   */
  #offlineDismissed: number | null = $state(null);

  /** 오프라인(유예 중)이고 이번 오프라인에서 닫지 않았다 */
  get offlineOpen(): boolean {
    const o = auth.status?.offline;
    return o != null && this.#offlineDismissed !== o.since;
  }

  which: BannerKind | null = $derived(
    pickBanner({
      settingsError: settings.saveError !== null,
      updateFailure: update.failure !== null,
      // 설치 요청 중(`pending`, 첫 진행 이벤트·결과 전)도 B4 진행 자리다: [다시 시도] 뒤 B1·엔진 배너로 갈아타 누른 버튼을 잃지 않게(app.md 129).
      updateBusy: update.busy || update.pending,
      offline: this.offlineOpen,
      engineOld: engine.showBanner,
      interrupted: jobs.showInterruptedBanner,
      crash: crash.showBanner,
      updateAvailable: update.showBanner,
    }),
  );

  /** 오프라인 배너가 지금 보인다(닫았거나 더 높은 배너가 자리를 차지하면 거짓) */
  get offlineShown(): boolean {
    return this.which === 'offline';
  }

  /** 오프라인 배너 [✕]: 이번 오프라인 동안 */
  dismissOffline(): void {
    this.#offlineDismissed = auth.status?.offline?.since ?? null;
  }

  /** 테스트용 */
  reset(): void {
    this.#offlineDismissed = null;
  }
}

export const banners = new BannerStore();

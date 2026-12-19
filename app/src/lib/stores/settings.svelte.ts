// 설정과 앱 정보(§10 SettingsStore). 즉시 저장 방식이다(§8.7). 쿠키 값은 Rust로 보내기만 하고 다시 받지 않는다.
//
// 오류는 두 갈래다. 설정 파일을 쓰지 못한 것(`settings`)은 B2 배너(`saveError`)로 띄우고 [다시 시도]가
// 마지막 패치를 다시 보낸다. 그 밖(잘못된 입력 등)은 부른 쪽이 그 자리에 보이도록 돌려준다.
import * as api from '../api';
import { applyAppearance } from '../appearance';
import type { AppError, AppInfo, LegacyImportDto, SettingsDto, SettingsPatch } from '../bindings';
import { platform } from './platform.svelte';

export class SettingsStore {
  dto: SettingsDto | null = $state(null);
  info: AppInfo | null = $state(null);
  /** B2: 설정 파일을 쓰지 못했다(`code === 'settings'`) */
  saveError: AppError | null = $state(null);
  /** 저장이 실패할 때 올린다. 컨트롤을 저장된 값으로 되돌리는 `{#key}`에 쓴다 */
  revision = $state(0);
  /** 마지막 가져오기의 경고(평문 쿠키 등). 사라지면 안 되므로 토스트가 아니라 설정 화면에 남긴다(§7.2) */
  legacyWarnings: string[] = $state([]);
  /** 첫 실행 가져오기 후보(D3)를 이번 실행에서 처리했는가(가져오기·나중에) */
  legacyPromptDone = $state(false);
  /** 마지막 `load`가 설정을 읽지 못하고 끝났다(불러오는 중이 아니다: aria-busy·자리 표시를 푼다, M4 리뷰 D5) */
  loadFailed = $state(false);
  #failedPatch: SettingsPatch | null = null;

  /** 네이버 로그인 정보를 실제로 쓰고 있는가(오류 문구 분기, §9) */
  get cookiesEnabled(): boolean {
    return !!this.dto && this.dto.useNaverCookies && this.dto.naverCookiesSaved;
  }

  /** 네이버 로그인 정보가 저장돼 있는가(켜져 있는지와 따로, 오류 문구의 "켜면 받을 수 있어요" 갈래) */
  get naverCookiesSaved(): boolean {
    return !!this.dto?.naverCookiesSaved;
  }

  /** D3를 띄울 첫 실행 후보 */
  get legacyCandidate() {
    return this.legacyPromptDone ? null : (this.info?.legacyCandidate ?? null);
  }

  /**
   * 앱 정보만(로그인 전에도 부를 수 있다, gate 허용 목록). OS와 저장된 글자 크기·모양을 뿌리 요소에 옮긴다.
   * App이 시작할 때 한 번 부른다.
   */
  async loadInfo(): Promise<void> {
    try {
      this.#setInfo(await api.appInfo());
    } catch {
      // 다음 load에서 다시 받는다
    }
  }

  async load(): Promise<void> {
    this.loadFailed = false;
    const [dto, info] = await Promise.allSettled([api.getSettings(), api.appInfo()]);
    if (info.status === 'fulfilled') this.#setInfo(info.value);
    if (dto.status === 'fulfilled') this.#setDto(dto.value);
    else this.loadFailed = true;
  }

  /**
   * 설정 화면에 들어올 때 부른다: 앞선 읽기가 실패했으면 설정을 다시 읽고, 설정은 있는데 OS를 아직 모르면(`app_info`가
   * 두 번 다 실패) 앱 정보만 다시 묻는다. 모르는 채로 끝나 OS 전용 행이 영영 없지 않게 한다(M4 리뷰 D5·D6)
   */
  async retryMissing(): Promise<void> {
    if (this.loadFailed) await this.load();
    else if (this.dto && !platform.known) await this.loadInfo();
  }

  async refresh(): Promise<void> {
    try {
      this.#setDto(await api.getSettings());
    } catch {
      // 다음 load에서 다시 받는다
    }
  }

  #setInfo(info: AppInfo | undefined) {
    if (!info) return;
    this.info = info;
    platform.set(info.platform);
    // 설정을 아직 못 읽었으면(로그인 전) app_info의 값으로 그린다
    if (!this.dto) this.#apply(info);
  }

  #setDto(dto: SettingsDto) {
    this.dto = dto;
    this.loadFailed = false;
    this.#apply(dto);
  }

  /** 글자 크기·모양을 `<html>` 속성으로(appearance.ts). 저장이 실패하면 저장된 값(dto)으로 돌아간다 */
  #apply(a: Pick<SettingsDto, 'textScale' | 'theme'>) {
    if (typeof document === 'undefined') return;
    applyAppearance(document.documentElement, a, platform.os);
  }

  /**
   * 즉시 저장. 성공하면 `null`, 실패하면 그 오류를 돌려준다(던지지 않는다).
   * `settings`(파일을 못 씀)는 B2 배너에도 올리고, 저장된 값으로 컨트롤을 되돌린다.
   */
  async patch(p: SettingsPatch): Promise<AppError | null> {
    try {
      this.#setDto(await api.updateSettings(p));
      this.saveError = null;
      this.#failedPatch = null;
      return null;
    } catch (e) {
      const err = e as AppError;
      if (err.code === 'settings') {
        this.saveError = err;
        this.#failedPatch = p;
      }
      this.revision++;
      return err;
    }
  }

  /** B2 [다시 시도]: 실패한 패치를 다시 보낸다 */
  async retrySave(): Promise<void> {
    const p = this.#failedPatch;
    if (p) await this.patch(p);
    else this.saveError = null;
  }

  dismissSaveError() {
    this.saveError = null;
  }

  /**
   * 쿠키 저장. 값은 돌려받지 않는다(처음 저장하면 `useNaverCookies`도 켜진다, 구현 중 변경 130).
   * 쿠키는 저장됐는데 자동 켜기의 설정 저장이 실패하면 `settings` 오류가 온다: B2 배너에 올리고(다시 시도는 켜기 패치),
   * 저장 상태를 다시 읽는다. 입력칸은 부른 쪽이 비운다.
   */
  async setCookies(nidAut: string, nidSes: string): Promise<AppError | null> {
    const err = await this.#run(() => api.setNaverCookies(nidAut, nidSes));
    if (err?.code === 'settings') {
      this.saveError = err;
      this.#failedPatch = { useNaverCookies: true };
      await this.refresh();
    }
    return err;
  }

  async clearCookies(): Promise<AppError | null> {
    return this.#run(() => api.clearNaverCookies());
  }

  /**
   * 예전 설정 알림의 [나중에](UI 개편 DC-71 71.1): 이번 실행에서 알림을 지우고 셸 표식도 지워 다음 실행에도 묻지 않는다.
   * 셸 호출이 실패해도 알림은 지운다(다음 실행에 한 번 더 물을 뿐이다)
   */
  async answerLegacyLater(): Promise<void> {
    this.legacyPromptDone = true;
    try {
      await api.answerLegacy();
    } catch {
      // 표식을 지우지 못하면 다음 실행에 다시 묻는다: 알릴 것이 없다
    }
  }

  /**
   * 옛 설정 가져오기. `dir`이 `null`이면 첫 실행 후보(홈 알림)를 적용한다. 찾지 못하면 `null`.
   * 경고는 `legacyWarnings`에 남기고 설정을 다시 읽는다(최근 VOD·폴더·쿠키 상태).
   * 홈 알림의 답: 후보 가져오기는 결과와 상관없이, 설정에서 고른 폴더는 가져오기에 성공했을 때(셸이 후보와 표식을 지운다,
   * `services.rs` `import_legacy`). 그러지 않으면 홈 알림이 남아 [가져오기]가 '찾지 못했어요'를 낸다(M18 리뷰 D4)
   */
  async importLegacy(dir: string | null): Promise<LegacyImportDto | null> {
    const r = await api.importLegacy(dir);
    if (dir === null || r) this.legacyPromptDone = true;
    if (r) {
      this.legacyWarnings = r.warnings;
      await this.refresh();
    }
    return r;
  }

  async #run(f: () => Promise<SettingsDto>): Promise<AppError | null> {
    try {
      this.#setDto(await f());
      return null;
    } catch (e) {
      this.revision++;
      return e as AppError;
    }
  }
}

export const settings = new SettingsStore();

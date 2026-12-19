// 설정과 앱 정보(§10 SettingsStore). 즉시 저장 방식이다(§8.7). 쿠키 값은 Rust로 보내기만 하고 다시 받지 않는다.
//
// 설정 파일을 쓰지 못한 실패(`settings`)의 자리는 부른 곳이 정한다(UI 개편 DC-87 87-2·87-3): 설정 화면 컨트롤이 일으켰으면
// 그 행 바로 아래 Notice 하나(`rowFailure`, 화면 전체 1개), 설정 화면 밖(홈 카드 폴더 고르기 등)이면 B2 배너(`saveError`)이고
// [다시 시도]가 마지막 패치를 다시 보낸다. 그 밖(잘못된 입력 등)은 부른 쪽이 그 자리에 보이도록 돌려준다.
//
// 저장 안 한 입력(DC-48 ⑦⑨): 파일 이름 규칙·쿠키 두 칸의 초안은 컴포넌트가 아니라 여기(메모리)에 둔다. 설정 화면을 떠났다
// 돌아와도 값과 [저장]이 남고 떠날 때 묻지 않는다. 저장 성공·[기본값으로]·쿠키 [지우기] 성공·앱 종료에 사라진다.
// 디스크·웹 저장소 어디에도 쓰지 않는다(쿠키 초안은 비밀값이라 저장 command 인자 말고는 나가지 않는다).
import * as api from '../api';
import { applyAppearance } from '../appearance';
import type { AppError, AppInfo, LegacyImportDto, SettingsDto, SettingsPatch } from '../bindings';
import { DEFAULT_FILE_NAME_TEMPLATE } from '../fileNameTemplate';
import { platform } from './platform.svelte';

/**
 * 저장을 부른 곳(DC-87). `{ row }` = 설정 화면의 그 행(실패하면 그 행 아래 Notice), `outside` = 설정 화면 밖(실패하면 B2)
 */
export type SaveOrigin = { row: string } | 'outside';

/** 설정 화면 행 아래 저장 실패 Notice 하나(DC-87 87-2): 새 실패가 앞의 것을 바꾼다 */
export interface RowFailure {
  row: string;
  error: AppError;
}

export class SettingsStore {
  dto: SettingsDto | null = $state(null);
  info: AppInfo | null = $state(null);
  /** B2: 설정 화면 밖에서 저장하다 설정 파일을 쓰지 못했다(`code === 'settings'`, DC-87 87-3) */
  saveError: AppError | null = $state(null);
  /** 설정 화면 컨트롤이 일으킨 `settings` 실패. 그 행 아래 Notice 하나(DC-87 87-2). 다음 저장 성공·설정 화면 떠남에 걷는다 */
  rowFailure: RowFailure | null = $state(null);
  /** 파일 이름 규칙 칸의 저장 안 한 초안(DC-48 ⑦). `null` = 초안 없음(칸 = 저장값) */
  templateDraft: string | null = $state(null);
  /** 쿠키 두 칸의 저장 안 한 초안(DC-48 ⑦⑨). 메모리에만 있고 저장 command 인자 말고는 어디로도 나가지 않는다 */
  cookieDraft: { nidAut: string; nidSes: string } = $state({ nidAut: '', nidSes: '' });
  /** 저장이 실패할 때 올린다. 컨트롤을 저장된 값으로 되돌리는 `{#key}`에 쓴다 */
  revision = $state(0);
  /** 마지막 가져오기의 경고(평문 쿠키 등). 사라지면 안 되므로 토스트가 아니라 설정 화면에 남긴다(§7.2) */
  legacyWarnings: string[] = $state([]);
  /** 첫 실행 가져오기 후보(D3)를 이번 실행에서 처리했는가(가져오기·나중에) */
  legacyPromptDone = $state(false);
  /** 마지막 `load`가 설정을 읽지 못하고 끝났다(불러오는 중이 아니다: aria-busy·자리 표시를 푼다, M4 리뷰 D5) */
  loadFailed = $state(false);
  /** B2 [다시 시도]가 다시 할 일(설정 화면 밖에서 실패한 패치·가져오기 적용) */
  #retry: (() => Promise<unknown>) | null = null;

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
    // 바깥 경로로 저장값이 바뀌어 초안과 같아졌으면 그 초안만 사라진다(DC-48 ⑨). 다른 초안은 남는다
    if (this.templateDraft !== null && this.templateDraft === (dto.fileNameTemplate ?? DEFAULT_FILE_NAME_TEMPLATE)) this.templateDraft = null;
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
   * `settings`(파일을 못 씀)는 `origin`이 설정 화면의 행이면 그 행 아래 Notice(`rowFailure`), 밖이면 B2 배너(DC-87).
   * 어느 쪽이든 저장된 값으로 컨트롤을 되돌린다(`revision`). 저장이 성공하면 행 Notice·B2를 함께 걷는다
   */
  async patch(p: SettingsPatch, origin: SaveOrigin): Promise<AppError | null> {
    try {
      this.#setDto(await api.updateSettings(p));
      this.saveError = null;
      this.rowFailure = null;
      this.#retry = null;
      return null;
    } catch (e) {
      const err = e as AppError;
      if (err.code === 'settings') {
        if (origin === 'outside') this.failOutside(err, () => this.patch(p, 'outside'));
        else this.rowFailure = { row: origin.row, error: err };
      }
      this.revision++;
      return err;
    }
  }

  /** 설정 화면을 떠날 때: 행 아래 저장 실패 Notice를 걷는다(DC-87 87-2). 초안은 남긴다(DC-48 ⑦) */
  leaveSettings() {
    this.rowFailure = null;
  }

  /** 쿠키 초안을 비운다(저장 성공·[지우기] 성공, DC-48 ⑨) */
  clearCookieDraft() {
    // 같은 객체를 비운다(화면이 이 객체의 칸에 묶여 있다)
    this.cookieDraft.nidAut = '';
    this.cookieDraft.nidSes = '';
  }

  /**
   * 설정 화면 밖에서 설정 파일을 못 쓴 실패를 B2에 올린다(DC-87 87-3). `retry`는 B2 [다시 시도]가 다시 할 일이다
   * (홈 카드 폴더 고르기 = 같은 패치, D3 가져오기 적용 = 같은 가져오기)
   */
  failOutside(err: AppError, retry: () => Promise<unknown>) {
    this.saveError = err;
    this.#retry = retry;
  }

  /** B2 [다시 시도]: 실패한 일을 다시 한다. 성공하면 B2가 걷힌다 */
  async retrySave(): Promise<void> {
    const r = this.#retry;
    if (!r) {
      this.saveError = null;
      return;
    }
    this.saveError = null;
    this.#retry = null;
    try {
      await r();
    } catch (e) {
      // 던지는 일(가져오기 적용)이 또 설정 파일을 못 썼으면 B2를 다시 올린다. 그 밖의 실패(옛 파일 형식 오류 등)는 B2가 알릴 일이 아니다
      const err = e as AppError;
      if (isSettingsWrite(err)) this.failOutside(err, r);
    }
  }

  dismissSaveError() {
    this.saveError = null;
    this.#retry = null;
  }

  /**
   * 쿠키 저장. 값은 돌려받지 않는다(처음 저장하면 `useNaverCookies`도 켜진다, 구현 중 변경 130).
   * 쿠키는 저장됐는데 자동 켜기의 설정 저장이 실패하면 `settings` 오류가 온다: 설정 화면 안이므로 B2가 아니라 쿠키 절
   * '쿠키 사용' 스위치 행 아래 Notice(`rowFailure`, DC-87 87-3·개정 10 Z7)이고 다시 시도는 그 스위치다. 저장 상태를 다시 읽는다.
   * 쿠키 자체는 저장됐으므로(성공·`settings`) 초안을 비운다. 그 밖의 실패(자격 증명 파일 쓰기 등)는 초안을 남긴다(87-4)
   */
  async setCookies(nidAut: string, nidSes: string): Promise<AppError | null> {
    const err = await this.#run(() => api.setNaverCookies(nidAut, nidSes));
    if (!err || err.code === 'settings') this.clearCookieDraft();
    if (err?.code === 'settings') {
      this.rowFailure = { row: COOKIE_USE_ROW, error: err };
      await this.refresh();
    } else {
      // 성공, 또는 쿠키 절 Notice가 알릴 새 실패: 다른 행에 남은 앞선 저장 실패 Notice는 걷는다(화면에 실패 알림 하나, M19b 리뷰 D7)
      this.rowFailure = null;
    }
    return err;
  }

  async clearCookies(): Promise<AppError | null> {
    const err = await this.#run(() => api.clearNaverCookies());
    // 실패(쿠키 파일을 못 지움·설정을 못 씀)는 부른 쪽이 [저장]·[지우기] 아래 쿠키 절 Notice로 알린다(쿠키 절 안 한 자리, DC-87 87-4).
    // 성공이든 실패든 다른 행에 남은 앞선 저장 실패 Notice는 걷는다(화면에 실패 알림 하나, M19b 리뷰 D7)
    if (!err) this.clearCookieDraft();
    this.rowFailure = null;
    return err;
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

/**
 * 설정 파일(settings.json) 쓰기 실패인가(DC-87 87-1): 셸 `AppError::settings_write`는 `settings` 코드에 설정 파일 경로를 싣는다.
 * 같은 `settings` 코드라도 경로가 없는 것(옛 settings.json 형식 오류·자격 증명 형식 오류)은 쓰기 실패가 아니다(M19b 리뷰 D2)
 */
export function isSettingsWrite(e: AppError | null | undefined): e is AppError {
  return e?.code === 'settings' && e.payload?.type === 'path';
}

/** 쿠키 절 '쿠키 사용' 스위치 행의 저장 실패 자리 이름(DC-87 87-3) */
export const COOKIE_USE_ROW = 'useNaverCookies';

export const settings = new SettingsStore();

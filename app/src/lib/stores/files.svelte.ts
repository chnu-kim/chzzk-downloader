// 내 파일의 거르기, 파일 창, 폴더에서 찾기(app.md 구현 중 변경 990). 거르기는 앱이 켜져 있는 동안 남는다.
import * as api from '../api';
import type { AppError } from '../bindings';
import { scanMessage } from '../components/files/recordText';
import { errorCopy } from '../copy/errors';
import { t } from '../copy/ko';
import type { FileSort, RecordKind } from '../library/group';
import { settings } from './settings.svelte';
import { toasts } from './toast.svelte';
import { ui } from './ui.svelte';

export type FileKind = 'all' | RecordKind;

/** 파일 창이 보이는 기록들 */
export interface FileDialogTarget {
  ids: number[];
  opener: HTMLElement | null;
  /** 연 단추가 없어졌을 때 초점이 갈 곳 */
  returnTo: (() => HTMLElement | null) | null;
}

/** 이 화면에서 `settings`는 설정이 아니라 받은 기록을 쓰지 못했다는 뜻이다 */
export function fileErrorCopy(e: unknown): { title: string; body: string } {
  const err = e as AppError;
  if (err.code === 'settings') return { title: t('files.saveFailed'), body: '' };
  const { title, body } = errorCopy(err, { place: 'other', cookiesEnabled: settings.cookiesEnabled, naverCookiesSaved: settings.naverCookiesSaved });
  return { title, body };
}

export class FilesStore {
  query = $state('');
  /** 고른 채널의 열쇠. null이면 모든 채널 */
  channel: string | null = $state(null);
  kind: FileKind = $state('all');
  sort: FileSort = $state('finished');
  dialog: FileDialogTarget | null = $state.raw(null);
  scanning = $state(false);
  /** 설정에 다녀오는 동안 기억하는 그린 줄 수(`key`는 그때의 거르기). 없으면 보던 자리로 스크롤을 되돌리지 못한다 */
  drawn: { key: string; n: number } | null = null;

  /** 그 기록들의 파일 창을 연다 */
  openFile(ids: number[], { opener = null, returnTo = null }: { opener?: HTMLElement | null; returnTo?: (() => HTMLElement | null) | null } = {}): void {
    if (ids.length > 0) this.dialog = { ids: [...new Set(ids)], opener, returnTo };
  }

  /** 채널·종류 거르기를 푼다. 찾는 말은 남는다 */
  showAll(): void {
    this.channel = null;
    this.kind = 'all';
  }

  /** 홈의 [내 파일에서 찾기]: 거르기를 풀고 찾는 말을 넣어 내 파일로 간다 */
  showSearch(query: string): void {
    this.showAll();
    this.query = query;
    ui.goFiles();
  }

  /** 폴더에서 예전 파일 찾기. 다른 화면에 다녀와도 이어진다 */
  async scan(): Promise<void> {
    if (this.scanning) return;
    this.scanning = true;
    try {
      const res = await api.scanLibraryFolder(t('files.scan.pickTitle'));
      if (res) toasts.push(scanMessage(res), res.linked > 0 ? 'success' : 'info');
    } catch (e) {
      toasts.push(fileErrorCopy(e).title, 'danger');
    } finally {
      this.scanning = false;
    }
  }
}

export const files = new FilesStore();

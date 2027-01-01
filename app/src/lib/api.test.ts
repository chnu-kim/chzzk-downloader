/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { mockIPC } from '@tauri-apps/api/mocks';
import { describe, expect, it } from 'vitest';
import * as api from './api';
import type { AppInfo, ContentRef, EngineProbe, EnqueueRequest, JobEvent, SettingsDto, SettingsPatch } from './bindings';

// Rust command 목록(app/src-tauri/src/command_names.rs)과 api.ts가 1:1인지, 인자가 camelCase인지 본다.
const namesFile = readFileSync(
  fileURLToPath(new globalThis.URL('../../src-tauri/src/command_names.rs', import.meta.url).href),
  'utf8',
);
const COMMANDS = [...namesFile.matchAll(/^\s*"([a-z_]+)",/gm)].map((m) => m[1]);

const PROBE: EngineProbe = { colorMix: true, has: true, oklch: true, containerQuery: true, inert: false };
const content: ContentRef = { kind: 'video', videoNo: 7 };
const req: EnqueueRequest = {
  url: 'https://chzzk.naver.com/video/7',
  content,
  title: 't',
  channelName: 'c',
  channelId: null,
  qualityId: 'q',
  qualityLabel: '1080p',
  expectedKind: 'progressive',
  folder: null,
  fileName: 'f',
  onExisting: 'overwrite',
  restart: false,
};

type Call = [string, Record<string, unknown> | undefined];

async function record(run: () => Promise<unknown>): Promise<Call[]> {
  const calls: Call[] = [];
  mockIPC((cmd, args) => {
    calls.push([cmd, args as Record<string, unknown> | undefined]);
    return null;
  });
  await run();
  return calls;
}

describe('api.ts', () => {
  it('크래시 보고 설정 두 키는 설정 DTO·패치에 없고 AppInfo 유효값과 resolve_crash_report로만 다룬다(f2 DC-F2.5 개정 3)', () => {
    // @ts-expect-error crashReportAuto는 SettingsPatch에 없다(일반 설정 패치로 D10 없이 켜는 길 0)
    const a: SettingsPatch = { crashReportAuto: true };
    // @ts-expect-error crashReportConsentRev도 SettingsPatch에 없다
    const b: SettingsPatch = { crashReportConsentRev: 1 };
    const noAuto: 'crashReportAuto' extends keyof SettingsDto ? false : true = true;
    const noRev: 'crashReportConsentRev' extends keyof SettingsDto ? false : true = true;
    const onInfo: AppInfo['crashReportAuto'] = false;
    expect([a, b, noAuto, noRev, onInfo]).toEqual([{ crashReportAuto: true }, { crashReportConsentRev: 1 }, true, true, false]);
  });

  it('command 목록을 읽었다', () => {
    expect(COMMANDS).toHaveLength(75);
  });

  // Channel은 생성 때 IPC 내부를 쓰므로 mockIPC 뒤(호출 안)에서 만든다.
  // [함수 호출, command, 기대 인자]
  const table: [() => Promise<unknown>, string, Record<string, unknown>][] = [
    [() => api.appInfo(), 'app_info', {}],
    [() => api.getSettings(), 'get_settings', {}],
    [() => api.updateSettings({ maxParallelDownloads: 3 }), 'update_settings', { patch: { maxParallelDownloads: 3 } }],
    [() => api.setLocalOffset(-300), 'set_local_offset', { minutes: -300 }],
    [() => api.resolveCrashReport({ kind: 'off' }), 'resolve_crash_report', { decision: { kind: 'off' } }],
    [() => api.acknowledgeCrash(), 'acknowledge_crash', {}],
    [() => api.crashReportPreview(), 'crash_report_preview', {}],
    [() => api.afterActionState(), 'after_action_state', {}],
    [() => api.setAfterAction('shutDown'), 'set_after_action', { choice: 'shutDown' }],
    [() => api.extendCountdown(), 'extend_countdown', {}],
    [() => api.cancelCountdown(), 'cancel_countdown', {}],
    [() => api.countdownVisible(true), 'countdown_visible', { visible: true }],
    [() => api.setNaverCookies('a', 'b'), 'set_naver_cookies', { nidAut: 'a', nidSes: 'b' }],
    [() => api.clearNaverCookies(), 'clear_naver_cookies', {}],
    [() => api.importLegacy(null), 'import_legacy', { dir: null }],
    [() => api.answerLegacy(), 'answer_legacy', {}],
    [() => api.pickFolder(), 'pick_folder', { initial: null }],
    [() => api.previewFileNameTemplate('{title}'), 'preview_file_name_template', { template: '{title}' }],
    [() => api.resolve('u'), 'resolve', { url: 'u' }],
    [
      () => api.checkOutput({ folder: null, fileName: 'f', content, qualityId: 'q', expectedKind: 'liveRewindHls' }),
      'check_output',
      { folder: null, fileName: 'f', content, qualityId: 'q', expectedKind: 'liveRewindHls' },
    ],
    [
      () =>
        api.checkOutput({
          folder: null,
          fileName: 'f',
          content,
          qualityId: 'q',
          expectedKind: 'liveRewindHls',
          range: { startMs: 600_000, endMs: null },
          durationSecs: 5400.4,
        }),
      'check_output',
      {
        folder: null,
        fileName: 'f',
        content,
        qualityId: 'q',
        expectedKind: 'liveRewindHls',
        range: { startMs: 600_000, endMs: null },
        durationSecs: 5400.4,
      },
    ],
    [
      () =>
        api.checkOutput({
          folder: null,
          fileName: 'f',
          content,
          qualityId: 'q',
          expectedKind: 'progressive',
          saveChat: true,
          chatSubtitle: 'srt',
        }),
      'check_output',
      {
        folder: null,
        fileName: 'f',
        content,
        qualityId: 'q',
        expectedKind: 'progressive',
        saveChat: true,
        chatSubtitle: 'srt',
      },
    ],
    [() => api.enqueue(req), 'enqueue', { req }],
    [() => api.enqueue({ ...req, saveChat: true }), 'enqueue', { req: { ...req, saveChat: true } }],
    [() => api.checkChatOutput(3, 'ass'), 'check_chat_output', { id: 3, subtitle: 'ass' }],
    [() => api.fetchChat(3, false, 'skip'), 'fetch_chat', { id: 3, restart: false, onExisting: 'skip' }],
    [() => api.pauseChat(3), 'pause_chat', { id: 3 }],
    [() => api.listJobs(), 'list_jobs', {}],
    [() => api.subscribeJobs(new api.Channel<JobEvent>()), 'subscribe_jobs', { onEvent: expect.anything() }],
    [() => api.pauseJob(3), 'pause_job', { id: 3 }],
    [() => api.stopJob(3), 'stop_job', { id: 3 }],
    [() => api.resumeJob(3), 'resume_job', { id: 3, restart: false }],
    [() => api.startScheduledNow(3), 'start_scheduled_now', { id: 3 }],
    [() => api.removeJob(3), 'remove_job', { id: 3 }],
    [() => api.clearFinished(), 'clear_finished', {}],
    [() => api.openOutput(3), 'open_output', { id: 3 }],
    [() => api.revealOutput(3), 'reveal_output', { id: 3 }],
    [() => api.openExistingOutput('/v/a.mp4'), 'open_existing_output', { path: '/v/a.mp4' }],
    [() => api.quit(), 'quit', {}],
    [() => api.openWebPage('privacy'), 'open_web_page', { page: 'privacy' }],
    [() => api.openWebPage('help', 'editors'), 'open_web_page', { page: 'help', anchor: 'editors' }],
    [() => api.authStatus(), 'auth_status', {}],
    [() => api.authLogin(), 'auth_login', {}],
    [() => api.authReopen(), 'auth_reopen', {}],
    [() => api.authCopyLoginUrl(), 'auth_copy_login_url', {}],
    [() => api.authCancel(), 'auth_cancel', {}],
    [() => api.authRetry(), 'auth_retry', {}],
    [() => api.authLogout(), 'auth_logout', {}],
    [() => api.updateCheck(), 'update_check', {}],
    [() => api.updateAvailable(), 'update_available', {}],
    [() => api.updateInstall(true), 'update_install', { confirmPause: true }],
    [() => api.editorsList(), 'editors_list', {}],
    [() => api.editorsInvite(), 'editors_invite', {}],
    [() => api.editorsInviteCancel(), 'editors_invite_cancel', {}],
    [() => api.editorsRemove('c'), 'editors_remove', { channelId: 'c' }],
    [() => api.delegationsLeave('c'), 'delegations_leave', { channelId: 'c' }],
    [() => api.ownershipRecheck('u'), 'ownership_recheck', { url: 'u' }],
    [() => api.watchOpen('u', content), 'watch_open', { url: 'u', content }],
    [() => api.listChannels(), 'list_channels', {}],
    [() => api.takeOpenChannel(), 'take_open_channel', {}],
    [() => api.listChannelVideos('c'), 'list_channel_videos', { channelId: 'c' }],
    [() => api.listChannelClips('c', null), 'list_channel_clips', { channelId: 'c', cursor: null }],
    [() => api.channelLiveStatus('c'), 'channel_live_status', { channelId: 'c' }],
    [() => api.listLibrary(), 'list_library', {}],
    [() => api.removeLibraryRecord(3, 'hold'), 'remove_library_record', { id: 3, stage: 'hold' }],
    [() => api.trashLibraryFiles([3]), 'trash_library_files', { ids: [3] }],
    [() => api.checkLibraryFiles([3]), 'check_library_files', { ids: [3] }],
    [() => api.relinkLibraryFile(3, 'T'), 'relink_library_file', { id: 3, title: 'T' }],
    [() => api.scanLibraryFolder('T'), 'scan_library_folder', { title: 'T' }],
    [() => api.dragOutput([3], null), 'drag_output', { ids: [3], picture: null }],
    [() => api.dragLibraryFile([3, 4], null), 'drag_library_file', { ids: [3, 4], picture: null }],
    [() => api.openLibraryFile(3), 'open_library_file', { id: 3 }],
    [() => api.revealLibraryFile(3), 'reveal_library_file', { id: 3 }],
    [() => api.linkChannelLibrary('c'), 'link_channel_library', { channelId: 'c' }],
    [() => api.watchClose('abc'), 'watch_close', { id: 'abc' }],
    [() => api.openContentPage(content), 'open_content_page', { content }],
    [() => api.clipboardLink(), 'clipboard_link', {}],
    [() => api.openAppFolder('logs'), 'open_app_folder', { kind: 'logs' }],
    [() => api.frontendReady(PROBE), 'frontend_ready', { probe: PROBE }],
  ];

  it('모든 Rust command에 함수가 하나씩 있다', () => {
    expect(new Set(table.map(([, cmd]) => cmd))).toEqual(new Set(COMMANDS));
  });

  it.each(table)('%#: 이름과 camelCase 인자', async (run, cmd, args) => {
    const calls = await record(run);
    expect(calls).toHaveLength(1);
    expect(calls[0][0]).toBe(cmd);
    expect(calls[0][1] ?? {}).toEqual(args);
  });

  it('resumeJob(id, true)는 restart를 넘긴다', async () => {
    const calls = await record(() => api.resumeJob(5, true));
    expect(calls[0][1]).toEqual({ id: 5, restart: true });
  });

  it('pickFolder(initial)', async () => {
    const calls = await record(() => api.pickFolder('/v'));
    expect(calls[0][1]).toEqual({ initial: '/v' });
  });

  it('pickFolder(initial, title)은 제목을 함께 넘긴다(f5 DC-F5.6)', async () => {
    expect((await record(() => api.pickFolder('/v', 'T')))[0][1]).toEqual({ initial: '/v', title: 'T' });
    expect((await record(() => api.pickFolder(undefined, 'T')))[0][1]).toEqual({ initial: null, title: 'T' });
  });

  it('AppError는 그대로, 문자열 거부는 internal로 던진다', async () => {
    const appErr = { code: 'invalidUrl', message: 'm', stage: null, resumable: false, payload: null };
    mockIPC(() => {
      throw appErr;
    });
    await expect(api.resolve('x')).rejects.toEqual(appErr);

    mockIPC(() => {
      throw 'Command resolve not allowed by ACL';
    });
    await expect(api.resolve('x')).rejects.toMatchObject({
      code: 'internal',
      message: 'Command resolve not allowed by ACL',
    });
  });

  it('subscribeJobs의 Channel로 이벤트가 온다', async () => {
    const got: JobEvent[] = [];
    mockIPC((cmd, args) => {
      if (cmd === 'subscribe_jobs') {
        // mock은 Channel 객체를 그대로 넘긴다. Rust가 보내는 것처럼 직접 부른다(§13).
        const on = (args as { onEvent: api.Channel<JobEvent> }).onEvent;
        on.onmessage({ type: 'removed', id: 4 });
      }
      return [];
    });
    const ch = new api.Channel<JobEvent>((e) => got.push(e));
    await expect(api.subscribeJobs(ch)).resolves.toEqual([]);
    expect(got).toEqual([{ type: 'removed', id: 4 }]);
  });
});

describe('close-requested', () => {
  it('Rust가 보낸 받는 중 작업 수·예약 수를 넘기고, 그만 들으면 더 받지 않는다', async () => {
    mockIPC(() => undefined, { shouldMockEvents: true });
    const { emit } = await import('@tauri-apps/api/event');
    const got: [number, number][] = [];
    const off = await api.onCloseRequested((n, s) => got.push([n, s]));
    await emit(api.CLOSE_REQUESTED, { running: 2, scheduled: 0 });
    await emit(api.CLOSE_REQUESTED, { running: 0, scheduled: 3 });
    // 예약 수가 없는 payload는 0
    await emit(api.CLOSE_REQUESTED, { running: 1 });
    off();
    await emit(api.CLOSE_REQUESTED, { running: 3, scheduled: 0 });
    expect(got).toEqual([[2, 0], [0, 3], [1, 0]]);
  });
});

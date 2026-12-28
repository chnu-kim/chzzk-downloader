// 웹 E2E 가짜 백엔드의 받은 기록·채널 흉내가 셸 계약(channel-library.md §5)대로 답하는지 본다. 화면 E2E가 이 답에 기댄다.
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AUTH_DISABLED, type E2EController, install, type Scenario } from '../../e2e/mock/backend';
import { libraryRecord as record, resolved } from '../test/fixtures';
import { job, MY_CHANNEL_ID, OTHER_CHANNEL_ID, signedInAs } from '../test/jobFixtures';
import type { LibraryFileDto, LibraryRecordDto, SettingsDto } from './bindings';

const open = (s: Scenario = {}): E2EController => install(s);
const list = () => invoke<LibraryRecordDto[]>('list_library');
const ids = async () => (await list()).map((r) => r.id);
const states = async (...want: number[]) =>
  Object.fromEntries((await invoke<LibraryFileDto[]>('check_library_files', { ids: want })).map((f) => [f.id, f.state]));
const code = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: { code: string }) => e.code,
  );
/** `library-changed`가 몇 번 왔는지 */
async function changes() {
  const seen = vi.fn();
  await listen('library-changed', seen);
  return seen;
}

beforeEach(() => sessionStorage.clear());

describe('가짜 백엔드: 받은 기록', () => {
  it('최근 것부터 주고, 안내는 끝난 것이 기본값이다', async () => {
    open({ library: [record(1), record(2)] });
    expect(await ids()).toEqual([2, 1]);
    expect(await invoke<SettingsDto>('get_settings')).toMatchObject({ guide: 'done', guideTipSeen: true });
  });

  it('안내 값은 시나리오로 바꾸고 답하면 남는다', async () => {
    open({ guide: 'installed', guideTipSeen: false });
    expect(await invoke<SettingsDto>('get_settings')).toMatchObject({ guide: 'installed', guideTipSeen: false });
    await invoke('update_settings', { patch: { guide: 'done' } });
    expect(await invoke<SettingsDto>('get_settings')).toMatchObject({ guide: 'done', guideTipSeen: false });
  });

  it('지우기: hold는 목록에서만 빼고 undo는 되돌리며 commit은 완료 작업까지 뺀다', async () => {
    const e = open({ library: [record(1), record(2)], jobs: [job(1, { status: 'completed' })] });
    const changed = await changes();
    await invoke('remove_library_record', { id: 1, stage: 'hold' });
    expect(await ids()).toEqual([2]);
    expect(e.job(1)).toBeDefined();
    await invoke('remove_library_record', { id: 1, stage: 'undo' });
    expect(await ids()).toEqual([2, 1]);
    await invoke('remove_library_record', { id: 1, stage: 'commit' });
    expect(await ids()).toEqual([2]);
    expect(e.job(1)).toBeUndefined();
    expect(changed).toHaveBeenCalledTimes(3);
    // 없는 번호도 성공이고 알리지 않는다
    await invoke('remove_library_record', { id: 99, stage: 'commit' });
    expect(changed).toHaveBeenCalledTimes(3);
  });

  it('새로고침해도 hold 표시가 남는다(셸은 그대로 켜져 있다)', async () => {
    const s: Scenario = { library: [record(1), record(2)] };
    open(s);
    await invoke('remove_library_record', { id: 1, stage: 'hold' });
    open(s);
    expect(await ids()).toEqual([2]);
    await invoke('remove_library_record', { id: 1, stage: 'undo' });
    expect(await ids()).toEqual([2, 1]);
  });

  it('작업이 완료되면 기록이 생기고, 켤 때 있던 완료 작업도 기록이 있다', async () => {
    const e = open({ jobs: [job(1, { status: 'completed' }), job(2)] });
    const changed = await changes();
    expect((await list()).map((r) => r.jobId)).toEqual([1]);
    e.complete(2, 10);
    const [r] = await list();
    expect(r).toMatchObject({ jobId: 2, content: { kind: 'video', videoNo: 2 }, bytes: 10, origin: 'downloaded' });
    expect(changed).toHaveBeenCalledTimes(1);
    // 같은 파일로 다시 받으면 새 기록이 대신한다
    e.setFile(2, 'gone');
    await invoke('resume_job', { id: 2, restart: true });
    e.complete(2, 20);
    expect((await list()).map((r) => [r.jobId, r.bytes])).toEqual([[2, 20], [1, null]]);
  });

  it('파일 확인: 정한 상태, 덮인 기록, 작업의 파일 상태 순이고 200개까지다', async () => {
    const e = open({
      library: [record(1), record(2), record(3, { replaced: true }), record(4)],
      libraryFiles: { 1: 'driveMissing' },
      jobs: [job(4, { status: 'completed' })],
      files: { 4: 'gone' },
    });
    expect(await states(1, 2, 3, 4)).toEqual({ 1: 'driveMissing', 2: 'present', 3: 'different', 4: 'missing' });
    // 확실한 답만 작업에 적는다
    expect(e.job(4)?.missing).toBe(true);
    const changed = await changes();
    await e.setLibraryFiles({ 2: 'missing' });
    expect(await states(2)).toEqual({ 2: 'missing' });
    expect(changed).toHaveBeenCalledTimes(1);
    expect(await code(invoke('check_library_files', { ids: Array(201).fill(1) }))).toBe('invalidInput');
  });

  it('열기·폴더 보기: 파일이 없으면 열기만 실패하고, 드라이브가 없으면 둘 다 실패한다', async () => {
    open({ library: [record(1), record(2), record(3)], libraryFiles: { 2: 'missing', 3: 'driveMissing' } });
    for (const cmd of ['open_library_file', 'reveal_library_file']) {
      expect(await code(invoke(cmd, { id: 1 }))).toBeNull();
      expect(await code(invoke(cmd, { id: 3 }))).toBe('fileMissing');
      expect(await code(invoke(cmd, { id: 9 }))).toBe('invalidInput');
    }
    expect(await code(invoke('open_library_file', { id: 2 }))).toBe('fileMissing');
    expect(await code(invoke('reveal_library_file', { id: 2 }))).toBeNull();
  });

  it('다시 잇기: 취소가 기본이고, 이으면 그 파일과 함께 찾은 파일이 있음이 된다', async () => {
    const lib = [record(1, { replaced: true }), record(2), record(3), record(4)];
    const files = { 2: 'missing', 3: 'missing', 4: 'driveMissing' } as const;
    open({ library: lib, libraryFiles: files });
    expect(await invoke('relink_library_file', { id: 1, title: '고르기' })).toBeNull();
    sessionStorage.clear();
    const e = open({ library: lib, libraryFiles: files, relink: { kind: 'linked', others: 1 } });
    expect(await invoke('relink_library_file', { id: 1, title: '고르기' })).toEqual({ kind: 'linked', others: 1 });
    expect(await states(1, 2, 3, 4)).toEqual({ 1: 'present', 2: 'present', 3: 'missing', 4: 'driveMissing' });
    // 창 제목은 받은 그대로 남는다
    expect(e.calls.find((c) => c.cmd === 'relink_library_file')?.args).toEqual({ id: 1, title: '고르기' });
    expect(await code(invoke('relink_library_file', { id: 9, title: '고르기' }))).toBe('invalidInput');
  });

  it('폴더에서 찾기: 취소가 기본이고, 찾은 기록이 목록에 더해진다', async () => {
    open();
    expect(await invoke('scan_library_folder', { title: '고르기' })).toBeNull();
    const found = record(5, { origin: 'linked', jobId: null, qualityLabel: '' });
    open({ scan: { linked: 1, already: 0, noAddress: 2, truncated: false, records: [found] } });
    expect(await invoke('scan_library_folder', { title: '고르기' })).toEqual({ linked: 1, already: 0, noAddress: 2, truncated: false });
    expect(await ids()).toEqual([5]);
  });

  it('setLibrary는 기록을 통째로 바꾸고 알린다', async () => {
    const e = open({ library: [record(1)] });
    const changed = await changes();
    await e.setLibrary([record(7)]);
    expect(await ids()).toEqual([7]);
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it('fail에 적은 command는 한 번 실패한다', async () => {
    const e = { code: 'settings', message: 'x', stage: null, resumable: false, payload: null } as const;
    const calls: [NonNullable<keyof NonNullable<Scenario['fail']>>, Record<string, unknown>][] = [
      ['list_library', {}],
      ['remove_library_record', { id: 1, stage: 'hold' }],
      ['check_library_files', { ids: [1] }],
      ['relink_library_file', { id: 1, title: 't' }],
      ['scan_library_folder', { title: 't' }],
      ['open_library_file', { id: 1 }],
      ['reveal_library_file', { id: 1 }],
      ['link_channel_library', { channelId: MY_CHANNEL_ID }],
    ];
    open({ library: [record(1)], auth: signedInAs(MY_CHANNEL_ID), fail: Object.fromEntries(calls.map(([c]) => [c, e])) });
    for (const [cmd, args] of calls) {
      expect(await code(invoke(cmd, args)), cmd).toBe('settings');
      expect(await code(invoke(cmd, args)), cmd).toBeNull();
    }
  });
});

describe('가짜 백엔드: 채널', () => {
  const auth = signedInAs(MY_CHANNEL_ID);

  it('잇기는 정한 기록에 영상 번호를 적고 새로 이은 수를 준다', async () => {
    open({ auth, library: [record(1), record(2, { linkedVideo: 8 })], link: { [MY_CHANNEL_ID]: [{ recordId: 1, videoNo: 9 }, { recordId: 2, videoNo: 9 }] } });
    const changed = await changes();
    const link = () => invoke('link_channel_library', { channelId: MY_CHANNEL_ID });
    expect(await link()).toBe(1);
    expect((await list()).map((r) => [r.id, r.linkedVideo])).toEqual([[2, 8], [1, 9]]);
    expect(await link()).toBe(0);
    expect(changed).toHaveBeenCalledTimes(1);
    expect(await code(invoke('link_channel_library', { channelId: OTHER_CHANNEL_ID }))).toBe('notOwnContent');
  });

  it('channelHold는 releaseHold까지 그 채널의 응답만 붙잡는다', async () => {
    const e = open({
      auth: { ...auth, delegatedChannels: [{ channelId: OTHER_CHANNEL_ID, channelName: '맡은 채널' }] },
      channelHold: [MY_CHANNEL_ID],
    });
    const done = vi.fn();
    const held = invoke('list_channel_videos', { channelId: MY_CHANNEL_ID }).then(done);
    expect(await invoke('list_channel_videos', { channelId: OTHER_CHANNEL_ID })).toMatchObject({ channelId: OTHER_CHANNEL_ID });
    expect(done).not.toHaveBeenCalled();
    e.releaseHold(MY_CHANNEL_ID);
    await held;
    expect(done).toHaveBeenCalledWith(expect.objectContaining({ channelId: MY_CHANNEL_ID }));
    // 풀어 준 뒤에는 바로 답한다
    await invoke('channel_live_status', { channelId: MY_CHANNEL_ID });
  });

  it('setChannel은 준 칸만 바꾼다', async () => {
    const live = { liveId: 5, title: '방송', openDate: null, adult: false, thumbnail: null };
    const e = open({ auth, channels: { [MY_CHANNEL_ID]: { videos: { truncated: true } } } });
    e.setChannel(MY_CHANNEL_ID.toUpperCase(), { live });
    expect(await invoke('channel_live_status', { channelId: MY_CHANNEL_ID })).toEqual({ channelId: MY_CHANNEL_ID, live });
    expect(await invoke('list_channel_videos', { channelId: MY_CHANNEL_ID })).toMatchObject({ truncated: true });
  });
});

describe('가짜 백엔드: 불러오기', () => {
  it('배열이면 부를 때마다 다음 것이고 마지막은 되풀이한다', async () => {
    const url = resolved().url;
    const [a, b] = [resolved(), resolved({ playbackKind: 'progressive' })];
    const gone = { error: { code: 'api', message: 'x', stage: null, resumable: false, payload: null } } as const;
    open({ resolve: { [url]: [a, gone, b] } });
    const call = () => invoke('resolve', { url });
    expect(await call()).toEqual(a);
    expect(await code(call())).toBe('api');
    expect(await call()).toEqual(b);
    expect(await call()).toEqual(b);
  });

  it('작업에는 컨텐츠·그림·방송 시각이 실리고, 녹화를 시작하면 시작 시각이 생긴다', async () => {
    const live = { liveId: 5, title: '방송', openDate: null, adult: false, thumbnail: null };
    const r = resolved({ content: { kind: 'live', channelId: MY_CHANNEL_ID }, playbackKind: 'live', thumb: 'data:,' });
    const e = open({ auth: AUTH_DISABLED, resolve: { [r.url]: r }, channels: { [MY_CHANNEL_ID]: { live } } });
    const req = {
      url: r.url,
      content: r.content,
      title: r.meta.title,
      channelName: r.meta.channelName,
      channelId: r.meta.channelId,
      qualityId: 'q1080',
      qualityLabel: '1080p',
      expectedKind: 'live',
      folder: null,
      fileName: 'a',
      onExisting: 'skip',
      restart: false,
    };
    const j = await invoke<{ id: number }>('enqueue', { req });
    expect(j).toMatchObject({ content: r.content, liveId: 5, thumb: 'data:,', broadcastAt: r.meta.liveOpenDate, recordingStartedAt: null });
    e.liveProgress(j.id, 1, 1);
    const started = e.job(j.id)?.recordingStartedAt;
    expect(started).toEqual(expect.any(Number));
    e.liveProgress(j.id, 2, 2);
    e.complete(j.id, 2);
    expect(e.job(j.id)?.recordingStartedAt).toBe(started);
    expect((await list())[0]).toMatchObject({ origin: 'recorded', live: { liveId: 5, startedAt: started, end: null } });
  });
});

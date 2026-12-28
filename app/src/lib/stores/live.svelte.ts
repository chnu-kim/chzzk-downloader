// 생방송 탭(ADR-0810): 지금 방송 줄의 상태, 바로 녹화하기, 녹화한 방송 카드.
// 방송 상태를 주기적으로 묻지 않는다: 탭에 들어올 때·창이 앞으로 올 때(30초 뒤부터)·이 채널의 녹화가 끝날 때만이다.
import { untrack } from 'svelte';
import * as api from '../api';
import type { AppError, JobDto, JobId, LibraryRecordDto } from '../bindings';
import { contentUrl } from '../chzzkUrl';
import { t } from '../copy/ko';
import { cleanDisplayText } from '../format/display';
import { matches } from '../library/search';
import { isFinishing, isRecordingOf, liveNowState, missedRecording, type LiveNowState } from '../live/nowState';
import { recordedCards, type RecordedCard } from '../live/recorded';
import { buildEnqueueRequest, DEFAULT_CHOICES } from '../receive';
import { announcer } from './announce.svelte';
import { channels } from './channels.svelte';
import { home } from './home.svelte';
import { jobs } from './jobs.svelte';
import { library } from './library.svelte';
import { settings } from './settings.svelte';

/** 이만큼 지난 답이면 탭에 들어오거나 창이 앞으로 올 때 다시 묻는다 */
const STALE_MS = 30_000;

const isActive = (j: JobDto) => j.status === 'queued' || j.status === 'running' || j.status === 'pausing';

export class LiveStore {
  /** 진행률 이벤트에는 같은 지도가 남는다: 카드는 작업이 바뀔 때만 다시 계산한다 */
  #jobs = $derived(jobs.state.jobs);
  #recordings = $derived([...this.#jobs.values()].filter((j) => j.playbackKind === 'live'));
  /** 지우는 중(되돌리기 토스트가 떠 있음)인 것은 뺀다 */
  #visible = $derived(this.#recordings.filter((j) => !jobs.hidden.has(j.id)));

  now: LiveNowState = $derived.by(() => {
    const ch = channels.current;
    if (!ch) return { kind: 'checking' };
    const entries = this.#recordings.map((job) => ({ job, progress: jobs.state.progress.get(job.id) ?? null }));
    const status = {
      live: channels.live,
      checked: jobs.ready && channels.liveCheckedAt !== null,
      failed: jobs.ready && channels.liveError !== null,
    };
    return liveNowState(status, entries, { channelId: ch.channelId, own: ch.own, sendsLogin: settings.cookiesEnabled });
  });

  /** 마무리하던 작업 → 그때의 기록 목록. 마무리가 끝난 뒤 새 목록이 오기 전인지 안다 */
  #finishing = new Map<JobId, readonly LibraryRecordDto[] | null>();
  /** 이 채널의 녹화 카드 전부 */
  recordings: RecordedCard[] = $derived.by(() => {
    const id = channels.current?.channelId;
    if (!id) return [];
    const { records } = library;
    const settling = new Set<JobId>();
    for (const j of this.#recordings) {
      if (isFinishing(j)) this.#finishing.set(j.id, records);
      else if (j.status === 'completed' && records !== null && this.#finishing.get(j.id) === records) settling.add(j.id);
      else this.#finishing.delete(j.id);
    }
    return recordedCards(records, this.#visible, id, settling);
  });
  /** 찾는 말에 맞는 카드 */
  shown: RecordedCard[] = $derived(this.recordings.filter((c) => matches(c.title, home.query)));
  count: number = $derived(this.recordings.length);
  /** 작업 목록이나 받은 기록을 아직 읽지 않았다: 카드가 없어도 녹화한 것이 없다는 뜻이 아니다 */
  waiting: boolean = $derived(!jobs.ready || library.unread);
  /** 녹화한 것을 다 안다. 기록을 읽지 못했으면 끊긴 녹화만 보여 수도, 없다는 말도 할 수 없다 */
  counted: boolean = $derived(!this.waiting && library.error === null);

  /** [녹화하기]를 누르고 작업이 목록에 오기를 기다리는 중 */
  starting = $state(false);
  startError: AppError | null = $state.raw(null);
  /** `startError`가 났을 때 네이버 로그인 정보를 보냈는가(문구 갈래) */
  startErrorSent = $state(false);
  /** 기다리던 녹화가 방송이 끝나 시작하지 못했다 */
  missed: boolean = $derived(!!channels.current && missedRecording(this.#visible, channels.current.channelId));
  /** 테두리를 두를 카드의 열쇠 */
  highlighted: string | null = $state(null);
  /** 화면 가운데로 옮겨 초점을 줄 카드. 탭이 한 번 받고 비운다 */
  revealing: { key: string } | null = $state.raw(null);

  /** 넣었지만 아직 목록에 오지 않은 작업 */
  #added: JobId | null = $state(null);
  /** 살아 있던 녹화 작업. 끝 상태로 바뀐 것을 알아본다(켤 때 읽은 끝난 작업은 들어오지 않는다) */
  #active = new Set<JobId>();
  /** 지금까지 본 가장 큰 녹화 작업 번호. 번호는 늘기만 한다 */
  #seen: JobId = 0;
  /** 앱 수명 동안 돈다. 시험만 부른다 */
  readonly dispose: () => void;

  constructor() {
    this.dispose = $effect.root(() => {
      $effect(() => {
        const list = this.#recordings;
        untrack(() => this.#watchEnds(list));
      });
      $effect(() => {
        const id = this.#added;
        // 넣은 응답보다 목록이 먼저 올 수 있다: 이미 본 번호가 목록에 없으면 그새 취소한 것이다
        if (id !== null && (this.#jobs.has(id) || id <= this.#seen)) {
          this.#added = null;
          this.starting = false;
        }
      });
      // 채널을 옮기거나 녹화할 수 있는 상태가 아니게 되면 앞선 오류는 이제 상관없다
      let last: string | undefined;
      $effect(() => {
        const id = channels.current?.channelId;
        const { kind } = this.now;
        if (id !== last || (kind !== 'on' && kind !== 'full')) this.startError = null;
        last = id;
      });
    });
  }

  #watchEnds(list: readonly JobDto[]) {
    const before = this.#active;
    this.#seen = list.reduce((max, j) => Math.max(max, j.id), this.#seen);
    this.#active = new Set(list.filter((j) => isActive(j) && !isFinishing(j)).map((j) => j.id));
    const id = channels.current?.channelId;
    if (id && list.some((j) => before.has(j.id) && !isActive(j) && isRecordingOf(j, id))) void this.#askAgain();
  }

  /** 방금 일어난 일이 담긴 답을 받는다: 이미 묻는 중이던 답은 그 일보다 앞선 것이라 한 번 더 묻는다 */
  async #askAgain(): Promise<void> {
    const ch = channels.current?.channelId;
    if (channels.liveLoading) await channels.refreshLive();
    if (ch === channels.current?.channelId) await channels.refreshLive();
  }

  /** 탭에 들어오거나 창이 앞으로 왔다 */
  refreshIfStale(): void {
    const at = channels.liveCheckedAt;
    if (at === null || Date.now() - at >= STALE_MS) void channels.refreshLive();
  }

  /** 사용자가 누른 [다시 시도]. 저절로 물은 결과는 읽지 않는다 */
  async recheck(): Promise<void> {
    const ch = channels.current;
    if (!ch?.own) return;
    await channels.refreshLive();
    if (ch.channelId === channels.current?.channelId) this.announceNow();
  }

  /** 지금 방송 줄을 읽는다. 녹화 상태는 다운로드 목록이 이미 읽는다 */
  announceNow(): void {
    const n = this.now;
    if (n.kind === 'on' || n.kind === 'full' || n.kind === 'adult') announcer.say([t('live.now.on'), cleanDisplayText(n.live.title)].filter(Boolean).join(', '));
    else if (n.kind === 'off') announcer.say(t('live.now.off'));
    else if (n.kind === 'error') announcer.say(t('live.now.failed'));
  }

  /**
   * 지금 방송을 바로 녹화한다(자리가 없으면 차례를 기다린다). 기본 화질·기본 저장 폴더이고 아무것도 덮어쓰지 않는다:
   * 같은 이름이나 마치지 않은 녹화가 있으면 번호를 붙인다.
   */
  async record(): Promise<void> {
    const channelId = channels.current?.channelId;
    const seen = this.now;
    if (this.starting || !channelId || (seen.kind !== 'on' && seen.kind !== 'full')) return;
    // 누른 순간 보이던 방송이다. 조회하는 사이 다른 방송이 켜졌으면 셸이 `notLive`로 거절한다
    const { liveId } = seen.live;
    this.starting = true;
    this.startError = null;
    const sent = settings.cookiesEnabled;
    try {
      const r = await api.resolve(contentUrl({ kind: 'live', channelId }));
      const q = r.qualities[r.defaultQualityIndex] ?? r.qualities[0];
      const check = await api.checkOutput({ folder: null, fileName: r.suggestedFileName, content: r.content, qualityId: q.id, expectedKind: r.playbackKind });
      this.#added = (await api.enqueue({ ...buildEnqueueRequest(r, q, null, check, DEFAULT_CHOICES), liveId })).id;
      announcer.say(t('card.added'));
      void settings.refresh(); // 최근 영상·마지막 화질이 바뀌었다
    } catch (e) {
      this.starting = false;
      const error = e as AppError;
      // 누르는 사이 방송이 끝났다: 다시 물은 상태가 답이다. 그래도 방송 중이면 말없이 끝나지 않게 적는다
      if (error.code === 'notLive') await this.#askAgain();
      const { now } = this;
      if (channelId !== channels.current?.channelId || this.starting || (now.kind !== 'on' && now.kind !== 'full')) return;
      // 다른 방송이 켜져 있다: '방송 중이 아니에요'는 틀린 말이라 새 방송을 읽고, 녹화할지는 다시 누르게 한다
      if (error.code === 'notLive' && now.live.liveId !== liveId) return this.announceNow();
      this.startErrorSent = sent;
      this.startError = error;
    }
  }

  /** 그 영상과 같은 방송을 녹화한 카드로 간다. 파일이 있는 최근 것, 없으면 최근 것 */
  reveal(videoNo: number): void {
    const gone = (id: number) => ['missing', 'different', 'driveMissing'].includes(library.fileState(id) ?? '');
    const list = library.recordingsOf(videoNo).filter((r) => this.recordings.some((c) => c.record?.id === r.id));
    const to = list.find((r) => !gone(r.id)) ?? list[0];
    const card = to && this.recordings.find((c) => c.record?.id === to.id);
    if (!card) return;
    home.setTab('live');
    home.query = '';
    this.highlighted = card.key;
    this.revealing = { key: card.key };
  }
}

export const live = new LiveStore();

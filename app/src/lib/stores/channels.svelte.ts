// 고른 채널과 그 채널의 영상·클립·방송 상태(channel-library.md §5.4·§5.8). 첫 쪽은 `select`와 `refresh`만 부르고
// 주기적으로 묻지 않는다. 늦게 온 답은 두 번 거른다: 채널을 고를 때마다 오르는 차례(#gen)와 답에 적힌 `channelId`.
import * as api from '../api';
import type { AppError, ChannelClipDto, ChannelClipsDto, ChannelLiveDto, ChannelVideosDto, MyChannelDto } from '../bindings';

/** 셸이 프로필 사진을 다시 받는 간격(하루)과 같다 */
const CHANNELS_FRESH_MS = 24 * 60 * 60 * 1000;
/** 되돌아온 채널의 목록을 다시 받지 않는 동안. 방송 상태를 다시 묻는 간격(live.svelte.ts STALE_MS)과 같다(구현 중 변경 1006) */
const KEEP_MS = 30_000;
/** 막 받은 목록을 사용자가 또 다시 불러와도 요청하지 않는 동안(구현 중 변경 1006) */
const AGAIN_MS = 3000;

/** 떠난 채널의 받은 그대로 */
interface Kept {
  videos: ChannelVideosDto;
  clips: ChannelClipsDto;
  live: ChannelLiveDto | null;
  liveCheckedAt: number | null;
  at: number;
}

/** 두 쪽을 잇는다. 겹친 것은 앞의 것만 둔다 */
function joinClips(head: ChannelClipDto[], tail: ChannelClipDto[]): ChannelClipDto[] {
  const seen = new Set(head.map((c) => c.clipId));
  return [...head, ...tail.filter((c) => !seen.has(c.clipId))];
}

export class ChannelsStore {
  list: MyChannelDto[] = $state.raw([]);
  /** 채널 목록을 한 번이라도 읽었다. 빈 목록이면 로그인 없는 빌드다 */
  ready = $state(false);
  listError: AppError | null = $state.raw(null);
  current: MyChannelDto | null = $state.raw(null);

  /** 응답 그대로. 저장본이면 `videosError`가 함께 있고 `fetchedAt`이 받은 때다 */
  videos: ChannelVideosDto | null = $state.raw(null);
  videosError: AppError | null = $state.raw(null);
  videosLoading = $state(false);

  /** 지금까지 부른 쪽을 모두 합친 것. `nextCursor`·`truncated`는 마지막 쪽의 값 */
  clips: ChannelClipsDto | null = $state.raw(null);
  /** 첫 쪽의 오류 */
  clipsError: AppError | null = $state.raw(null);
  clipsLoading = $state(false);
  /** 다음 쪽의 오류. 받은 카드는 그대로다 */
  clipsMoreError: AppError | null = $state.raw(null);
  clipsMoreLoading = $state(false);
  /** 더 부를 것이 없다. 끝까지 받았는지는 `clips.truncated`까지 봐야 안다 */
  clipsDone = $derived(this.clips !== null && this.clips.nextCursor === null);

  /** 방송 중이 아니거나 아직 모르면 null: `liveCheckedAt`으로 가른다 */
  live: ChannelLiveDto | null = $state.raw(null);
  liveError: AppError | null = $state.raw(null);
  liveLoading = $state(false);
  /** 마지막으로 답을 받은 때(ms) */
  liveCheckedAt: number | null = $state(null);

  /** 보던 채널을 더 볼 수 없어 본인 채널로 옮겼다. 알린 쪽이 내린다 */
  lost = $state(false);

  /** 채널 목록을 읽는 중 */
  listLoading = $state(false);

  #gen = 0;
  /** 채널 목록을 못 읽어 고르지 못한 채널. 다시 읽으면 먼저 고른다 */
  #prefer: string | undefined;
  /** 채널 목록을 마지막으로 읽은 때(ms) */
  #listedAt = 0;
  /** 채널 목록을 부른 차례. 마지막에 부른 답만 쓴다(잠그면 가던 것도 버린다) */
  #listSeq = 0;
  /** 영상·클립 첫 쪽을 오류 없이 받은 때(ms). 받지 못했으면 0 */
  #videosAt = 0;
  #clipsAt = 0;
  /** 채널 ID → 떠날 때의 목록 */
  #kept = new Map<string, Kept>();
  /** 목록을 읽으면 먼저 고를 채널(`open`) */
  #want: { id: string; done: (ch: MyChannelDto | null) => void } | null = null;
  /** 거부된 채널에서 옮기는 중인 차례(#gen) */
  #losing: number | null = null;

  /** 채널 목록을 읽고, 고른 채널이 없거나 사라졌으면 고른다(`preferId` → 본인 → 첫째) */
  async load(preferId = this.#prefer): Promise<void> {
    this.#prefer = preferId;
    const list = await this.#readList();
    if (!list) return;
    this.#prefer = undefined;
    const want = this.#want;
    this.#want = null;
    const to = want && list.find((c) => c.channelId === want.id);
    if (to) {
      const opened = to.channelId === this.current?.channelId ? null : this.#open(to);
      want.done(to);
      await opened;
      return;
    }
    want?.done(null);
    const cur = this.current;
    const same = cur && list.find((c) => c.channelId === cur.channelId);
    if (same) {
      this.current = same;
      return;
    }
    if (cur) this.lost = true;
    await this.#open(list.find((c) => c.channelId === preferId) ?? this.#own() ?? null);
  }

  /**
   * 목록을 새로 읽고 그 채널로 바꾼다. 목록에 없거나 못 읽으면 그대로 두고 null이다. 읽는 사이에 다른 부름이 목록을 다시 읽어도
   * (맡은 채널이 바뀌면 App이 부른다) 마지막에 읽은 쪽이 이 채널을 고른다
   */
  open(id: string): Promise<MyChannelDto | null> {
    this.#want?.done(null);
    return new Promise((done) => {
      this.#want = { id, done };
      void this.load();
    });
  }

  #dropWant() {
    this.#want?.done(null);
    this.#want = null;
  }

  async #readList(): Promise<MyChannelDto[] | null> {
    const seq = ++this.#listSeq;
    this.listLoading = true;
    try {
      const list = await api.listChannels();
      if (seq !== this.#listSeq) return null;
      this.list = list;
      this.listError = null;
      this.ready = true;
      this.#listedAt = Date.now();
      return list;
    } catch (e) {
      if (seq === this.#listSeq) {
        this.listError = e as AppError;
        this.#dropWant();
      }
      return null;
    } finally {
      if (seq === this.#listSeq) this.listLoading = false;
    }
  }

  /** 채널 목록을 읽은 지 하루가 지났다 */
  get stale(): boolean {
    return Date.now() - this.#listedAt > CHANNELS_FRESH_MS;
  }

  #own(): MyChannelDto | undefined {
    return this.list.find((c) => c.own) ?? this.list[0];
  }

  /** 채널을 바꾼다. 이미 그 채널이거나 목록에 없으면 아무 일도 없다 */
  async select(id: string): Promise<void> {
    const next = this.list.find((c) => c.channelId === id);
    if (!next || id === this.current?.channelId) return;
    await this.#open(next);
  }

  async #open(ch: MyChannelDto | null): Promise<void> {
    this.#keep();
    this.#clear();
    this.current = ch;
    const kept = ch && this.#kept.get(ch.channelId);
    if (!kept || Date.now() - kept.at >= KEEP_MS) return this.#loadAll();
    this.videos = kept.videos;
    this.clips = kept.clips;
    this.#videosAt = this.#clipsAt = kept.at;
    this.live = kept.live;
    this.liveCheckedAt = kept.liveCheckedAt;
    if (this.liveCheckedAt === null) await this.refreshLive();
  }

  /** 두 목록을 오류 없이 다 받은 때. 하나라도 아니면 0 */
  get #at(): number {
    const { videosLoading, clipsLoading, videosError, clipsError } = this;
    return videosLoading || clipsLoading || videosError || clipsError ? 0 : Math.min(this.#videosAt, this.#clipsAt);
  }

  #keep() {
    const id = this.current?.channelId;
    if (!id) return;
    const at = this.#at;
    if (at && this.videos && this.clips) this.#kept.set(id, { videos: this.videos, clips: this.clips, live: this.live, liveCheckedAt: this.liveCheckedAt, at });
    else this.#kept.delete(id);
  }

  #clear() {
    this.#gen++;
    this.videos = this.videosError = null;
    this.clips = this.clipsError = this.clipsMoreError = null;
    this.live = this.liveError = this.liveCheckedAt = null;
    this.videosLoading = this.clipsLoading = this.clipsMoreLoading = this.liveLoading = false;
    this.#videosAt = this.#clipsAt = 0;
  }

  /** 잠기면 비운다: 다음에 로그인한 사람에게 앞 사람의 채널이 보이지 않게 */
  reset(): void {
    this.#clear();
    this.#kept.clear();
    this.#dropWant();
    this.#listSeq++;
    this.list = [];
    this.current = null;
    this.listError = null;
    this.listLoading = false;
    this.#prefer = undefined;
    this.ready = false;
    this.lost = false;
    this.#losing = null;
  }

  /** 영상·클립·방송 상태를 다시 부른다. 채널 목록을 못 읽어 볼 채널이 없으면 그것부터 읽는다 */
  async refresh(): Promise<void> {
    if (this.current) return this.#loadAll();
    if (this.listError && !this.listLoading) await this.load();
  }

  async #loadAll(): Promise<void> {
    await Promise.all([this.#loadVideos(), this.#loadClips(), this.refreshLive()]);
  }

  /** 사용자가 다시 불러온다(단추·F5). 막 받았으면 부르지 않는다. 오류가 있으면 바로 다시 부른다 */
  async again(): Promise<void> {
    if (Date.now() - this.#at >= AGAIN_MS) await this.refresh();
  }

  /** 지금도 그 채널의 그 차례인가 */
  #live(gen: number, channelId: string): boolean {
    return gen === this.#gen && channelId === this.current?.channelId;
  }

  async #loadVideos() {
    const id = this.current?.channelId;
    if (!id || this.videosLoading) return;
    const gen = this.#gen;
    this.videosLoading = true;
    try {
      const v = await api.listChannelVideos(id);
      if (gen !== this.#gen || v.channelId !== id) return;
      this.videos = v;
      this.videosError = v.error;
      this.#videosAt = v.error ? 0 : Date.now();
      // 끝까지 새로 받은 목록이어야 "이 번호가 사라졌다"고 말할 수 있다
      if (!v.error && !v.truncated) void api.linkChannelLibrary(id).catch(() => {});
    } catch (e) {
      if (!this.#live(gen, id)) return;
      this.#videosAt = 0;
      if (!this.#lose(e as AppError)) this.videosError = e as AppError;
    } finally {
      if (gen === this.#gen) this.videosLoading = false;
    }
  }

  /** 클립. 여러 쪽을 펼쳐 두었으면 그만큼 다시 부른다: 첫 쪽만 남으면 보던 자리가 사라진다 */
  async #loadClips() {
    const id = this.current?.channelId;
    if (!id || this.clipsLoading) return;
    const gen = this.#gen;
    this.clipsLoading = true;
    try {
      const shown = this.clips?.clips ?? [];
      let c = await api.listChannelClips(id, null);
      if (gen !== this.#gen || c.channelId !== id) return;
      let moreError: AppError | null = null;
      while (!c.error && c.nextCursor && c.clips.length < shown.length) {
        try {
          const page = await api.listChannelClips(id, c.nextCursor);
          if (gen !== this.#gen || page.channelId !== id) return;
          moreError = page.error;
          if (!moreError) {
            const had = c.clips.length;
            c = { ...page, clips: joinClips(c.clips, page.clips) };
            // 늘지 않는 쪽이 이어지면 끝없이 부른다
            if (c.clips.length === had) break;
          }
        } catch (e) {
          if (!this.#live(gen, id)) return;
          if (this.#lose(e as AppError)) return;
          moreError = e as AppError;
        }
        if (moreError) {
          // 다 부르지 못했다: 보이던 것은 두고, 못 부른 데서부터 다시 부를 수 있게 한다
          c = { ...c, clips: joinClips(c.clips, shown) };
          break;
        }
      }
      this.clips = c;
      this.clipsError = c.error;
      this.#clipsAt = c.error || moreError ? 0 : Date.now();
      this.clipsMoreError = moreError;
    } catch (e) {
      if (!this.#live(gen, id)) return;
      this.#clipsAt = 0;
      if (!this.#lose(e as AppError)) this.clipsError = e as AppError;
    } finally {
      if (gen === this.#gen) this.clipsLoading = false;
    }
  }

  /** 클립 다음 쪽. 한 번에 하나만 부른다 */
  async loadMoreClips(): Promise<void> {
    const id = this.current?.channelId;
    const cursor = this.clips?.nextCursor;
    if (!id || !cursor || this.clipsLoading || this.clipsMoreLoading) return;
    const gen = this.#gen;
    this.clipsMoreLoading = true;
    this.clipsMoreError = null;
    try {
      let page: ChannelClipsDto;
      let restart = false;
      try {
        page = await api.listChannelClips(id, cursor);
      } catch (e) {
        // 셸이 준 적 없는 커서다(앱을 다시 켬): 첫 쪽부터 다시 부르고 보이던 것과 합친다
        if ((e as AppError).code !== 'invalidInput' || gen !== this.#gen) throw e;
        restart = true;
        page = await api.listChannelClips(id, null);
      }
      // 그사이 첫 쪽을 다시 불렀으면 이 쪽은 옛 목록의 다음이다
      if (gen !== this.#gen || page.channelId !== id || this.clips?.nextCursor !== cursor) return;
      if (page.error) {
        this.clipsMoreError = page.error;
        return;
      }
      const shown = this.clips.clips;
      const [head, tail] = restart ? [page.clips, shown] : [shown, page.clips];
      this.clips = { ...page, clips: joinClips(head, tail) };
    } catch (e) {
      if (this.#live(gen, id) && !this.#lose(e as AppError)) this.clipsMoreError = e as AppError;
    } finally {
      if (gen === this.#gen) this.clipsMoreLoading = false;
    }
  }

  #liveAsk: Promise<void> = Promise.resolve();
  /**
   * 방송 상태. 맡은 채널이면 부르지 않는다(녹화할 수 없어 쓸 데가 없다). 이미 묻는 중이면 그 답을 함께 기다린다:
   * 부른 뒤의 일을 알아야 하면 끝난 다음 한 번 더 부른다
   */
  refreshLive(): Promise<void> {
    if (!this.current?.own) return Promise.resolve();
    if (!this.liveLoading) this.#liveAsk = this.#askLive(this.current.channelId);
    return this.#liveAsk;
  }

  async #askLive(id: string): Promise<void> {
    const gen = this.#gen;
    this.liveLoading = true;
    try {
      const s = await api.channelLiveStatus(id);
      if (gen !== this.#gen || s.channelId !== id) return;
      this.live = s.live;
      this.liveError = null;
      this.liveCheckedAt = Date.now();
    } catch (e) {
      if (this.#live(gen, id) && !this.#lose(e as AppError)) this.liveError = e as AppError;
    } finally {
      if (gen === this.#gen) this.liveLoading = false;
    }
  }

  /** 이 채널을 더 볼 수 없다는 답이면 본인 채널로 옮긴다. 옮기기 시작했으면 참(그 오류는 보이지 않는다) */
  #lose(e: AppError): boolean {
    const cur = this.current;
    if (e.code !== 'notOwnContent' || !cur || cur.own) return false;
    const gen = this.#gen;
    if (this.#losing === gen) return true;
    this.#losing = gen;
    // 목록을 못 읽었거나 더 새 부름이 대신했어도 옮긴다: 남으면 오류도 목록도 없는 빈 화면이다
    void this.#readList().then(async () => {
      if (this.#losing === gen) this.#losing = null;
      // 그사이 다른 채널에 다녀왔으면 이 거부는 지난 일이다
      if (gen !== this.#gen) return;
      // 다시 부른 목록에 아직 있어도 머물지 않는다: 방금 거부됐다
      const to = this.list.find((c) => c.own) ?? this.list.find((c) => c.channelId !== cur.channelId) ?? null;
      this.lost = true;
      await this.#open(to);
    });
    return true;
  }
}

export const channels = new ChannelsStore();

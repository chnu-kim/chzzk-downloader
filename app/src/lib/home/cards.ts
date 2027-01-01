// 채널 홈의 카드 계산(계약 30 마-5, 레인 H). DOM·스토어를 읽지 않는다.
import type { ChannelClipsDto, ChannelVideosDto, ContentRef, JobDto, JobId, JobStatus, LibraryFileState, LibraryRecordDto } from '../bindings';
import { parseKstDay, parseKstWall, type Wall, wallOf } from '../format/date';
import { matches } from '../library/search';
import { isRecording, videoStatus, type VideoStatus } from '../library/status';

export type Filter = 'all' | VideoStatus;
export type HomeSort = 'published' | 'finished';
export type CardAction = 'download' | 'job' | 'folder' | 'files';
export type FileStateOf = (id: number) => LibraryFileState | null;
/** 카드가 작업에서 보는 것. 진행률은 넣지 않는다: 진행 이벤트마다 모든 카드를 다시 계산하지 않게 */
export type CardJob = Pick<JobDto, 'id' | 'status' | 'content' | 'createdAt' | 'finishedAt'>;

export interface Card {
  /** `v123`·`cABC` */
  key: string;
  ref: ContentRef;
  title: string;
  kind: 'replay' | 'upload' | 'clip';
  date: Wall | null;
  /** 게시한 때(unix 초). 모르는 기록은 받은 때 */
  order: number;
  durationSecs: number | null;
  thumb: string | null;
  /** 기록이 남긴 그림. 목록의 그림이 없거나 실패하면 쓴다 */
  savedThumb: string | null;
  status: VideoStatus;
  /** 치지직 목록에서 사라졌다 */
  gone: boolean;
  /** 녹화가 아닌 기록, 최근 먼저 */
  records: LibraryRecordDto[];
  recordings: LibraryRecordDto[];
  job: { id: JobId; status: JobStatus } | null;
  lastFinishedAt: number | null;
}

/** 카드 아래 줄의 종류와 수. 글은 컴포넌트가 만든다 */
export type Note =
  | { kind: 'notFound' }
  /** 그 자리에 다른 영상이 있다. 내 파일의 줄과 같은 말을 한다 */
  | { kind: 'different' }
  | { kind: 'someMissing'; total: number; missing: number }
  | { kind: 'drive'; drive: string }
  | { kind: 'ranges'; count: number }
  | { kind: 'files'; count: number }
  | { kind: 'gone' }
  | { kind: 'recorded' };

const KST_MIN = 540;

function wallSecs(w: Wall | null): number | null {
  return w && Date.UTC(w.y, w.mo - 1, w.d, w.h, w.mi) / 1000 - KST_MIN * 60;
}

function keyOf(ref: ContentRef): string {
  return ref.kind === 'video' ? `v${ref.videoNo}` : ref.kind === 'clip' ? `c${ref.clipId}` : `l${ref.channelId}`;
}

/** 목록의 영상·클립에서 카드가 쓰는 것 */
type Listed = Pick<Card, 'key' | 'ref' | 'title' | 'kind' | 'date' | 'durationSecs' | 'thumb'> & { published: number | null };

/** 치지직에서 받은 목록. `fresh`: 새로 끝까지 받아서 "여기 없으면 사라졌다"고 말할 수 있다 */
interface Source {
  items: Listed[];
  fresh: boolean;
  fetchedAt: number;
}

function videoSource(list: ChannelVideosDto | null): Source {
  const items = (list?.videos ?? []).map((v): Listed => {
    const secs = v.publishedMs === null ? null : v.publishedMs / 1000;
    const date = parseKstWall(v.publishDate) ?? (secs === null ? null : wallOf(secs, KST_MIN));
    return {
      key: `v${v.videoNo}`,
      ref: { kind: 'video', videoNo: v.videoNo },
      title: v.title,
      kind: v.replay ? 'replay' : 'upload',
      date,
      durationSecs: v.durationSecs,
      thumb: v.thumbnail,
      published: secs ?? wallSecs(date),
    };
  });
  return { items, fresh: list !== null && list.error === null && !list.truncated, fetchedAt: list?.fetchedAt ?? 0 };
}

function clipSource(list: ChannelClipsDto | null, done: boolean): Source {
  const items = (list?.clips ?? []).map((c): Listed => {
    const date = parseKstWall(c.createdDate);
    return {
      key: `c${c.clipId}`,
      ref: { kind: 'clip', clipId: c.clipId },
      title: c.title,
      kind: 'clip',
      date,
      durationSecs: c.durationSecs,
      thumb: c.thumbnail,
      published: wallSecs(date),
    };
  });
  return { items, fresh: done && list !== null && list.error === null && !list.truncated, fetchedAt: list?.fetchedAt ?? 0 };
}

/** 기록이 붙을 수 있는 카드. 번호가 바뀐 영상이면 새 번호가 먼저다 */
function keysOf(r: LibraryRecordDto): string[] {
  const key = keyOf(r.content);
  return r.linkedVideo === null ? [key] : [...new Set([`v${r.linkedVideo}`, key])];
}

function isFrom(r: LibraryRecordDto, channelId: string | undefined): boolean {
  return r.channelId !== null && r.channelId.toLowerCase() === channelId?.toLowerCase();
}

/** 목록에 없는 영상이 치지직에서 사라졌는가. 목록을 받은 뒤에 다운로드했으면(`finishedAt`은 가장 최근 것) 그 뒤에 올라온 영상일 수 있다 */
function goneFrom(src: Source, finishedAt: number): boolean {
  return src.fresh && finishedAt < src.fetchedAt;
}

/** 이 기록의 영상이 치지직에서 사라진 것이 분명한가. 카드의 `gone`과 같은 판정이다. `finishedAt`: 같은 영상을 마지막으로 다운로드한 때 */
export function recordGone(r: LibraryRecordDto, finishedAt: number, videos: ChannelVideosDto | null, clips: ChannelClipsDto | null, clipsDone: boolean): boolean {
  const clip = r.content.kind === 'clip';
  const src = clip ? clipSource(clips, clipsDone) : videoSource(videos);
  const keys = keysOf(r);
  return isFrom(r, (clip ? clips : videos)?.channelId) && !src.items.some((it) => keys.includes(it.key)) && goneFrom(src, finishedAt);
}

/** 카드에 보일 작업의 차례. 작을수록 먼저이고, 없으면 카드에 보이지 않는다 */
const JOB_RANK: Partial<Record<JobStatus, number>> = { running: 0, pausing: 0, failed: 1, paused: 2, interrupted: 2, queued: 3 };

/** 막 끝나 아직 기록에 없는 작업. 기록을 다시 읽을 때까지 남긴다: 그 사이 카드가 받지 않은 것으로 보이지 않게 */
const JUST_DONE = 4;

/** 콘텐츠마다 하나: 급한 것, 같으면 나중에 넣은 것 */
function jobsByContent(jobs: readonly CardJob[], records: readonly LibraryRecordDto[] | null, readAt: number): Map<string, CardJob> {
  const best = new Map<string, CardJob>();
  const listed = new Set(records?.map((r) => r.jobId));
  const rankOf = (j: CardJob) => JOB_RANK[j.status] ?? (j.status === 'completed' && (j.finishedAt ?? 0) >= readAt && !listed.has(j.id) ? JUST_DONE : undefined);
  for (const j of jobs) {
    const rank = rankOf(j);
    if (rank === undefined) continue;
    const key = keyOf(j.content);
    const cur = best.get(key);
    const curRank = cur ? rankOf(cur)! : Infinity;
    if (rank < curRank || (rank === curRank && j.createdAt >= cur!.createdAt)) best.set(key, j);
  }
  return best;
}

function push<K, V>(m: Map<K, V[]>, k: K, v: V) {
  const list = m.get(k);
  if (list) list.push(v);
  else m.set(k, [v]);
}

/** 목록에 없는 기록으로 만드는 카드의 값. `r`은 그 영상의 가장 최근 기록 */
function fromRecord(key: string, records: readonly LibraryRecordDto[]): Listed {
  const [r] = records;
  const date = parseKstDay(records.find((x) => x.publishedAt)?.publishedAt);
  const replay = r.broadcastAt !== null || r.playbackKind === 'liveRewindHls';
  return {
    key,
    ref: r.content.kind === 'video' ? { kind: 'video', videoNo: r.linkedVideo ?? r.content.videoNo } : r.content,
    title: r.title,
    kind: r.content.kind === 'clip' ? 'clip' : replay ? 'replay' : 'upload',
    date,
    durationSecs: records.find((x) => x.durationSecs !== null)?.durationSecs ?? null,
    thumb: null,
    published: wallSecs(date),
  };
}

function merge(kind: 'video' | 'clip', src: Source, records: readonly LibraryRecordDto[] | null, jobs: readonly CardJob[], channelId: string, readAt: number): Card[] {
  const listed = new Map<string, Listed>();
  for (const it of src.items) if (!listed.has(it.key)) listed.set(it.key, it);

  const own = new Map<string, LibraryRecordDto[]>();
  const recorded = new Map<string, LibraryRecordDto[]>();
  const absent = new Map<string, LibraryRecordDto[]>();
  for (const r of [...(records ?? [])].sort((a, b) => b.finishedAt - a.finishedAt)) {
    if (isRecording(r)) {
      if (r.linkedVideo !== null) push(recorded, `v${r.linkedVideo}`, r);
      continue;
    }
    if (r.content.kind !== kind) continue;
    const keys = keysOf(r);
    const at = keys.filter((k) => listed.has(k));
    // 목록에 있는 영상에는 채널을 보지 않고 붙인다: 폴더에서 찾은 파일은 채널을 모른다
    for (const k of at) push(own, k, r);
    if (at.length === 0 && isFrom(r, channelId)) push(absent, keys[0], r);
  }

  const work = jobsByContent(jobs, records, readAt);
  const card = (it: Listed, order: number, recs: LibraryRecordDto[], gone: boolean): Card => {
    const { published: _, ...rest } = it;
    const j = work.get(it.key);
    const status = videoStatus(recs);
    return {
      ...rest,
      order,
      savedThumb: recs.find((r) => r.thumb)?.thumb ?? null,
      // 클립은 구간을 고를 수 없어 '일부만'이 없다
      status: kind === 'clip' && status === 'part' ? 'full' : status,
      gone,
      records: recs,
      recordings: recorded.get(it.key) ?? [],
      job: j ? { id: j.id, status: j.status } : null,
      lastFinishedAt: recs[0]?.finishedAt ?? null,
    };
  };

  const cards: Card[] = [];
  let last = Infinity;
  for (const it of listed.values()) {
    // 게시일을 모르는 항목은 치지직이 준 자리를 지킨다
    last = it.published ?? last;
    cards.push(card(it, last, own.get(it.key) ?? [], false));
  }
  for (const [key, recs] of absent) {
    const it = fromRecord(key, recs);
    cards.push(card(it, it.published ?? recs[0].finishedAt, recs, goneFrom(src, recs[0].finishedAt)));
  }
  return sortCards(cards, 'published');
}

/** `readAt`: `records`를 읽은 때(unix 초). 그 뒤에 끝난 작업은 카드에 남는다 */
export function videoCards(
  list: ChannelVideosDto | null,
  records: readonly LibraryRecordDto[] | null,
  jobs: readonly CardJob[],
  channelId: string,
  readAt = Infinity,
): Card[] {
  return merge('video', videoSource(list), records, jobs, channelId, readAt);
}

/** `done`: 더 부를 쪽이 없다 */
export function clipCards(
  list: ChannelClipsDto | null,
  done: boolean,
  records: readonly LibraryRecordDto[] | null,
  jobs: readonly CardJob[],
  channelId: string,
  readAt = Infinity,
): Card[] {
  return merge('clip', clipSource(list, done), records, jobs, channelId, readAt);
}

export function filterCards(cards: readonly Card[], filter: Filter, query: string): Card[] {
  return cards.filter((c) => (filter === 'all' || c.status === filter) && matches(c.title, query));
}

/** 거르기마다 찾는 말에 맞는 수 */
export function countCards(cards: readonly Card[], query: string): Record<Filter, number> {
  const n = { all: 0, none: 0, part: 0, full: 0 };
  for (const c of cards) {
    if (!matches(c.title, query)) continue;
    n.all++;
    n[c.status]++;
  }
  return n;
}

export function sortCards(cards: readonly Card[], sort: HomeSort): Card[] {
  // 목록 맨 앞에서 날짜를 모르면 order가 무한대다. 둘을 빼면 NaN이라 견주기만 한다
  const byOrder = (a: Card, b: Card) => (a.order === b.order ? 0 : a.order < b.order ? 1 : -1);
  if (sort === 'published') return [...cards].sort(byOrder);
  return [...cards].sort((a, b) => (b.lastFinishedAt ?? 0) - (a.lastFinishedAt ?? 0) || byOrder(a, b));
}

/** 파일이 그 자리에 없거나 다른 영상이다. 아직 모르는 것은 문제로 보지 않는다 */
function lost(state: LibraryFileState | null): boolean {
  return state === 'missing' || state === 'different';
}

/** 그 파일의 폴더를 바로 열 수 있는가 */
function reachable(state: LibraryFileState | null): boolean {
  return !lost(state) && state !== 'driveMissing';
}

export function cardAction(card: Card, fileState: FileStateOf): CardAction {
  if (card.job) return 'job';
  if (!card.gone) return 'download';
  return card.records.length === 1 && reachable(fileState(card.records[0].id)) ? 'folder' : 'files';
}

/** 주 동작 왼쪽의 폴더 단추. 없으면 줄이나 주 동작이 대신한다 */
export function cardFolder(card: Card, fileState: FileStateOf): 'folder' | 'files' | null {
  if (card.status !== 'full' || card.job || card.gone) return null;
  const states = card.records.map((r) => fileState(r.id));
  if (states.some(lost)) return null;
  return states.length === 1 && reachable(states[0]) ? 'folder' : 'files';
}

export function cardNotes(card: Card, fileState: FileStateOf): Note[] {
  const notes: Note[] = [];
  const total = card.records.length;
  const gone = card.records.map((r) => fileState(r.id)).filter(lost);
  const missing = gone.length;
  const some = missing > 0 && missing < total;
  if (some) notes.push({ kind: 'someMissing', total, missing });
  else if (missing > 0) notes.push({ kind: gone.every((s) => s === 'different') ? 'different' : 'notFound' });
  for (const drive of new Set(card.records.filter((r) => fileState(r.id) === 'driveMissing').map((r) => r.drive ?? ''))) notes.push({ kind: 'drive', drive });
  if (card.status === 'part') notes.push({ kind: card.records.every((r) => r.range !== null && !r.audioOnly) ? 'ranges' : 'files', count: total });
  else if (total > 1 && !some) notes.push({ kind: 'files', count: total });
  if (card.gone) notes.push({ kind: 'gone' });
  if (card.recordings.length > 0) notes.push({ kind: 'recorded' });
  return notes;
}

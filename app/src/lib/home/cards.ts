// 채널 홈의 카드 계산(계약 30 마-5, 레인 H). DOM·스토어를 읽지 않는다. 지금은 자리만 있다.
import type { ChannelClipsDto, ChannelVideosDto, ContentRef, JobDto, JobId, JobStatus, LibraryFileState, LibraryRecordDto } from '../bindings';
import type { Wall } from '../format/date';
import type { VideoStatus } from '../library/status';

export type Filter = 'all' | VideoStatus;
export type HomeSort = 'published' | 'finished';
export type CardAction = 'download' | 'job' | 'folder' | 'files';
export type FileStateOf = (id: number) => LibraryFileState | null;
/** 카드가 작업에서 보는 것. 진행률은 넣지 않는다: 진행 이벤트마다 모든 카드를 다시 계산하지 않게 */
export type CardJob = Pick<JobDto, 'id' | 'status' | 'content' | 'createdAt'>;

export interface Card {
  /** `v123`·`cABC` */
  key: string;
  ref: ContentRef;
  title: string;
  kind: 'replay' | 'upload' | 'clip';
  date: Wall | null;
  order: number;
  durationSecs: number | null;
  thumb: string | null;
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
  | { kind: 'someMissing'; total: number; missing: number }
  | { kind: 'drive'; drive: string }
  | { kind: 'ranges'; count: number }
  | { kind: 'files'; count: number }
  | { kind: 'gone' }
  | { kind: 'recorded' };

export function videoCards(_list: ChannelVideosDto | null, _records: readonly LibraryRecordDto[] | null, _jobs: readonly CardJob[], _channelId: string): Card[] {
  return [];
}

/** `done`: 더 부를 쪽이 없다 */
export function clipCards(
  _list: ChannelClipsDto | null,
  _done: boolean,
  _records: readonly LibraryRecordDto[] | null,
  _jobs: readonly CardJob[],
  _channelId: string,
): Card[] {
  return [];
}

export function filterCards(cards: readonly Card[], _filter: Filter, _query: string): Card[] {
  return [...cards];
}

export function countCards(cards: readonly Card[], _query: string): Record<Filter, number> {
  return { all: cards.length, none: 0, part: 0, full: 0 };
}

export function sortCards(cards: readonly Card[], _sort: HomeSort): Card[] {
  return [...cards];
}

export function cardAction(_card: Card, _fileState: FileStateOf): CardAction {
  return 'download';
}

export function cardNotes(_card: Card, _fileState: FileStateOf): Note[] {
  return [];
}

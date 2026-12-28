// 내 파일의 날 묶음·차례·거르기(app.md 구현 중 변경 990). 모두 순수 함수다.
import type { LibraryRecordDto } from '../bindings';
import { t } from '../copy/ko';
import { dayNumber, formatMonthDay, parseKstDay, wallOf, type Wall } from '../format/date';
import { localOffsetMin } from '../when';
import { matches } from './search';
import { isRecording } from './status';

export type FileSort = 'finished' | 'broadcast' | 'size';
export type RecordKind = 'video' | 'clip' | 'recording';

export interface DayGroup {
  /** `{#each}` 열쇠 */
  key: string;
  day: Wall;
  /** 오늘·어제·`12월 13일` */
  name: string;
  records: LibraryRecordDto[];
  /** 크기를 아는 것만 더한 값. 하나도 모르면 null */
  bytes: number | null;
}

/** 방송 날짜는 치지직이 적는 대로 늘 한국 시각이다. 녹화를 시작한 때도 같은 시계로 읽어야 같은 방송이 같은 날이 된다 */
const KST_MIN = 540;

export function dayName(w: Wall, now: Wall): string {
  const ago = dayNumber(now.y, now.mo, now.d) - dayNumber(w.y, w.mo, w.d);
  return ago === 0 ? t('files.today') : ago === 1 ? t('files.yesterday') : formatMonthDay(w, now);
}

/** 크기를 아는 것만 더한다. 하나도 모르면 null */
export function totalBytes(records: readonly LibraryRecordDto[]): number | null {
  return records.reduce<number | null>((sum, r) => (r.bytes === null ? sum : (sum ?? 0) + r.bytes), null);
}

/** 다운로드한 날마다 묶는다. `now`는 이 컴퓨터의 벽시계. 차례는 받은 그대로다 */
export function groupByDay(records: readonly LibraryRecordDto[], now: Wall, offsetMin: number = localOffsetMin()): DayGroup[] {
  const groups = new Map<string, DayGroup>();
  for (const r of records) {
    const day = wallOf(r.finishedAt, offsetMin);
    const key = `${day.y}-${day.mo}-${day.d}`;
    const g = groups.get(key);
    if (g) g.records.push(r);
    else groups.set(key, { key, day, name: dayName(day, now), records: [r], bytes: null });
  }
  for (const g of groups.values()) g.bytes = totalBytes(g.records);
  return [...groups.values()];
}

/** 방송한 날. 모르면 올린 날(`published`), 둘 다 모르면 null */
export function broadcastDay(r: LibraryRecordDto): { kind: 'broadcast' | 'published'; day: Wall } | null {
  const started = r.live?.startedAt ?? null;
  const day = parseKstDay(r.broadcastAt) ?? (started === null ? null : wallOf(started, KST_MIN));
  if (day) return { kind: 'broadcast', day };
  const published = parseKstDay(r.publishedAt);
  return published && { kind: 'published', day: published };
}

function broadcastKey(r: LibraryRecordDto): number | null {
  const w = broadcastDay(r)?.day;
  return w ? (dayNumber(w.y, w.mo, w.d) * 24 + w.h) * 60 + w.mi : null;
}

const SORT_KEY: Record<FileSort, (r: LibraryRecordDto) => number | null> = {
  finished: (r) => r.finishedAt,
  broadcast: broadcastKey,
  size: (r) => r.bytes,
};

/** 큰 값부터. 값을 모르면 끝이고, 같으면 최근에 받은 것부터 */
export function sortFiles(records: readonly LibraryRecordDto[], sort: FileSort): LibraryRecordDto[] {
  const keyOf = SORT_KEY[sort];
  return records
    .map((r) => ({ r, key: keyOf(r) ?? -Infinity }))
    .sort((a, b) => (a.key === b.key ? 0 : b.key > a.key ? 1 : -1) || b.r.finishedAt - a.r.finishedAt || b.r.id - a.r.id)
    .map((x) => x.r);
}

export function kindOf(r: LibraryRecordDto): RecordKind {
  return isRecording(r) ? 'recording' : r.content.kind === 'clip' ? 'clip' : 'video';
}

export interface ChannelIndex {
  /** 이름 순 */
  options: { key: string; name: string }[];
  /** 그 기록이 속한 선택지. 채널을 전혀 모르면 null */
  keyOf(r: LibraryRecordDto): string | null;
}

/** 채널 거르기의 선택지. 이름을 바꾼 채널은 번호로 하나가 되고, 번호를 모르는 기록은 이름으로 찾아 넣는다 */
export function channelIndex(records: readonly LibraryRecordDto[]): ChannelIndex {
  const names = new Map<string, string>();
  const byName = new Map<string, string>();
  for (const r of sortFiles(records, 'finished')) {
    if (r.channelId === null || !r.channelName) continue;
    const key = `id:${r.channelId}`;
    if (!names.has(key)) names.set(key, r.channelName);
    if (!byName.has(r.channelName)) byName.set(r.channelName, key);
  }
  for (const r of records) {
    if (r.channelId !== null || !r.channelName || byName.has(r.channelName)) continue;
    const key = `name:${r.channelName}`;
    byName.set(r.channelName, key);
    names.set(key, r.channelName);
  }
  return {
    options: [...names].map(([key, name]) => ({ key, name })).sort((a, b) => a.name.localeCompare(b.name, 'ko')),
    keyOf: (r) => (r.channelId !== null && names.has(`id:${r.channelId}`) ? `id:${r.channelId}` : (byName.get(r.channelName) ?? null)),
  };
}

/** 마지막 경로 조각. 다른 OS에서 온 경로도 읽는다 */
export function fileName(path: string): string {
  return path.slice(Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1);
}

const pad = (n: number) => String(n).padStart(2, '0');

/** 찾는 말이 제목·채널·파일 이름 가운데 하나에 있는가. 숫자가 있으면 방송한 날로도 찾는다. 칸을 이어 붙이지 않는다 */
export function matchesFile(r: LibraryRecordDto, query: string): boolean {
  const fields = [r.title, r.channelName, fileName(r.output)];
  const day = /\d/.test(query) ? broadcastDay(r)?.day : null;
  // 앞 둘은 20261209·1209, 뒤는 화면에 적힌 "12. 9."
  if (day) fields.push(`${day.y}${pad(day.mo)}${pad(day.d)}`, `${pad(day.mo)}${pad(day.d)}`, `${day.mo}${day.d}`);
  return fields.some((f) => matches(f, query));
}

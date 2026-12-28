// 내 파일 줄과 파일 창의 글(app.md 구현 중 변경 990). 모두 순수 함수다.
import type { LibraryFileState, LibraryRecordDto, ScanResultDto } from '../../bindings';
import { t } from '../../copy/ko';
import { formatShortDate, wallOf, type Wall } from '../../format/date';
import { cleanDisplayText } from '../../format/display';
import { statusLine } from '../../jobs';
import { broadcastDay, dayName, fileName, kindOf } from '../../library/group';
import { rangeChip } from '../../receive';
import { localOffsetMin } from '../../when';

/** 보일 제목. 비었으면 확장자를 뺀 파일 이름 */
export function titleOf(r: LibraryRecordDto): string {
  return cleanDisplayText(r.title) || cleanDisplayText(fileName(r.output).replace(/\.[^.]+$/, ''));
}

/** 구분자 뒤에서 나눈다(그 자리에서만 줄을 바꾼다). 이으면 원래 경로다 */
export function pathParts(path: string): string[] {
  return path.match(/[^\\/]*[\\/]+|[^\\/]+$/g) ?? [path];
}

/** 전체 · 구간 1:05:00~1:12:30 · 일부만 · 클립 · 녹화 */
export function whatText(r: LibraryRecordDto): string {
  const kind = kindOf(r);
  if (kind === 'recording') return t('files.recording');
  if (kind === 'clip') return t('kind.clip');
  if (r.range) return `${t('range.label')} ${rangeChip(r.range)}`;
  return r.rangeUnknown ? t('home.filter.part') : t('files.whole');
}

/** 화질. 폴더에서 찾은 파일은 모르므로 null */
export function qualityOf(r: LibraryRecordDto): string | null {
  return r.audioOnly ? t('quality.audioOnly') : r.qualityLabel || null;
}

/** 다운로드한 날. 녹화는 녹화한 날 */
function finishedText(r: LibraryRecordDto, day: string): string {
  return t(kindOf(r) === 'recording' ? 'files.day.recorded' : 'files.day.downloaded', { day });
}

export interface RowMetaOptions {
  state?: LibraryFileState | null;
  /** 다운로드한 날도 적는다(날로 묶지 않은 차례) */
  day?: boolean;
  offsetMin?: number;
}

/** 채널 · 방송한 날 · (다운로드한 날) · 드라이브. 모르는 조각은 뺀다 */
export function rowMeta(r: LibraryRecordDto, now: Wall, { state = null, day = false, offsetMin = localOffsetMin() }: RowMetaOptions = {}): string[] {
  const parts: string[] = [];
  const channel = cleanDisplayText(r.channelName);
  if (channel) parts.push(channel);
  const b = broadcastDay(r);
  if (b) parts.push(t(b.kind === 'broadcast' ? 'meta.liveDate' : 'meta.publishDate', { date: formatShortDate(b.day, now) }));
  if (day) parts.push(finishedText(r, dayName(wallOf(r.finishedAt, offsetMin), now)));
  // 그 자리에 파일이 없으면 드라이브도 틀린 말일 수 있다
  if (r.drive !== null && state !== 'missing' && state !== 'different') parts.push(t('files.drive', { drive: cleanDisplayText(r.drive) }));
  return parts;
}

/** 파일 창의 기록 한 줄: 전체 · 1080p · 12. 23. 다운로드 */
export function windowLine(r: LibraryRecordDto, now: Wall, offsetMin: number = localOffsetMin()): string {
  const what = kindOf(r) === 'recording' ? t('kind.live') : whatText(r);
  const day = finishedText(r, formatShortDate(wallOf(r.finishedAt, offsetMin), now));
  // 줄이 바뀌면 날짜 조각이 통째로 내려간다
  return statusLine([what, qualityOf(r), day.replace(/ /g, '\u00a0')].filter((p) => p !== null));
}

/** 녹화한 파일의 설명: 빠진 곳, 끝난 까닭 */
export function notesOf(r: LibraryRecordDto): string[] {
  const end = r.live?.end;
  if (!end) return [];
  const notes: string[] = [];
  if ((end.gaps ?? 0) > 0) notes.push(t('job.live.gaps.help'));
  if (end.reason === 'stopped') notes.push(t('job.live.end.stopped.body'));
  if (end.reason === 'other') notes.push(t('job.live.end.other.body'));
  return notes;
}

/** 폴더에서 찾기의 결과 토스트. 여러 문장이면 마지막 마침표만 뗀다(content.md §3.2) */
export function scanMessage(res: ScanResultDto): string {
  const parts = [res.linked > 0 ? t('files.scan.done', { n: res.linked }) : t('files.scan.none')];
  if (res.noAddress > 0) parts.push(t('files.scan.noAddress', { n: res.noAddress }));
  if (res.truncated) parts.push(t('files.scan.truncated'));
  return parts.map((p) => p.replace(/\.$/, '')).join('. ');
}

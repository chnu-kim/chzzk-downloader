// 녹화한 방송 카드(ADR-0810). DOM·스토어를 읽지 않는다.
import type { JobDto, LibraryRecordDto } from '../bindings';
import { t } from '../copy/ko';
import { formatMonthDay, formatTimeOfDay, parseKstDay, parseKstWall, wallOf, type Wall } from '../format/date';
import { cleanDisplayText } from '../format/display';
import { formatSpan } from '../format/duration';
import { isFinishing, isRecordingOf } from './nowState';

/** 끝난 녹화(기록)이거나, 받은 부분이 남은 채 끊긴 녹화(작업)다 */
export type RecordedCard = { key: string; title: string } & ({ record: LibraryRecordDto; job: null } | { record: null; job: JobDto });

const KST_OFFSET_MIN = 540;
const DAY_SECS = 86_400;

/** 정리하고 나면 비는 제목은 종류로 부른다(영상 카드·다운로드 창과 같다) */
const shownTitle = (title: string) => cleanDisplayText(title) || t('kind.live');

/** 받은 부분이 남아 멈췄거나 그것을 마무리하는 녹화인가. 받은 것이 없으면 파일도 기록도 없어 카드가 아니다 */
function isLeftover(j: JobDto): boolean {
  if (j.status === 'interrupted' || j.status === 'paused' || j.status === 'failed') return (j.partialBytes ?? 0) > 0;
  return isFinishing(j);
}

/**
 * 최근 방송부터, 같은 방송 안에서는 늦게 시작한 녹화부터. `settling`은 마무리가 막 끝나 아직 기록이 오지 않은 작업이다:
 * 그 짧은 사이 카드가 사라졌다 돌아오지 않게 그대로 둔다.
 */
export function recordedCards(
  records: readonly LibraryRecordDto[] | null,
  jobs: readonly JobDto[],
  channelId: string,
  settling: ReadonlySet<number> = new Set(),
): RecordedCard[] {
  const cards: RecordedCard[] = [];
  // 열쇠는 작업 번호 하나를 카드 하나가 갖는다: 작업 목록이 깨져 번호가 다시 1부터 매겨지면 옛 기록과 번호가 겹친다
  const taken = new Set<string>();
  const recs = (records ?? []).filter((r) => r.content.kind === 'live' && (r.channelId ?? r.content.channelId) === channelId);
  const madeBy = (j: JobDto) => recs.some((r) => r.jobId === j.id && r.finishedAt >= j.createdAt);
  for (const j of jobs) {
    if (!isRecordingOf(j, channelId) || !(isLeftover(j) || settling.has(j.id)) || madeBy(j)) continue;
    const key = `job:${j.id}`;
    taken.add(key);
    cards.push({ key, title: shownTitle(j.title), record: null, job: j });
  }
  for (const r of recs) {
    const own = `job:${r.jobId}`;
    const key = r.jobId === null || taken.has(own) ? `rec:${r.id}` : own;
    taken.add(key);
    cards.push({ key, title: shownTitle(r.title), record: r, job: null });
  }
  return cards.sort((a, b) => broadcastSecs(b) - broadcastSecs(a) || startSecs(b) - startSecs(a) || (a.key < b.key ? 1 : -1));
}

function endSecs(c: RecordedCard): number {
  return c.record ? c.record.finishedAt : (c.job.stoppedAt ?? c.job.createdAt);
}

/** 녹화를 시작한 때. 모르면 마친 때 */
function startSecs(c: RecordedCard): number {
  return (c.record ? c.record.live?.startedAt : c.job.recordingStartedAt) ?? endSecs(c);
}

function broadcastSecs(c: RecordedCard): number {
  const w = parseKstDay((c.record ?? c.job).broadcastAt);
  return w ? kstWallToUnix(w) : endSecs(c);
}

/** 같은 방송을 묶는 열쇠. 방송 번호와 시각을 다 모르면 null(묶지 않는다) */
function broadcastKey(c: RecordedCard): string | null {
  const liveId = c.record ? (c.record.live?.liveId ?? null) : c.job.liveId;
  if (liveId !== null) return `id:${liveId}`;
  const at = (c.record ?? c.job).broadcastAt;
  return at ? `at:${at}` : null;
}

/** 카드 메모 한 줄. 없으면 빈 글. 끊긴 녹화는 몇 번째인지와 `size`(녹화된 양, 모양을 갖춘 글)만 적는다 */
export function cardNote(card: RecordedCard, siblings: readonly RecordedCard[], size = ''): string {
  const parts: string[] = [];
  const key = broadcastKey(card);
  const same = key === null ? [card] : siblings.filter((c) => broadcastKey(c) === key).sort((a, b) => startSecs(a) - startSecs(b) || (a.key < b.key ? -1 : 1));
  const i = same.findIndex((c) => c.key === card.key);
  if (same.length > 1) parts.push(t('live.part', { i: i + 1, n: same.length }));
  if (card.record) {
    const live = card.record.live;
    // 다시 시작한 녹화에 붙으면 앞부분이 없는 것처럼 읽힌다: 첫 녹화에만 적는다
    const late = i <= 0 ? lateSecs(card.record.broadcastAt, live?.startedAt ?? null) : null;
    if (late !== null && late >= 60) parts.push(t('live.late', { span: formatSpan(roundLate(late)) }));
    if ((live?.end?.gaps ?? 0) > 0) parts.push(t('live.gap'));
    if (live?.end?.reason === 'stopped') parts.push(t('live.ended'));
    if (live?.end?.reason === 'other') parts.push(t('live.cut'));
  }
  if (size) parts.push(size);
  return parts.join(' · ');
}

/** 1시간 미만은 분, 그 위는 10분 단위 */
function roundLate(secs: number): number {
  const unit = secs < 3600 ? 60 : 600;
  return Math.round(secs / unit) * unit;
}

/** 방송이 시작하고 얼마 뒤에 녹화를 시작했는가(초). 둘 중 하나라도 모르면 null */
export function lateSecs(broadcastAt: string | null, startedAt: number | null): number | null {
  const w = parseKstWall(broadcastAt);
  if (!w || startedAt === null) return null;
  // parseKstWall은 초를 버린다
  const secs = Number(/:\d{2}:(\d{2})/.exec(broadcastAt ?? '')?.[1] ?? 0);
  return startedAt - kstWallToUnix(w) - secs;
}

/** 한국 시각 벽시계를 unix 초로 */
export function kstWallToUnix(w: Wall): number {
  return Date.UTC(w.y, w.mo - 1, w.d, w.h, w.mi) / 1000 - KST_OFFSET_MIN * 60;
}

/** 방송을 시작한 때: 오늘은 시각만, 어제는 `어제 …`, 그 앞은 날짜와 시각. 오늘은 한국 시각으로 가른다. 모르면 빈 글 */
export function startTimeText(broadcastAt: string | null, nowMs: number): string {
  const w = parseKstWall(broadcastAt);
  if (!w) return '';
  const now = wallOf(nowMs / 1000, KST_OFFSET_MIN);
  const day = (x: Wall) => kstWallToUnix({ ...x, h: 0, mi: 0 }) / DAY_SECS;
  const days = day(now) - day(w);
  const time = formatTimeOfDay(w);
  if (days === 0) return time;
  return days === 1 ? t('live.yesterday', { time }) : `${formatMonthDay(w, now)} ${time}`;
}

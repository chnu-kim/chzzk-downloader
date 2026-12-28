// 다운로드 창의 판단을 순수 함수로 둔다(channel-library.md §4, ADR-0807). 컴포넌트는 표시와 입력만 한다.
import type { ContentRef, JobDto, LibraryFileState, LibraryRecordDto, QualityDto, ResolvedDto } from '../bindings';
import { t } from '../copy/ko';
import { videoStatus } from '../library/status';
import { bestQualityIndex, kindTone, qualityRowLabel } from '../receive';

export type DownloadMode = 'whole' | 'range';

/** 시각 칸에 적은 글자. 빈 글은 그쪽 끝이다 */
export interface Times {
  start: string;
  end: string;
}

/** 초안·창을 콘텐츠로 가르는 열쇠 */
export function contentKey(ref: ContentRef): string {
  if (ref.kind === 'video') return `video:${ref.videoNo}`;
  return ref.kind === 'clip' ? `clip:${ref.clipId}` : `live:${ref.channelId}`;
}

/** 화질 줄의 이름: `1080p60`. 30 이하의 장면 수는 적지 않는다 */
export function qualityName(q: Pick<QualityDto, 'audioOnly' | 'label' | 'frameRate'>): string {
  const fps = Math.round(Number.parseFloat(q.frameRate ?? ''));
  return qualityRowLabel(q) + (!q.audioOnly && fps > 30 && /\dp$/.test(q.label) ? fps : '');
}

/** 구간을 고를 수 있는 영상인가: 빠른 다시보기와 일반 VOD */
export function rangeCapable(view: Pick<ResolvedDto, 'meta' | 'playbackKind'>): boolean {
  const tone = kindTone(view.meta.kind, view.playbackKind);
  return tone === 'rewind' || tone === 'vod';
}

/** 한 줄에 이어 쓰는 짧은 정보. 없는 것은 뺀다 */
export function dotted(parts: readonly (string | null | undefined | false)[]): string {
  return parts.filter(Boolean).join(' · ');
}

export function hasTimes(times: Times | null): boolean {
  return !!times && (times.start.trim() !== '' || times.end.trim() !== '');
}

/** 파일을 찾을 수 없다. 확인하지 않았거나 모르면 있는 것으로 본다 */
export function fileGone(state: LibraryFileState | null): boolean {
  return state === 'missing' || state === 'different' || state === 'driveMissing';
}

/**
 * 창을 열 때 고른 쪽. 적다 만 시각이 있거나 이미 전체를 받았으면 구간이다.
 * 받은 파일이 없어졌으면 전체다: 파일 창의 [다시 다운로드]로 온 사람이다
 */
export function initialMode(
  view: Pick<ResolvedDto, 'meta' | 'playbackKind'>,
  times: Times | null,
  records: readonly LibraryRecordDto[],
  stateOf: (id: number) => LibraryFileState | null,
): DownloadMode {
  if (!rangeCapable(view)) return 'whole';
  if (hasTimes(times)) return 'range';
  return records.some((r) => videoStatus([r]) === 'full' && !fileGone(stateOf(r.id))) ? 'range' : 'whole';
}

/** 지난번에 고른 화질이 이 영상에 없으면 그 이름. 고를 화질이 하나뿐이면 말할 것이 없다 */
export function qualityGone(view: Pick<ResolvedDto, 'qualities'>, last: string | null): string | null {
  if (!last || last === t('quality.audioOnly')) return null;
  const videos = view.qualities.filter((q) => !q.audioOnly);
  return videos.length > 1 && !videos.some((q) => q.label === last) ? last : null;
}

/** 다시 확인한 정보로도 같은 방식, 같은 화질로 받을 수 있는가 */
export function sameFormat(before: ResolvedDto, after: ResolvedDto, qualityId: string): boolean {
  return after.playbackKind === before.playbackKind && after.qualities.some((q) => q.id === qualityId);
}

/** 영상 화질 가운데 처음 고를 것: 셸이 정한 기본. 그것이 오디오만이면 가장 좋은 영상 화질 */
export function defaultVideoQuality(view: Pick<ResolvedDto, 'qualities' | 'defaultQualityIndex'>): string | null {
  const q = view.qualities[view.defaultQualityIndex];
  if (q && !q.audioOnly) return q.id;
  return (view.qualities[bestQualityIndex(view.qualities) ?? -1] ?? view.qualities.find((x) => !x.audioOnly))?.id ?? null;
}

/** 칸에 적은 이름을 저장할 이름으로: 줄바꿈은 빈칸으로, 끝에 적은 확장자는 뗀다 */
export function cleanName(text: string, ext: string): string {
  const one = text.replace(/\s*[\r\n]+\s*/g, ' ').trim();
  return one.toLowerCase().endsWith(ext) ? one.slice(0, -ext.length).trimEnd() : one;
}

const NUMBER = / \(\d+\)$/;
const RANGE = / \(\d+\.\d{2}\.\d{2}~(?:\d+\.\d{2}\.\d{2})?\)$/;

/**
 * 저장될 파일 이름을 사용자가 고치는 부분과 앱이 붙이는 꼬리로 나눈다. 앱이 붙인 것만 뗀다:
 * 구간을 받지 않거나 번호를 붙이지 않았으면 같은 모양이라도 사용자가 쓴 글이다
 */
export function splitTail(name: string, o: { range: boolean; numbered: boolean; ext: string }): { base: string; tail: string } {
  let base = name;
  let tail = '';
  const cut = (n: number) => {
    if (n <= 0) return;
    tail = base.slice(-n) + tail;
    base = base.slice(0, -n);
  };
  if (base.toLowerCase().endsWith(o.ext)) cut(o.ext.length);
  if (o.numbered) cut(NUMBER.exec(base)?.[0].length ?? 0);
  if (o.range) cut(RANGE.exec(base)?.[0].length ?? 0);
  return { base, tail };
}

/** 바닥 상태 글은 한 줄이고 앞의 것이 이긴다 */
export function footerText(a: { reason: string | null; checking: boolean; startsAt: string | null; added: string | null }): string | null {
  return a.reason ?? (a.checking ? t('card.download.checking') : null) ?? a.startsAt ?? a.added;
}

export interface Span {
  start: number;
  end: number;
}

/** 타임라인의 빗금: 이미 받은 구간과 목록에 있는 구간(초). 따로 기억하지 않아 취소하면 저절로 사라진다 */
export function hatches(records: readonly LibraryRecordDto[], jobs: Iterable<JobDto>, content: ContentRef, length: number): Span[] {
  const key = contentKey(content);
  const ranges = records.map((r) => r.range);
  for (const j of jobs) {
    if (j.status !== 'completed' && j.status !== 'skipped' && contentKey(j.content) === key) ranges.push(j.range);
  }
  const out = new Map<string, Span>();
  for (const r of ranges) {
    if (!r) continue;
    const start = r.startMs / 1000;
    const end = Math.min(length, r.endMs == null ? length : r.endMs / 1000);
    if (end > start) out.set(`${start}~${end}`, { start, end });
  }
  return [...out.values()];
}

// 받기 화면(system/patterns.md §6.5·§14)의 판단을 순수 함수로 둔다. 컴포넌트는 표시와 입력만 한다.
import type {
  ContentKind,
  EnqueueRequest,
  ErrorCode,
  OutputCheck,
  Os,
  PlaybackKind,
  QualityDto,
  RecentVodDto,
  ResolvedDto,
  TimeRangeDto,
} from './bindings';
import { estimateSize, formatEstimate, type SizeBase } from './format/bytes';
import { formatDate, formatDateTime, parseKstWall } from './format/date';
import { formatClock, parseClock } from './format/duration';
import { t, type CopyKey } from './copy/ko';

export type KindTone = 'rewind' | 'vod' | 'clip' | 'live';

/** 파일 이름·화질·폴더가 바뀐 뒤 `check_output`을 부르기까지 기다리는 시간(patterns.md §6.5) */
export const CHECK_DEBOUNCE_MS = 150;

/** 종류 라벨(§8.3): 클립 / 생방송 / 빠른 다시보기(Video + HLS) / 일반 VOD(Video + progressive) */
export function kindTone(kind: ContentKind, playback: PlaybackKind): KindTone {
  if (kind === 'clip') return 'clip';
  if (kind === 'live' || playback === 'live') return 'live';
  return playback === 'liveRewindHls' ? 'rewind' : 'vod';
}

const KIND_LABEL: Record<KindTone, CopyKey> = {
  rewind: 'kind.liveRewind',
  vod: 'kind.vod',
  clip: 'kind.clip',
  live: 'kind.live',
};

export function kindLabel(tone: KindTone): string {
  return t(KIND_LABEL[tone]);
}

/**
 * 최근 영상의 둘째 줄(patterns.md §14.1). 종류와 날짜가 있으면 `{kind} · {date}`, 날짜만 없으면 종류 글자만,
 * 종류가 없으면(옛 항목) null이라 둘째 줄을 그리지 않는다.
 */
export function recentSecondLine(item: Pick<RecentVodDto, 'kind' | 'date'>): string | null {
  if (!item.kind) return null;
  const kind = kindLabel(item.kind);
  const wall = parseKstWall(item.date);
  return wall ? t('recent.meta', { kind, date: formatDate(wall) }) : kind;
}

/**
 * 꼬리표 `quality.best`가 붙을 가장 높은 화질 행의 위치(patterns.md §6.5). 기본 선택과 무관하다.
 * 해상도, 같으면 대역폭이 큰 쪽이고 그래도 같으면 앞쪽. 고를 것이 하나뿐이면 꼬리표가 뜻이 없어 null.
 * 오디오만 행(`audioOnly`)은 화질이 아니라서 후보도 행 수 세기도 아니다(audio-only.md §6.1).
 */
export function bestQualityIndex(qualities: readonly QualityDto[]): number | null {
  let best: number | null = null;
  let rows = 0;
  for (let i = 0; i < qualities.length; i++) {
    const a = qualities[i];
    if (a.audioOnly) continue;
    rows++;
    if (best == null) {
      best = i;
      continue;
    }
    const b = qualities[best];
    const ra = a.resolution ?? 0;
    const rb = b.resolution ?? 0;
    if (ra > rb || (ra === rb && (a.bandwidth ?? 0) > (b.bandwidth ?? 0))) best = i;
  }
  return rows < 2 ? null : best;
}

/** 메타 줄 조각: 채널 · 날짜 · 길이. 없는 것은 뺀다. */
export function metaParts(r: ResolvedDto): string[] {
  const parts = [r.meta.channelName];
  if (r.ownership === 'delegated') parts.push(t('delegated.title'));
  // API 날짜는 KST 벽시계 그대로다(시간대 변환 없음, content.md §7)
  const live = parseKstWall(r.meta.liveOpenDate);
  const pub = parseKstWall(r.meta.publishDate);
  if (live) parts.push(t('meta.liveDate', { date: formatDateTime(live) }));
  else if (pub) parts.push(t('meta.publishDate', { date: formatDate(pub) }));
  if (r.meta.durationSecs != null && r.meta.durationSecs > 0) parts.push(formatClock(r.meta.durationSecs));
  return parts.filter(Boolean);
}

/** 화질 행: `60fps`(숫자가 아니면 그대로), 예상 크기 `약 7.8GB`(모르면 null) */
export function qualityFps(q: QualityDto): string | null {
  if (!q.frameRate) return null;
  const n = Number.parseFloat(q.frameRate);
  return Number.isFinite(n) && n > 0 ? `${Math.round(n)}fps` : q.frameRate;
}

export function qualitySize(q: QualityDto, durationSecs: number | null, base: SizeBase = 1000): string | null {
  const size = estimateSize(q.bandwidth, durationSecs);
  return size == null ? null : formatEstimate(size, base);
}

/** 완성 파일이 있을 때 고르는 것(§6.4). 기본은 번호 붙이기 */
export type ExistingChoice = 'number' | 'overwrite';

export interface CardChoices {
  existing: ExistingChoice;
  /** 같은 작업의 `.part`가 있을 때 "처음부터 받기"를 눌렀는가 */
  partialFresh: boolean;
  /**
   * 조건이 다른 `.part`가 있을 때 "처음부터 다시 받기"를 골랐는가(DC-17). 기본(false)은 그 `.part`를 지우지 않고
   * 번호 이름(`freeFileName`)으로 받는다. 같은 이름 파일이 함께 있으면 그쪽 선택(`existing`)이 이름을 정해 쓰이지 않는다
   */
  partialOtherFresh: boolean;
}

/** 기본 선택(DC-17): 늘 아무것도 지우지 않는 쪽 — 같은 이름 파일·조건이 다른 `.part` = 번호 붙여 받기, 같은 작업의 `.part` = 이어받기 */
export const DEFAULT_CHOICES: CardChoices = { existing: 'number', partialFresh: false, partialOtherFresh: false };

/**
 * `check_output`을 다시 불러야 하는 입력. 결과가 이 열쇠와 같을 때만 믿는다.
 * range는 칸 글자가 아니라 `effectiveRange` 결과다(같은 구간을 다르게 적어도 같은 열쇠).
 */
export function checkKey(
  folder: string | null,
  fileName: string,
  qualityId: string,
  range: TimeRangeDto | null = null,
): string {
  return JSON.stringify([folder, fileName, qualityId, range]);
}

/** 구간 줄의 입력(카드 상태). open = Disclosure가 펼쳐져 있고 빠른 다시보기 카드다 */
export interface RangeInput {
  open: boolean;
  start: string;
  end: string;
}

/** 제출 검증 결과: 어느 칸이 왜 틀렸나(한 번에 하나, 앞 칸·앞 규칙 먼저) */
export interface RangeError {
  field: 'start' | 'end';
  kind: 'format' | 'order' | 'beyond';
}

/** 형식 오류 문구의 예시 시각(초). 문구에 숫자를 직접 쓰지 않는다(content.md W5) */
export const RANGE_FORMAT_EXAMPLE_SECS = 600;

/** 영상 길이(올림, ms). 모르면 null */
function knownMs(d: number | null): number | null {
  return d != null && Number.isFinite(d) && d > 0 ? Math.ceil(d) * 1000 : null;
}

/** 칸 초깃값이 보여 주는 길이(내림, ms). 모르면 null */
function floorMs(d: number | null): number | null {
  return d != null && Number.isFinite(d) && d > 0 ? Math.floor(d) * 1000 : null;
}

/** 시작 칸 → ms. 빈칸은 0초다("처음부터", preview-ux2 PS10). 못 읽으면 null */
function parseStart(text: string): number | null {
  return text.trim() === '' ? 0 : parseClock(text);
}

/** [받기] 때의 구간 검증(range.md §5.2). 처음 걸린 오류 하나만 돌려준다. 끝이 길이를 넘는 것은 오류가 아니다(자른다) */
export function rangeError(input: RangeInput, durationSecs: number | null): RangeError | null {
  if (!input.open) return null;
  const s = parseStart(input.start);
  if (s == null) return { field: 'start', kind: 'format' };
  const endBlank = input.end.trim() === '';
  const e = endBlank ? null : parseClock(input.end);
  if (!endBlank && e == null) return { field: 'end', kind: 'format' };
  const d = knownMs(durationSecs);
  if (d != null && s >= d) return { field: 'start', kind: 'beyond' };
  if (e != null && e <= s) return { field: 'end', kind: 'order' };
  return null;
}

/**
 * 실제로 보낼 구간. 검사 열쇠·`checkOutput`·`enqueue`·크기 미리보기가 모두 이 값 하나를 쓴다.
 * 접힘·못 읽음·오류·전체를 덮음이면 null(전체 받기). 길이를 모르면 끝 없음(`endMs: null`)을 그대로 둔다.
 */
export function effectiveRange(input: RangeInput, durationSecs: number | null): TimeRangeDto | null {
  if (!input.open || rangeError(input, durationSecs) != null) return null;
  const s = parseStart(input.start) as number;
  const e = input.end.trim() === '' ? null : parseClock(input.end);
  const d = knownMs(durationSecs);
  const f = floorMs(durationSecs);
  if (d != null && f != null) {
    // 끝 칸이 비었거나 보이는(내림) 길이 이상이면 영상 끝(올림)까지. 초깃값 그대로면 전체가 된다
    const endMs = e == null || e >= f ? d : e;
    return s === 0 && endMs === d ? null : { startMs: s, endMs };
  }
  return s === 0 && e == null ? null : { startMs: s, endMs: e };
}

/** 편집 화면의 초안: 시작·끝 칸의 글자 */
export interface Draft {
  start: string;
  end: string;
}

/**
 * 적용 검증(range-editor.md §5.2). 초안을 `applied`로 바꾼다.
 * 검증과 값은 `rangeError`·`effectiveRange`와 같은 규칙이다(전체를 덮으면 `null`).
 */
export function applyDraft(
  draft: Draft,
  durationSecs: number | null,
): { ok: true; applied: TimeRangeDto | null } | { ok: false; error: RangeError } {
  const input: RangeInput = { open: true, ...draft };
  const error = rangeError(input, durationSecs);
  if (error) return { ok: false, error };
  return { ok: true, applied: effectiveRange(input, durationSecs) };
}

/**
 * 확정값 → 편집 화면 초안(§5.2·A21). 시작 0과 올림 길이 이상의 끝은 빈칸이다
 * (그래야 `applyDraft`로 되돌려도 같은 값이고, 칸에 meta 줄보다 1초 긴 시각이 뜨지 않는다).
 */
export function draftOf(applied: TimeRangeDto | null, durationSecs: number | null): Draft {
  if (applied == null) return { start: '', end: '' };
  const d = knownMs(durationSecs);
  return {
    start: applied.startMs === 0 ? '' : formatClock(applied.startMs / 1000),
    end: applied.endMs == null || (d != null && applied.endMs >= d) ? '' : formatClock(applied.endMs / 1000),
  };
}

/**
 * 카드 구간 줄의 값(§5.3). 전체이면 `null`. 끝은 `min(endMs, 영상 길이)`를 내려 보인다
 * (`effectiveRange`의 올림 끝이 meta 줄보다 1초 길어 보이지 않게). 길이는 끝을 알 때만 있다.
 */
export function rangeSummary(
  applied: TimeRangeDto | null,
  durationSecs: number | null,
): { range: string; length: string | null } | null {
  if (applied == null) return null;
  if (applied.endMs == null) return { range: rangeChip(applied), length: null };
  const f = floorMs(durationSecs);
  let shownEnd = Math.floor((f != null ? Math.min(applied.endMs, f) : applied.endMs) / 1000) * 1000;
  // 시작이 내림 길이와 올림 길이 사이이면 길이 0 구간이 되므로 올림 끝을 그대로 보인다
  if (shownEnd <= applied.startMs) shownEnd = applied.endMs;
  return {
    range: rangeChip({ startMs: applied.startMs, endMs: shownEnd }),
    length: formatClock(Math.max(0, shownEnd - applied.startMs) / 1000),
  };
}

/**
 * 길이 줄(PS10): 받을 구간이 전체이면 "전체 길이"(길이를 모르면 "전체 구간"), 구간이 읽히면 "구간 길이".
 * 끝을 모르는 구간이거나 칸이 틀렸으면 줄이 없다. `size`는 고른 화질의 예상 크기(없으면 null).
 * 빠른 다시보기 카드인지는 호출자가 판단한다.
 */
export function lengthLine(a: {
  error: RangeError | null;
  range: TimeRangeDto | null;
  durationSecs: number | null;
  size: (secs: number) => string | null;
}): string | null {
  // 칸이 틀렸으면 줄을 숨긴다: 오류 칸에 "전체 길이"를 말하면 받는 범위를 잘못 알린다
  if (a.error != null) return null;
  const secs = rangeSecs(a.range, a.durationSecs);
  if (a.range == null && !(secs != null && secs > 0)) return t('range.whole.label');
  if (secs == null || !(secs > 0)) return null;
  const length = formatClock(secs);
  const size = a.size(secs);
  if (a.range == null) {
    return size ? t('range.wholeLengthSize.label', { length, size }) : t('range.wholeLength.label', { length });
  }
  return size ? t('range.lengthSize.label', { length, size }) : t('range.length.label', { length });
}

/** 크기 미리보기에 쓸 길이(초). 구간이 없으면 영상 길이 그대로, 끝을 모르면 null(크기 예상 없음) */
export function rangeSecs(range: TimeRangeDto | null, durationSecs: number | null): number | null {
  if (!range) return durationSecs;
  if (range.endMs == null) return null;
  return (range.endMs - range.startMs) / 1000;
}

/** 작업 행 1줄의 구간 조각(content.md §6.5 범위 기호 `~`): `0:10:00~0:20:00`, 끝을 모르면 `0:10:00~` */
export function rangeChip(r: TimeRangeDto): string {
  const start = formatClock(r.startMs / 1000);
  return r.endMs == null ? t('range.chipToEnd', { start }) : t('range.chip', { start, end: formatClock(r.endMs / 1000) });
}

/** 조건이 다른 `.part`(받다 만 녹화도 같은 작업도 아닌 것)가 이 이름에 있는가 */
function otherPartial(check: OutputCheck): boolean {
  const p = check.partial;
  return p != null && !p.sameJob && !p.recording;
}

/**
 * 조건이 다른 `.part`의 선택(번호 붙이기 / 처음부터 다시 받기)을 보이는가: 같은 이름 파일이 없을 때만이다.
 * 같은 이름 파일이 있으면 그 선택이 이름을 정한다(번호면 `.part`와 상관없는 새 이름, 덮어쓰기면 보충 문장이 지움을 말한다)
 */
function partialOtherChoice(check: OutputCheck): boolean {
  return otherPartial(check) && !check.exists;
}

/**
 * 이번 선택으로 실제로 쓸 파일이 번호 붙인 새 이름인가. 받다 만 녹화가 있는 이름은 늘 피한다(core.md 61).
 * 조건이 다른 `.part`도 기본은 번호 이름이다(DC-17: 지우지 않는 쪽)
 */
export function usesFreeName(check: OutputCheck, choices: CardChoices): boolean {
  if (check.freeFileName == null) return false;
  if (check.partial?.recording) return true;
  if (check.exists) return choices.existing === 'number';
  return partialOtherChoice(check) && !choices.partialOtherFresh;
}

/** 카드가 보여 줄 충돌 안내(§8.3 ConflictNotice). 서로 독립이다(§6.4). */
export interface Notices {
  duplicate: boolean;
  exists: boolean;
  /** 같은 작업의 `.part`: 이어서 받는다(처음부터로 바꿀 수 있다) */
  partialSame: number | null;
  /** 다른 화질·구간 등의 `.part`: 안내. 같은 이름 파일이 없으면 선택(번호 붙이기 기본 / 처음부터)을 함께 보인다 */
  partialOther: boolean;
  /** partialOther 안내에 선택 라디오를 둔다(같은 이름 파일이 없을 때) */
  partialOtherChoice: boolean;
  /** 다른 작업이 받다 만 녹화가 이 이름에 있다: 지우지 않고 번호 이름으로 받는다 */
  partialRecording: boolean;
}

export function notices(check: OutputCheck, choices: CardChoices): Notices {
  // 번호 붙인 새 이름은 `.part`가 없는 이름이라 받다 만 안내가 해당하지 않는다.
  const fresh = usesFreeName(check, choices);
  const recording = check.partial?.recording === true;
  const p = fresh || recording ? null : check.partial;
  return {
    duplicate: check.duplicateJobId != null,
    // 녹화 때문에 이름이 바뀌면 같은 이름 파일의 번호/덮어쓰기 선택은 뜻이 없다
    exists: check.exists && !recording,
    partialSame: p && p.sameJob ? p.bytes : null,
    // 조건이 다른 .part에 번호 이름을 골라도 안내·선택은 그대로 둔다(라디오가 사라지면 처음부터로 되돌릴 수 없다).
    // 같은 이름 파일 + 번호 붙이기로 이름이 바뀐 때만 이 .part와 상관없어 숨긴다
    partialOther: otherPartial(check) && !(check.exists && fresh),
    partialOtherChoice: partialOtherChoice(check),
    partialRecording: recording,
  };
}

/**
 * `EnqueueRequest`(patterns.md §6.5 표).
 * - 완성 파일이 있음: 번호 → `freeFileName`, 덮어쓰기 → 그 이름 그대로.
 * - `onExisting`: 덮어쓰기를 직접 고른 때만 `overwrite`, 그 밖(충돌 없음·번호 붙인 새 이름)은 `skip`.
 *   검사 뒤 받는 동안 같은 이름의 파일이 생겨도 덮어쓰지 않는다(코어가 덮어쓰지 않고 마무리해 `skipped`로
 *   끝나고, 받은 `.part`는 남아 "덮어쓰고 받기"로 이어받는다).
 * - 구간: `effectiveRange` 값이 있을 때만 `range`(없으면 키 없음 = 전체)
 * - 같은 작업의 `.part`: 이어받기 `restart = false`, 처음부터 `restart = true`.
 * - 다른 `.part`: 번호 붙이기(기본)면 `freeFileName`(원 `.part`는 그대로, DC-17), 처음부터면 그 이름 그대로 `restart = false`
 *   (코어가 sidecar 불일치로 지우고 새로 시작).
 * - 받다 만 녹화: 늘 `freeFileName`, `restart = false`(녹화는 다시 받을 수 없어 지우지 않는다, core.md 61).
 * 이름은 `check_output`이 정리한 `fileName`을 보낸다(검사한 경로와 같게).
 */
export function buildEnqueueRequest(
  r: ResolvedDto,
  quality: QualityDto,
  folder: string | null,
  check: OutputCheck,
  choices: CardChoices,
  range: TimeRangeDto | null = null,
): EnqueueRequest {
  const fresh = usesFreeName(check, choices);
  const fileName = fresh ? (check.freeFileName as string) : check.fileName;
  const restart = !fresh && check.partial != null && check.partial.sameJob && choices.partialFresh;
  return {
    url: r.url,
    content: r.content,
    title: r.meta.title,
    channelName: r.meta.channelName,
    channelId: r.meta.channelId,
    qualityId: quality.id,
    qualityLabel: qualityRowLabel(quality),
    expectedKind: r.playbackKind,
    folder,
    fileName,
    onExisting: !fresh && check.exists && choices.existing === 'overwrite' ? 'overwrite' : 'skip',
    restart,
    // 최근 영상 둘째 줄의 날짜(바인딩 타입이 string이라 없으면 보내지 않는다)
    contentDate: r.meta.liveOpenDate ?? r.meta.publishDate ?? undefined,
    ...(range ? { range } : {}),
  };
}

/**
 * 산출 파일 이름의 확장자(문구가 아니라 코드 값, content.md §15 `filename.ext` 삭제). 오디오만 행은 `.m4a`다.
 * 셸은 화질 키만 보고 같은 확장자를 정한다(`MediaExt::for_quality`): 웹뷰는 표시만 맞춘다.
 */
export function fileExt(q: Pick<QualityDto, 'audioOnly'> | undefined): string {
  return q?.audioOnly ? '.m4a' : '.mp4';
}

/**
 * 이름 `fileName`으로 받으면 저장되는 파일 이름. 셸 `output_path_ext`와 같은 규칙이다: 이미 `ext`(대소문자 무시)로
 * 끝나는 이름에는 확장자를 더 붙이지 않는다. `check_output`은 이 규칙으로 검사한 경로가 그대로 저장되는 이름을 돌려준다
 * (`x.m4a.m4a`를 입력하면 `x.m4a.m4a`).
 */
export function savedFileName(fileName: string, ext: string): string {
  return fileName.toLowerCase().endsWith(ext) ? fileName : `${fileName}${ext}`;
}

/** 화질 행·요청의 라벨: 오디오만 행은 코어 라벨("audio")이 아니라 문구 deck의 말이다 */
export function qualityRowLabel(q: Pick<QualityDto, 'audioOnly' | 'label'>): string {
  return q.audioOnly ? t('quality.audioOnly') : q.label;
}

/** [받기]를 막는 사유(patterns.md §6.4: 사유가 있는 비활성은 `aria-describedby`로 문장을 잇는다) */
export type BlockReason = 'ownership' | 'emptyName' | 'duplicate' | 'noFreeName';

/** 사유 문장 요소의 id. ConflictNotice·OwnershipNotice·FilenameField가 달고 [받기]의 aria-describedby가 가리킨다 */
/** 사유 없이 저장 위치 검사가 실패해 [받기]가 막혔을 때 그 단추가 가리키는 오류 Notice의 id(T13.4) */
export const CHECK_ERROR_ID = 'card-check-error';

export const BLOCK_REASON_ID = {
  ownership: 'ownership-notice',
  emptyName: 'filename-empty',
  duplicate: 'conflict-in-queue',
  noFreeName: 'conflict-no-free-name',
} as const satisfies Record<BlockReason, string>;

/**
 * [받기]를 막는 사유 하나. 먼저 맞는 쪽: ownership → emptyName → duplicate → noFreeName.
 * 이름이 비면 check가 없으므로(디바운스 전) emptyName은 check 없이 정해진다.
 * noFreeName은 빈 번호 이름이 없는 세 경우(번호를 골랐는데 같은 이름 파일이 있음, 받다 만 녹화, 조건이 다른 .part에 번호 붙이기)를 합친 것이다.
 */
export function downloadBlock(a: {
  ownership: ResolvedDto['ownership'];
  fileName: string;
  check: OutputCheck | null;
  choices: CardChoices;
}): BlockReason | null {
  // Phase 3: 본인 영상이 아니거나 모르면 막는다(§12). Phase 2는 늘 unchecked.
  if (a.ownership === 'notOwn' || a.ownership === 'unknown') return 'ownership';
  if (!a.fileName.trim()) return 'emptyName';
  const c = a.check;
  if (!c) return null;
  if (c.duplicateJobId != null) return 'duplicate';
  // 번호를 골랐는데 빈 이름이 없으면 덮어쓰게 되고(셸은 exists면 늘 채운다), 받다 만 녹화 이름은 쓸 수 없다
  if (
    c.freeFileName == null &&
    (c.partial?.recording === true ||
      (c.exists && a.choices.existing === 'number') ||
      (partialOtherChoice(c) && !a.choices.partialOtherFresh))
  ) {
    return 'noFreeName';
  }
  return null;
}

/**
 * 카드 바닥 줄 이유 자리의 id(DC-34): [받기]가 이유 있는 비활성이면 바닥 줄 시작 쪽에 그 이유 한 줄을 두고,
 * 막힌 바닥 줄 단추 모두의 aria-describedby가 이 id를 가리킨다(바닥 줄 이유 요소는 늘 하나 이하). 본문 이유 Notice는 그대로 둔다
 */
export const FOOTER_REASON_ID = 'card-footer-reason';

/** 소유권으로 막힌 카드인가(DC-39): 받기 전용 입력을 네이티브 disabled로 두고 충돌 검사를 하지 않는다 */
export function ownershipBlocks(o: ResolvedDto['ownership']): boolean {
  return o === 'notOwn' || o === 'unknown';
}

/**
 * 바닥 줄 이유 글(DC-34·DC-39). 새 문장을 짓지 않고 본문 이유 문장을 그대로 쓴다: 소유권은 소유권 알림 제목(문구표 DC-39),
 * 빈 이름·목록 중복·빈 번호 이름 없음은 본문의 이유 문장, 사유 없는 검사 실패는 그 오류 알림 제목(구현 중 변경 157 ②).
 * 이유가 없으면 null
 */
export function footerReasonText(
  reason: BlockReason | null,
  titles: { ownership: string | null; checkError: string | null },
): string | null {
  switch (reason) {
    case 'ownership':
      return titles.ownership;
    case 'emptyName':
      return t('filename.empty.help');
    case 'duplicate':
      return t('conflict.inQueue');
    case 'noFreeName':
      return t('conflict.noFreeName.body');
    default:
      return titles.checkError;
  }
}

/** 다운로드 버튼을 누를 수 있는가: 지금 입력의 검사 결과가 있고, 막는 사유가 없다. */
export function canDownload(args: {
  fileName: string;
  check: OutputCheck | null;
  checkedKey: string | null;
  currentKey: string;
  busy: boolean;
  ownership: ResolvedDto['ownership'];
  choices: CardChoices;
}): boolean {
  const { fileName, check, checkedKey, currentKey, busy, ownership, choices } = args;
  // 사유 없는 일시 비활성(디바운스 중·검사 전·busy)
  if (busy || !check || checkedKey !== currentKey) return false;
  return downloadBlock({ ownership, fileName, check, choices }) == null;
}

/** 홈 상태 칸의 `role=status` 영역 id(DC-29). 불러오는 중 글이 여기 들고, 불러오는 동안 막힌 최근 목록 [다시 열기]가 가리킨다 */
export const URL_STATUS_ID = 'url-status';

/**
 * 홈 상태 칸 전체(힌트·불러오는 중 글·오류 알림이 번갈아 쓰는 한 자리, DC-29)의 id.
 * 주소 칸의 `aria-describedby`는 오류가 있든 없든 이 칸을 가리킨다(DC-18 ③): 오류 글이 힌트를 대신한 요소다.
 * 카드가 열리면(ready) 칸째 빠지므로 주소 칸도 가리키지 않는다
 */
export const URL_STATUS_SLOT_ID = 'url-status-slot';
/** 빈 주소 칸에서 막힌 [불러오기]의 이유 글(DC-13, #340). [불러오기]의 aria-describedby가 가리킨다 */
export const URL_LOAD_REASON_ID = 'url-load-reason';

/**
 * 주소 칸이 오류 칸인가(DC-18 ③): 주소 형식 오류(`invalidUrl`)만 칸을 지목한다(빨간 테두리·aria-invalid·포커스·전체 선택).
 * 다른 불러오기 오류는 칸이 원인이 아니므로 값·포커스를 그대로 두고 오류 글은 상태 칸에만 둔다.
 * `invalidInput`은 불러오기(`resolve`)가 내지 않는 셸 코드다(셸 `resolve_checked`는 코어 오류·notLoggedIn·소유권만): 칸을 지목하지 않는다
 */
export function urlFieldInvalid(code: ErrorCode | null): boolean {
  return code === 'invalidUrl';
}

/**
 * 창 포커스 때 클립보드 주소를 제안할까(system/patterns.md §7).
 * 입력줄이 비었고 카드·불러오기·오류가 없을 때, 닫은 적 없는 주소만.
 */
export function shouldSuggestClipboard(
  link: string | null,
  s: { inputEmpty: boolean; idle: boolean; dismissed: ReadonlySet<string> },
): link is string {
  return !!link && s.inputEmpty && s.idle && !s.dismissed.has(link);
}

/**
 * 경로의 파일 이름 성분(확장자 포함). '저장될 이름' 줄이 쓴다(DC-41-2: `OutputCheck.path`의 이름 성분, 확장자용 DTO 변경 없음).
 * 구분자는 셸이 돈 OS를 따른다: Windows는 `/`·`\` 둘 다, macOS·Linux는 `/`만이다(그 OS의 파일 이름에는 `\`가 남을 수 있다.
 * 코어 `naming`은 `\`를 Windows에서만 바꾼다, M7 리뷰 D6)
 */
export function pathFileName(path: string, os: Os): string {
  const i = os === 'windows' ? Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) : path.lastIndexOf('/');
  return i < 0 ? path : path.slice(i + 1);
}

// ── f5 받을 때마다 저장 폴더 묻기(DC-F5.1·F5.5, patterns.md §6.5) ──

/**
 * 묻기 창의 시작 폴더(DC-F5.5): (가) 이 카드에서 묻기로 고른 폴더 → (나) 묻기 창 마지막 폴더(`lastAskFolder`) →
 * (다) 카드가 보이는 저장 폴더(기본은 `effectiveDownloadFolder`). 빈 값은 건너뛴다. 셸이 `initial`이 있는 폴더인지 다시 보고
 * 아니면 기본 저장 폴더로 연다(F5-M1)
 */
export function askStartFolder(cardPicked: string | null, lastAsk: string | null, fallback: string): string | undefined {
  return cardPicked || lastAsk || fallback || undefined;
}

/**
 * 묻기(f5)가 켜져 있을 때 [받기]를 막지 않는 사유인가: 폴더에 묶인 막힘(`duplicate`·`noFreeName`)은 다른 폴더를 고르면 풀린다.
 * 소유권·빈 이름은 폴더와 상관없으니 지금처럼 막는다(DC-F5.1, F5-M2 리뷰 D1)
 */
export function askBypassesBlock(reason: BlockReason): boolean {
  return reason === 'duplicate' || reason === 'noFreeName';
}

/** 이 검사·선택으로 실제로 저장될 정리된 이름(번호 이름이면 `freeFileName`, `buildEnqueueRequest`와 같은 규칙) */
export function plannedFileName(check: OutputCheck, choices: CardChoices): string {
  return usesFreeName(check, choices) ? (check.freeFileName as string) : check.fileName;
}

/**
 * 묻기로 고른 다른 폴더에서 등록하지 않고 카드에 멈출까(DC-F5.1): 새 폴더 재검사에 충돌 안내
 * (`duplicate`·`exists`·`partialSame`·`partialOther`·`partialRecording`)가 하나라도 있거나(선택은 기본값으로 본다),
 * 정리된 이름이 묻기 전과 다르면(이름 변경 표지 `nameChanges`와 무관) 멈춘다
 */
export function askStops(before: OutputCheck, beforeChoices: CardChoices, after: OutputCheck): boolean {
  const n = notices(after, DEFAULT_CHOICES);
  if (n.duplicate || n.exists || n.partialSame != null || n.partialOther || n.partialRecording) return true;
  return plannedFileName(after, DEFAULT_CHOICES) !== plannedFileName(before, beforeChoices);
}

/** 묻기 결과. `same` = 고른 폴더가 카드 폴더라 지금처럼 이어 간다, `go` = 새 폴더로 이번 한 건만 등록, `stop` = 멈춤 */
export type AskOutcome =
  | { kind: 'cancelled' }
  | { kind: 'same'; folder: string }
  | { kind: 'go'; folder: string; check: OutputCheck }
  | { kind: 'stop'; folder: string; check: OutputCheck }
  | { kind: 'checkFailed'; folder: string; error: unknown };

/**
 * [받기]·Mod+Enter 직후의 폴더 묻기(DC-F5.1). 재검사·D7보다 먼저 폴더 창을 연다. 묻기 함수는 이것 하나이고
 * [받기]와 예약 등록(f7, DC-F5.8)이 함께 쓴다. 창 열기 실패는 던진다(호출처의 기존 `pick_folder` 오류 경로, 사양 보충 S-7).
 * 고른 폴더는 `downloadFolder`를 바꾸지 않는다(DC-F5.2): 저장은 호출처가 마지막 폴더(`lastAskFolder`)만 한다
 */
export async function askFolderBeforeDownload(a: {
  start: string | undefined;
  /** 카드가 지금 보이는 저장 폴더 */
  cardFolder: string;
  /** 묻기 전 카드의 검사 결과·선택 */
  before: OutputCheck;
  choices: CardChoices;
  pick: (initial: string | undefined) => Promise<string | null>;
  recheck: (folder: string) => Promise<OutputCheck>;
}): Promise<AskOutcome> {
  const picked = await a.pick(a.start);
  if (!picked) return { kind: 'cancelled' };
  if (picked === a.cardFolder) return { kind: 'same', folder: picked };
  let after: OutputCheck;
  try {
    after = await a.recheck(picked);
  } catch (error) {
    return { kind: 'checkFailed', folder: picked, error };
  }
  return askStops(a.before, a.choices, after) ? { kind: 'stop', folder: picked, check: after } : { kind: 'go', folder: picked, check: after };
}

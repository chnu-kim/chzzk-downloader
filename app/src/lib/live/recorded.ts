// 녹화한 방송 카드(계약 40 가-4·마, 레인 L). 순수 함수. 지금은 자리만 있다.
import type { JobDto, LibraryRecordDto } from '../bindings';
import type { Wall } from '../format/date';

/** 끝난 녹화(기록)이거나, 받은 부분이 남은 채 끊긴 녹화(작업)다 */
export type RecordedCard = { key: string; title: string } & ({ record: LibraryRecordDto; job: null } | { record: null; job: JobDto });

export function recordedCards(_records: readonly LibraryRecordDto[] | null, _jobs: readonly JobDto[], _channelId: string): RecordedCard[] {
  return [];
}

/** 카드 메모 한 줄. 없으면 빈 글 */
export function cardNote(_card: RecordedCard, _siblings: readonly RecordedCard[]): string {
  return '';
}

/** 방송이 시작하고 얼마 뒤에 녹화를 시작했는가(초). 둘 중 하나라도 모르면 null */
export function lateSecs(_broadcastAt: string | null, _startedAt: number | null): number | null {
  return null;
}

/** 한국 시각 벽시계를 unix 초로 */
export function kstWallToUnix(_w: Wall): number {
  return 0;
}

export function startTimeText(_broadcastAt: string | null, _nowMs: number): string {
  return '';
}

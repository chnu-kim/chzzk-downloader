// 내 파일의 날 묶음과 차례(계약 20 마-1, 레인 F). 지금은 자리만 있다.
import type { LibraryRecordDto } from '../bindings';
import type { Wall } from '../format/date';

export type FileSort = 'finished' | 'broadcast' | 'size';

export interface DayGroup {
  /** `{#each}` 열쇠 */
  key: string;
  day: Wall;
  records: LibraryRecordDto[];
  /** 크기를 아는 것만 더한 값 */
  bytes: number;
}

/** 다운로드한 날마다 묶는다. `now`는 이 컴퓨터의 벽시계 */
export function groupByDay(_records: readonly LibraryRecordDto[], _now: Wall): DayGroup[] {
  return [];
}

export function sortFiles(records: readonly LibraryRecordDto[], _sort: FileSort): LibraryRecordDto[] {
  return [...records];
}

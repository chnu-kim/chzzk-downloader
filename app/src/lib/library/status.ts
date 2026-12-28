// 영상 하나를 얼마나 받았는가(channel-library.md §5.2). 파일이 지금 있는지는 보지 않는다: 지운 파일도 받은 적이 있다.
import type { LibraryRecordDto } from '../bindings';

export type VideoStatus = 'none' | 'part' | 'full';

/** 녹화한 파일인가. 폴더에서 찾은 파일은 출처가 `linked`라 주소의 종류로 안다 */
export function isRecording(r: LibraryRecordDto): boolean {
  return r.origin === 'recorded' || r.content.kind === 'live';
}

/** 전체를 담은 기록인가. 오디오만 받았거나 어느 부분인지 모르면 아니다 */
function isWhole(r: LibraryRecordDto): boolean {
  return !r.audioOnly && r.range === null && !r.rangeUnknown;
}

/** 구간 여럿을 합치면 전체가 되어도 `part`다. 녹화는 다시보기와 다른 파일이라 세지 않는다 */
export function videoStatus(records: readonly LibraryRecordDto[]): VideoStatus {
  const own = records.filter((r) => !isRecording(r));
  if (own.length === 0) return 'none';
  return own.some(isWhole) ? 'full' : 'part';
}

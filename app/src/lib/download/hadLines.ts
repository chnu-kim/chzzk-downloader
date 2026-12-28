// 다운로드 창 위쪽의 "받은 것" 줄. 이 창은 고르는 곳이라 종류마다 한 줄이면 된다: 파일 하나하나는 내 파일에 있다.
import type { LibraryFileState, LibraryRecordDto } from '../bindings';
import { t } from '../copy/ko';
import { isRecording, videoStatus } from '../library/status';
import { fileGone } from './rules';

export interface HadLine {
  /** 폴더 단추가 여는 기록 */
  id: number;
  text: string;
  /** 파일을 열 수 없는 까닭. 있으면 폴더 단추가 없다 */
  gone: string | null;
}

function goneText(r: LibraryRecordDto, state: LibraryFileState | null): string | null {
  if (!fileGone(state)) return null;
  if (state !== 'driveMissing') return t('file.notFound');
  return r.drive ? t('file.drive', { drive: r.drive }) : t('file.driveGone');
}

/** `records`는 최근 것부터 */
export function hadLines(records: readonly LibraryRecordDto[], stateOf: (id: number) => LibraryFileState | null): HadLine[] {
  const own = records.filter((r) => !isRecording(r));
  const groups = [
    { list: own.filter((r) => videoStatus([r]) === 'full'), text: (r: LibraryRecordDto) => (r.qualityLabel ? t('download.had', { quality: r.qualityLabel }) : t('download.hadPlain')) },
    { list: own.filter((r) => r.audioOnly), text: () => t('download.hadAudio') },
    { list: own.filter((r) => !r.audioOnly && videoStatus([r]) === 'part'), text: (_: LibraryRecordDto, n: number) => t('download.hadRanges', { n }) },
  ];
  return groups.flatMap(({ list, text }) => {
    const r = list.find((x) => !fileGone(stateOf(x.id))) ?? list[0];
    return r ? [{ id: r.id, text: text(r, list.length), gone: goneText(r, stateOf(r.id)) }] : [];
  });
}

// copy deck 조각: 다운로드 창 문구(docs/design/system/content.md §2·§15.6). `ko.ts`가 펼쳐 `ko` 한 객체로 만든다.
// 값은 content.md §15의 굵은 글자 그대로다(design-copy DC10).

export const downloadCopy = {
  'download.had': '전체 {quality} 다운로드함',
  'download.hadPlain': '전체 다운로드함',
  'download.hadAudio': '오디오만 다운로드함',
  'download.hadRanges': '구간 {n}개 다운로드함',
} as const;

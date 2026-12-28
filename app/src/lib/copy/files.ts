// copy deck 조각: 내 파일 문구(docs/design/system/content.md §2·§15.7). `ko.ts`가 펼쳐 `ko` 한 객체로 만든다.
// 값은 content.md §15의 굵은 글자 그대로다(design-copy DC10).

export const filesCopy = {
  'files.whole': '전체',
  'files.day.recorded': '{day} 녹화',
  'file.pick': '파일 고르기…',
} as const;

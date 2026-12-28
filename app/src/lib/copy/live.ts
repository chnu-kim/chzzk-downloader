// copy deck 조각: 생방송 탭 문구(docs/design/system/content.md §2·§15.9). `ko.ts`가 펼쳐 `ko` 한 객체로 만든다.
// 값은 content.md §15의 굵은 글자 그대로다(design-copy DC10).

export const liveCopy = {
  'live.recorded.count': '녹화한 방송 {n}개',
  'live.recorded.none': '녹화한 방송이 없어요',
} as const;

// copy deck 조각: 채널 홈·위 막대·아래 막대 문구(docs/design/system/content.md §2·§15.8). `ko.ts`가 펼쳐 `ko` 한 객체로 만든다.
// 값은 content.md §15의 굵은 글자 그대로다(design-copy DC10).

export const homeCopy = {
  'home.tab.videos': '영상',
  'home.filter.part': '일부만',
  'home.meta': '{kind} · {date}',
} as const;

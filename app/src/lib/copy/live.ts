// copy deck 조각: 생방송 탭 문구(docs/design/system/content.md §2·§15.9). `ko.ts`가 펼쳐 `ko` 한 객체로 만든다.
// 값은 content.md §15의 굵은 글자 그대로다(design-copy DC10).

export const liveCopy = {
  'live.part': '같은 방송 {i}/{n}',
  'live.late': '방송 시작 약 {span} 뒤부터 녹화',
  'live.gap': '중간에 일부 빠짐',
  'live.ended': '직접 녹화를 마쳤어요',
  'live.cut': '끊긴 곳까지 저장됨',
  'live.yesterday': '어제 {time}',
} as const;

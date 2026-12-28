// copy deck 조각: 생방송 탭 문구(docs/design/system/content.md §2·§15.9). `ko.ts`가 펼쳐 `ko` 한 객체로 만든다.
// 값은 content.md §15의 굵은 글자 그대로다(design-copy DC10).

export const liveCopy = {
  'live.now.label': '지금 방송',
  'live.now.on': '방송 중',
  'live.now.startedAt': '{time}에 시작',
  'live.now.startedAtRec': '{time}에 시작한 방송',
  'live.now.off': '지금 방송 중이 아니에요',
  'live.now.checking': '방송 상태를 확인하는 중',
  'live.now.failed': '방송 상태를 확인하지 못했어요',
  'live.now.full.body': '지금 방송 {n}개를 녹화하고 있어요. 하나가 끝나야 녹화를 시작할 수 있어요.',
  'live.now.queue': '녹화 대기',
  'live.now.wait.body': '아직 녹화하고 있지 않아요. 앞의 녹화가 끝나면 시작해요.',
  'live.now.missed': '기다리던 방송이 끝나서 녹화하지 않았어요.',
  'live.now.adult.body': '성인 인증한 네이버 로그인 정보가 있어야 녹화할 수 있어요.',
  'live.now.adult.action': '설정 열기',
  'live.editor.title': '맡은 채널의 생방송은 녹화할 수 없어요',
  'live.editor.body': '방송이 끝나고 영상이 올라오면 다운로드할 수 있어요.',
  'live.recorded.title': '녹화한 방송',
  'live.recorded.empty': '이 앱으로 녹화한 방송이 여기에 모여요',
  'live.recorded.size': '{size} 녹화됨',
  'live.part': '같은 방송 {i}/{n}',
  'live.late': '방송 시작 약 {span} 뒤부터 녹화',
  'live.gap': '중간에 일부 빠짐',
  'live.ended': '직접 녹화를 마쳤어요',
  'live.cut': '끊긴 곳까지 저장됨',
  'live.yesterday': '어제 {time}',
} as const;

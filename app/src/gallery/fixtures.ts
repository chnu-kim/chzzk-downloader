// 갤러리 고정 데이터(docs/design/system/governance.md §2.6). 한글 견본은 이 파일에만 둔다(design-lint DS6은 .svelte만 본다).
// 모두 합성 문장이다: 실제 채널 이름·영상 번호·제목을 옮기지 않는다(공개 저장소 규칙).
import type { ICON_BUTTON_ICONS } from '../lib/components/ui/vocab';

/** 글자 견본 네 종: 짧은 한글 · 긴 한글(여러 줄) · 공백 없는 영문 · 큰 숫자 */
export const TEXT = {
  short: '다운로드',
  long: '긴 제목이 들어오면 두 줄로 나뉘고 그래도 넘치면 잘려서 보이는 견본 문장이에요 이 문장은 일부러 길게 적었어요',
  unbroken: 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789',
  number: '1,234,567,890',
} as const;

export const TEXT_SAMPLES = [
  { id: 'short', text: TEXT.short },
  { id: 'long', text: TEXT.long },
  { id: 'unbroken', text: TEXT.unbroken },
  { id: 'number', text: TEXT.number },
] as const;

/** 섹션 제목(h2) */
export const TITLE = {
  page: '무색 갤러리',
  buttons: '버튼',
  iconButtons: '아이콘 버튼',
  fields: '입력 칸',
  select: '고르는 칸',
  switches: '스위치',
  radio: '라디오 묶음',
  disclosure: '펼침',
  reportBlock: '보고 블록',
  notice: '알림',
  dialog: '대화상자',
  menu: '메뉴',
  badge: '배지',
  progress: '진행 막대',
  skeleton: '자리 표시',
  empty: '빈 상태',
  surface: '면과 행',
  toolbar: '툴바와 끌어 놓기',
  icons: '아이콘 시트',
  choices: '탭·칩·줄 단추',
  cards: '영상 카드',
  live: '생방송 탭',
  windows: '큰 창과 말풍선',
} as const;

/** 상태 이름표(작은 글자) */
export const STATE_LABEL = {
  rest: '기본',
  disabled: '꺼짐',
  ariaDisabled: '잠깐 막힘',
  loading: '불러오는 중',
  invalid: '오류',
  readonly: '읽기 전용',
  open: '열림',
  selected: '선택',
  filled: '값 있음',
  required: '필수',
  on: '켜짐',
  off: '꺼짐',
  tone: '의미',
  size: '크기',
  withActions: '동작 있음',
  withDetails: '접는 보충 줄',
  samples: '글자 견본',
  longLine: '긴 줄',
  inDisclosure: '펼침 안',
} as const;

export const WHY = '지금은 할 수 없는 이유를 설명하는 문장이에요.';
export const ERROR_TEXT = '이 값은 쓸 수 없어요. 다시 확인해 주세요.';

export const FIELD = {
  label: '입력 칸',
  placeholder: '여기에 입력해요',
  value: '입력해 둔 값',
  secret: 'NID_AUT=0000000000',
  selectLabel: '고르기',
  switchLabel: '켜고 끄기',
  radioLabel: '하나 고르기',
} as const;

export const SELECT_OPTIONS = [
  { value: 'a', label: '첫째 선택지' },
  { value: 'b', label: TEXT.long },
  { value: 'c', label: TEXT.unbroken },
  { value: 'd', label: '고를 수 없는 선택지', disabled: true },
];

/** 오른쪽에 덧붙는 글(예상 크기)이 있는 선택지 */
export const SELECT_DETAIL_OPTIONS = [
  { value: 'a', label: '1080p', detail: '약 2.1GB' },
  { value: 'b', label: '720p', detail: '약 1.2GB' },
  { value: 'c', label: '480p' },
];

export const RADIO_OPTIONS = [
  { id: 'r1', value: 'one', label: '첫째', description: '짧은 설명이에요.' },
  { id: 'r2', value: 'two', label: TEXT.long, description: TEXT.long },
  { id: 'r3', value: 'three', label: TEXT.unbroken },
  { id: 'r4', value: 'four', label: '고를 수 없음', disabled: true },
] as const;

/** inline 변형: 짧은 라벨 셋(글자 크기 같은 한 줄 선택) */
export const INLINE_OPTIONS = [
  { id: 'i1', value: 'a', label: '기본' },
  { id: 'i2', value: 'b', label: '크게' },
  { id: 'i3', value: 'c', label: '아주 크게' },
] as const;

export const DISCLOSURE = {
  sectionTitle: '펼침 제목',
  inlineTitle: '펼침 글자',
  groupTitle: '그룹 머리 12',
  rowTitle: '펼침 행 라벨',
  rowDescription: '펼침 행 설명',
  body: '펼치면 보이는 본문이에요. 자세한 설명이 여기에 들어가요.',
} as const;

/** 고정폭 보고 블록 견본(합성 값, 실제 보고 글의 모양만 따른다) */
export const REPORT_BLOCK = {
  title: '복사할 내용',
  caption: '견본 설명 글이에요. 블록 바로 앞에 놓여요.',
  short: 'sample: 견본 블록\nversion: 0.1.0 (core 0.1.0)\nsettings:\n  keepAwake: on\n  theme: system\nstamp: 2026-01-02T03:04:05.000Z',
  long: `sample: 긴 줄\nlongValue: ${'0123456789.'.repeat(12)}\n  indented: ${'긴값'.repeat(30)}`,
} as const;

export const NOTICE = {
  title: '알림 제목',
  body: '알림 본문이에요. 무슨 일이 있었는지 한두 문장으로 말해요.',
  action1: '다시 시도',
  action2: '자세히',
  action3: '닫기 전에 보기',
  /** 업데이트 배너의 바뀐 점 견본(줄마다 항목, 합성 문구) */
  notes: '첫째 바뀐 점이에요\n둘째 바뀐 점이에요\n셋째 바뀐 점이에요',
} as const;

/** 배너 모양 견본(UI 개편 DC-25 ③, BANNER_SHAPE): 합성 문구. 어느 상태에서 어떤 배너가 뜨는지는 앱 장면(x-*)이 원천이다 */
export const BANNER = {
  heading: '배너 모양',
  body: '배너 견본 본문이에요.',
  help: '도움말 보기: 견본 주제',
  blocked: '진행 중인 동작',
} as const;

/** 토스트 견본(UI 개편 DC-25 ②): ui/Toast가 Notice에 더하는 모양. 타이머·애니메이션 없이 흐름 안에 그린다 */
export const TOAST = {
  heading: '토스트',
  completed: '견본 영상을 마쳤어요',
  error: '견본 동작을 하지 못했어요',
  long: `‘${'아주 긴 견본 영상 이름이 이어져요 '.repeat(3).trim()}’ 영상을 마쳤어요`,
} as const;

export const DIALOG = {
  confirmTitle: '이 동작을 할까요?',
  confirmBody: '되돌릴 수 없는 동작이 아니에요. 필요하면 다시 할 수 있어요.',
  dangerTitle: '‘견본 제목’ 다운로드를 취소할까요?',
  dangerBody: '다운로드한 부분은 지워지고 새로 다운로드해야 해요.',
  customTitle: '값을 입력해요',
  loadingTitle: '창을 닫을까요?',
  loadingBody: '다운로드 중인 작업이 있어요.',
  safe: '그대로 두기',
  run: '실행하기',
  cancelRun: '취소하기',
  open: {
    confirm: '확인 대화상자',
    danger: '위험 대화상자',
    custom: '본문 있는 대화상자',
    loading: '진행 중 대화상자',
  },
} as const;

export const MENU = {
  label: '더 보기',
  text: '계정 메뉴',
  items: ['폴더 열기', '주소 복사', '목록에서 지우기', '지금은 쓸 수 없음'],
  choosing: '고르는 메뉴',
  group: '견본 채널',
  channels: [
    { id: 'a', label: '가온 견본 채널' },
    { id: 'b', label: '이름이 아주 길어서 두 줄로 나뉘는 견본 채널이에요' },
    { id: 'c', label: 'beta' },
  ],
} as const;

export const PROGRESS = {
  label: '다운로드 정도',
  values: [0, 42, 99] as const,
  valuetext: (v: number | null) => (v == null ? '진행 정도를 알 수 없어요' : `${v}퍼센트 다운로드했어요`),
} as const;

export const EMPTY = {
  title: '다운로드할 주소를 붙여 넣어 보세요',
  body: '영상 주소를 복사해서 위 칸에 붙여 넣으면 화질을 고를 수 있어요.',
  steps: ['주소를 복사해요', '칸에 붙여 넣어요', '화질을 골라 다운로드해요'],
  action: '주소 붙여 넣기',
} as const;

export const SURFACE = {
  groupLabel: '설정 묶음',
  cardTitle: '카드 제목',
  cardBody: '카드 본문이에요.',
  cardAction: '저장',
  rowLabel: '행 이름',
  rowHelp: '이 행이 하는 일을 한 줄로 설명해요.',
  rowValue: '/견본/경로/폴더',
  fieldLabel: '이름',
  fieldHelp: '입력 칸 아래 도움말이에요.',
  fieldAction: '바꾸기',
  readingText: '읽는 글이 들어가는 좁은 열이에요. 줄이 너무 길어지지 않게 폭을 줄여요.',
  contentText: '본문 열이에요.',
} as const;

export const TOOLBAR = {
  app: '앱 이름',
  back: '뒤로',
  settings: '설정',
  /** 세 구성(UI 개편 DC-25 ④): 홈·설정·로그인 */
  home: '홈',
  settingsView: '설정 화면',
  login: '로그인 화면',
  heading: '설정',
  account: '견본 채널',
  accountLong: '아주아주 긴 견본 채널 이름이 이어지는 채널',
  accountMenu: '계정 메뉴',
  logout: '로그아웃…',
  dropToggle: '끌어 놓기 안내 보기',
} as const;

/** 이 갤러리가 보여 주는 섹션 이름 전부(shots.spec이 같은 목록을 쓴다) */
export const SECTIONS = [
  'buttons',
  'icon-buttons',
  'fields',
  'select',
  'switches',
  'radio',
  'disclosure',
  'report-block',
  'notice',
  'dialog',
  'menu',
  'badge',
  'progress',
  'skeleton',
  'empty',
  'surface',
  'toolbar',
  'choices',
  'cards',
  'live',
  'windows',
  'icons',
] as const;


/** 아이콘 버튼의 접근 이름(글자 없는 버튼이라 이름이 곧 라벨이다) */
export const ICON_LABELS: Record<(typeof ICON_BUTTON_ICONS)[number], string> = {
  x: '닫기',
  ellipsis: '더 보기',
  'chevron-down': '아래로 펼치기',
  'chevron-up': '위로 접기',
  'chevron-left': '이전',
  'chevron-right': '다음',
  eye: '값 보기',
  'eye-off': '값 가리기',
  'arrow-left': '뒤로 가기',
  settings: '설정 열기',
  scan: '전체 보기',
  'skip-back': '구간 처음으로 가기',
  'skip-forward': '구간 끝으로 가기',
  rewind: '5초 뒤로 가기',
  'fast-forward': '5초 앞으로 가기',
  play: '영상 보기',
  pause: '일시정지',
  'volume-2': '소리 끄기',
  'volume-x': '소리 끄기',
  folder: '폴더에서 보기',
  download: '다운로드',
  'rotate-cw': '다시 불러오기',
  'zoom-in': '확대',
  'zoom-out': '축소',
  repeat: '반복하기',
};

/** 탭·칩·떠오르는 면·찾기 칸·줄 단추 견본 */
export const CHOICES = {
  tabs: '탭',
  tabsSide: '왼쪽 목록',
  tabList: [
    { id: 'live', label: '첫째 탭' },
    { id: 'videos', label: '둘째 탭' },
    { id: 'clips', label: '셋째 탭' },
  ],
  panel: '탭 판의 내용이에요.',
  chips: '거르기 칩',
  chipList: [
    { id: 'all', label: '모두', count: 128 },
    { id: 'none', label: '안 한 것', count: 96 },
    { id: 'part', label: '일부만', count: 4 },
    { id: 'full', label: '다 한 것', count: 0 },
  ],
  chipsPlain: '거르기 칩, 수 없음',
  chipsOff: '거르기 칩, 꺼짐',
  chipListOff: [
    { id: 'all', label: '모두' },
    { id: 'none', label: '안 한 것', disabled: true },
    { id: 'part', label: '일부만', disabled: true },
  ],
  chipListPlain: [
    { id: 'all', label: '모두' },
    { id: 'none', label: '안 한 것' },
  ],
  segmented: '떠오르는 면',
  segments: [
    { id: 'all', label: '전체' },
    { id: 'range', label: '구간' },
  ],
  segmentedOff: '떠오르는 면, 한쪽 꺼짐',
  segmentsOff: [
    { id: 'all', label: '전체' },
    { id: 'range', label: '구간', disabled: true },
  ],
  search: '견본 찾기',
  searchFilled: '견본 찾기, 값 있음',
  area: '두 줄 칸',
  rowButton: '줄 단추',
  folder: '저장 폴더',
  fileName: '파일 이름',
  path: 'D:\\견본 폴더',
} as const;

/** 카드 견본(합성 제목) */
export const CARDS = {
  kinds: '그림이 없을 때',
  duration: '3:07:12',
  meta: '12. 24. · 견본 종류',
  download: '다운로드',
  folder: '폴더에서 보기',
  titles: ['짧은 제목', TEXT.long, '녹화가 있는 견본 영상', TEXT.unbroken],
  badges: {
    done: { icon: 'check', label: '다 했어요' },
    part: { icon: 'scissors', label: '일부만' },
    active: { icon: 'download', label: '37%', lead: '받는 중' },
    problem: { icon: 'triangle-alert', label: '멈춤' },
  },
  notes: { plain: '흐린 알림 줄', neutral: '보통 알림 줄', warning: '경고 알림 줄' },
  hint: '자세히 보기',
  recording: '녹화 중',
  finish: '녹화 마치기',
  avatars: '채널 표시',
  channels: [
    { name: '가온', seed: 'sample-a' },
    { name: 'beta', seed: 'sample-b' },
    { name: '다솜', seed: 'sample-c' },
    { name: '라온', seed: 'sample-d' },
  ],
} as const;

/** 카드 그림 견본: 바깥 주소 없이 그린 작은 SVG */
export function thumbArt(i: number): string {
  const hue = (i * 57) % 360;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 90"><rect width="160" height="90" fill="hsl(${hue} 30% 55%)"/><circle cx="${40 + i * 14}" cy="52" r="26" fill="hsl(${hue} 40% 75%)"/></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

export const WINDOW = {
  open: '창 열기',
  title: '큰 창 제목',
  body: '안여백과 머리는 안의 내용이 그려요.',
  close: '닫기',
  callout: '말풍선 열기',
  calloutTitle: '여기를 눌러 주세요',
  calloutBody: '짧은 설명 한 문장이에요.',
  progress: '4단계 가운데 2단계',
  quit: '그만 보기',
  next: '다음',
} as const;

export const KBD = 'Esc';

/** 이름표 조각 결합(템플릿 안 조각 결합은 DS6이 막는다) */
export const pair = (a: string, b: string) => `${a} · ${b}`;

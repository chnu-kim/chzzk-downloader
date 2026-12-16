// 웹 deck 한국어 문구(합쇼체, ADR-0034). 랜딩·문서·관리·로그인 흐름 화면 전부.
// 웹 deck 값의 원천은 이 파일이다(content.md §15.3은 해요체 시절의 이력). 키는 중첩 객체이고 경로는 `.`로 잇는다(예 linkGone.title).
// 규칙(design-copy 웹 규칙): 본문은 ~습니다, 요청·권유 문장만 ~하세요, 버튼·메뉴·제목은 명사형(‘다’·‘요’로 끝나지 않는다),
// 제목·라벨에는 마침표 없음, 본문에는 있음, 따옴표는 ‘ ’(content.md §3·§6). 앱 deck(ko.ts)은 해요체 그대로다.
// 허가 라벨 하나를 `allow`와 감사 기록 `audit.allow`(동작 이름으로 찾는 표)가 같이 쓴다(DC11: 같은 값의 키를 둘 두지 않는다)
const ALLOW_LABEL = "허가";

export const COPY = {
  siteName: "VOD 클립 다운로더",
  // 랜딩 <title>·OG 제목. htmlPage가 이 값이면 " · 앱 이름" 꼬리를 붙이지 않는다
  siteTitle: "VOD 클립 다운로더 — 치지직 영상을 받는 비공식 도구",
  errorTitlePrefix: "오류: ",
  // 앱 로그인 확인(S12, ADR-0046): 제목 → 단계 셋 → 경고 → 로그인 전 고지 → [계속]
  loginTitle: "앱 로그인",
  loginSteps: {
    a11y: "로그인 순서",
    chzzk: "[계속]을 누르면 치지직 로그인 화면으로 이동합니다.",
    signIn: "치지직 로그인과 동의를 마칩니다.",
    back: "로그인이 끝나면 앱으로 돌아갑니다. 이 브라우저 창은 닫아도 됩니다.",
  },
  loginWarning: "VOD 클립 다운로더 앱에서 직접 시작한 로그인이 아니면 이 창을 닫으세요. 다른 사람이 보낸 주소라면 계속하지 마세요. 로그인 뒤 주소창에 나오는 주소는 다른 사람에게 보내지 마세요.",
  loginContinue: "계속",
  // 안내·오류 페이지(S19, ADR-0046): 제목이 무슨 일인지, 본문이 왜와 다음에 할 일을 말한다. 같은 본문은 키 하나를 같이 쓴다
  // 앱 흐름의 공통 다음 할 일(만료·이미 씀·취소·실패): 앱으로 돌아가 다시 시작한다
  appRetry: { body: "앱으로 돌아가 [치지직으로 로그인]을 다시 누르세요." },
  linkGone: { title: "로그인 주소 만료", body: "로그인 주소는 잠시 동안만 쓸 수 있고, 이 주소는 쓸 수 있는 시간이 지났습니다." },
  linkUsed: { title: "이미 쓴 로그인 주소", body: "로그인 주소는 한 번만 쓸 수 있습니다." },
  badRequest: { title: "요청 확인 불가", body: "다른 탭에서 로그아웃했거나 페이지를 오래 열어 두면 요청을 확인할 수 없습니다. 페이지를 새로 연 뒤 다시 시도하세요." },
  // 왜 → 기다릴 시간(retryIn) → 계속되면 문제 보고 링크(WCAG 3.3.3, 사이트 개편 5회차)
  rateLimited: { title: "요청이 너무 많음", body: "짧은 시간에 같은 요청이 많이 와서 잠시 받지 않고 있습니다." },
  busy: { title: "로그인 요청이 많음" },
  retryLater: { body: "잠시 뒤 다시 시도하세요." },
  // 기다릴 시간을 알 때(Retry-After). wait는 retryWait가 만든 "N초"·"N분"이다
  retryIn: (wait: string): string => `${wait} 뒤 다시 시도하세요.`,
  retryWait: (n: number, minutes: boolean): string => (minutes ? `${n}분` : `${n}초`),
  badFormat: { title: "요청 형식 오류" },
  adminOnly: { title: "관리자 전용 페이지", body: "이 페이지는 관리자 채널로 로그인했을 때만 열립니다." },
  outdatedApp: { title: "앱 업데이트 필요", body: "설치된 앱이 오래되어 지금의 로그인 방식을 쓸 수 없습니다. 새 버전을 받아 설치한 뒤 다시 로그인하세요." },
  // 처리하지 못한 서버 오류(5xx 공통). 상태 코드 숫자는 쓰지 않는다
  serverError: { title: "서버 오류", body: "요청을 처리하지 못했습니다. 잠시 뒤 다시 시도하고, 계속되면 아래 메일로 알리세요." },
  // 상태 판의 다음 할 일 링크(spec-ia §7.6). 대상은 pages.ts NEXT 표가 정한다
  loginGuide: "로그인 방법",
  updateGuide: "업데이트 방법",
  editorsDoc: "편집자 문서",
  getInstaller: "설치 파일 받기",
  relogin: "다시 로그인",
  cancel: "취소",
  // 앱 흐름(또는 흐름을 모를 때)의 완료: 앱으로 돌아가라는 다음 할 일. 웹 흐름은 /me로 바로 가므로 이 판을 거의 보지 않는다
  doneOk: { title: "로그인 완료", body: "앱으로 돌아가세요. 앱이 로그인을 확인하고 다음 화면으로 넘어갑니다. 이 브라우저 창은 닫아도 됩니다.", webBody: "이 브라우저로 로그인했습니다." },
  // 로그인 거부 판(사이트 개편 3회차): 이유 한 문장 → 할 일 목록(메일은 한 번) → 자동 결정 고지 한 줄 → 삭제 요청 확인 값
  doneDenied: {
    title: "로그인 거부",
    body: "이 채널은 사용 허가가 없습니다.",
    todoTitle: "할 일",
    // 허가 요청과 다시 검토 요청을 같은 메일 한 통으로 받는다
    mail: "허가를 받거나 이 결정을 다시 검토받으려면 아래 [메일로 허가 요청]을 눌러 채널 이름을 알리세요.",
    otherAccount: "다른 계정으로 로그인하려면 네이버에서 로그아웃한 뒤 다시 로그인하세요.",
    // 거부 이유가 있을 때의 제목·이유(allowlist-open.md §5.3). 이유가 없을 때(부트스트랩·상한 0)는 위의 값을 쓴다. 용어는 ‘하루 자동 허가 수’(content.md 용어집)
    dailyLimit: { title: "오늘의 자동 허가 마감", body: "오늘 새로 자동 허가할 수 있는 채널 수(하루 자동 허가 수)가 다 찼습니다.", wait: "한국 시간 자정이 지난 뒤 다시 로그인하세요." },
    // 자동화된 결정 고지(개인정보 보호법 제37조의2, 처리방침 #automated): 거부 판마다 한 줄 + 처리방침 링크(글자는 목적지 절 제목)
    auto: "이 결정은 하루 자동 허가 수와 차단 여부에 따라 자동으로 정해졌습니다.",
    autoLink: "자동 허가와 거부",
    // 로그인이 거부된 채널은 ‘내 기기’를 열 수 없어 이 판에서 확인 값을 보인다(처리방침 제10조)
    erase: "이 채널의 정보를 지우려면 아래 [메일로 지우기 요청]을 누르세요. 확인 값이 채워진 메일이 열립니다.",
    blocked: { title: "사용이 막힌 채널", body: "관리자가 이 채널의 사용을 막았습니다." },
    // 초대 줄은 거부 이유마다 다르다(사이트 개편 5회차): 기본은 관리자 허가, 하루 상한은 다음 날 자동 허가(앱 auth.dailyLimit.editorHint와 같은 사실), 차단은 이어지지 않는다
    invite: (owner: string): string => `초대는 기록해 두었습니다. 관리자가 허가하면 ‘${owner}’ 채널의 편집자가 됩니다.`,
    inviteDaily: (owner: string): string => `초대는 기록해 두었습니다. 한국 시간 자정이 지난 뒤 다시 로그인하면 ‘${owner}’ 채널의 편집자가 됩니다.`,
    inviteBlocked: (owner: string): string => `이 채널은 사용이 막혀 있어 ‘${owner}’ 채널의 편집자가 될 수 없습니다.`,
    // 잘못된 계정으로 들어온 사람이 스스로 끊는 순서(106 (차) ②). 첫 단계의 동작 [초대 취소]가 목록 바로 아래에 있다
    wrongAccount: {
      title: "다른 채널로 로그인했다면",
      cancel: "아래 [초대 취소]를 눌러 이 채널에 기록된 초대를 지우세요.",
      logout: "네이버에서 로그아웃하세요.",
      reopen: "채널 주인에게 새 초대 주소를 받아 초대받을 채널로 로그인하세요.",
    },
  },
  // 앱 흐름(또는 흐름을 모를 때)은 appRetry.body가 첫 문장이다(ADR-0046). webBody = 웹 흐름, 아래 [다시 로그인]으로 이어진다
  // 무슨 일이 있었는지(취소함)가 두 흐름 모두의 첫 문장이다
  doneCancelled: { title: "로그인 취소", body: "치지직 로그인 화면에서 로그인을 취소했습니다." },
  doneFailed: { title: "로그인 실패", body: "로그인을 마치지 못했습니다.", webBody: "로그인을 마치지 못했습니다. [다시 로그인]을 눌러 처음부터 다시 하세요." },
  // 흐름 종류를 모를 때(흐름이 끝난 뒤 새로고침 등)의 다음 할 일: 앱·웹 두 길을 함께(사이트 개편 5회차)
  unknownRetry: { body: "앱에서 시작했다면 앱으로 돌아가 [치지직으로 로그인]을 다시 누르세요. 웹사이트에서 시작했다면 아래 [다시 로그인]을 누르세요." },
  // 실패 × 카카오톡 인앱에서만 덧붙이는 한 단락(막지 않고 실패 뒤에만 보충한다, web.md §6.1). 웹 흐름이면 아래 두 단계가 이어진다
  inAppHint: "카카오톡 안에서 연 화면에서는 로그인이 끊길 수 있습니다.",
  // 카카오톡 안의 웹 흐름 실패: 기본 브라우저에서 내 기기 주소를 열어 다시 로그인한다(그 안의 [다시 로그인]은 같은 실패를 되풀이한다)
  inAppSteps: { copy: "아래 주소를 복사하세요.", open: "기본 브라우저(Chrome·Safari 등)에 붙여넣어 연 뒤 [치지직으로 로그인]을 누르세요." },
  channelLabel: "채널",
  channelIdLabel: "채널 ID",
  home: "처음으로",
  // csrf·Origin이 맞지 않은 관리 POST의 오류 페이지에서 원래 화면으로 가는 링크(web.md §6.2)
  reloadAdmin: "관리 화면 새로 열기",
  // 단계 (e) 배선이 미리 넣은 키(content.md §15.3·§11 값 그대로). 참조는 각 묶음이 만든다(DC11은 그 뒤에 0이 된다)
  // 로그인 전 고지 네 줄의 제목(로그인 폼이 있는 응답: 내 기기·앱 로그인 확인·초대, spec-ia §1.2)
  consentTitle: "개인정보 안내",
  // 앱 화면 그림의 휴대폰 판(599px 이하, shot.ts). 넓은 판을 왼쪽 300만 잘라 낸 그림이라 대체 글은 그 판에 보이는 것만 말한다.
  // label은 캡션 끝의 넓은 판 파일로 가는 링크(캡션의 명사와 같은 이름, 그림마다 달라 한 페이지에서 겹치지 않는다)
  shotNarrow: {
    jobs: {
      a11y: "앱 다운로드 목록의 왼쪽 부분. 받는 중인 영상 둘의 제목과 진행 막대, 받은 크기, 대기 중인 영상 하나, 완료된 클립 하나가 보입니다.",
      label: "다운로드 목록 전체 보기",
    },
    range: {
      a11y: "불러온 영상 카드의 왼쪽 부분. 영상 제목, 받을 구간의 시작·끝 시각과 길이, 화질 목록, 저장 폴더와 파일 이름 칸이 보입니다.",
      label: "구간과 화질을 고르는 카드 전체 보기",
    },
    settings: {
      a11y: "앱 설정 화면의 왼쪽 부분. 저장 위치, 동시에 받는 영상 수, 한 번에 받는 조각 수, 두 가지 속도 제한의 이름과 설명이 보입니다.",
      label: "앱 설정 화면 전체 보기",
    },
  },
  landing: {
    consent: {
      // ‘만’으로 단정하지 않는다: 앱 로그인은 앱 버전과 운영체제 이름도 저장한다(처리방침 1-2, u-privacy §10)
      collect: "로그인하면 치지직에서 채널 이름과 채널 ID를 받습니다. 앱으로 로그인하면 앱 버전과 운영체제 이름도 저장합니다.",
      // 처리방침 ‘쓰는 곳’과 같은 범위(처리방침 요약·제2조). ‘에만’으로 처리방침보다 좁게 닫지 않는다
      use: "받은 정보는 로그인과 사용 허가 확인, ‘내 기기’ 표시와 끊기, 편집자 기능, 앱 업데이트 확인, 남용 방지에 씁니다.",
      exclude: "네이버 비밀번호는 받지 않습니다.",
      revoke: "로그인한 기기는 ‘내 기기’에서 끊을 수 있습니다.",
      // 내 기기(/me) 자신의 고지: 지금 보는 화면이 ‘내 기기’라 자기를 가리키지 않는다(4회차)
      revokeHere: "로그인한 기기는 이 페이지에서 끊을 수 있습니다.",
      // 보관 기간과 국외 처리(처리방침 제3조·제7조), 약관 동의(이용약관 제3조 ②). 아래에 두 문서 링크가 붙는다
      keep: "채널 ID와 채널 이름이 담긴 허가 기록은 허가가 이어지는 동안 남습니다. 받은 정보는 미국 회사 Cloudflare의 설비에서 처리하며 국외에 저장될 수 있습니다.",
      // 로그인할 때마다 지금 약관의 시행일을 보인다(약관이 바뀌면 다음 로그인 화면이 새 시행일로 알린다, 약관 제4조 ③)
      terms: (effective: string): string => `로그인하면 이용약관(${effective} 시행)에 동의한 것으로 봅니다.`,
    },
    // 문의 메일 카드 한 문단(사이트 개편 3회차): 문제 보고용 정보 안내 + 쿠키·비밀번호 경고 한 번. 사이트에는 저장소 주소를 쓰지 않는다(ADR-0041)
    contact: "앱에서 생긴 문제라면 [문제 보고용 정보 복사]를 누른 뒤 메일에 붙여넣으세요. 복사한 내용에는 채널 이름이나 로그인 정보가 들어가지 않습니다. 메일에 쿠키나 비밀번호는 적지 마세요.",
    // ---- 랜딩 구획(ADR-0038, spec-design S1). 사실은 u-privacy 사실표와 코드 상수에서 온다(수치·평가 없음) ----
    hero: { body: "내 치지직 다시보기와 클립을 원하는 화질로 내 컴퓨터에 받습니다. 받다가 끊겨도 받은 곳부터 이어받습니다." },
    // 히어로 아래 사실 줄(가로 목록). 무료 표기는 사용자 결정(2026-12-16)
    facts: { signed: "업데이트 서명 확인", sums: "설치 파일 SHA-256 공개", noAds: "광고·분석 없음", free: "무료" },
    // 히어로 그림(다운로드 목록)과 기능 그림(구간 카드)의 대체 글·캡션. 캡션은 모든 그림이 한 형식이다: ‘무엇(운영체제 화면). 예시 고지’(문서 그림과 같다)
    shotJobs: {
      a11y: "앱의 다운로드 목록 화면. 받는 중인 영상은 진행 막대와 진행률, 속도, 남은 시간을, 받기를 마친 영상은 완료 표시와 파일 크기를 보여 줍니다.",
      body: "다운로드 목록(Windows 화면). 그림 속 채널과 영상은 예시입니다.",
    },
    shotRange: {
      a11y: "불러온 영상 카드 화면. 받을 구간의 시작·끝 시각과 길이, 화질별 예상 용량, 저장 폴더와 파일 이름이 보입니다.",
      body: "구간과 화질을 고르는 카드(Windows 화면). 그림 속 채널과 영상은 예시입니다.",
    },
    featuresTitle: "주요 기능",
    // 기능 블록 넷: 제목 + 두 문장. 각 블록 아래 링크는 그 문서 장의 제목(docLink)이다
    features: {
      download: { title: "다시보기·클립·생방송 받기", body: "빠른 다시보기, 일반 VOD, 클립을 원하는 화질로 받습니다. 방송 중인 생방송은 녹화해서 받습니다." },
      range: { title: "구간만 받기와 미리보기", body: "빠른 다시보기에서 필요한 구간만 골라 받습니다. 받기 전에 미리보기로 영상을 확인할 수 있습니다." },
      resume: { title: "끊겨도 이어받기", body: "인터넷이 끊기거나 앱을 닫아도 받은 부분은 남습니다. 다시 열면 그 자리부터 이어받습니다." },
      editors: { title: "맡은 채널의 영상 받기", body: "채널 주인이 편집자로 초대하면 그 채널의 다시보기와 클립도 받을 수 있습니다." },
    },
    trustTitle: "개인정보와 보안",
    trust: {
      collect: { title: "받는 정보", body: "로그인하면 채널 ID와 채널 이름, 로그인한 시각을 기록합니다. 앱으로 로그인하면 앱 버전과 운영체제도 함께 기록합니다." },
      exclude: { title: "받지 않는 정보", body: "네이버 비밀번호는 받지 않습니다. 연령 제한 영상에 쓰는 네이버 쿠키는 내 컴퓨터에만 저장하고 이 사이트로 보내지 않습니다." },
      verify: { title: "설치 파일 확인", body: "설치 파일마다 SHA-256 값을 공개합니다. 앱 안 업데이트는 서명을 확인한 뒤에 설치합니다." },
      unsigned: {
        title: "코드 서명 인증서 없음",
        body: "Windows와 macOS의 코드 서명 인증서가 없습니다. 그래서 처음 열 때 Windows는 ‘PC 보호’ 창을, macOS는 손상 경고를 띄울 수 있습니다.",
      },
    },
    // 신뢰 절·설치 파일 페이지가 같이 쓰는 링크(/docs/install#verify)
    verifyLink: "설치 파일 확인 방법",
    // 시작 단계 셋(번호는 마크업이 붙인다)
    steps: {
      install: { title: "설치", body: "운영체제에 맞는 설치 파일을 받아 실행합니다." },
      login: { title: "로그인", body: "앱에서 [치지직으로 로그인]을 누르면 브라우저가 열립니다. 로그인을 마치면 앱으로 돌아갑니다. 로그인할 수 없으면 이유와 다음에 할 일을 앱이 알려 줍니다." },
      get: { title: "받기", body: "치지직 영상 주소를 붙여넣고 화질을 고른 뒤 [받기]를 누릅니다." },
    },
    osInstallTitle: "운영체제별 설치 방법",
    devicesTitle: "내 기기 관리",
    // 웹 로그인으로 하는 일 목록은 문서·FAQ·내 기기와 같다(사이트 개편 5회차 web-login-purpose-outdated)
    devices: { body: "웹에서 로그인하면 로그인한 기기를 보고 끊고, 편집자 초대를 받거나 그만두고, 내 정보를 지울 수 있습니다. 앱을 쓸 때는 앱에서 따로 로그인합니다." },
    faqAll: "자주 묻는 질문 전체 보기",
    // 홈 FAQ 카드 바닥의 링크(뒤에 숨은 글자로 질문이 붙는다)
    faqMore: "답 전체 보기",
    helpDocs: { body: "설치부터 기능별 사용법까지 장별로 정리했습니다." },
    // 앱 오류 안내의 링크 글자는 ‘도움말 보기: 주제’다(앱 ko.ts help.link.label)
    helpTopics: { body: "앱이 알려 준 문제를 푸는 방법을 모았습니다. 앱 오류 안내의 ‘도움말 보기’가 이곳으로 이어집니다." },
  },
  // 랜딩·설치 파일 페이지의 링크 버튼과 링크 글자
  seeFiles: "설치 파일 보기",
  seeDocs: "문서 보기",
  seeHelp: "도움말 보기",
  // 히어로 주 버튼 옆: 감지한 OS 밖의 운영체제 이름을 ·로 이어 받는다
  otherOsFiles: (names: string): string => `${names}용 설치 파일`,
  // 문서 장으로 가는 링크(링크 목적이 글자에 드러나게 장 제목을 넣는다, WCAG 2.4.4)
  docLink: (title: string): string => `${title} 문서`,
  installHow: (os: string): string => `${os} 설치 방법`,
  // 히어로 경고 예고에서 같은 페이지의 그 운영체제 펼침으로 가는 링크. 펼침 끝의 문서 링크(installHow)와 이름이 겹치지 않는다(docs-same-name-links, 4회차)
  installSteps: (os: string): string => `${os} 설치 순서`,
  // 운영 정보(바닥글 첫 칸·상태 판 문의 줄·/privacy가 쓴다). 메일 주소는 글자 그대로 보이는 mailto 링크다
  contactEmail: "chanuuuu@naver.com",
  operatorLine: "개인 개발자가 운영합니다.",
  loginTwice: "이 페이지에서 로그인했어도 앱을 처음 열 때 한 번 더 로그인합니다.",
  mobileBlock: "컴퓨터에서 쓰는 앱입니다. 휴대폰에는 설치할 수 없습니다. 컴퓨터에서 이 주소를 여세요.",
  // 골격(헤더 배지·skip link·바닥글 고지, web.md §3). 고지 둘은 앱 ko.ts notice.*와 같은 키·같은 사실 낱말이다(DC6, ADR-0034)
  pill: "비공식 도구",
  skipLink: "본문으로 건너가기",
  // 헤더 nav의 이름(보조 기술이 읽는다)
  siteNav: "사이트",
  // 머리글 nav 항목(ADR-0041): 설치 파일(downloadsTitle, 페이지 제목·바닥글과 같은 이름)·문서·도움말(helpTitle)·내 기기(devicesTitle). 같은 값의 키는 하나만 둔다(DC11)
  docsTitle: "문서",
  // 바닥글(ADR-0041): nav 이름, 묶음 제목 셋, 링크(설치 파일 downloadsTitle·문서 docsTitle·도움말·처리방침·라이선스는 위 키를 같이 쓴다)
  footerNav: "바닥글",
  footerProductTitle: "제품",
  footerHelpTitle: "도움",
  footerPolicyTitle: "정책",
  faqTitle: "자주 묻는 질문",
  termsTitle: "이용약관",
  contactMail: "문의 메일",
  // 제목·본문을 채운 메일 쓰기 링크(mailto subject·body, JS 없음). 손으로 옮겨 적다 틀리면 요청이 실패한다(erase-denied-mail-not-prefilled, 4회차).
  // 본문은 줄마다 ‘이름: 값’이고 값은 화면에 보이는 것과 같다. 메일 앱이 없으면 아래 주소를 그대로 쓴다
  mailDraft: {
    eraseSubject: "내 정보 지우기 요청",
    eraseButton: "메일로 지우기 요청",
    accessSubject: "사용 허가 요청",
    accessButton: "메일로 허가 요청",
    channelName: "채널 이름",
    fallback: "메일 앱이 열리지 않으면 이 주소로 보내세요.",
  },
  notice: {
    unofficial: "VOD 클립 다운로더는 네이버나 치지직이 만들거나 보증하지 않은 비공식 도구입니다. 치지직과 NAVER는 NAVER Corp.의 상표입니다. 이 앱은 로그인한 채널과 맡은 채널의 영상과 클립만 받도록 만들었습니다.",
    short: "비공식 도구입니다. 네이버·치지직과 제휴하거나 보증받지 않았습니다.",
  },
  // 랜딩 OG·description(content.md §11). 로그인 여부·채널·버전과 무관한 고정 문구
  ogDescription: "내 치지직 다시보기와 클립을 내 컴퓨터에 받습니다. 네이버·치지직이 만들거나 보증하지 않은 비공식 도구입니다.",
  // /download의 description·og(랜딩과 다른 요지, 색인 페이지끼리 겹치지 않는다)
  downloadOg: "VOD 클립 다운로더의 Windows·macOS·Linux 설치 파일과 SHA-256 확인 값입니다.",
  // 헤더 nav·바닥글·읽기 페이지 제목이 같이 쓴다(같은 값의 키는 하나, content.md §19-14)
  helpTitle: "도움말",
  privacyTitle: "개인정보 처리방침",
  // 앱 자체의 사용 조건(PolyForm Strict)은 오픈소스가 아니라 페이지 이름은 ‘라이선스’다(사이트 개편 2회차)
  licensesTitle: "라이선스",
  // /licenses(spec-ia S10): 첫 문단, 항목마다 한 줄 요약의 이름 셋, 쓰는 곳(원천 licenses/의 절 이름 → 설명)
  licensesIntro: "이 앱의 사용 조건(라이선스 원문)과, 앱과 웹사이트에 들어간 오픈소스의 고지를 모두 싣습니다.",
  // 앱에 함께 묶여 배포되는 그 밖의 오픈소스(scripts/design/third-party.mjs 생성물, 사이트 개편 3회차 terms-oss-notice-incomplete)
  thirdPartyTitle: "앱에 들어간 그 밖의 오픈소스",
  thirdPartyIntro: (n: number): string => `앱 프로그램에 함께 묶여 배포되는 오픈소스 패키지 ${n}개의 고지입니다. 라이선스 원문이 같은 패키지끼리 묶었고, 패키지마다 저작권 표시를 적었습니다.`,
  thirdPartySynthNote: "‘표준 원문’ 표시는 패키지에 라이선스 파일이 없어, 그 패키지가 밝힌 라이선스의 표준 원문을 실었다는 뜻입니다.",
  thirdPartySynth: "표준 원문",
  thirdPartyOther: "그 밖의 고지",
  thirdPartySummary: (label: string, first: string, n: number): string => (n === 1 ? `${label} · ${first}` : `${label} · ${first} 외 ${n - 1}개`),
  // 앱 자체의 라이선스 절(약관 제13조가 /licenses#app으로 가리킨다). 절 제목은 머리글 사이트 이름과 겹치지 않는 ‘앱 라이선스’다(사이트 개편 3회차)
  appLicenseTitle: "앱 라이선스",
  // 원문 첫 줄(Required Notice)은 저장소 주소 대신 운영자 표기로 싣는다(사이트에 저장소 주소를 쓰지 않는다, ADR-0041)
  // 번역이 아니라 저작권자 표기를 바꿨다: 한 일을 그대로 적는다(사이트 개편 5회차 app-license-notice-diverges)
  appLicenseNoticeNote: "원문은 영어 그대로 싣고, 첫 줄(Required Notice)의 저작권자 표기만 이 사이트의 표기(개인 개발자)로 바꿨습니다.",
  // 오픈소스 항목의 고지 원문(접힘 요약 줄). 같은 글자의 접힘이 여럿이라 대상 이름을 앞에 둔다(licenses-duplicate-disclosure-names)
  licenseOriginal: (name: string): string => `${name} 고지 원문`,
  appLicenseName: "PolyForm Strict License 1.0.0",
  licenseLabel: "적용 라이선스",
  versionLabel: "버전",
  usedInLabel: "쓰는 곳",
  licenseUse: { app: "이 앱 프로그램 자체의 사용 조건(오픈소스 라이선스가 아닙니다, 이용약관 제13조)", lucide: "앱과 웹사이트의 아이콘", hlsjs: "앱의 받기 전 미리보기" },
  // 도움말 첫 문단(웹이 앱보다 새로울 수 있다, web.md §10)과 절 차례의 이름
  helpIntro: "설치·로그인·받기에서 막혔을 때 할 일을 주제별로 모았습니다. 화면이 앱과 다르면 앱을 업데이트하세요.",
  // /help 차례 묶음 이름(spec-ia S7 증상 묶음 다섯, 순서와 소속은 reading-view.ts HELP_GROUPS). report는 마지막 묶음이자 절 끝 링크의 앞말이다
  // 로그인·받기 묶음 이름은 랜딩 단계 제목(landing.steps.login·get.title)과 같은 값이라 키를 두지 않는다(DC11, reading-view HELP_GROUP_LABELS)
  helpGroups: { install: "설치와 업데이트", more: "다른 채널·명령줄", report: "그래도 안 되면" },
  // flash 알림·오류 요약(web.md §6.3)
  sessionGone: "로그인이 만료되었습니다. 다시 로그인한 뒤 같은 동작을 하세요.",
  alreadyDone: "이미 처리되었습니다.",
  // 편집자 위임(delegation.md §5·§7.3, worker.md 구현 중 변경 106). 함수 값의 이름은 공격자가 정한다: 화면은 태그드 템플릿이 이스케이프한다
  myChannel: "내 채널",
  leaveDelegation: "편집자 그만두기",
  cancelInvite: "초대 취소",
  invite: {
    title: (owner: string): string => `‘${owner}’ 채널의 편집자 초대`,
    // 로그인하지 않은 브라우저에서는 이 페이지의 로그인이 곧 수락이다(auth.ts webDestination accepted, delegation.md §5.1).
    // 이미 로그인한 브라우저는 확인 페이지의 [편집자 되기]가 수락이다(invite.confirm)
    // 할 수 있는 일은 아래 ‘편집자가 되면’ 목록이 말한다(4회차: 같은 내용을 두 번 말하지 않는다). 내 채널이 아직 허가 전이면 바로 되지 않는다
    body: "치지직으로 로그인하면 이 채널의 편집자가 됩니다. 내 채널이 아직 사용 허가를 받지 못했으면 허가를 받은 뒤에 편집자가 됩니다.",
    // 편집자가 되면 할 수 있는 것과 없는 것(spec-ia S15, help/editors 사실). 제목은 a11y가 아니라 보이는 h2다
    scopeTitle: "편집자가 되면",
    scope: {
      // 받을 수 있는 것은 확인·완료 판, 약관 제7조와 같은 말(영상과 클립)로 부른다(사이트 개편 5회차 invite-scope-term-mixed)
      can: "이 채널의 영상과 클립을 앱에서 받을 수 있습니다.",
      live: "이 채널의 생방송은 녹화할 수 없습니다.",
      revoke: "편집자는 언제든 그만둘 수 있고, 채널 주인도 언제든 뺄 수 있습니다.",
    },
    // 초대 주소의 유효 기간(INVITE_TTL_MS에서 일수를 계산한다)
    validity: (days: number): string => `초대 주소는 만든 때부터 ${days}일 동안 한 번만 쓸 수 있습니다.`,
    consent: {
      use: (owner: string): string => `받은 정보는 로그인과 사용 허가 확인, ‘내 기기’ 표시와 끊기, ‘${owner}’ 채널의 편집자 기능, 앱 업데이트 확인, 남용 방지에 씁니다.`,
    },
    // 로그인 전에 미리 알리는 다른 계정 길(spec-ia §7.4)
    otherAccount: "다른 치지직 계정으로 편집자가 되려면 네이버에서 먼저 로그아웃한 뒤 로그인하세요.",
    confirm: {
      title: (owner: string): string => `‘${owner}’ 채널의 편집자 되기`,
      owner: "맡기는 채널",
      body: (owner: string): string => `편집자가 되면 앱에서 ‘${owner}’ 채널의 영상과 클립을 받을 수 있습니다.`,
      body2: (owner: string): string => `내 채널 이름이 ‘${owner}’ 채널의 편집자 목록에 보입니다. 언제든 그만둘 수 있습니다.`,
    },
    accept: "편집자 되기",
    own: { title: "내 채널의 초대 주소", body: "이 주소는 편집자에게 보내세요. 내 채널의 초대 주소로는 편집자가 될 수 없습니다." },
    // 없음·만료·사용됨·형식 밖을 서버가 가르지 않는다(delegation.md §11: 주소를 더듬어 보는 사람에게 알리지 않는다). 그래서 본문이 경우를 모두 말하고,
    // 쓴 초대 행은 수락 때 지워져 서버도 이미 쓴 주소인지 모른다. 이 주소로 이미 편집자가 된 사람은 ‘내 기기’에서 확인하게 한다
    gone: {
      title: "쓸 수 없는 초대 주소",
      body: "이미 쓴 주소이거나, 기간이 지났거나, 잘못된 주소입니다. 초대 주소는 한 번만, 정해진 기간 안에만 쓸 수 있습니다.",
      next: "이 주소로 이미 편집자가 되었다면 ‘내 기기’에서 맡은 채널을 확인하세요. 아니면 채널 주인에게 새 초대 주소를 받으세요.",
    },
    full: { title: "더 맡을 수 없음", body: "이 채널의 편집자 수나 내가 맡은 채널 수가 한도에 닿았습니다. 채널 주인이나 관리자에게 알리세요." },
    // 배포 중 잠깐(새 Worker가 옛 저장소를 만남). 본문은 COPY.retryLater.body
    unavailable: { title: "초대 주소 열 수 없음" },
  },
  inviteDone: {
    title: (owner: string): string => `‘${owner}’ 채널의 편집자 등록 완료`,
    body: (owner: string): string => `이제 앱에서 ‘${owner}’ 채널의 영상과 클립을 받을 수 있습니다.`,
    // 다음 할 일 세 단계(ol, spec-ia §7.4). 첫 단계는 앱이 없는 사람의 설치(링크는 설치 파일 페이지)
    install: "앱이 없으면 설치 파일을 받아 설치하세요.",
    open: (owner: string): string => `컴퓨터에서 앱을 열고 ‘${owner}’ 채널의 영상 주소를 붙여넣으세요.`,
    refresh: "앱이 이미 열려 있다면 영상 카드의 [다시 불러오기]를 누르세요.",
    desktop: "앱은 컴퓨터에 설치합니다. 휴대폰에서 이 화면을 열었다면 컴퓨터의 앱에서 위 순서대로 하세요.",
    otherAccount: "다른 계정으로 편집자가 되려 했다면 아래에서 그만둔 뒤 ‘내 기기’와 네이버에서 로그아웃하고, 채널 주인에게 새 초대 주소를 받으세요.",
  },
  // flash 알림(종류 코드 → 문구, layout.ts flashNotice)
  delegationLeft: "편집자를 그만두었습니다. 받던 영상은 끝까지 받습니다.",
  inviteOwn: "내 채널의 초대 주소입니다. 편집자에게 보내세요.",
  inviteFull: "지금은 더 맡을 수 없습니다. 채널 주인이나 관리자에게 알리세요.",
  // 쓸 수 없는 이유(만료·이미 씀·취소)를 단정하지 않는다(사이트 개편 5회차 invite-gone-flash-says-expired)
  inviteGone: "쓸 수 없는 초대 주소입니다. 이미 편집자가 되었다면 아래 ‘내가 맡은 채널’에서 확인하고, 아니면 채널 주인에게 새 초대 주소를 받으세요.",
  inviteCancelled: "초대를 취소했습니다. 채널 주인에게 새 초대 주소를 받으세요.",
  // 이미 편집자인 사람이 새 초대를 열었을 때. flash는 값을 싣지 못하고 /me 맨 위에 뜬다: 지시어 없이 그 채널을 볼 곳을 알린다(4회차)
  alreadyEditor: "이미 그 채널의 편집자입니다. 아래 ‘내가 맡은 채널’에서 확인하세요.",
  // 4회차: 상태를 바꾸는 동작의 결과 한 줄(flash). 대상은 싣지 못하므로 무엇을 했는지와 다음에 일어날 일만 말한다
  sessionRevoked: "로그인 하나를 끊었습니다. 그 기기는 다음에 서버에 연결할 때 로그아웃됩니다.",
  selfRevoked: "이 브라우저의 로그인을 끊었습니다.",
  loggedOut: "로그아웃했습니다.",
  selfErased: "내 정보를 지웠습니다. 이 채널의 로그인이 모두 끊겼습니다.",
  // 이용자는 확인 값을 본 적이 없다(폼 안의 숨은 값): 본 사실(화면을 연 지 오래됨)로 말한다(사이트 개편 5회차)
  eraseRetry: "이 화면을 연 지 오래되어 지우지 않았습니다. 아래 [내 정보 지우기]를 다시 누르세요.",
  channelAllowed: "채널을 허가했습니다.",
  channelDisallowed: "채널을 차단했습니다. 차단한 채널 목록에서 확인하세요.",
  eraseDone: "삭제 요청을 처리했습니다. 차단한 채널 목록에 채널 ID만 남았습니다.",
  deniedAllowed: "거부 기록의 채널을 허가했습니다.",
  deniedCleared: "거부 기록을 지웠습니다.",
  // 관리 화면 거부된 시도 행의 꼬리표(Badge가 아니라 글자)
  invitedBy: (owner: string): string => `초대받음 · ‘${owner}’`,
  errorSummary: "확인할 항목",
  loginWithChzzk: "치지직으로 로그인",
  signedInAs: (name: string): string => `‘${name}’ 채널로 로그인했습니다.`,
  // 웹 세션이 끝나는 시각(webCheck expiresAt, 한국 시간)
  webSessionEnds: (at: string): string => `이 브라우저의 로그인은 ${at}에 끝납니다.`,
  adminLink: "관리",
  // /me의 관리자 전용 줄(ADR-0043): h2는 adminLink, 링크는 관리 화면
  adminScreen: "관리 화면",
  downloadsTitle: "설치 파일",
  // 큰 버튼 아래 한 줄. 날짜는 D49 형식(2026. 10. 3.)이고 최소 버전은 호출하는 쪽이 이름까지 넘긴다
  metaLine: (v: string, d: string | null, minOs: string): string => (d === null ? `버전 ${v} · ${minOs} 이상` : `버전 ${v} · ${d} · ${minOs} 이상`),
  getFor: (os: string): string => `${os}용 받기`,
  // 히어로: 첫 실행 경고를 미리 알린다(앱 문제가 아니라는 뜻까지). 뒤에 설치 문서 링크가 붙는다
  warnPreview: "처음 열 때 운영체제가 경고 창을 띄울 수 있습니다. 앱에 문제가 있다는 뜻은 아닙니다.",
  filesCaption: (v: string): string => `설치 파일(버전 ${v})`,
  // /download(ADR-0045): h1 아래 버전 줄, OS 카드 배지, 운영체제별 표·파일 확인·설치 방법 절
  latestLine: (v: string, d: string | null): string => (d === null ? `최신 버전 ${v}` : `최신 버전 ${v} · ${d}`),
  minOsLine: (minOs: string): string => `${minOs} 이상`,
  thisComputer: "이 컴퓨터",
  // 받기 버튼 글자에 파일 종류를 넣는다(WCAG 2.4.6). 종류 이름은 코드 상수다(DMG·EXE·MSI·AppImage·deb. deb는 본문 표기와 같은 소문자)
  getFile: (kind: string): string => `${kind} 받기`,
  seeOsFiles: (os: string): string => `${os} 파일 보기`,
  osFilesTitle: (os: string): string => `${os} 설치 파일`,
  colKind: "파일 종류",
  // /download 운영체제 절 셋을 묶는 h2(사이트 개편 3회차)
  osFilesSection: "운영체제별 설치 파일",
  fileCheckLead: "받은 파일이 올바른지 확인하려면 아래 SHA-256 값과 비교하세요.",
  sumsUnavailable: "SHA-256 값을 불러오지 못했습니다. 받기는 그대로 할 수 있습니다. 잠시 뒤 다시 시도하세요.",
  // /download 끝 절(자기 띠): 설치한 뒤 할 일. 첫 실행 경고는 운영체제 절마다 있으므로 되풀이하지 않고, 첫 실행 → 로그인 → 첫 받기 순서만 둔다
  afterInstallTitle: "설치한 뒤",
  afterInstall: "앱을 처음 쓸 때는 아래 순서를 따르세요.",
  // 뒤에 운영체제 셋의 ‘{OS} 설치 방법’ 링크가 카드와 같은 순서로 붙는다(Linux는 경고 창 대신 libfuse2가 먼저다, 사이트 개편 5회차)
  afterInstallOpen: { title: "처음 열기", body: "설치한 앱을 엽니다. 경고 창이 뜨거나 앱이 열리지 않으면 운영체제별 설치 방법을 따르세요." },
  // /download 카드 묶음의 제목(화면에는 숨기고 제목 목록에서 카드 h3과 파일 절 h2를 가른다)
  osCardsTitle: "운영체제 고르기",
  installTitle: "설치와 시작",
  helpSectionTitle: "도움이 필요할 때",
  // 휴대폰 블록(web.md §5.1 1번): 읽기 전용 칸의 라벨과 한 줄 안내
  pageAddress: "이 페이지 주소",
  mobileHint: "이 주소를 카카오톡 ‘나와의 채팅’에 붙여넣어 컴퓨터에서 열 수도 있습니다.",
  // Linux 설치 단계: 설치 문서(#appimage·#deb)와 같은 문장(사이트 개편 3회차). AppImage 명령은 libfuse2 설치 · 실행 권한 · 실행 세 줄
  linuxAppImage: "AppImage는 libfuse2가 있어야 열립니다. Ubuntu 22.04에서는 아래 첫 줄로 설치하고, Ubuntu 24.04에서는 libfuse2 대신 libfuse2t64를 설치하세요. 그다음 실행 권한을 주고 여세요.",
  linuxDeb: "deb는 아래 명령으로 설치합니다. 관리자 권한이 필요할 수 있습니다.",
  // 버전을 아직 모를 때(비로그인·목록 없음) 명령에 넣는 자리표시
  savedFile: "파일_이름",
  noRelease: "아직 올라온 버전이 없습니다.",
  releaseUnavailable: "설치 파일 목록을 불러오지 못했습니다. 잠시 뒤 다시 시도하세요.",
  colFile: "파일",
  artifact: {
    dmg: "macOS(Apple Silicon)",
    setup: "Windows 설치 프로그램(권장)",
    msi: "Windows MSI",
    appimage: "Linux AppImage",
    deb: "Linux deb(Debian·Ubuntu)",
  },
  appleSiliconOnly: "macOS는 Apple Silicon(M1 이후) Mac만 지원합니다.",
  devicesTitle: "내 기기",
  // 웹 로그인은 브라우저 정보를 받지 않아(처리방침 제1조) 기기 이름이 모두 ‘웹 브라우저’다: 판단할 수 있는 근거(시각)로 말한다
  devicesLead: "이 채널로 로그인한 앱과 브라우저입니다. 기억나지 않는 로그인 시각이 있으면 그 행의 [끊기]를 누르세요.",
  // 끊으면 생기는 일(spec-ia §7.3). 끊은 기록의 보관 일수는 REVOKED_KEEP_MS에서 계산한다
  revokeEffect: (days: number): string => `끊은 기기는 다시 로그인해야 쓸 수 있고, 끊은 기록은 ${days}일 뒤 지워집니다. ‘이 브라우저’ 행을 끊으면 로그아웃과 같습니다.`,
  devicesEmpty: "로그인한 기기가 없습니다.",
  // 시각은 한국 시간이다. 열 제목에는 시간대를 쓰지 않고 표 caption에 한 번 적는다
  tableTimeNote: "시각은 한국 시간입니다.",
  colDevice: "기기",
  // 사람이 읽는 기기 이름(spec-ia §7.3): 앱은 버전과 운영체제(v 접두 없음), 웹 세션은 브라우저 정보를 받지 않는다
  appDevice: (version: string, os: string): string => `앱 ${version} · ${os}`,
  webDevice: "웹 브라우저",
  // 같은 이름 버튼이 여럿이라 보조 기술에는 행 이름을 붙여 읽힌다(화면에서는 숨김)
  // 보이는 글자(끊기)로 시작하고 기기 이름과 로그인한 시각을 붙인다(같은 기기 이름이 여럿이어도 구별된다)
  // 행마다 다른 로그인 번호를 품는다: 같은 분에 연 같은 브라우저도 이름이 갈린다(me-revoke-duplicate-names, 4회차). 기호는 가운뎃점 하나만
  revokeA11y: (device: string, sid: string): string => `끊기: ‘${device}’ · 로그인 번호 ${sid}`,
  colCreated: "로그인한 시각",
  colLastSeen: "마지막 확인",
  kindApp: "앱",
  thisBrowser: "이 브라우저",
  revoke: "끊기",
  logout: "로그아웃",
  adminsTitle: "관리자",
  adminsNote: "관리자는 서버 설정에서만 바꿀 수 있습니다.",
  // 차단 확인의 이름 칸: 이름을 모를 때(아직 로그인한 적 없는 채널) 그 이유를 적는다
  nameUnknown: "이름 없음(아직 로그인한 적 없음)",
  // 삭제 요청으로 이름을 지운 채널(차단 행·관리 기록의 이름 자리)
  nameErased: "이름 지움(삭제 요청)",
  allowTitle: "허가한 채널",
  allowEmpty: "허가한 채널이 없습니다.",
  colName: "이름",
  colNote: "메모",
  // 처리방침 제1조의 이름과 같다: 허가 방식(자동 허가 / 허가한 관리자), 허가한 시각
  colAllowedHow: "허가 방식",
  colAddedAt: "허가한 시각",
  colActive: "활성 로그인",
  disallow: "차단…",
  // 차단 확인 페이지(예전의 허가 빼기, D54, web.md §7.3). 최종 버튼 라벨은 audit.disallow를 같이 쓴다
  confirmDisallow: {
    title: "채널 차단 확인",
    // 대상 표의 caption과 차단하면 생기는 일 목록(spec-ia S18). 목록 제목은 보이는 문단이다
    caption: "차단할 채널",
    effectsTitle: "차단하면 생기는 일",
    sessions: (n: number): string => `이 채널로 로그인한 앱과 브라우저 ${n}개가 다음에 서버에 연결할 때 끊깁니다.`,
    // 끊길 기기가 없을 때(n = 0)
    noSessions: "지금 이 채널로 로그인한 기기는 없습니다.",
    delegations: "이 채널이 맡긴 편집자, 이 채널이 맡은 채널, 이 채널의 초대 주소가 모두 지워집니다.",
    kept: "차단한 채널 목록에 이름과 채널 ID가 남고, 다시 허가할 때까지 자동으로 허가되지 않습니다.",
    relogin: "다시 허가해도 끊긴 기기는 새로 로그인해야 합니다.",
    // 이용자의 삭제 요청 처리판(처리방침 제10조): 같은 차단이되 채널 이름을 남기지 않는다
    eraseTitle: "삭제 요청 처리 확인",
    // 삭제 요청 처리판의 대상 제목·결과 목록 제목·최종 버튼(4회차: 보통 차단 판과 이름으로 구별한다)
    eraseCaption: "처리할 채널",
    eraseEffectsTitle: "처리하면 생기는 일",
    // 지우는 것(코드 disallow(erase)와 처리방침 제10조와 같은 사실, 사이트 개편 5회차 erase-effects-misstate-denied-record)
    eraseNames: "허가 기록과 거부 기록을 지우고, 끊긴 로그인 기록에서는 채널 이름을 지웁니다.",
    eraseSubmit: "삭제 요청 처리",
    eraseKept: "차단한 채널 목록에는 이름 없이 채널 ID만 남고, 다시 허가할 때까지 자동으로 허가되지 않습니다.",
    // 보통 판의 아래 절(사이트 개편 3회차): 무엇이 다른지 한 문단 + 처리판으로 가는 링크(명사형)
    eraseOptionTitle: "이용자의 삭제 요청일 때",
    eraseOptionBody: "이용자가 내 정보 지우기를 요청했다면 삭제 요청 처리로 차단하세요. 허가 기록과 거부 기록을 지우고, 차단한 채널 목록과 끊긴 로그인 기록에 채널 이름을 남기지 않습니다. 이용자가 메일에 적은 확인 값이 있어야 합니다.",
    eraseLink: "삭제 요청 처리 화면으로",
    eraseCodeHelp: "이용자가 메일에 적은 8자입니다. 이 채널의 값과 맞을 때만 처리합니다.",
    badEraseCode: "확인 값이 이 채널의 값과 맞지 않습니다. 메일에 적힌 채널과 확인 값을 이 화면과 대조하세요.",
  },
  // 자동 허가 절(allowlist-open.md §3.7). 날짜는 한국 시간 자정에 바뀐다
  autoTitle: "자동 허가",
  autoToday: (n: number, cap: number): string => `오늘 자동 허가 ${n}/${cap}`,
  // 관리 화면 목차의 수 배지(자동 허가 절)
  autoCount: (n: number, cap: number): string => `${n}/${cap}`,
  autoDayNote: "날짜는 한국 시간 자정에 바뀝니다.",
  autoCapLabel: (max: number): string => `하루 자동 허가 수(최대 ${max})`,
  autoOff: "0이면 자동 허가를 끄고 관리자만 허가합니다.",
  save: "저장",
  autoCapBy: (who: string, at: string): string => `마지막으로 바꾼 관리자 ${who} · ${at}`,
  autoAllowSaved: "저장했습니다.",
  badCap: (max: number): string => `하루 자동 허가 수는 0부터 ${max}까지의 정수입니다.`,
  // 빈 메모 칸: 화면은 ‘—’(aria-hidden), 보조 기술에는 이 낱말
  none: "없음",
  // 활성 로그인 표의 끊기 버튼 이름: 채널·기기·세션 앞 6자(같은 채널·같은 기기·같은 분의 세션도 구별된다. 관리 기록의 로그인 끊기 대상과 같은 값)
  adminRevokeA11y: (name: string, device: string, id: string): string => `끊기: ‘${name}’ · ${device} · ${id}`,
  // 표가 최근 행만 보일 때 위에 적는 한 줄
  listTotal: (n: number, max: number): string => `전체 ${n}개 중 최근 ${max}개`,
  blockedTitle: "차단한 채널",
  blockedEmpty: "차단한 채널이 없습니다.",
  colBlockedBy: "차단한 관리자",
  colBlockedAt: "차단한 시각",
  blockedTag: "차단함",
  addTitle: "채널 ID로 허가",
  // 채널 ID 입력 형식(입력 칸 아래 도움말과 서버 오류가 같은 사실을 말한다)
  channelIdHelp: "채널 주소(chzzk.naver.com/…) 끝의 32자리입니다. 숫자와 영문 소문자 a·b·c·d·e·f로 되어 있습니다.",
  noteLabel: "메모(선택, 64자까지)",
  deniedTitle: "거부 기록",
  deniedEmpty: "거부 기록이 없습니다.",
  colAttempts: "횟수",
  colFirstAt: "처음",
  colLastAt: "마지막",
  allow: ALLOW_LABEL,
  dismiss: "지우기",
  sessionsEmpty: "활성 로그인이 없습니다.",
  // 갱신 토큰 응답을 잃은 앱의 로그인을 되살린 횟수(감사 기록 refresh_recovered와 같은 사건)
  colRecovered: "로그인 복구 횟수",
  // 활성 로그인·관리 기록에서 세션 앞 6자 앞에 붙는 이름표(삭제 요청 확인 값과 다른 값이라 이름을 따로 둔다)
  sessionNoLabel: "로그인 번호",
  // 처리방침 제1조·제3조의 이름과 같다(관리 기록)
  auditTitle: "관리 기록",
  auditEmpty: "기록이 없습니다.",
  colAt: "시각",
  // 처리방침 제1조 관리 기록의 이름과 같다
  colActor: "처리한 쪽",
  // 감사 기록의 동작 열, 그리고 버튼 열 머리(빈 <th>를 두지 않는다, web.md §8. .sr-only로 숨긴다)
  colAction: "동작",
  colTarget: "대상",
  audit: {
    allow: ALLOW_LABEL,
    disallow: "차단",
    revoke_session: "로그인 끊기",
    reuse_detected: "재사용 감지",
    refresh_recovered: "로그인 복구",
    dismiss: "거부 기록 지우기",
  },
  bootstrapAdmin: { title: "관리자 미지정", body: "서버 설정에 관리자 채널이 없어 관리 화면을 열 수 없습니다." },
  badBody: "요청을 읽지 못했습니다.",
  badChannelId: "채널 ID는 숫자와 영문 소문자 a·b·c·d·e·f로 된 32자리입니다.",
  isAdmin: { title: "차단할 수 없는 관리자 채널" },
  adminNoAllow: { title: "허가 목록에 넣지 않는 관리자 채널", body: "관리자는 서버 설정에서만 정합니다." },
  notFound: { title: "대상 없음", body: "이미 처리되었을 수 있습니다." },
  // HTML 404(ADR-0044). 갈 곳은 문서 첫 화면(/docs 아래일 때만 맨 앞)·처음으로·설치 파일·도움말
  // 화면의 폼이 보내는 주소(POST)를 주소창에서 열었을 때(405). 사이트 개편 3회차
  pageMethod: { title: "주소창에서 열 수 없는 주소", body: "화면의 버튼이 보내는 주소라 주소창에서 열 수 없습니다. 원래 화면으로 돌아가 버튼을 다시 누르세요." },
  pageNotFound: { title: "찾을 수 없는 페이지", body: "주소가 바뀌었거나 없는 페이지입니다. 아래에서 갈 곳을 고르세요." },
  docsHome: "문서 첫 화면",
  // 문서 첫 화면(spec-ia S4): 안내 한 문단 → 묶음 목록 → 자주 찾는 문제(제목은 원천 제목) → 문의 한 줄(뒤에 메일 주소)
  docsIntro: "설치부터 설정까지 장별로 정리했습니다. 막혔을 때는 도움말과 자주 묻는 질문을 보세요.",
  docsCommonTitle: "자주 찾는 문제",
  docsContact: "찾는 내용이 없으면 메일로 물어보세요.",
  // 콜아웃 종류(숨긴 글자, 색만으로 전하지 않는다)
  noteInfo: "정보",
  noteWarning: "주의",
  // 오류 톤 안내의 숨긴 앞말(색과 아이콘만으로 전하지 않는다)
  noteDanger: "오류",
  // 제목 없는 알림 띠의 영역 이름(랜드마크 목록에 본문 전체가 나오지 않게): 303 뒤 결과 알림, 운영 공지
  flashRegion: "알림",
  noticeRegion: "공지",
  // 문서 셸 부품(ADR-0037·0039): 문서 목록 nav·위치 줄·이 페이지 목차·이전/다음·수정일·시행일
  docsNav: "문서 목록",
  crumbsNav: "현재 위치",
  tocTitle: "이 페이지에서",
  // 긴 문서(도움말·정책)의 절 끝 링크. 1200 미만에서만 보인다(그 위에서는 목차가 오른쪽에 붙어 있다, 사이트 개편 3회차)
  tocBack: "목차 보기",
  pagerNav: "이전·다음 문서",
  prevLabel: "이전",
  nextLabel: "다음",
  relatedTitle: "관련 문서",
  updatedLabel: "마지막 수정",
  effectiveLabel: "시행일",
  // 예정된 정책 변경 안내(legal-change.ts): 홈 맨 위 띠와 그 정책 페이지 머리. 변수 뒤 조사 금지(D46)라 고정 명사 ‘내용’ 뒤에 조사를 단다
  legalChange: {
    body: (title: string, date: string): string => `${date}부터 ${title} 내용이 바뀝니다.`,
    link: (title: string): string => `${title} 바뀐 점`,
  },
  // 내 기기(/me, ADR-0043). 비로그인은 로그인 이유 한 문단 + 고지 네 줄 + [치지직으로 로그인], 로그인은 기기 표·관리자 줄·로그아웃
  meLead: "이 페이지에서 로그인하면 로그인한 기기를 보고 끊고, 편집자 초대를 받거나 맡은 채널의 편집자를 그만두고, 내 정보를 지울 수 있습니다. 앱을 쓰는 데 필요한 로그인과는 따로입니다.",
  devicesListTitle: "로그인한 기기",
  // /me 편집자 절(spec-ia S3 4번). 편집자 초대·빼기는 앱 설정 › 계정에서 한다(docs/editors)
  // /me 머리의 사용 허가 상태(웹 로그인은 허가와 무관하게 늘 된다: 앱을 쓸 수 있는지 여기서 보인다)
  meAccess: {
    allowed: "앱 사용 가능",
    notAllowed: "앱 사용 허가 없음",
  },
  // /me 내 정보 지우기 절(처리방침 제10조): 확인 값은 채널마다 서버가 만든 8자이고 웹 로그인과 떨어져 있다(core/erase-code.ts, 사이트 개편 3회차).
  // 관리자는 삭제 요청 처리 화면에 이 값을 넣어 대조한다
  meDelete: {
    title: "내 정보 지우기",
    // 로그인한 이용자는 이 화면에서 바로 지운다(가입보다 탈퇴가 어렵지 않게, 법 제38조 제4항, 사이트 개편 4회차). 메일은 로그인할 수 없을 때의 길이다
    body: "[내 정보 지우기]를 누르면 생기는 일을 먼저 보여 드리고, 그 화면에서 한 번 더 누르면 바로 지웁니다.",
    mailBody: "웹사이트에 로그인할 수 없게 되면 아래 확인 값과 함께 메일로 요청할 수도 있습니다. 확인 값은 이 채널 주인이 보낸 요청인지 확인하는 데만 쓰고, 로그아웃하거나 이 브라우저의 로그인이 끝나도 기한까지 쓸 수 있습니다.",
    // 남는 것은 처리방침 제10조와 같은 사실이다(사이트 개편 5회차 erase-only-block-record-claim): 이름은 남지 않고, 채널 ID는 기록마다 기간이 다르다
    effect: (revokedDays: number, auditDays: number): string =>
      `지우면 이 채널의 로그인이 모두 끊기고, 허가 기록과 거부 기록, 맡긴 편집자와 맡은 채널이 사라집니다. 채널 이름은 남기지 않습니다. 채널 ID는 다시 자동으로 허가되지 않도록 차단 기록에 남고(차단을 풀 때까지), 끊긴 로그인 기록에 ${revokedDays}일, 관리 기록에 ${auditDays}일 남은 뒤 지워집니다. 다시 쓰려면 메일로 알리세요.`,
    // 관리자 채널은 이 화면에서도 메일로도 지울 수 없다(차단 대상이 아니다): 결과 설명·확인 값·메일 버튼 없이 이 한 줄만(사이트 개편 5회차)
    adminNote: "관리자 채널은 이 화면에서도, 메일 요청으로도 지울 수 없습니다. 서버 설정에서 관리자에서 뺀 뒤에 지울 수 있습니다.",
    codeLabel: "확인 값",
    validLabel: "쓸 수 있는 기한",
    unavailable: "확인 값을 지금 보일 수 없습니다. 잠시 뒤 이 페이지를 새로 여세요.",
  },
  // GET /me/erase 확인 판: 지우면 생기는 일 → [내 정보 지우기](위험) · [취소]
  meErase: {
    title: "내 정보 지우기 확인",
    effectsTitle: "지우면 생기는 일",
    sessions: (n: number): string => `이 채널의 로그인 ${String(n)}개가 모두 끊기고, 이 브라우저도 로그아웃됩니다.`,
    delegations: "맡긴 편집자와 맡은 채널, 보낸 초대가 사라집니다.",
    // 지우는 것 한 줄(관리자 처리판의 confirmDisallow.eraseNames를 같이 쓴다), 남는 것 한 줄(처리방침 제10조와 같은 사실)
    kept: (revokedDays: number, auditDays: number): string =>
      `채널 ID는 다시 자동으로 허가되지 않도록 차단 기록에 남고(차단을 풀 때까지), 끊긴 로그인 기록에 ${revokedDays}일, 관리 기록에 ${auditDays}일 남은 뒤 지워집니다.`,
    again: "다시 쓰려면 문의 메일로 알리세요.",
  },
  meEditors: {
    title: "편집자",
    delegatedTitle: "내가 맡은 채널",
    noneDelegated: "맡은 채널이 없습니다. 채널 주인에게 초대 주소를 받으면 그 채널의 영상을 받을 수 있습니다.",
    // 맡은 채널 표의 열(채널 · 편집자가 된 시각)
    colSince: "편집자가 된 시각",
    leaveA11y: (owner: string): string => `편집자 그만두기: ‘${owner}’`,
    mineTitle: "내 채널의 편집자",
    mine: (n: number): string =>
      n === 0 ? "내 채널을 맡은 편집자가 없습니다. 편집자 초대와 빼기는 앱의 설정 › 계정에서 합니다." : `내 채널을 맡은 편집자는 ${n}명입니다. 편집자 초대와 빼기는 앱의 설정 › 계정에서 합니다.`,
  },
  // 머리글의 로그인한 채널(화면에서는 이름만, 보조 기술에는 앞말이 붙는다)
  signedInLabel: "로그인한 채널: ",
} as const;

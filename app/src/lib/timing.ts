// 시간·개수 상수. 이름과 값의 단일 원천은 docs/design/system/foundations.md §14 표이고,
// design-tokens 의 DT15 가 이 파일을 표와 대조한다. 값을 바꾸면 표도 같이 고친다.

/** 로딩 표시를 띄우기 전 지연(patterns.md §2.2) */
export const LOADER_DELAY_MS = 300;
/** 채널 메뉴를 열 때 맡은 채널을 다시 묻기까지의 시간(초): 이보다 최근에 확인했으면 묻지 않는다 */
export const DELEGATION_FRESH_SECS = 60;
/** 로딩 표시가 한 번 뜨면 최소로 유지하는 시간 */
export const LOADER_MIN_MS = 400;
/** 정보 토스트 수명이자 [되돌리기] 지연 삭제 창 */
export const TOAST_MS = 6000;
/** 종료 전 남은 토스트의 지연 삭제 확정을 기다리는 상한(CloseGuard [닫기], ADR-0033) */
export const QUIT_FLUSH_MS = 5000;
/** 카드의 흰 단추 위에 머무르면 이름 말풍선이 뜨기까지의 지연(VideoCard) */
export const CARD_TIP_MS = 400;
/** 보는 동안 영상 위 조작 줄이 물러나기까지 움직임이 없는 시간(다운로드 창) */
export const CONTROLS_IDLE_MS = 2000;
/** 받은 기록이 바뀌었다는 알림(`library-changed`)을 묶어 한 번만 다시 읽는 창 */
export const LIBRARY_RELOAD_MS = 200;
/** 채널 홈의 탭·거르기·찾는 말이 바뀐 뒤 새로고침용으로 적기까지 */
export const HOME_SAVE_MS = 250;
/** 찾기 칸에 치다가 멈춘 뒤 결과를 읽기까지 */
export const SEARCH_SAY_MS = 500;
/** 새 항목의 --accent-soft 강조 시간 */
export const HIGHLIGHT_MS = 1000;
/** "복사했어요" 라벨이 원래 글자로 돌아오는 시간 */
export const COPIED_LABEL_MS = 2000;
/** 속도·남은 시간 갱신 간격 */
export const ETA_REFRESH_MS = 1000;
/** 현지 시간대 오프셋을 셸에 다시 보내는 주기(f7 DC-F7.10, 시간대별 속도 제한 판정) */
export const LOCAL_OFFSET_RESEND_MS = 60000;
/** 모두 받은 뒤 절전·끄기 카운트다운 D9 길이(초, 셸 consts.rs와 같은 값). 셈은 셸이 하고 앱은 셈 전 본문·[더 기다리기] 낭독에만 쓴다 */
export const SHUTDOWN_COUNTDOWN_SECS = 30;
/** 로그인 상태 확인 상한(auth.checking.body 의 {secs}) */
export const AUTH_CHECK_TIMEOUT_MS = 40000;
/** 완료 알림 묶음 창(셸 consts.rs와 같은 값, UI 개편 DC-63 ①): 셸이 이 창이 닫힐 때 한 번 갈래를 정한다. 앱 쪽은 가짜 백엔드·테스트가 읽는다 */
export const NOTIFY_BATCH_MS = 3000;
/** 저절로 시작한 진행 회전(로그인 대기·확인 중)이 멈추는 시간. 멈춘 뒤 호 모양은 남는다(WCAG 2.2.2, UI 개편 DC-83·DC-84) */
export const SPINNER_STOP_MS = 5000;
/** 로그인 대기 화면의 stuck 안내·[다시 로그인]이 나오는 남은 시간(10분 기한에서 90초 지남) */
export const PENDING_STUCK_REMAINING_SECS = 510;
/** OS 알림 본문·대화상자 제목·토스트 안 외부 문자열 절단 길이(clipGraphemes) */
export const NOTIFY_TITLE_MAX_GRAPHEMES = 40;
/** 회복 알림을 띄우는 기준(이 시간 안에 풀리면 조용히 넘어간다) */
export const RECOVERY_SILENT_MS = 60000;
/** 회복 알림 표시 시간 */
export const RECOVERY_NOTICE_MS = 10000;
/** 완료 그룹을 접는 개수 */
export const COMPLETED_FOLD_AT = 11;
/** 멈춘 지 이 일수가 지나면 오래된 작업으로 본다 */
export const STALE_DAYS = 30;
/** 최근 영상 목록 개수 */
export const RECENT_MAX = 5;
/** 업데이트 노트(바뀐 점) 줄 수 상한. 셸 consts.rs·xtask 작성 검사와 같은 값(D69) */
export const UPDATE_NOTES_MAX_LINES = 5;
/** 업데이트 노트 한 줄의 자소 수 상한(clipGraphemes) */
export const UPDATE_NOTES_LINE_MAX_GRAPHEMES = 80;

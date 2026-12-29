// ui/ 컴포넌트 prop 어휘의 유일한 원천(docs/design/system/components.md §1, governance DP1).
// 배열은 `export const NAME = [ … ] as const;` 평평한 꼴만 쓴다: design-lint(DP1·DP2·DP5)와 spec-check(DX23)가
// 정규식으로 읽는다(타입 주석·중첩·계산 금지). 값을 더하면 갤러리(src/gallery)가 그 조합을 보여야 한다(design-gallery).

import type { IconName } from './icons';

// ---- 외형(variant): 컴포넌트마다 따로. design-lint DP1은 `<컴포넌트 variant=…>`를 그 컴포넌트의 배열로 본다
export const BUTTON_VARIANT = ['primary', 'secondary', 'ghost'] as const;
/** 링크 종류(DC-15): 웹 페이지(바깥 아이콘, 외부 브라우저로 넘긴다) · OS 폴더 열기(아이콘 없음) */
export const LINK_VARIANT = ['web', 'folder'] as const;
export const NOTICE_VARIANT = ['inline', 'banner', 'row', 'toast'] as const;
// inline Notice의 낭독 방식(UI 개편 DC-71): region = 글자 요소가 라이브 영역(기본), announcer = 글자 요소에 role 없음(상주 LiveAnnouncer가 대신 읽는다)
export const NOTICE_LIVE = ['region', 'announcer'] as const;
export const SURFACE_VARIANT = ['group', 'card'] as const;
/** row: 설정 그룹 상자 안의 펼침 행(UI 개편 DC-74, 계정 절의 네이버 로그인 정보 행) */
export const DISCLOSURE_VARIANT = ['section', 'inline', 'group', 'row'] as const;
export const RADIO_GROUP_VARIANT = ['list', 'inline'] as const;
/** 빈 상태 변형 둘(UI 개편 DC-23 23-1: 쓰는 곳 없던 page를 뺐다) */
export const CHECKBOX_VARIANT = ['line', 'bare'] as const;
export const EMPTY_STATE_VARIANT = ['inline', 'panel'] as const;
export const SKELETON_VARIANT = ['line', 'title', 'control', 'row', 'select', 'switch'] as const;
/** line = 아래 줄 탭(홈), side = 왼쪽 세로 목록(설정, ADR-0814) */
export const TABS_VARIANT = ['line', 'side'] as const;
export const PAGE_CONTAINER_VARIANT = ['content', 'reading'] as const;
/** Menu 트리거 모양(prop 이름은 trigger). 글자 트리거('text')는 툴바 계정 메뉴가 쓴다(DC-03 되돌림) */
export const MENU_TRIGGER = ['icon', 'text'] as const;
/** 대화상자를 연 쪽(Dialog prop opener, DC-09 09.4): 사람의 동작(user) 또는 앱 스스로(app: 창 닫기 요청·시작 때 찾은 것 등) */
export const DIALOG_OPENER = ['user', 'app'] as const;

/** 고르는 칸 모양: field = 테두리 있는 칸(기본), row = 줄 전체가 단추(다운로드 창의 설정 줄) */
export const SELECT_VARIANT = ['field', 'row'] as const;

// ---- 채널 홈 부품(ADR-0805·0806). 이름이 `<컴포넌트>_<PROP>`이면 그 컴포넌트의 그 prop은 이 배열만 받는다(design-lint DP1)
/** 썸네일 위 상태 배지: done(다운로드함)만 파랑이고 나머지는 검정 바탕이다. 뜻은 늘 글자가 전한다 */
export const STATUS_BADGE_TONE = ['done', 'part', 'active', 'problem'] as const;
/** 그림이 없을 때의 아이콘 = 종류. video는 녹화 */
export const THUMB_KIND = ['image', 'video'] as const;
/** 카드 아래 줄의 톤 */
export const CARD_NOTE_TONE = ['plain', 'neutral', 'warning'] as const;
export const CALLOUT_PLACEMENT = ['below', 'above', 'side'] as const;
/** 말풍선이 나타날 때: focus = 초점을 옮긴다, announce = 초점은 그대로 두고 한 번 읽는다 */
export const CALLOUT_ENTRY = ['focus', 'announce'] as const;
/** 창 폭: card 440(처음 안내), normal 560(내 파일의 파일 창), wide 920(다운로드 창) */
export const MODAL_WINDOW_SIZE = ['card', 'normal', 'wide'] as const;

// ---- 의미·크기·종류·진행 상태
/** Notice 톤(DC-16, ADR-0056): Windows InfoBar 심각도 넷이고 톤마다 아이콘이 하나로 정해져 있다. Button·Menu·Dialog 단추의 tone은 따로 'neutral'·'danger'다 */
export const TONE = ['info', 'success', 'warning', 'danger'] as const;
export const SIZE = ['sm', 'md', 'lg'] as const;
export const KIND = ['vod', 'clip', 'rewind', 'live', 'adult'] as const;
/** 진행 막대 채움 색 = 작업 상태(UI 개편 DC-19 ②). 연결 대기·새로 받기는 받는 중(active)이다: 단계는 상태 줄 글이 가른다(① waiting 폐지) */
export const PROGRESS_STATE = ['active', 'paused', 'failed'] as const;
// 배너 자리 모양(UI 개편 DC-25 ③): 톤-동작 수(link = 도움말 링크 하나)-✕ 유무. AppBanners가 실제로 쓰는 모양만(`bannerShape`, lib/banners.ts).
// 갤러리 견본이 값마다 하나씩 있다(design-gallery)
export const BANNER_SHAPE = ['danger-2-close', 'danger-1-close', 'warning-1-close', 'warning-1-noclose', 'warning-link-close', 'info-2-close', 'info-1-close', 'info-1-noclose'] as const;
export type BannerShape = (typeof BANNER_SHAPE)[number];

/** ui/ 컴포넌트가 가질 수 있는 불리언 prop 전부(DP2). HTML·ARIA 상태와 같은 뜻만 */
export const BOOLEAN_PROPS = ['disabled', 'open', 'loading', 'required', 'readonly', 'invalid', 'highlighted', 'checked'] as const;

/** 글자 없는 아이콘 버튼에 쓸 수 있는 모양(foundations §9 표가 원천, DX23·DI7·DP5) */
export const ICON_BUTTON_ICONS = ['x', 'ellipsis', 'chevron-down', 'chevron-up', 'chevron-left', 'chevron-right', 'eye', 'eye-off', 'arrow-left', 'settings', 'scan', 'skip-back', 'skip-forward', 'rewind', 'fast-forward', 'play', 'pause', 'volume-2', 'volume-x', 'folder', 'download', 'rotate-cw', 'zoom-in', 'zoom-out', 'repeat'] as const;

export type ButtonVariant = (typeof BUTTON_VARIANT)[number];
export type LinkVariant = (typeof LINK_VARIANT)[number];
export type NoticeVariant = (typeof NOTICE_VARIANT)[number];
export type NoticeLive = (typeof NOTICE_LIVE)[number];
export type SurfaceVariant = (typeof SURFACE_VARIANT)[number];
export type DisclosureVariant = (typeof DISCLOSURE_VARIANT)[number];
export type RadioGroupVariant = (typeof RADIO_GROUP_VARIANT)[number];
export type CheckboxVariant = (typeof CHECKBOX_VARIANT)[number];
export type EmptyStateVariant = (typeof EMPTY_STATE_VARIANT)[number];
export type SkeletonVariant = (typeof SKELETON_VARIANT)[number];
export type TabsVariant = (typeof TABS_VARIANT)[number];
export type PageContainerVariant = (typeof PAGE_CONTAINER_VARIANT)[number];
export type MenuTrigger = (typeof MENU_TRIGGER)[number];
export type DialogOpener = (typeof DIALOG_OPENER)[number];
export type Tone = (typeof TONE)[number];
export type Size = (typeof SIZE)[number];
export type Kind = (typeof KIND)[number];
export type ProgressState = (typeof PROGRESS_STATE)[number];
export type SelectVariant = (typeof SELECT_VARIANT)[number];
export type StatusBadgeTone = (typeof STATUS_BADGE_TONE)[number];
export type ThumbKind = (typeof THUMB_KIND)[number];
export type CardNoteTone = (typeof CARD_NOTE_TONE)[number];
export type CalloutPlacement = (typeof CALLOUT_PLACEMENT)[number];
export type CalloutEntry = (typeof CALLOUT_ENTRY)[number];
export type ModalWindowSize = (typeof MODAL_WINDOW_SIZE)[number];
export type IconButtonIcon = (typeof ICON_BUTTON_ICONS)[number];

// IconButton 허용 모양이 실제 아이콘인지 타입으로 확인한다
const _iconButtonIconsExist: readonly IconName[] = ICON_BUTTON_ICONS;
void _iconButtonIconsExist;

/**
 * 접근 이름(§1 "접근 이름"): 보이지 않는 이름 `label`(aria-label) 또는 보이는 라벨 요소의 id `labelledby` 중 정확히 하나.
 * 이름 없는 입력·진행 막대는 컴파일되지 않는다.
 */
export type NameProps = { label: string; labelledby?: never } | { labelledby: string; label?: never };

/** 오류 표시는 설명 요소가 반드시 있어야 한다(§0.3 invalid). TextField·SecretField·Select가 교차한다 */
export type InvalidProps = { invalid: true; 'aria-describedby': string } | { invalid?: false };

/**
 * 동작 하나(Dialog primary·secondary, Notice actions, EmptyState action, Toast action).
 * 라벨은 copy deck 값을 호출부가 넣는다. id는 {#each} 키다(라벨은 바뀌고 겹칠 수 있다).
 */
export interface Action {
  id: string;
  label: string;
  onclick: () => void;
}
export type DialogAction = Action;
/** Notice 동작은 진행 중(`loading`)을 보일 수 있다: 누른 버튼이 눌린 채 `aria-disabled`로 남아 포커스가 끊기지 않는다(components.md §7-29) */
export type NoticeAction = Action & {
  loading?: boolean;
  /** 창 단축키가 이 동작을 부르면(되돌리기 토스트의 Mod+Z, DC-08 ①): 단추의 aria-keyshortcuts와 툴팁 "{이름}({키})" */
  shortcut?: { aria: string; title: string };
  /** 복사 단추: 참이면 라벨 자리에 `action.copied`를 보이고, 단추 폭은 두 라벨 가운데 긴 쪽으로 둔다(patterns.md §1.2 복사 완료, DC-16) */
  copied?: boolean;
  /**
   * 단추 바로 뒤(다음 형제)의 결과 자리(DC-35 재확인 실패). 키가 있으면 `role="status"` 요소가 처음부터 빈 채로 있고,
   * 값이 있으면 실패 아이콘과 글을 그 안에 그린다. 키가 없으면(`undefined`) 자리도 없다
   */
  status?: NoticeActionStatus | null;
  /**
   * 라벨을 그대로 보이며 눌리지 않게(`aria-disabled`, 회전 표시 없음, DC-13 ① 흐린 모양) — 받는 중·설치 중 [지금 업데이트](UI 개편 DC-64 ①).
   * `loading`(눌린 채 회전)과 다르다: 진행은 같은 면의 막대·글이 보인다
   */
  blocked?: boolean;
  /** 막힌 이유·진행 글 요소 id(`aria-describedby`, DC-13 ③) */
  describedby?: string;
};
/** 동작 단추 뒤 결과 글. 톤이 아이콘 모양을 정한다(warning = 연결하지 못함, danger = 그 밖의 실패) */
export type NoticeActionStatus = { tone: 'warning' | 'danger'; text: string };
/** Notice의 도움말 링크(오류 L2, patterns.md §10.1): 버튼이 아니라 동작 줄과 분리된 줄의 텍스트 링크 하나 */
export type NoticeHelp = { label: string; onclick: () => void };
// (DC-15) NoticeHelp는 웹 링크(도움말 페이지)라 Notice가 <Link variant="web">로 그린다

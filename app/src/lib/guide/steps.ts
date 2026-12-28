// 둘러보기의 단계(계약 50 §2.3·§5.3). 화면이 실제로 어떤지 보고 정한다. DOM을 읽지 않는다.
import type { DownloadMode } from '../stores/download.svelte';

export type GuideStep = 'video' | 'range' | 'handle' | 'account' | 'done';

export interface GuideInput {
  step: GuideStep;
  /** 이번 둘러보기에 있는 단계(채널이 하나면 `account`가 없다) */
  steps: readonly GuideStep[];
  /** 다운로드 창이 열려 있다(파일 창은 아니다) */
  windowOpen: boolean;
  lastClose: 'cancel' | 'enqueue' | null;
  enqueuedCount: number;
  mode: DownloadMode;
  selection: { start: number; end: number } | null;
  menuOpen: boolean;
  /** 마지막 창이 구간을 고를 수 없는 영상이었다: 창으로 돌려보내면 같은 자리를 맴돈다 */
  stuck: boolean;
}

/** `hidden`: 말풍선을 잠깐 숨긴다 */
export function nextStep(s: GuideInput): { step: GuideStep; hidden: boolean } {
  const show = (step: GuideStep) => ({ step, hidden: false });
  const inWindow = s.mode === 'range' ? 'handle' : 'range';
  const after = s.steps.includes('account') ? 'account' : 'done';
  switch (s.step) {
    case 'video':
      return show(s.windowOpen ? inWindow : 'video');
    case 'range':
      if (s.windowOpen) return show(inWindow);
      return show(s.lastClose === 'enqueue' || s.stuck ? after : 'video');
    case 'handle':
      if (!s.windowOpen) return show(after);
      // 구간을 넣으면 시각이 비어 가리킬 부분이 없다. 창이 닫힐 때까지 숨는다
      if (s.enqueuedCount > 0) return { step: 'handle', hidden: true };
      return show(inWindow);
    case 'account':
      if (s.windowOpen) return show(inWindow);
      return show(s.menuOpen ? 'done' : after);
    case 'done':
      return show('done');
  }
}

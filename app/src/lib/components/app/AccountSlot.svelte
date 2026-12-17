<script lang="ts">
  // 툴바의 계정 자리(signedIn일 때만 그려진다, patterns.md §14.1): 계정 단추(DC-03 ②)와 오프라인 유예 글자.
  // 계정 단추는 메뉴가 아니다: 누르면 설정 › 계정 절로 간다(`goSettings({ account: true })`, 설정에서는 뷰를 그대로 두고
  // 계정 절 제목으로 포커스). 로그아웃은 계정 절 [로그아웃…] 한 곳, [다시 연결]은 계정 행(오프라인일 때)이 맡는다(DC-03 ③④).
  // 보이는 글 = 채널 이름(자리가 모자라면 말줄임, Y4-1), 없으면 '계정'(C-03-1, `settings.account` 재사용). 접근 이름은 글 전체다(2.5.3).
  // 오프라인 글자는 오프라인 배너(DC-04)가 생길 때 이 자리에서 빠진다(2부 §16 (c) 의존).
  import type { AuthStatusDto } from '../../bindings';
  import { t } from '../../copy/ko';
  import { whenText } from '../../when';
  import { clock } from '../../stores/clock.svelte';
  import { ui } from '../../stores/ui.svelte';
  import { clipTitle } from '../ui/clipTitle';
  import Button from '../ui/Button.svelte';

  interface Props {
    status: AuthStatusDto;
  }

  let { status }: Props = $props();

  const text = $derived(status.channelName ?? t('settings.account'));
</script>

<span class="slot">
  {#if status.offline}
    <!-- 상태 글자는 Badge가 아니다(Badge는 종류 표시만). title 툴팁 대신 풀이는 스크린 리더에게만 읽힌다.
         떠 있는 시각 표기라 clock.now로 다시 계산한다(DC-05) -->
    <span class="offline" use:clipTitle>
      {t('account.offline', { until: whenText(status.offline.graceUntil, clock.now) })}
      <span class="sr-only">{t('account.offline.help')}</span>
    </span>
  {/if}
  <!-- data-view-trigger: ⚙처럼 두 뷰에 걸쳐 남는 툴바 단추라, 여기 포커스가 있어도 뷰 진입 포커스(Esc → 주소 칸, Mod+, → 첫 조작 요소)가 돈다(DC-07) -->
  <!-- 뷰 이동 단추라 ghost(DC-14 14.1 '툴바의 뷰 이동 단추', AD-54), 말줄임표 없음(content §5.2 예외) -->
  <Button variant="ghost" class="account-btn" data-account-button data-view-trigger onclick={() => ui.goSettings({ account: true })}>
    <span class="account-text">{text}</span>
  </Button>
</span>

<style>
  .slot {
    display: inline-flex;
    align-items: center;
    gap: var(--space-8);
    min-width: 0;
  }
  /* 좁은 창에서는 오프라인 글이 먼저 말줄임으로 줄어 계정 단추 자리를 남긴다(툴바 한 줄, Y4-1).
     잘렸을 때 전문은 포인터 툴팁(clipTitle)과 설정 › 계정 절에 있다 */
  /* sr-only 풀이(절대 위치)가 잘린 글 밖 오른쪽에 놓여 문서 가로 스크롤을 만들지 않게 기준 상자가 된다 */
  .offline {
    position: relative;
    flex: 0 100 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--fg-muted);
  }
</style>

<script lang="ts">
  // Phase 3b A5: 셸이 own·notOwn·unknown을 채운다(system/patterns.md §6.5). 본인 영상이 아님·확인하지 못함 둘 다
  // [받기]를 막는 이유라 warning이다(DC-16 톤 표 "막힘 = warning", 리뷰 M3 D6). 둘 다 [받기]를 막는다(`unchecked`·`own`은 그리지 않는다).
  // 본문 id는 막힌 카드 입력 묶음(.fields)의 aria-describedby다(DC-39). 관리자의 `adminOverride`는 info 안내만 그리고 막지 않는다(worker.md 102).
  import type { Ownership } from '../../bindings';
  import { t } from '../../copy/ko';
  import { actionLabel, errorCopy, recheckStatus } from '../../copy/errors';
  import { noticeHelp } from '../../help';
  import { BLOCK_REASON_ID } from '../../receive';
  import { auth } from '../../stores/auth.svelte';
  import { clock } from '../../stores/clock.svelte';
  import { resolver, type ResolveStore } from '../../stores/resolve.svelte';
  import { whenText } from '../../when';
  import Notice from '../ui/Notice.svelte';

  interface Props {
    ownership: Ownership;
    channelName: string;
    /** 영상의 채널 ID(맡은 채널의 생방송을 가른다). 모르면 null */
    channelId?: string | null;
    /** 카드가 생방송이다 */
    live?: boolean;
    /** 채널 ID를 모르는 영상(adminOverride에서 문구를 나눈다) */
    channelKnown?: boolean;
    /** (출력) 막힌 카드의 알림 제목. 카드 바닥 줄 이유가 이 글을 그대로 쓴다(DC-34·DC-39, 문구표 DC-39: 새 문구 0) */
    title?: string | null;
    /** [다시 불러오기](recheck)의 판정이 불러올 때와 같다(`same`): 카드는 그대로다. 미리보기 거부로 막힌 카드가 막힘을 푼다(M7 리뷰 D5) */
    onsame?: () => void;
    /** 다시 불러올 곳. 다운로드 창은 자기 것을 준다 */
    store?: ResolveStore;
  }

  let { ownership, channelName, channelId = null, live = false, channelKnown = true, title = $bindable(null), onsame, store = resolver }: Props = $props();

  const delegatedCount = $derived(auth.status?.delegatedChannels.length ?? 0);
  // 맡은 채널의 생방송(L-D1): 이미 편집자라 초대 안내와 다시 불러오기는 막다른 길이다
  const delegatedLive = $derived(
    ownership === 'notOwn' &&
      live &&
      !!channelId &&
      (auth.status?.delegatedChannels ?? []).some((d) => d.channelId.toLowerCase() === channelId.toLowerCase()),
  );
  const copy = $derived(
    ownership === 'notOwn' || ownership === 'unknown'
      ? errorCopy(
          {
            code: ownership === 'notOwn' ? 'notOwnContent' : 'ownershipUnknown',
            message: '',
            stage: null,
            resumable: false,
            payload: null,
          },
          { place: 'resolve', channelName, myChannel: auth.status?.channelName ?? undefined, delegatedCount, delegatedLive },
        )
      : null,
  );
  $effect(() => {
    title = copy?.title ?? null;
  });
  const checkedAt = $derived(auth.status?.delegationsCheckedAt ?? null);
  // Notice 안 버튼(35-R1, DC-35): [닫기]만 빼고 모두 그린다. [닫기]는 카드 바닥과 겹친다(app.md 구현 중 변경 81 (라)).
  // 확인 못 함(ownershipUnknown)의 [다시 불러오기](reresolve)는 같은 주소를 다시 불러온다(DF-09, T35.4). [다시 불러오기](recheck)는 실패 글을
  // 단추 바로 뒤 결과 자리에 둔다(처음부터 빈 role=status, DF-15)
  const actions = $derived(
    (copy?.actions ?? [])
      .filter((a) => a !== 'close')
      .map((a) =>
        a === 'recheck'
          ? { id: a, label: actionLabel(a), loading: store.rechecking, status: recheckStatus(store.recheckFailure), onclick: () => void store.recheck().then((r) => r === 'same' && onsame?.()) }
          : { id: a, label: actionLabel(a), onclick: () => void store.reload() },
      ),
  );
</script>

{#if ownership === 'adminOverride'}
  <!-- 관리자 예외(worker.md 102): 막힘이 아니라 안내다. [받기]의 aria-describedby에는 잇지 않는다 -->
  <Notice variant="inline" tone="info" title={t(channelKnown ? 'receive.admin.otherChannel.title' : 'receive.admin.unknown.title')}>
    {t(channelKnown ? 'receive.admin.otherChannel.body' : 'receive.admin.unknown.body')}
  </Notice>
{:else if copy}
  <Notice variant="inline" tone="warning" title={copy.title} {actions} help={noticeHelp(copy.helpId)}>
    <!-- 막힌 카드 입력 묶음(.fields)의 aria-describedby 대상 = 본문(DC-39). [받기]는 바닥 줄 이유(DC-34)를 가리킨다 -->
    <p id={BLOCK_REASON_ID.ownership} class="line">{copy.body}</p>
    {#each copy.rows as row (row)}<p class="line">{row}</p>{/each}
    {#if ownership === 'notOwn' && !delegatedLive && checkedAt != null}
      <p class="line muted">{t('account.lastSeen', { time: whenText(checkedAt, clock.now) })}</p>
    {/if}
  </Notice>
{/if}

<style>
  .line {
    margin: 0;
  }
  .muted {
    color: var(--fg-muted);
    font-size: var(--text-caption);
    line-height: var(--leading-caption);
  }
</style>

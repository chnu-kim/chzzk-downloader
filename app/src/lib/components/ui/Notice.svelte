<script lang="ts" module>
  import type { Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';
  import type { IconName } from './icons';
  import type { NoticeAction, NoticeActionStatus, NoticeHelp, NoticeLive, NoticeVariant, Tone } from './vocab';

  type NoticeVariantWithActions = Exclude<NoticeVariant, 'row'>;

  /** row는 동작 버튼·닫기·도움말 링크가 없다(행의 동작 열이 맡는다) */
  type VariantProps =
    | {
        variant?: NoticeVariantWithActions;
        actions?: NoticeAction[];
        onclose?: () => void;
        help?: NoticeHelp;
        /** 동작 줄 뒤·help 앞의 자기 줄(inline이면 라이브 영역 밖: 펼치고 접어도 알림이 다시 읽히지 않는다, D69) */
        details?: Snippet;
      }
    | { variant: 'row'; actions?: never; onclose?: never; help?: never; details?: never };

  /**
   * 톤마다 아이콘이 하나로 정해져 있고 호출부는 고르거나 뺄 수 없다(DC-16, ADR-0056). 예외 하나: 폴더에서 찾기 제안(info)은
   * 폴더 아이콘을 쓴다(ADR-0809). 그래서 `glyph`는 그 값 하나만, info 톤에서만 받는다
   */
  type ToneProps = { tone: 'info'; glyph?: 'folder' } | { tone?: Tone; glyph?: never };

  // 루트로 통과시키는 속성은 이벤트·id·aria·data만 고른다(전체 HTMLAttributes를 유니온에 곱하면 svelte-check가 타입을 풀지 못한다)
  type Passthrough = Pick<
    HTMLAttributes<HTMLElement>,
    'id' | 'class' | 'aria-describedby' | 'onmouseenter' | 'onmouseleave' | 'onfocusin' | 'onfocusout'
  > & { [key: `data-${string}`]: string | undefined };

  export type NoticeProps = Passthrough & {
    title?: string;
    /** 제목 요소의 id. 막힌 단추의 aria-describedby가 이 제목을 가리킬 때만 준다 */
    titleId?: string;
    /**
     * inline의 낭독 방식(`NOTICE_LIVE`). region(기본) = 글자 요소가 라이브 영역(`role=status`·`alert`). announcer는 예외 하나:
     * 홈의 예전 설정 가져오기 알림(UI 개편 DC-71 71.1)은 LiveAnnouncer가 제목만 한 번 읽으므로 글자 요소에 role이 없다(components.md §2.12)
     */
    live?: NoticeLive;
    children: Snippet;
  } & VariantProps &
    ToneProps;

  export const TONE_ICON: Record<Tone, IconName> = {
    info: 'info',
    success: 'circle-check',
    warning: 'triangle-alert',
    danger: 'circle-x',
  };
</script>

<script lang="ts">
  import { t } from '../../copy/ko';
  import Button from './Button.svelte';
  import Icon from './Icon.svelte';
  import IconButton from './IconButton.svelte';
  import Link from './Link.svelte';
  import { enterMotion } from './focus';
  import { applyToastFit } from './toastFit';

  let {
    variant = 'inline',
    tone = 'info',
    glyph,
    title,
    titleId: givenTitleId,
    children,
    actions,
    onclose,
    help,
    details,
    live = 'region',
    class: klass = '',
    ...rest
  }: NoticeProps = $props();

  const uid = $props.id();
  const titleId = $derived(givenTitleId ?? `${uid}-title`);
  const bodyId = `${uid}-body`;

  const iconName = $derived<IconName>(glyph ?? TONE_ICON[tone]);
  // 동작 버튼은 최대 3개(components.md §2.12)
  const shownActions = $derived((actions ?? []).slice(0, 3));
  // 라이브 영역은 inline에만 둔다(글자 요소에만, 동작 버튼은 밖). toast·banner는 시각용이고 낭독은 상주 LiveAnnouncer가 한다:
  // 그때그때 끼워 넣는 영역은 일부 조합에서 읽히지 않는다(ADR-0033). row는 원래 role이 없다(patterns.md §1.5)
  const role = $derived(variant === 'inline' && live === 'region' ? (tone === 'danger' ? 'alert' : 'status') : undefined);

  /** 토스트: 아이콘·글(12글자)·동작·[✕]가 한 줄에 안 들어가면 동작 줄만 아래로(DC-60 ⑬). 갤러리 견본도 같은 판정을 받는다 */
  function toastFit(box: HTMLElement) {
    const update = () => applyToastFit(box);
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(update);
    ro.observe(box);
    return () => ro.disconnect();
  }

  /**
   * banner·inline: 동작 줄이 글과 같은 줄에 있는지(`data-actions-inline`). 같은 줄일 때만 CSS가 첫 글줄·아이콘을 단추 줄
   * 가운데로 내린다(검증 v3 visual1b-O1). 동작 줄이 아래로 감겼을 때 내리면 상자만 커져 좁은 창에서 링이 잘렸다(하네스 ring-cut).
   * 세로 여백은 가로 줄 나누기에 영향이 없어 판정이 되먹임으로 흔들리지 않는다
   */
  function actionsLine(box: HTMLElement) {
    const update = () => {
      const a = box.querySelector(':scope > .notice-actions');
      const tx = box.querySelector(':scope > .notice-text');
      const inline = !!a && !!tx && a.getBoundingClientRect().top < tx.getBoundingClientRect().bottom - 1;
      box.toggleAttribute('data-actions-inline', inline);
    };
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(update);
    ro.observe(box);
    return () => ro.disconnect();
  }
</script>

{#snippet statusIcon(st: NoticeActionStatus)}<span class="status-icon tone-{st.tone}"><Icon name={TONE_ICON[st.tone]} size="sm" /></span>{/snippet}

{#snippet box()}
  <div
    class="notice notice-{variant} tone-{tone} {variant === 'banner' ? '' : klass}"
    {...variant === 'banner' ? {} : rest}
    {@attach variant === 'toast' ? enterMotion : undefined}
    {@attach variant === 'toast' ? toastFit : undefined}
    {@attach variant === 'banner' || variant === 'inline' ? actionsLine : undefined}
  >
    {#if variant === 'row'}<Icon name={iconName} size="sm" />{:else}<Icon name={iconName} size="md" />{/if}
    <div class="notice-text" {role} aria-atomic={role ? 'true' : undefined}>
      {#if title}<p class="notice-title" id={titleId}>{title}</p>{/if}
      <div id={bodyId}>{@render children()}</div>
    </div>
    <!-- 토스트의 [✕]는 동작 줄 밖 자기 자리다: 동작 단추만 글 아래 줄로 내려가도 [✕]는 첫 줄 끝에 남는다(DC-60 ⑬) -->
    {#if shownActions.length > 0 || (onclose && variant !== 'toast')}
      <div class="notice-actions">
        {#each shownActions as a (a.id)}
          <Button
            variant="secondary"
            size="sm"
            loading={a.loading}
            aria-disabled={a.blocked ? 'true' : undefined}
            aria-describedby={a.describedby}
            title={a.shortcut?.title}
            aria-keyshortcuts={a.shortcut?.aria}
            onclick={a.onclick}
            >{#if a.copied !== undefined}<span class="label-swap"
                ><span class={{ off: a.copied }} aria-hidden={a.copied ? 'true' : undefined}>{a.label}</span><span
                  class={{ off: !a.copied }}
                  aria-hidden={a.copied ? undefined : 'true'}>{t('action.copied')}</span
                ></span
              >{:else}{a.label}{/if}</Button
          >
          {#if a.status !== undefined}
            <!-- 결과 자리(DC-35): 처음부터 빈 채로 있어야 글이 생길 때 읽힌다. 라이브 영역(notice-text) 밖이라 알림 전체가 다시 읽히지 않는다 -->
            <span class="notice-action-status" role="status">{#if a.status}{@render statusIcon(a.status)}{a.status.text}{/if}</span>
          {/if}
        {/each}
        {#if onclose && variant !== 'toast'}<IconButton icon="x" size="sm" label={t('common.close')} onclick={onclose} />{/if}
      </div>
    {/if}
    {#if onclose && variant === 'toast'}<IconButton class="notice-close" icon="x" size="sm" label={t('common.close')} onclick={onclose} />{/if}
    {#if details}
      <!-- 접는 보충 줄(업데이트 바뀐 점 등). inline이면 라이브 영역(notice-text) 밖이라 낭독에 섞이지 않는다 -->
      <div class="notice-details">{@render details()}</div>
    {/if}
    {#if help}
      <!-- L2: 동작 버튼 줄과 분리된 줄의 링크 하나(patterns.md §10.1). inline이면 라이브 영역(notice-text) 밖이라 낭독에 섞이지 않는다 -->
      <div class="notice-help">
        <Link variant="web" onclick={help.onclick} label={help.label} />
      </div>
    {/if}
  </div>
{/snippet}

{#if variant === 'banner'}
  <!-- banner: 바깥은 이름 붙은 영역. 제목이 없으면 본문 요소가 이름이다(계약 §3 Notice) -->
  <section aria-labelledby={title ? titleId : bodyId} class={klass} {...rest}>
    {@render box()}
  </section>
{:else}
  {@render box()}
{/if}

<script lang="ts" module>
  import type { Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';
  import type { IconName } from './icons';
  import type { NoticeAction, NoticeHelp, NoticeVariant, Tone } from './vocab';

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

  /** 아이콘은 neutral일 때만 호출부가 고른다. 나머지 톤은 아이콘이 정해져 있다 */
  type ToneProps = { tone: 'neutral'; icon?: IconName } | { tone?: Exclude<Tone, 'neutral'>; icon?: never };

  // 루트로 통과시키는 속성은 이벤트·id·aria·data만 고른다(전체 HTMLAttributes를 유니온에 곱하면 svelte-check가 타입을 풀지 못한다)
  type Passthrough = Pick<
    HTMLAttributes<HTMLElement>,
    'id' | 'class' | 'aria-describedby' | 'onmouseenter' | 'onmouseleave' | 'onfocusin' | 'onfocusout'
  > & { [key: `data-${string}`]: string | undefined };

  export type NoticeProps = Passthrough & {
    title?: string;
    children: Snippet;
  } & VariantProps &
    ToneProps;

  const TONE_ICON: Record<Exclude<Tone, 'neutral'>, IconName> = {
    info: 'info',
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

  let {
    variant = 'inline',
    tone = 'info',
    icon,
    title,
    children,
    actions,
    onclose,
    help,
    details,
    class: klass = '',
    ...rest
  }: NoticeProps = $props();

  const uid = $props.id();
  const titleId = `${uid}-title`;
  const bodyId = `${uid}-body`;

  const iconName = $derived<IconName | undefined>(tone === 'neutral' ? icon : TONE_ICON[tone]);
  // 동작 버튼은 최대 3개(components.md §2.12)
  const shownActions = $derived((actions ?? []).slice(0, 3));
  // 라이브 영역은 inline에만 둔다(글자 요소에만, 동작 버튼은 밖). toast·banner는 시각용이고 낭독은 상주 LiveAnnouncer가 한다:
  // 그때그때 끼워 넣는 영역은 일부 조합에서 읽히지 않는다(ADR-0033). row는 원래 role이 없다(patterns.md §1.5)
  const role = $derived(variant === 'inline' ? (tone === 'danger' ? 'alert' : 'status') : undefined);
</script>

{#snippet box()}
  <div
    class="notice notice-{variant} tone-{tone} {variant === 'banner' ? '' : klass}"
    {...variant === 'banner' ? {} : rest}
    {@attach variant === 'toast' ? enterMotion : undefined}
  >
    {#if iconName}
      {#if variant === 'row'}<Icon name={iconName} size="sm" />{:else}<Icon name={iconName} size="md" />{/if}
    {/if}
    <div class="notice-text" {role} aria-atomic={role ? 'true' : undefined}>
      {#if title}<p class="notice-title" id={titleId}>{title}</p>{/if}
      <div id={bodyId}>{@render children()}</div>
    </div>
    {#if shownActions.length > 0 || onclose}
      <div class="notice-actions">
        {#each shownActions as a (a.id)}
          <Button
            variant="secondary"
            size="sm"
            loading={a.loading}
            title={a.shortcut?.title}
            aria-keyshortcuts={a.shortcut?.aria}
            onclick={a.onclick}>{a.label}</Button
          >
        {/each}
        {#if onclose}<IconButton icon="x" size="sm" label={t('common.close')} onclick={onclose} />{/if}
      </div>
    {/if}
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

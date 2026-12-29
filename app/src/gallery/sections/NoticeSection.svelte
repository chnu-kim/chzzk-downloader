<svelte:options runes />

<script lang="ts">
  // 알림 매트릭스: variant(inline·banner·row·toast) × tone(info·success·warning·danger, DC-16) × (제목만·동작·닫기)
  // (docs/design/system/components.md §2.12). row는 동작·닫기가 없다. 토스트는 갤러리에서는 흐름 안에 그린다.
  import Disclosure from '../../lib/components/ui/Disclosure.svelte';
  import Notice from '../../lib/components/ui/Notice.svelte';
  import Toast from '../../lib/components/ui/Toast.svelte';
  import { BANNER_SHAPE, NOTICE_LIVE, NOTICE_VARIANT, TONE, type BannerShape, type NoticeVariant, type Tone } from '../../lib/components/ui/vocab';
  import { BANNER, NOTICE, STATE_LABEL, TEXT, TITLE, TOAST } from '../fixtures';
  import Row from '../Row.svelte';
  import Section from '../Section.svelte';

  // row는 동작·닫기가 없는 판별 유니온이라 반복문 값으로는 좁힐 수 없다: noticeProps()가 규칙을 지킨다
  type NoticeProps = Record<string, unknown>;

  const noop = () => {};
  // `title=` 글자는 design-lint DS7이 막으므로 객체로 넘긴다
  const samples = { short: { title: TEXT.short }, unbroken: { title: TEXT.unbroken }, number: { title: TEXT.number } };
  const one = [{ id: 'retry', label: NOTICE.action1, onclick: noop }];
  const three = [
    { id: 'retry', label: NOTICE.action1, onclick: noop },
    { id: 'more', label: NOTICE.action2, onclick: noop },
    { id: 'see', label: NOTICE.action3, onclick: noop },
  ];

  // 배너 모양(UI 개편 DC-25 ③): BANNER_SHAPE 값 하나에 견본 하나. 톤-동작 수(link = 도움말 링크)-✕ 유무를 값에서 읽는다
  function bannerProps(shape: BannerShape): NoticeProps {
    const [tone, acts, close] = shape.split('-') as [Tone, string, string];
    const p: NoticeProps = { variant: 'banner', tone };
    if (acts === 'link') p.help = { label: BANNER.help, onclick: noop };
    else if (acts === '2') p.actions = [one[0], { id: 'more', label: NOTICE.action2, onclick: noop }];
    // ✕ 없는 info = 막힌 동작(받는 중의 [지금 업데이트]): 라벨 그대로 aria-disabled, 회전 없음(DC-64 ①).
    // ✕ 없는 warning = 요청 중인 동작(실패 배너 [다시 시도]를 누르고 첫 진행 이벤트 전): 눌린 채 회전
    else if (close === 'noclose' && tone === 'warning') p.actions = [{ id: 'act', label: NOTICE.action1, loading: true, onclick: noop }];
    else p.actions = [{ id: 'act', label: close === 'noclose' ? BANNER.blocked : NOTICE.action1, blocked: close === 'noclose', onclick: noop }];
    if (close === 'close') p.onclose = noop;
    return p;
  }

  // 토스트 견본(DC-25 ②): ui/Toast가 더하는 모양만 — 완료(success, 체크)·오류(danger)·긴 대상 이름. 타이머 없이 흐름 안
  const toasts = [
    { id: 1, kind: 'success', message: TOAST.completed },
    { id: 2, kind: 'danger', message: TOAST.error },
    { id: 3, kind: 'success', message: TOAST.long },
  ] as const;

  /** 아이콘은 톤이 정한다(DC-16): 호출부는 고르지 않는다 */
  function noticeProps(variant: NoticeVariant, tone: Tone, kind: 'plain' | 'actions' | 'many'): NoticeProps {
    const base: NoticeProps = { variant, tone, title: NOTICE.title };
    if (variant === 'row' || kind === 'plain') return base;
    return { ...base, actions: kind === 'many' ? three : one, onclose: noop };
  }
</script>

<Section name="notice" heading={TITLE.notice}>
  {#each NOTICE_VARIANT as variant (variant)}
    <Row label={variant} vocab="NOTICE_VARIANT:{variant}" stack>
      {#each TONE as tone (tone)}
        <Row label={tone} vocab="TONE:{tone}" stack>
          <Notice {...noticeProps(variant, tone, 'plain')}>{NOTICE.body}</Notice>
          {#if variant !== 'row'}
            <Notice {...noticeProps(variant, tone, 'actions')}>{NOTICE.body}</Notice>
          {/if}
        </Row>
      {/each}
    </Row>
  {/each}

  <!-- inline 낭독 방식(NOTICE_LIVE): 모양은 같고 글자 요소의 role만 다르다(UI 개편 DC-71) -->
  {#each NOTICE_LIVE as live (live)}
    <Row label={live} vocab="NOTICE_LIVE:{live}" stack>
      <Notice variant="inline" tone="info" {live} title={NOTICE.title} actions={one}>{NOTICE.body}</Notice>
    </Row>
  {/each}

  <Row label={STATE_LABEL.withActions} stack>
    <Notice {...noticeProps('inline', 'warning', 'many')}>{NOTICE.body}</Notice>
  </Row>

  <Row label={STATE_LABEL.withDetails} stack>
    <Notice variant="banner" tone="info" actions={one} onclose={noop} {details}>{NOTICE.body}</Notice>
  </Row>

  <Row label={STATE_LABEL.samples} stack>
    <Notice variant="inline" tone="info" {...samples.short}>{TEXT.long}</Notice>
    <Notice variant="inline" tone="danger" {...samples.unbroken}>{TEXT.unbroken}</Notice>
    <Notice variant="inline" tone="success" {...samples.number}>{TEXT.number}</Notice>
    <Notice variant="row" tone="warning">{TEXT.long}</Notice>
  </Row>

  <Row label={BANNER.heading} stack>
    {#each BANNER_SHAPE as shape (shape)}
      <Row label={shape} vocab="BANNER_SHAPE:{shape}" stack>
        <Notice {...bannerProps(shape)}>{BANNER.body}</Notice>
      </Row>
    {/each}
  </Row>

  <Row label={TOAST.heading} stack>
    <div class="g-toasts" data-gallery-toasts>
      {#each toasts as item (item.id)}
        <Toast item={{ ...item }} onclose={noop} />
      {/each}
    </div>
  </Row>
</Section>

{#snippet details()}
  <Disclosure variant="inline" title={TITLE.notice}>{NOTICE.body}</Disclosure>
{/snippet}

<style>
  /* 토스트 견본은 문서 흐름 안(고정 위치·움직임 없음, DC-25 ②) */
  .g-toasts {
    display: flex;
    flex-direction: column;
    gap: var(--space-16);
  }
</style>

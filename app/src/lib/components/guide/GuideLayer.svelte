<script lang="ts">
  // 처음 안내의 화면(계약 50 §2·§5.4). 카드·말풍선·마침 띠 중 하나만 그린다. 무엇을 언제 보일지는 스토어가 정하고,
  // 여기서는 짚을 요소를 찾고, 다운로드 창이 열리면 그 안으로 옮기고, Esc와 Tab을 받는다.
  import { onMount, tick } from 'svelte';
  import { t, type CopyKey } from '../../copy/ko';
  import type { GuideStep } from '../../guide/steps';
  import { rangeChip, URL_STATUS_SLOT_ID } from '../../receive';
  import { download } from '../../stores/download.svelte';
  import { files } from '../../stores/files.svelte';
  import { guide } from '../../stores/guide.svelte';
  import { home } from '../../stores/home.svelte';
  import { ui } from '../../stores/ui.svelte';
  import Callout from '../ui/Callout.svelte';
  import { focusables, isImeKey } from '../ui/focus';
  import { modalLayerDepth } from '../ui/modalLayer';
  import type { CalloutPlacement } from '../ui/vocab';
  import DonePanel from './DonePanel.svelte';
  import GuideCard from './GuideCard.svelte';

  type Shown = Exclude<GuideStep, 'done'> | 'hint';
  interface Spot {
    /** 말풍선이 붙은 곳. 바뀌면 다시 찾을 때까지 숨는다 */
    place: 'home' | 'window';
    hint: boolean;
    anchor: HTMLElement;
    ring: HTMLElement;
  }

  /** 고리가 대상보다 얼마나 밖(+)·안(-)인가(px), 말풍선이 설 쪽, 고리 밖의 어둠(다운로드 창은 이미 막이 있다) */
  const LOOK: Record<Shown, { gap: number; side: CalloutPlacement; shade: 'dim' | 'clear' }> = {
    video: { gap: 0, side: 'below', shade: 'dim' },
    range: { gap: -2, side: 'side', shade: 'clear' },
    handle: { gap: 2, side: 'above', shade: 'clear' },
    account: { gap: -2, side: 'below', shade: 'dim' },
    hint: { gap: -2, side: 'below', shade: 'clear' },
  };
  const TEXT: Record<Shown, { title: CopyKey; body: CopyKey }> = {
    video: { title: 'guide.video.title', body: 'guide.video.body' },
    range: { title: 'guide.range.title', body: 'guide.range.body' },
    handle: { title: 'guide.handle.title', body: 'guide.handle.body' },
    account: { title: 'guide.account.title', body: 'guide.account.body' },
    hint: { title: 'guide.hint.title', body: 'guide.hint.body' },
  };

  let host: HTMLElement | null = $state(null);
  let callout: Callout | null = $state(null);
  let spot = $state.raw<Spot | null>(null);
  /** 손잡이(시작이나 끝)를 누르고 있다 */
  let pressing = $state(false);
  let entry: 'focus' | 'announce' = $state('focus');
  /** 마지막으로 보인 단계. 숨었다 다시 보인 것이면 초점을 뺏지 않는다 */
  let told: Shown | null = null;

  const shown: Shown | null = $derived(guide.step === 'done' ? null : (guide.step ?? (guide.hint ? 'hint' : null)));
  const place = $derived.by((): Spot['place'] | null => {
    if (download.phase !== 'closed') return 'window';
    // 창이 사라지는 동안과 파일 창 아래에서는 숨는다
    return ui.downloadOpen || files.dialog || ui.view !== 'home' || home.tab !== 'videos' ? null : 'home';
  });
  const at = $derived(shown && !guide.hidden && spot && spot.place === place && spot.hint === (shown === 'hint') ? spot : null);

  const title = $derived(guide.range ? t('guide.handleDone.title') : shown ? t(TEXT[shown].title) : '');
  const body = $derived(guide.range ? rangeChip({ startMs: guide.range.start * 1000, endMs: guide.range.end * 1000 }) : shown ? t(TEXT[shown].body) : '');
  const progress = $derived.by(() => {
    if (!guide.step) return undefined;
    const [now, total] = [guide.steps.indexOf(guide.step) + 1, guide.steps.length];
    return { now, total, label: t('guide.progress.a11y', { now, total }) };
  });
  const actions = $derived.by(() => {
    if (shown === 'hint') return [{ id: 'ok', label: t('guide.ok'), emphasis: 'strong' as const, onclick: end }];
    if (guide.range) return [{ id: 'next', label: t('guide.next'), emphasis: 'strong' as const, onclick: () => guide.skip() }];
    return [{ id: 'skip', label: t('guide.skip'), onclick: () => guide.skip() }];
  });

  /** 마침 띠를 그린다. 다운로드 창을 닫아 끝났으면 창이 다 사라진 뒤다: 창이 떨어지면서 초점을 연 카드로 돌려준다 */
  let finished = $state(false);
  $effect.pre(() => {
    if (guide.step !== 'done') finished = false;
    else if (!ui.downloadOpen) finished = true;
  });

  const accountButton = () => document.querySelector<HTMLElement>('[data-guide="account"]');
  /** 짚은 요소에서 초점이 설 곳. 카드는 제목 단추다 */
  const stopOf = (el: HTMLElement | null) => el?.querySelector<HTMLElement>('[data-card-title]') ?? el;

  /** 새 층: body 끝에 두고, 다운로드 창이 열리면 그 안으로 옮긴다(창 밖은 inert라 눌리지 않는다) */
  function layer(el: HTMLElement) {
    host = el;
    document.body.append(el);
    return () => {
      host = null;
      el.remove();
    };
  }

  function find(win: HTMLElement | null): HTMLElement | null {
    const inWindow = (what: string) => win?.querySelector<HTMLElement>(`[data-guide="${what}"]:not(:disabled)`) ?? null;
    switch (shown) {
      case 'video': {
        // 짚은 카드의 상태가 바뀌어도 화면에 남아 있으면 그대로 짚는다
        if (guide.target?.matches('.card') && guide.target.isConnected) return guide.target;
        return document.querySelector<HTMLElement>('[data-guide="card"][data-status="none"]') ?? document.querySelector<HTMLElement>('[data-guide="card"]');
      }
      case 'range':
        return inWindow('range');
      case 'handle':
        return inWindow('handle');
      default:
        return accountButton();
    }
  }

  function look(): Spot | null {
    if (!shown || !place || guide.hidden || !host) return null;
    if ((place === 'window') !== (shown === 'range' || shown === 'handle')) return null;
    let win: HTMLElement | null = null;
    if (place === 'window') {
      win = document.querySelector<HTMLElement>('.window[data-size="wide"]');
      const scrim = win?.parentElement;
      // 들어오는 움직임이 끝난 뒤에 붙인다
      if (!win || !scrim || (!spot && (scrim.dataset.motion || parseFloat(getComputedStyle(scrim).opacity || '1') < 1))) return null;
    } else if (!spot && modalLayerDepth() > 0) return null;
    const target = find(win);
    if (!target) return null;
    const parent = win ?? document.body;
    if (host.parentElement !== parent) {
      // body에 있는 동안 창이 열리며 막혔다: 창 안에서는 눌려야 한다
      host.removeAttribute('inert');
      parent.append(host);
    }
    if (guide.target !== target || told !== shown) target.scrollIntoView?.({ block: 'nearest' });
    guide.target = target;
    const ring = (shown === 'video' && target.querySelector<HTMLElement>('.thumb')) || (shown === 'handle' && target.querySelector<HTMLElement>('.face')) || target;
    const anchor = shown === 'range' ? (target.closest<HTMLElement>('.segmented') ?? target) : shown === 'handle' ? ring : target;
    return { place, hint: shown === 'hint', anchor, ring };
  }

  function scan() {
    guide.menuOpen = accountButton()?.getAttribute('aria-expanded') === 'true';
    const next = look();
    if (next && shown) {
      told = shown;
      if (shown === 'handle') guide.mark();
    }
    if (next && spot && next.place === spot.place && next.hint === spot.hint && next.anchor === spot.anchor && next.ring === spot.ring) callout?.refresh();
    else spot = next;
  }

  // 단계가 바뀌면 새 말풍선이다: 같은 자리에 이어 그려도 초점을 옮긴다
  $effect.pre(() => {
    if (shown !== told) entry = 'focus';
  });
  // 숨었다 다시 보일 때는 초점을 뺏지 않는다
  $effect.pre(() => {
    if (!at && shown !== null && shown === told) entry = 'announce';
  });
  // 창이 떨어지기 전에 되돌린다: 창과 함께 지워지지 않게
  $effect.pre(() => {
    if (place !== 'window' && host && host.parentElement !== document.body) document.body.append(host);
  });

  let frame = 0;
  function schedule() {
    frame ||= requestAnimationFrame(() => {
      frame = 0;
      scan();
    });
  }
  const watching = $derived(shown !== null);
  $effect(() => {
    if (!watching) return;
    const mo = new MutationObserver((list) => {
      if (list.some((m) => !host?.contains(m.target))) schedule();
    });
    mo.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['aria-expanded', 'data-guide', 'data-status', 'data-motion', 'data-placement', 'disabled'],
    });
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(schedule);
    const main = document.querySelector('.main');
    for (const el of [main, main?.firstElementChild]) if (el) ro?.observe(el);
    window.addEventListener('transitionend', schedule, true);
    return () => {
      mo.disconnect();
      ro?.disconnect();
      window.removeEventListener('transitionend', schedule, true);
      cancelAnimationFrame(frame);
      frame = 0;
      spot = null;
      told = null;
      guide.target = null;
    };
  });
  $effect(() => {
    void [shown, place, guide.hidden];
    if (watching) schedule();
  });
  // 타임라인을 확대하거나 옮기면 손잡이의 자리(style)만 바뀐다
  $effect(() => {
    const target = at?.anchor.closest('[data-guide]');
    if (!target) return;
    const mo = new MutationObserver(schedule);
    mo.observe(target, { attributes: true, attributeFilter: ['style'] });
    return () => mo.disconnect();
  });

  $effect(() => {
    if (shown === 'hint' && guide.menuOpen) guide.closeHint();
  });
  // 말풍선은 body 끝에 있다: 닉네임 단추에 초점이 오면 그 글이 읽히게 잇는다
  $effect(() => {
    if (shown !== 'hint' || !at) return;
    const button = at.anchor;
    void tick().then(() => {
      const box = host?.querySelector('.callout');
      if (box) button.setAttribute('aria-describedby', `${box.getAttribute('aria-labelledby')} ${box.getAttribute('aria-describedby')}`);
    });
    return () => button.removeAttribute('aria-describedby');
  });

  /** ✕·Esc·[확인]·[닫기]: 초점이 안내 안에 있으면 짚던 자리로 돌려준다 */
  function end() {
    if (host?.contains(document.activeElement)) (place === 'window' ? stopOf(guide.target) : accountButton())?.focus({ preventScroll: true });
    if (shown === 'hint') guide.closeHint();
    else guide.stop();
  }

  const covered = () => !!host?.closest('[inert]') || (host?.parentElement === document.body && modalLayerDepth() > 0);

  function onkeydown(e: KeyboardEvent) {
    if (isImeKey(e) || (!at && guide.step !== 'done') || covered()) return;
    const active = document.activeElement;
    if (e.key === 'Escape') {
      if (e.repeat || pressing || active?.getAttribute('aria-expanded') === 'true' || active?.closest('[role="menu"], [role="listbox"]')) return;
      e.preventDefault();
      e.stopPropagation();
      end();
    } else if (e.key === 'Tab' && at && shown !== 'hint') {
      const box = host?.querySelector<HTMLElement>('.callout');
      const stop = stopOf(guide.target);
      if (!box || !stop || (active && active !== document.body && active !== stop && !box.contains(active))) return;
      const round = [stop, ...focusables(box)];
      const i = round.indexOf(active as HTMLElement);
      e.preventDefault();
      e.stopPropagation();
      round[e.shiftKey ? (i <= 0 ? round.length - 1 : i - 1) : (i + 1) % round.length].focus();
    }
  }
  function onpointerdown(e: PointerEvent) {
    const el = e.target as Element;
    if (guide.step === 'done' && !host?.contains(el)) guide.stop();
    pressing = shown === 'handle' && !!el.closest('[data-timeline] [data-side]');
  }

  const busy = () => modalLayerDepth() > 0 || !!document.getElementById(URL_STATUS_SLOT_ID)?.hasAttribute('data-open');
  onMount(() => guide.follow(busy));
</script>

<svelte:window onkeydowncapture={onkeydown} onpointerdowncapture={onpointerdown} onpointerupcapture={() => (pressing = false)} onpointercancelcapture={() => (pressing = false)} />

{#if guide.card}<GuideCard kind={guide.card} />{/if}
{#if watching || guide.step}
  <div data-guide-layer {@attach layer}>
    {#if finished}
      <DonePanel entry={guide.menuOpen ? 'announce' : 'focus'} onclose={end} />
    {:else if at && shown}
      <Callout
        bind:this={callout}
        anchor={at.anchor}
        ring={pressing || guide.range ? undefined : at.ring}
        ringgap={LOOK[shown].gap}
        ringshade={LOOK[shown].shade}
        placement={LOOK[shown].side}
        entry={shown === 'hint' || guide.range ? 'announce' : entry}
        role={shown === 'hint' ? 'group' : 'dialog'}
        {title}
        {body}
        {progress}
        close={shown === 'hint' ? undefined : { label: t('guide.stop') }}
        {actions}
        onclose={end}
      />
    {/if}
  </div>
{/if}

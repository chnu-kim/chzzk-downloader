<script lang="ts">
  // 앱 툴바(계약 30 가-1, components.md §2.28). 창 전체 폭이고 높이는 어느 화면에서나 같다.
  //   홈·내 파일 : 주소 칸(가운데) | [다운로드](목록에 작업이 있을 때) · [내 파일] · [계정 단추] · [⚙]
  //   설정       : [←] + h1 "설정"         | [계정 단추] · [⚙](aria-current="page", 눌러도 아무 일 없음, DC-06)
  //   로그인     : 마크 + 앱 이름          | (비어 있음)
  // 마크(DC-01)는 장식이라 접근 트리에 앱 이름은 한 번이다.
  // [⚙]은 Mod+,를 툴팁 "설정(Ctrl+,)"·aria-keyshortcuts로 알린다(DC-08 ①). 설정 뷰에서도 같다(누르면 아무 일 없는 것도 같다).
  // 계정 단추는 로그인한 상태(signedIn)에서만 있다. 로그인을 쓰지 않는 빌드(disabled)에는 없다.
  import { onMount, untrack } from 'svelte';
  import { t } from '../../copy/ko';
  import { ariaShortcut, shortcutTitle } from '../../platform';
  import { auth } from '../../stores/auth.svelte';
  import { channels } from '../../stores/channels.svelte';
  import { home } from '../../stores/home.svelte';
  import { platform } from '../../stores/platform.svelte';
  import { resolver } from '../../stores/resolve.svelte';
  import { toasts } from '../../stores/toast.svelte';
  import { ui, type View } from '../../stores/ui.svelte';
  import { useDelayedLoading } from '../../useDelayedLoading.svelte';
  import DropOverlay from '../receive/DropOverlay.svelte';
  import UrlBar from '../receive/UrlBar.svelte';
  import AppMark from '../ui/AppMark.svelte';
  import Button from '../ui/Button.svelte';
  import IconButton from '../ui/IconButton.svelte';
  import Toolbar from '../ui/Toolbar.svelte';
  import DownloadButton from '../jobs/DownloadButton.svelte';
  import AccountSlot from './AccountSlot.svelte';
  import UrlStatus from './UrlStatus.svelte';

  interface Props {
    view: View;
    /** 로그인 화면이 떠 있거나 첫 상태 전: [설정]·계정 자리를 그리지 않는다 */
    locked: boolean;
    onsettings: () => void;
    onback: () => void;
  }

  let { view, locked, onsettings, onback }: Props = $props();

  onMount(() => home.start());

  // 보던 채널의 권한이 끝나 본인 채널로 옮겨졌다
  $effect(() => {
    if (!channels.lost) return;
    untrack(() => {
      channels.lost = false;
      home.reset();
      toasts.push(t('account.lostChannel'));
    });
  });

  // 면의 불러오는 중 글과 [불러오기] → [취소]는 LOADER_DELAY_MS 뒤에야 바뀐다(patterns.md §2.2·§14.2, DC-29).
  // 끝나면 곧바로 거둔다: 남은 [취소]가 아무 일도 하지 않는 순간이 없게 최소 유지를 쓰지 않는다
  const loading = $derived(resolver.state.kind === 'loading');
  const delayed = useDelayedLoading(() => loading);
  const slow = $derived(loading && delayed.visible);
  let status: UrlStatus | undefined = $state();
  let open = $state(false);
</script>

<Toolbar class="topbar">
  {#snippet start()}
    {#if view === 'settings' && !locked}
      <IconButton class="edge-start" icon="arrow-left" label={t('header.back')} onclick={onback} />
      <!-- 뷰가 바뀌어 누르던 버튼이 사라지면 App이 이 제목으로 포커스를 옮긴다 -->
      <h1 class="toolbar-title" tabindex="-1" data-focus-container data-view-heading>{t('header.settings')}</h1>
    {:else}
      <!-- 창 제목 줄에 같은 마크와 이름이 있어 로그인 화면에서만 그린다. 이름은 접근 트리에 늘 남는다 -->
      {#if locked}<AppMark />{/if}
      <span class={['app-name', !locked && 'topbar-name']}>{t('app.title')}</span>
      {#if !locked}
        <div class="topbar-url">
          <UrlBar cancelable={slow} oncancel={() => status?.cancel()} described={open} />
          <UrlStatus bind:this={status} bind:open {slow} />
        </div>
      {/if}
    {/if}
  {/snippet}
  {#snippet end()}
    {#if !locked}
      {#if view !== 'settings'}
        <DownloadButton />
        <Button
          class="topbar-nav"
          variant="ghost"
          icon="folder"
          aria-current={view === 'files' ? 'page' : undefined}
          data-view-button="files"
          data-view-trigger
          onclick={() => ui.goFiles()}>{t('files.title')}</Button
        >
      {/if}
      {#if auth.status?.state === 'signedIn'}<AccountSlot status={auth.status} />{/if}
      <IconButton
        class="edge-end"
        icon="settings"
        label={t('header.settings')}
        hint={shortcutTitle(platform.os, 'settings', t('header.settings'))}
        aria-keyshortcuts={ariaShortcut(platform.os, 'settings')}
        aria-current={view === 'settings' ? 'page' : undefined}
        data-view-button="settings"
        data-view-trigger
        onclick={onsettings}
      />
    {/if}
  {/snippet}
</Toolbar>
{#if !locked}<DropOverlay />{/if}

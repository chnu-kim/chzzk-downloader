<script lang="ts">
  // 앱 툴바(system/patterns.md §14.1, components.md §2.28): ui/Toolbar의 start·end 두 칸.
  // 구성은 화면마다 다르되 오른쪽 자리는 흔들리지 않는다.
  //   홈      : 마크 + 앱 이름             | [계정 단추] · [⚙]
  //   설정    : [←] + h1 "설정"            | [계정 단추] · [⚙](aria-current="page", 눌러도 아무 일 없음, DC-06)
  //   로그인  : 마크 + 앱 이름             | (비어 있음)
  // 마크(DC-01)는 장식이라 접근 트리에 앱 이름은 한 번이다.
  // [⚙]은 Mod+,를 툴팁 "설정(Ctrl+,)"·aria-keyshortcuts로 알린다(DC-08 ①). 설정 뷰에서도 같다(누르면 아무 일 없는 것도 같다).
  // 계정 단추는 로그인한 상태(signedIn)에서만 있다(DC-03, 누르면 설정 › 계정 절). 로그인을 쓰지 않는 빌드(disabled)는 [⚙]만 있다.
  import { t } from '../../copy/ko';
  import { ariaShortcut, shortcutTitle } from '../../platform';
  import { auth } from '../../stores/auth.svelte';
  import { platform } from '../../stores/platform.svelte';
  import type { View } from '../../stores/ui.svelte';
  import AppMark from '../ui/AppMark.svelte';
  import IconButton from '../ui/IconButton.svelte';
  import Toolbar from '../ui/Toolbar.svelte';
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
</script>

<Toolbar>
  {#snippet start()}
    {#if view === 'settings' && !locked}
      <IconButton class="edge-start" icon="arrow-left" label={t('header.back')} onclick={onback} />
      <!-- 뷰가 바뀌어 누르던 버튼이 사라지면 App이 이 제목으로 포커스를 옮긴다 -->
      <h1 class="toolbar-title" tabindex="-1" data-focus-container data-view-heading>{t('header.settings')}</h1>
    {:else}
      <AppMark />
      <span class="app-name-box"><span class="app-name">{t('app.title')}</span></span>
    {/if}
  {/snippet}
  {#snippet end()}
    {#if !locked}
      {#if auth.status?.state === 'signedIn'}<AccountSlot status={auth.status} />{/if}
      <IconButton
        class="edge-end"
        icon="settings"
        label={t('header.settings')}
        hint={shortcutTitle(platform.os, 'settings', t('header.settings'))}
        aria-keyshortcuts={ariaShortcut(platform.os, 'settings')}
        aria-current={view === 'settings' ? 'page' : undefined}
        data-view-trigger
        onclick={onsettings}
      />
    {/if}
  {/snippet}
</Toolbar>
{#if !locked}<UrlStatus />{/if}

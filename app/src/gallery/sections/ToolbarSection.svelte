<script lang="ts">
  // 툴바와 끌어 놓기 안내(docs/design/system/components.md §2.27·§2.28). 끌어 놓기 안내는 화면 전체를 덮는 표시라
  // 스위치로 켠다(기본은 꺼짐, 포인터를 막지 않는다).
  import DropOverlay from '../../lib/components/ui/DropOverlay.svelte';
  import Menu from '../../lib/components/ui/Menu.svelte';
  import IconButton from '../../lib/components/ui/IconButton.svelte';
  import Switch from '../../lib/components/ui/Switch.svelte';
  import Toolbar from '../../lib/components/ui/Toolbar.svelte';
  import { TITLE, TOOLBAR } from '../fixtures';
  import Row from '../Row.svelte';
  import Section from '../Section.svelte';

  let showDrop = $state(false);
  const accountItems = [{ id: 'logout', label: TOOLBAR.logout, onclick: () => {} }];
</script>

<!-- 세 구성(UI 개편 DC-25 ④): 홈(앱 이름 | 계정 메뉴·⚙) · 설정([←]·h1 | 계정 메뉴·⚙) · 로그인(앱 이름 | 빈 칸), 계정 이름 짧은·긴 것 -->
<Section name="toolbar" heading={TITLE.toolbar}>
  {#each [TOOLBAR.account, TOOLBAR.accountLong] as name (name)}
    <Row label={TOOLBAR.home} stack>
      <div data-gallery-toolbar="home">
        <Toolbar>
          {#snippet start()}
            <span class="app-name-box"><span class="app-name">{TOOLBAR.app}</span></span>
          {/snippet}
          {#snippet end()}
              <Menu label={TOOLBAR.accountMenu} trigger="text" text={name} items={accountItems} />
              <IconButton class="edge-end" icon="settings" label={TOOLBAR.settings} />
          {/snippet}
        </Toolbar>
      </div>
    </Row>
    <Row label={TOOLBAR.settingsView} stack>
      <div data-gallery-toolbar="settings">
        <Toolbar>
          {#snippet start()}
            <IconButton class="edge-start" icon="arrow-left" label={TOOLBAR.back} />
            <span class="app-name-box"><span class="app-name">{TOOLBAR.heading}</span></span>
          {/snippet}
          {#snippet end()}
            <Menu label={TOOLBAR.accountMenu} trigger="text" text={name} items={accountItems} />
            <IconButton class="edge-end" icon="settings" label={TOOLBAR.settings} />
          {/snippet}
        </Toolbar>
      </div>
    </Row>
  {/each}
  <Row label={TOOLBAR.login} stack>
    <div data-gallery-toolbar="login">
      <Toolbar>
        {#snippet start()}
          <span class="app-name-box"><span class="app-name">{TOOLBAR.app}</span></span>
        {/snippet}
      </Toolbar>
    </div>
  </Row>
  <Row label={TOOLBAR.dropToggle}>
    <Switch label={TOOLBAR.dropToggle} bind:value={showDrop} />
  </Row>
  <DropOverlay open={showDrop} />
</Section>

<script lang="ts">
  // 위 막대의 계정 자리(signedIn일 때만 그려진다, 계약 30 가-2): 볼 채널을 고르는 메뉴. 아래 묶음은 계정 동작이다.
  // 보이는 글 = 지금 보는 채널 이름(자리가 모자라면 말줄임). 접근 이름은 글 전체다(2.5.3).
  // [로그아웃…]은 확인 대화상자(D4)를 `ui.logoutConfirm`으로 요청할 뿐이다 — 대화상자는 App의 LogoutDialog 하나다.
  // 오프라인은 이 자리에 글자로 두지 않는다: 오프라인 배너 하나와 설정 › 계정 행이 알린다(UI 개편 DC-04 ①).
  import { tick } from 'svelte';
  import * as api from '../../api';
  import type { AuthStatusDto, MyChannelDto } from '../../bindings';
  import { t } from '../../copy/ko';
  import { cleanDisplayText } from '../../format/display';
  import { announcer } from '../../stores/announce.svelte';
  import { auth } from '../../stores/auth.svelte';
  import { channels } from '../../stores/channels.svelte';
  import { home } from '../../stores/home.svelte';
  import { ui } from '../../stores/ui.svelte';
  import { DELEGATION_FRESH_SECS } from '../../timing';
  import Menu, { type MenuItem } from '../ui/Menu.svelte';

  interface Props {
    status: AuthStatusDto;
  }

  let { status }: Props = $props();

  let el: HTMLButtonElement | null = $state(null);

  /** 목록을 아직 못 읽었으면 로그인한 채널 한 줄 */
  const mine = $derived<MyChannelDto>({ channelId: status.channelId ?? '', channelName: status.channelName ?? '', own: true, photo: null });
  const list = $derived(channels.list.length > 0 ? channels.list : [mine]);
  const current = $derived(channels.current ?? mine);
  const nameOf = (c: MyChannelDto) => {
    const name = cleanDisplayText(c.channelName);
    return c.own ? name : t('account.delegated', { name });
  };

  const items = $derived<MenuItem[]>([
    ...list
      .filter((c) => c.channelName)
      .map((c) => ({
        id: `channel-${c.channelId}`,
        label: nameOf(c),
        avatar: c.channelId,
        photo: c.photo,
        group: t('common.channel'),
        checked: c.channelId === current.channelId,
        onclick: () => void pick(c),
      })),
    // 온라인 [다시 연결]은 셸이 무시하므로 오프라인일 때만 보인다
    ...(status.offline ? [{ id: 'reconnect', label: t('auth.reconnect'), onclick: () => void auth.reconnect() }] : []),
    // 로그아웃은 다시 로그인하면 복구되므로 파괴 동작(danger)이 아니다(D4 실행 쪽도 neutral)
    { id: 'logout', label: t('account.logout'), onclick: () => (ui.logoutConfirm = true) },
  ]);

  async function pick(c: MyChannelDto) {
    if (c.channelId !== current.channelId) {
      void channels.select(c.channelId);
      home.reset();
      announcer.say(t('home.switched', { name: cleanDisplayText(c.channelName) }));
    }
    if (ui.view === 'home') return;
    ui.goHome();
    // 화면을 바꾸면 App이 떠날 때 누른 단추로 초점을 옮긴다: 그 뒤에 여기로 되돌린다
    await tick();
    await tick();
    el?.focus();
  }

  /** 앱을 켠 채 받아들인 편집자 초대가 보이게 한다. 답을 기다리지 않는다: 바뀌었으면 셸이 알리고 목록이 다시 읽힌다 */
  function onopen() {
    // 켜 둔 채 하루가 지났으면 목록을 다시 읽는다: 프로필 사진의 주소가 새로 온다
    if (channels.list.length === 0 || channels.stale) void channels.load();
    if (status.offline || Date.now() / 1000 - (status.delegationsCheckedAt ?? 0) < DELEGATION_FRESH_SECS) return;
    void api.editorsList().catch(() => {});
  }
</script>

<span class="slot">
  <Menu
    bind:el
    label={t('account.channels')}
    trigger="text"
    text={nameOf(current) || t('account.menu')}
    avatar={current.channelName ? current.channelId : undefined}
    photo={current.photo}
    triggerAttrs={{ 'data-account-button': true, 'data-view-trigger': true, 'data-guide': 'account' }}
    {items}
    {onopen}
  />
</span>

<style>
  .slot {
    display: inline-flex;
    min-width: 0;
  }
</style>

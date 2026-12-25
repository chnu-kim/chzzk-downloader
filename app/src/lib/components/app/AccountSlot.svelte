<script lang="ts">
  // 툴바의 계정 자리(signedIn일 때만 그려진다, patterns.md §14.1): 계정 메뉴(글자 트리거 = 채널 이름 ▾) 하나.
  // 이름을 누른 사람은 설정이 아니라 계정 동작을 찾는다 — 0.20.0의 '설정 › 계정 절로 가는 단추'(DC-03 ②)를 되돌려
  // 0.19.0처럼 메뉴를 연다(app.md 구현 중 변경 960). 항목: 오프라인이면 [다시 연결], 늘 [로그아웃…](설정 › 계정 절의 [로그아웃…]도 그대로).
  // [로그아웃…]은 확인 대화상자(D4)를 `ui.logoutConfirm`으로 요청할 뿐이다 — 대화상자는 App의 LogoutDialog 하나다.
  // 보이는 글 = 채널 이름(자리가 모자라면 말줄임, Y4-1), 없으면 '계정 메뉴'. 접근 이름은 글 전체다(2.5.3).
  // 오프라인은 이 자리에 글자로 두지 않는다: 오프라인 배너 하나와 설정 › 계정 행이 알린다(UI 개편 DC-04 ①).
  import type { AuthStatusDto } from '../../bindings';
  import { t } from '../../copy/ko';
  import { auth } from '../../stores/auth.svelte';
  import { ui } from '../../stores/ui.svelte';
  import Menu, { type MenuItem } from '../ui/Menu.svelte';

  interface Props {
    status: AuthStatusDto;
  }

  let { status }: Props = $props();

  const items = $derived<MenuItem[]>([
    // 온라인 [다시 연결]은 셸이 무시하므로 오프라인일 때만 보인다
    ...(status.offline ? [{ id: 'reconnect', label: t('auth.reconnect'), onclick: () => void auth.reconnect() }] : []),
    // 로그아웃은 다시 로그인하면 복구되므로 파괴 동작(danger)이 아니다(D4 실행 쪽도 neutral)
    { id: 'logout', label: t('account.logout'), onclick: () => (ui.logoutConfirm = true) },
  ]);
</script>

<span class="slot">
  <Menu
    label={t('account.menu')}
    trigger="text"
    text={status.channelName ?? t('account.menu')}
    triggerAttrs={{ 'data-account-button': true, 'data-view-trigger': true }}
    {items}
  />
</span>

<style>
  .slot {
    display: inline-flex;
    align-items: center;
    gap: var(--space-8);
    min-width: 0;
  }
</style>

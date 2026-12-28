<script lang="ts">
  import { onMount, tick, untrack } from 'svelte';
  import { firstControl } from './lib/components/ui/focus';
  import { onAutoResumeSettled, onCompletionBatch, onMenuAbout, onMenuSettings, onWindowFocus, setLocalOffset } from './lib/api';
  import { applyWindowActive } from './lib/appearance';
  import AfterDoneDialog from './lib/components/app/AfterDoneDialog.svelte';
  import AppBanners from './lib/components/app/AppBanners.svelte';
  import AppHeader from './lib/components/app/AppHeader.svelte';
  import CloseGuard from './lib/components/app/CloseGuard.svelte';
  import CrashConsentDialog from './lib/components/app/CrashConsentDialog.svelte';
  import GlobalShortcuts from './lib/components/app/GlobalShortcuts.svelte';
  import LiveAnnouncer from './lib/components/app/LiveAnnouncer.svelte';
  import LogoutDialog from './lib/components/app/LogoutDialog.svelte';
  import Toaster from './lib/components/app/Toaster.svelte';
  import UpdateDialog from './lib/components/app/UpdateDialog.svelte';
  import DownloadDialog from './lib/components/download/DownloadDialog.svelte';
  import FileDialog from './lib/components/files/FileDialog.svelte';
  import GuideLayer from './lib/components/guide/GuideLayer.svelte';
  import DownloadBar from './lib/components/home/DownloadBar.svelte';
  import JobDialogs from './lib/components/jobs/JobDialogs.svelte';
  import { modalLayerDepth } from './lib/components/ui/modalLayer';
  import PageContainer from './lib/components/ui/PageContainer.svelte';
  import { t } from './lib/copy/ko';
  import { rateWindowActive, RateWindowAnnouncer } from './lib/rateWindow';
  import { afterDone } from './lib/stores/afterDone.svelte';
  import { announcer } from './lib/stores/announce.svelte';
  import { auth } from './lib/stores/auth.svelte';
  import { channels } from './lib/stores/channels.svelte';
  import { clock } from './lib/stores/clock.svelte';
  import { download } from './lib/stores/download.svelte';
  import { editors } from './lib/stores/editors.svelte';
  import { files } from './lib/stores/files.svelte';
  import { home } from './lib/stores/home.svelte';
  import { jobs } from './lib/stores/jobs.svelte';
  import { library } from './lib/stores/library.svelte';
  import { platform } from './lib/stores/platform.svelte';
  import { power } from './lib/stores/power.svelte';
  import { resolver } from './lib/stores/resolve.svelte';
  import { settings } from './lib/stores/settings.svelte';
  import { toasts } from './lib/stores/toast.svelte';
  import { ui } from './lib/stores/ui.svelte';
  import { update } from './lib/stores/update.svelte';
  import FilesView from './lib/views/FilesView.svelte';
  import HomeView from './lib/views/HomeView.svelte';
  import { localOffsetMin, syncLocalOffset } from './lib/when';
  import { stickyBars } from './lib/stickyBars';
  import LoginView from './lib/views/LoginView.svelte';
  import SettingsView from './lib/views/SettingsView.svelte';

  // 뷰는 셋(home·files·settings)이다(app.md 구현 중 변경 988). 로그인 화면은 뷰가 아니라 게이트 분기다(worker.md 구현 중 변경 62):
  // 로그인 상태가 잠겨 있으면 뷰와 무관하게 LoginView만 그린다(단축키·Esc로 둘러 갈 수 없다).

  // 뷰 진입 포커스(DC-07, patterns.md §9 포커스 관리). 뷰가 바뀌면 누르던 버튼([←]·[⚙])이 사라지거나 뷰 밖이라 포커스를 옮긴다.
  //   ① 홈·내 파일로 돌아옴: 떠날 때 누른 단추([내 파일]·[⚙], `data-view-button`). 그 단추가 없거나 목표 절로 들어간 설정에서
  //      나왔으면 그 화면의 칸(홈 = 주소 칸, 내 파일 = 찾기 칸). 홈에서 내 파일로 들어가면 찾기 칸.
  //      다른 곳이 이미 포커스를 가졌으면(쿠키 절 펼침 등) 그대로
  //   ② 설정 진입: 목표 절이 없으면(⚙·Mod+,·macOS '설정…') 설정 뷰 첫 조작 요소, 그것이 아직 꺼져 있으면(설정을 못 읽음) 툴바 h1이고
  //      뒤에 켜져도 옮기지 않는다. 목표 절(정보·쿠키·계정)이 있으면 그 절이 자기 규칙으로 옮긴다
  // 스크롤(DC-06): 홈·내 파일을 떠날 때 .main의 scrollTop을 적고 돌아오면 되돌린다. 설정과, 홈에서 들어간 내 파일은 맨 위에서 연다.
  // 포커스는 preventScroll 없이 준다: 주소 줄 고정이 풀리는 좁은 레이아웃에서는 포커스가 스크롤을 옮기는 쪽이 이긴다(개정 10 Z6).
  let mainEl: HTMLElement | null = $state(null);
  let lastView = ui.view;
  const scrolls = { home: 0, files: 0 };
  /** 목표 절(정보·쿠키·계정)로 들어간 설정인가. 나올 때는 이미 비워져 있어 들어갈 때 적는다 */
  let settingsHadTarget = false;
  $effect.pre(() => {
    // DOM이 바뀌기 전(앞 화면이 아직 붙어 있을 때) 스크롤을 적는다
    const v = ui.view;
    if (v !== lastView && lastView !== 'settings' && mainEl) scrolls[lastView] = untrack(() => mainEl!.scrollTop);
  });
  $effect(() => {
    const v = ui.view;
    if (v === lastView) return;
    const from = lastView;
    lastView = v;
    const target = untrack(() => ui.settingsTarget);
    if (v === 'settings') settingsHadTarget = target !== null;
    if (v === 'files' && from === 'home') scrolls.files = 0;
    if (mainEl) mainEl.scrollTop = v === 'settings' ? 0 : scrolls[v];
    void tick().then(() => {
      const a = document.activeElement;
      if (a && a !== document.body && !a.hasAttribute('data-view-trigger')) return;
      if (v !== 'settings') {
        // 홈에서 내 파일로 들어간 것은 돌아온 것이 아니다
        const back = from === 'settings' ? !settingsHadTarget : v === 'home';
        const button = back ? document.querySelector<HTMLElement>(`[data-view-button="${from}"]`) : null;
        if (button) button.focus();
        else viewEntryTarget(v)?.focus();
        // 주소 줄이 위에 붙는(sticky) 넓은 레이아웃: 칸은 늘 보이는데 Chromium은 붙기 전 자리로 스크롤을 옮긴다.
        // 그 자리에서는 복원한 스크롤을 다시 쓴다(T06.2 ±1px). 좁은 레이아웃(sticky 풀림)은 포커스가 옮긴 스크롤을 따른다(Z6)
        const bar = document.querySelector('.main .urlbar, .main .home-ctl');
        if (mainEl && bar && getComputedStyle(bar).position === 'sticky') mainEl.scrollTop = scrolls[v];
      } else if (!target) settingsEntryTarget()?.focus();
    });
  });

  /** ① 그 화면의 칸 */
  function viewEntryTarget(v: 'home' | 'files') {
    return v === 'home' ? ui.urlTarget : ui.searchTarget;
  }

  /** ② 목표 절 없는 설정 진입의 포커스 대상: 설정 뷰 안 DOM 순서 첫 조작 요소, 그것이 꺼져 있으면 툴바 h1(T07.1) */
  function settingsEntryTarget(): HTMLElement | null {
    const root = document.querySelector<HTMLElement>('[data-settings-root]');
    const first = root ? firstControl(root) : null;
    return first && !first.matches(':disabled') ? first : document.querySelector<HTMLElement>('[data-view-heading]');
  }

  // 포커스 잃음 금지(DC-07 ⑤(c)): 포커스가 배너 안에 있었는데 배너가 사라지면(B1 0, 배너 ✕, 오프라인 풀림) 배너 자리 다음 첫 조작 요소로
  // (홈 = 주소 칸, 내 파일 = 찾기 칸, 설정 = ②의 첫 조작 요소). MutationObserver는 그리기 전에 불리므로 body로 떨어진 프레임이 남지 않는다
  let lastFocus: Element | null = null;
  let lastInBanner = false;
  $effect(() => {
    const onIn = (e: FocusEvent) => {
      lastFocus = e.target as Element;
      lastInBanner = !!lastFocus.closest?.('[data-banner-slot]');
    };
    // 배너 안 포커스가 사용자 조작(빈 곳 클릭·창 전환 등)으로 빠지면 더는 '배너 안'이 아니다(DC-07 ⑤(c) "배너 안에 있었을 때만").
    // 배너가 사라져서 빠진 경우(대상이 문서에서 떨어짐)는 그대로 두어 관찰자가 옮긴다. 판단은 DOM 변경이 끝난 뒤(microtask)에 한다
    const onOut = (e: FocusEvent) => {
      const t = e.target as Element;
      queueMicrotask(() => {
        if (lastFocus === t && t.isConnected) lastInBanner = false;
      });
    };
    document.addEventListener('focusin', onIn);
    document.addEventListener('focusout', onOut);
    const mo = new MutationObserver(() => {
      if (!lastInBanner || !lastFocus || lastFocus.isConnected) return;
      const a = document.activeElement;
      if (a && a !== document.body) return;
      lastInBanner = false;
      if (ui.view === 'settings') settingsEntryTarget()?.focus();
      else viewEntryTarget(ui.view)?.focus();
    });
    mo.observe(document.body, { childList: true, subtree: true });
    return () => {
      document.removeEventListener('focusin', onIn);
      document.removeEventListener('focusout', onOut);
      mo.disconnect();
    };
  });

  onMount(() => {
    // 앱 수명 동안 구독 하나씩(§0). 웹뷰를 새로 고치면 여기서 다시 구독하고 스냅샷으로 맞춘다.
    // 로그인 상태는 먼저 듣고 그다음 묻는다(auth.start). 작업 구독은 게이트 허용 목록이라 바로 한다.
    let off: (() => void) | null = null;
    let gone = false;
    // OS·저장된 글자 크기·모양은 로그인 전에도 필요하다(app_info는 gate 허용 목록).
    // 자동 이어받기 끝 신호(UI 개편 DC-33 ⑥)를 먼저 듣고 묻는다: 묻는 사이에 끝나 이벤트를 놓치면 B1이 영영 숨는다.
    // 듣기를 못 해도 정보는 읽는다(그 경우 `autoResumeSettling`이 참이면 B1은 다음 정보 읽기까지 숨는다)
    const offSettled = onAutoResumeSettled(() => jobs.markAutoResumeSettled());
    void offSettled.catch(() => {}).finally(() => void settings.loadInfo());
    // 비활성 창(platform.md §3): Rust `window-focus` → <html data-window-active>(macOS만)
    ui.windowFocused = document.hasFocus();
    let offFocus: (() => void) | null = null;
    void onWindowFocus((f) => {
      ui.windowFocused = f;
      // 파일을 옮기거나 드라이브를 꽂고 돌아왔을 수 있다
      if (f) library.wake();
      applyWindowActive(document.documentElement, f, platform.os);
    }).then((f) => {
      if (gone) f();
      else offFocus = f;
    });
    // macOS 메뉴(platform.md §7): "설정…"은 설정 화면으로, "…에 관하여"는 설정의 정보 절로. 로그인 화면이 잠겨 있으면
    // 화면을 바꾸지 않는다(`ui.view`는 잠금과 무관하지만 App이 LoginView만 그리고, 풀리면 그 화면으로 열린다)
    const offs: (() => void)[] = [];
    const listen = (p: Promise<() => void>) =>
      void p.then((f) => {
        if (gone) f();
        else offs.push(f);
      });
    // 다운로드 창(구간 편집 화면)이나 대화상자가 떠 있는 동안은 무시한다: 창 뒤의 화면이 바뀌어 초안이 사라진다(range-editor.md RE15)
    const busy = () => ui.downloadOpen || modalLayerDepth() > 0;
    listen(onMenuSettings(() => !busy() && ui.goSettings()));
    listen(onMenuAbout(() => !busy() && ui.goSettings({ about: true })));
    // 받은 기록이 바뀌었다는 알림. 처음 읽기는 로그인이 풀린 뒤(command가 게이트 뒤)
    listen(library.start().catch(() => () => {}));
    listen(offSettled.catch(() => () => {}));
    // 완료 알림의 앱 안 갈래(UI 개편 DC-63 ①): 셸이 묶음 창 끝에 포커스를 보고 정한 것만 온다
    listen(onCompletionBatch((b) => jobs.notifyCompleted(b)));
    // 잠자기 방지 표시(platform.md §15): 보호를 실제로 얻었을 때만 true
    listen(power.start());
    // 모두 받은 뒤 동작(f6): 셸 상태 이벤트. 처음 상태 읽기는 로그인이 풀린 뒤(아래 잠금 effect, command가 게이트 뒤)
    listen(afterDone.start());
    void auth.start().then((f) => {
      if (gone) f();
      else off = f;
    });
    // 업데이트 이벤트도 같다: 듣고 나서(update.sync) 자동 확인이 찾아 둔 캐시를 묻는다
    let offUpdate: (() => void) | null = null;
    void update.start().then((f) => {
      if (gone) f();
      else offUpdate = f;
    });
    void jobs.start();
    // 시간대별 속도 제한(f7 DC-F7.10): 셸이 현지 시각을 알도록 오프셋을 보낸다(게이트 허용 목록이라 로그인 전에도)
    const offOffset = syncLocalOffset(setLocalOffset);
    // 떠 있는 상대·날짜 표기를 분마다 다시 계산한다(DC-05)
    const offClock = clock.start();
    return () => {
      gone = true;
      offOffset();
      offClock();
      off?.();
      offUpdate?.();
      offFocus?.();
      for (const f of offs) f();
    };
  });

  // 시간대별 속도 제한의 적용이 바뀌면(경계 통과·켜고 끄기·시각 바꾸기) polite 한 번(f7 DC-F7.3, C-f7-14). 처음 판정은 읽지 않는다
  const rateWindowSay = new RateWindowAnnouncer();
  $effect(() => {
    const dto = settings.dto;
    const active = dto ? rateWindowActive(dto.rateWindow, clock.now, localOffsetMin()) : null;
    const key = rateWindowSay.next(active);
    if (key) untrack(() => announcer.say(t(key)));
  });

  // OS가 app_info로 정해지면(또는 바뀌면) 지금 포커스 상태를 다시 옮긴다
  $effect(() => {
    const os = platform.os;
    untrack(() => applyWindowActive(document.documentElement, document.hasFocus(), os));
  });

  // 로그인 성공 토스트(patterns.md §13-7): 이 실행에서 브라우저 로그인(pending)을 거쳐 signedIn이 됐을 때 한 번만.
  // 시작할 때의 저장 세션 확인(checking → signedIn)이나 [다시 연결]은 로그인이 아니라 알리지 않는다.
  // 로그인을 그만두면(셸 cancel_end) 로그인은 끝났다: 앞 상태인 확인 중으로 돌아가 그 확인이 성공해도(UI 개편 M8b), 유예 안
  // 오프라인 기록으로 signedIn(오프라인)이 돼도 로그인이 아니다. 로그인 성공은 늘 새 세션이라 오프라인 기록이 없다
  let loginInFlight = false;
  $effect(() => {
    const st = auth.status;
    if (!st) return;
    untrack(() => {
      if (st.state === 'pending') loginInFlight = true;
      else {
        if (st.state === 'signedIn' && loginInFlight && st.offline == null && st.channelName) toasts.push(t('toast.signedIn', { channelName: st.channelName }), 'success');
        loginInFlight = false;
      }
    });
  });

  // 편집자 지연 빼기는 시작한 계정에 묶인다(app.md 구현 중 변경 81 (나))
  $effect(() => {
    const st = auth.status;
    untrack(() => editors.onAuth(st));
  });

  // 잠금이 풀릴 때마다 설정을 다시 읽는다(get_settings는 게이트 뒤, app.md 구현 중 변경 60 (3)).
  // 잠기면 다시 열릴 때 홈부터 보이게 한다. 잠금이 풀리면(로그인 성공) 누르던 로그인 화면이 사라져
  // 포커스가 body로 떨어지니 홈 입력줄로 옮긴다(뷰 전환과 같은 규칙: 이미 다른 곳에 있으면 그대로).
  let wasUnlocked = false;
  // 맡은 채널이 바뀌면 채널 목록을 다시 읽는다(로그인·위임 추가·그만둠)
  let channelsOf: string | null = null;
  $effect(() => {
    const st = auth.status;
    const now = auth.unlocked ? JSON.stringify([st?.channelId, st?.delegatedChannels.map((c) => [c.channelId, c.channelName])]) : null;
    if (now === channelsOf) return;
    const first = channelsOf === null;
    channelsOf = now;
    if (now) void untrack(() => channels.load(first ? home.restore() : undefined));
  });
  $effect(() => {
    const u = auth.unlocked;
    const l = auth.locked;
    if (u && !wasUnlocked) void untrack(() => settings.load());
    if (u && !wasUnlocked) void untrack(() => afterDone.load());
    if (u && !wasUnlocked) void untrack(() => library.reload());
    // 로그인한 사용자만 업데이트를 본다(update_*는 게이트 허용 목록 밖이고 disabled 빌드에는 업데이트가 없다)
    if (u && !wasUnlocked && auth.signedIn) void untrack(() => update.sync());
    if (l) {
      untrack(() => {
        ui.goHome();
        // 잠기는 순간 D4 요청을 접는다(다시 로그인했을 때 대화상자가 되살아나지 않게)
        ui.logoutConfirm = false;
        // 열려 있던 창과 확인 창도 접는다. 초점은 로그인 화면의 규칙이 옮긴다
        download.close({ quiet: true });
        files.dialog = null;
        resolver.close();
        jobs.confirm = jobs.stopConfirm = jobs.overwrite = null;
        channels.reset();
      });
    }
    // ① 홈 진입: 잠기지 않은 앱 시작과 잠김 풀림 모두 주소 칸(DC-07). 이미 다른 곳에 있으면 그대로
    if (u && !wasUnlocked) {
      void tick().then(() => {
        const a = document.activeElement;
        if (a && a !== document.body) return;
        if (ui.view === 'home') ui.urlTarget?.focus();
      });
    }
    wasUnlocked = u;
  });

  // 고를 채널이 없는 홈에는 누를 것이 하나도 없다: 내용이 넘칠 때만 키보드로 스크롤할 수 있게 본문이 직접 초점을 받는다.
  // 넘치지 않으면 두지 않는다(빈 곳을 누른 초점은 body로 빠진다)
  const bareHome = $derived(auth.unlocked && ui.view === 'home' && !channels.current);
  let scrollStop: 0 | undefined = $state();
  $effect(() => {
    const el = mainEl;
    if (!el || !bareHome || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => (scrollStop = el.scrollHeight - el.clientHeight > 1 ? 0 : undefined));
    for (const box of [el, ...el.children]) ro.observe(box);
    return () => {
      ro.disconnect();
      scrollStop = undefined;
    };
  });
</script>

<div class="app">
  <AppHeader view={ui.view} locked={!auth.unlocked} onsettings={() => ui.goSettings()} onback={() => ui.leaveSettings()} />
  <!-- .main이 스크롤 영역이고 열(PageContainer)은 App이 소유한다: 뷰는 자기 열·좌우 패딩을 두지 않는다.
       카드까지 이 사이 어떤 조상에도 overflow를 두지 않는다(sticky 입력줄·카드 바닥이 깨진다, patterns.md §9 F-7) -->
  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <main class="main" use:stickyBars bind:this={mainEl} tabindex={scrollStop} class:has-toast={toasts.visible.length > 0} style:--p="{Math.max(0, toasts.height + Math.min(0, toasts.lift))}px" class:has-card={ui.view === 'home' && resolver.state.kind === 'ready'}>
    <PageContainer>
      <!-- 배너는 열의 첫 요소. 로그인 화면이 열린 동안은 꺼진다(patterns.md §1.4) -->
      {#if auth.unlocked}<AppBanners />{/if}
      {#if !auth.ready}
        <!-- 첫 로그인 상태 전: 아무것도 그리지 않는다(게이트 뒤 command를 부르지 않게) -->
      {:else if auth.locked}
        <LoginView />
      {:else if ui.view === 'settings'}
        <SettingsView />
      {:else if ui.view === 'files'}
        <FilesView />
      {:else}
        <HomeView />
      {/if}
    </PageContainer>
    <!-- 토스트가 떠 있는 동안 묶음 실제 높이(상한 B 적용)만큼 바닥을 비운다: 큰 글자·좁은 창에서 여러 줄이 된 토스트·쌓인 장도
         마지막 행을 가리지 않는다(DC-60 ⑧, DC-61, Y4). 묶음이 카드 바닥 줄 위로 올라갔으면 그 높이도 더한다. 높이는 Toaster가 잰다 -->
    {#if toasts.visible.length > 0}<div class="toast-room" aria-hidden="true" style:--p="{Math.max(0, toasts.height + toasts.lift)}px"></div>{/if}
  </main>
  <!-- 아래 막대는 스크롤 영역 밖이다: 어느 화면에서도 같은 자리에 남는다 -->
  {#if auth.unlocked}<DownloadBar />{/if}
</div>
{#if auth.unlocked}
  <DownloadDialog />
  <FileDialog />
  <JobDialogs />
  <GuideLayer />
{/if}
<!-- 대화상자: D1(창 닫기)·D4(로그아웃)·D5(업데이트)·D9(카운트다운)는 여기, D2(취소 확인)·D7(덮어쓰기)는 목록·카드 -->
<CloseGuard />
{#if auth.unlocked}<UpdateDialog />{/if}
{#if auth.unlocked}<LogoutDialog />{/if}
<!-- D9(f6 카운트다운): 어느 뷰에서도 뜬다. 로그인 화면 동안은 셸이 카운트다운을 닫는다(app.md 구현 중 변경 189 ①) -->
{#if auth.unlocked}<AfterDoneDialog />{/if}
<!-- D10 크래시 보고 동의(f2): B6·설정 › 정보 스위치가 연다. 로그인 화면에는 둘 다 없어 마운트하지 않는다 -->
{#if auth.unlocked}<CrashConsentDialog />{/if}
<Toaster />
<LiveAnnouncer />
<GlobalShortcuts />

<style>
  .app {
    display: flex;
    flex-direction: column;
    height: 100vh;
  }
  /* 영상 카드가 열려 있는 동안 sticky 바닥 줄이 Tab으로 닿는 포커스를 가리지 않게 하는 바닥 여백은 stickyBars.ts가
     잰 바닥 줄 높이를 여기 CSS 값(토스트 자리) 위에 인라인으로 더한다(DC-34, 고정이 풀리면 더하지 않는다) */
  .main {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    /* 스크롤 영역이 안쪽 절대 위치 요소(위치 조상이 없는 sr-only 등)의 담는 상자가 된다(UI 개편 MG2): 아니면 그 요소들이 문서 끝을
       늘려(아주 크게 320×231 문서 높이 1629) 문서가 스크롤되고, 링 자리 scroll-margin을 지키는 scrollIntoView가 문서를 4px 올려
       툴바 링과 주소 칸 링이 창 끝에 잘렸다. 문서는 스크롤하지 않는다(스크롤은 이 영역 하나) */
    position: relative;
    /* 위쪽 scroll-padding은 stickyBars.ts가 고정 상태 주소 줄의 실제 높이로 인라인으로 단다(풀리면 0, DC-34 개정 11 ①) */
  }
  /* 토스트가 떠 있는 동안 마지막 행의 버튼이 가려지지 않게 바닥 여백(시각·포커스 모두).
     시각 여백은 .toast-room의 높이(실제 토스트 높이)와 바깥 여백(토스트 아래·위 가장자리 둘)이다. .main의 안여백으로 두지 않는다: 낮은 창에서 목록을 펼치면
     .main이 0까지 줄어야 하는데 안여백은 줄지 않아 아래 막대를 창 밖으로 밀어냈다. 포커스 여백(Tab으로 옮길 때 남기는 자리)은
     잰 토스트 높이(--p, 재기 전·jsdom은 0이라 한 줄 토스트 --row-h가 바닥)와 가장자리 둘(2.4.11, 여러 줄 토스트가 포커스를 통째로 덮었다) */
  .main.has-toast {
    scroll-padding-bottom: calc(max(var(--row-h), var(--p)) + 2 * var(--edge));
  }
  /* 가장자리 둘. 스크롤 영역의 안쪽 여백으로 두면 그만큼은 줄지 못해, 가장 낮은 창에서 아래 막대가 창 밖으로 밀리고 문서가 스크롤됐다 */
  .main.has-toast::after {
    content: '';
    display: block;
    height: calc(2 * var(--edge));
  }
  .toast-room {
    height: var(--p);
    margin-bottom: calc(2 * var(--edge));
  }
</style>

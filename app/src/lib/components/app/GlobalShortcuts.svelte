<script lang="ts">
  // 창 전체 단축키(§10). macOS는 Cmd, 그 밖은 Ctrl.
  import { tick } from 'svelte';
  import { isInPageDrag, trackInPageDrags } from '../../inPageDrag';
  import { trackInputModality } from '../../inputModality';
  import { t } from '../../copy/ko';
  import { announcer } from '../../stores/announce.svelte';
  import { auth } from '../../stores/auth.svelte';
  import { nav } from '../../stores/nav.svelte';
  import { toasts } from '../../stores/toast.svelte';
  import { isMac, modKey, ui } from '../../stores/ui.svelte';
  import { editable, isImeKey } from '../ui/focus';
  import { modalLayerDepth } from '../ui/modalLayer';

  /** 뒤의 화면을 바꿔도 된다: 창이 떠 있으면 초안이 사라지고(RE15), 전체 화면은 푸는 것이 먼저다 */
  const free = () => auth.unlocked && !ui.downloadOpen && modalLayerDepth() === 0 && !document.fullscreenElement;

  function travel(to: 'back' | 'forward') {
    if (free()) nav[to]();
  }

  /** 마우스 옆 단추(4번 뒤로, 5번 앞으로). 누르는 것도 막는다: 그 자리의 요소가 초점을 받지 않게 */
  function onside(e: MouseEvent) {
    if (e.button !== 3 && e.button !== 4) return;
    e.preventDefault();
    if (e.type === 'mouseup') travel(e.button === 3 ? 'back' : 'forward');
  }

  /** Alt+←/→(글 칸 밖), macOS는 ⌘[/⌘]. 옆 단추를 이 키로 바꿔 보내는 마우스 프로그램도 있다 */
  function travelKey(e: KeyboardEvent): 'back' | 'forward' | null {
    if (e.key === 'BrowserBack') return 'back';
    if (e.key === 'BrowserForward') return 'forward';
    if (e.shiftKey || e.ctrlKey) return null;
    if (isMac()) return !e.metaKey || e.altKey ? null : e.key === '[' ? 'back' : e.key === ']' ? 'forward' : null;
    if (!e.altKey || e.metaKey || editable(e.target)) return null;
    return e.key === 'ArrowLeft' ? 'back' : e.key === 'ArrowRight' ? 'forward' : null;
  }

  /** F5와 Mod+R. 한글 자판에서는 key가 글자가 아니라 물리 키로 본다. Shift를 더한 것은 앱을 다시 띄우는 키라 받지 않는다 */
  function refreshKey(e: KeyboardEvent): boolean {
    if (e.shiftKey || e.altKey) return false;
    if (e.key === 'F5') return !e.ctrlKey && !e.metaKey;
    return modKey(e) && (e.key.toLowerCase() === 'r' || e.code === 'KeyR');
  }

  async function onkeydown(e: KeyboardEvent) {
    if (isImeKey(e)) return;
    if (e.key === 'Escape') {
      // 길게 누른 Esc는 한 층만 닫는다: 앞 Esc가 닫은 층 아래의 카드까지 반복 keydown이 닫지 않게 한다(range-editor.md RE16)
      if (e.repeat) return;
      // 미리보기 <video> 위의 Esc는 전체 화면 해제 등 재생기 몫이다: 카드를 닫지 않는다(preview.md 검토 반영 P9).
      // 구간 편집 화면의 Esc는 화면 뿌리가 먼저 받아 멈춘다(defaultPrevented·stopPropagation, RE16)
      if (e.target instanceof HTMLMediaElement) return;
      // 전체 화면을 푸는 것은 웹뷰다: 기본 동작을 두고, 뒤에 있는 것도 닫지 않는다
      if (document.fullscreenElement) return;
      // 대화상자·메뉴는 스스로 받아 멈춘다(defaultPrevented)
      if (!e.defaultPrevented && ui.escape()) e.preventDefault();
      return;
    }
    const to = travelKey(e);
    if (to) {
      e.preventDefault();
      if (!e.repeat) travel(to);
      return;
    }
    // 웹뷰의 새로고침은 어디서나 막고, 채널 화면에서만 새로고침 단추와 같은 일을 한다
    if (refreshKey(e)) {
      e.preventDefault();
      if (!e.repeat && free()) ui.refresh?.();
      return;
    }
    // 로그인 화면 뒤에서는 설정·입력줄로 둘러 가지 못하게 한다(셸 게이트가 권위, 화면은 어긋나지 않게)
    if (!auth.unlocked || !modKey(e)) return;
    // 다운로드 창(구간 편집 화면)이나 대화상자가 떠 있으면 모두 거른다: 창 뒤의 화면이 바뀌어 초안이 사라진다(RE15)
    if (ui.downloadOpen || modalLayerDepth() > 0) return;
    // 한글 자판에서 key가 영문자가 아니면 물리 키로 본다(refreshKey와 같다)
    const k = (/^[\x21-\x7e]$/.test(e.key) ? e.key : e.code.replace(/^Key/, '')).toLowerCase();
    // Mod+Z: 보이는 되돌리기 토스트 가운데 가장 최근 것의 [되돌리기](ADR-0033, DC-08 8-4, DC-60 ⑥). 기다리는·보류된 장은 아니다. 글을 치는 칸 안에서는 브라우저의 글 되돌리기다(가로채지 않는다).
    // 되돌릴 것이 없으면 기본 동작을 막지 않는다
    if (k === 'z' && !e.shiftKey && !e.altKey && !e.repeat) {
      if (editable(e.target)) return;
      if (toasts.undoLatest()) {
        e.preventDefault();
        // 같은 프레임에 다른 낭독이 있을 수 있어 덮어쓰지 않고 앞에 붙인다
        announcer.lead(t('a11y.undone'));
      }
      return;
    }
    if (k === 'l') {
      e.preventDefault();
      // 주소 칸은 내 파일에도 있다. 설정이거나 칸이 없는 화면이면 홈으로 간 뒤 그 칸으로 간다
      if (ui.view === 'settings' || !ui.urlTarget) {
        ui.goHome();
        await tick();
      }
      ui.urlTarget?.focus();
    } else if (k === 'f') {
      if (!ui.searchTarget) return;
      e.preventDefault();
      ui.searchTarget.focus();
    } else if (e.key === ',') {
      e.preventDefault();
      ui.goSettings();
    }
  }

  // 입력칸 밖 Mod+V: 입력줄에 붙여넣고 바로 불러온다(§8.10). 클립보드 API 대신 paste 이벤트의 글을 쓴다
  // (사용자 제스처 안이라 권한이 필요 없고, 웹뷰에 클립보드 읽기 권한을 주지 않는다).
  function onpaste(e: ClipboardEvent) {
    // 창이 떠 있는 동안에는 새 주소를 불러오지 않는다(카드가 바뀐다, RE15)
    if (!auth.unlocked || ui.downloadOpen || modalLayerDepth() > 0 || editable(e.target) || ui.view === 'settings' || !ui.urlTarget) return;
    const text = e.clipboardData?.getData('text/plain')?.trim();
    if (!text) return;
    e.preventDefault();
    ui.urlTarget.paste(text);
  }

  // 창 어디에 무엇을 떨어뜨려도 웹뷰가 그곳으로 이동하지 않게 한다(파일·링크). 네이티브 드롭을 꺼 두었으므로
  // (tauri.conf `dragDropEnabled: false`) 막지 않으면 웹뷰의 기본 동작이 돈다. 홈의 DropOverlay가 받는 주소 글은
  // 그쪽이 먼저 막고 dropEffect를 정한다. 창 안에서 시작한 끌기를 입력칸에 놓는 것(글 옮기기)만 기본 동작에 맡긴다.
  trackInPageDrags();
  // 마지막 입력이 키보드였는가(키보드로 지운 되돌리기 토스트는 닫을 때까지 둔다, ADR-0033)
  trackInputModality();

  function inPageEdit(e: DragEvent): boolean {
    return isInPageDrag() && editable(e.target);
  }

  function ondragover(e: DragEvent) {
    if (e.defaultPrevented || inPageEdit(e)) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'none';
  }

  function ondrop(e: DragEvent) {
    if (inPageEdit(e)) return;
    e.preventDefault();
  }
</script>

<svelte:window {onkeydown} onmousedown={onside} onmouseup={onside} {ondragover} {ondrop} />
<svelte:document {onpaste} />

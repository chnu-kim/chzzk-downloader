// 웹 화면의 [VOD 클립 다운로더로 열기]가 넘긴 채널로 바꾼다(ADR-1001, app/src-tauri/src/deep_link.rs).
// 아무 웹사이트나 부를 수 있는 주소라, 내 채널 목록에 있는 채널로 바꾸는 것 말고는 아무것도 하지 않는다.
import * as api from '../api';
import { t } from '../copy/ko';
import { afterModalLayers, modalLayerDepth } from '../components/ui/modalLayer';
import { cleanDisplayText } from '../format/display';
import { announcer } from './announce.svelte';
import { auth } from './auth.svelte';
import { channels } from './channels.svelte';
import { home } from './home.svelte';
import { ui } from './ui.svelte';

const retry = () => void openLinkedChannel();

/**
 * 잠긴 동안은 가져가지 않는다: 셸이 들고 있다가 로그인한 뒤 다시 부르면 준다. 다운로드 창이나 대화상자가 떠 있으면 닫힌 뒤에 한다
 * (창 뒤의 화면이 바뀌면 고르던 것이 사라진다)
 */
export async function openLinkedChannel(): Promise<void> {
  if (!auth.unlocked) return;
  if (modalLayerDepth() > 0) return afterModalLayers(retry);
  const id = await api.takeOpenChannel().catch(() => null);
  if (!id) return;
  // 방금 편집자가 된 채널은 아직 목록에 없다: 서버에 먼저 묻는다. 못 물어도 있는 목록으로 찾는다
  await api.editorsList().catch(() => {});
  const before = channels.current?.channelId;
  const ch = await channels.open(id);
  if (!ch) return;
  if (ch.channelId !== before) {
    home.reset();
    announcer.say(t('home.switched', { name: cleanDisplayText(ch.channelName) }));
  }
  ui.goHome();
}

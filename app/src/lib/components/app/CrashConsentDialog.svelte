<script lang="ts">
  // D10 크래시 보고 동의(f2 DC-F2.4·F2.5, 대화상자 표 AF-05, content.md §5.3·patterns.md §5.2 D10 행).
  // 두 판: 이번 건(B6 [관리자에게 보내기…]) · 자동 보내기(설정 › 정보 스위치를 켬). App에 하나만 두고 `crash.consent`로 연다.
  // 본문 = 제15조② 네 항목(목적·보내는 항목·보유 기간·거부권) + 철회 방법 + 처리방침 링크 + (이번 건 판만) 확인란.
  // 설명(aria-describedby)은 본문 첫 문단 하나(목적 문장, DC-67 67.4): 네 항목을 목록이 아니라 문단으로 두어 첫 문단이
  // 목록·확인란·링크를 품지 않는다(app.md 구현 중 변경 501 ②). 단추는 D36: 오른쪽 끝 [보내지 않기] = 채움·Enter·첫 포커스,
  // 그 바로 왼쪽 [보내기](neutral). Esc = [보내지 않기](M-2). 확인란 뒤(Tab 순서 링크 → 확인란 → 펼침 요약 → 단추) '보낼 내용'
  // 펼침(DC-F2.12, 기본 접힘, 열 때마다 접힘): 안은 caption → 고정폭 블록이고 블록 글은 셸이 보낼 바이트 그대로(E-11, 구현 중 변경 503).
  import * as api from '../../api';
  import { t } from '../../copy/ko';
  import { CRASH_KEEP_DAYS, crash, failed } from '../../stores/crash.svelte';
  import Checkbox from '../ui/Checkbox.svelte';
  import Dialog from '../ui/Dialog.svelte';
  import Disclosure from '../ui/Disclosure.svelte';
  import Link from '../ui/Link.svelte';
  import ReportBlock from '../ui/ReportBlock.svelte';

  const kind = $derived(crash.consent);
  // 닫히는 동안(퇴장 모션)에도 같은 판의 글이 남게 마지막 판을 기억한다
  let shown = $state<'once' | 'auto'>('once');
  // '보낼 내용' 펼침은 열 때마다 접힌 채로 시작한다(기본 접힘, 열림을 기억하지 않는다)
  let previewOpen = $state(false);
  $effect.pre(() => {
    if (kind) {
      shown = kind;
      previewOpen = false;
    }
  });
  /**
   * 연 요소가 닫힐 때 사라졌으면(이번 건 판: 고르면 B6 보내기 단추가 사라진다) 같은 배너의 복사 단추로(사양 보충 S-4).
   * 배너도 없으면(그 사이 [×]·순위 변화) 그대로 둔다
   */
  function returnFocus() {
    document.querySelector<HTMLElement>('[data-banner-kind="crash"] .notice-actions button')?.focus();
  }

  /**
   * 브라우저를 열지 못하면 오류 토스트 한 줄(F2-M4 리뷰 D4: 동의 전에 처리방침을 읽을 길이 조용히 막히지 않게). 대화상자는 그대로
   * 열려 있고 토스트는 닫을 때까지 남는다(danger). 글은 `help.ts` `openHelp`·정보 절 링크와 같은 `errorCopy` 제목
   */
  async function openPrivacy() {
    try {
      await api.openWebPage('privacy');
    } catch (e) {
      failed(e);
    }
  }
</script>

<Dialog
  open={kind !== null}
  title={shown === 'once' ? t('crash.consent.title') : t('crash.consent.titleAuto')}
  primary={{ id: 'dontSend', label: t('crash.consent.dontSend'), onclick: () => void crash.decide(false) }}
  secondary={{ id: 'send', label: t('crash.consent.send'), onclick: () => void crash.decide(true) }}
  onclose={() => void crash.decide(false)}
  {returnFocus}
>
  <p>{t('crash.consent.purpose')}</p>
  <p>{t('crash.consent.items')}</p>
  <p>{t('crash.consent.retention', { days: CRASH_KEEP_DAYS })}</p>
  <p>{t('crash.consent.optional')}</p>
  <p>{t('crash.consent.withdraw')}</p>
  <p class="privacy"><Link variant="web" onclick={() => void openPrivacy()} label={t('auth.privacy')} /></p>
  {#if shown === 'once'}
    <!-- 확인란(C-f2-19, 기본 해제). 자동 판은 스위치를 켠 행동이 곧 "앞으로 자동"이라 두지 않는다(사양 보충 S-3) -->
    <div class="check"><Checkbox bind:value={crash.autoFuture} label={t('crash.consent.auto')} /></div>
  {/if}
  {#if crash.preview !== null}
    <!-- caption은 블록 바로 앞 DOM(설명 연결 대신 순서로 읽힌다, DC-F3.3). 블록은 Tab을 받지 않는다 -->
    <div class="preview" data-crash-preview>
      <Disclosure variant="inline" title={t('crash.preview.title')} bind:open={previewOpen}>
        {#if previewOpen}
          <p class="preview-caption">{t('crash.preview.caption')}</p>
          <ReportBlock text={crash.preview} />
        {/if}
      </Disclosure>
    </div>
  {/if}
</Dialog>

<style>
  p {
    margin: 0;
  }
  p + p {
    margin-top: var(--space-8);
  }
  .privacy {
    margin-top: var(--space-12);
  }
  .check {
    margin-top: var(--space-8);
  }
  .preview {
    margin-top: var(--space-8);
  }
  /* 정보 절 '복사할 내용' 펼침의 caption과 같은 모양(AboutSection) */
  .preview-caption {
    margin: 0 0 var(--gap-label);
    color: var(--fg-muted);
    font-size: var(--text-caption);
    line-height: var(--leading-caption);
  }
</style>

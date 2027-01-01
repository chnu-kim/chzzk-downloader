<script lang="ts">
  // 내 파일의 한 줄(app.md 구현 중 변경 990). 줄 자체는 눌리지 않는다: 폴더 단추나 '찾을 수 없음' 단추만 눌린다.
  import type { Attachment } from 'svelte/attachments';
  import type { LibraryFileState, LibraryRecordDto } from '../../bindings';
  import { t } from '../../copy/ko';
  import { formatFileSize, sizeBaseOf } from '../../format/bytes';
  import type { Wall } from '../../format/date';
  import { cleanDisplayText, keepSepWithPrev } from '../../format/display';
  import { fileDrag, type DragOut } from '../../fileDrag';
  import { statusLine } from '../../jobs';
  import { kindOf } from '../../library/group';
  import { isRecording } from '../../library/status';
  import { revealLabel } from '../../platform';
  import { platform } from '../../stores/platform.svelte';
  import Button from '../ui/Button.svelte';
  import Checkbox from '../ui/Checkbox.svelte';
  import Icon from '../ui/Icon.svelte';
  import IconButton from '../ui/IconButton.svelte';
  import Menu from '../ui/Menu.svelte';
  import Thumb from '../ui/Thumb.svelte';
  import { clipTitle } from '../ui/clipTitle';
  import { qualityOf, rowMeta, titleOf, whatText } from './recordText';

  interface Props {
    record: LibraryRecordDto;
    /** 아직 확인하지 않았으면 null */
    state: LibraryFileState | null;
    now: Wall;
    /** 다운로드한 날도 적는다(날로 묶지 않은 차례) */
    day?: boolean;
    /** 줄이 보이는 동안을 지켜본다 */
    see?: Attachment<HTMLElement>;
    onopen: (el: HTMLElement) => void;
    onreveal: () => void;
    /** 줄을 창 밖으로 끌면 */
    ondragout: DragOut;
    /** 이 줄을 끌면 함께 나가는 파일 수 */
    dragCount?: number;
    /** 기록만 지운다. 파일은 둔다 */
    onforget: () => void;
    /** 파일을 휴지통으로 보낸다 */
    ontrash: () => void;
    picked: boolean;
    onpick: (on: boolean, range: boolean) => void;
    /** 초점이 있던 단추가 상태가 바뀌어 없어졌다 */
    onlost: () => void;
  }
  let { record, state: file, now, day = false, see, onopen, onreveal, ondragout, dragCount = 1, onforget, ontrash, picked, onpick, onlost }: Props = $props();

  const uid = $props.id();
  const title = $derived(titleOf(record));
  const what = $derived(whatText(record));
  const detail = $derived(statusLine([what, qualityOf(record)].filter((p) => p !== null)));
  // 채널 이름 밖의 조각은 가운데에서 줄이 갈리지 않게 한다('F:' / '드라이브')
  const channel = $derived(cleanDisplayText(record.channelName));
  const meta = $derived(statusLine(rowMeta(record, now, { state: file, day }).map((p) => (p === channel ? p : p.replace(/ /g, '\u00a0')))));
  const lost = $derived(file === 'missing' || file === 'different');
  const drag = $derived(fileDrag(lost || file === 'driveMissing' ? null : ondragout, title, dragCount));
  let openEl: HTMLButtonElement | null = $state(null);

  let row: HTMLElement | null = $state(null);
  let held = false;
  $effect.pre(() => {
    void file;
    held = row?.contains(document.activeElement) ?? false;
  });
  $effect(() => {
    void file;
    if (held && !row?.contains(document.activeElement)) onlost();
  });
</script>

<li class={['file', picked && 'picked']} data-file={record.id} bind:this={row} {@attach see} {@attach drag}>
  <span class="file-check"><Checkbox variant="bare" label={title} value={picked} onchange={onpick} /></span>
  <div class="file-thumb"><Thumb src={record.thumb} kind={kindOf(record) === 'recording' ? 'video' : 'image'} /></div>
  <div class="text">
    <p class="title ellipsis" id="{uid}-title" {@attach clipTitle}>{title}</p>
    <p class="meta num" id="{uid}-what">{keepSepWithPrev(detail)}</p>
    {#if meta}<p class="meta num">{keepSepWithPrev(meta)}</p>{/if}
  </div>
  {#if lost}
    <div class="file-state">
      <Button
        variant="ghost"
        size="sm"
        icon="triangle-alert"
        class="file-alert"
        id="{uid}-open"
        aria-labelledby="{uid}-open {uid}-title {uid}-what"
        bind:el={openEl}
        onclick={() => openEl && onopen(openEl)}
      >
        {t(file === 'missing' ? 'file.notFound' : 'file.different')}<Icon name="chevron-right" size="sm" />
      </Button>
    </div>
  {:else if file === 'driveMissing'}
    <p class="file-state meta">{t('file.driveGone')}</p>
  {/if}
  <div class="end">
    <span class="size num">{record.bytes === null ? '' : formatFileSize(record.bytes, sizeBaseOf(platform.os))}</span>
    {#if lost || file === 'driveMissing'}
      <span class="spacer"></span>
    {:else}
      <IconButton
        icon="folder"
        label={t('a11y.file.reveal', { title, what, action: revealLabel(platform.os) })}
        hint={revealLabel(platform.os)}
        onclick={onreveal}
      />
    {/if}
    <Menu
      label={t('a11y.more', { title })}
      items={[
        { id: 'forget', label: t(isRecording(record) ? 'file.forget.recording' : 'file.forget'), onclick: onforget },
        ...(lost || file === 'driveMissing' ? [] : [{ id: 'trash', label: t('file.trash'), separated: true, onclick: ontrash }]),
      ]}
    />
  </div>
</li>

<style>
  .file {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-8) var(--space-12);
    padding: var(--space-8) var(--space-8) var(--space-8) var(--space-12);
  }
  .file:not(:first-child) {
    border-top: 1px solid var(--separator);
  }
  .text {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    min-width: 0;
    /* 150 */
    flex: 1 1 9.375rem;
  }
  .title {
    font-weight: var(--weight-strong);
  }
  .meta,
  .size {
    font-size: var(--text-caption);
    line-height: var(--leading-caption);
  }
  .meta {
    color: var(--fg-muted);
  }
  .end {
    display: flex;
    flex: none;
    align-items: center;
    gap: var(--space-12);
    margin-inline-start: auto;
  }
  .spacer {
    width: var(--control-h);
  }
  .size {
    /* 52 */
    min-width: 3.25rem;
    text-align: end;
  }
</style>

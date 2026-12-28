<script lang="ts">
  // 받은 파일이 어디에 있는가: 열기, 옮긴 파일 잇기, 기록 지우기(app.md 구현 중 변경 990).
  // 결과를 토스트가 아니라 창 안에 적는다: 모달이 열린 동안 토스트는 눌리지도 읽히지도 않는다(ui/modalLayer.ts).
  import { tick, untrack } from 'svelte';
  import * as api from '../../api';
  import type { AppError, ContentRef, LibraryRecordDto } from '../../bindings';
  import { t } from '../../copy/ko';
  import { wallOf } from '../../format/date';
  import { cleanDisplayText, keepSepWithPrev } from '../../format/display';
  import { formatClock } from '../../format/duration';
  import { isRecording } from '../../library/status';
  import { revealLabel } from '../../platform';
  import { channels } from '../../stores/channels.svelte';
  import { clock } from '../../stores/clock.svelte';
  import { download } from '../../stores/download.svelte';
  import { fileErrorCopy, files, type FileDialogTarget } from '../../stores/files.svelte';
  import { library } from '../../stores/library.svelte';
  import { platform } from '../../stores/platform.svelte';
  import { localOffsetMin } from '../../when';
  import Button from '../ui/Button.svelte';
  import ModalWindow from '../ui/ModalWindow.svelte';
  import Notice from '../ui/Notice.svelte';
  import { notesOf, pathParts, titleOf, windowLine } from './recordText';

  const props: { target: FileDialogTarget } = $props();
  // 닫히며 흐려지는 동안에는 prop이 이미 null이다(`files.dialog`를 그대로 받는다). 연 때의 것을 끝까지 쓴다
  const target = untrack(() => props.target);

  const uid = $props.id();
  /** 지금 있는 것. 기록을 읽지 못했으면 null(없어진 것이 아니다) */
  const current = $derived(library.records && target.ids.map((id) => library.records?.find((r) => r.id === id)).filter((r) => r !== undefined));
  // 마지막 기록이 없어져 닫히는 동안과 기록을 읽지 못한 동안에는 있던 내용을 그대로 둔다
  let kept: LibraryRecordDto[] = [];
  const records = $derived.by(() => {
    if (current?.length) kept = current;
    return kept;
  });
  const stateOf = (r: LibraryRecordDto) => library.fileState(r.id);
  const isLost = (r: LibraryRecordDto) => stateOf(r) === 'missing' || stateOf(r) === 'different';
  const lost = $derived(records.filter(isLost));
  /** 기록이 하나뿐이고 그 파일이 없다: 동작이 바닥 줄에 온다 */
  const lone = $derived(records.length === 1 && lost.length === 1 ? records[0] : null);
  const now = $derived(wallOf(Math.floor(clock.now / 1000), localOffsetMin()));

  /** 다시 다운로드할 영상. 번호가 바뀐 영상이면 새 번호 */
  function refOf(r: LibraryRecordDto): ContentRef {
    return r.content.kind === 'video' && r.linkedVideo !== null ? { kind: 'video', videoNo: r.linkedVideo } : r.content;
  }
  /** 치지직에서 지워진 것이 분명한가. 그 채널의 목록을 끝까지 불러왔을 때만 안다 */
  function isGone(r: LibraryRecordDto): boolean {
    const ref = refOf(r);
    const { videos, clips } = channels;
    if (ref.kind === 'video')
      return !!videos && !channels.videosError && !videos.error && !videos.truncated && videos.channelId === r.channelId && !videos.videos.some((v) => v.videoNo === ref.videoNo);
    if (ref.kind === 'clip')
      return !!clips && !channels.clipsError && !clips.error && channels.clipsDone && !clips.truncated && clips.channelId === r.channelId && !clips.clips.some((c) => c.clipId === ref.clipId);
    return true;
  }
  const again = $derived(lost.find((r) => !isRecording(r) && !isGone(r)) ?? null);

  // ---- 구간 띠: 구간 파일이 있고 영상 길이를 알 때만 ----
  const total = $derived.by(() => {
    if (!records.some((r) => r.range)) return null;
    const known = records.filter((r) => !isRecording(r)).map((r) => r.durationSecs ?? 0);
    return Math.max(...known) || null;
  });
  function bandOf(r: LibraryRecordDto, secs: number): { from: number; len: number } | null {
    if (isRecording(r) || r.rangeUnknown) return null;
    const at = (ms: number) => Math.min(1, Math.max(0, ms / 1000 / secs));
    const from = r.range ? at(r.range.startMs) : 0;
    const to = r.range?.endMs != null ? at(r.range.endMs) : 1;
    return { from, len: Math.max(0, to - from) };
  }

  const look = (primary: boolean) => (primary ? { variant: 'primary' as const } : { variant: 'secondary' as const });

  // ---- 동작 ----
  /** 하고 있는 동작의 단추 id */
  let busy: string | null = $state(null);
  let ok = $state('');
  let problem: { title: string; body: string } | null = $state.raw(null);
  let closeEl: HTMLButtonElement | null = $state(null);
  let box: HTMLElement | null = $state(null);
  /** 다른 동작을 하는 동안 막힌다. 까닭은 하고 있는 단추다 */
  const block = (id: string) => (busy !== null && busy !== id ? { 'aria-disabled': 'true' as const, 'aria-describedby': busy } : {});

  /** 닫히는 중인가. 흐려지는 동안 단추는 아직 눌린다: 두 번 누른 것이 두 번 하지 않게 */
  const closing = () => files.dialog !== target;
  const close = () => {
    if (!closing()) files.dialog = null;
  };
  $effect(() => library.watch(target.ids));
  $effect(() => {
    if (current?.length === 0) close();
  });
  // 첫 초점은 [닫기]: 고르기나 지우기가 아니라 안전한 쪽
  $effect(() => untrack(() => closeEl?.focus()));

  /** 한 번에 하나만. 하는 동안 다른 단추는 막힌다 */
  async function run(id: string, job: () => Promise<void>) {
    if (busy !== null || closing()) return;
    busy = id;
    ok = '';
    problem = null;
    try {
      await job();
    } catch (e) {
      problem = fileErrorCopy(e);
    } finally {
      busy = null;
    }
  }

  const go = (id: string, r: LibraryRecordDto, call: (id: number) => Promise<void>) =>
    run(id, async () => {
      try {
        await call(r.id);
      } catch (e) {
        if ((e as AppError).code !== 'fileMissing') throw e;
        await library.recheck([r.id]);
        // 확인도 파일을 찾았다면(폴더만 열지 못했다) 줄이 바뀌지 않으므로 말로 알린다
        if (!isLost(r) && stateOf(r) !== 'driveMissing') throw e;
      }
    });

  const pick = (id: string, r: LibraryRecordDto) =>
    run(id, async () => {
      const res = await api.relinkLibraryFile(r.id, t('file.pickTitle'));
      if (!res) return;
      if (res.kind !== 'linked') {
        problem = { title: t(res.kind === 'taken' ? 'file.taken' : 'file.otherVideo'), body: '' };
        return;
      }
      await library.reload();
      await library.recheck([r.id]);
      ok = res.others > 0 ? t('file.linkedMore', { n: res.others }) : t('file.linked');
      await tick();
      // 고르기 단추가 있던 자리에 [열기]가 온다: 이어서 누른 키가 영상을 열지 않게 [닫기]로
      closeEl?.focus();
    });

  const forget = (id: string, r: LibraryRecordDto) =>
    run(id, async () => {
      const at = records.indexOf(r);
      await library.forget(r);
      await tick();
      const next = box?.querySelectorAll<HTMLElement>('[data-record]')[at];
      (next?.querySelector<HTMLElement>('button') ?? closeEl)?.focus();
    });

  function downloadAgain(r: LibraryRecordDto) {
    if (closing()) return;
    const opener = target.opener?.isConnected ? target.opener : target.returnTo?.();
    close();
    download.openCard(refOf(r), opener ?? document.body);
  }

  // 뒤에서 바뀌어 초점이 있던 단추가 사라지면 같은 줄의 남은 단추, 없으면 [닫기]. 바닥 줄에 있었어도 [닫기]다:
  // 초점이 창 밖(body)으로 떨어지면 Esc도 듣지 않는다
  const drawn = () => [...records.map(stateOf), lone, again];
  let held: string | undefined;
  $effect.pre(() => {
    void drawn();
    const a = document.activeElement;
    held = box?.closest('[role="dialog"]')?.contains(a) ? (a?.closest<HTMLElement>('[data-record]')?.dataset.record ?? '') : undefined;
  });
  $effect(() => {
    void drawn();
    if (held === undefined || (document.activeElement && document.activeElement !== document.body)) return;
    (box?.querySelector<HTMLElement>(`[data-record="${held}"] button`) ?? closeEl)?.focus();
  });
</script>

{#snippet pickButton(r: LibraryRecordDto, main: boolean)}
  {@const id = `${uid}-pick-${r.id}`}
  <Button
    {...look(main)}
    {id}
    aria-labelledby={main ? undefined : `${id} ${uid}-line-${r.id}`}
    {...block(id)}
    onclick={() => void pick(id, r)}>{t('file.pick')}</Button
  >
{/snippet}
{#snippet forgetButton(r: LibraryRecordDto, main: boolean)}
  {@const id = `${uid}-forget-${r.id}`}
  <Button
    {id}
    aria-labelledby={main ? undefined : `${id} ${uid}-line-${r.id}`}
    {...block(id)}
    onclick={() => void forget(id, r)}>{t(isRecording(r) ? 'file.forget.recording' : 'file.forget')}</Button
  >
{/snippet}

{#snippet rowButton(name: string, r: LibraryRecordDto, label: string, call: (id: number) => Promise<void>)}
  {@const id = `${uid}-${name}-${r.id}`}
  <Button {id} aria-labelledby="{id} {uid}-line-{r.id}" {...block(id)} onclick={() => void go(id, r, call)}>{label}</Button>
{/snippet}

<ModalWindow labelledby="{uid}-title" size="normal" opener={target.opener} returnFocus={() => target.returnTo?.()?.focus()} onclose={close} {footer}>
  <div class="content" bind:this={box}>
    <h2 id="{uid}-title">{t(records.every(isRecording) ? 'file.dialog.recording' : 'file.dialog.title')}</h2>
    {#if records[0]}<p class="name">{titleOf(records[0])}</p>{/if}
    {#if total !== null}
      <div class="axis num" aria-hidden="true"><span>{formatClock(0)}</span><span>{formatClock(total)}</span></div>
    {/if}
    <ul>
      {#each records as r (r.id)}
        {@const file = stateOf(r)}
        {@const band = total === null ? null : bandOf(r, total)}
        <li data-record={r.id}>
          {#if band}
            <span class="band" aria-hidden="true"><span class="skip" style:--p={band.from}></span><span class="part" style:--p={band.len}></span></span>
          {/if}
          <div class="text">
            <p class="line num" id="{uid}-line-{r.id}">{keepSepWithPrev(windowLine(r, now))}</p>
            <p class="path selectable">{#each pathParts(r.output) as part, i (i)}{#if i > 0}<wbr />{/if}{cleanDisplayText(part)}{/each}</p>
            {#each notesOf(r) as note (note)}<p class="path">{note}</p>{/each}
            {#if isLost(r)}
              <p class="state" data-tone="warning">{t(file === 'missing' ? 'file.missing' : 'file.different')}</p>
            {:else if file === 'driveMissing'}
              <p class="state">{r.drive === null ? t('file.driveGone') : t('file.drive', { drive: cleanDisplayText(r.drive) })}</p>
            {/if}
          </div>
          {#if isLost(r)}
            {#if !lone}<div class="actions">{@render forgetButton(r, false)}{@render pickButton(r, false)}</div>{/if}
          {:else if file !== 'driveMissing'}
            <div class="actions">
              {@render rowButton('open', r, t('action.openFile'), api.openLibraryFile)}
              {@render rowButton('reveal', r, revealLabel(platform.os), api.revealLibraryFile)}
            </div>
          {/if}
        </li>
      {/each}
    </ul>
    {#if lost.length > 0}<p class="help">{t('file.pick.help')}</p>{/if}
    <p class="ok" role="status">{ok}</p>
    {#if problem}<Notice class="file-problem" tone="danger" title={problem.body ? problem.title : undefined}>{problem.body || problem.title}</Notice>{/if}
  </div>
</ModalWindow>

{#snippet footer()}
  <div class="footer file-window-foot">
    {#if lone}<div class="start">{@render forgetButton(lone, true)}</div>{/if}
    {#if again}{@const r = again}<Button {...block('')} onclick={() => downloadAgain(r)}>{t('file.again')}</Button>{/if}
    <Button {...look(!lone)} {...block('')} bind:el={closeEl} onclick={close}>{t('common.close')}</Button>
    {#if lone}{@render pickButton(lone, true)}{/if}
  </div>
{/snippet}

<style>
  .content {
    padding: var(--space-20) var(--space-20) 0;
  }
  h2 {
    margin-block-end: var(--space-4);
    font-size: var(--text-display);
    line-height: var(--leading-display);
    font-weight: var(--weight-strong);
  }
  .name {
    margin-block-end: var(--space-12);
    overflow-wrap: anywhere;
  }
  .axis {
    display: flex;
    justify-content: space-between;
    margin-block-end: var(--space-4);
  }
  .axis,
  .path,
  .state,
  .help,
  .ok {
    color: var(--fg-muted);
    font-size: var(--text-caption);
    line-height: var(--leading-caption);
  }
  ul {
    list-style: none;
  }
  li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-8) var(--space-12);
    padding-block: var(--space-12);
    border-top: 1px solid var(--separator);
  }
  .text {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    min-width: 0;
    /* 240 */
    flex: 1 1 15rem;
  }
  .line {
    font-weight: var(--weight-strong);
  }
  .path {
    overflow-wrap: anywhere;
  }
  .state[data-tone='warning'] {
    color: var(--warning-ink);
  }
  .actions,
  .footer {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-8);
  }
  .band {
    display: flex;
    overflow: hidden;
    width: 100%;
    height: var(--space-6);
    border-radius: var(--radius-pill);
    background: var(--track);
  }
  .skip,
  .part {
    flex: none;
    width: calc(var(--p) * 100%);
  }
  .part {
    /* 3 */
    min-width: 0.1875rem;
    border-radius: var(--radius-pill);
    background: var(--accent);
  }
  .ok:not(:empty) {
    margin-block-start: var(--space-8);
  }
  .footer {
    justify-content: flex-end;
    padding: var(--space-16) var(--space-20) var(--space-20);
  }
  .start {
    margin-inline-end: auto;
  }
  @media (forced-colors: active) {
    .band {
      border: 1px solid CanvasText;
    }
    .part {
      background: CanvasText;
    }
  }
</style>

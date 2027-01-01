<script lang="ts">
  // 내 파일(app.md 구현 중 변경 990). 열과 좌우 패딩은 App의 PageContainer가 갖는다.
  import { untrack } from 'svelte';
  import { SvelteSet } from 'svelte/reactivity';
  import FileList from '../components/files/FileList.svelte';
  import Button from '../components/ui/Button.svelte';
  import EmptyState from '../components/ui/EmptyState.svelte';
  import IconButton from '../components/ui/IconButton.svelte';
  import Notice from '../components/ui/Notice.svelte';
  import SearchField from '../components/ui/SearchField.svelte';
  import Select from '../components/ui/Select.svelte';
  import Spinner from '../components/ui/Spinner.svelte';
  import Surface from '../components/ui/Surface.svelte';
  import { t } from '../copy/ko';
  import { formatFileSize, sizeBaseOf } from '../format/bytes';
  import { wallOf } from '../format/date';
  import { channelIndex, kindOf, matchesFile, sortFiles, totalBytes, type FileSort } from '../library/group';
  import { announcer } from '../stores/announce.svelte';
  import { clock } from '../stores/clock.svelte';
  import { files, type FileKind } from '../stores/files.svelte';
  import { library } from '../stores/library.svelte';
  import { platform } from '../stores/platform.svelte';
  import { ui } from '../stores/ui.svelte';
  import { useDelayedLoading } from '../useDelayedLoading.svelte';
  import { localOffsetMin } from '../when';

  /** 거르기가 멈춘 뒤 결과를 읽기까지 */
  const SAY_MS = 500;
  /** 모든 채널. 채널 열쇠는 `id:`나 `name:`으로 시작한다 */
  const ALL = '';

  const KINDS: { value: FileKind; label: string }[] = [
    { value: 'all', label: t('files.allKinds') },
    { value: 'recording', label: t('files.recording') },
    { value: 'video', label: t('home.tab.videos') },
    { value: 'clip', label: t('kind.clip') },
  ];
  const SORTS: { value: FileSort; label: string }[] = [
    { value: 'finished', label: t('sort.finished') },
    { value: 'broadcast', label: t('files.sort.broadcast') },
    { value: 'size', label: t('files.sort.size') },
  ];

  const uid = $props.id();
  const spin = useDelayedLoading(() => files.scanning);
  let searchEl: HTMLInputElement | null = $state(null);
  let headingEl: HTMLElement | null = $state(null);
  // 줄을 지워 하나도 안 남으면 초점은 찾기 칸이 아니라 제목이다: 글 칸에서는 Ctrl+Z가 글을 되돌린다
  const entry = () => (searchEl?.isConnected ? searchEl : headingEl);

  const picked = new SvelteSet<number>();
  const records = $derived(library.records);
  const index = $derived(channelIndex(records ?? []));
  const now = $derived(wallOf(Math.floor(clock.now / 1000), localOffsetMin()));
  const shown = $derived.by(() => {
    const { channel, kind, query } = files;
    const kept = (records ?? []).filter((r) => (channel === null || index.keyOf(r) === channel) && (kind === 'all' || kindOf(r) === kind) && matchesFile(r, query));
    return sortFiles(kept, files.sort);
  });
  const filtered = $derived(files.channel !== null || files.kind !== 'all');
  const summary = $derived.by(() => {
    if (!records?.length) return null;
    const bytes = totalBytes(records);
    const n = records.length;
    return bytes === null ? t('files.count', { n }) : t('files.summary', { n, size: formatFileSize(bytes, sizeBaseOf(platform.os)) });
  });

  $effect(() => {
    const { channel } = files;
    if (records && channel !== null && !index.options.some((o) => o.key === channel)) files.channel = null;
  });

  $effect(() => {
    const target = { focus: () => entry()?.focus() };
    ui.searchTarget = target;
    const off = ui.onEscape(() => {
      if (!files.query) return false;
      files.query = '';
      return true;
    });
    return () => {
      off();
      if (ui.searchTarget === target) ui.searchTarget = null;
    };
  });

  // 화면이 바뀌며 누른 단추([다시 시도]·[폴더에서 찾기…])가 사라지면 초점을 들어온 자리로 옮긴다
  const phase = $derived(library.error ? 'error' : records === null ? 'loading' : records.length === 0 ? 'empty' : 'list');
  let before: string | undefined;
  $effect(() => {
    const changed = before !== undefined && before !== phase;
    before = phase;
    const a = document.activeElement;
    if (changed && (!a || a === document.body || a === headingEl)) entry()?.focus();
  });

  // 결과 낭독: 기록이 바뀐 것은 읽지 않고, 사용자가 거른 것만
  let said = false;
  $effect(() => {
    void [files.query, files.channel, files.kind];
    if (!said) {
      said = true;
      return;
    }
    const timer = setTimeout(() => {
      const n = untrack(() => shown.length);
      announcer.say(n > 0 ? t('files.found', { n }) : t('files.empty.title'));
    }, SAY_MS);
    return () => clearTimeout(timer);
  });

  // loading을 쓰지 않는다: 글을 가리고 스피너만 남긴다. 막힌 까닭은 단추의 글이다
  const scan = $derived({
    id: `${uid}-scan`,
    ...(files.scanning ? { 'aria-disabled': 'true' as const, 'aria-describedby': `${uid}-scan` } : {}),
    onclick: () => void files.scan(),
  });

  function showAll() {
    files.showAll();
    searchEl?.focus();
  }
</script>

{#snippet scanLabel()}
  {#if spin.visible}<Spinner size="sm" />{/if}{t(files.scanning ? 'files.scan.running' : 'library.scan')}
{/snippet}

<div class="files">
  <header>
    <IconButton icon="arrow-left" label={t('header.back')} onclick={() => ui.goHome()} />
    <div class="name">
      <h1 data-view-heading data-focus-container tabindex="-1" bind:this={headingEl}>{t('files.title')}</h1>
      {#if summary}<p class="summary num">{summary}</p>{/if}
    </div>
    {#if records?.length}
      <div class="scan">
        <Button variant="ghost" class="edge-end" icon={spin.visible ? undefined : 'folder'} {...scan}>{@render scanLabel()}</Button>
      </div>
    {/if}
  </header>

  {#if library.error}
    <Notice tone="danger" actions={[{ id: 'retry', label: t('action.retry'), onclick: () => void library.reload() }]}>{t('files.loadFailed')}</Notice>
  {:else if records?.length === 0}
    <Surface>
      <EmptyState variant="panel" title={t('list.empty.title')}>
        {t('library.scan.help')}
        {#snippet control()}<Button {...scan}>{@render scanLabel()}</Button>{/snippet}
      </EmptyState>
    </Surface>
  {:else if records}
    <div class="filters">
      <SearchField class="file-search" label={t('files.search')} bind:value={files.query} bind:el={searchEl} />
      <div class="selects">
        <Select
          class="file-channel"
          label={t('common.channel')}
          value={files.channel ?? ALL}
          options={[{ value: ALL, label: t('files.allChannels') }, ...index.options.map((o) => ({ value: o.key, label: o.name }))]}
          onchange={(v) => (files.channel = v || null)}
        />
        <Select label={t('common.kind')} bind:value={files.kind} options={KINDS} />
        <Select label={t('common.sort')} bind:value={files.sort} options={SORTS} />
      </div>
    </div>
    {#if shown.length > 0}
      <FileList records={shown} grouped={files.sort === 'finished'} {now} listKey={JSON.stringify([files.query, files.channel, files.kind, files.sort])} {picked} fallback={() => headingEl} />
    {:else}
      <div class="none file-none">
        <h2>{t('files.empty.title')}</h2>
        <p>{t('files.empty.note')}</p>
        {#if filtered}<Button onclick={showAll}>{t('files.empty.action')}</Button>{/if}
      </div>
    {/if}
  {/if}
</div>

<style>
  .files {
    display: flex;
    flex-direction: column;
  }
  header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-8) var(--space-12);
    margin-block-end: var(--space-16);
  }
  .name {
    min-width: 0;
  }
  h1 {
    font-size: var(--text-display);
    line-height: var(--leading-display);
    font-weight: var(--weight-strong);
  }
  .summary {
    color: var(--fg-muted);
    font-size: var(--text-caption);
    line-height: var(--leading-caption);
  }
  .scan {
    margin-inline-start: auto;
  }
  .filters,
  .selects {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-8);
  }
  .filters {
    margin-block-end: var(--space-20);
  }
  .selects {
    min-width: 0;
  }
  .none {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-8);
    padding-block: var(--space-32);
    text-align: center;
  }
  .none > h2 {
    font-size: var(--text-title);
    line-height: var(--leading-title);
    font-weight: var(--weight-strong);
  }
  .none > p {
    color: var(--fg-muted);
  }
</style>

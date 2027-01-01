<script lang="ts" module>
  /** 한 번에 더 그리는 줄 수 */
  export const PAGE = 200;
  /** 줄이 보이고 나서 파일을 확인하기까지: 빠르게 넘기는 동안에는 묻지 않는다 */
  const SETTLE_MS = 100;
</script>

<script lang="ts">
  // 내 파일의 목록(app.md 구현 중 변경 990): 날 묶음 또는 상자 하나. 처음 200줄만 그리고 끝이 보이면 더 그린다.
  import { tick, untrack } from 'svelte';
  import { SvelteSet } from 'svelte/reactivity';
  import * as api from '../../api';
  import type { AppError, LibraryRecordDto } from '../../bindings';
  import { t, tParts } from '../../copy/ko';
  import { formatFileSize, sizeBaseOf } from '../../format/bytes';
  import type { Wall } from '../../format/date';
  import { groupByDay } from '../../library/group';
  import { fileErrorCopy, files } from '../../stores/files.svelte';
  import { library } from '../../stores/library.svelte';
  import { platform } from '../../stores/platform.svelte';
  import { toasts } from '../../stores/toast.svelte';
  import { ui } from '../../stores/ui.svelte';
  import Surface from '../ui/Surface.svelte';
  import FileRow from './FileRow.svelte';

  interface Props {
    /** 거르고 차례대로 놓은 것 */
    records: readonly LibraryRecordDto[];
    /** 다운로드한 날마다 묶는다 */
    grouped: boolean;
    now: Wall;
    /** 바뀌면 처음 200줄부터 다시 그린다 */
    listKey: string;
    /** 목록에 초점을 둘 곳이 없을 때 */
    fallback: () => HTMLElement | null;
  }
  let { records, grouped, now, listKey, fallback }: Props = $props();

  const uid = $props.id();
  let root: HTMLElement | null = $state(null);
  let key = untrack(() => listKey);
  let limit = $state(files.drawn?.key === key ? files.drawn.n : PAGE);
  $effect.pre(() => {
    if (listKey === key) return;
    key = listKey;
    limit = PAGE;
  });
  $effect(() => () => {
    files.drawn = { key, n: limit };
    // 정리하는 동안 읽은 ui.view는 바뀌기 전 값이다
    queueMicrotask(() => {
      if (ui.view !== 'settings') files.drawn = null;
    });
  });

  const groups = $derived.by(() => {
    if (!grouped) return [];
    let left = limit;
    return groupByDay(records, now)
      .map((g) => {
        const shown = g.records.slice(0, Math.max(0, left));
        left -= shown.length;
        return { ...g, shown };
      })
      .filter((g) => g.shown.length > 0);
  });
  const more = $derived(records.length > limit);

  /** 묶음 머리에서 날 이름 뒤에 작게 적는 것: `2개 · 24.0GB` */
  function countOf(g: { name: string; records: readonly LibraryRecordDto[]; bytes: number | null }) {
    const n = g.records.length;
    const parts =
      g.bytes === null
        ? tParts('files.groupCount', { day: g.name, n })
        : tParts('files.group', { day: g.name, n, size: formatFileSize(g.bytes, sizeBaseOf(platform.os)) });
    return parts
      .filter((p) => p.slot !== 'day')
      .map((p) => p.text)
      .join('')
      .trim();
  }

  // ---- 보이는 줄의 파일 확인 ----
  const seen = new SvelteSet<number>();
  const canObserve = typeof IntersectionObserver !== 'undefined';
  let rows: IntersectionObserver | undefined;

  function seeRow(el: HTMLElement) {
    const id = Number(el.dataset.file);
    if (!canObserve) {
      seen.add(id);
      return () => void seen.delete(id);
    }
    rows ??= new IntersectionObserver((entries) => {
      for (const e of entries) {
        const at = Number((e.target as HTMLElement).dataset.file);
        if (e.isIntersecting) seen.add(at);
        else seen.delete(at);
      }
    });
    rows.observe(el);
    return () => {
      rows?.unobserve(el);
      seen.delete(id);
    };
  }
  $effect(() => () => rows?.disconnect());

  const watching = new Map<number, () => void>();
  $effect(() => {
    const ids = new Set(seen);
    const timer = setTimeout(() => {
      for (const [id, off] of watching) {
        if (ids.has(id)) continue;
        off();
        watching.delete(id);
      }
      for (const id of ids) if (!watching.has(id)) watching.set(id, library.watch([id]));
    }, SETTLE_MS);
    return () => clearTimeout(timer);
  });
  $effect(() => () => {
    for (const off of watching.values()) off();
    watching.clear();
  });

  /** 목록 끝이 가까워지면 더 그린다 */
  function sentinel(el: HTMLElement) {
    if (!canObserve) return;
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && (limit += PAGE), {
      root: el.closest('.main'),
      rootMargin: '100% 0px',
    });
    io.observe(el);
    return () => io.disconnect();
  }

  // ---- 동작과 초점 ----
  /** 그 줄의 단추. 없으면 다음 줄, 앞 줄, 찾기 칸 차례 */
  function nearest(id: number, order: readonly number[]): HTMLElement | null {
    const at = order.indexOf(id);
    for (const x of [...order.slice(at), ...order.slice(0, Math.max(0, at)).reverse()]) {
      const button = root?.isConnected ? root.querySelector<HTMLElement>(`[data-file="${x}"] button`) : null;
      if (button) return button;
    }
    return fallback();
  }

  function open(id: number, opener: HTMLElement) {
    const order = records.map((r) => r.id);
    files.openFile([id], { opener, returnTo: () => nearest(id, order) });
  }

  const reveal = (id: number) => show(id, api.revealLibraryFile);

  async function forget(r: LibraryRecordDto) {
    const order = records.map((x) => x.id);
    try {
      await library.forget(r);
      await tick();
      nearest(r.id, order)?.focus();
    } catch (e) {
      toasts.push(fileErrorCopy(e).title, 'danger');
    }
  }

  async function show(id: number, call: (id: number) => Promise<void>) {
    try {
      await call(id);
    } catch (e) {
      toasts.push(fileErrorCopy(e as AppError).title, 'danger');
    }
    // 그새 파일이 없어졌으면 폴더가 대신 열린다
    void library.recheck([id]);
  }
</script>

{#snippet list(items: readonly LibraryRecordDto[], label: string | undefined)}
  <Surface>
    <ul aria-label={label}>
      {#each items as r (r.id)}
        <FileRow
          record={r}
          state={library.fileState(r.id)}
          {now}
          day={!grouped}
          see={seeRow}
          onopen={(el) => open(r.id, el)}
          onreveal={() => void reveal(r.id)}
          ondragout={(picture) => show(r.id, (id) => api.dragLibraryFile(id, picture))}
          onforget={() => void forget(r)}
          onlost={() => nearest(r.id, records.map((x) => x.id))?.focus()}
        />
      {/each}
    </ul>
  </Surface>
{/snippet}

<div class="list" bind:this={root}>
  {#if grouped}
    {#each groups as g (g.key)}
      <section aria-labelledby="{uid}-{g.key}">
        <h2 id="{uid}-{g.key}">{g.name} <span class="count num">{countOf(g)}</span></h2>
        {@render list(g.shown, undefined)}
      </section>
    {/each}
  {:else}
    {@render list(records.slice(0, limit), t('files.title'))}
  {/if}
  {#if more}<div {@attach sentinel}></div>{/if}
</div>

<style>
  .list,
  .list > section {
    display: flex;
    flex-direction: column;
  }
  .list {
    gap: var(--space-20);
  }
  .list > section {
    gap: var(--space-8);
  }
  h2 {
    font-size: var(--text-title);
    line-height: var(--leading-title);
    font-weight: var(--weight-strong);
  }
  .count {
    color: var(--fg-muted);
    font-size: var(--text-caption);
    font-weight: var(--weight-regular);
  }
  ul {
    list-style: none;
  }
</style>

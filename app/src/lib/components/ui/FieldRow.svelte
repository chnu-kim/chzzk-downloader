<script lang="ts">
  // 카드 폼의 "라벨 · 값/컨트롤 · 동작" 행(docs/design/system/components.md §2.26)
  // help는 한 줄 또는 여러 줄이다(이름 칸의 '저장될 이름' 줄 + 원인별 이유 줄, DC-41-2). 줄마다 요소 하나이고 helpId는 그 id 전부다
  import type { Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';

  type Props = Omit<HTMLAttributes<HTMLDivElement>, 'children'> & {
    label: string;
    help?: string | readonly string[];
    value?: string;
    control?: Snippet<[{ labelId: string; helpId?: string }]>;
    actions?: Snippet;
  };

  let { label, help, value, control, actions, class: klass, ...rest }: Props = $props();

  const uid = $props.id();
  const labelId = `${uid}-label`;
  const lines = $derived(help == null ? [] : typeof help === 'string' ? [help] : [...help]);
  // 첫 줄 id는 예전과 같은 `-help`(한 줄일 때 바뀌지 않게), 둘째 줄부터 `-help-1`…
  const lineId = (i: number) => (i === 0 ? `${uid}-help` : `${uid}-help-${i}`);
  const helpId = $derived(lines.length ? lines.map((_, i) => lineId(i)).join(' ') : undefined);
</script>

<div {...rest} class={['fieldrow', klass]}>
  <span class="fieldrow-label" id={labelId}>{label}</span>
  <div class="fieldrow-value">
    {#if control}{@render control({ labelId, helpId })}{:else if value != null}{value}{/if}
  </div>
  {#if actions}<div class="fieldrow-actions">{@render actions()}</div>{/if}
  {#each lines as line, i (i)}<span class="fieldrow-help" id={lineId(i)}>{line}</span>{/each}
</div>

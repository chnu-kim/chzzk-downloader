<script lang="ts">
  // 파일 이름 줄(docs/design/system/patterns.md §6.6): 평소에는 다른 줄과 같고, 누르면 두 줄 칸이 열린다.
  // 앱이 붙이는 꼬리(구간 시각·번호·확장자)는 칸에 넣지 않고 따로 보인다. Enter·바깥은 저장, Esc는 되돌린다.
  import { tick } from 'svelte';
  import type { NameChange } from '../../bindings';
  import { t } from '../../copy/ko';
  import { cleanName } from '../../download/rules';
  import { BLOCK_REASON_ID } from '../../receive';
  import { modKey } from '../../stores/ui.svelte';
  import Button from '../ui/Button.svelte';
  import Icon from '../ui/Icon.svelte';
  import RowButton from '../ui/RowButton.svelte';
  import TextArea from '../ui/TextArea.svelte';
  import { isImeKey } from '../ui/focus';

  interface Props {
    /** 고친 이름 */
    value: string;
    /** 앱이 제안한 이름 */
    original: string;
    /** 저장될 이름에서 고칠 수 있는 부분과 붙는 꼬리 */
    base: string;
    tail: string;
    /** 확장자. 이름 끝에 적으면 뗀다 */
    ext: string;
    changes: readonly NameChange[];
    disabled?: boolean;
    open?: boolean;
  }
  let { value = $bindable(), original, base, tail, ext, changes, disabled = false, open = $bindable(false) }: Props = $props();

  const uid = $props.id();
  let before = '';
  /** 칸을 열 때 채운 이름 */
  let opened = $state('');
  let box: HTMLElement | null = $state(null);
  let row: HTMLButtonElement | null = $state(null);
  let area: HTMLTextAreaElement | null = $state(null);

  const empty = $derived(!value.trim());
  /** 되돌릴 것이 없다. 줄에 보이던 이름으로 열기만 한 것은 고친 것이 아니다 */
  const untouched = $derived(value === original || (value === opened && before === original));
  /** 꼬리가 길면(구간) 두 줄로 나눈다 */
  const two = $derived(tail.length > ext.length);
  const why = $derived([changes.includes('cleaned') && t('filename.reason.cleaned'), changes.includes('truncated') && t('filename.reason.truncated')].filter(Boolean).join(' '));

  async function edit() {
    before = value;
    // 앱이 바꾼 이름이면 줄에 보이던 그대로 연다
    if (changes.length > 0) value = base;
    opened = value;
    open = true;
    await tick();
    area?.focus();
    area?.setSelectionRange(area.value.length, area.value.length);
    box?.scrollIntoView?.({ block: 'nearest' });
  }

  async function shut(focus: boolean) {
    open = false;
    if (!focus) return;
    await tick();
    row?.focus();
  }

  /** 저장한다. 이름이 비었으면 칸을 남긴다 */
  export function save(focus = false): boolean {
    if (!open) return true;
    // 열어 보기만 했으면 앱이 바꾸기 전의 이름을 남긴다
    const next = value === opened ? before : cleanName(value, ext);
    value = next;
    if (!next) return false;
    void shut(focus);
    return true;
  }

  /** 고치기 전으로 되돌리고 닫는다. 열려 있었으면 참 */
  export function revert(): boolean {
    if (!open) return false;
    value = before;
    void shut(true);
    return true;
  }

  function onkeydown(e: KeyboardEvent) {
    if (isImeKey(e)) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat) revert();
    } else if (e.key === 'Enter' && !modKey(e)) {
      e.preventDefault();
      if (!e.repeat) save(true);
    }
  }

  function onfocusout(e: FocusEvent) {
    // 창 자체가 초점을 잃은 것은 그만둔 것이 아니다
    if (!document.hasFocus() || (e.relatedTarget instanceof Node && box?.contains(e.relatedTarget))) return;
    save();
  }

  function reset() {
    value = original;
    area?.focus();
  }
</script>

{#if open}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="edit" bind:this={box} {onfocusout} {onkeydown}>
    <div class="head">
      <label id={`${uid}-name`} for={`${uid}-area`}>{t('filename.label')}</label>
      <!-- 고치기 전에도 자리는 둔다: 좁은 창·큰 글자에서 단추가 두 줄이 되면 치던 칸이 밀린다(DC-41) -->
      <span class="reset" aria-hidden={untouched ? 'true' : undefined}><Button variant="ghost" size="sm" class="edge-end" onmousedown={(e) => e.preventDefault()} onclick={reset}>{t('filename.reset')}</Button></span>
    </div>
    <TextArea id={`${uid}-area`} labelledby={`${uid}-name`} rows={2} bind:value bind:el={area} aria-describedby={`${uid}-tail ${BLOCK_REASON_ID.emptyName}`} />
    <p id={`${uid}-tail`} class="note num">{t('download.nameTail', { tail })}</p>
    <p id={BLOCK_REASON_ID.emptyName} class="note" role="status">{empty ? t('filename.empty.help') : why}</p>
  </div>
{:else}
  <RowButton label={t('filename.label')} icon="pencil" aria-label={t('download.name.a11y', { name: base + tail })} title={base + tail} {disabled} bind:el={row} onclick={() => void edit()}>
    <span class="value" data-two={two ? '' : undefined}><span class="ellipsis">{base}</span><span class="tail">{tail.trim()}</span></span>
  </RowButton>
  {#if why}<p class="under">{why}</p>{/if}
{/if}

<style>
  .value {
    display: flex;
    justify-content: flex-end;
  }
  .value[data-two] {
    flex-direction: column;
    align-items: flex-end;
    padding-block: var(--space-4);
  }
  .ellipsis {
    max-width: 100%;
    min-width: 0;
  }
  .tail {
    flex: none;
    color: var(--fg-muted);
  }
  .edit {
    display: grid;
    gap: var(--space-4);
    padding: var(--space-8) var(--space-12);
    /* 단추 줄에 가려진 채 열리지 않게 */
    scroll-margin-block: var(--space-12);
  }
  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-height: var(--control-h-sm);
    color: var(--fg-muted);
  }
  .reset[aria-hidden] {
    visibility: hidden;
  }
  .note,
  .under {
    margin: 0;
    font-size: var(--text-caption);
    line-height: var(--leading-caption);
    color: var(--fg-muted);
  }
  .note:empty {
    display: none;
  }
  .under {
    padding: 0 var(--space-12) var(--space-8);
  }
</style>

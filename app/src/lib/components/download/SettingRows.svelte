<script lang="ts">
  // 설정 줄(docs/design/system/patterns.md §6.6): 화질, 저장 폴더, 시작 시점, 파일 이름. 한 면 안의 한 줄씩이다.
  import type { Snippet } from 'svelte';
  import type { QualityDto } from '../../bindings';
  import { t } from '../../copy/ko';
  import { qualityName } from '../../download/rules';
  import { sizeBaseOf } from '../../format/bytes';
  import { bestQualityIndex, qualitySize } from '../../receive';
  import { HOUR_OPTIONS, MINUTE_OPTIONS } from '../../schedule';
  import { platform } from '../../stores/platform.svelte';
  import { clipTitle } from '../ui/clipTitle';
  import RowButton from '../ui/RowButton.svelte';
  import Select from '../ui/Select.svelte';

  interface Props {
    qualities: readonly QualityDto[];
    quality: string;
    onquality: (id: string) => void;
    /** 예상 크기를 잴 길이(초) */
    secs: number | null;
    /** 지난번에 골랐지만 이 영상에는 없는 화질 */
    gone: string | null;
    folder: string;
    /** 이번 다운로드에만 쓰는 폴더 */
    once: boolean;
    onfolder: () => void;
    /** 생방송은 지금 시작할 수밖에 없다 */
    live: boolean;
    when: 'now' | 'at';
    onwhen: (when: 'now' | 'at') => void;
    hour: number;
    minute: number;
    disabled: boolean;
    /** 파일 이름 줄 */
    children: Snippet;
  }
  let {
    qualities,
    quality,
    onquality,
    secs,
    gone,
    folder,
    once,
    onfolder,
    live,
    when,
    onwhen,
    hour = $bindable(),
    minute = $bindable(),
    disabled,
    children,
  }: Props = $props();

  const best = $derived(bestQualityIndex(qualities));
  const options = $derived(
    qualities.map((q, i) => ({
      value: q.id,
      label: qualityName(q),
      note: i === best ? t('quality.best') : undefined,
      detail: qualitySize(q, secs, sizeBaseOf(platform.os)) ?? t('quality.sizeUnknown'),
    })),
  );
  const hours = HOUR_OPTIONS.map((o) => ({ value: o.value, label: t('download.when.hour', { hour: o.label }) }));
  const minutes = MINUTE_OPTIONS.map((o) => ({ value: o.value, label: t('download.when.minute', { minute: o.label }) }));
  const whenOptions = [
    { value: 'now', label: t('download.when.now') },
    { value: 'at', label: t('schedule.confirm') },
  ] as const;
</script>

<div class="settings">
  <div class="setting"><Select variant="row" label={t('quality.title')} value={quality} {options} {disabled} onchange={onquality} /></div>
  {#if gone}<p class="under" role="status">{t('download.qualityGone', { quality: gone })}</p>{/if}
  <div class="setting">
    <RowButton label={t('dialog.legacy.item.folder')} icon="folder" aria-label={t('download.folder.a11y', { path: folder })} {disabled} onclick={onfolder}>
      <!-- 끝 폴더가 보이게 앞을 줄인다 -->
      <span class="path" {@attach clipTitle}><bdi>{folder}</bdi></span>
    </RowButton>
  </div>
  {#if once}<p class="under">{t('card.askFolder.once')}</p>{/if}
  {#if !live}
    <div class="setting"><Select variant="row" label={t('download.when')} value={when} options={whenOptions} {disabled} onchange={onwhen} /></div>
    {#if when === 'at'}
      <div class="setting at" role="group" aria-label={t('download.when.at')}>
        <span class="label" aria-hidden="true">{t('download.when.at')}</span>
        <span class="clock">
          <Select label={t('schedule.hour')} bind:value={hour} options={hours} {disabled} />
          <Select label={t('schedule.minute')} bind:value={minute} options={minutes} {disabled} />
        </span>
      </div>
    {/if}
  {/if}
  <div class="setting">{@render children()}</div>
</div>

<style>
  .settings {
    flex: none;
    border-radius: var(--radius-group);
    background: var(--bg);
  }
  .setting {
    position: relative;
  }
  .setting + .setting::before,
  .under + .setting::before {
    content: '';
    position: absolute;
    inset-block-start: 0;
    inset-inline: var(--space-12);
    border-block-start: 1px solid var(--separator);
    pointer-events: none;
  }
  .under {
    margin: 0;
    padding: 0 var(--space-12) var(--space-8);
    font-size: var(--text-caption);
    line-height: var(--leading-caption);
    color: var(--fg-muted);
  }
  .path {
    display: block;
    overflow: hidden;
    direction: rtl;
    text-align: start;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .at {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4) var(--space-6);
    min-height: calc(var(--row-h) + var(--space-4));
    padding: var(--space-4) var(--space-12);
  }
  .label {
    color: var(--fg-muted);
  }
  .clock {
    display: flex;
    /* 큰 글자에서 두 칸이 한 줄에 못 서면 접는다 */
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: var(--space-6);
    /* 상자가 있는 칸이라 줄 끝의 아이콘보다 조금 나온다. 720 폭에서도 라벨과 한 줄에 선다 */
    margin-inline-end: calc(-1 * var(--space-6));
  }
  /* 낮은 창에서는 다른 줄(RowButton·Select row)과 같이 36 */
  @media (max-height: 560px) {
    .at {
      min-height: var(--row-h);
    }
  }
  @media (forced-colors: active) {
    .settings {
      outline: 1px solid CanvasText;
    }
  }
</style>

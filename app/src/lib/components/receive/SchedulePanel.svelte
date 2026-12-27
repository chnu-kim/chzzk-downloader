<script lang="ts">
  // 카드 인라인 예약 펼침(f7 DC-F7.11, patterns.md §6.5). 대화상자가 아니라 카드 안 한 행이다: 그룹 이름(C-f7-6) ·
  // 시(24)·분(00·15·30·45) 기존 Select 둘(라벨 C-f7-2) · [예약](확정, 테두리) · [접기]. 채움은 카드 바닥 줄 [받기] 하나다.
  // Tab 순서는 시 → 분 → [예약] → [접기](사양 보충 S-11). Esc는 카드가 Esc 층(ui.onEscape)으로 받아 접는다(카드를 닫지 않는다).
  // 값 변경 키는 Select의 것이다(components.md §2.5, ADR-0804).
  // 고른 시각의 다음 발생이 오늘이 아니면 그 실제 시작 예정을 행 아래 한 줄로 보인다(C-f7-15, D49 `whenText`).
  import { t } from '../../copy/ko';
  import { HOUR_OPTIONS, MINUTE_OPTIONS, nextOccurrence, startsOtherDay } from '../../schedule';
  import { clock } from '../../stores/clock.svelte';
  import { whenText } from '../../when';
  import Button from '../ui/Button.svelte';
  import FieldRow from '../ui/FieldRow.svelte';
  import Select from '../ui/Select.svelte';

  interface Props {
    hour: number;
    minute: number;
    /** 카드가 받기 요청 중이거나 묻기 창이 열려 있다(값·단추를 잠근다) */
    busy?: boolean;
    /**
     * [예약]이 이유 있는 비활성이면 그 이유 요소 id(카드 바닥 줄 이유, DC-34). 막힌 단추 모두가 같은 id를 가리킨다.
     * undefined면 막히지 않았다
     */
    blockedBy?: string;
    /** 막혔는가(이유 요소가 아직 없는 잠깐의 막힘 포함: 검사 대기) */
    blocked?: boolean;
    onconfirm: (byKey: boolean) => void;
    oncollapse: () => void;
    /** 시 칸(펼칠 때 포커스가 간다) */
    hourEl?: HTMLButtonElement | null;
    /** [예약](묻기 뒤 포커스가 돌아온다) */
    confirmEl?: HTMLButtonElement | null;
    /** 펼침 영역 id(바닥 줄 [다운로드 예약]의 aria-controls) */
    id: string;
  }

  let {
    hour = $bindable(),
    minute = $bindable(),
    busy = false,
    blockedBy,
    blocked = false,
    onconfirm,
    oncollapse,
    hourEl = $bindable(null),
    confirmEl = $bindable(null),
    id,
  }: Props = $props();

  const uid = $props.id();
  const hourLabelId = `${uid}-hour`;
  const minuteLabelId = `${uid}-minute`;
  const at = $derived(nextOccurrence(hour, minute, clock.now));
  const startsAt = $derived(startsOtherDay(at, clock.now) ? t('schedule.startsAt', { when: whenText(at, clock.now) }) : undefined);
</script>

<FieldRow {id} class="schedule" role="group" aria-label={t('schedule.group')} label={t('schedule.group')} help={startsAt}>
  {#snippet control({ helpId })}
    <span class="schedule-time">
      <!-- 칸과 단위 글자는 한 덩어리로 감긴다(단위만 다음 줄로 떨어지지 않게) -->
      <span class="pair">
        <Select labelledby={hourLabelId} options={HOUR_OPTIONS} disabled={busy} bind:value={hour} bind:el={hourEl} aria-describedby={helpId} />
        <span id={hourLabelId} class="unit">{t('schedule.hour')}</span>
      </span>
      <span class="pair">
        <Select labelledby={minuteLabelId} options={MINUTE_OPTIONS} disabled={busy} bind:value={minute} aria-describedby={helpId} />
        <span id={minuteLabelId} class="unit">{t('schedule.minute')}</span>
      </span>
    </span>
  {/snippet}
  {#snippet actions()}
    <!-- 확정은 테두리(DC-F7.11: 채움은 [받기] 하나), 카드 줄 끝 단추는 secondary sm(DC-14 14.4) -->
    <Button
      size="sm"
      aria-disabled={blocked ? 'true' : undefined}
      aria-describedby={blocked ? blockedBy : undefined}
      loading={busy}
      bind:el={confirmEl}
      onclick={(e: MouseEvent) => onconfirm(e.detail === 0)}>{t('schedule.confirm')}</Button
    >
    <Button size="sm" onclick={oncollapse}>{t('schedule.collapse')}</Button>
  {/snippet}
</FieldRow>

<style>
  .schedule-time {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--gap-sibling);
  }
  .pair {
    display: inline-flex;
    align-items: center;
    gap: var(--space-4);
    white-space: nowrap;
  }
</style>

<script lang="ts">
  // 디스플레이: 글자 크기와 테마(ADR-0813). 세그먼트 없이 RadioGroup이다(patterns.md §6.3, platform.md §11).
  // OS를 모르는 동안은 모양 행을 그리지 않는다(DC-24 24-3·DC-77: 처음 값 linux로 그렸다가 Windows·macOS에서 사라지지 않게).
  // 값을 바꾸면 `settings.patch`가 저장하고 `<html data-text-scale>`·`data-theme`은 settings store가 붙인다.
  import type { SettingsPatch, TextScale, Theme } from '../../bindings';
  import { t, type CopyKey } from '../../copy/ko';
  import { settings } from '../../stores/settings.svelte';
  import { useDelayedLoading } from '../../useDelayedLoading.svelte';
  import RadioGroup from '../ui/RadioGroup.svelte';
  import SettingsRow from '../ui/SettingsRow.svelte';
  import Skeleton from '../ui/Skeleton.svelte';
  import SaveFailedNotice from './SaveFailedNotice.svelte';
  import SettingsSection from './SettingsSection.svelte';

  /** 즉시 저장(행 이름 + 패치). 설정 파일을 못 쓴 실패는 그 행 아래 Notice(DC-87 87-2) */
  let { save, busy = false }: { save: (row: string, p: SettingsPatch) => Promise<void>; busy?: boolean } = $props();

  // 값 → copy 키는 리터럴 표로 고른다(키를 조립하지 않는다)
  const TEXT_SCALE_LABEL = {
    default: 'settings.textScale.default',
    large: 'settings.textScale.large',
    'x-large': 'settings.textScale.xLarge',
  } as const satisfies Record<TextScale, CopyKey>;
  const THEME_LABEL = {
    system: 'settings.theme.system',
    light: 'settings.theme.light',
    dark: 'settings.theme.dark',
  } as const satisfies Record<Theme, CopyKey>;

  const textScaleOptions = (Object.keys(TEXT_SCALE_LABEL) as TextScale[]).map((v) => ({
    id: `text-scale-${v}`,
    value: v,
    label: t(TEXT_SCALE_LABEL[v]),
  }));
  const themeOptions = (Object.keys(THEME_LABEL) as Theme[]).map((v) => ({
    id: `theme-${v}`,
    value: v,
    label: t(THEME_LABEL[v]),
  }));

  // 두 줄의 점을 위아래로 맞춘다
  const textScaleLabels = textScaleOptions.map((o) => o.label);
  const themeLabels = themeOptions.map((o) => o.label);

  const dto = $derived(settings.dto);
  // 읽기가 실패해 끝났으면 자리 표시를 그리지 않는다(M4 리뷰 D5, SettingsView와 같은 조건)
  const loading = useDelayedLoading(() => !settings.dto && !settings.loadFailed);
</script>

<SettingsSection title={t('settings.view')} {busy}>
  {#key settings.revision}
    <SettingsRow data-save-row="textScale" label={t('settings.textScale')}>
      {#snippet control({ labelId })}
        {#if dto}
          <RadioGroup
            variant="inline"
            name="text-scale"
            labelledby={labelId}
            value={dto.textScale}
            options={textScaleOptions}
            alongside={themeLabels}
            onchange={(v) => void save('textScale', { textScale: v })}
          />
        {:else if loading.visible}
          <!-- 자리 표시 = 불러온 뒤 선택지 묶음의 자리·크기(DC-24 24-2): 같은 묶음을 보이지 않게 그려 잰다 -->
          <Skeleton variant="control">
            {#snippet ghost()}<RadioGroup variant="inline" name="text-scale-pending" label={t('settings.textScale')} value={'default' as TextScale} options={textScaleOptions} alongside={themeLabels} disabled />{/snippet}
          </Skeleton>
        {/if}
      {/snippet}
    </SettingsRow>
    <SaveFailedNotice row="textScale" />
    <SettingsRow data-save-row="theme" label={t('settings.theme')}>
      {#snippet control({ labelId })}
        {#if dto}
          <RadioGroup
            variant="inline"
            name="theme"
            labelledby={labelId}
            value={dto.theme}
            options={themeOptions}
            alongside={textScaleLabels}
            onchange={(v) => void save('theme', { theme: v })}
          />
        {:else if loading.visible}
          <Skeleton variant="control">
            {#snippet ghost()}<RadioGroup variant="inline" name="theme-pending" label={t('settings.theme')} value={'system' as Theme} options={themeOptions} alongside={textScaleLabels} disabled />{/snippet}
          </Skeleton>
        {/if}
      {/snippet}
    </SettingsRow>
    <SaveFailedNotice row="theme" />
  {/key}
</SettingsSection>

<svelte:options runes />

<script lang="ts">
  // 생방송 탭(ADR-0810): 지금 방송 줄의 열두 상태와 녹화한 방송 카드 여섯
  import LiveNow from '../../lib/components/live/LiveNow.svelte';
  import Button from '../../lib/components/ui/Button.svelte';
  import VideoCard, { type CardNote } from '../../lib/components/ui/VideoCard.svelte';
  import { t } from '../../lib/copy/ko';
  import { CARDS, TITLE, thumbArt } from '../fixtures';
  import { NOW_VIEWS, RECORDED } from '../liveFixtures';
  import Row from '../Row.svelte';
  import Section from '../Section.svelte';

  const noop = () => {};
  const meta = t('meta.liveDate', { date: RECORDED.date });
  const action = { label: CARDS.folder, icon: 'folder' as const, onclick: noop };
  const art = (i: number) => ({ src: thumbArt(i), kind: 'video' as const, duration: RECORDED.duration });
  const plain = (text: string): CardNote[] => [{ text, tone: 'plain' }];
  const warning = (text: string, onclick?: () => void): CardNote[] => [{ text, tone: 'warning', icon: 'triangle-alert', onclick }];
</script>

<Section name="live" heading={TITLE.live}>
  {#each NOW_VIEWS as { kind, view } (kind)}
    <Row label={kind} stack><LiveNow {view} onaction={noop} /></Row>
  {/each}
  <div class="card-grid">
    <VideoCard title={RECORDED.titles[0]} {meta} thumb={art(0)} {action} />
    <VideoCard title={RECORDED.titles[1]} {meta} thumb={art(1)} notes={plain(RECORDED.note)} {action} />
    <VideoCard title={RECORDED.titles[2]} {meta} thumb={{ src: thumbArt(2), kind: 'video' }} badge={{ tone: 'problem', icon: 'circle-x', label: t('job.live.interrupted') }} notes={plain(t('live.recorded.size', { size: RECORDED.size }))}>
      <Button size="sm">{t('action.stopRecording')}</Button>
    </VideoCard>
    <VideoCard title={RECORDED.titles[3]} {meta} thumb={{ src: null, kind: 'video' }} badge={{ tone: 'active', icon: 'clock', label: t('job.status.queued') }} />
    <VideoCard title={RECORDED.titles[4]} {meta} thumb={art(3)} notes={warning(t('file.notFound'), noop)} />
    <VideoCard title={RECORDED.titles[5]} {meta} thumb={art(4)} notes={warning(t('file.drive', { drive: RECORDED.drive }))} />
  </div>
</Section>

<script lang="ts">
  // 녹화한 방송 카드 하나(ADR-0810). 기록이면 눌러서 폴더를 열고, 끊긴 녹화(작업)면 [녹화 마치기]가 있다.
  // 마무리가 끝나 작업이 기록으로 바뀌어도 같은 카드다: 초점이 그대로 남는다.
  import * as api from '../../api';
  import type { AppError } from '../../bindings';
  import { errorCopy } from '../../copy/errors';
  import { t } from '../../copy/ko';
  import { formatFileSize, sizeBaseOf } from '../../format/bytes';
  import { formatShortDate, parseKstDay, wallOf } from '../../format/date';
  import { formatClock, formatClockLong } from '../../format/duration';
  import { cardNote, type RecordedCard } from '../../live/recorded';
  import { revealLabel } from '../../platform';
  import { channels } from '../../stores/channels.svelte';
  import { clock } from '../../stores/clock.svelte';
  import { files } from '../../stores/files.svelte';
  import { jobs } from '../../stores/jobs.svelte';
  import { library } from '../../stores/library.svelte';
  import { platform } from '../../stores/platform.svelte';
  import { settings } from '../../stores/settings.svelte';
  import { toasts } from '../../stores/toast.svelte';
  import Button from '../ui/Button.svelte';
  import VideoCard, { type CardNote, type VideoCardProps } from '../ui/VideoCard.svelte';

  interface Props {
    id: string;
    card: RecordedCard;
    /** 이 채널의 녹화 전부(같은 방송의 몇 번째인지 센다) */
    siblings: readonly RecordedCard[];
    highlighted?: boolean;
  }
  let { id, card, siblings, highlighted = false }: Props = $props();

  const finishId = $derived(`${id}-finish`);
  const file = $derived(card.record ? library.fileState(card.record.id) : null);
  const lost = $derived(file === 'missing' || file === 'different');
  /** 끊긴 녹화가 어디에 있나: 멈춤, 마무리 차례를 기다림, 마무리하는 중 */
  const stage = $derived(!card.job ? null : card.job.status === 'queued' ? 'queued' : ['interrupted', 'paused', 'failed'].includes(card.job.status) ? 'stopped' : 'finishing');

  const date = $derived.by(() => {
    const now = clock.now / 1000;
    const aired = parseKstDay((card.record ?? card.job).broadcastAt);
    if (aired) return t('meta.liveDate', { date: formatShortDate(aired, wallOf(now, 540)) });
    const at = card.record ? card.record.finishedAt : (card.job.stoppedAt ?? card.job.createdAt);
    const local = (secs: number) => wallOf(secs, -new Date(secs * 1000).getTimezoneOffset());
    return t('files.day.recorded', { day: formatShortDate(local(at), local(now)) });
  });

  const thumb = $derived.by((): VideoCardProps['thumb'] => {
    if (!card.record) return { src: card.job.thumb, kind: 'video' };
    const { thumb: src, linkedVideo, durationSecs } = card.record;
    const fallback = linkedVideo === null ? null : (channels.videos?.videos.find((v) => v.videoNo === linkedVideo)?.thumbnail ?? null);
    // 파일에서 뽑은 장면(`/f/`)보다 치지직의 그림이 먼저다
    const order = fallback && src?.includes('/f/') ? { src: fallback, fallback: src } : { src, fallback };
    return { ...order, kind: 'video', ...(durationSecs === null ? {} : { duration: formatClock(durationSecs), spoken: formatClockLong(durationSecs) }) };
  });

  const badge = $derived.by((): VideoCardProps['badge'] => {
    if (stage === 'stopped') return { tone: 'problem', icon: 'circle-x', label: t('job.live.interrupted') };
    if (stage === 'queued') return { tone: 'active', icon: 'clock', label: t('job.status.queued') };
    return stage === 'finishing' ? { tone: 'active', icon: 'video', label: t('job.live.stopping') } : undefined;
  });

  const notes = $derived.by((): CardNote[] => {
    const size = stage === 'stopped' ? t('live.recorded.size', { size: formatFileSize(card.job?.partialBytes ?? 0, sizeBaseOf(platform.os)) }) : '';
    const note = cardNote(card, siblings, size);
    if (card.record) {
      const { id: rec, drive } = card.record;
      if (lost) return [{ text: t(file === 'different' ? 'file.different' : 'file.notFound'), tone: 'warning', icon: 'triangle-alert', hint: `${t('file.pick')}, ${card.title}`, onclick: () => pickFile(rec) }];
      if (file === 'driveMissing') return [{ text: t('file.drive', { drive: drive ?? '' }), tone: 'plain' }];
      return note ? [{ text: note, tone: 'plain' }] : [];
    }
    if (stage === 'stopped' && card.job.status === 'failed' && card.job.error) {
      return [{ text: failedTitle(card.job.error), tone: 'warning', icon: 'triangle-alert' }];
    }
    return note ? [{ text: note, tone: 'plain' }] : [];
  });

  const failedTitle = (e: AppError) =>
    errorCopy(e, { place: 'job', keptRecording: true, cookiesEnabled: settings.cookiesEnabled, naverCookiesSaved: settings.naverCookiesSaved }).title;

  const action = $derived.by((): VideoCardProps['action'] => {
    const rec = card.record;
    if (!rec || lost || file === 'driveMissing') return undefined;
    return { label: revealLabel(platform.os), icon: 'folder', onclick: () => void reveal(rec.id) };
  });

  const article = () => document.getElementById(id);

  async function reveal(rec: number) {
    try {
      await api.revealLibraryFile(rec);
    } catch (e) {
      const error = e as AppError;
      // 그사이 파일이 없어졌다: 다시 확인하면 카드가 스스로 말한다
      if (error.code === 'fileMissing') void library.recheck([rec]);
      else toasts.push(errorCopy(error, { place: 'other' }).title, 'danger');
    }
  }

  function pickFile(rec: number) {
    files.openFile([rec], { opener: article()?.querySelector<HTMLElement>('.note-button') ?? undefined, returnTo: article });
  }

  /** 누르면 단추가 사라진다: 초점을 카드에 먼저 둔다 */
  function finish(job: number) {
    article()?.focus();
    void jobs.act(job, 'finishRecording');
  }
</script>

{#snippet finishButton()}
  <Button id={finishId} size="sm" aria-labelledby="{finishId} {id}-title" onclick={() => card.job && finish(card.job.id)}>{t('action.stopRecording')}</Button>
{/snippet}

<VideoCard {id} title={card.title} meta={date} {thumb} {badge} {notes} {action} {highlighted} status={file ?? stage ?? undefined} children={stage === 'stopped' ? finishButton : undefined} />

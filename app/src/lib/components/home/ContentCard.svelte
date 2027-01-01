<script lang="ts">
  // 영상·클립 카드 한 장(계약 30 가-7·가-8): 카드 계산 결과를 공용 카드의 글과 단추로 옮긴다.
  import { onMount, tick } from 'svelte';
  import * as api from '../../api';
  import type { AppError } from '../../bindings';
  import { errorCopy } from '../../copy/errors';
  import { t, type CopyKey } from '../../copy/ko';
  import { formatShortDate, wallOf } from '../../format/date';
  import { cleanDisplayText } from '../../format/display';
  import { formatClock, formatClockLong } from '../../format/duration';
  import { type Card, cardAction, cardFolder, cardNotes, type Note } from '../../home/cards';
  import type { Visible } from '../../home/visible';
  import { barView, statusWord } from '../../jobs';
  import { revealLabel } from '../../platform';
  import { clock } from '../../stores/clock.svelte';
  import { download } from '../../stores/download.svelte';
  import { files } from '../../stores/files.svelte';
  import { jobs } from '../../stores/jobs.svelte';
  import { library } from '../../stores/library.svelte';
  import { live } from '../../stores/live.svelte';
  import { platform } from '../../stores/platform.svelte';
  import { toasts } from '../../stores/toast.svelte';
  import { localOffsetMin } from '../../when';
  import VideoCard, { type CardNote, type VideoCardProps } from '../ui/VideoCard.svelte';

  interface Props {
    card: Card;
    /** 격자의 관찰자: 보이는 카드의 파일만 확인한다 */
    visible: Visible;
  }
  let { card, visible }: Props = $props();

  const KIND: Record<Card['kind'], CopyKey> = { replay: 'kind.replay', upload: 'kind.upload', clip: 'kind.clip' };

  const id = $derived(`card-${card.key}`);
  const kind = $derived(t(KIND[card.kind]));
  const title = $derived(cleanDisplayText(card.title) || kind);
  const meta = $derived(card.date ? t('home.meta', { kind, date: formatShortDate(card.date, wallOf(clock.now / 1000, localOffsetMin())) }) : kind);

  const job = $derived(card.job ? jobs.state.jobs.get(card.job.id) : undefined);
  const jobProgress = $derived(job ? jobs.state.progress.get(job.id) : undefined);
  const bar = $derived(job ? barView(job, jobProgress, jobs.state.percent.get(job.id) ?? 0) : null);

  const downloading = t('job.phase.downloading');
  const FULL = { tone: 'done', icon: 'check', label: t('home.filter.full') } as const;
  const PART = { tone: 'part', icon: 'scissors', label: t('home.filter.part') } as const;
  const badge = $derived.by((): VideoCardProps['badge'] => {
    if (job) {
      switch (job.status) {
        case 'running':
          return bar?.percent != null && jobProgress?.phase === 'downloading'
            ? { tone: 'active', icon: 'download', label: bar.percent, lead: downloading }
            : { tone: 'active', icon: 'download', label: statusWord(job, jobProgress) };
        case 'queued':
          return { tone: 'active', icon: 'clock', label: t('job.status.queued') };
        case 'completed':
          // 막 끝났고 기록은 곧 온다. 받은 카드와 같은 배지를 미리 단다
          return card.kind !== 'clip' && (job.range || job.audioOnly) ? PART : FULL;
        case 'failed':
          return { tone: 'problem', icon: 'circle-x', label: t('card.failed') };
        default:
          return { tone: 'active', icon: 'pause', label: bar?.percent != null ? t('card.paused', { percent: bar.percent }) : t('job.status.paused') };
      }
    }
    return card.status === 'full' ? FULL : card.status === 'part' ? PART : undefined;
  });
  // 멈춘 까닭은 목록에 있다: 실패한 카드는 배지만 둔다
  const progress = $derived(bar?.value != null && job?.status !== 'failed' ? { value: bar.value, state: bar.state } : undefined);

  const fileState = (n: number) => library.fileState(n);
  const does = $derived(cardAction(card, fileState));
  const folderDoes = $derived(cardFolder(card, fileState));
  const ids = $derived(card.records.map((r) => r.id));

  let li: HTMLLIElement | undefined;
  /** 글을 끌어 고르다 카드 위에서 뗐다: 누른 것이 아니다. 뒤따르는 click까지만 참이다 */
  let selecting = false;
  onMount(() => {
    const up = () => {
      const s = window.getSelection();
      selecting = !!s && !s.isCollapsed && s.containsNode(li!, true);
      setTimeout(() => (selecting = false));
    };
    const el = li!;
    el.addEventListener('pointerup', up);
    return () => el.removeEventListener('pointerup', up);
  });

  const titleButton = () => document.getElementById(id)?.querySelector<HTMLElement>('[data-card-title]') ?? null;

  function openFiles() {
    const active = document.activeElement as HTMLElement | null;
    const opener = (active && li?.contains(active) ? active : titleButton()) ?? undefined;
    const lost = (n: number) => ['missing', 'different'].includes(fileState(n) ?? '');
    files.openFile([...ids.filter(lost), ...ids.filter((n) => !lost(n))], { opener, returnTo: titleButton });
  }

  async function openFolder() {
    try {
      await api.revealLibraryFile(ids[0]);
    } catch (e) {
      toasts.push(errorCopy(e as AppError, { place: 'other' }).title, 'danger');
      void library.recheck(ids);
    }
  }

  function act() {
    if (selecting) return;
    if (does === 'job') jobs.reveal(card.job!.id);
    else if (does === 'folder') void openFolder();
    else if (does === 'files') openFiles();
    else download.openCard(card.ref, titleButton()!);
  }

  const action = $derived.by((): VideoCardProps['action'] => {
    switch (does) {
      case 'job':
        return { label: t('card.open.job'), icon: 'chevron-up', onclick: act };
      case 'folder':
        return { label: revealLabel(platform.os), icon: 'folder', onclick: act };
      case 'files':
        return { label: t('card.files'), icon: 'folder', onclick: act };
      default:
        return { label: t('card.open.download'), icon: 'download', onclick: act };
    }
  });

  const folder = $derived.by((): VideoCardProps['folder'] => {
    if (!folderDoes) return undefined;
    const label = folderDoes === 'folder' ? revealLabel(platform.os) : t('card.files');
    return { label, name: t('a11y.cardAction', { title, action: label }), onclick: folderDoes === 'folder' ? () => void openFolder() : openFiles };
  });

  const pick = t('file.pick');
  const lost = (text: string): CardNote => ({ text, tone: 'warning', icon: 'triangle-alert', hint: pick, onclick: openFiles });
  function noteOf(n: Note): CardNote {
    // 전체를 받은 카드의 수는 알림이 아니라 덧붙인 글이다: 파일은 폴더 단추가 연다
    const open = card.status === 'part' ? { tone: 'neutral' as const, onclick: openFiles } : { tone: 'plain' as const };
    switch (n.kind) {
      case 'notFound':
        return lost(t('file.notFound'));
      case 'different':
        return lost(t('file.different'));
      case 'someMissing':
        return lost(t('card.note.someMissing', { n: n.total, m: n.missing }));
      case 'drive':
        return { text: t('file.drive', { drive: n.drive }), tone: 'plain' };
      case 'ranges':
        return { text: t('card.note.ranges', { n: n.count }), ...open };
      case 'files':
        return { text: t('card.note.files', { n: n.count }), ...open };
      case 'gone':
        return { text: t('card.note.gone'), tone: 'plain' };
      case 'recorded': {
        const { ref } = card;
        return { text: t('card.note.recorded'), tone: 'neutral', onclick: ref.kind === 'video' ? () => live.reveal(ref.videoNo) : undefined };
      }
    }
  }
  const notes = $derived(cardNotes(card, fileState).map(noteOf));

  // 누른 폴더 단추나 줄이 사라지면(파일이 없어졌다) 초점은 그 카드의 제목으로. 카드째 사라진 것은 화면이 옮긴다
  $effect.pre(() => {
    void [folder, notes];
    const el = document.activeElement;
    if (!el || !li?.contains(el)) return;
    void tick().then(() => {
      if (!el.isConnected && li?.isConnected && document.activeElement === document.body) titleButton()?.focus();
    });
  });

  // 카드가 다시 계산돼도 기록이 그대로면 다시 확인하지 않는다
  const watching = $derived(ids.join());
  function watchFiles(el: HTMLElement) {
    if (!watching) return;
    const now = watching.split(',').map(Number);
    return visible.watch(el, () => library.watch(now));
  }
</script>

<li bind:this={li} {@attach watchFiles}>
  <VideoCard
    {id}
    {title}
    {meta}
    thumb={{
      src: card.thumb,
      fallback: card.savedThumb,
      kind: 'image',
      duration: card.durationSecs === null ? undefined : formatClock(card.durationSecs),
      spoken: card.durationSecs === null ? undefined : formatClockLong(card.durationSecs),
    }}
    {badge}
    {progress}
    {notes}
    {action}
    {folder}
    guide={does === 'download' ? 'card' : undefined}
    status={card.status}
  />
</li>

<style>
  li {
    min-width: 0;
  }
</style>

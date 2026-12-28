// 화면 테스트용 DTO.
import type { LibraryRecordDto, OutputCheck, QualityDto, ResolvedDto, SettingsDto } from '../lib/bindings';

export function quality(over: Partial<QualityDto> = {}): QualityDto {
  return {
    id: 'q1080',
    label: '1080p',
    resolution: 1080,
    width: 1920,
    height: 1080,
    bandwidth: 8_000_000,
    frameRate: '60.0',
    audioOnly: false,
    ...over,
  };
}

/** 오디오만 받기 행(일반 VOD에 서버 오디오 트랙이 있을 때만 맨 끝에 온다, 셸 `QualityDto`와 같은 모양) */
export function audioQuality(over: Partial<QualityDto> = {}): QualityDto {
  return quality({
    id: 'audio',
    label: 'audio',
    resolution: null,
    width: null,
    height: null,
    bandwidth: 128_000,
    frameRate: null,
    audioOnly: true,
    ...over,
  });
}

export function resolved(over: Partial<ResolvedDto> = {}): ResolvedDto {
  return {
    url: 'https://chzzk.naver.com/video/1234567',
    content: { kind: 'video', videoNo: 1234567 },
    meta: {
      kind: 'video',
      title: '금요 노가리 방송 - 신작 게임 해보기',
      channelName: '채널이름',
      channelId: 'ch1',
      liveOpenDate: '2026-10-03 21:00:00',
      publishDate: '2026-10-04 01:00:00',
      adult: false,
      durationSecs: 11565,
    },
    playbackKind: 'liveRewindHls',
    qualities: [
      quality(),
      quality({ id: 'q720', label: '720p', resolution: 720, bandwidth: 4_000_000 }),
      quality({ id: 'q480', label: '480p', resolution: 480, bandwidth: null, frameRate: '30' }),
    ],
    defaultQualityIndex: 0,
    suggestedFileName: '[251003] 채널이름 - 금요 노가리 방송',
    ownership: 'unchecked',
    thumb: null,
    ...over,
  };
}

/** 일반 VOD(progressive) 카드: 비디오 화질 둘 + 맨 끝 "오디오만" 행 */
export function vodResolved(over: Partial<ResolvedDto> = {}): ResolvedDto {
  return resolved({
    playbackKind: 'progressive',
    qualities: [
      quality(),
      quality({ id: 'q720', label: '720p', resolution: 720, width: 1280, height: 720, bandwidth: 4_000_000 }),
      audioQuality(),
    ],
    ...over,
  });
}

/** 진행 중인 생방송 카드: 길이를 모르고(durationSecs 없음) 화질 크기 예상이 없다. 합성 채널 ID */
export function liveResolved(over: Partial<ResolvedDto> = {}): ResolvedDto {
  const channelId = '000000000000000000000000000000e5';
  return resolved({
    url: `https://chzzk.naver.com/live/${channelId}`,
    content: { kind: 'live', channelId },
    meta: {
      kind: 'live',
      title: '오늘 저녁 생방송',
      channelName: '채널이름',
      channelId,
      liveOpenDate: '2026-10-16 21:00:00',
      publishDate: null,
      adult: false,
      durationSecs: null,
    },
    playbackKind: 'live',
    suggestedFileName: '[생방송 261016-2100] 채널이름 - 오늘 저녁 생방송',
    ...over,
  });
}

/** 설정 기본값. 처음 안내는 끝난 것으로 둔다(안내 카드가 다른 화면을 덮지 않게) */
export function settingsDto(over: Partial<SettingsDto> = {}): SettingsDto {
  return {
    downloadFolder: null,
    effectiveDownloadFolder: '/Movies/VOD Clip Downloader',
    useNaverCookies: false,
    naverCookiesSaved: false,
    lastQualityLabel: null,
    lastUrl: null,
    recentVods: [],
    segmentConcurrency: 4,
    maxParallelDownloads: 2,
    autoResumeInterrupted: false,
    importedFrom: null,
    textScale: 'default',
    theme: 'system',
    keepAwake: true,
    embedMetadata: true,
    saveChat: false,
    chatSubtitle: 'ass',
    fileNameTemplate: null,
    totalRateLimit: null,
    jobRateLimit: null,
    notifyCompleted: true,
    notifyProblems: true,
    askDownloadFolder: false,
    lastAskFolder: null,
    rateWindow: { enabled: false, start: 480, end: 1200, totalRateLimit: null },
    guide: 'done',
    guideTipSeen: true,
    ...over,
  };
}

/** 받은 기록 하나: 영상 전체를 다운로드한 파일. 영상 번호와 작업 번호는 기록 번호와 같다 */
export function libraryRecord(id: number, over: Partial<LibraryRecordDto> = {}): LibraryRecordDto {
  return {
    id,
    jobId: id,
    content: { kind: 'video', videoNo: id },
    channelId: null,
    channelName: '채널이름',
    title: `영상 ${id}`,
    origin: 'downloaded',
    playbackKind: 'progressive',
    qualityLabel: '1080p',
    audioOnly: false,
    range: null,
    rangeUnknown: false,
    output: `/v/${id}.mp4`,
    drive: null,
    bytes: 1_073_741_824,
    finishedAt: 1_767_322_800 + id,
    broadcastAt: null,
    publishedAt: null,
    durationSecs: 3600,
    live: null,
    replaced: false,
    thumb: null,
    linkedVideo: null,
    ...over,
  };
}

export function check(over: Partial<OutputCheck> = {}): OutputCheck {
  return {
    fileName: '[251003] 채널이름 - 금요 노가리 방송',
    path: '/Movies/VOD Clip Downloader/[251003] 채널이름 - 금요 노가리 방송.mp4',
    nameChanges: [],
    exists: false,
    freeFileName: null,
    partial: null,
    duplicateJobId: null,
    conflictNames: [],
    ...over,
  };
}

/**
 * 영상 카드의 최악 조합(patterns.md §15, governance §2.6): 두 줄로 접히는 긴 제목 + 화질 5 + (시나리오 `outputs`로) 같은 이름 경고.
 * 화면 갤러리(e2e screens/shots)가 쓴다. 실제 채널·영상 값이 아닌 합성 데이터다.
 */
export const WORST_TITLE = '금요 저녁 방송 - 신작 게임 첫 플레이 전체 다시보기 모음 오프닝부터 엔딩까지 쉬지 않고 달린 날의 기록 (2부)';

export function worstCaseResolved(over: Partial<ResolvedDto> = {}): ResolvedDto {
  const base = resolved();
  return resolved({
    meta: { ...base.meta, title: WORST_TITLE },
    suggestedFileName: '[251003] 채널이름 - 금요 저녁 방송 - 신작 게임 첫 플레이 전체 다시보기 모음',
    qualities: [
      quality(),
      quality({ id: 'q720', label: '720p', resolution: 720, width: 1280, height: 720, bandwidth: 4_000_000 }),
      quality({ id: 'q480', label: '480p', resolution: 480, width: 854, height: 480, bandwidth: 2_000_000, frameRate: '30' }),
      quality({ id: 'q360', label: '360p', resolution: 360, width: 640, height: 360, bandwidth: 1_000_000, frameRate: '30' }),
      quality({ id: 'q144', label: '144p', resolution: 144, width: 256, height: 144, bandwidth: null, frameRate: '30' }),
    ],
    ...over,
  });
}

// 채널 목록 테스트용 DTO. 실제 채널·영상 값이 아닌 합성 데이터다.
import type { ChannelClipDto, ChannelClipsDto, ChannelVideoDto, ChannelVideosDto, MyChannelDto } from '../lib/bindings';
import { MY_CHANNEL_ID, OTHER_CHANNEL_ID } from './jobFixtures';

export const MINE: MyChannelDto = { channelId: MY_CHANNEL_ID, channelName: '내 채널', own: true, photo: null };
export const THEIRS: MyChannelDto = { channelId: OTHER_CHANNEL_ID, channelName: '맡은 채널', own: false, photo: null };

/** 번호가 클수록 나중에 올린 영상이다 */
export function channelVideo(videoNo: number, over: Partial<ChannelVideoDto> = {}): ChannelVideoDto {
  return {
    videoNo,
    title: `영상 ${videoNo}`,
    replay: true,
    publishedMs: Date.UTC(2026, 0, 1, videoNo),
    publishDate: null,
    durationSecs: 11_265,
    adult: false,
    thumbnail: null,
    ...over,
  };
}

export function channelVideos(nos: number[], over: Partial<ChannelVideosDto> = {}): ChannelVideosDto {
  return { channelId: MY_CHANNEL_ID, videos: nos.map((n) => channelVideo(n)), truncated: false, fetchedAt: 1_900_000_000, error: null, ...over };
}

export function channelClip(clipId: string, over: Partial<ChannelClipDto> = {}): ChannelClipDto {
  return { clipId, title: `클립 ${clipId}`, createdDate: '2026-01-02 12:00:00', durationSecs: 30, adult: false, thumbnail: null, ...over };
}

export function channelClips(ids: string[], over: Partial<ChannelClipsDto> = {}): ChannelClipsDto {
  return { channelId: MY_CHANNEL_ID, clips: ids.map((id) => channelClip(id)), nextCursor: null, truncated: false, fetchedAt: 1_900_000_000, error: null, ...over };
}

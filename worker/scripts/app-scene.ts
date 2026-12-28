// 웹 그림(app-shots.spec.ts)과 짧은 영상(app-flow.spec.ts)이 함께 쓰는 합성 채널. 실제 채널·영상 값이 아니다.
// 영상 그림은 앱의 처음 안내가 쓰는 직접 그린 그림(app/src/lib/guide/scenes)이다.
import { readFileSync } from 'node:fs';
import { resolved } from '../../app/src/test/fixtures';
import { channelClips, channelVideo, channelVideos } from '../../app/src/test/channelFixtures';
import { MY_CHANNEL_ID, OTHER_CHANNEL_ID, signedInAs } from '../../app/src/test/jobFixtures';
import type { Scenario } from '../../app/e2e/mock/backend';

/** 모든 그림의 예시 채널 이름(그림끼리 같은 이름이고 채우지 않은 자리표시처럼 보이지 않는다) */
export const CHANNEL = '예시 채널';
export const CHANNEL_ID = MY_CHANNEL_ID;
/** 계정 메뉴에서 고를 수 있는 다른 채널(app/e2e/screens-data.ts와 같은 이름) */
export const OTHER = { channelId: OTHER_CHANNEL_ID, channelName: '맡은 채널' };

export const TITLES = {
  a: '금요 저녁 방송 - 신작 게임 첫 플레이 (1부)',
  b: '주말 합동 방송 다시보기',
  c: '새벽 노래 방송 하이라이트',
  d: '목요 토크 방송 다시보기',
  f: '퍼즐 천 조각 맞추기',
  g: '모닥불 옆에서 책 읽기',
} as const;

const scene = (n: number) => `data:image/svg+xml,${encodeURIComponent(readFileSync(new URL(`../../app/src/lib/guide/scenes/${n}.svg`, import.meta.url), 'utf8'))}`;

/** 최근 영상부터. day는 마지막 영상(a)의 방송일에서 거꾸로 센 날수다. a의 길이는 resolved()의 길이(3:12:45)와 같다 */
const LIST = [
  { no: 6, title: TITLES.a, day: 0, secs: 11_565 },
  { no: 5, title: TITLES.d, day: 1, secs: 8_040 },
  { no: 4, title: TITLES.b, day: 6, secs: 14_520 },
  { no: 3, title: TITLES.c, day: 8, secs: 5_410 },
  { no: 2, title: TITLES.f, day: 10, secs: 9_875 },
  { no: 1, title: TITLES.g, day: 13, secs: 6_300 },
];
export const thumbOf = (videoNo: number): string => scene(7 - videoNo);
export const urlOf = (videoNo: number): string => `https://chzzk.naver.com/video/${videoNo}`;

/** 영상 여섯이 있는 내 채널. `last`는 첫 영상(a)을 방송한 날(YYYY-MM-DD) */
export function channelScene(last: string): Pick<Scenario, 'auth' | 'channels' | 'resolve'> {
  const dayOf = (back: number) => new Date(Date.parse(`${last}T00:00:00Z`) - back * 86_400_000).toISOString().slice(0, 10);
  const videos = LIST.map((v) =>
    channelVideo(v.no, { title: v.title, publishDate: `${dayOf(v.day)} 23:50:00`, publishedMs: Date.parse(`${dayOf(v.day)}T23:50:00+09:00`), durationSecs: v.secs, thumbnail: thumbOf(v.no) }),
  );
  const base = resolved();
  const a = resolved({
    url: urlOf(6),
    content: { kind: 'video', videoNo: 6 },
    ownership: 'own',
    thumb: thumbOf(6),
    meta: { ...base.meta, channelName: CHANNEL, channelId: CHANNEL_ID, title: TITLES.a, liveOpenDate: `${last} 20:37:00`, publishDate: `${last} 23:50:00` },
    // 480p에도 예상 크기가 보이게 비트레이트를 준다(문서: 길이를 알면 화질마다 예상 크기)
    qualities: base.qualities.map((q) => (q.bandwidth === null ? { ...q, bandwidth: 1_500_000 } : q)),
    // 기본 규칙({prefix} {channel} - {title})대로 만든 전체 제목
    suggestedFileName: `[${last.slice(2).replaceAll('-', '')}] ${CHANNEL} - ${TITLES.a}`,
  });
  return {
    auth: { ...signedInAs(CHANNEL_ID, CHANNEL), delegatedChannels: [OTHER] },
    channels: { [CHANNEL_ID]: { videos: channelVideos([], { videos }), clips: [{ clips: channelClips(['a', 'b', 'c']).clips }] } },
    resolve: { [a.url]: a },
  };
}

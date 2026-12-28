#!/usr/bin/env node
// 네이티브 E2E의 가짜 치지직 서버(docs/design/cicd.md §6 "네이티브 E2E"). `testdata/`의 합성 fixture만 서빙한다:
// 빠른 다시보기(HLS) 영상 하나(`testdata/hls/`)의 info → master → media(앞 두 조각 + ENDLIST) → init·조각 둘.
// 같은 info에서 영상 번호·채널만 바꾼 "남의 영상" 하나(OTHER_URL, 본인 영상 검사 A5)와 "맡은 채널 영상" 하나(DELEGATED_URL,
// 편집자 위임 ①: Worker 스텁의 delegatedChannels에 그 채널을 넣으면 받을 수 있다)도 준다.
// 채널 홈이 부르는 목록도 준다: 본인·맡은 채널의 영상 하나씩, 클립 없음, 방송 중 아님.
// `--features e2e` 앱이 `CHZZK_E2E_API_BASE`로 이 서버를 API·vodplay 기본 주소로 쓴다. 네트워크는 루프백뿐이다.
//
// 같은 모듈의 `startWorker()`는 로그인 Worker 스텁이다(별도 리스너, `CHZZK_E2E_WORKER_BASE`). worker/src 계약과 같은 모양의
// /auth/start·login(303 루프백)·redeem·refresh·logout, /api/me, /update/:current만 답한다. 시각은 모두 실행 시각 기준이다.
//
//   node scripts/ci/e2e-fixture-server.mjs [--port N]   # 직접 띄워 보기(주소를 출력하고 Ctrl+C까지 돈다)
//
// 앱은 기본으로 받은 mp4에 제목·채널·날짜·원본 주소와 표지를 넣는다(mp4-metadata.md). 표지 썸네일은 `/thumb/<영상 번호>.jpg`로
// 서빙한다(`testdata/synthetic/thumb.jpg`). 결과 파일은 init‖seg0‖seg1을 마무리에서 일반 mp4로 바꾸고 태그를 넣은 정적 golden과
// 바이트가 같아야 한다: 본인 채널은 `testdata/hls/full2_tagged_own.mp4`, 맡은 채널은 `full2_tagged_delegated.mp4`(`©ART`·`©cmt`가
// 달라 golden이 둘이다). 코어 segmented.rs `fixture_tagged_goldens`가 같은 golden을 확인한다(`UPDATE_FLAT_GOLDEN=1`로 만든다).
// 태그를 넣지 않은 `testdata/hls/full2_flat.mp4`는 코어 `fixture_concat_box_order`(core.md 구현 중 변경 71)가 쓴다.
// 판정용 sha256은 expectedOutputs()가 그 golden들에서 계산한다.

import { createHash } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { ROOT } from './gates.mjs';
import { listenLoopback } from './loopback-port.mjs';

// testdata/hls/video_info.json의 videoNo와 그 주소(앱 입력줄에 넣는다)
export const HLS_VIDEO_NO = 9000001;
export const HLS_URL = `https://chzzk.naver.com/video/${HLS_VIDEO_NO}`;
// fixture의 미디어 호스트(testdata/README.md). 서버 주소로 바꾼다(이중 인코딩 JSON 안에서도 단순 치환으로 된다)
// img는 표지 썸네일(mp4 메타데이터, mp4-metadata.md §13.5)이다.
export const MEDIA_HOSTS = ['hls.example.invalid', 'clip.example.invalid', 'vod.example.invalid', 'img.example.invalid'];
// 남의 영상(A5): 같은 HLS info에서 영상 번호·채널 ID·채널 이름만 바꾼다. 본인 채널은 fixture의 채널(OWN_CHANNEL_ID)이다.
export const OWN_CHANNEL_ID = '000000000000000000000000000000a1';
export const OTHER_CHANNEL_ID = '000000000000000000000000000000c3';
export const OTHER_VIDEO_NO = 9000101;
export const OTHER_URL = `https://chzzk.naver.com/video/${OTHER_VIDEO_NO}`;
export const OTHER_CHANNEL_NAME = '다른채널';
export const OWN_CHANNEL_NAME = '테스트채널';
// 맡은 채널 영상(편집자 위임 ①, app.md 구현 중 변경 83): 같은 HLS info에서 영상 번호·채널만 바꾼다. 채널 ID는 셸
// `token::is_channel_id`(소문자 hex 32자)를 지나야 맡은 목록에 남는다
export const DELEGATED_CHANNEL_ID = '000000000000000000000000000000b2';
export const DELEGATED_VIDEO_NO = 9000201;
export const DELEGATED_URL = `https://chzzk.naver.com/video/${DELEGATED_VIDEO_NO}`;
export const DELEGATED_CHANNEL_NAME = '맡은채널';
// Worker 스텁 delegatedChannels 한 원소(실제 Worker tokenBundleJson과 같은 두 키. /api/me는 스텁이 since를 붙인다)
export const DELEGATED = { channelId: DELEGATED_CHANNEL_ID, channelName: DELEGATED_CHANNEL_NAME };
// media playlist에서 남길 조각 수(fixture 조각 파일은 seg0·seg1 둘뿐이다)
const KEEP_SEGMENTS = 2;

const fixture = (root, rel) => readFileSync(join(root, 'testdata', rel));

export function rewriteHosts(text, origin) {
  let s = text;
  for (const h of MEDIA_HOSTS) s = s.replaceAll(`https://${h}`, origin);
  return s;
}

// media playlist의 앞 n개 조각만 남기고 ENDLIST를 붙인다(태그 줄은 조각 앞의 것만 남는다)
export function truncateMedia(text, n = KEEP_SEGMENTS) {
  const kept = [];
  let uris = 0;
  for (const line of text.split('\n')) {
    if (uris === n) break;
    if (line !== '' && !line.startsWith('#')) uris++;
    kept.push(line);
  }
  return `${kept.join('\n')}\n#EXT-X-ENDLIST\n`;
}

// HLS info → 영상 번호·채널 ID·채널 이름만 바꾼 info. 바꿀 문자열이 하나라도 없으면 throw(fixture가 바뀐 것을 조용히 넘기지 않는다)
export function variantVideoInfo(text, { videoNo, channelId, channelName }) {
  let s = text;
  for (const [from, to] of [
    [String(HLS_VIDEO_NO), String(videoNo)],
    [OWN_CHANNEL_ID, channelId],
    [OWN_CHANNEL_NAME, channelName],
  ]) {
    if (!s.includes(from)) throw new Error(`영상 info 변형: fixture에 ${from}이(가) 없다`);
    s = s.replaceAll(from, to);
  }
  return s;
}

// HLS info → 남의 영상 info
export const otherVideoInfo = (text) =>
  variantVideoInfo(text, { videoNo: OTHER_VIDEO_NO, channelId: OTHER_CHANNEL_ID, channelName: OTHER_CHANNEL_NAME });

// HLS info → 맡은 채널 영상 info
export const delegatedVideoInfo = (text) =>
  variantVideoInfo(text, { videoNo: DELEGATED_VIDEO_NO, channelId: DELEGATED_CHANNEL_ID, channelName: DELEGATED_CHANNEL_NAME });

// 채널 영상 목록 한 쪽: 그 채널의 영상 info 하나를 목록 항목으로 쓴다(제목·날짜·그림이 info와 같다)
export function channelVideosPage(infoText) {
  const { videoNo, videoId, videoTitle, videoType, publishDate, publishDateAt, thumbnailImageUrl, duration, adult, channel } = JSON.parse(infoText).content;
  const data = [{ videoNo, videoId, videoTitle, videoType, publishDate, publishDateAt, thumbnailImageUrl, duration, adult, channel }];
  return JSON.stringify({ code: 200, message: null, content: { page: 0, size: 50, totalCount: 1, totalPages: 1, data } });
}

const outputOf = (root, rel) => {
  const bytes = fixture(root, rel);
  return { bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
};

// 태그를 넣지 않은 결과(코어 테스트의 golden)
export function expectedOutput(root = ROOT) {
  return outputOf(root, 'hls/full2_flat.mp4');
}

// 앱이 기본 설정으로 받은 결과: 본인 채널·맡은 채널 golden(채널 이름과 영상 번호가 태그에 들어가 둘이 다르다)
export function expectedOutputs(root = ROOT) {
  return { own: outputOf(root, 'hls/full2_tagged_own.mp4'), delegated: outputOf(root, 'hls/full2_tagged_delegated.mp4') };
}

// 채널 프로필 사진의 경로
export const profilePath = (channelId) => `/thumb/profile-${channelId}.jpg`;

// 경로 → [content-type, body] (없으면 null). origin은 http://127.0.0.1:<port>
export function route(root, path, origin) {
  if (path === `/service/v2/videos/${HLS_VIDEO_NO}`) {
    return ['application/json', Buffer.from(rewriteHosts(fixture(root, 'hls/video_info.json').toString('utf8'), origin))];
  }
  if (path === `/service/v2/videos/${OTHER_VIDEO_NO}`) {
    const info = rewriteHosts(fixture(root, 'hls/video_info.json').toString('utf8'), origin);
    return ['application/json', Buffer.from(otherVideoInfo(info))];
  }
  if (path === `/service/v2/videos/${DELEGATED_VIDEO_NO}`) {
    const info = rewriteHosts(fixture(root, 'hls/video_info.json').toString('utf8'), origin);
    return ['application/json', Buffer.from(delegatedVideoInfo(info))];
  }
  // 채널 정보: 프로필 사진 주소만 쓴다
  const channel = /^\/service\/v1\/channels\/([0-9a-f]{32})$/.exec(path)?.[1];
  if ([OWN_CHANNEL_ID, DELEGATED_CHANNEL_ID].includes(channel)) {
    const info = JSON.parse(fixture(root, 'channel/info.json').toString('utf8'));
    Object.assign(info.content, { channelId: channel, channelImageUrl: `${origin}${profilePath(channel)}` });
    return ['application/json', Buffer.from(JSON.stringify(info))];
  }
  if ([OWN_CHANNEL_ID, DELEGATED_CHANNEL_ID].some((id) => path === profilePath(id))) return ['image/jpeg', fixture(root, 'synthetic/thumb.jpg')];
  const list = /^\/service\/v\d\/channels\/([0-9a-f]{32})\/(videos|clips|live-detail)$/.exec(path);
  if (list && [OWN_CHANNEL_ID, DELEGATED_CHANNEL_ID].includes(list[1])) {
    if (list[2] === 'clips') return ['application/json', fixture(root, 'channel/clips_empty.json')];
    if (list[2] === 'live-detail') return ['application/json', fixture(root, 'live/live_detail_closed.json')];
    const info = rewriteHosts(fixture(root, 'hls/video_info.json').toString('utf8'), origin);
    return ['application/json', Buffer.from(channelVideosPage(list[1] === OWN_CHANNEL_ID ? info : delegatedVideoInfo(info)))];
  }
  if (path.endsWith('/vod_playlist.m3u8')) return ['application/vnd.apple.mpegurl', fixture(root, 'hls/master.m3u8')];
  if (path.endsWith('/vod_chunklist.m3u8')) {
    return ['application/vnd.apple.mpegurl', Buffer.from(truncateMedia(fixture(root, 'hls/media.m3u8').toString('utf8')))];
  }
  // 표지 썸네일(영상 번호는 info의 `thumbnailImageUrl`에서 온다)
  if (/^\/thumb\/\d+\.jpg$/.test(path)) return ['image/jpeg', fixture(root, 'synthetic/thumb.jpg')];
  if (/\/\d+p_0_0_0\.m4s$/.test(path)) return ['video/mp4', fixture(root, 'hls/init.mp4')];
  const seg = /\/\d+p_seg(\d+)\.m4v$/.exec(path);
  if (seg && Number(seg[1]) < KEEP_SEGMENTS) return ['video/mp4', fixture(root, `hls/seg${seg[1]}.m4v`)];
  return null;
}

// 서버를 띄운다 → { url(끝에 /), log: [{method, path, status, cookie}], close() }. 요청 기록은 판정에 쓴다(쿼리는 버린다).
// `cookie`는 요청에 Cookie 헤더가 있었는지다(표지 요청에는 늘 없어야 한다).
export function start({ root = ROOT, port = 0 } = {}) {
  const log = [];
  return new Promise((resolve, reject) => {
    const server = createServer((req, res) => {
      const u = new URL(req.url ?? '/', 'http://127.0.0.1');
      const origin = `http://127.0.0.1:${server.address().port}`;
      const hit = req.method === 'GET' ? route(root, u.pathname, origin) : null;
      log.push({ method: req.method, path: u.pathname, status: hit ? 200 : 404, cookie: Boolean(req.headers.cookie) });
      if (!hit) {
        res.writeHead(404, { 'content-type': 'text/plain' }).end('not found');
        return;
      }
      res.writeHead(200, { 'content-type': hit[0], 'content-length': hit[1].length }).end(hit[1]);
    });
    // port 0(자동)이면 fetch가 막는 포트를 피한다(시험·e2e-native가 fetch로 붙는다)
    listenLoopback(server, { port }).then((p) => {
      const url = `http://127.0.0.1:${p}/`;
      resolve({ url, log, close: () => new Promise((r) => server.close(() => r())) });
    }, reject);
  });
}

// ───────────────────────── 로그인 Worker 스텁 ─────────────────────────
// 앱 crates/shell/src/auth/api.rs 파서 규칙에 맞춘 응답(토큰·ID 모양). 실제 Worker(worker/src)와 같은 루프백 계약이다:
// start가 포트·loginVerifier를 기록하고, 확인 페이지 GET이 루프백 수신기로 303을 보내며, redeem이 grant와 loginSecret을 확인한다.

export const STUB_HANDLE = 'E2E' + 'H'.repeat(19); // 22자 b64url
export const STUB_GRANT = 'cdg_' + 'E2E' + 'G'.repeat(40); // cdg_ + 43자
export const STUB_CHANNEL_NAME = 'E2E 채널';
export const LOOPBACK_PATH = '/chzzk-downloader/login';
// worker/src/core/loopback.ts·crates/shell auth/token.rs와 같은 도메인(공유 KAT: worker/test/vectors/loopback-vectors.json)
export const LOOPBACK_STATE_DOMAIN = 'chzzk-downloader/loopback-state\n';

const JSON_TYPE = 'application/json; charset=utf-8';
const B64URL_43 = /^[A-Za-z0-9_-]{43}$/;
const iso = (ms) => new Date(ms).toISOString();

// b64url(SHA-256(UTF-8(domain + loginVerifier)))
export function loopbackState(verifier) {
  return createHash('sha256').update(LOOPBACK_STATE_DOMAIN + verifier, 'utf8').digest('base64url');
}

// loginVerifier = b64url(SHA-256(UTF-8(loginSecret 문자열)))
export function verifierOf(secret) {
  return createHash('sha256').update(secret, 'utf8').digest('base64url');
}

function bundle(ctx, access, refresh) {
  return {
    status: 'ok',
    accessToken: 'cda_' + access.repeat(43),
    accessExpiresAt: iso(ctx.now + 24 * 3600_000),
    refreshToken: 'cdr_' + refresh.repeat(43),
    refreshExpiresAt: iso(ctx.now + 30 * 24 * 3600_000),
    channelId: ctx.channelId ?? OWN_CHANNEL_ID,
    channelName: STUB_CHANNEL_NAME,
    isAdmin: false,
    delegatedChannels: ctx.delegated ?? [],
    serverTime: iso(ctx.now),
  };
}

// 순수에 가까운 함수: (method, path, ctx) → { status, body|null, headers? }.
// ctx = { origin, now(ms), bearer, channelId, body(파싱한 JSON|null), login(가변 {port, verifier}|null) }. /auth/start가 ctx.login을 채운다.
export function workerRoute(method, path, ctx) {
  if (method === 'POST' && path === '/auth/start') {
    const b = ctx.body ?? {};
    if (!Number.isInteger(b.port) || b.port < 1024 || b.port > 65535 || typeof b.loginVerifier !== 'string' || !B64URL_43.test(b.loginVerifier)) {
      return { status: 400, body: { code: 'bad_request' } };
    }
    ctx.login = { port: b.port, verifier: b.loginVerifier };
    return {
      status: 201,
      body: { loginUrl: `${ctx.origin}/auth/login/${STUB_HANDLE}`, expiresAt: iso(ctx.now + 600_000) },
    };
  }
  if (method === 'GET' && path === `/auth/login/${STUB_HANDLE}`) {
    if (!ctx.login) return { status: 404, body: { code: 'not_found' } };
    const { port, verifier } = ctx.login;
    return {
      status: 303,
      body: null,
      headers: { location: `http://127.0.0.1:${port}${LOOPBACK_PATH}?grant=${STUB_GRANT}&state=${loopbackState(verifier)}` },
    };
  }
  if (method === 'POST' && path === '/auth/redeem') {
    const b = ctx.body ?? {};
    if (ctx.login && b.grant === STUB_GRANT && typeof b.loginSecret === 'string' && verifierOf(b.loginSecret) === ctx.login.verifier) {
      return { status: 200, body: bundle(ctx, 'A', 'B') };
    }
    return { status: 404, body: { code: 'not_found' } };
  }
  if (method === 'POST' && path === '/auth/refresh') return { status: 200, body: bundle(ctx, 'C', 'D') };
  if (method === 'POST' && path === '/auth/logout') return { status: 204, body: null };
  if (method === 'GET' && path === '/api/me') {
    if (!ctx.bearer) return { status: 401, body: { code: 'invalid_token' } };
    return {
      status: 200,
      body: {
        channelId: ctx.channelId ?? OWN_CHANNEL_ID,
        channelName: STUB_CHANNEL_NAME,
        accessExpiresAt: iso(ctx.now + 24 * 3600_000),
        serverTime: iso(ctx.now),
        delegatedChannels: (ctx.delegated ?? []).map((d) => ({ ...d, since: iso(ctx.now) })),
        editors: [],
        pendingInviteUntil: null,
        limits: { editors: 10, delegations: 20 },
      },
    };
  }
  if (method === 'GET' && path.startsWith('/update/')) return { status: 204, body: null };
  return { status: 404, body: { code: 'not_found' } };
}

const MAX_BODY = 64 * 1024;

// Worker 스텁 리스너(127.0.0.1:0) → { origin(끝 / 없음), log: [{method, path, status}], close() }. 요청 기록은 fixture 서버와 따로다
// (fixture는 모든 응답이 200이어야 하고, 스텁은 201·204·303·404를 쓴다). 로그인 기록(포트·verifier)은 이 리스너가 쥔다.
export function startWorker({ channelId = OWN_CHANNEL_ID, delegated = [] } = {}) {
  const log = [];
  const ctx = { login: null };
  return new Promise((resolve, reject) => {
    const server = createServer((req, res) => {
      const u = new URL(req.url ?? '/', 'http://127.0.0.1');
      const chunks = [];
      let size = 0;
      req.on('data', (c) => {
        size += c.length;
        if (size <= MAX_BODY) chunks.push(c);
      });
      req.on('end', () => {
        let body = null;
        if (size > 0 && size <= MAX_BODY) {
          try {
            body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          } catch {
            body = null;
          }
        }
        const origin = `http://127.0.0.1:${server.address().port}`;
        const bearer = /^Bearer (\S+)$/.exec(req.headers.authorization ?? '')?.[1] ?? null;
        Object.assign(ctx, { origin, now: Date.now(), bearer, channelId, delegated, body });
        const r = workerRoute(req.method ?? 'GET', u.pathname, ctx);
        log.push({ method: req.method, path: u.pathname, status: r.status });
        if (r.body === null) {
          res.writeHead(r.status, r.headers ?? {}).end();
          return;
        }
        const buf = Buffer.from(JSON.stringify(r.body));
        res.writeHead(r.status, { 'content-type': JSON_TYPE, 'content-length': buf.length, ...(r.headers ?? {}) }).end(buf);
      });
    });
    // 로그인 흐름이 fetch로 붙으므로 fetch가 막는 포트는 피한다
    listenLoopback(server).then((p) => {
      const origin = `http://127.0.0.1:${p}`;
      resolve({ origin, log, close: () => new Promise((r) => server.close(() => r())) });
    }, reject);
  });
}

export async function main(argv) {
  let port = 0;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--port' && /^\d+$/.test(argv[i + 1] ?? '')) port = Number(argv[++i]);
    else {
      console.error('사용법: e2e-fixture-server.mjs [--port N]');
      return 2;
    }
  }
  const s = await start({ port });
  console.log(`e2e fixture 서버: ${s.url} (영상 주소 ${HLS_URL}, 기대 결과 ${JSON.stringify(expectedOutput())})`);
  return new Promise(() => {});
}

// 심볼릭 링크 경로(/tmp → /private/tmp 등)로 불러도 main이 돌도록 실제 경로로 비교한다. 안 돌면 조용히 0으로 끝난다.
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then((c) => process.exit(c));
}

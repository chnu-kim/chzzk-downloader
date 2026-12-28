// 네이티브 E2E 판정(순수 함수)과 기다림. 실제 앱·드라이버는 CI의 e2e-native 작업이 돌린다.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { DELEGATED_VIDEO_NO, HLS_VIDEO_NO, OTHER_VIDEO_NO, OWN_CHANNEL_ID, STUB_HANDLE, profilePath } from './e2e-fixture-server.mjs';
import { cliExeFor, isWindowVisible, judge, judgeCli, judgeWorker, pickWindowsDriver, until } from './e2e-native.mjs';

// golden이 둘이다: 본인 채널·맡은 채널(`©ART`·`©cmt`가 달라 바이트가 다르다)
const EXP = { own: { sha256: 'a'.repeat(64), bytes: 10 }, delegated: { sha256: 'b'.repeat(64), bytes: 12 } };
const LOG = [
  `/service/v1/channels/${OWN_CHANNEL_ID}/videos`,
  profilePath(OWN_CHANNEL_ID),
  `/service/v2/videos/${HLS_VIDEO_NO}`,
  `/service/v2/videos/${OTHER_VIDEO_NO}`,
  `/service/v2/videos/${DELEGATED_VIDEO_NO}`,
  '/live_rewind/kr/streamkey0/vod_playlist.m3u8',
  '/live_rewind/kr/streamkey0/144p/h/vod_chunklist.m3u8',
  '/live_rewind/kr/streamkey0/144p/h/144p_0_0_0.m4s',
  '/live_rewind/kr/streamkey0/144p/h/144p_seg0.m4v',
  '/live_rewind/kr/streamkey0/144p/h/144p_seg1.m4v',
  `/thumb/${HLS_VIDEO_NO}.jpg`,
  `/thumb/${DELEGATED_VIDEO_NO}.jpg`,
].map((path) => ({ method: 'GET', path, status: 200, cookie: false }));
const OWN_FILE = '[260102] 테스트채널 - 테스트 다시보기.mp4';
const DEL_FILE = '[260102] 맡은채널 - 테스트 다시보기.mp4';
const OTHER_FILE = '[260102] 다른채널 - 테스트 다시보기.mp4';
const out = (over = {}) => ({ ...EXP.own, ...over });
const outDel = (over = {}) => ({ ...EXP.delegated, ...over });
const OK = { files: [DEL_FILE, OWN_FILE], outputs: { [OWN_FILE]: out(), [DEL_FILE]: outDel() } };

test('judge: 본인·맡은 채널 파일 하나씩·해시 같음·요청 모두 200이면 통과', () => {
  assert.deepEqual(judge(OK, LOG, EXP), []);
});

test('judge: 파일 수·채널·중간 파일·해시·크기·요청 누락·404는 실패', () => {
  const cases = {
    '파일 없음': [{ files: [], outputs: {} }, LOG],
    '본인 영상만': [{ files: [OWN_FILE], outputs: { [OWN_FILE]: out() } }, LOG],
    '맡은 채널 영상만': [{ files: [DEL_FILE], outputs: { [DEL_FILE]: out() } }, LOG],
    '본인 둘': [{ files: [OWN_FILE, OWN_FILE.replace('.mp4', ' (1).mp4')], outputs: { [OWN_FILE]: out(), [OWN_FILE.replace('.mp4', ' (1).mp4')]: out() } }, LOG],
    '남의 영상 받힘': [{ files: [OWN_FILE, OTHER_FILE], outputs: { [OWN_FILE]: out(), [OTHER_FILE]: out() } }, LOG],
    '셋': [{ files: [...OK.files, OTHER_FILE], outputs: { ...OK.outputs, [OTHER_FILE]: out() } }, LOG],
    '.part 남음': [{ ...OK, files: [...OK.files, 'x.mp4.part', 'x.mp4.part.json'] }, LOG],
    '해시 다름': [{ ...OK, outputs: { ...OK.outputs, [DEL_FILE]: outDel({ sha256: 'c'.repeat(64) }) } }, LOG],
    '맡은 채널 파일이 본인 golden': [{ ...OK, outputs: { ...OK.outputs, [DEL_FILE]: out() } }, LOG],
    '본인 파일이 맡은 채널 golden': [{ ...OK, outputs: { ...OK.outputs, [OWN_FILE]: outDel() } }, LOG],
    '크기 다름': [{ ...OK, outputs: { ...OK.outputs, [OWN_FILE]: out({ bytes: 11 }) } }, LOG],
    '해시 없음': [{ ...OK, outputs: { [OWN_FILE]: out() } }, LOG],
    '남의 영상 info 요청 없음': [OK, LOG.filter((l) => !l.path.endsWith(`/${OTHER_VIDEO_NO}`))],
    '맡은 채널 영상 info 요청 없음': [OK, LOG.filter((l) => !l.path.endsWith(`/${DELEGATED_VIDEO_NO}`))],
    '조각 요청 없음': [OK, LOG.filter((l) => !l.path.endsWith('seg1.m4v'))],
    '본인 표지 요청 없음': [OK, LOG.filter((l) => l.path !== `/thumb/${HLS_VIDEO_NO}.jpg`)],
    '프로필 사진 요청 없음': [OK, LOG.filter((l) => l.path !== profilePath(OWN_CHANNEL_ID))],
    '맡은 채널 표지 요청 없음': [OK, LOG.filter((l) => l.path !== `/thumb/${DELEGATED_VIDEO_NO}.jpg`)],
    '표지 요청에 Cookie': [OK, LOG.map((l) => (l.path.startsWith('/thumb/') ? { ...l, cookie: true } : l))],
    '404 응답': [OK, [...LOG, { method: 'GET', path: '/x', status: 404 }]],
  };
  for (const [name, [r, log]] of Object.entries(cases)) assert.ok(judge(r, log, EXP).length > 0, name);
});

test('until: 참 값을 돌려주고, 시간이 지나면 마지막 오류와 함께 실패', async () => {
  let n = 0;
  assert.equal(await until('x', () => (++n >= 2 ? 'ok' : null), 2000), 'ok');
  await assert.rejects(
    until('항상 실패', () => {
      throw new Error('boom');
    }, 300),
    /항상 실패: 0\.3초 안에 되지 않았다 \(마지막 오류: boom\)/,
  );
});

test('elementId: W3C 키·옛 ELEMENT 키를 받고, 없으면 응답을 보여 주며 실패', async () => {
  const { elementId } = await import('./e2e-native.mjs');
  assert.equal(elementId({ 'element-6066-11e4-a52e-4f735466cecf': 'a' }), 'a');
  assert.equal(elementId({ ELEMENT: 'b' }), 'b');
  assert.throws(() => elementId({ other: 'c' }), /요소 응답에 id가 없다: \{"other":"c"\}/);
  assert.throws(() => elementId(null), /id가 없다/);
});

test('parseRegPv: reg query /s 출력에서 이름이 WebView2 런타임인 키의 pv만', async () => {
  const { parseRegPv } = await import('./e2e-native.mjs');
  const out = [
    'HKEY_LOCAL_MACHINE\\SOFTWARE\\WOW6432Node\\Microsoft\\EdgeUpdate\\Clients\\{edge}',
    '    name    REG_SZ    Microsoft Edge',
    '    pv    REG_SZ    142.0.1.1',
    '',
    'HKEY_LOCAL_MACHINE\\SOFTWARE\\WOW6432Node\\Microsoft\\EdgeUpdate\\Clients\\{webview}',
    '    name    REG_SZ    Microsoft Edge WebView2 Runtime',
    '    pv    REG_SZ    141.0.3537.57',
    '',
  ].join('\r\n');
  assert.equal(parseRegPv(out), '141.0.3537.57');
  assert.equal(parseRegPv('nothing'), null);
});

// 리뷰(G4): 버전이 다르면 해시를 고정할 수 없는 드라이버를 받아 실행하지 않고 실패한다
test('pickDirVersion: 설치 폴더 이름 가운데 네 자리 버전만, 가장 높은 것', async () => {
  const { pickDirVersion } = await import('./e2e-native.mjs');
  assert.equal(pickDirVersion(['143.0.3650.9', 'SetupMetrics', '143.0.3650.80', '99.1.1.1']), '143.0.3650.80');
  assert.equal(pickDirVersion(['Installer']), null);
  assert.equal(pickDirVersion(undefined), null);
});

test('pickWindowsDriver: 러너 드라이버가 WebView2와 같은 버전이면 쓰고, 다르거나 없으면 그 WebView2 버전을 받는다', () => {
  const image = 'C:\\SeleniumWebDrivers\\EdgeDriver\\msedgedriver.exe';
  assert.deepEqual(pickWindowsDriver({ webview2: '153.0.4234.48', image, imageVersion: '153.0.4234.48' }), { use: image });
  assert.deepEqual(pickWindowsDriver({ webview2: '158.0.4370.61', image, imageVersion: '159.0.4402.55' }), { download: '158.0.4370.61' });
  assert.deepEqual(pickWindowsDriver({ webview2: '153.0.4234.48', image: null, imageVersion: null }), { download: '153.0.4234.48' });
  assert.throws(() => pickWindowsDriver({ webview2: null, image, imageVersion: '153.0.4234.48' }), /WebView2 런타임 버전/);
});

test('edgeDriverUrl·signatureOk: 네 자리 버전만 주소로, Microsoft의 유효한 서명만 통과', async () => {
  const { edgeDriverUrl, signatureOk } = await import('./e2e-native.mjs');
  assert.equal(edgeDriverUrl('158.0.4370.61'), 'https://msedgedriver.microsoft.com/158.0.4370.61/edgedriver_win64.zip');
  assert.throws(() => edgeDriverUrl('158.0/../x'), /이상하다/);
  assert.throws(() => edgeDriverUrl(undefined), /이상하다/);
  const ms = 'CN=Microsoft Corporation, O=Microsoft Corporation, L=Redmond, S=Washington, C=US';
  assert.equal(signatureOk(`Valid|${ms}\r\n`), true);
  assert.equal(signatureOk(`NotSigned|`), false);
  assert.equal(signatureOk(`HashMismatch|${ms}`), false);
  assert.equal(signatureOk('Valid|CN=Evil, O=Microsoft Corporation Fake, C=US'), false);
  assert.equal(signatureOk('Valid|CN=Evil, O=Not Microsoft Corporation'), false);
  assert.equal(signatureOk(''), false);
});

test('judge가 다른 채널 info 요청을 요구한다', () => {
  assert.deepEqual(judge(OK, LOG, EXP), []);
  const without = LOG.filter((l) => !l.path.endsWith(`/${OTHER_VIDEO_NO}`));
  assert.equal(judge(OK, without, EXP).length, 1);
});

test('judge가 채널 홈의 영상 목록 요청을 요구한다', () => {
  const without = LOG.filter((l) => !l.path.endsWith(`/channels/${OWN_CHANNEL_ID}/videos`));
  assert.equal(judge(OK, without, EXP).length, 1);
});

test('judgeWorker: start 201·login 303·redeem 200 각 1번·오류 응답 없음. /update는 보지 않는다', () => {
  const w = (method, path, status) => ({ method, path, status });
  const good = [w('POST', '/auth/start', 201), w('GET', `/auth/login/${STUB_HANDLE}`, 303), w('POST', '/auth/redeem', 200), w('GET', '/update/0.1.0', 204)];
  assert.deepEqual(judgeWorker(good), []);
  // 셋 중 하나가 빠지면 각각 문제 1개
  for (let i = 0; i < 3; i++) assert.equal(judgeWorker(good.filter((_, k) => k !== i)).length, 1, `빠진 항목 ${i}`);
  // redeem이 2번이면 문제 1개
  assert.equal(judgeWorker([...good, w('POST', '/auth/redeem', 200)]).length, 1);
  assert.equal(judgeWorker([...good, w('GET', '/api/me', 401)]).length, 1);
  assert.deepEqual(judgeWorker([...good, w('GET', '/update/0.1.0', 404)]), []);
});

test('WINDOW_DOWNLOAD_XPATH: 버튼 전체 글자가 아니라 이름 글자 노드로 찾는다(단축키 표시가 라벨 span 안에 붙는다)', async () => {
  const { WINDOW_DOWNLOAD_XPATH } = await import('./e2e-native.mjs');
  assert.match(WINDOW_DOWNLOAD_XPATH, /\/\/button\[\.\/\/text\(\)\[normalize-space\(\.\)='다운로드'\]\]$/);
  assert.match(WINDOW_DOWNLOAD_XPATH, /^\/\/\*\[@role='dialog'\]/);
});

test('셀렉터의 한글이 ko.ts 값과 같다(card.download·auth.login·auth.pending.body)', async () => {
  const { readFileSync } = await import('node:fs');
  const ko = readFileSync(new URL('../../app/src/lib/copy/ko.ts', import.meta.url), 'utf8');
  const val = (k) => ko.match(new RegExp(`'${k.replace(/\./g, '\\.')}':\\s*'([^']*)'`))?.[1];
  const src = readFileSync(new URL('./e2e-native.mjs', import.meta.url), 'utf8');
  assert.ok(src.includes(`normalize-space(.)='${val('card.download')}'`), 'card.download');
  assert.ok(src.includes(`normalize-space(.)='${val('auth.login')}'`), 'auth.login');
  const pending = val('auth.pending.body');
  const marker = '브라우저에서 치지직 로그인을 마치면';
  assert.ok(pending?.startsWith(marker) && src.includes(`'${marker}'`), 'auth.pending.body 앞부분');
});

test('isWindowVisible: visible만 참(숨김 창은 기다린다)', () => {
  assert.equal(isWindowVisible('visible'), true);
  for (const v of ['hidden', 'prerender', '', null, undefined, true]) assert.equal(isWindowVisible(v), false);
});

test('창 보임 대기: hidden이 몇 번 지나간 뒤 visible이면 통과', async () => {
  const seq = ['hidden', 'hidden', 'visible'];
  let i = 0;
  const r = await until('창 보임', async () => isWindowVisible(seq[i++]), 5_000);
  assert.equal(r, true);
  assert.equal(i, 3);
});

// ---- 명령줄 단계(cli-mode.md §14.3) ----
const CLI_OUT = '/tmp/e2e/cli-out';
const CLI_OWN = `${CLI_OUT}/${OWN_FILE}`;
const CLI_DEL = `${CLI_OUT}/${DEL_FILE}`;
const CLI_RUNS = {
  locked: { code: 3, stdout: '', requests: 0 },
  login: { code: 0, stdout: '' },
  own: { code: 0, stdout: `${CLI_OWN}\n` },
  delegated: { code: 0, stdout: `${CLI_DEL}\n` },
  other: { code: 4, stdout: '' },
  status: { code: 0, stdout: '버전: 1\n로그인: 로그인됨 · 채널\n' },
  again: { code: 0, stdout: '' },
};
const CLI_OK = { runs: CLI_RUNS, files: [DEL_FILE, OWN_FILE], outputs: OK.outputs, out: CLI_OUT };
const chain = (n) =>
  ['POST /auth/start 201', `GET /auth/login/${STUB_HANDLE} 303`, 'POST /auth/redeem 200']
    .flatMap((x) => Array.from({ length: n }, () => x))
    .map((x) => {
      const [method, path, status] = x.split(' ');
      return { method, path, status: Number(status) };
    });

test('judgeCli: 로그인 전 3·login 0·받기 0·남의 영상 4·status 0, stdout 경로 한 줄, golden 해시, Worker 사슬 2번이면 통과', () => {
  assert.deepEqual(judgeCli(CLI_OK, EXP, LOG, chain(2)), []);
});

test('judgeCli: 코드·stdout·파일·해시·서버 응답·Worker 사슬이 어긋나면 실패', () => {
  const run = (k, v) => ({ ...CLI_OK, runs: { ...CLI_RUNS, [k]: { ...CLI_RUNS[k], ...v } } });
  const cases = {
    '로그인 전이 0으로 끝남': run('locked', { code: 0 }),
    '로그인 전에 치지직 요청': run('locked', { requests: 1 }),
    '로그인 전 stdout': run('locked', { stdout: 'x\n' }),
    'login 실패': run('login', { code: 1 }),
    '다시 login이 3': run('again', { code: 3 }),
    '본인 영상 코드 1': run('own', { code: 1 }),
    '맡은 채널 영상 코드 3': run('delegated', { code: 3 }),
    '남의 영상이 0으로 끝남': run('other', { code: 0 }),
    '남의 영상이 4가 아니라 1': run('other', { code: 1 }),
    '남의 영상이 경로를 냄': run('other', { stdout: `${CLI_OUT}/x.mp4\n` }),
    'status 코드 3': run('status', { code: 3 }),
    'stdout이 두 줄': run('own', { stdout: `${CLI_OWN}\n받는 중\n` }),
    'stdout 경로가 결과 폴더 밖': run('own', { stdout: `/elsewhere/${OWN_FILE}\n` }),
    'stdout 경로가 맡은 채널 파일': run('own', { stdout: `${CLI_DEL}\n` }),
    '파일이 하나': { ...CLI_OK, files: [OWN_FILE], outputs: { [OWN_FILE]: out() } },
    '남의 영상 받힘': { ...CLI_OK, files: [...CLI_OK.files, OTHER_FILE], outputs: { ...OK.outputs, [OTHER_FILE]: out() } },
    '.part 남음': { ...CLI_OK, files: [...CLI_OK.files, 'x.mp4.part'] },
    '해시 다름': { ...CLI_OK, outputs: { ...OK.outputs, [OWN_FILE]: out({ sha256: 'c'.repeat(64) }) } },
  };
  for (const [name, r] of Object.entries(cases)) assert.ok(judgeCli(r, EXP, LOG, chain(2)).length > 0, name);
  assert.ok(judgeCli(CLI_OK, EXP, [...LOG, { method: 'GET', path: '/x', status: 404 }], chain(2)).length > 0, '404 응답');
  // Worker 사슬: 1번(명령줄이 로그인하지 않았다)·3번(이미 로그인인데 또 돌았다)·오류 응답
  assert.ok(judgeCli(CLI_OK, EXP, LOG, chain(1)).length > 0, '사슬 1번');
  assert.ok(judgeCli(CLI_OK, EXP, LOG, chain(3)).length > 0, '사슬 3번');
  assert.ok(judgeCli(CLI_OK, EXP, LOG, [...chain(2), { method: 'GET', path: '/api/me', status: 500 }]).length > 0, 'Worker 오류');
});

test('cliExeFor: Linux는 앱 실행 파일 그대로, Windows는 같은 폴더의 콘솔 실행 파일', () => {
  assert.equal(cliExeFor('/t/debug/chzzk-app', false, 'chzzk-cli.exe'), '/t/debug/chzzk-app');
  assert.match(cliExeFor('/t/debug/chzzk-app.exe', true, 'chzzk-cli.exe'), /debug[\\/]chzzk-cli\.exe$/);
});

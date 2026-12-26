// 시험용 루프백 서버의 자동 포트(listen 0)가 fetch가 막는 포트(WHATWG Fetch "bad port")에 걸리지 않게 한다.
//
// OS가 고른 임시 포트가 6000·6665~6669·10080 같은 번호면 Node fetch(undici)는 요청을 보내지도 않고
// `TypeError: fetch failed`(cause `bad port`)로 끝난다. 임시 포트 범위가 1025~15000처럼 낮은 PC에서 scripts-test·
// release-selftest·worker-e2e가 코드와 무관하게 가끔 실패했다. 재시도 횟수를 늘리는 대신, 막힌 포트를 받으면 그 포트를
// 쥔 채 다시 받아 같은 번호가 돌아오지 않게 하고, 끝나면 쥔 포트를 놓는다(앱 수신기 crates/shell auth/loopback.rs와 같은 방식).
import net from 'node:net';

// WHATWG Fetch "port blocking" 표(https://fetch.spec.whatwg.org/#port-blocking).
// crates/shell/src/auth/loopback.rs FETCH_BAD_PORTS와 같은 목록이다(loopback-port.test.mjs가 두 목록을 대조한다).
export const FETCH_BAD_PORTS = Object.freeze([
  0, 1, 7, 9, 11, 13, 15, 17, 19, 20, 21, 22, 23, 25, 37, 42, 43, 53, 69, 77, 79, 87, 95, 101,
  102, 103, 104, 109, 110, 111, 113, 115, 117, 119, 123, 135, 137, 139, 143, 161, 179, 389, 427,
  465, 512, 513, 514, 515, 526, 530, 531, 532, 540, 548, 554, 556, 563, 587, 601, 636, 989, 990,
  993, 995, 1719, 1720, 1723, 2049, 3659, 4045, 4190, 5060, 5061, 6000, 6566, 6665, 6666, 6667,
  6668, 6669, 6679, 6697, 10080,
]);
const BAD = new Set(FETCH_BAD_PORTS);

export const isFetchBadPort = (port) => BAD.has(port);

// 막힌 포트를 연달아 받을 수 있는 상한. 표의 1024 이상 번호는 20개 남짓이라 쥔 포트는 다시 오지 않으므로 넘을 일이 없다
export const MAX_ATTEMPTS = 32;

const listenOnce = (server, port, host) =>
  new Promise((resolve, reject) => {
    const onError = (e) => {
      server.off('listening', onListening);
      reject(e);
    };
    const onListening = () => {
      server.off('error', onError);
      resolve(server.address().port);
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, host);
  });

const closeQuiet = (server) => new Promise((resolve) => server.close(() => resolve()));

// server(net.Server·http.Server)를 host의 임시 포트에 연다 → 받은 포트. port를 주면(0이 아니면) 그 포트에 그대로 연다.
// 받은 포트가 fetch bad port면 닫고, 그 번호를 쥐는 자리표시 리스너를 세운 뒤 다시 받는다. 자리표시를 못 세우면(그 사이
// 다른 프로세스가 가져갔으면) 그대로 다시 받는다. `isBad`는 시험이 막힌 포트를 흉내 내는 자리다.
export async function listenLoopback(server, { host = '127.0.0.1', port = 0, isBad = isFetchBadPort } = {}) {
  if (port !== 0) return listenOnce(server, port, host);
  const held = [];
  try {
    for (let i = 0; i < MAX_ATTEMPTS; i++) {
      const got = await listenOnce(server, 0, host);
      if (!isBad(got)) return got;
      await closeQuiet(server);
      const holder = net.createServer();
      try {
        await listenOnce(holder, got, host);
        held.push(holder);
      } catch {
        // 쥐지 못해도 괜찮다: 다음 listen이 같은 번호를 받으면 다시 걸러진다
      }
    }
    throw new Error(`listenLoopback: ${MAX_ATTEMPTS}번 모두 fetch가 막는 포트를 받았다(${host})`);
  } finally {
    await Promise.all(held.map(closeQuiet));
  }
}

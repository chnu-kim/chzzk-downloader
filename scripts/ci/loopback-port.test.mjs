// loopback-port.mjs: 시험 서버의 자동 포트가 fetch bad port면 다른 포트를 받는다
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import net from 'node:net';
import { join } from 'node:path';
import { test } from 'node:test';

import { ROOT } from './gates.mjs';
import { FETCH_BAD_PORTS, isFetchBadPort, listenLoopback, MAX_ATTEMPTS } from './loopback-port.mjs';

const close = (s) => new Promise((r) => s.close(() => r()));
const canBind = (port) =>
  new Promise((resolve) => {
    const s = net.createServer();
    s.once('error', () => resolve(false));
    s.listen(port, '127.0.0.1', () => s.close(() => resolve(true)));
  });

test('목록은 앱 수신기(crates/shell auth/loopback.rs FETCH_BAD_PORTS)와 같다', () => {
  const src = readFileSync(join(ROOT, 'crates/shell/src/auth/loopback.rs'), 'utf8');
  const body = /pub const FETCH_BAD_PORTS: &\[u16\] = &\[([^\]]+)\]/.exec(src)?.[1];
  assert.ok(body, 'loopback.rs에서 FETCH_BAD_PORTS를 찾지 못했다');
  const rust = body.split(',').map((x) => x.trim()).filter(Boolean).map(Number);
  assert.deepEqual([...FETCH_BAD_PORTS], rust);
});

test('전제: Node fetch는 bad port에 요청을 보내지 않고 bad port로 실패한다(목록의 번호, 서버 없이)', async () => {
  for (const port of [6000, 6666, 10080]) {
    assert.ok(isFetchBadPort(port));
    await assert.rejects(fetch(`http://127.0.0.1:${port}/`), (e) => /bad port/i.test(String(e.cause?.message ?? e.cause)), String(port));
  }
  assert.ok(!isFetchBadPort(8787) && !isFetchBadPort(49152));
});

test('자동 포트가 bad port면 그 포트를 쥔 채 다시 받아 다른 포트로 열고, 쥔 포트는 놓는다', async () => {
  const seen = [];
  // 처음 받은 포트를 막힌 포트로 흉내 낸다
  const isBad = (p) => {
    seen.push(p);
    return seen.length === 1;
  };
  const server = createServer((_req, res) => res.end('ok'));
  const port = await listenLoopback(server, { isBad });
  try {
    assert.equal(seen.length, 2);
    assert.equal(port, seen[1]);
    assert.notEqual(port, seen[0]);
    assert.equal(server.address().port, port);
    assert.equal(await (await fetch(`http://127.0.0.1:${port}/`, { headers: { connection: 'close' } })).text(), 'ok');
    assert.ok(await canBind(seen[0]), '막힌 포트를 쥐던 자리표시가 닫히지 않았다');
  } finally {
    await close(server);
  }
});

test('보통은 한 번에 받은 포트를 그대로 쓰고, 그 포트는 bad port가 아니다', async () => {
  const server = createServer();
  const port = await listenLoopback(server);
  try {
    assert.ok(!isFetchBadPort(port));
    assert.equal(server.address().port, port);
  } finally {
    await close(server);
  }
});

test('포트를 지정하면 그대로 열고(목록 검사 없음), 계속 bad port면 상한에서 멈춘다', async () => {
  const probe = createServer();
  const fixed = await listenLoopback(probe);
  await close(probe);
  const server = createServer();
  assert.equal(await listenLoopback(server, { port: fixed, isBad: () => true }), fixed);
  await close(server);

  let n = 0;
  const always = createServer();
  await assert.rejects(
    listenLoopback(always, {
      isBad: () => {
        n += 1;
        return true;
      },
    }),
    /fetch가 막는 포트/,
  );
  assert.equal(n, MAX_ATTEMPTS);
  assert.equal(always.listening, false);
});

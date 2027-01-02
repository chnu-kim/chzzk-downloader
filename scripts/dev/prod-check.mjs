#!/usr/bin/env node
// 배포 뒤 운영을 확인한다: 서버가 그 커밋인지, 릴리스 노트에 바뀐 점이 있는지, 설치 파일을 받아 페이지의 sha256과 같은지, 앞 버전 앱이 업데이트를 받는지.
//   node scripts/dev/prod-check.mjs <X.Y.Z> <커밋 sha>   모두 맞으면 0
// 운영 주소는 비공개라 저장소에 없다. 이 PC에 설치된 앱에서 찾고 출력에서는 가린다(Windows만).
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const plain = (html) => html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, '')
  .replace(/&#39;|&#x27;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
export const hider = (base) => (s) => String(s).replaceAll(base, '<운영>').replaceAll(new URL(base).host, '<운영>');
/** 설치 파일 화면에서 그 버전의 파일 주소와 적힌 sha256 */
export const files = (html, version) => ({
  links: [...new Set([...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1].replace(/&amp;/g, '&')).filter((l) => l.includes(version) && /\.(exe|msi|dmg|deb|AppImage)$/.test(l)))],
  sums: new Set(html.match(/\b[0-9a-f]{64}\b/g) ?? []),
});

const get = (u, ms = 20_000) => fetch(u, { signal: AbortSignal.timeout(ms) });

async function findBase() {
  for (const d of ['VOD Clip Downloader', 'VOD 클립 다운로더']) {
    const exe = join(process.env.LOCALAPPDATA ?? '', d, 'chzzk-app.exe');
    if (!existsSync(exe)) continue;
    const urls = new Set(readFileSync(exe, 'latin1').match(/https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:workers\.dev|com|net|app|kr|dev|io)/g) ?? []);
    for (const u of urls) {
      if (/naver|tauri|github|microsoft|mozilla|w3\.org|docs\.rs/.test(u)) continue;
      try {
        const r = await get(`${u}/health`, 6000);
        if (r.ok && /build/.test(await r.text())) return u;
      } catch {
        // 다음 후보
      }
    }
  }
  return null;
}

async function main([version, sha]) {
  if (!/^\d+\.\d+\.\d+$/.test(version ?? '') || !/^[0-9a-f]{7,40}$/.test(sha ?? '')) {
    console.error('쓰기: node scripts/dev/prod-check.mjs <X.Y.Z> <커밋 sha>');
    return 2;
  }
  const base = await findBase();
  if (!base) {
    console.error('설치된 앱에서 운영 주소를 찾지 못했다');
    return 2;
  }
  const hide = hider(base);
  let bad = 0;
  const say = (ok, text) => {
    if (!ok) bad += 1;
    console.log(`${ok ? '맞음' : '틀림'}  ${hide(text)}`);
  };
  const health = await (await get(`${base}/health`)).text();
  say(health.includes(sha.slice(0, 7)), `서버 커밋 ${sha.slice(0, 8)}`);
  const changes = plain(await (await get(`${base}/docs/changes`)).text());
  const root = fileURLToPath(new URL('../..', import.meta.url));
  for (const l of readFileSync(join(root, `release/notes/${version}.md`), 'utf8').trim().split(/\r?\n/)) say(changes.includes(l.slice(2)), `릴리스 노트: ${l.slice(2)}`);
  const { links, sums } = files(await (await get(`${base}/download`)).text(), version);
  say(links.length >= 5, `설치 파일 ${links.length}개`);
  await Promise.all(links.map(async (l) => {
    const r = await get(new URL(l, base), 900_000);
    const buf = Buffer.from(await r.arrayBuffer());
    say(r.ok && sums.has(createHash('sha256').update(buf).digest('hex')), `${decodeURIComponent(l).split('/').pop()} ${buf.length}바이트, sha256`);
  }));
  for (const os of ['windows', 'linux', 'darwin']) {
    const r = await get(`${base}/update/0.25.0?os=${os}`);
    const v = r.status === 200 ? (await r.json()).version : null;
    say(v === version, `업데이트 ${os}: ${v ?? r.status}`);
  }
  console.log(bad ? `틀린 것 ${bad}개` : '운영 확인 끝');
  return bad ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then((c) => (process.exitCode = c), (e) => {
    console.error(`멈춤: ${e.name}`); // 오류 글에는 운영 주소가 들어갈 수 있다
    process.exitCode = 2;
  });
}

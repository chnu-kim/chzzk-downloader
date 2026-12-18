// bundle-contact(UI 개편 DC-27 T27.6): 앱 번들에 연락처·저장소 주소 꼴이 있으면 잡고, 없으면 통과한다
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { contactHits, main, scanDir } from './bundle-contact.mjs';

test('연락처 꼴: mailto·github.com·전화 번호를 잡는다', () => {
  assert.deepEqual(contactHits('href="mailto:someone@example.invalid"'), ['mailto']);
  assert.deepEqual(contactHits('https://github.com/x/y'), ['github']);
  assert.deepEqual(contactHits('문의 02-123-4567'), ['phone']);
  assert.deepEqual(contactHits('call 010.1234.5678'), ['phone']);
  assert.deepEqual(contactHits('+82-10-1234-5678'), ['phone']);
});

test('연락처 꼴: 번들의 보통 숫자·주소는 잡지 않는다', () => {
  assert.deepEqual(contactHits('transform:translate(0.5px,-1px);z-index:1000;version 0.17.0'), []);
  assert.deepEqual(contactHits('2026-12-18 10:30 · 1366×720 · 1.2.3.4567'), []);
  assert.deepEqual(contactHits('https://chzzk.naver.com/video/1'), []);
});

test('폴더 검사: 걸린 파일만 돌려주고 main은 위반이 있으면 1, 없으면 0이다', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bundle-contact-'));
  try {
    mkdirSync(join(dir, 'assets'));
    writeFileSync(join(dir, 'index.html'), '<p>앱</p>');
    writeFileSync(join(dir, 'assets', 'a.js'), 'const x = "ok";');
    writeFileSync(join(dir, 'assets', 'logo.png'), 'mailto:not-text-file');
    const logs = [];
    assert.deepEqual(scanDir(dir), []);
    assert.equal(main([dir], (m) => logs.push(m)), 0);
    writeFileSync(join(dir, 'assets', 'b.js'), 'open("mailto:a@b.invalid")');
    assert.deepEqual(scanDir(dir), [{ file: 'assets/b.js', hits: ['mailto'] }]);
    assert.equal(main([dir], (m) => logs.push(m)), 1);
    assert.equal(main([join(dir, 'missing')], (m) => logs.push(m)), 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

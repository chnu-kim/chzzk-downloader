// tokens.mjs 단위 테스트: 변환 골든 33색, 임시 루트에서 생성·--check, 원천 오류, 출력 서식, text-scale 유도.
// 저장소의 design/tokens 원천은 임시 루트로 복사해 읽기만 한다(저장소 파일을 쓰지 않는다).
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { composite, oklchToSrgb, parseHex, toHex } from './contrast.mjs';
import { HEADER, OUTPUTS, ROOT, SECTIONS, cssName, cssValue, generate, loadModel, main, resolveColor, scaledSize, siteCssOf, splitSections, stripCssComments, textScaleCoarseValues, textScaleValues } from './tokens.mjs';

// CI(GITHUB_ACTIONS=true)에서도 기본 출력 형식(file:line: DT1:)을 보도록 끈다. ::error 형식은 그 테스트가 직접 켠다.
delete process.env.GITHUB_ACTIONS;

const UI = '.x {\n  color: var(--fg);\n}\n';
const SITE = '/* Worker 웹 전용 CSS(docs/design/system/web.md). 단계 (e)에서 채운다 */\nhtml {\n  font-size: 16px;\n}\n';

function mkRoot({ ui = UI } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'ds-'));
  mkdirSync(join(dir, 'design'));
  mkdirSync(join(dir, 'worker', 'src', 'http'), { recursive: true });
  cpSync(join(ROOT, 'design', 'tokens'), join(dir, 'design', 'tokens'), { recursive: true });
  if (ui !== null) writeFileSync(join(dir, 'design', 'ui.css'), ui);
  writeFileSync(join(dir, 'worker', 'src', 'http', 'site.css'), SITE);
  return dir;
}
const cleanup = (dir) => rmSync(dir, { recursive: true, force: true });
const read = (dir, rel) => readFileSync(join(dir, rel), 'utf8');

function quiet(fn) {
  const logs = [];
  const errs = [];
  const [log, err] = [console.log, console.error];
  console.log = (...a) => logs.push(a.join(' '));
  console.error = (...a) => errs.push(a.join(' '));
  try {
    return { code: fn(), logs, errs };
  } finally {
    [console.log, console.error] = [log, err];
  }
}

function mutate(dir, file, fn) {
  const p = join(dir, 'design', 'tokens', `${file}.tokens.json`);
  const json = JSON.parse(readFileSync(p, 'utf8'));
  fn(json);
  writeFileSync(p, `${JSON.stringify(json, null, 2)}\n`);
}

// ---- (가) 변환 골든: foundations.md 2.2 표의 알파 아닌 ref 33색 ----
const GOLDEN = [
  ['gray.965', 0.965, 0, 0, '#F3F3F3'], ['gray.930', 0.93, 0, 0, '#E8E8E8'], ['gray.720', 0.72, 0, 0, '#A4A4A4'],
  ['gray.890', 0.89, 0, 0, '#DBDBDB'], ['gray.700', 0.7, 0, 0, '#9E9E9E'], ['gray.620', 0.62, 0, 0, '#868686'],
  ['gray.600', 0.6, 0, 0, '#808080'], ['gray.540', 0.54, 0, 0, '#6F6F6F'], ['gray.480', 0.48, 0, 0, '#5D5D5D'],
  ['gray.400', 0.4, 0, 0, '#484848'], ['gray.350', 0.35, 0, 0, '#3A3A3A'], ['gray.320', 0.32, 0, 0, '#333333'],
  ['gray.290', 0.29, 0, 0, '#2B2B2B'], ['gray.240', 0.24, 0, 0, '#1F1F1F'], ['gray.220', 0.22, 0, 0, '#1B1B1B'],
  ['white', 1, 0, 0, '#FFFFFF'],
  ['blue.54', 0.54, 0.2, 258, '#0067DF'], ['blue.48', 0.48, 0.19, 258, '#0056C5'], ['blue.50', 0.5, 0.18, 258, '#085DC7'],
  ['blue.57', 0.57, 0.19, 258, '#1E72E4'], ['blue.74', 0.74, 0.13, 255, '#70ADFB'], ['blue.95', 0.95, 0.03, 258, '#E2F0FF'],
  ['blue.33', 0.33, 0.055, 258, '#233651'],
  ['red.53', 0.53, 0.2, 27, '#C51E21'], ['red.52', 0.52, 0.19, 27, '#BE2323'], ['red.56', 0.56, 0.19, 27, '#CC3430'],
  ['red.75', 0.75, 0.14, 25, '#FA8880'], ['red.95', 0.95, 0.03, 27, '#FFE7E4'], ['red.33', 0.33, 0.06, 27, '#502824'],
  ['amber.51', 0.51, 0.12, 65, '#945500'], ['amber.78', 0.78, 0.13, 75, '#E8AA4E'], ['amber.96', 0.96, 0.04, 80, '#FFF0D4'],
  ['amber.33', 0.33, 0.05, 80, '#433215'],
];

test('변환 골든: 알파 아닌 ref 33색의 OKLCH → hex가 ±1/255 안이다', () => {
  assert.equal(GOLDEN.length, 33);
  for (const [name, L, C, H, hex] of GOLDEN) {
    const got = parseHex(toHex(oklchToSrgb(L, C, H)));
    const want = parseHex(hex);
    assert.ok(got.every((v, i) => Math.abs(v - want[i]) <= 1), `${name}: ${toHex(oklchToSrgb(L, C, H))} ≠ ${hex}`);
  }
});

test('원천 ref hex가 골든 표와 같고 변환값과 1/255 안이다', () => {
  const model = loadModel(ROOT);
  for (const [name, , , , hex] of GOLDEN) {
    const t = model.byName.get(cssName(`ref.${name}`));
    assert.ok(t, `${name}: ref 토큰이 없다`);
    assert.equal(t.value.hex, hex, name);
  }
  assert.equal(model.tokens.filter((t) => t.file === 'ref').length, 41);
});

test('이름 규칙: ref는 --ref-경로, 그 밖은 잎 키', () => {
  assert.equal(cssName('ref.gray.965'), '--ref-gray-965');
  assert.equal(cssName('ref.black.a8'), '--ref-black-a8');
  assert.equal(cssName('ref.white'), '--ref-white');
  assert.equal(cssName('ref.white-a10'), '--ref-white-a10');
  assert.equal(cssName('sys.color.fg-muted'), '--fg-muted');
  assert.equal(cssName('space.space-8'), '--space-8');
  assert.equal(cssName('layer.z-menu'), '--z-menu');
});

// ---- 모델 ----
test('모델: 토큰 수·확장 키·대비 쌍 수', () => {
  const m = loadModel(ROOT);
  assert.equal(m.contrast.light.length, 54);
  assert.equal(m.contrast.dark.length, 54);
  assert.equal(m.breakpointNarrow, 600);
  assert.deepEqual(m.textScale, { large: 1.3, 'x-large': 2 });
  assert.equal(m.byName.get('--text-hero').rootless, true);
  assert.equal(m.byName.get('--breakpoint-narrow').noCss, true);
  assert.deepEqual(Object.keys(m.byName.get('--fg-muted').overrides), ['contrast']);
  assert.equal(m.byName.get('--motion-spin').overrides.reduce, undefined);
  assert.ok(!m.byName.has('--success') && !m.byName.has('--text-xs'));
});

test('resolveColor: 별칭을 ref까지 따라가고 테마·블록 값을 낸다', () => {
  const m = loadModel(ROOT);
  assert.equal(resolveColor(m, '--bg', 'light').hex, '#F3F3F3');
  assert.equal(resolveColor(m, '--bg', 'dark').hex, '#1F1F1F');
  assert.deepEqual(resolveColor(m, '--bg', 'light').oklch, [0.965, 0, 0]);
  assert.equal(resolveColor(m, '--surface', 'light').oklch, null);
  assert.equal(resolveColor(m, '--focus', 'light').hex, '#085DC7');
  assert.equal(resolveColor(m, '--focus', 'dark').hex, '#70ADFB');
  assert.equal(resolveColor(m, '--on-accent', 'dark').hex, '#FFFFFF');
  const sep = resolveColor(m, '--separator', 'dark');
  assert.equal(sep.hex, '#FFFFFF');
  assert.equal(sep.alpha, 0.1);
  assert.equal(resolveColor(m, '--accent-soft', 'dark', 'window-inactive').hex, '#3A3A3A');
  assert.equal(resolveColor(m, '--fg-muted', 'dark', 'contrast').hex, '#E8E8E8');
  assert.equal(resolveColor(m, '--fg-muted', 'light', 'contrast').hex, '#1B1B1B');
  assert.throws(() => resolveColor(m, '--space-8', 'light'), /색 토큰/);
});

test('resolveColor: "바탕+덮개"는 덮개(알파 색)를 바탕 위에 합성한 불투명 색이다(구간 편집 흐림 위 트랙)', () => {
  const m = loadModel(ROOT);
  for (const theme of ['light', 'dark']) {
    const base = resolveColor(m, '--surface-pressed', theme);
    const dim = resolveColor(m, '--range-dim', theme);
    assert.ok(dim.alpha < 1);
    const got = resolveColor(m, '--surface-pressed+--range-dim', theme);
    assert.equal(got.alpha, 1);
    assert.equal(got.hex, composite(dim.hex, dim.alpha, base.hex));
  }
  assert.equal(resolveColor(m, '--range-dim', 'light').hex, '#FFFFFF');
  assert.equal(resolveColor(m, '--range-dim', 'light').alpha, 0.6);
  assert.equal(resolveColor(m, '--range-dim', 'dark').hex, '#000000');
  assert.equal(resolveColor(m, '--range-dim', 'dark').alpha, 0.45);
  assert.throws(() => resolveColor(m, '--surface-pressed+--space-8', 'light'), /색 토큰/);
  assert.throws(() => resolveColor(m, '--surface-pressed+--surface-2+--scrim', 'light'), /합성/);
});

// ---- (라) text-scale 유도 ----
test('text-scale 유도값이 foundations 3.2 표와 같다', () => {
  const m = loadModel(ROOT);
  const px = (rows) => Object.fromEntries(rows.map(([n, v]) => [n, Number.parseInt(v, 10)]));
  const large = px(textScaleValues(m, 1.3));
  assert.deepEqual(large, {
    '--text-caption': 16, '--leading-caption': 20, '--text-body': 17, '--leading-body': 22,
    '--text-title': 20, '--leading-title': 26, '--text-display': 22, '--leading-display': 28, '--leading-read': 26,
    // DC-86: 컨트롤·아이콘 크기(가장 가까운 짝수)
    '--control-h-sm': 32, '--control-h': 36, '--icon-sm': 20, '--icon-md': 26,
    '--switch-w': 70, '--switch-h': 32, '--switch-knob': 26, '--radio-size': 20, '--badge-h': 24, '--pct-w': 52,
  });
  const xl = px(textScaleValues(m, 2));
  assert.deepEqual(xl, {
    '--text-caption': 24, '--leading-caption': 30, '--text-body': 26, '--leading-body': 34,
    '--text-title': 30, '--leading-title': 38, '--text-display': 34, '--leading-display': 44, '--leading-read': 40,
    '--control-h-sm': 48, '--control-h': 56, '--icon-sm': 32, '--icon-md': 40,
    '--switch-w': 108, '--switch-h': 48, '--switch-knob': 40, '--radio-size': 32, '--badge-h': 36, '--pct-w': 80,
  });
  assert.deepEqual(textScaleValues(m, 1.3).map(([n]) => n), [
    '--text-caption', '--leading-caption', '--text-body', '--leading-body', '--text-title', '--leading-title', '--text-display', '--leading-display', '--leading-read',
    '--control-h-sm', '--control-h', '--icon-sm', '--icon-md', '--switch-w', '--switch-h', '--switch-knob', '--radio-size', '--badge-h', '--pct-w',
  ]);
  // 배율을 따르지 않는 크기는 블록에 없다(툴바·행·랜딩 CTA·누름 최소)
  for (const n of ['--toolbar-h', '--row-h', '--control-h-lg', '--hit-min']) assert.ok(!textScaleValues(m, 2).some(([x]) => x === n), n);
});

test('글자 크기 × 터치: 배율 값이 큰 것만 coarse 뒤에서 다시 쓴다(coarse + 아주 크게 56·48)', () => {
  const m = loadModel(ROOT);
  assert.equal(scaledSize(24, 1.3), 32);
  assert.equal(scaledSize(18, 1.3), 24);
  assert.equal(scaledSize(28, 1.3), 36);
  assert.equal(scaledSize(54, 1.3), 70);
  assert.deepEqual(textScaleCoarseValues(m), [['x-large', [['--control-h-sm', '48px'], ['--control-h', '56px']]]]);
  const tokens = generate(ROOT).files[OUTPUTS.tokens];
  const sec = splitSections(tokens).find((x) => x.name === 'text-scale-coarse');
  assert.ok(sec && sec.text.includes('@media (any-pointer: coarse) {\n  :root:where([data-text-scale="x-large"]) {\n    --control-h-sm: 48px;\n    --control-h: 56px;\n  }\n}'));
});

// ---- (마) 값 → CSS ----
test('cssValue: 그림자·글꼴·알파·이징·길이 0', () => {
  const m = loadModel(ROOT);
  const css = (n, raw) => cssValue(m, m.byName.get(n), raw ?? m.byName.get(n).value);
  assert.equal(css('--shadow-menu'), '0 0 0 1px var(--ref-black-a8), 0 4px 12px rgba(0, 0, 0, 0.14)');
  assert.equal(css('--shadow-menu', m.byName.get('--shadow-menu').dark), 'inset 0 0 0 1px var(--ref-white-a8), 0 4px 12px rgba(0, 0, 0, 0.40)');
  assert.equal(css('--shadow-dialog'), '0 0 0 1px var(--ref-black-a10), 0 16px 40px rgba(0, 0, 0, 0.22)');
  assert.equal(css('--font-sans'), "system-ui, 'Apple SD Gothic Neo', 'Malgun Gothic', 'Noto Sans CJK KR', 'Noto Sans KR', 'Apple Color Emoji', 'Segoe UI Emoji', 'Noto Color Emoji', sans-serif");
  assert.equal(css('--font-mono'), "ui-monospace, 'SF Mono', Menlo, Consolas, 'Cascadia Mono', 'D2Coding', monospace");
  assert.equal(css('--ref-black-a10'), 'rgba(0, 0, 0, 0.10)');
  assert.equal(css('--ref-white-a8'), 'rgba(255, 255, 255, 0.08)');
  assert.equal(css('--ref-gray-965'), '#F3F3F3');
  assert.equal(css('--ease-out'), 'cubic-bezier(0.2, 0, 0, 1)');
  assert.equal(css('--ease-in'), 'cubic-bezier(0.4, 0, 1, 1)');
  assert.equal(css('--icon-stroke'), '1.5px');
  assert.equal(css('--motion-fast'), '100ms');
  assert.equal(css('--weight-strong'), '600');
  assert.equal(css('--z-dialog'), '50');
  assert.equal(css('--edge'), 'var(--space-20)');
  assert.equal(css('--focus'), 'var(--accent-ink)');
});

// ---- (다) 출력 서식 ----
test('생성물: 머리줄·절 표지 순서·서식, 앱에는 reading 없음, Worker에는 text-scale 없음', () => {
  const dir = mkRoot();
  try {
    const { files, siteCss, hash } = generate(dir);
    const tokens = files[OUTPUTS.tokens];
    assert.ok(tokens.startsWith(`${HEADER}\n/* [root] `));
    assert.ok(tokens.endsWith('}\n') && !tokens.endsWith('\n\n') && !tokens.includes('\r'));
    assert.ok(tokens.includes('\n  --space-8: 8px;\n'));
    assert.ok(tokens.includes('  color-scheme: light dark;\n'));
    const appNames = splitSections(tokens).map((s) => s.name);
    assert.deepEqual(appNames, ['root', 'dark-media', 'dark-theme', 'theme-scheme', 'window-inactive', 'text-scale', 'contrast', 'coarse', 'text-scale-coarse', 'reduce']);
    assert.ok(appNames.every((n) => SECTIONS.includes(n)));
    assert.ok(!tokens.includes('data-scale="reading"') && !tokens.includes('--text-hero'));

    const worker = files[OUTPUTS.worker];
    const css = siteCssOf(worker);
    assert.equal(css, siteCss);
    const wkNames = splitSections(css).map((s) => s.name);
    assert.deepEqual(wkNames, ['root', 'dark-media', 'dark-theme', 'theme-scheme', 'window-inactive', 'reading', 'contrast', 'coarse', 'reduce', 'ui', 'site']);
    assert.ok(!css.includes('data-text-scale') && !css.includes('--fg-faint'));
    assert.match(worker, /^\/\* 생성물[^\n]*\*\/\nexport const SITE_CSS = `[^`]*`;\nexport const SITE_CSS_HASH = "[0-9a-f]{16}";\n$/);
    assert.equal(hash, createHash('sha256').update(css, 'utf8').digest('hex').slice(0, 16));
    assert.ok(worker.endsWith(`SITE_CSS_HASH = "${hash}";\n`));

    // 앱·Worker의 같은 이름 절은 주석을 뺀 바이트까지 같다(Worker 배포 CSS는 절 표지 말고 주석이 없다)
    const app = new Map(splitSections(tokens).map((s) => [s.name, s.text]));
    for (const s of splitSections(css)) if (app.has(s.name)) assert.equal(s.text, stripCssComments(app.get(s.name)).replace(/\n+$/, ''), s.name);
    // ui 절은 design/ui.css 그대로, 앱 ui.css와 같다
    assert.equal(files[OUTPUTS.ui], `${HEADER}\n/* [ui] design/ui.css */\n${UI}`);
    assert.equal(splitSections(css).find((s) => s.name === 'ui').text, stripCssComments(`/* [ui] design/ui.css */\n${UI.trimEnd()}`));
    assert.ok(css.includes('\n\n/* [ui] design/ui.css */\n') && css.includes(stripCssComments(`${UI}\n/* [site] worker/src/http/site.css */\n${SITE}`)));
    // 절 사이에는 빈 줄 하나
    assert.ok(!/\n\n\n/.test(tokens) && !/\n\n\n/.test(css));
    // 선언 줄은 모두 들여쓰기 2칸의 배수
    for (const line of tokens.split('\n')) assert.ok(!/^ [^ ]|^ {3}[^ ]/.test(line) || /^ {2}\S|^ {4}\S|^ {6}\S/.test(line), line);
  } finally {
    cleanup(dir);
  }
});

test('생성: 결정적이고 입력 순서에 기대지 않는다', () => {
  const dir = mkRoot();
  try {
    const a = generate(dir);
    const b = generate(dir);
    assert.deepEqual(a.files, b.files);
    assert.equal(a.hash, b.hash);
  } finally {
    cleanup(dir);
  }
});

test('splitSections: 표지 앞 글자는 버리고 절 끝 빈 줄은 뗀다', () => {
  const text = `${HEADER}\n/* [a] 하나 */\n:root {\n  --x: 1;\n}\n\n\n/* [b-c] 둘 */\n.y {}\r\n`;
  assert.deepEqual(splitSections(text), [
    { name: 'a', text: '/* [a] 하나 */\n:root {\n  --x: 1;\n}' },
    { name: 'b-c', text: '/* [b-c] 둘 */\n.y {}' },
  ]);
  assert.deepEqual(splitSections('머리만'), []);
  assert.equal(siteCssOf('아무거나'), null);
});

// ---- (나) --check ----
test('--check: 생성 직후 0, 생성물 한 글자 바꾸면 1', () => {
  const dir = mkRoot();
  try {
    assert.equal(quiet(() => main(['--root', dir])).code, 0);
    for (const rel of Object.values(OUTPUTS)) assert.ok(read(dir, rel).length > 0);
    assert.equal(quiet(() => main(['--check', '--root', dir])).code, 0);

    const p = join(dir, OUTPUTS.tokens);
    const orig = readFileSync(p, 'utf8');
    assert.ok(orig.includes('  --space-8: 8px;'));
    writeFileSync(p, orig.replace('  --space-8: 8px;', '  --space-8: 9px;'));
    const r = quiet(() => main(['--check', '--root', dir]));
    assert.equal(r.code, 1);
    assert.match(r.logs.join('\n'), /app\/src\/styles\/tokens\.css:\d+: DT1: /);
    writeFileSync(p, orig);
    assert.equal(quiet(() => main(['--check', '--root', dir])).code, 0);

    // 생성물이 없어도 1
    rmSync(join(dir, OUTPUTS.ui));
    const miss = quiet(() => main(['--check', '--root', dir]));
    assert.equal(miss.code, 1);
    assert.match(miss.logs.join('\n'), /app\/src\/styles\/ui\.css:0: DT1: 생성물이 없다/);
  } finally {
    cleanup(dir);
  }
});

test('--check: 원천 ui.css가 바뀌었는데 생성물이 그대로면 1, GITHUB_ACTIONS면 ::error 형식', () => {
  const dir = mkRoot();
  try {
    quiet(() => main(['--root', dir]));
    writeFileSync(join(dir, 'design', 'ui.css'), '.x {\n  color: var(--bg);\n}\n');
    const prev = process.env.GITHUB_ACTIONS;
    process.env.GITHUB_ACTIONS = 'true';
    try {
      const r = quiet(() => main(['--check', '--root', dir]));
      assert.equal(r.code, 1);
      assert.match(r.logs[0], /^::error file=app\/src\/styles\/ui\.css,line=\d+::DT1: /);
    } finally {
      if (prev === undefined) delete process.env.GITHUB_ACTIONS;
      else process.env.GITHUB_ACTIONS = prev;
    }
  } finally {
    cleanup(dir);
  }
});

test('--check: Worker 생성물의 공통 절이 앱과 다르면 1(두 생성물이 각자 원천과 같아도)', () => {
  const dir = mkRoot();
  try {
    quiet(() => main(['--root', dir]));
    const p = join(dir, OUTPUTS.worker);
    writeFileSync(p, readFileSync(p, 'utf8').replace('--space-8: 8px;', '--space-8: 9px;'));
    const r = quiet(() => main(['--check', '--root', dir]));
    assert.equal(r.code, 1);
    assert.match(r.logs.join('\n'), /site-css\.generated\.ts:\d+: DT1: /);
  } finally {
    cleanup(dir);
  }
});

test('CLI 인자 오류는 2', () => {
  assert.equal(quiet(() => main(['--nope'])).code, 2);
  assert.equal(quiet(() => main(['--root'])).code, 2);
});

// ---- 원천 오류는 2 ----
const BAD = [
  ['허용 밖 키', 'space', (j) => { j.space['space-8'].$deprecated = true; }, /허용 밖 키 \$deprecated/],
  ['$description 없음', 'space', (j) => { delete j.space['space-8'].$description; }, /\$description/],
  ['알 수 없는 $type', 'space', (j) => { j.space['space-8'].$type = 'typography'; }, /\$type/],
  ['허용 밖 확장 키', 'space', (j) => { j.space['space-8'].$extensions = { 'io.github.chnu-kim.chzzk': { foo: 1 } }; }, /허용 밖 확장 키 foo/],
  ['다른 확장 이름', 'space', (j) => { j.space['space-8'].$extensions = { other: {} }; }, /\$extensions/],
  ['알 수 없는 블록', 'size', (j) => { j.size['row-h'].$extensions['io.github.chnu-kim.chzzk'].overrides.print = { value: 1, unit: 'px' }; }, /알 수 없는 블록 print/],
  ['ref 별칭', 'ref', (j) => { j.ref.blue['54'].$value = '{ref.blue.48}'; }, /ref 토큰은 별칭/],
  ['hex 어긋남', 'ref', (j) => { j.ref.blue['54'].$value.hex = '#0067F0'; }, /변환값/],
  ['hex 형식', 'ref', (j) => { j.ref.blue['54'].$value.hex = '#0067df'; }, /hex는/],
  ['dimension 단위', 'space', (j) => { j.space['space-8'].$value = { value: 0.5, unit: 'rem' }; }, /단위는 px/],
  ['duration 단위', 'motion', (j) => { j.motion['motion-fast'].$value = { value: 1, unit: 's' }; }, /단위는 ms/],
  ['없는 별칭 대상', 'space', (j) => { j.space.edge.$value = '{space.space-99}'; }, /별칭 대상/],
  ['별칭 타입 불일치', 'space', (j) => { j.space.edge.$value = '{ref.white}'; }, /타입/],
  ['별칭 깊이 초과', 'space', (j) => { j.space['gap-label'].$value = '{space.edge}'; j.space.edge.$value = '{space.gap-sibling}'; }, /깊이 2/],
  ['별칭 순환', 'space', (j) => { j.space['space-8'].$value = '{space.edge}'; j.space.edge.$value = '{space.space-8}'; }, /돌고 돈다|깊이 2/],
  ['잎 키(CSS 이름) 중복', 'space', (j) => { j.space['space-9'] = j.space['space-8']; j.space.nested = { 'space-8': j.space['space-8'] }; }, /겹친다/],
  ['이름 규칙', 'space', (j) => { j.space.Bad_Name = j.space['space-8']; }, /규칙/],
  ['최상위 키', 'space', (j) => { j.extra = {}; }, /최상위 키/],
  ['rootless에 reading 없음', 'type', (j) => { delete j.type.text['text-hero'].$extensions['io.github.chnu-kim.chzzk'].overrides; }, /rootless/],
  ['textScale 없음', 'type', (j) => { delete j.type.$extensions; }, /textScale/],
  ['textScale 표지가 true 아님', 'size', (j) => { j.size['icon-sm'].$extensions['io.github.chnu-kim.chzzk'].textScale = 1; }, /true만/],
  ['textScale 표지가 size 밖', 'layout', (j) => { const k = Object.keys(j.layout).find((n) => j.layout[n].$type === 'dimension'); j.layout[k].$extensions = { 'io.github.chnu-kim.chzzk': { textScale: true } }; }, /size 파일/],
  ['대비 쌍의 없는 토큰', 'contrast', (j) => { j.light[0] = ['nope', 'bg', 4.5]; }, /sys 색 토큰 nope/],
  ['대비 쌍 합성 바탕의 없는 토큰', 'contrast', (j) => { j.light[0] = ['fg', 'bg+nope', 4.5]; }, /sys 색 토큰 nope/],
  ['대비 쌍 모양', 'contrast', (j) => { j.light[0] = ['fg', 'bg']; }, /모양/],
  ['Notice 아이콘 쌍 빠짐(T16.5)', 'contrast', (j) => { j.dark = j.dark.filter((p) => !(p[0] === 'warning-ink' && p[1] === 'danger-soft')); }, /Notice 아이콘 쌍 warning-ink \/ danger-soft/],
  ['Notice 아이콘 쌍 기준 미달(T16.5)', 'contrast', (j) => { j.light = j.light.map((p) => (p[0] === 'fg-muted' && p[1] === 'raised' ? [p[0], p[1], 2] : p)); }, /Notice 아이콘 쌍 fg-muted \/ raised/],
  ['폰트 이름 주입', 'type', (j) => { j.type.font['font-sans'].$value[1] = "x'; } body { display:none"; }, /안전하지 않다/],
];
for (const [label, file, fn, re] of BAD) {
  test(`원천 오류는 2: ${label}`, () => {
    const dir = mkRoot();
    try {
      mutate(dir, file, fn);
      const r = quiet(() => main(['--root', dir]));
      assert.equal(r.code, 2, r.logs.join('\n'));
      assert.match(r.errs.join('\n'), re);
      assert.equal(quiet(() => main(['--check', '--root', dir])).code, 2);
    } finally {
      cleanup(dir);
    }
  });
}

test('원천 파일이 없거나 JSON이 깨지면 2', () => {
  const dir = mkRoot();
  try {
    rmSync(join(dir, 'design', 'tokens', 'layer.tokens.json'));
    assert.match(quiet(() => main(['--root', dir])).errs.join('\n'), /layer\.tokens\.json: 파일이 없다/);
    writeFileSync(join(dir, 'design', 'tokens', 'layer.tokens.json'), '{ 깨짐');
    const r = quiet(() => main(['--root', dir]));
    assert.equal(r.code, 2);
    assert.match(r.errs.join('\n'), /JSON을 읽을 수 없다/);
  } finally {
    cleanup(dir);
  }
});

// ---- (바) 입력 CSS 제약 ----
test('design/ui.css가 없으면 2', () => {
  const dir = mkRoot({ ui: null });
  try {
    const r = quiet(() => main(['--root', dir]));
    assert.equal(r.code, 2);
    assert.match(r.errs.join('\n'), /design\/ui\.css: 파일이 없다/);
  } finally {
    cleanup(dir);
  }
});

for (const [label, ch] of [['백틱', '`'], ['백슬래시', '\\'], ['$', '$'], ['<', '<']]) {
  test(`SITE_CSS에 ${label}가 있으면 2`, () => {
    const dir = mkRoot({ ui: `.x {\n  content: "a${ch}b";\n}\n` });
    try {
      const r = quiet(() => main(['--root', dir]));
      assert.equal(r.code, 2);
      assert.match(r.errs.join('\n'), /백틱·백슬래시·\$·</);
      assert.equal(quiet(() => main(['--check', '--root', dir])).code, 2);
    } finally {
      cleanup(dir);
    }
  });
}

for (const bad of ['@import "x.css";', '.x { background: url(a.png); }']) {
  test(`SITE_CSS에 ${bad.slice(0, 7)}가 있으면 2`, () => {
    const dir = mkRoot({ ui: `${bad}\n` });
    try {
      assert.equal(quiet(() => main(['--root', dir])).code, 2);
    } finally {
      cleanup(dir);
    }
  });
}

test('CRLF 원문도 LF로 다룬다', () => {
  const dir = mkRoot({ ui: '.x {\r\n  color: var(--fg);\r\n}\r\n' });
  try {
    const { files } = generate(dir);
    assert.ok(!Object.values(files).some((t) => t.includes('\r')));
    assert.equal(files[OUTPUTS.ui], `${HEADER}\n/* [ui] design/ui.css */\n${UI}`);
  } finally {
    cleanup(dir);
  }
});

// 사이트 개편 css-unused-components: Worker ui 절은 앱 전용 컴포넌트 규칙을 뺀다
test('pruneCss: 모든 선택자가 뺄 클래스를 품은 규칙만 빼고, @media 안도 같고, 빈 묶음은 빼고, @keyframes·섞인 목록은 둔다', async () => {
  const { pruneCss } = await import('./tokens.mjs');
  const css = [
    '/* 머리 */',
    '.btn { a: 1; }',
    '.menu, .menu-item { b: 2; }',
    '.btn, .menu { c: 3; }',
    '.menus { d: 4; }',
    '.x:is([a], [b]) .menu, .menu * { i: 9; }',
    '.x:is(.menu, [b]), .btn { j: 10; }',
    '@keyframes spin { to { e: 5; } }',
    '@media (x) {',
    '  .menu { f: 6; }',
    '}',
    '@media (y) {',
    '  .menu { g: 7; }',
    '  .btn { h: 8; }',
    '}',
    '',
  ].join('\n');
  const out = pruneCss(css, ['menu', 'menu-item']);
  assert.ok(out.includes('.btn { a: 1; }'));
  assert.ok(!out.includes('b: 2'), '모두 뺄 클래스인 목록');
  assert.ok(out.includes('.btn, .menu { c: 3; }'), '섞인 목록은 둔다');
  assert.ok(out.includes('.menus { d: 4; }'), '이름이 더 긴 클래스는 다른 클래스다');
  assert.ok(!out.includes('i: 9'), ':is(a, b) 안의 쉼표로 선택자를 나누지 않는다');
  assert.ok(out.includes('j: 10'), '괄호 밖 쉼표로 나눈 섞인 목록은 둔다');
  assert.ok(out.includes('@keyframes spin { to { e: 5; } }'));
  assert.ok(!out.includes('@media (x)'), '비게 된 @media는 뺀다');
  assert.ok(out.includes('@media (y) {') && out.includes('.btn { h: 8; }') && !out.includes('g: 7'));
  assert.equal((out.match(/\{/g) ?? []).length, (out.match(/\}/g) ?? []).length);
});

test('stripCssComments: 절 표지(0열 한 줄)만 남기고 다른 주석과 그 빈 줄을 뺀다', async () => {
  const { stripCssComments } = await import('./tokens.mjs');
  const src = '/* [site] a.css */\n/* 설명 */\n.a {\n  b: 1; /* 꼬리 */\n}\n\n\n/* 여러\n   줄 */\n.c { d: 2; }\n  /* [x] 들여 쓴 표지는 표지가 아니다 */\n';
  assert.equal(stripCssComments(src), '/* [site] a.css */\n.a {\n  b: 1;\n}\n\n.c { d: 2; }\n');
});

test('CSS 크기 상한은 UTF-8 바이트로 센다(한국어 한 글자 = 3바이트)', async () => {
  const { cssBytes } = await import('./tokens.mjs');
  assert.equal(cssBytes('a'), 1);
  assert.equal(cssBytes('가'), 3);
  assert.equal(cssBytes('/* 가나 */'), 12);
});

test('실제 Worker CSS: 뺀 클래스가 화면 코드에 없고 크기 상한 안이다', async () => {
  const { unusedClassErrors, SITE_CSS_BUDGET, siteCssOf, cssBytes, ROOT: R } = await import('./tokens.mjs');
  const { readFileSync: rf } = await import('node:fs');
  const { join: j } = await import('node:path');
  assert.deepEqual(unusedClassErrors(R), []);
  const css = siteCssOf(rf(j(R, 'worker/src/http/site-css.generated.ts'), 'utf8'));
  assert.ok(css !== null && cssBytes(css) <= SITE_CSS_BUDGET, `${css === null ? 'null' : cssBytes(css)}`);
  // 배포 CSS에는 절 표지 말고 주석이 없다
  assert.equal((css.match(/\/\*/g) ?? []).length, (css.match(/^\/\* \[[a-z0-9-]+\] .*\*\/$/gm) ?? []).length);
});

// UI 개편 M9b(개정 13 ①): 층 순서. 열린 메뉴는 토스트 위(토스트가 방금 연 메뉴 항목을 덮어 누를 수 없으면 안 된다, WCAG 2.4.11),
// 대화상자·scrim은 그대로 가장 위다
test('층 순서: --z-sticky < --z-drop < --z-toast < --z-menu < --z-dialog', () => {
  const layer = JSON.parse(readFileSync(join(ROOT, 'design/tokens/layer.tokens.json'), 'utf8')).layer;
  const v = (k) => layer[k].$value;
  assert.ok(v('z-sticky') < v('z-drop'));
  assert.ok(v('z-drop') < v('z-toast'));
  assert.ok(v('z-toast') < v('z-menu'), '메뉴가 토스트 위여야 한다');
  assert.ok(v('z-menu') < v('z-dialog'), '대화상자가 가장 위여야 한다');
});

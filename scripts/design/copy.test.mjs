// design-copy(copy.mjs) 단위 테스트. 임시 루트에 최소 사본을 만들어 규칙마다 통과·위반 씨앗을 본다.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { toEntries, validateAllow } from './allow.mjs';
import {
  ROOT,
  allStrings,
  check,
  deckEntries,
  errorEntries,
  glossaryParity,
  installerLiterals,
  loadTerms,
  nsisUnescape,
  parseDocKeys,
  parseGlossaryTable,
  parseNewCopyPairs,
  mdLiteral,
  quotedForeignName,
  inForeignSettingPath,
  tokenize,
  linkParticleIssues,
  toastTargetIssues,
  TOAST_TARGET_TEST,
  engineFixViolations,
  loginPairIssues,
  rustStrings,
  receiveViolations,
  liveGroupViolations,
  watchTermViolations,
  staleReceiveQuotes,
} from './copy.mjs';

const REAL_TERMS = readFileSync(join(ROOT, 'design/copy/terms.json'), 'utf8');
const REAL_CONTENT = readFileSync(join(ROOT, 'docs/design/system/content.md'), 'utf8').replace(/\r\n/g, '\n');
/** §5 앞까지만 자른 content.md(용어집 §4만 있고 §15 쌍은 없다) */
const MD_GLOSSARY_ONLY = REAL_CONTENT.slice(0, REAL_CONTENT.indexOf('\n## 5. '));

function mkRoot(files = {}) {
  const d = mkdtempSync(join(tmpdir(), 'ds-copy-'));
  const all = { 'design/copy/terms.json': REAL_TERMS, 'docs/design/system/content.md': MD_GLOSSARY_ONLY, ...files };
  for (const [rel, text] of Object.entries(all)) {
    mkdirSync(dirname(join(d, rel)), { recursive: true });
    writeFileSync(join(d, rel), text);
  }
  return d;
}

const ko = (body) => ({ 'app/src/lib/copy/ko.ts': `export const ko = {\n${body}\n} as const;\n` });
const run = (files) => check(mkRoot(files), { checkRefs: false });
const rules = (v) => v.map((x) => x.rule);
const has = (v, rule, text) => v.some((x) => x.rule === rule && (text === undefined || x.text === text));

// ---------------------------------------------------------------------------
// 토크나이저·deck 파서
// ---------------------------------------------------------------------------

test('tokenize: 주석은 건너뛰고 문자열 이스케이프를 푼다', () => {
  const toks = tokenize("// '주석'\n/* \"블록\"\n주석 */ const a = '한\\n글' + \"b\\u0041\";");
  const strs = toks.filter((t) => t.t === 'str');
  assert.deepEqual(strs.map((t) => t.v), ['한\n글', 'bA']);
  assert.equal(strs[0].line, 3);
});

test('tokenize: 템플릿의 ${n}은 {n}으로, 식은 {expr}로 정규화하고 식 안 문자열은 inner에 둔다', () => {
  const [t] = tokenize('`${n}개 · ${a ?? "저장 폴더"}가 있어요`');
  assert.equal(t.v, '{n}개 · {expr}가 있어요');
  assert.equal(t.tpl, true);
  assert.deepEqual(t.inner.map((x) => x.v), ['저장 폴더']);
});

test('tokenize: 정규식 리터럴 안의 따옴표가 문자열을 열지 않는다', () => {
  const toks = tokenize("const re = /[\"']+/g; const s = '값';");
  assert.deepEqual(toks.filter((t) => t.t === 'str').map((t) => t.v), ['값']);
});

test('tokenize: 객체 키 자리와 import 경로 문자열은 표시되고 allStrings에서 빠진다', () => {
  const toks = tokenize("import x from '../a';\nconst o = { 'k.a': '값', b: cond ? '예' : '아니오' };");
  assert.deepEqual(allStrings(toks).map((t) => t.v), ['값', '예', '아니오']);
});

test('deckEntries: 평평한 키와 중첩 객체 경로, 함수 몸통의 템플릿', () => {
  const src = `export const COPY = {
  siteName: 'VOD 클립 다운로더',
  'a.b': '값 하나',
  artifact: { dmg: 'macOS', deb: "Linux" },
  signedInAs: (name: string): string => \`\${name} 채널로 로그인했어요.\`,
  version: (v: string, d: string | null): string => (d === null ? \`최신 \${v}\` : \`최신 \${v} · \${d}\`),
  longer: '앞 ' +
    '뒤',
} as const;
export const NOTICE_SHORT = '비공식 도구예요';
`;
  const e = deckEntries(src);
  const byKey = (k) => e.filter((x) => x.key === k).map((x) => x.value);
  assert.deepEqual(byKey('siteName'), ['VOD 클립 다운로더']);
  assert.deepEqual(byKey('a.b'), ['값 하나']);
  assert.deepEqual(byKey('artifact.dmg'), ['macOS']);
  assert.deepEqual(byKey('artifact.deb'), ['Linux']);
  assert.deepEqual(byKey('signedInAs'), ['{name} 채널로 로그인했어요.']);
  assert.deepEqual(byKey('version'), ['최신 {v}', '최신 {v} · {d}']);
  assert.deepEqual(byKey('longer'), ['앞 ', '뒤']);
  assert.deepEqual(byKey('NOTICE_SHORT'), ['비공식 도구예요']);
  assert.equal(e.find((x) => x.key === 'signedInAs').line, 5);
});

test('errorEntries: copy(title, body) 호출을 case 코드별 합성 키로 뽑는다', () => {
  const src = `function copy(title: string, body: string) { return { title, body }; }
export function errorCopy(e) {
  switch (e.code) {
    case 'invalidUrl':
      return copy('주소가 아니에요', '영상 주소를 확인해 주세요.', ['retry']);
    case 'http': {
      return copy(s ? \`문제예요 (\${s})\` : '문제예요', body);
    }
  }
}`;
  const e = errorEntries(src);
  assert.deepEqual(e.map((x) => x.key), ['errors.invalidUrl.title', 'errors.invalidUrl.body', 'errors.http.title', 'errors.http.title']);
  assert.equal(e[1].value, '영상 주소를 확인해 주세요.');
});

// ---------------------------------------------------------------------------
// 용어집 패리티(terms.json ↔ content.md §4): 허용 목록 없이 통과해야 한다
// ---------------------------------------------------------------------------

test('parseGlossaryTable: 굵게·백틱을 벗기고 괄호 안 쉼표는 구분자로 보지 않는다', () => {
  const md = '## 4. 용어집\n\n| 개념 | 쓰는 말 | 쓰지 않는 말 | 비고 |\n|---|---|---|---|\n| **행위** | **받다** | 다운로드하다, `.part`(문구에), 값(단독, 입력칸 밖), "허가된" | x |\n\n## 5. 다음\n';
  const rows = parseGlossaryTable(md);
  assert.deepEqual(rows[0], { concept: '행위', avoid: ['다운로드하다', '.part(문구에)', '값(단독, 입력칸 밖)', '허가된'], line: 5 });
});

test('저장소의 terms.json과 content.md §4 표가 행 단위로 같다(양방향 패리티)', () => {
  const terms = loadTerms(ROOT);
  assert.deepEqual(glossaryParity(ROOT, terms), []);
  assert.equal(terms.glossary.length, parseGlossaryTable(REAL_CONTENT).length);
});

test('용어집 패리티: 표에만 있는 행·json에만 있는 쓰지 않는 말을 각각 잡는다', () => {
  const t = JSON.parse(REAL_TERMS);
  t.glossary.pop();
  t.glossary[0].avoid.push('없는말');
  t.patterns['없는말'] = null;
  const v = check(mkRoot({ 'design/copy/terms.json': JSON.stringify(t) }), { checkRefs: false });
  const msgs = v.filter((x) => x.rule === 'DC1').map((x) => x.msg).join('\n');
  assert.match(msgs, /용어집 행이 terms\.json glossary에 없다/);
  assert.match(msgs, /terms\.json의 쓰지 않는 말이 content\.md §4 표에 없다/);
});

test('loadTerms: patterns에 없는 avoid 항목은 입력 오류(throw)다', () => {
  const t = JSON.parse(REAL_TERMS);
  delete t.patterns['링크'];
  assert.throws(() => check(mkRoot({ 'design/copy/terms.json': JSON.stringify(t) })), /patterns에 "링크" 키가 없다/);
  assert.throws(() => check(mkRoot({ 'design/copy/terms.json': '{' })), /JSON이 깨졌다/);
});

// ---------------------------------------------------------------------------
// 글자 규칙: 깨끗한 deck은 0, 씨앗은 규칙별로 잡힌다
// ---------------------------------------------------------------------------

test('깨끗한 deck은 위반 0', () => {
  const v = run(
    ko(`  'app.title': 'VOD 클립 다운로더',
  'url.label': '영상 주소',
  'card.download': '다운로드',
  'dialog.cancel.title': '‘{title}’ 다운로드를 취소할까요?',
  'dialog.cancel.body': '{size}까지 다운로드했어요. 취소하면 완료되지 않은 파일이 지워지고 되돌릴 수 없어요.',
  'action.cancel': '취소…',
  'job.status.paused': '일시정지됨',
  'list.group.stopped': '완료되지 않음 {n}',
  'toast.copyFailed': '복사하지 못했어요',
  'a11y.more': '‘{title}’ 더 보기',
  'update.banner': '새 버전이 있어요: {version}',`),
  );
  assert.deepEqual(v, []);
});

test('selftest 씨앗: ko.ts 끝의 top-level 리터럴 "클릭하세요"가 잡힌다(deck 밖 리터럴 포함)', () => {
  const src = `export const ko = {\n  'app.title': 'VOD 클립 다운로더',\n} as const;\nexport const selftestSeed = '여기를 클릭하세요';\n`;
  const v = run({ 'app/src/lib/copy/ko.ts': src });
  assert.ok(has(v, 'DC1', '여기를 클릭하세요'));
  assert.ok(has(v, 'DC2', '여기를 클릭하세요'));
  assert.ok(v.every((x) => x.file === 'app/src/lib/copy/ko.ts' && x.line === 4 || x.rule === 'DC11'));
});

const SEEDS = [
  ['DC1 클릭', "'a.x': '여기를 클릭해요'", 'DC1'],
  ['DC1 우리', "'a.x': '우리가 도와요'", 'DC1'],
  ['DC1 용어집(링크)', "'a.x': '링크를 복사해요'", 'DC1'],
  ['DC1 용어집(허가된)', "'a.x': '허가된 채널이에요'", 'DC1'],
  ['DC1 공식 앱', "'a.x': '공식 앱이에요'", 'DC1'],
  ['DC1 감탄사', "'a.x': '아, 안 됐어요'", 'DC1'],
  ['DC1 잠시 후', "'a.x': '잠시 후 다시 해 주세요'", 'DC1'],
  ['DC2 합니다체', "'a.x': '완료되었습니다'", 'DC2'],
  ['DC2 하세요', "'a.x': '확인하세요'", 'DC2'],
  ['DC2 해주세요 붙임', "'a.x': '확인해주세요'", 'DC2'],
  ['DC2 상태 키 어요', "'job.status.x': '대기 중 · 곧 시작해요'", 'DC2'],
  ['DC3 변수 뒤 조사', "'a.x': '새 버전 {version}이 있어요'", 'DC3'],
  ['DC3 이중 표기', "'a.x': '영상을(를) 받아요'", 'DC3'],
  ['DC4 숫자+단위', "'a.x': '최대 40초쯤 걸려요'", 'DC4'],
  ['DC4 용량', "'a.x': '약 7.8GB를 받아요'", 'DC4'],
  ['DC5 세 점', "'a.x': '불러오는 중...'", 'DC5'],
  ['DC5 느낌표', "'a.x': '다 됐어요!'", 'DC5'],
  ['DC5 직선 따옴표', "'a.x': \"'{title}' 받기\"", 'DC5'],
  ['DC5 제목 끝 마침표', "'a.title': '받기를 마쳤어요.'", 'DC5'],
  ['DC5 본문 끝 마침표 없음', "'a.body': '다시 해 주세요'", 'DC5'],
  ['DC5 물음표', "'a.x': '열리지 않나요?'", 'DC5'],
  ['DC5 진행 말줄임', "'a.x': '불러오는 중…'", 'DC5'],
  ['DC5 괄호 앞 공백', "'a.x': '이름 (선택)'", 'DC5'],
  ['DC5 화살표', "'a.x': '설정 → 보기'", 'DC5'],
  ['DC7 번호', "'a.x': '1. 먼저 열어 주세요'", 'DC7'],
  ['DC8 title에 코드', "'a.title': '오류 코드 404'", 'DC8'],
  ['DC9 OS 문자열', "'a.x': 'Finder에서 보여 줘요'", 'DC9'],
  ['DC11 복합어 띄어쓰기', "'a.x': '이어 받기'", 'DC11'],
  ['DC11 키 접미 tip', "'a.tip': '도움이 돼요'", 'DC11'],
  ['DC11 쉼표로 시작', "'a.x': ', 네이버 로그인 정보'", 'DC11'],
  ['DC11 식별자만', "'a.x': '.mp4'", 'DC11'],
  ['DC12 a11y 어순', "'a11y.x': '더 보기 ‘{title}’'", 'DC12'],
  ['DC12 auth 로그인 정보', "'auth.x': '로그인 정보를 확인해요'", 'DC12'],
  ['DC12 revoked 관리자', "'auth.revoked.body': '관리자가 끊었어요.'", 'DC12'],
  ['DC12 하루 상한 받는 수(C-84-1)', "'auth.dailyLimit.body': '하루에 받는 수가 정해져 있어요.'", 'DC12'],
  ['DC12 하루 상한 다운로드(C-84-1)', "'auth.dailyLimit.title': '오늘은 다운로드할 수 없어요'", 'DC12'],
  ['DC12 파일 이름 규칙 길이에 바이트(DC-76 76-5)', "'settings.fileNameTemplate.error.tooLong': '규칙이 너무 길어요. {max}바이트 안으로 줄여 주세요.'", 'DC12'],
  ['DC12 파일 이름 규칙 길이에 숫자(DC-76 76-5)', "'settings.fileNameTemplate.error.tooLong': '규칙이 너무 길어요. 200 안으로 줄여 주세요.'", 'DC12'],
  ['DC12 다른 채널로 로그인(C-84-6)', "'auth.blocked.body': '다른 채널로 로그인해 주세요.'", 'DC12'],
  ['DC5 업데이트 결과 마침표(C-35-3)', "'settings.about.checkOffline': '로그인 서버에 연결할 수 없어 확인하지 못했어요.'", 'DC5'],
  ['DC5 폴더 바꾸기 대상 없음(C-35-1)', "'action.changeFolder': '변경…'", 'DC5'],
];
for (const [name, line, rule] of SEEDS) {
  test(`씨앗: ${name}`, () => {
    const v = run(ko(`  ${line},`));
    assert.ok(rules(v).includes(rule), `${rule} 없음: ${JSON.stringify(v)}`);
  });
}

test('통과 짝: 비공식·마세요·해 주세요·dialog 제목 물음표·opensWindow 말줄임·주소 예시 말줄임', () => {
  const v = run(
    ko(`  'badge.x': '비공식 도구',
  'a.body': '하지 마세요.',
  'b.body': '다시 해 주세요.',
  'dialog.x.title': '닫을까요?',
  'action.change': '변경…',
  'url.hint': 'chzzk.naver.com/video/… 또는 …/clips/…',
  'c.body': '새 버전 {version}에서 다운로드해요.',
  'd.x': '라이브 주소는 다운로드할 수 없어요',
  'e.x': '성인 인증이 필요해요',
  'f.x': '처음부터 다시 다운로드',
  'g.x': '일시정지',
  'h.x': '설정 폴더 열기',
  'settings.about.checkOffline': '로그인 서버에 연결할 수 없어 확인하지 못했어요',
  'action.changeFolder': '저장 폴더 변경…',`),
  );
  assert.deepEqual(v.filter((x) => x.rule !== 'DC11'), []);
});

test('DC5 쉘 명령 상수는 따옴표 검사에서 뺀다', () => {
  const v = run(ko(`  'mac.xattr': 'xattr -dr com.apple.quarantine "/Applications/VOD 클립 다운로더.app"',`));
  assert.deepEqual(v.filter((x) => x.rule === 'DC5'), []);
});

test('DC5 join(\', \')와 DC4 toLocaleString 직접 호출은 소스에서 잡는다', () => {
  const v = run({
    'app/src/lib/copy/ko.ts': "export const ko = { 'a.x': '값' } as const;\nexport const j = parts.join(', ');\nexport const n = (x: number) => x.toLocaleString('en-US');\n",
  });
  assert.ok(has(v, 'DC5', "join(', ')"));
  assert.ok(has(v, 'DC4', 'toLocaleString'));
});

test('DC9 platform 분기 객체 안의 OS 문자열은 통과한다', () => {
  const v = run(ko(`  platform: { macos: { reveal: 'Finder에서 보기' }, other: { reveal: '폴더에서 보기' } },`));
  assert.deepEqual(v.filter((x) => x.rule === 'DC9'), []);
});

test('DC11 값이 같은 키: 둘째부터 위반이고 템플릿 둘 이상인 키는 대상이 아니다', () => {
  const v = run(ko(`  'a.close': '닫기',\n  'b.close': '닫기',\n  'c.fn': (n) => (n ? '예' : '아니오'),`));
  assert.ok(has(v, 'DC11', 'b.close'));
  assert.ok(!has(v, 'DC11', 'a.close'));
  assert.ok(!has(v, 'DC11', 'c.fn'));
});

test('DC11 미참조 키: 다른 소스가 문자열·동적 접두로 쓰는 키는 통과, 안 쓰는 키는 위반', () => {
  const root = mkRoot({
    ...ko(`  'used.a': '쓰는 말',\n  'dyn.word.x': '동적으로 써요',\n  'dead.key': '안 써요',`),
    'app/src/lib/x.ts': "import { t } from './copy/ko';\nexport const a = t('used.a');\nexport const b = (w: string) => t(`dyn.word.${w}`);\n",
  });
  const v = check(root);
  assert.ok(has(v, 'DC11', 'dead.key'));
  assert.ok(!has(v, 'DC11', 'used.a'));
  assert.ok(!has(v, 'DC11', 'dyn.word.x'));
});

test('DC11 Worker deck: COPY.경로 참조와 중첩 객체 통째 참조를 인식한다', () => {
  const root = mkRoot({
    'worker/src/http/copy.ts': "export const COPY = {\n  siteName: 'VOD 클립 다운로더',\n  artifact: { dmg: 'macOS', deb: 'Linux' },\n  gone: '안 써요',\n} as const;\n",
    'worker/src/http/x.ts': "import { COPY } from './copy';\nexport const a = COPY.siteName + COPY.artifact[kind];\n",
  });
  const v = check(root);
  assert.ok(has(v, 'DC11', 'gone'));
  assert.ok(!has(v, 'DC11', 'siteName'));
  assert.ok(!has(v, 'DC11', 'artifact.dmg'));
});

test('DC6 두 deck의 공통 상수가 다르면 잡는다', () => {
  const ok = run({
    ...ko("  'app.title': 'VOD 클립 다운로더',"),
    'worker/src/http/copy.ts': "export const COPY = { siteName: 'VOD 클립 다운로더' } as const;\n",
  });
  assert.ok(!has(ok, 'DC6'));
  const bad = run({
    ...ko("  'app.title': 'VOD 클립 다운로더',"),
    'worker/src/http/copy.ts': "export const COPY = { siteName: '치지직 내려받기' } as const;\n",
  });
  assert.ok(has(bad, 'DC6', 'app.title'));
});

// ---------------------------------------------------------------------------
// errors.ts
// ---------------------------------------------------------------------------

test('errors.ts: title·body 합성 키에 DC5·DC8 역할 규칙을 적용하고 apiMessage 유입을 잡는다', () => {
  const src = `function copy(title: string, body: string, actions: string[]) { return { title, body, actions }; }
export function errorCopy(e) {
  switch (e.code) {
    case 'http':
      return copy('요청이 거절됐어요 (HTTP 404)', '잠시 뒤 다시 시도해 주세요', []);
    case 'api': {
      const body = p?.apiMessage?.trim() ? p.apiMessage : '문제예요.';
      return copy('거절했어요', body, []);
    }
  }
}`;
  const v = run({ 'app/src/lib/copy/errors.ts': src });
  assert.ok(has(v, 'DC8', '요청이 거절됐어요 (HTTP 404)'));
  assert.ok(has(v, 'DC8', 'apiMessage'));
  assert.ok(has(v, 'DC5', '잠시 뒤 다시 시도해 주세요'));
});

// ---------------------------------------------------------------------------
// help/*.md
// ---------------------------------------------------------------------------

test('help/*.md: 웹 deck(합쇼체) 규칙. DC1이 적용되고 해요체는 DC2, ~하세요는 통과, DC7(번호)은 적용되지 않는다', () => {
  const v = run({
    'help/a.md': '# 도움말\n\n1. 링크를 열어 주세요.\n2. 확인해요.\n3. 확인하세요.\n\n```\n링크 코드 블록은 안 본다\n```\n',
  });
  assert.ok(v.some((x) => x.file === 'help/a.md' && x.rule === 'DC1' && x.line === 3));
  assert.ok(v.some((x) => x.file === 'help/a.md' && x.rule === 'DC2' && x.line === 4));
  assert.ok(!v.some((x) => x.file === 'help/a.md' && x.line === 5));
  assert.ok(!v.some((x) => x.file === 'help/a.md' && (x.rule === 'DC7' || x.line > 6)));
});

// ---------------------------------------------------------------------------
// 웹·앱 deck 분리(ADR-0034)
// ---------------------------------------------------------------------------

test('deck 분리: 웹 원천(copy.ts·site/)의 해요체는 DC2, 앱 원천(ko.ts)의 합쇼체 ~하세요는 DC2', () => {
  const web = run({ 'worker/src/http/copy.ts': "export const COPY = { a: { body: '다시 로그인해 주세요. 끝났어요.' } } as const;\n" });
  assert.ok(has(web, 'DC2'));
  const webOk = run({ 'worker/src/http/copy.ts': "export const COPY = { a: { body: '다시 로그인하세요. 끝났습니다. 필요한 것만 받습니다.' } } as const;\n" });
  assert.ok(!has(webOk, 'DC2'));
  const site = run({ 'site/docs/x.md': '# 설치\n\n받으면 돼요.\n' });
  assert.ok(site.some((x) => x.file === 'site/docs/x.md' && x.rule === 'DC2' && x.line === 3));
  const app = run(ko("  'toast.done': '다시 시도하세요',"));
  assert.ok(has(app, 'DC2'));
  const appOk = run(ko("  'toast.done': '다시 시도해 주세요',"));
  assert.ok(!has(appOk, 'DC2'));
});

test('웹 제목·라벨과 md 제목은 명사형: ‘다’·‘요’로 끝나면 DC5, ‘필요’·‘중요’는 통과', () => {
  const v = run({ 'worker/src/http/copy.ts': "export const COPY = { gone: { title: '주소가 만료되었습니다' }, upd: { title: '업데이트 필요' }, x: { label: '정리했어요' } } as const;\n" });
  assert.ok(has(v, 'DC5', '주소가 만료되었습니다'));
  assert.ok(has(v, 'DC5', '정리했어요'));
  assert.ok(!v.some((x) => x.text === '업데이트 필요'));
  const md = run({ 'site/docs/x.md': '# 설치하기\n\n## 받는 방법이에요\n\n본문입니다.\n' });
  assert.ok(md.some((x) => x.file === 'site/docs/x.md' && x.rule === 'DC5' && x.line === 3));
  assert.ok(!md.some((x) => x.line === 1 || x.line === 5));
});

test('DC6 사실 상수: 비공식 고지는 deck마다 문체가 달라도 되지만 사실 낱말이 빠지면 잡는다', () => {
  const app = ko("  'app.title': 'VOD 클립 다운로더',\n  'notice.unofficial': 'VOD 클립 다운로더는 네이버나 치지직과 관련 없는 비공식 도구예요. NAVER Corp.',");
  const same = run({ ...app, 'worker/src/http/copy.ts': "export const COPY = { siteName: 'VOD 클립 다운로더', notice: { unofficial: 'VOD 클립 다운로더는 네이버나 치지직이 만들거나 보증하지 않은 비공식 도구입니다. NAVER Corp.의 상표입니다.' } } as const;\n" });
  assert.ok(!has(same, 'DC6'));
  // 웹 쪽 사실 낱말(WEB_FACT_WORDS): 앱 값과 상관없이 웹 긴 고지에 ‘보증’·‘상표입니다’가 있어야 한다
  const soft = run({ ...app, 'worker/src/http/copy.ts': "export const COPY = { siteName: 'VOD 클립 다운로더', notice: { unofficial: 'VOD 클립 다운로더는 네이버나 치지직과 관련 없는 비공식 도구입니다. NAVER Corp.의 상표일 수 있습니다.' } } as const;\n" });
  assert.ok(soft.some((x) => x.rule === 'DC6' && /보증·상표입니다/.test(x.msg)));
  const missing = run({ ...app, 'worker/src/http/copy.ts': "export const COPY = { siteName: 'VOD 클립 다운로더', notice: { unofficial: 'VOD 클립 다운로더는 치지직과 관련 없는 도구입니다. NAVER Corp.' } } as const;\n" });
  assert.ok(has(missing, 'DC6', 'NOTICE_UNOFFICIAL'));
});

test('법률 예외: site/legal/ 안의 ‘제3자 제공’은 통과, 그 밖의 웹 원천에서는 용어집 위반이다', () => {
  const legal = run({ 'site/legal/privacy.md': '# 개인정보 처리방침\n\n제3자 제공은 하지 않습니다.\n' });
  assert.ok(!legal.some((x) => x.file === 'site/legal/privacy.md'));
  const doc = run({ 'site/docs/x.md': '# 계정\n\n제3자 제공은 하지 않습니다.\n' });
  assert.ok(doc.some((x) => x.file === 'site/docs/x.md' && x.line === 3));
});

test('mdLiteral: 표지·링크 주소·이미지 이름을 떼고 글자만 남긴다', () => {
  assert.deepEqual(mdLiteral('## 설치 방법 {#install}'), { v: '설치 방법', heading: true });
  assert.deepEqual(mdLiteral('- [설치 파일](/download)을 받으세요.'), { v: '설치 파일을 받으세요.', heading: false });
  assert.deepEqual(mdLiteral('![받기 목록 화면](jobs.png "받기 목록")'), { v: '받기 목록 화면 받기 목록', heading: false });
  assert.deepEqual(mdLiteral('> [!주의] **덮어쓰지** 않습니다.'), { v: '덮어쓰지 않습니다.', heading: false });
  assert.deepEqual(mdLiteral('| 이름 | 뜻 |'), { v: '이름 뜻', heading: false });
  assert.deepEqual(mdLiteral('|---|---|'), { v: '', heading: false });
});

// ---------------------------------------------------------------------------
// terms.json allow
// ---------------------------------------------------------------------------

test('terms.json allow: 키와 말이 맞는 위반만 건너뛴다', () => {
  const seed = ko("  'url.pasteHint': '{paste}로 붙여넣으면 바로 불러와요',\n  'other.hint': '{paste}로 붙여넣어요',");
  const v = run(seed);
  assert.ok(!has(v, 'DC3', '{paste}로 붙여넣으면 바로 불러와요'));
  assert.ok(has(v, 'DC3', '{paste}로 붙여넣어요'));
});

test('문서 원천의 앱 버튼 인용: 말줄임 라벨([변경…])은 통과, 앱에 말줄임 판만 있는데 떼면 DC5, 말줄임 없는 판도 있으면 통과', () => {
  const app = ko("  'folder.change': '변경…',\n  'account.logout': '로그아웃…',\n  'dialog.logout.confirm': '로그아웃',");
  const v = run({ ...app, 'help/a.md': '# 도움말\n\n1. [변경…]을 누르세요.\n2. [변경]을 누르세요.\n3. 확인 창에서 [로그아웃]을 누르세요.\n4. 끝에 … 붙이기.\n' });
  const at = (line) => v.filter((x) => x.file === 'help/a.md' && x.line === line).map((x) => x.rule);
  assert.deepEqual(at(3), []);
  assert.deepEqual(at(4), ['DC5']);
  assert.ok(v.some((x) => x.line === 4 && x.msg.includes('[변경…]')));
  assert.deepEqual(at(5), []);
  // 인용 밖의 말줄임은 여전히 DC5다
  assert.deepEqual(at(6), ['DC5']);
});

test('문서 원천의 운영체제 설정 경로(FOREIGN_SETTING_PATHS) 안 낱말만 용어집을 건너뛴다(UI 개편 E-4, M14 리뷰 D3)', () => {
  const path = '시스템 설정 › 일반 › 소프트웨어 업데이트';
  assert.equal(inForeignSettingPath(`${path}에서 여세요`, path.indexOf('소프트웨어'), 5), true);
  assert.equal(inForeignSettingPath('소프트웨어를 지우세요', 0, 5), false);
  const v = run({ 'help/e.md': `# 엔진\n\n${path}에서 macOS를 최신으로 업데이트하세요.\n\n다른 소프트웨어를 닫으세요.\n` });
  const at = (line) => v.filter((x) => x.file === 'help/e.md' && x.line === line).map((x) => x.rule);
  assert.deepEqual(at(3), []);
  assert.deepEqual(at(5), ['DC1']);
});

test('문서 원천이 다른 프로그램 화면 이름을 ‘한국어(영문)’으로 인용하면 앱 허용 항목과 같은 글자일 때만 용어집을 건너뛴다', () => {
  assert.equal(quotedForeignName('‘애플리케이션(Application)’ › ‘쿠키’', 1, 6), '‘애플리케이션(Application)’');
  assert.equal(quotedForeignName('애플리케이션을 여세요', 0, 6), null);
  assert.equal(quotedForeignName('‘애플리케이션’ 탭', 1, 6), null);
  const app = ko("  'settings.cookie.howto.step3': '‘애플리케이션(Application)’ › ‘쿠키’에서 항목을 열어 주세요',");
  const v = run({ ...app, 'help/c.md': '# 쿠키\n\n1. ‘애플리케이션(Application)’ › ‘쿠키’에서 항목을 여세요.\n2. 애플리케이션을 여세요.\n3. ‘애플리케이션(App)’ 탭을 여세요.\n' });
  const at = (line) => v.filter((x) => x.file === 'help/c.md' && x.line === line).map((x) => x.rule);
  assert.deepEqual(at(3), []);
  assert.deepEqual(at(4), ['DC1']);
  // 앱 글자와 다른 인용은 건너뛰지 않는다
  assert.deepEqual(at(5), ['DC1']);
});

test('문서가 ‘이름’ 페이지·화면으로 부르는 이름은 웹·앱 deck 글자이거나 다른 프로그램 창 이름이어야 한다', () => {
  const files = {
    'worker/src/http/copy.ts': 'export const COPY = {\n  loginTitle: "앱 로그인",\n} as const;\n',
    'help/p.md': '# 도움말\n\n1. ‘앱 로그인’ 페이지가 열리면 [계속]을 누르세요.\n2. ‘로그인 확인’ 페이지가 열리면 누르세요.\n3. ‘PC 보호’ 창이 나오면 닫으세요.\n',
  };
  const v = run(files);
  const at = (line) => v.filter((x) => x.file === 'help/p.md' && x.line === line).map((x) => x.rule);
  assert.deepEqual(at(3), []);
  assert.deepEqual(at(4), ['DC5']);
  assert.deepEqual(at(5), []);
});

// ---------------------------------------------------------------------------
// DC10 문서 패리티
// ---------------------------------------------------------------------------

const MD_15 = `${MD_GLOSSARY_ONLY}

## 15. 고칠 문구

### 15.1 ko.ts

| 현재 키 | 현재 | 새 키·문구 | 규칙 |
|---|---|---|---|
| \`a\` | x | \`common.close\` **닫기** / \`common.later\` **나중에** | 규칙 |
| \`b\` | y | \`list.empty.title\` **아직 받은 영상이 없어요** | 규칙 |

## 16. 열린 항목
`;

test('parseNewCopyPairs: "새 키·문구" 열의 `키` **값** 쌍만 뽑는다', () => {
  const { pairs, keys } = parseNewCopyPairs(MD_15);
  assert.deepEqual(pairs.map((p) => [p.key, p.value]), [
    ['common.close', '닫기'],
    ['common.later', '나중에'],
    ['list.empty.title', '아직 받은 영상이 없어요'],
  ]);
  assert.ok(keys.has('common.close'));
});

test('parseDocKeys: 코드 블록 안·파일 이름·와일드카드는 보지 않는다', () => {
  const md = '`a11y.more` 와 `app.md` 와 `x.y.*` 와 `settings.cookie.title`\n```\n`auth.x.title`\n```\n`dialog.cancel.title`\n';
  const out = parseDocKeys(md, new Set(['settings.cookie.title', 'a11y.more']));
  assert.deepEqual(out.map((o) => o.key), ['a11y.more', 'settings.cookie.title', 'dialog.cancel.title']);
});

test('DC10: §15의 키가 deck에 없거나 값이 다르면 각각 위반이다', () => {
  const root = mkRoot({
    'docs/design/system/content.md': MD_15,
    ...ko("  'common.close': '닫기',\n  'common.later': '다음에',"),
    'docs/design/system/patterns.md': '문서는 `list.empty.title`과 `ghost.thing.title`을 가리킨다.\n',
  });
  const v = check(root, { checkRefs: false }).filter((x) => x.rule === 'DC10');
  const texts = v.map((x) => `${x.file}|${x.text}`).sort();
  assert.deepEqual(texts, [
    'app/src/lib/copy/ko.ts|common.later',
    'docs/design/system/content.md|list.empty.title',
    'docs/design/system/patterns.md|ghost.thing.title',
    'docs/design/system/patterns.md|list.empty.title',
  ]);
});

test('DC10: deck이 §15와 같으면 통과한다', () => {
  const root = mkRoot({
    'docs/design/system/content.md': MD_15,
    ...ko("  'common.close': '닫기',\n  'common.later': '나중에',\n  'list.empty.title': '아직 받은 영상이 없어요',"),
  });
  assert.deepEqual(check(root, { checkRefs: false }).filter((x) => x.rule === 'DC10'), []);
});

// ---------------------------------------------------------------------------
// 저장소 자체
// ---------------------------------------------------------------------------

test('저장소: check(ROOT)가 던지지 않고 위반 레코드가 계약 모양이며 --print-allow 항목이 스키마를 통과한다', () => {
  const v = check(ROOT);
  for (const x of v) {
    assert.match(x.rule, /^DC\d{1,2}$/);
    assert.ok(typeof x.file === 'string' && !x.file.includes('\\'));
    assert.ok(Number.isInteger(x.line) && x.line >= 0);
    assert.ok(typeof x.text === 'string' && x.text.length > 0);
  }
  const entries = toEntries(v);
  assert.deepEqual(validateAllow({ entries }), []);
});

test('저장소: 용어집 패리티 위반은 허용 목록으로 가릴 수 없는 단계 (a)에서 0이다', () => {
  const v = check(ROOT).filter((x) => x.file === 'design/copy/terms.json' || x.msg.includes('용어집 행'));
  assert.deepEqual(v, []);
});

test('content.md §15가 적은 새 문구는 design-copy 글자 규칙을 스스로 통과한다(문서 내부 모순 감시)', () => {
  const { pairs } = parseNewCopyPairs(REAL_CONTENT);
  assert.ok(pairs.length > 40);
  // Worker 쪽 키(§15.3)는 앱 deck 규칙인 '받' 금지 밖이다(UI 개편 DC-26 ⑦: 사이트 문구는 사이트 작업이 정한다). 앱 deck으로 합성하므로 뺀다
  const mdLines = REAL_CONTENT.split('\n');
  const from = mdLines.findIndex((l) => l.startsWith('### 15.3 ')) + 1;
  const to = mdLines.findIndex((l) => l.startsWith('### 15.4 ')) + 1;
  assert.ok(from > 0 && to > from);
  const appPairs = pairs.filter((p) => p.line < from || p.line >= to);
  assert.ok(appPairs.length > 40);
  const lines = appPairs.map((p) => `  ${JSON.stringify(p.key)}: ${JSON.stringify(p.value)},`);
  const v = check(mkRoot({ ...ko(lines.join('\n')), 'docs/design/system/content.md': MD_GLOSSARY_ONLY }), { checkRefs: false });
  // 값이 같은 키(DC11)는 문서의 약식 키(checkFailed.help 등)에서 생기므로 제외한다
  assert.deepEqual(v.filter((x) => !['DC10', 'DC11'].includes(x.rule)), []);
});

// ---------------------------------------------------------------------------
// L1 라벨 예외(terms.json key "L1")·Rust 대조 테스트 참조
// ---------------------------------------------------------------------------

test('DC8: errors.ts의 L1 고정 라벨("오류 코드")은 건너뛰고 다른 키 없는 "코드"는 잡는다', () => {
  const errors = (body) => ({ 'app/src/lib/copy/errors.ts': `export function f() {\n${body}\n}\n` });
  const ok = run(errors("  return `오류 코드: ${x}`;"));
  assert.ok(!ok.some((x) => x.rule === 'DC8'));
  const bad = run(errors("  return `확인 코드를 입력하세요 ${x}`;"));
  assert.ok(bad.some((x) => x.rule === 'DC8'));
});

test('DC11: 앱 deck 키는 app/src-tauri/src의 .rs 파일이 참조해도 쓰인 것으로 본다', () => {
  const files = { ...ko("  'notify.stalled': '받기가 멈췄어요',"), 'app/src/lib/other.ts': 'export const a = 1;\n' };
  const none = check(mkRoot(files), { checkRefs: true });
  assert.ok(none.some((x) => x.rule === 'DC11' && /notify\.stalled/.test(x.msg)));
  const withRs = check(mkRoot({ ...files, 'app/src-tauri/src/notify_copy.rs': 'let k = "notify.stalled";\n' }), { checkRefs: true });
  assert.ok(!withRs.some((x) => x.rule === 'DC11' && /notify\.stalled/.test(x.msg)));
});

// ---------------------------------------------------------------------------
// Windows 설치기 문구(installer-ui.nsh, 설치기 결정 19)
// ---------------------------------------------------------------------------

const nsh = (body) => ({ 'app/src-tauri/windows/installer-ui.nsh': body });

test('installerLiterals: 한국어 LangString만 installer.<이름> 키로, NSIS 이스케이프를 푼다', () => {
  assert.equal(nsisUnescape('a$\\nb$\\"c$$d'), 'a\nb"c$d');
  const literals = installerLiterals('  LangString cuiA ${LANG_KOREAN} "가$\\"나$$"\r\n  LangString cuiB ${LANG_ENGLISH} "x"\n; LangString cuiC ${LANG_KOREAN} "주석"\n');
  assert.deepEqual(literals, [{ t: 'str', v: '가"나$', line: 1, entryKey: 'installer.cuiA' }]);
});

test('설치기 문구: 금지어·물음표를 잡고, installer.* 허용(제거)·드라이브는 통과한다', () => {
  const v = run(
    nsh('  LangString cuiX ${LANG_KOREAN} "작업: {task}"\n  LangString cuiY ${LANG_KOREAN} "정말 지울까요?"\n  LangString cuiZ ${LANG_KOREAN} "이 앱을 제거하지 못했어요"\n  LangString cuiW ${LANG_KOREAN} "이 드라이브의 공간이 부족해요."\n'),
  );
  assert.ok(has(v, 'DC1', '작업: {task}'));
  assert.ok(has(v, 'DC5', '정말 지울까요?'));
  assert.ok(!v.some((x) => x.text === '이 앱을 제거하지 못했어요'), JSON.stringify(v));
  assert.ok(!v.some((x) => x.text === '이 드라이브의 공간이 부족해요.'), JSON.stringify(v));
});

test('DC13 링크 글자 끝 받침과 뒤 조사(faq-particle-and-link-name-errors)', () => {
  assert.equal(linkParticleIssues('[영상 종류별 특징](/docs/download#kinds)를 보세요.').length, 1);
  assert.equal(linkParticleIssues('[설치 파일 확인](/docs/install#verify)를 보세요.').length, 1);
  assert.deepEqual(linkParticleIssues('[영상 종류별 특징](/docs/download#kinds)을 보세요.'), []);
  assert.deepEqual(linkParticleIssues('[편집자 맡기기](/docs/editors)를 보세요.'), []);
  // ㄹ 받침 뒤 ‘로’는 맞고, 영문 끝은 보지 않는다
  assert.deepEqual(linkParticleIssues('[문의 메일](mailto:x)로 보내세요.'), []);
  assert.deepEqual(linkParticleIssues('[FAQ](/docs/faq)를 보세요.'), []);
  assert.equal(linkParticleIssues('[내 기기](/me)은').length, 1);
});

test('DC11 잠자기 방지 표시 줄의 주어는 설정 토글의 주어와 같다(UI 개편 DC-58 T58.2)', () => {
  const toggle = `  'settings.keepAwake': '받는 동안 컴퓨터가 잠들지 않게 하기',`;
  const good = run(ko(`${toggle}\n  'power.keepingAwake': '받는 동안 컴퓨터가 잠들지 않아요',`));
  assert.equal(has(good, 'DC11', 'power.keepingAwake'), false);
  const bad = run(ko(`${toggle}\n  'power.keepingAwake': '받는 동안 화면이 잠들지 않아요',`));
  assert.equal(has(bad, 'DC11', 'power.keepingAwake'), true);
});

test('DC14 토스트 대상 자리: 맨 앞 ‘{…}’, 40자소 시험값으로 60자소 이하(DC-62, T62.1)', () => {
  assert.deepEqual(toastTargetIssues('toast.removed', '‘{title}’ 항목을 목록에서 지웠어요'), []);
  assert.deepEqual(toastTargetIssues('toast.removedMany', '파일은 그대로 두고 항목 {n}개를 목록에서 지웠어요'), []);
  // 대상 자리가 맨 앞이 아니다
  assert.match(toastTargetIssues('toast.x', '목록에서 ‘{title}’ 항목을 지웠어요')[0], /맨 앞/);
  // 40자소 대상을 넣으면 60자소를 넘는다
  assert.match(toastTargetIssues('toast.x', '‘{title}’ 항목을 목록에서 지웠고 파일은 그대로 두었어요 다시 받을 수 있어요')[0], /상한 60/);
  // 토스트 키가 아니면 보지 않는다
  assert.deepEqual(toastTargetIssues('dialog.x', '목록에서 ‘{title}’'), []);
  assert.equal([...new Intl.Segmenter('ko', { granularity: 'grapheme' }).segment(TOAST_TARGET_TEST)].length, 40);
});

test('엔진 경고 Linux 문장(DC-66 T66.2): apt·dnf·pacman·zypper·sudo가 있으면 위반, 지금 deck은 0', () => {
  const deck = (v) => ({ rel: 'ko.ts', entries: [{ key: 'platform.linux.engineFix', value: v, line: 1 }] });
  for (const bad of ['sudo apt upgrade로 업데이트해 주세요.', 'dnf upgrade', 'pacman -Syu', 'zypper up']) assert.equal(engineFixViolations(deck(bad)).length, 1, bad);
  assert.equal(engineFixViolations(deck('업데이트하는 방법은 도움말에 있어요.')).length, 0);
  const real = deckEntries(readFileSync(join(ROOT, 'app/src/lib/copy/ko.ts'), 'utf8'));
  assert.equal(engineFixViolations({ rel: 'ko.ts', entries: real }).length, 0);
});

// UI 개편 DC-28 T28.1: term/login-pair(DC14). 쿠키 기능 = "네이버 로그인 정보", 앱 로그인 = "로그인"·"로그인 상태".
// 범위는 앱 deck·Worker deck·help 원천·Rust 문자열 리터럴이고 허용은 키 이름·파일 경로로만 한다
test('DC14 term/login-pair: 글자 규칙(단독 "로그인 정보"·"정보" 없는 "네이버 로그인")', () => {
  assert.equal(loginPairIssues('로그인 정보를 저장하는 중이에요.').length, 1);
  assert.equal(loginPairIssues('네이버 로그인이 필요한 영상이에요').length, 1);
  assert.deepEqual(loginPairIssues('네이버 로그인 정보가 필요한 영상이에요'), []);
  assert.deepEqual(loginPairIssues('성인 인증한 네이버 로그인 정보가 필요한 영상이에요'), []);
  assert.deepEqual(loginPairIssues('로그인 상태를 지우지 못했습니다'), []);
  assert.deepEqual(loginPairIssues('브라우저에서 네이버에 다시 로그인한 뒤'), []);
});

test('DC14 term/login-pair: 앱 deck·errors·Worker deck·help·Rust 리터럴을 보고, 허용 키·파일은 건너뛴다', () => {
  const bad = {
    ...ko("  'auth.x.body': '설명이에요',\n  'cookie.x.body': '로그인 정보를 넣어 주세요.',"),
    'app/src/lib/copy/errors.ts': "export function f() { return copy('네이버 로그인이 필요한 영상이에요', '', []); }\n",
    'worker/src/http/copy.ts': "export const COPY = {\n  contact: '채널 이름이나 로그인 정보가 들어가지 않습니다.',\n} as const;\n",
    'help/report.md': '# 문제를 보고할 때\n\n채널 이름이나 로그인 정보는 들어가지 않습니다.\n',
    'crates/shell/src/cli/copy.rs': '// 로그인 정보(주석은 보지 않는다)\npub const A: &str = "로그인 정보를 저장하는 중이에요.";\npub const C: char = \'"\';\npub const B: &str = r#"네이버 로그인 정보"#;\n',
  };
  const v = run(bad).filter((x) => x.rule === 'DC14');
  assert.deepEqual(v.map((x) => x.file).sort(), ['app/src/lib/copy/errors.ts', 'app/src/lib/copy/ko.ts', 'crates/shell/src/cli/copy.rs', 'help/report.md', 'worker/src/http/copy.ts']);
  const rs = v.find((x) => x.file.endsWith('.rs'));
  assert.equal(rs.line, 2);
  assert.match(rs.msg, /term\/login-pair/);
  // 허용: 키 이름과 파일 경로로만
  const terms = JSON.parse(REAL_TERMS);
  terms.loginPair = {
    keys: [{ key: 'cookie.x.body', reason: '시험용 허용 키' }],
    files: [{ file: 'crates/shell/src/cli/copy.rs', reason: '시험용 허용 파일' }],
  };
  const v2 = run({ ...bad, 'design/copy/terms.json': JSON.stringify(terms) }).filter((x) => x.rule === 'DC14');
  assert.deepEqual(v2.map((x) => x.file).sort(), ['app/src/lib/copy/errors.ts', 'help/report.md', 'worker/src/http/copy.ts']);
});

// M12 리뷰 D4: Worker가 /docs로 내보내는 웹 문서(site/docs)도 'Worker 사용자 문구'다. 법률 원천(site/legal)은 용어 층이 달라 보지 않는다
test('DC14 term/login-pair: site/docs는 보고 site/legal은 건너뛴다', () => {
  const bad = {
    'site/docs/account.md': '# 계정\n\n복사한 내용에는 채널 이름이나 로그인 정보가 들어가지 않습니다.\n',
    'site/legal/terms.md': '# 이용약관\n\n다른 사람의 로그인 정보를 쓰는 행위\n',
  };
  const v = run(bad).filter((x) => x.rule === 'DC14');
  assert.deepEqual(v.map((x) => [x.file, x.line]), [['site/docs/account.md', 3]]);
});

test('DC14 rustStrings: 일반·raw·이어진 문자열과 줄 번호, 주석·문자 리터럴은 빼낸다', () => {
  const src = 'let a = "하나";\n// "주석"\nlet b = r#"둘 "따옴표""#;\nlet c = \'"\';\nlet d = "셋\\\n    넷";\n/* "블록" */ let e = "다섯";\n';
  assert.deepEqual(rustStrings(src).map((s) => [s.line, s.v]), [[1, '하나'], [3, '둘 "따옴표"'], [5, '셋넷'], [7, '다섯']]);
});

test('저장소: DC14 위반 0(적용 전 세 자리 — 명령줄 FINISHING_REFRESH, 로그아웃 실패 원문, 도움말 끝 문단 — 를 고친 뒤 켰다)', () => {
  assert.deepEqual(check(ROOT, { checkRefs: false }).filter((x) => x.rule === 'DC14'), []);
});

// ───── UI 개편 M20(DC-26·DC-38) ─────
const recvTerms = {
  receiveSense: { pattern: '받[가-힣]*', allow: [{ key: 'job.refreshing', word: '주소를 새로 받는 중' }] },
};
const recvDeck = (rows, kind = 'ko') => ({ kind, rel: 'ko.ts', literals: rows.map(([entryKey, v], i) => ({ line: i + 1, entryKey, v })) });

test('T26.1 음성: 앱 deck의 \'받\' 활용(받기·이어받기·받는 중·받은)은 모두 잡힌다', () => {
  const rows = [['card.download', '받기'], ['action.resume', '이어받기'], ['job.phase', '받는 중'], ['job.bytes', '{bytes} 받음']];
  const v = receiveViolations([recvDeck(rows)], recvTerms, [], { deadAllow: false });
  assert.equal(v.length, 4);
  assert.ok(v.every((x) => x.rule === 'DC1'));
});

test('T26.1 양성: 허용 목록의 키 + 구절만 통과하고, 같은 구절이 다른 키에 있으면 잡힌다', () => {
  assert.deepEqual(receiveViolations([recvDeck([['job.refreshing', '주소를 새로 받는 중']])], recvTerms), []);
  assert.equal(receiveViolations([recvDeck([['job.other', '주소를 새로 받는 중']])], recvTerms, [], { deadAllow: false }).length, 1);
});

test('T26.1 죽은 허용: 맞는 줄이 없는 허용 항목은 deadAllow일 때만 위반이다', () => {
  const v = receiveViolations([recvDeck([['card.download', '다운로드']])], recvTerms);
  assert.equal(v.length, 1);
  assert.match(v[0].msg, /죽은 허용/);
  assert.deepEqual(receiveViolations([recvDeck([['card.download', '다운로드']])], recvTerms, [], { deadAllow: false }), []);
});

test('T26.1 범위: Worker·도움말 deck(kind가 ko·errors가 아님)은 보지 않고, Rust 알림 상수는 본다', () => {
  assert.deepEqual(receiveViolations([recvDeck([['x', '받기']], 'worker')], recvTerms, [], { deadAllow: false }), []);
  const rust = [{ rel: 'crates/shell/src/notify.rs', strings: [{ line: 3, v: '받기를 마쳤어요' }] }];
  assert.equal(receiveViolations([], recvTerms, rust, { deadAllow: false }).length, 1);
});

test('개정 24 ②(M20 리뷰 D4): 문서·Worker의 옛 앱 단추 인용 [받기]·[이어받기]는 잡히고, 링크 글자와 지금 라벨은 통과한다', () => {
  const pat = recvTerms.receiveSense.pattern;
  // M20 전 Worker 랜딩 시작 단계 글(copy.ts steps.get.body)
  assert.deepEqual(staleReceiveQuotes('치지직 영상 주소를 붙여넣고 화질을 고른 뒤 [받기]를 누릅니다.', pat), ['받기']);
  assert.deepEqual(staleReceiveQuotes('끊겼으면 [이어받기]나 [모두 이어받기]를 누르세요.', pat), ['이어받기', '모두 이어받기']);
  assert.deepEqual(staleReceiveQuotes('화질을 고른 뒤 [다운로드]를 누릅니다.', pat), []);
  assert.deepEqual(staleReceiveQuotes('자세한 내용은 [영상 받기](/docs/download)를 보세요.', pat), []);
});

test('저장소: 문서·Worker 원천에 옛 앱 단추 인용이 없다(개정 24 ②)', () => {
  assert.deepEqual(check(ROOT, { checkRefs: false }).filter((x) => x.rule === 'DC1' && x.msg.includes('단추 인용')), []);
});

const entryDeck = (rows) => ({ rel: 'ko.ts', entries: rows.map(([key, value], i) => ({ key, value, line: i + 1 })) });

test('T26.2: 생방송 키에 \'다운로드\'가 있으면 잡히고, 묶음에 \'녹화\'가 하나도 없어도 잡힌다', () => {
  assert.deepEqual(liveGroupViolations(entryDeck([['card.live.start', '녹화하기'], ['job.live.stopping', '녹화를 마치는 중']])), []);
  assert.equal(liveGroupViolations(entryDeck([['card.live.start', '다운로드'], ['job.live.stopping', '녹화를 마치는 중']])).length, 1);
  assert.equal(liveGroupViolations(entryDeck([['card.live.start', '시작'], ['dialog.cancel.live.title', '취소할까요?']])).length, 1);
  // 생방송 묶음 밖의 키는 보지 않는다
  assert.deepEqual(liveGroupViolations(entryDeck([['card.download', '다운로드']])), []);
  // 접두사 밖의 생방송 전용 키(LIVE_KEYS)도 본다. VOD와 함께 말하는 본문은 보지 않는다
  assert.equal(liveGroupViolations(entryDeck([['a11y.cancelLive', '‘{title}’ 다운로드 취소'], ['job.live.stopping', '녹화를 마치는 중']])).length, 1);
  assert.equal(liveGroupViolations(entryDeck([['dialog.closeLive.allBody', '다운로드 중인 방송이 있어요.'], ['job.live.stopping', '녹화를 마치는 중']])).length, 1);
  assert.deepEqual(liveGroupViolations(entryDeck([['dialog.closeLive.body', '다운로드 중이거나 녹화 중인 영상이 있어요.']])), []);
});

test('T38.2: watch.*에 \'프리뷰\'·\'재생\'·붙여 쓴 \'미리보기\'가 있으면 잡힌다', () => {
  assert.deepEqual(watchTermViolations(entryDeck([['watch.toggle', '미리 보기'], ['watch.start.label', '영상 보기']])), []);
  for (const bad of ['프리뷰', '재생', '미리보기']) {
    assert.equal(watchTermViolations(entryDeck([['watch.toggle', bad]])).length, 1, bad);
  }
  assert.deepEqual(watchTermViolations(entryDeck([['job.open', '재생']])), []);
});

test('저장소: M20 규칙(받 금지·생방송 묶음·미리 보기 키) 위반 0', () => {
  const v = check(ROOT).filter((x) => /받' 금지|죽은 허용|생방송 키|미리 보기 키/.test(x.msg ?? ''));
  assert.deepEqual(v, []);
});

// ---------------------------------------------------------------------------
// 앱 deck 조각 파일(ko.ts + download·files·home·live·guide): 겹친 값·안 쓰는 키는 조각을 합쳐 본다
// ---------------------------------------------------------------------------

const part = (name, body) => ({ [`app/src/lib/copy/${name}.ts`]: `export const ${name}Copy = {\n${body}\n} as const;\n` });

test('조각: 두 조각에 같은 값이 있으면 DC11이고 뒤쪽 조각 파일에 건다', () => {
  const v = run({ ...ko("  'a.one': '하나',"), ...part('download', "  'b.two': '같은 값',"), ...part('files', "  'c.three': '같은 값',") });
  const dup = v.filter((x) => x.rule === 'DC11' && /값이 같은 키/.test(x.msg));
  assert.deepEqual(dup.map((x) => [x.file, x.text]), [['app/src/lib/copy/files.ts', 'c.three']]);
});

test('조각: ko.ts와 조각 사이의 같은 값도 DC11이다', () => {
  const v = run({ ...ko("  'a.one': '같은 값',"), ...part('home', "  'b.two': '같은 값',") });
  assert.ok(v.some((x) => x.rule === 'DC11' && x.file === 'app/src/lib/copy/home.ts' && x.text === 'b.two'));
});

test('조각: 같은 키가 두 파일에 있으면 DC11이다(펼치기가 조용히 덮는다)', () => {
  const v = run({ ...ko("  'a.one': '하나',"), ...part('live', "  'a.one': '둘',") });
  assert.ok(v.some((x) => x.rule === 'DC11' && x.file === 'app/src/lib/copy/live.ts' && /두 파일/.test(x.msg)));
});

test('조각: 조각에만 있는 안 쓰는 키는 DC11이고, 조각의 키 선언은 참조로 치지 않는다', () => {
  const files = {
    ...ko("  'a.one': '하나',"),
    ...part('guide', "  'guide.unused': '둘',\n  'guide.used': '셋',"),
    'app/src/lib/other.ts': "export const k = ['a.one', 'guide.used'];\n",
  };
  const v = check(mkRoot(files), { checkRefs: true });
  const unused = v.filter((x) => x.rule === 'DC11' && /참조가 없는 키/.test(x.msg));
  assert.deepEqual(unused.map((x) => [x.file, x.text]), [['app/src/lib/copy/guide.ts', 'guide.unused']]);
});

test('조각: 글자 규칙 위반은 그 조각 파일과 줄에 건다', () => {
  const v = run({ ...ko("  'a.one': '하나',"), ...part('download', "  'b.body': '여기를 클릭해 주세요.',") });
  assert.ok(v.some((x) => x.rule === 'DC1' && x.file === 'app/src/lib/copy/download.ts' && x.line === 2));
});

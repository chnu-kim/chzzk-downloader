// 사이트 마크다운 부분집합 해석기(scripts/design/markdown.mjs, ADR-0039) 단위 테스트.
// 생성 모듈 전체(목록·링크 대상)는 worker-gen.test.mjs, 렌더러는 worker/test/unit/markup.test.ts가 본다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { GenError } from './gen-error.mjs';
import { CONST_NAMES, DECORATIVE_ALT, EXTERNAL, linkErrors, parseMarkdown } from './markdown.mjs';

const DOC = { headings: true, meta: { summary: 'required', updated: 'optional', related: 'optional' } };
const parse = (src, opts = DOC) => parseMarkdown(src, 'x.md', opts);
const blocks = (body, opts = { headings: true }) => parse(`# 제목\n\n${body}`, opts).blocks;
const throws = (src, re, opts = { headings: true }) => assert.throws(() => parse(src, opts), (e) => e instanceof GenError && re.test(e.message), String(re));

test('제목·메타 줄·절 제목 앵커', () => {
  const r = parse('# 설치\n요지: 설치합니다.\n수정: 2030-01-02\n관련: a, b-2\n\n## 맥 {#mac}\n\n### 작은 {#small}\n\n문단.\n');
  assert.equal(r.title, '설치');
  assert.equal(r.summary, '설치합니다.');
  assert.equal(r.updated, '2030-01-02');
  assert.equal(r.effective, null);
  assert.deepEqual(r.related, ['a', 'b-2']);
  assert.deepEqual(r.blocks.slice(0, 2), [{ t: 'h2', id: 'mac', text: '맥' }, { t: 'h3', id: 'small', text: '작은' }]);
  assert.deepEqual(r.ids, ['mac', 'small']);
});

test('메타 줄 규칙: 필수 없음·금지 키·중복·날짜 모양은 오류', () => {
  throws('# t\n\n문단.\n', /요지: 줄이 없다/, DOC);
  throws('# t\n요지: a\n시행: 2030-01-01\n\n문단.\n', /시행: 줄은 이 원천에서 쓰지 않는다/, DOC);
  throws('# t\n요지: a\n요지: b\n\n문단.\n', /두 번/, DOC);
  throws('# t\n요지: a\n수정: 2030/01/01\n\n문단.\n', /YYYY-MM-DD/, DOC);
  throws('# t\n요지: a\n관련: Bad\n\n문단.\n', /slug 모양/, DOC);
  // 도움말(메타 없음)은 메타 줄 자체가 오류
  throws('# t\n요지: a\n\n문단.\n', /쓰지 않는다/, {});
});

test('문단은 줄을 공백으로 잇고, 인라인은 굵게·코드·링크·상수로 나뉜다', () => {
  assert.deepEqual(blocks('첫 줄\n둘째 줄\n'), [{ t: 'p', c: ['첫 줄 둘째 줄'] }]);
  assert.deepEqual(blocks('**굵게** `코드` [도움말](/help#a) [메일](mailto:chanuuuu@naver.com) {{APP_MAX_DAYS}}일\n')[0].c, [
    { b: '굵게' },
    ' ',
    { code: '코드' },
    ' ',
    { a: '도움말', href: '/help#a' },
    ' ',
    { a: '메일', href: 'mailto:chanuuuu@naver.com' },
    ' ',
    { k: 'APP_MAX_DAYS' },
    '일',
  ]);
  // 링크가 아닌 대괄호(앱 버튼 이름)는 글자 그대로다
  assert.deepEqual(blocks('[받기]를 누르세요.\n')[0].c, ['[받기]를 누르세요.']);
  const r = parse('# t\n\n[a](/docs/x) [b](#y)\n', { headings: true });
  assert.deepEqual(r.links.map((l) => l.href), ['/docs/x', '#y']);
});

test('인라인 오류: 외부·상대 링크, 다른 메일, 모르는 상수, 닫히지 않은 표시', () => {
  for (const [src, re] of [
    ['[a](https://example.invalid/)', /허용 목록\(EXTERNAL\)/],
    ['[a](http://www.kopico.go.kr/)', /사이트 안 경로/],
    ['[a](//example.invalid/)', /사이트 안 경로/],
    ['[a](docs/x)', /사이트 안 경로/],
    ['[a](mailto:x@example.invalid)', /mailto는/],
    ['[a](#Bad)', /앵커 모양/],
    ['{{NOPE}}', /모르는 상수/],
    ['**열림', /닫히지 않은 \*\*/],
    ['`열림', /닫히지 않은 `/],
    ['[**a**](/help)', /맨 글자/],
  ]) throws(`# t\n\n${src}\n`, re);
  assert.ok(CONST_NAMES.includes('WEB_SESSION_HOURS'));
});

test('사이트 밖 주소: 허용 목록(공공기관·Cloudflare 처리방침)의 https 주소만, 저장소 주소는 목록에 없다', () => {
  assert.deepEqual(blocks('[기관](https://www.kopico.go.kr/)\n'), [{ t: 'p', c: [{ a: '기관', href: 'https://www.kopico.go.kr/' }] }]);
  for (const x of EXTERNAL) {
    assert.ok(x.startsWith('https://'), x);
    assert.ok(!/github|gitlab|codeberg/i.test(x), x);
  }
});

test('키 칩 [[키]]: 영문·숫자·+·-·공백만, 다른 글자는 오류', () => {
  assert.deepEqual(blocks('[[Ctrl+Enter]]를 누르세요.\n'), [{ t: 'p', c: [{ kbd: 'Ctrl+Enter' }, '를 누르세요.'] }]);
  assert.deepEqual(blocks('[[-]] [[Command+Return]]\n'), [{ t: 'p', c: [{ kbd: '-' }, ' ', { kbd: 'Command+Return' }] }]);
  assert.throws(() => blocks('[[한글]]\n'));
  // macOS 수식 기호·화살표(platform.md §20 표기)
  assert.deepEqual(blocks('[[⌘↩]] [[←]]\n'), [{ t: 'p', c: [{ kbd: '⌘↩' }, ' ', { kbd: '←' }] }]);
  // 쉼표 키(설정 단축키 ⌘, / Ctrl+,, DC-08)
  assert.deepEqual(blocks('[[⌘,]] [[Ctrl+,]]\n'), [{ t: 'p', c: [{ kbd: '⌘,' }, ' ', { kbd: 'Ctrl+,' }] }]);
});

test('목록 항목 안 코드 블록: 세 칸 들여 쓴 ``` 블록은 바로 앞 항목의 pre', () => {
  const b = blocks('1. 터미널에서 실행하세요.\n   ```\n   xattr -dr x\n   ```\n2. 다시 여세요.\n');
  assert.deepEqual(b, [{ t: 'ol', items: [{ c: ['터미널에서 실행하세요.'], pre: 'xattr -dr x' }, { c: ['다시 여세요.'] }] }]);
});

test('목록: 순서·비순서, 번호는 1부터, 세 칸 들여 쓴 하위 목록(ul·ol·가나다)', () => {
  assert.deepEqual(blocks('- 가\n- 나\n'), [{ t: 'ul', items: [{ c: ['가'] }, { c: ['나'] }] }]);
  assert.deepEqual(blocks('1. 하나\n   가. 첫\n   나. 둘\n2. 둘\n   - 점\n'), [
    {
      t: 'ol',
      items: [
        { c: ['하나'], sub: { kind: 'ko', items: [['첫'], ['둘']] } },
        { c: ['둘'], sub: { kind: 'ul', items: [['점']] } },
      ],
    },
  ]);
  throws('# t\n\n1. 하나\n3. 셋\n', /1부터 차례로/);
  throws('# t\n\n- 하나\n1. 둘\n', /섞지 않는다/);
  throws('# t\n\n1. 하나\n   나. 둘\n', /가부터 차례로/);
});

test('표: 캡션 줄 필수, 칸 수 일치, 본문 칸은 인라인', () => {
  assert.deepEqual(blocks(': 단축키\n| 키 | 하는 일 |\n|---|---|\n| `Ctrl` | **받기** |\n'), [
    { t: 'table', caption: '단축키', head: ['키', '하는 일'], rows: [[[{ code: 'Ctrl' }], [{ b: '받기' }]]] },
  ]);
  throws('# t\n\n| a | b |\n|---|---|\n| 1 | 2 |\n', /부분집합 밖|캡션/);
  throws('# t\n\n: 캡\n| a | b |\n|---|---|\n| 1 |\n', /칸 수/);
  throws('# t\n\n: 캡\n| a | b |\n|---|\n| 1 | 2 |\n', /구분 줄/);
  throws('# t\n\n: 캡\n| a | b |\n|---|---|\n', /본문 줄이 없는 표/);
  // 구분 줄은 띄어 쓴 모양도 받는다
  assert.equal(blocks(': 캡\n| a |\n| --- |\n| 1 |\n')[0].t, 'table');
});

test('그림: 에셋 목록에 있어야 하고 대체 글 필수, 장식은 (장식)으로만 빈 alt', () => {
  const figures = new Map([['shot-a.png', { w: 800, h: 500 }]]);
  const opts = { headings: true, figures };
  assert.deepEqual(blocks('![앱 첫 화면](shot-a.png "캡션")\n', opts), [{ t: 'figure', name: 'shot-a.png', alt: '앱 첫 화면', caption: '캡션', w: 800, h: 500 }]);
  assert.deepEqual(blocks(`![${DECORATIVE_ALT}](shot-a.png)\n`, opts), [{ t: 'figure', name: 'shot-a.png', alt: '', caption: null, w: 800, h: 500 }]);
  throws('# t\n\n![](shot-a.png)\n', /대체 글이 비었다/, opts);
  throws('# t\n\n![a](nope.png)\n', /에셋 목록에 없다/, opts);
  throws('# t\n\n![a](shot-a.svg)\n', /그림 줄 모양/, opts);
  // 앱 화면 그림(ADR-0040): WebP 라이트 판 이름. 크기는 생성기가 넘긴 CSS 크기 그대로
  const shots = { headings: true, figures: new Map([['shot-b-light.webp', { w: 680, h: 560 }]]) };
  assert.deepEqual(blocks('![구간을 고른 카드](shot-b-light.webp "캡션")\n', shots), [{ t: 'figure', name: 'shot-b-light.webp', alt: '구간을 고른 카드', caption: '캡션', w: 680, h: 560 }]);
  throws('# t\n\n![a](shot-b-dark.webp)\n', /에셋 목록에 없다/, shots);
  throws('# t\n\n![a](shot-b.WEBP)\n', /그림 줄 모양/, shots);
});

test('콜아웃: 정보·주의, > 빈 줄이 문단을 나눈다', () => {
  assert.deepEqual(blocks('> [!주의]\n> 첫 문단\n>\n> 둘째 [도움말](/help)\n'), [
    { t: 'note', tone: 'warning', ps: [['첫 문단'], ['둘째 ', { a: '도움말', href: '/help' }]] },
  ]);
  assert.equal(blocks('> [!정보]\n> a\n')[0].tone, 'info');
  throws('# t\n\n> 그냥 인용\n', /콜아웃/);
  throws('# t\n\n> [!경고]\n> a\n', /콜아웃/);
});

test('코드 블록: 언어 표시 없음, 빈 줄 보존, 닫는 줄 필수', () => {
  assert.deepEqual(blocks('```\n한 줄\n\n빈 줄 뒤\n```\n'), [{ t: 'pre', text: '한 줄\n\n빈 줄 뒤' }]);
  throws('# t\n\n```sh\nx\n```\n', /언어 표시/);
  throws('# t\n\n```\nx\n', /닫는 ```/);
});

test('원천 전체 규칙: <·탭·CR·끝 줄바꿈·첫 줄 제목·도움말의 절 제목', () => {
  throws('# t\n\n<b>a</b>\n', /`<`는 쓸 수 없다/);
  throws('# t\n\na\tb\n', /탭/);
  throws('# t\r\n\r\na\r\n', /LF/);
  throws('# t\n\na', /줄바꿈으로 끝나지/);
  throws('문단만\n', /# 제목/);
  throws('# t\n\n## 절 {#a}\n', /이 원천에서는 절 제목을 쓰지 않는다/, {});
  throws('# t\n\n## 절\n', /\{#id\}/);
  throws('# t\n\n## 절 {#a}\n\n## 절 {#a}\n', /두 번/);
  throws('# t\n\n### 작은 {#a}\n', /## 가 있어야/);
});

test("headings 'sub'(도움말, UI 개편 F2-M2): ## 는 h3 블록, ### 는 오류", () => {
  assert.deepEqual(blocks('문단.\n\n## 소제목 {#a-b}\n\n둘째.\n', { headings: 'sub' }).slice(1, 2), [{ t: 'h3', id: 'a-b', text: '소제목' }]);
  throws('# t\n\n### 작은 {#a}\n', /소제목은 `## `만/, { headings: 'sub' });
  throws('# t\n\n## 절\n', /\{#id\}/, { headings: 'sub' });
});

test('linkErrors: 경로 표와 앵커 표로 확인하고 #id는 자기 장을 본다', () => {
  const paths = new Set(['/help', '/docs/a']);
  const anchors = new Map([['/help', new Set(['x'])], ['/docs/a', new Set(['y'])]]);
  const links = [
    { href: '/help#x', line: 1 },
    { href: '#y', line: 2 },
    { href: 'mailto:chanuuuu@naver.com', line: 3 },
    { href: '/nope', line: 4 },
    { href: '/help#z', line: 5 },
  ];
  const errs = linkErrors('a.md', '/docs/a', links, paths, anchors);
  assert.equal(errs.length, 2);
  assert.match(errs[0], /a\.md:4: 사이트에 없는 경로다: \/nope/);
  assert.match(errs[1], /a\.md:5: \/help에 #z 앵커가 없다/);
});

// UI 개편 DC-27: 도움말 원천은 주제 안 절 h3만 쓴다(주제 제목 h2는 렌더러가 붙인다). h2·절 제목 끔은 그대로 거부한다
test("headings 'h3': ###만 허용하고 ##는 거부, h2 없이도 ###를 쓴다, false면 둘 다 거부", () => {
  const r = parse('# 주제\n\n문단.\n\n### 관리자 연락처 {#x-contact}\n\n본문.\n', { headings: 'h3' });
  assert.deepEqual(r.blocks.slice(1), [{ t: 'h3', id: 'x-contact', text: '관리자 연락처' }, { t: 'p', c: ['본문.'] }]);
  assert.deepEqual(r.ids, ['x-contact']);
  throws('# 주제\n\n## 절 {#a}\n\n문단.\n', /### 만 쓴다/, { headings: 'h3' });
  throws('# 주제\n\n### 절 {#a}\n\n문단.\n', /절 제목을 쓰지 않는다/, { headings: false });
});

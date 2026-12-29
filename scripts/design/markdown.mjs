// 사이트 마크다운 부분집합 해석기(ADR-0039). help/*.md·site/docs/*.md·site/legal/*.md를 같은 문법으로 읽어
// worker-gen이 생성 모듈(JSON 한 줄씩)로 옮긴다. 화면에 그리는 쪽은 worker/src/http/markup.ts다(모든 글자는 HTML 태그드 템플릿이 이스케이프한다).
//
// 문법(그 밖은 모두 오류다. 원천에 `<`는 쓸 수 없다):
//   # 제목                         첫 줄. 바로 아래에 메타 줄(요지:·수정:·시행:·관련:)이 올 수 있고 그다음은 빈 줄
//   ## 절 제목 {#id}               h2(대상에 따라 허용), id는 ^[a-z0-9-]+$이고 페이지 안에서 하나
//   ### 작은 제목 {#id}            h3
//   문단                           빈 줄로 나뉜 줄들(이어 붙인다)
//   - 항목 / 1. 항목               목록(번호는 1부터 차례로). 세 칸 들여 쓴 `- `·`N. `·`가. ` 줄은 바로 위 항목의 하위 목록,
//                                 세 칸 들여 쓴 ``` 블록은 바로 위 항목 안의 코드 블록
//   : 표 캡션                      바로 다음 줄부터 표(| 머리 | … |, |---|, 본문 줄). 캡션 없는 표는 오류. 본문 첫 칸은 행 머리
//   ![대체 글](이름.png "캡션")    한 줄짜리 문단이면 그림. 대체 글은 비울 수 없고 장식 그림만 `(장식)`으로 적는다(alt="").
//                                 앱 화면 그림은 라이트 판 이름(`shot-range-light.webp`)으로 적는다: 렌더러가 다크 판을 붙인다(ADR-0040)
//   > [!정보] / > [!주의]          콜아웃. 이어지는 `> ` 줄이 본문이고 `>` 빈 줄이 문단을 나눈다
//   ```                            코드 블록(언어 표시 없음)
//   인라인: **굵게**, `코드`, [[키]](키보드 키, 예 [[Ctrl+Enter]] → kbd), [글](/경로#id)·[글](#id)·[글](mailto:주소)·[글](https://허용 주소), {{상수}}
import { GenError } from './gen-error.mjs';

export const ID_RE = /^[a-z0-9-]+$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
/** {{이름}} 상수의 닫힌 집합. 값은 worker/src/http/markup.ts CONSTS가 코드 상수에서 계산한다(tsc가 두 목록을 맞춘다) */
export const CONST_NAMES = [
  'WEB_SESSION_HOURS',
  'APP_IDLE_DAYS',
  'APP_MAX_DAYS',
  'REVOKED_KEEP_DAYS',
  'DENIED_KEEP_DAYS',
  'DENIED_CAP',
  'AUDIT_CAP',
  'AUDIT_KEEP_DAYS',
  'ALLOWLIST_IDLE_DAYS',
  'AUTO_ALLOW_DEFAULT',
  'FLOW_TTL_MINUTES',
  'DELEGATION_KEEP_DAYS',
  'INVITE_CLAIM_DAYS',
  'INVITE_DAYS',
  'APP_ACCESS_HOURS',
  'FLOW_DONE_MINUTES',
  'START_WINDOW_MINUTES',
  'SWEEP_DELAY_MINUTES',
  'SWEEP_INTERVAL_HOURS',
  'NOTE_MAX',
  'COOKIE_SESSION_HOURS',
  'COOKIE_FLOW_MINUTES',
  'COOKIE_FLASH_SECONDS',
  'EDITORS_MAX',
  'DELEGATIONS_MAX',
  'ERASE_CODE_DAYS',
  'ERASE_CODE_MAX_DAYS',
  'CRASH_KEEP_DAYS',
  'CRASH_ROW_CAP',
];
/**
 * 원천에 쓸 수 있는 사이트 밖 주소(https, 출처 + 경로 앞부분). 처리방침이 안내하는 침해 구제 기관 누리집과 국외 이전 수탁자(Cloudflare)의
 * 개인정보 처리방침과 하위 처리자 목록(재위탁 확인, 처리방침 제6조)만이다. 저장소·코드 호스팅 주소는 넣지 않는다(사이트에 저장소 주소를 쓰지 않는다)
 */
export const EXTERNAL = [
  'https://www.kopico.go.kr/',
  'https://privacy.kisa.or.kr/',
  'https://www.spo.go.kr/',
  'https://ecrm.police.go.kr/',
  'https://www.cloudflare.com/privacypolicy/',
  'https://www.cloudflare.com/gdpr/subprocessors/',
  // 네이버 개인정보 처리방침(처리방침 머리말·제5조, 사이트 개편 5회차 privacy-naver-policy-unlinked)
  'https://policy.naver.com/policy/privacy.html',
  // Microsoft Edge WebView2 내려받기 쪽(도움말 engine Windows 절 (2), UI 개편 DC-66 ③ — 엔진 갱신이 막힌 사용자를 보내는 공식 쪽)
  'https://developer.microsoft.com/microsoft-edge/webview2/',
];
/** 원천에 쓸 수 있는 메일 주소(문의 한 곳) */
export const MAILTO = ['chanuuuu@naver.com'];
export const DECORATIVE_ALT = '(장식)';
const META_KEYS = { 요지: 'summary', 수정: 'updated', 시행: 'effective', 관련: 'related', '이전 시행': 'previous', 동의: 'consent', '바뀐 요지': 'change' };
/** 달력에 있는 날짜인가(2027-02-30은 아니다) */
const realDate = (s) => DATE_RE.test(s) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
const NOTE_TONES = { 정보: 'info', 주의: 'warning' };

/**
 * 원천 한 장을 읽는다.
 * opts: { headings: boolean(h2·h3 허용) | 'sub'(도움말: `## `만, 주제 절(h2) 안의 h3 블록으로 둔다. UI 개편 F2-M2), meta: { summary?, updated?, effective?, related? } 각 'required'|'optional'(없으면 금지),
 *         figures: Map<이름, {w,h}>, consts: 이름 배열(기본 CONST_NAMES) }
 * → { title, summary, updated, effective, related, blocks, links: [{ href, line }] }. 링크의 대상 확인은 부르는 쪽이 모든 장을 읽은 뒤 한다
 */
export function parseMarkdown(src, where, opts = {}) {
  const fail = (line, msg) => {
    throw new GenError(`${where}:${line}: ${msg}`);
  };
  const figures = opts.figures ?? new Map();
  const consts = new Set(opts.consts ?? CONST_NAMES);
  const metaRule = opts.meta ?? {};
  if (src.includes('\r')) fail(1, '줄끝은 LF만');
  if (!src.endsWith('\n')) fail(1, '파일이 줄바꿈으로 끝나지 않는다');
  if (src.includes('<')) fail(src.slice(0, src.indexOf('<')).split('\n').length, '`<`는 쓸 수 없다(마크업을 넣지 않는다)');
  if (src.includes('\t')) fail(src.slice(0, src.indexOf('\t')).split('\n').length, '탭 문자는 쓸 수 없다');
  const lines = src.slice(0, -1).split('\n');
  const links = [];
  const ids = new Set();

  // ---- 인라인 ----
  const inline = (text, line) => {
    if (/\s$/.test(text)) fail(line, '줄 끝 공백');
    const out = [];
    let buf = '';
    const flush = () => {
      if (buf) out.push(buf);
      buf = '';
    };
    let i = 0;
    while (i < text.length) {
      const rest = text.slice(i);
      if (rest.startsWith('**')) {
        const end = text.indexOf('**', i + 2);
        if (end < 0) fail(line, '닫히지 않은 **');
        const inner = text.slice(i + 2, end);
        if (!inner || /[`{}*]|\]\(/.test(inner)) fail(line, '굵게 안에는 맨 글자만 쓴다');
        flush();
        out.push({ b: inner });
        i = end + 2;
        continue;
      }
      if (rest.startsWith('`')) {
        const end = text.indexOf('`', i + 1);
        if (end < 0) fail(line, '닫히지 않은 `');
        const inner = text.slice(i + 1, end);
        if (!inner) fail(line, '빈 인라인 코드');
        flush();
        out.push({ code: inner });
        i = end + 1;
        continue;
      }
      if (rest.startsWith('![')) fail(line, '그림은 한 줄짜리 문단으로만 쓴다');
      // [[키]]: 키보드 키(kbd). 키 이름은 영문·숫자·+·쉼표·공백과 macOS 수식 기호·화살표, macOS 뒤로·앞으로의 ⌘[ ⌘]만(예 Ctrl+Enter, ⌘↩, Ctrl+,, Space, I, ←).
      // 기호 키는 화면 낭독기가 읽을 이름을 markup.ts KBD_NAMES가 붙인다(platform.md §20 표기, 사이트 개편 5회차 key-notation-mixed)
      if (rest.startsWith('[[')) {
        const m = /^\[\[(⌘[[\]]|[A-Za-z0-9+ ,⌘⌥⇧⌃↩←→↑↓-]+)\]\]/.exec(rest);
        if (!m || m[1] !== m[1].trim()) fail(line, '키 모양이 아니다: [[Ctrl+Enter]]처럼 영문·숫자·+만');
        flush();
        out.push({ kbd: m[1] });
        i += m[0].length;
        continue;
      }
      // [글](주소)만 링크다. 그 밖의 대괄호는 글자다(앱 버튼 이름 [받기] 등)
      const link = rest.startsWith('[') ? /^\[([^\]]+)\]\(([^)\s]*)\)/.exec(rest) : null;
      if (link) {
        const [all, label, href] = link;
        if (/[`*{}[]/.test(label)) fail(line, '링크 글에는 맨 글자만 쓴다');
        if (!href) fail(line, '링크 주소가 비었다');
        checkHref(href, line);
        links.push({ href, line });
        flush();
        out.push({ a: label, href });
        i += all.length;
        continue;
      }
      if (rest.startsWith('{{')) {
        const m = /^\{\{([A-Z0-9_]+)\}\}/.exec(rest);
        if (!m) fail(line, '상수 모양이 아니다: {{이름}}');
        if (!consts.has(m[1])) fail(line, `모르는 상수 {{${m[1]}}}(쓸 수 있는 것: ${[...consts].join(', ')})`);
        flush();
        out.push({ k: m[1] });
        i += m[0].length;
        continue;
      }
      if (rest.startsWith('{#')) fail(line, '앵커 {#id}는 제목 줄 끝에만 쓴다');
      buf += text[i];
      i++;
    }
    flush();
    if (out.length === 0) fail(line, '빈 글');
    return out;
  };
  const checkHref = (href, line) => {
    if (href.startsWith('mailto:')) {
      if (!MAILTO.includes(href.slice(7))) fail(line, `mailto는 ${MAILTO.join(', ')}만`);
      return;
    }
    if (href.startsWith('#')) {
      if (!ID_RE.test(href.slice(1))) fail(line, `앵커 모양이 아니다: ${href}`);
      return;
    }
    if (href.startsWith('https://')) {
      if (!EXTERNAL.some((x) => href === x || href.startsWith(x))) fail(line, `사이트 밖 주소는 허용 목록(EXTERNAL)만: ${href}`);
      return;
    }
    if (!/^\/[a-z0-9/-]*(?:#[a-z0-9-]+)?$/.test(href) || href.includes('//')) fail(line, `링크는 사이트 안 경로(/…)·#앵커·mailto·허용된 https만: ${href}`);
  };
  const plainText = (text, line) => {
    if (/[`*{}]|\]\(/.test(text)) fail(line, '제목·캡션·표 머리에는 맨 글자만 쓴다');
    if (/\s$/.test(text) || !text) fail(line, '빈 글이거나 줄 끝 공백');
    return text;
  };
  const anchor = (text, line) => {
    const m = /^(.*\S) \{#([a-z0-9-]+)\}$/.exec(text);
    if (!m) fail(line, '제목 끝에 {#id}를 둔다');
    if (ids.has(m[2])) fail(line, `id ${m[2]}가 페이지 안에 두 번 있다`);
    ids.add(m[2]);
    return { text: plainText(m[1], line), id: m[2] };
  };

  // ---- 제목·메타 ----
  const head = /^# (\S.*)$/.exec(lines[0] ?? '');
  if (!head) fail(1, '첫 줄은 `# 제목`이어야 한다');
  const title = plainText(head[1], 1);
  const meta = { summary: null, updated: null, effective: null, related: [], previous: null, consent: null, change: null };
  let i = 1;
  for (; i < lines.length && lines[i] !== ''; i++) {
    const m = /^(요지|수정|시행|관련|이전 시행|동의|바뀐 요지): (\S.*)$/.exec(lines[i]);
    if (!m) fail(i + 1, '제목 바로 아래에는 메타 줄(요지:·수정:·시행:·관련:)만 둔다. 본문 앞에 빈 줄');
    const key = META_KEYS[m[1]];
    if (!metaRule[key]) fail(i + 1, `${m[1]}: 줄은 이 원천에서 쓰지 않는다`);
    if (key === 'related' ? meta.related.length > 0 : meta[key] !== null) fail(i + 1, `${m[1]}: 줄이 두 번 있다`);
    if (key === 'updated' || key === 'effective') {
      if (!DATE_RE.test(m[2])) fail(i + 1, `${m[1]}: 날짜는 YYYY-MM-DD`);
      meta[key] = m[2];
    } else if (key === 'related') {
      const slugs = m[2].split(', ');
      for (const s of slugs) if (!ID_RE.test(s)) fail(i + 1, `관련: 문서 slug 모양이 아니다: ${s}`);
      meta.related = slugs;
    } else if (key === 'previous') {
      if (!realDate(m[2])) fail(i + 1, '이전 시행: 날짜는 YYYY-MM-DD');
      meta.previous = m[2];
    } else if (key === 'consent') {
      // 다시 동의가 필요한 판의 시행일들(ADR-0802)
      const ds = m[2].split(', ');
      if (!ds.every(realDate) || ds.some((d, k) => k > 0 && d <= ds[k - 1])) fail(i + 1, '동의: YYYY-MM-DD를 이른 것부터 ", "로 잇는다');
      meta.consent = ds;
    } else {
      meta[key] = plainText(m[2], i + 1);
    }
  }
  for (const [key, rule] of Object.entries(metaRule)) {
    const missing = key === 'related' ? meta.related.length === 0 : meta[key] === null;
    if (rule === 'required' && missing) fail(2, `${Object.keys(META_KEYS).find((k) => META_KEYS[k] === key)}: 줄이 없다`);
  }

  // ---- 블록 ----
  const blocks = [];
  const LIST_RE = /^(?:(- )|(\d+)\. )(\S.*)$/;
  const SUB_RE = /^ {3}(?:(- )|(\d+)\. |([가-힣])\. )(\S.*)$/;
  while (i < lines.length) {
    const l = lines[i];
    const no = i + 1;
    if (l === '') {
      i++;
      continue;
    }
    if (/^\s/.test(l)) fail(no, '들여 쓴 줄은 목록 항목 아래(하위 목록)에서만 쓴다');
    if (l.startsWith('```')) {
      if (l !== '```') fail(no, '코드 블록에 언어 표시를 두지 않는다');
      const body = [];
      let j = i + 1;
      while (j < lines.length && lines[j] !== '```') {
        if (lines[j].includes('`')) fail(j + 1, '코드 블록 안에 백틱을 쓸 수 없다');
        body.push(lines[j]);
        j++;
      }
      if (j >= lines.length) fail(no, '닫는 ```가 없다');
      if (body.length === 0) fail(no, '빈 코드 블록');
      blocks.push({ t: 'pre', text: body.join('\n') });
      i = j + 1;
      continue;
    }
    if (l.startsWith('#')) {
      const m = /^(#{2,3}) (\S.*)$/.exec(l);
      if (!m) fail(no, '제목은 `## `·`### `만(첫 줄 말고 `# `는 없다)');
      if (!opts.headings) fail(no, '이 원천에서는 절 제목을 쓰지 않는다');
      // 도움말은 한 장이 /help의 절(h2) 하나라 장 안 소제목은 `## ` 한 층만 두고 h3로 그린다
      if (opts.headings === 'sub' && m[1].length !== 2) fail(no, '이 원천의 소제목은 `## `만 쓴다');
      const level = opts.headings === 'sub' ? 3 : m[1].length;
      if (level === 3 && opts.headings !== 'sub' && !blocks.some((b) => b.t === 'h2')) fail(no, '### 앞에 ## 가 있어야 한다');
      const { text, id } = anchor(m[2], no);
      blocks.push({ t: level === 2 ? 'h2' : 'h3', id, text });
      i++;
      if (i < lines.length && lines[i] !== '') fail(i + 1, '제목 다음 줄은 빈 줄이다');
      continue;
    }
    if (LIST_RE.test(l)) {
      const ordered = LIST_RE.exec(l)[1] === undefined;
      const items = [];
      let j = i;
      while (j < lines.length && lines[j] !== '') {
        const m = LIST_RE.exec(lines[j]);
        if (m) {
          if ((m[1] === undefined) !== ordered) fail(j + 1, '한 목록에 `- `와 `N. `를 섞지 않는다');
          if (ordered && Number(m[2]) !== items.length + 1) fail(j + 1, `목록 번호는 1부터 차례로 이어져야 한다(${items.length + 1}번 자리에 ${m[2]})`);
          items.push({ c: inline(m[3], j + 1) });
          j++;
          continue;
        }
        // 세 칸 들여 쓴 코드 블록: 바로 위 항목의 끝에 붙는다(그 단계에서 실행할 명령이 단계 안에 있게)
        if (lines[j] === '   ```') {
          const body = [];
          let k = j + 1;
          while (k < lines.length && lines[k] !== '   ```') {
            if (!lines[k].startsWith('   ') || lines[k].length === 3) fail(k + 1, '목록 안 코드 블록 줄은 세 칸 들여 쓰고 비우지 않는다');
            if (lines[k].includes('`')) fail(k + 1, '코드 블록 안에 백틱을 쓸 수 없다');
            body.push(lines[k].slice(3));
            k++;
          }
          if (k >= lines.length) fail(j + 1, '닫는 ```가 없다');
          if (body.length === 0) fail(j + 1, '빈 코드 블록');
          const last = items.at(-1);
          if (last.pre !== undefined || last.sub !== undefined) fail(j + 1, '항목 하나에 코드 블록은 하나이고 하위 목록과 함께 쓰지 않는다');
          last.pre = body.join('\n');
          j = k + 1;
          continue;
        }
        const s = SUB_RE.exec(lines[j]);
        if (!s) fail(j + 1, '목록 안에는 항목 줄과 세 칸 들여 쓴 하위 항목 줄·코드 블록만 둔다');
        const kind = s[1] !== undefined ? 'ul' : s[2] !== undefined ? 'ol' : 'ko';
        const last = items.at(-1);
        if (last.sub === undefined) last.sub = { kind, items: [] };
        else if (last.sub.kind !== kind) fail(j + 1, '한 하위 목록에 표지를 섞지 않는다');
        const n = last.sub.items.length;
        if (kind === 'ol' && Number(s[2]) !== n + 1) fail(j + 1, `하위 목록 번호는 1부터 차례로(${n + 1}번 자리에 ${s[2]})`);
        if (kind === 'ko' && s[3] !== '가나다라마바사아자차카타파하'[n]) fail(j + 1, `하위 목록 글자는 가부터 차례로(${n + 1}번째)`);
        last.sub.items.push(inline(s[4], j + 1));
        j++;
      }
      blocks.push({ t: ordered ? 'ol' : 'ul', items });
      i = j;
      continue;
    }
    if (l.startsWith(': ') || l.startsWith('|')) {
      if (!l.startsWith(': ')) fail(no, '표 앞에는 `: 캡션` 줄이 있어야 한다');
      const caption = plainText(l.slice(2), no);
      const row = (s, line) => {
        if (!/^\| .* \|$/.test(s)) fail(line, '표 줄은 `| 칸 | 칸 |` 모양이다');
        return s.slice(2, -2).split(' | ');
      };
      const headLine = lines[i + 1];
      const sep = lines[i + 2];
      if (headLine === undefined || sep === undefined) fail(no, '캡션 다음에 머리 줄과 구분 줄이 있어야 한다');
      const head = row(headLine, no + 1).map((c) => plainText(c, no + 1));
      // 구분 줄은 `|---|---|`·`| --- | --- |` 둘 다 받는다
      const sepCells = /^\|(?: ?-{3,} ?\|)+$/.test(sep) ? sep.slice(1, -1).split('|').map((c) => c.trim()) : [];
      if (sepCells.length !== head.length) fail(no + 2, '구분 줄은 칸마다 --- 이고 칸 수가 머리와 같다');
      const rows = [];
      let j = i + 3;
      while (j < lines.length && lines[j] !== '') {
        const cells = row(lines[j], j + 1);
        if (cells.length !== head.length) fail(j + 1, `칸 수가 머리(${head.length})와 다르다`);
        rows.push(cells.map((c) => inline(c, j + 1)));
        j++;
      }
      if (rows.length === 0) fail(no, '본문 줄이 없는 표');
      blocks.push({ t: 'table', caption, head, rows });
      i = j;
      continue;
    }
    if (l.startsWith('>')) {
      const m = /^> \[!(정보|주의)\]$/.exec(l);
      if (!m) fail(no, '인용은 콜아웃(`> [!정보]`·`> [!주의]` 줄로 시작)만');
      const ps = [];
      let cur = [];
      let j = i + 1;
      while (j < lines.length && lines[j].startsWith('>')) {
        if (lines[j] === '>') {
          if (cur.length) ps.push(cur);
          cur = [];
        } else if (lines[j].startsWith('> ')) cur.push(lines[j].slice(2));
        else fail(j + 1, '콜아웃 줄은 `> `로 시작한다');
        j++;
      }
      if (cur.length) ps.push(cur);
      if (ps.length === 0) fail(no, '빈 콜아웃');
      if (j < lines.length && lines[j] !== '') fail(j + 1, '콜아웃 다음 줄은 빈 줄이다');
      blocks.push({ t: 'note', tone: NOTE_TONES[m[1]], ps: ps.map((p, k) => inline(p.join(' '), i + 2 + k)) });
      i = j;
      continue;
    }
    if (l.startsWith('![')) {
      const m = /^!\[([^\]]*)\]\(([a-z0-9-]+\.(?:png|webp|mp4))(?: "([^"]+)")?\)$/.exec(l);
      if (!m) fail(no, '그림 줄 모양: ![대체 글](이름.png 또는 이름-light.webp, 이름-light.mp4 "캡션"), 캡션은 없어도 된다');
      if (lines[i + 1] !== undefined && lines[i + 1] !== '') fail(no + 1, '그림은 한 줄짜리 문단이다');
      const [, alt, name, cap] = m;
      if (alt === '') fail(no, `대체 글이 비었다(장식 그림만 ${DECORATIVE_ALT})`);
      const size = figures.get(name);
      if (size === undefined) fail(no, `그림 ${name}이(가) worker/assets의 에셋 목록에 없다`);
      blocks.push({ t: 'figure', name, alt: alt === DECORATIVE_ALT ? '' : plainText(alt, no), caption: cap === undefined ? null : plainText(cap, no), w: size.w, h: size.h });
      i++;
      continue;
    }
    if (/^([-*+] |\d+[.)]|===|---)/.test(l)) fail(no, `부분집합 밖의 줄이다: ${l.slice(0, 20)}`);
    const para = [];
    let j = i;
    while (j < lines.length && lines[j] !== '') {
      if (/^(#|>|\||: |[-*+] |\d+\. |```|!\[|\s)/.test(lines[j])) fail(j + 1, `문단 안에 부분집합 밖의 줄이 섞였다: ${lines[j].slice(0, 20)}`);
      para.push(lines[j]);
      j++;
    }
    blocks.push({ t: 'p', c: inline(para.join(' '), i + 1) });
    i = j;
  }
  if (blocks.length === 0) fail(1, '본문이 없다');
  return { title, ...meta, blocks, links, ids: [...ids] };
}

/**
 * 링크 대상 확인: 사이트 경로 표(paths: Set)와 앵커 표(anchors: Map<경로, Set<id>>)로 본다.
 * 같은 장 안의 #id는 self 경로의 앵커로 본다 → 위반 메시지 배열
 */
export function linkErrors(where, self, links, paths, anchors) {
  const errs = [];
  for (const { href, line } of links) {
    if (href.startsWith('mailto:') || href.startsWith('https://')) continue;
    const [path, id] = href.startsWith('#') ? [self, href.slice(1)] : href.split('#');
    if (!paths.has(path)) {
      errs.push(`${where}:${line}: 사이트에 없는 경로다: ${path}`);
      continue;
    }
    if (id !== undefined && !(anchors.get(path) ?? new Set()).has(id)) errs.push(`${where}:${line}: ${path}에 #${id} 앵커가 없다`);
  }
  return errs;
}

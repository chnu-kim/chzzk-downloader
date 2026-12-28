#!/usr/bin/env node
// design-copy gate(docs/design/system/governance.md §2.4, DC1~DC14).
// 문구 원천(copy deck)인 app/src/lib/copy/ko.ts(와 조각 KO_PARTS)·errors.ts, worker/src/http/copy.ts와 help/*.md·site/**/*.md를 읽어
// 용어집·어미·조사·구두점·키 규칙을 검사한다. deck은 둘이다(ADR-0034): 앱 deck(ko.ts·errors.ts, 해요체)과
// 웹 deck(copy.ts·help·site, 본문 합쇼체·요청만 ~하세요·제목 명사형). terms.json rules의 deck 값이 규칙을 한쪽에만 건다. 기계 원천은 design/copy/terms.json이고,
// 사람 원천 content.md §4 용어집 표와 양방향 패리티를 본다(허용 목록 없이 통과해야 한다).
// 의존성 0(Node 표준 모듈만). 위반 레코드는 계약 §1.3 모양 { rule, file, line, text, msg }.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runGate } from './allow.mjs';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const FAMILIES = ['DC'];

export const FILES = {
  ko: 'app/src/lib/copy/ko.ts',
  errors: 'app/src/lib/copy/errors.ts',
  worker: 'worker/src/http/copy.ts',
};
/**
 * 앱 deck `ko`의 조각 파일(레인별로 나눈 문구). `ko.ts`가 펼쳐 한 객체로 만든다. 글자 규칙은 파일마다 보고,
 * 겹친 키·겹친 값·안 쓰는 키·녹화 묶음처럼 deck 전체를 보는 규칙은 조각을 합쳐서 본다
 */
export const KO_PARTS = ['download', 'files', 'home', 'live', 'guide'].map((n) => `app/src/lib/copy/${n}.ts`);
export const TERMS_PATH = 'design/copy/terms.json';
const CONTENT_MD = 'docs/design/system/content.md';
const DOC_FILES = ['docs/design/system/patterns.md', 'docs/design/system/web.md'];
const HELP_DIR = 'help';
/** Windows 설치기 문구 원천(installer-ui.nsh의 한국어 LangString). 도움말과 같은 글자 규칙(DC1·DC2·DC5)만 본다.
 *  키는 `installer.<LangString 이름>`이라 terms.json allow가 키(또는 `installer.*`)로 예외를 줄 수 있다 */
export const INSTALLER_NSH = 'app/src-tauri/windows/installer-ui.nsh';
/** 웹 문서 원천(ADR-0039). site/legal/ 아래는 법률 문서다(법정 용어 예외, terms.json legal) */
const SITE_DIR = 'site';
const LEGAL_PREFIX = 'site/legal/';

const HANGUL = /[\u3131-\u318E\uAC00-\uD7A3]/;
/** 마크다운 원천(help·site 아래 .md)에 적용하는 규칙(governance DC11: 도움말 원천은 DC1·DC2·DC5 대상) */
const HELP_RULES = new Set(['DC1', 'DC2', 'DC5']);
/** deck 종류 → 문체(ADR-0034). 앱은 해요체, 웹은 합쇼체 */
export const REGISTER = { ko: 'app', errors: 'app', worker: 'web', help: 'web', site: 'web' };
/** 웹 고지 상수가 앱 값과 함께 담아야 하는 사실 낱말(DC6, ADR-0034). 앱 값에 있으면 웹 값에도 있어야 한다 */
export const FACT_WORDS = ['VOD 클립 다운로더', '네이버', '치지직', '비공식'];
/**
 * 웹 비공식 고지(긴 판)가 앱 값과 상관없이 담아야 하는 사실 낱말(ADR-0034 덧붙임, 사이트 개편 5회차).
 * 앱 값은 아직 ‘관련 없는’이라 FACT_WORDS처럼 두 deck 비교로는 넣을 수 없다(앱 코드는 이번 범위 밖, 다음 앱 릴리스 copy 목록).
 * 그동안 웹 값이 이 사실에서 물러나지 않게 웹 쪽만 단언한다. 상표 문장은 웹에서 이용약관 제14조에만 둔다(ADR-0901). 앱 값이 같아지면 FACT_WORDS로 옮긴다
 */
export const WEB_FACT_WORDS = ['보증'];
/** 키 접미로 쓰지 않는 말(content.md §2 키 이름, §15.1 `lead` 없음) */
const BANNED_SUFFIXES = ['tip', 'why', 'danger', 'word', 'NoBytes', 'lead'];
/** 앱과 Worker의 값이 바이트까지 같아야 하는 상수(governance DC6, content.md §2 두 deck 공통 상수) */
const SHARED_CONSTANTS = [['skipLink'], ['copyright'], ['app.title', 'siteName']];
/** 같은 키가 두 deck에 있고 사실 낱말(FACT_WORDS)이 같아야 하는 고지 상수(문체는 deck마다 다르다, ADR-0034) */
// 앱은 설정 › 정보, 웹은 모든 화면의 바닥글에 있다. 한 줄 고지(notice.short)는 없앴다(ADR-0801·0901)
const FACT_CONSTANTS = [
  ['NOTICE_UNOFFICIAL', 'notice.unofficial'],
];

// ---------------------------------------------------------------------------
// TS 토크나이저(주석 제거, 문자열·템플릿·정규식 리터럴 구분, 줄 번호)
// ---------------------------------------------------------------------------

const ID_START = /[A-Za-z_$]/;
const ID_PART = /[A-Za-z0-9_$]/;
const OPENS = new Set(['(', '[', '{']);
const CLOSES = new Set([')', ']', '}']);
/** 이 구두점 뒤의 `/`는 나눗셈이 아니라 정규식 리터럴의 시작이다 */
const REGEX_PREV = new Set(['(', ',', '=', ':', '[', '!', '&', '|', '?', '{', '}', ';', '+', '-', '*', '%', '<', '>', '~', '^', '=>', '??']);

/**
 * TS 소스를 토큰으로 나눈다. 토큰은 { t: 'str'|'id'|'num'|'p'|'re', v, line }이다.
 * 문자열 토큰은 이스케이프를 푼 값이고, 백틱은 `tpl: true`에 `${식}`을 `{이름}`(단순 식별자) 또는
 * `{expr}`로 정규화한 값이다. 템플릿 식 안의 문자열은 `inner`에 따로 담는다.
 * 문자열 토큰에는 `key`(객체 키 자리)·`meta`(import 경로·case 라벨)가 붙는다.
 */
export function tokenize(src, startLine = 1) {
  const toks = [];
  const n = src.length;
  let i = 0;
  let line = startLine;

  function readEscape() {
    const c = src[i + 1];
    i += 2;
    switch (c) {
      case 'n': return '\n';
      case 't': return '\t';
      case 'r': return '\r';
      case 'b': return '\b';
      case 'f': return '\f';
      case 'v': return '\v';
      case '0': return '\0';
      case 'x': {
        const h = src.slice(i, i + 2);
        i += 2;
        return String.fromCharCode(parseInt(h, 16));
      }
      case 'u': {
        if (src[i] === '{') {
          const e = src.indexOf('}', i);
          const cp = parseInt(src.slice(i + 1, e), 16);
          i = e + 1;
          return String.fromCodePoint(cp);
        }
        const h = src.slice(i, i + 4);
        i += 4;
        return String.fromCharCode(parseInt(h, 16));
      }
      case '\r':
        if (src[i] === '\n') i++;
        line++;
        return '';
      case '\n':
        line++;
        return '';
      default:
        return c ?? '';
    }
  }

  function readString(q) {
    const startLineNo = line;
    i++;
    let v = '';
    while (i < n && src[i] !== q) {
      if (src[i] === '\\') {
        v += readEscape();
        continue;
      }
      if (src[i] === '\n') break; // 닫히지 않은 문자열: 여기서 끊는다
      v += src[i++];
    }
    i++;
    return { t: 'str', v, line: startLineNo };
  }

  function readTemplate() {
    const startLineNo = line;
    i++;
    let v = '';
    const inner = [];
    while (i < n && src[i] !== '`') {
      if (src[i] === '\\') {
        v += readEscape();
        continue;
      }
      if (src[i] === '$' && src[i + 1] === '{') {
        i += 2;
        const exprStart = i;
        const exprLine = line;
        let depth = 1;
        while (i < n) {
          const ch = src[i];
          if (ch === '\n') {
            line++;
            i++;
            continue;
          }
          if (ch === '"' || ch === "'") {
            readString(ch);
            continue;
          }
          if (ch === '`') {
            readTemplate();
            continue;
          }
          if (ch === '{') depth++;
          else if (ch === '}' && --depth === 0) break;
          i++;
        }
        const expr = src.slice(exprStart, i);
        i++;
        for (const t of tokenize(expr, exprLine)) if (t.t === 'str') inner.push(t);
        v += /^\s*[A-Za-z_$][\w$]*\s*$/.test(expr) ? `{${expr.trim()}}` : '{expr}';
        continue;
      }
      if (src[i] === '\n') line++;
      v += src[i++];
    }
    i++;
    return { t: 'str', v, line: startLineNo, tpl: true, inner };
  }

  function regexAllowed() {
    const p = toks[toks.length - 1];
    if (!p) return true;
    if (p.t === 'p') return REGEX_PREV.has(p.v);
    if (p.t === 'id') return ['return', 'typeof', 'case', 'in', 'of', 'delete', 'void'].includes(p.v);
    return false;
  }

  while (i < n) {
    const c = src[i];
    if (c === '\n') {
      line++;
      i++;
      continue;
    }
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (c === '/' && src[i + 1] === '/') {
      while (i < n && src[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && src[i + 1] === '*') {
      const e = src.indexOf('*/', i + 2);
      const end = e < 0 ? n : e + 2;
      for (let k = i; k < end; k++) if (src[k] === '\n') line++;
      i = end;
      continue;
    }
    if (c === '"' || c === "'") {
      toks.push(readString(c));
      continue;
    }
    if (c === '`') {
      toks.push(readTemplate());
      continue;
    }
    if (c === '/' && regexAllowed()) {
      let j = i + 1;
      let inClass = false;
      let ok = false;
      while (j < n && src[j] !== '\n') {
        if (src[j] === '\\') {
          j += 2;
          continue;
        }
        if (src[j] === '[') inClass = true;
        else if (src[j] === ']') inClass = false;
        else if (src[j] === '/' && !inClass) {
          ok = true;
          break;
        }
        j++;
      }
      if (ok) {
        j++;
        while (j < n && /[A-Za-z]/.test(src[j])) j++;
        toks.push({ t: 're', v: src.slice(i, j), line });
        i = j;
        continue;
      }
    }
    if (ID_START.test(c)) {
      let j = i + 1;
      while (j < n && ID_PART.test(src[j])) j++;
      toks.push({ t: 'id', v: src.slice(i, j), line });
      i = j;
      continue;
    }
    if (/[0-9]/.test(c)) {
      let j = i + 1;
      while (j < n && /[0-9A-Za-z_.]/.test(src[j])) j++;
      toks.push({ t: 'num', v: src.slice(i, j), line });
      i = j;
      continue;
    }
    const three = src.slice(i, i + 3);
    if (three === '...') {
      toks.push({ t: 'p', v: '...', line });
      i += 3;
      continue;
    }
    const two = src.slice(i, i + 2);
    if (two === '=>' || two === '?.' || two === '??') {
      toks.push({ t: 'p', v: two, line });
      i += 2;
      continue;
    }
    toks.push({ t: 'p', v: c, line });
    i++;
  }

  // 객체 키 자리·import/case 문자열 표시(사용자에게 보이는 문구가 아니다)
  for (let k = 0; k < toks.length; k++) {
    const t = toks[k];
    if (t.t !== 'str') continue;
    const prev = toks[k - 1];
    const next = toks[k + 1];
    if (next?.t === 'p' && next.v === ':' && prev?.t === 'p' && (prev.v === '{' || prev.v === ',')) t.key = true;
    if (prev?.t === 'id' && ['case', 'from', 'import'].includes(prev.v)) t.meta = true;
    if (prev?.t === 'p' && prev.v === '(' && toks[k - 2]?.t === 'id' && toks[k - 2].v === 'import') t.meta = true;
  }
  return toks;
}

/** 토큰 열의 모든 문자열 토큰(템플릿 식 안의 것 포함). 객체 키·import 경로·case 라벨은 뺀다. */
export function allStrings(toks) {
  const out = [];
  const walk = (list) => {
    for (const t of list) {
      if (t.t !== 'str') continue;
      if (!t.key && !t.meta) out.push(t);
      if (t.inner) walk(t.inner);
    }
  };
  walk(toks);
  return out;
}

export function matchClose(toks, i) {
  let d = 0;
  for (let j = i; j < toks.length; j++) {
    const t = toks[j];
    if (t.t !== 'p') continue;
    if (OPENS.has(t.v)) d++;
    else if (CLOSES.has(t.v) && --d === 0) return j;
  }
  return toks.length - 1;
}

/** 값 식의 끝: 깊이 0의 `,` 또는 바깥을 닫는 `}`·`)`·`]`의 위치(소비하지 않는다) */
export function exprEnd(toks, i) {
  let d = 0;
  for (let j = i; j < toks.length; j++) {
    const t = toks[j];
    if (t.t !== 'p') continue;
    if (OPENS.has(t.v)) d++;
    else if (CLOSES.has(t.v)) {
      if (d === 0) return j;
      d--;
    } else if (t.v === ',' && d === 0) return j;
  }
  return toks.length;
}

const isP = (t, v) => t?.t === 'p' && t.v === v;

/** 값 식에서 사용자 문구 문자열 토큰을 모은다(조각별로 따로) */
function valueStrings(toks, from, to) {
  const out = [];
  for (let j = from; j < to; j++) {
    const t = toks[j];
    if (t.t === 'str' && !t.key && !t.meta) out.push(t);
  }
  return out;
}

function parseObject(toks, i, path, out) {
  while (i < toks.length) {
    const tk = toks[i];
    if (isP(tk, '}')) return i;
    if (isP(tk, ',')) {
      i++;
      continue;
    }
    if (isP(tk, '...')) {
      i = exprEnd(toks, i + 1);
      continue;
    }
    let key = null;
    if ((tk.t === 'str' && !tk.tpl) || tk.t === 'id' || tk.t === 'num') {
      key = tk.v;
      i++;
    } else if (isP(tk, '[')) {
      i = matchClose(toks, i) + 1;
      if (isP(toks[i], ':')) i = exprEnd(toks, i + 1);
      continue;
    } else {
      i++;
      continue;
    }
    if (isP(toks[i], ':')) {
      i++;
      if (isP(toks[i], '{')) {
        i = parseObject(toks, i + 1, [...path, key], out) + 1;
        continue;
      }
      const end = exprEnd(toks, i);
      const full = [...path, key].join('.');
      for (const s of valueStrings(toks, i, end)) {
        s.entryKey = full;
        out.push({ key: full, value: s.v, line: s.line, tok: s });
      }
      i = end;
    } else if (isP(toks[i], '(')) {
      // 메서드 축약형: 매개변수와 몸통을 건너뛴다
      i = matchClose(toks, i) + 1;
      if (isP(toks[i], '{')) i = matchClose(toks, i) + 1;
    }
    // 그 밖(축약 속성)은 다음 토큰으로
  }
  return i;
}

/** 최상위 `const X = { … }` 객체의 중첩 키 경로 → 값, 최상위 `const X = '…'` 문자열 */
function parseDeck(toks) {
  const out = [];
  let depth = 0;
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t.t === 'p') {
      if (OPENS.has(t.v)) depth++;
      else if (CLOSES.has(t.v)) depth--;
      continue;
    }
    if (depth !== 0 || t.t !== 'id' || !['const', 'let', 'var'].includes(t.v)) continue;
    const name = toks[i + 1];
    if (name?.t !== 'id') continue;
    let j = i + 2;
    let d = 0;
    for (; j < toks.length; j++) {
      const u = toks[j];
      if (u.t !== 'p') continue;
      if (OPENS.has(u.v)) d++;
      else if (CLOSES.has(u.v)) d--;
      else if (u.v === '=' && d === 0) break;
      else if (u.v === ';' && d === 0) {
        j = toks.length;
        break;
      }
    }
    const k = j + 1;
    if (k >= toks.length) continue;
    if (isP(toks[k], '{')) {
      i = parseObject(toks, k + 1, [], out);
    } else if (toks[k].t === 'str') {
      let m = k;
      const pieces = [toks[m]];
      while (isP(toks[m + 1], '+') && toks[m + 2]?.t === 'str') {
        m += 2;
        pieces.push(toks[m]);
      }
      for (const s of pieces) {
        s.entryKey = name.v;
        out.push({ key: name.v, value: s.v, line: s.line, tok: s, top: true });
      }
      i = m;
    }
  }
  return out;
}

/**
 * copy deck 소스에서 { key, value, line } 목록을 뽑는다. 키는 중첩 객체 경로를 `.`로 이은 것이고
 * (평평한 `'a.b': '…'` 키도 그대로), 문자열을 `+`로 이은 식과 삼항·화살표 함수 몸통의 문자열은
 * 조각마다 같은 키로 나온다. 템플릿의 `${n}`은 `{n}`으로 정규화한다.
 */
export function deckEntries(source) {
  return parseDeck(tokenize(source)).map(({ key, value, line }) => ({ key, value, line }));
}

/**
 * errors.ts는 객체 deck이 아니라 `copy(title, body, …)` 호출로 문구를 조합한다.
 * `case '<코드>'` 안의 첫 인자를 `errors.<코드>.title`, 둘째 인자를 `errors.<코드>.body`로 본다(합성 키).
 */
function parseErrors(toks) {
  const out = [];
  let code = null;
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t.t === 'id' && t.v === 'case' && toks[i + 1]?.t === 'str') {
      code = toks[i + 1].v;
      continue;
    }
    if (t.t !== 'id' || t.v !== 'copy' || !isP(toks[i + 1], '(') || toks[i - 1]?.v === 'function') continue;
    const close = matchClose(toks, i + 1);
    let argStart = i + 2;
    let argNo = 0;
    while (argStart < close && argNo < 2) {
      const end = Math.min(exprEnd(toks, argStart), close);
      const role = argNo === 0 ? 'title' : 'body';
      for (const s of valueStrings(toks, argStart, end)) {
        const key = `errors.${code ?? 'unknown'}.${role}`;
        s.entryKey = key;
        out.push({ key, value: s.v, line: s.line, tok: s, synthetic: true });
      }
      argStart = end + 1;
      argNo++;
    }
    i = close;
  }
  return out;
}

/** errors.ts 소스에서 합성 키 `errors.<코드>.title|body`의 { key, value, line } 목록 */
export function errorEntries(source) {
  return parseErrors(tokenize(source)).map(({ key, value, line }) => ({ key, value, line }));
}

// ---------------------------------------------------------------------------
// 파일·문서 읽기
// ---------------------------------------------------------------------------

function readText(root, rel) {
  const p = join(root, rel);
  if (!existsSync(p)) return null;
  return readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
}

function walk(dir, accept, out = []) {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) {
      if (name === 'node_modules' || name === 'bindings') continue;
      walk(p, accept, out);
    } else if (accept(name)) out.push(p);
  }
  return out;
}

/** 마크다운 표 한 줄을 셀로 나눈다(`\|`는 구분자가 아니다) */
function cells(line) {
  return line.split(/(?<!\\)\|/).slice(1, -1).map((c) => c.trim());
}

function section(md, headingRe) {
  const lines = md.split('\n');
  const s = lines.findIndex((l) => headingRe.test(l));
  if (s < 0) return [];
  let e = lines.findIndex((l, i) => i > s && /^## /.test(l));
  if (e < 0) e = lines.length;
  return lines.slice(s, e).map((text, k) => ({ n: s + k + 1, text }));
}

const stripMd = (x) => x.replace(/\*\*/g, '').replace(/`/g, '').trim();

/** 괄호 안의 쉼표는 구분자가 아니다 */
function splitTop(str) {
  const out = [];
  let d = 0;
  let cur = '';
  for (let i = 0; i < str.length; i++) {
    const c = str[i];
    if (c === '(' || c === '（') d++;
    if (c === ')' || c === '）') d--;
    if (c === ',' && d === 0 && str[i + 1] === ' ') {
      out.push(cur);
      cur = '';
      i++;
      continue;
    }
    cur += c;
  }
  out.push(cur);
  return out.map((x) => x.trim()).filter(Boolean);
}

/** content.md §4 용어집 표 → [{ concept, avoid: string[], line }] */
export function parseGlossaryTable(md) {
  const rows = [];
  for (const { n, text } of section(md, /^## 4\. /)) {
    if (!text.startsWith('|')) continue;
    const c = cells(text);
    if (c.length < 3 || c[0] === '개념' || /^-+$/.test(c[0])) continue;
    rows.push({ concept: stripMd(c[0]), avoid: splitTop(stripMd(c[2]).replace(/["“”]/g, '')), line: n });
  }
  return rows;
}

const KEY_RE = '[A-Za-z][A-Za-z0-9]*(?:\\.[A-Za-z0-9]+)+';

/** content.md §15 표의 "새 키·문구" 열에서 `` `키` **값** `` 쌍을 뽑는다 */
export function parseNewCopyPairs(md) {
  const pairs = [];
  const keys = new Set();
  let col = -1;
  for (const { n, text } of section(md, /^## 15\. /)) {
    if (!text.startsWith('|')) {
      col = -1;
      continue;
    }
    // 표의 백틱 키만 "문서가 아는 키"로 본다(문단에 적힌 지운 키는 뺀다)
    for (const m of text.matchAll(new RegExp('`(' + KEY_RE + '|[a-z][A-Za-z0-9]+)(?:\\.\\*)?`', 'g'))) keys.add(m[1]);
    const c = cells(text);
    if (/^-+$/.test(c[0] ?? '')) continue;
    const head = c.findIndex((x) => /^새\b|^새 /.test(x));
    if (head >= 0 && !c.some((x) => /`/.test(x))) {
      col = head;
      continue;
    }
    if (col < 0 || c.length <= col) continue;
    for (const m of c[col].matchAll(new RegExp('`(' + KEY_RE + ')`\\s*\\*\\*(.+?)\\*\\*', 'g'))) {
      pairs.push({ key: m[1], value: m[2].replace(/\s+/g, ' ').trim(), line: n });
    }
  }
  return { pairs, keys };
}

/** patterns.md·web.md 본문(코드 블록 밖)의 백틱 키 → [{ key, line }] */
export function parseDocKeys(md, knownKeys) {
  const out = [];
  let fenced = false;
  const lines = md.split('\n');
  for (let k = 0; k < lines.length; k++) {
    const text = lines[k];
    if (/^\s*```/.test(text)) {
      fenced = !fenced;
      continue;
    }
    if (fenced) continue;
    for (const m of text.matchAll(/`([^`]+)`/g)) {
      const key = m[1];
      if (!new RegExp('^' + KEY_RE + '$').test(key)) continue;
      if (/\.(?:md|ts|css|json|svelte|mjs|rs|html|yml|toml|svg|png|ico|js)$/.test(key)) continue;
      const last = key.split('.').pop();
      if (['title', 'body', 'help', 'label', 'a11y'].includes(last) || knownKeys.has(key)) out.push({ key, line: k + 1 });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// terms.json
// ---------------------------------------------------------------------------

export function loadTerms(root) {
  const text = readText(root, TERMS_PATH);
  if (text === null) throw new Error(`${TERMS_PATH}가 없다`);
  let t;
  try {
    t = JSON.parse(text);
  } catch (e) {
    throw new Error(`${TERMS_PATH}: JSON이 깨졌다: ${e.message}`);
  }
  const bad = (m) => {
    throw new Error(`${TERMS_PATH}: ${m}`);
  };
  if (!Array.isArray(t.glossary)) bad('glossary가 배열이 아니다');
  if (!t.patterns || typeof t.patterns !== 'object') bad('patterns가 객체가 아니다');
  if (!Array.isArray(t.rules)) bad('rules가 배열이 아니다');
  if (!Array.isArray(t.interjections)) bad('interjections가 배열이 아니다');
  if (!Array.isArray(t.opensWindow)) bad('opensWindow가 배열이 아니다');
  if (!Array.isArray(t.allow)) bad('allow가 배열이 아니다');
  for (const g of t.glossary) {
    if (typeof g.concept !== 'string' || !Array.isArray(g.use) || !Array.isArray(g.avoid)) bad('glossary 항목 모양이 틀렸다');
    for (const a of g.avoid) if (!(a in t.patterns)) bad(`patterns에 "${a}" 키가 없다`);
  }
  for (const [k, p] of Object.entries(t.patterns)) {
    if (p === null) continue;
    try {
      new RegExp(p, 'gu');
    } catch (e) {
      bad(`patterns["${k}"] 정규식 오류: ${e.message}`);
    }
  }
  for (const r of t.rules) {
    if (!/^DC\d{1,2}$/.test(r.id ?? '') || typeof r.pattern !== 'string') bad('rules 항목은 { id: DCn, pattern } 이어야 한다');
    try {
      new RegExp(r.pattern, 'gu');
    } catch (e) {
      bad(`rules ${r.id} 정규식 오류: ${e.message}`);
    }
  }
  if (t.legal !== undefined) {
    if (!Array.isArray(t.legal)) bad('legal이 배열이 아니다');
    for (const l of t.legal) if (typeof l.word !== 'string' || l.word === '' || typeof l.reason !== 'string' || l.reason.trim().length < 4) bad('legal 항목은 { word, reason(4자 이상) } 이어야 한다');
  }
  for (const r of t.rules) if (r.deck !== undefined && r.deck !== 'app' && r.deck !== 'web') bad(`rules ${r.id}의 deck은 app·web 중 하나다`);
  if (t.loginPair !== undefined) {
    const lp = t.loginPair;
    if (!lp || !Array.isArray(lp.keys) || !Array.isArray(lp.files)) bad('loginPair는 { keys: [], files: [] } 이어야 한다');
    for (const a of lp.keys) if (typeof a.key !== 'string' || typeof a.reason !== 'string' || a.reason.trim().length < 4) bad('loginPair.keys 항목은 { key, reason(4자 이상) } 이어야 한다');
    for (const a of lp.files) if (typeof a.file !== 'string' || typeof a.reason !== 'string' || a.reason.trim().length < 4) bad('loginPair.files 항목은 { file, reason(4자 이상) } 이어야 한다');
  }
  for (const a of t.allow) {
    if (typeof a.key !== 'string' || typeof a.word !== 'string' || typeof a.reason !== 'string' || a.reason.trim().length < 4) {
      bad('allow 항목은 { key, word, reason(4자 이상) } 이어야 한다');
    }
  }
  if (t.receiveSense !== undefined) {
    const rs = t.receiveSense;
    if (!rs || typeof rs.pattern !== 'string' || !Array.isArray(rs.allow)) bad('receiveSense는 { pattern, allow: [] } 이어야 한다');
    try {
      new RegExp(rs.pattern, 'gu');
    } catch (e) {
      bad(`receiveSense 정규식 오류: ${e.message}`);
    }
    // 허용 구절은 금지 글자를 품어야 하고(아니면 아무것도 허용하지 않는 항목) 근거가 있어야 한다(T26.1 '키 + 구절 + 근거')
    for (const a of rs.allow) {
      if (typeof a.key !== 'string' || a.key === '' || typeof a.word !== 'string' || !new RegExp(rs.pattern, 'u').test(a.word) || typeof a.reason !== 'string' || a.reason.trim().length < 4) {
        bad('receiveSense.allow 항목은 { key, word(금지 글자를 품은 구절), reason(4자 이상) } 이어야 한다');
      }
    }
  }
  return t;
}

/** terms.json ↔ content.md §4 양방향 패리티. 위반 레코드를 돌려준다 */
export function glossaryParity(root, terms) {
  const out = [];
  const md = readText(root, CONTENT_MD);
  if (md === null) throw new Error(`${CONTENT_MD}가 없다`);
  const rows = parseGlossaryTable(md);
  const byConcept = new Map(rows.map((r) => [r.concept, r]));
  const jsonByConcept = new Map(terms.glossary.map((g) => [g.concept, g]));
  const v = (file, line, text, msg) => out.push({ rule: 'DC1', file, line, text, msg });
  for (const r of rows) {
    const g = jsonByConcept.get(r.concept);
    if (!g) {
      v(CONTENT_MD, r.line, r.concept, `용어집 행이 terms.json glossary에 없다: ${r.concept}`);
      continue;
    }
    for (const a of r.avoid) {
      if (!g.avoid.includes(a)) v(CONTENT_MD, r.line, `${r.concept}/${a}`, `쓰지 않는 말이 terms.json에 없다: ${r.concept} → ${a}`);
    }
    for (const a of g.avoid) {
      if (!r.avoid.includes(a)) v(TERMS_PATH, 0, `${r.concept}/${a}`, `terms.json의 쓰지 않는 말이 content.md §4 표에 없다: ${r.concept} → ${a}`);
    }
  }
  for (const g of terms.glossary) {
    if (!byConcept.has(g.concept)) v(TERMS_PATH, 0, g.concept, `terms.json glossary 행이 content.md §4 표에 없다: ${g.concept}`);
  }
  const used = new Set(terms.glossary.flatMap((g) => g.avoid));
  for (const k of Object.keys(terms.patterns)) {
    if (!used.has(k)) v(TERMS_PATH, 0, k, `patterns 키가 어느 쓰지 않는 말과도 짝이 아니다: ${k}`);
  }
  return out;
}

// ---------------------------------------------------------------------------
// 규칙 적용
// ---------------------------------------------------------------------------

function compileRules(terms) {
  const rules = [];
  for (const r of terms.rules) rules.push({ id: r.id, re: new RegExp(r.pattern, 'gu'), note: r.note ?? '', deck: r.deck });
  if (terms.interjections.length) {
    const alt = terms.interjections.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
    // 문장 맨 앞의 감탄사만 본다("와"·"아"는 조사·접두와 겹치므로 단독으로 쓰인 자리만)
    rules.push({ id: 'DC1', re: new RegExp(`(?:^|[.?!]\\s)(?:${alt})(?=[,!.…]|$)`, 'gu'), note: '감탄사' });
  }
  for (const g of terms.glossary) {
    for (const a of g.avoid) {
      const p = terms.patterns[a];
      if (p) rules.push({ id: 'DC1', re: new RegExp(p, 'gu'), note: `용어집: ${g.concept} → ${a}`, glossary: true });
    }
  }
  return rules;
}

function ruleApplies(id, deck, lit, hangul) {
  if (id === 'DC9') return hangul || deck.kind !== 'errors';
  if (id === 'DC8') {
    const key = lit.entryKey;
    if (key === undefined) return hangul;
    return hangul && /\.(?:title|body)$/.test(key);
  }
  return hangul;
}

const isShellCommand = (v) => /^[a-z][a-z0-9_.-]*\s+-/.test(v);
const inPlatform = (key) => key !== undefined && key.split('.').includes('platform');

function allowed(terms, key, word, val = '') {
  // 키 없는 리터럴은 key가 'L1'인 항목만 받는다: L1 "자세히"의 고정 라벨(errors.ts)이고, 글자가 라벨을 품어야 한다
  if (key === undefined) return terms.allow.some((a) => a.key === 'L1' && val.includes(a.word) && a.word.includes(word));
  // 키 끝이 '.*'면 그 접두의 모든 키(설치기 installer.* 처럼 원천 하나 전체에 같은 예외)
  const keyMatch = (a) => a.key === key || (a.key.endsWith('.*') && key.startsWith(a.key.slice(0, -1)));
  return terms.allow.some((a) => keyMatch(a) && (a.word === '' || word.includes(a.word) || a.word.includes(word)));
}

/** 문서가 ‘ ’로 부르는 다른 프로그램의 창 이름(웹·앱 deck에 없다): Windows SmartScreen 경고 창 */
export const FOREIGN_SCREENS = ['PC 보호'];

/**
 * 문서가 `›` 경로로 부르는 운영체제 설정 화면(다른 프로그램의 화면 이름이라 용어집 대상이 아니다). 경로 전체가 글자 그대로
 * 나온 자리 안의 낱말만 건너뛴다: macOS ‘소프트웨어 업데이트’(help/engine.md macOS 절, UI 개편 문구표 E-4)
 */
export const FOREIGN_SETTING_PATHS = ['시스템 설정 › 일반 › 소프트웨어 업데이트'];

/** val의 [at, at+len) 글자가 FOREIGN_SETTING_PATHS 경로 하나 안에 있는가 */
export function inForeignSettingPath(val, at, len) {
  for (const p of FOREIGN_SETTING_PATHS) {
    for (let i = val.indexOf(p); i !== -1; i = val.indexOf(p, i + 1)) if (at >= i && at + len <= i + p.length) return true;
  }
  return false;
}

/** 설정 › 정보 [업데이트 확인] 결과 줄의 키 넷(DC-35 C-35-3: 같은 자리 같은 규칙, 마침표 없음) */
// 확인 불가 결과 줄은 배너 제목(update.untrusted)을 빌리지 않고 제 키를 쓴다(UI 개편 DC-65 R65-4). 배너 제목도 마침표 없이 둔다
export const UPDATE_RESULT_KEYS = ['settings.about.upToDate', 'settings.about.checkFailed', 'settings.about.checkOffline', 'settings.about.checkUntrusted', 'update.untrusted'];

/** val의 [at, at+len) 글자를 품은 ‘…(영문)’ 꼴 인용(다른 프로그램의 화면 이름)이면 따옴표까지의 인용 글자, 아니면 null */
export function quotedForeignName(val, at, len) {
  for (const q of val.matchAll(/‘([^’]+)’/g)) {
    const start = q.index + 1;
    const end = start + q[1].length;
    if (at >= start && at + len <= end && /\([A-Za-z][A-Za-z ]*\)$/.test(q[1])) return q[0];
  }
  return null;
}

/** 키 없는 리터럴과 키 있는 리터럴 모두에 적용하는 글자 규칙 */
/** 토스트 대상 자리 시험값(DC-62): 40자소 이름 */
export const TOAST_TARGET_TEST = '가'.repeat(40);
/** 토스트 본문 상한(자소, DC-62) */
export const TOAST_MAX_GRAPHEMES = 60;

/**
 * DC14 토스트 대상 자리(DC-62): `toast.*` 값에 ‘{…}’ 대상 자리가 있으면 글 맨 앞이고(따옴표째), 대상 자리를 40자소 시험값으로,
 * 나머지 변수를 세 자리 수로 채운 글이 60자소 이하다(40자소 제목이 든 두 줄 토스트). 변수 뒤 조사는 DC3가 본다
 */
export function toastTargetIssues(key, val) {
  if (!key.startsWith('toast.') || !val.includes('‘{')) return [];
  const out = [];
  if (!val.startsWith('‘{')) out.push(`DC14 토스트 대상 자리 ‘{…}’는 글 맨 앞이다: ${key}`);
  const filled = val.replace(/‘\{[^}]+\}’/g, `‘${TOAST_TARGET_TEST}’`).replace(/\{[^}]+\}/g, '999');
  const n = [...new Intl.Segmenter('ko', { granularity: 'grapheme' }).segment(filled)].length;
  if (n > TOAST_MAX_GRAPHEMES) out.push(`DC14 40자소 대상을 넣은 토스트가 ${n}자소다(상한 ${TOAST_MAX_GRAPHEMES}): ${key}`);
  return out;
}

/** 글자 안의 단추 인용 [ ] 가운데 내려받기 뜻 '받'이 든 라벨(마크다운 링크 글자 [..](..)는 뺀다) */
export function staleReceiveQuotes(val, pattern) {
  const recv = new RegExp(pattern, 'u');
  return [...val.matchAll(/\[([^\]\[]+)\](?!\()/g)].map((b) => b[1]).filter((label) => recv.test(label));
}

function literalViolations(deck, lit, ctx) {
  const out = [];
  const val = lit.v;
  const hangul = HANGUL.test(val);
  const key = lit.entryKey;
  const register = REGISTER[deck.kind];
  for (const r of ctx.rules) {
    if (deck.help && !HELP_RULES.has(r.id)) continue;
    if (r.deck !== undefined && r.deck !== register) continue;
    if (!ruleApplies(r.id, deck, lit, hangul)) continue;
    if (r.id === 'DC5' && isShellCommand(val)) continue;
    if (r.id === 'DC9' && inPlatform(key)) continue;
    r.re.lastIndex = 0;
    const m = r.re.exec(val);
    if (!m) continue;
    if (allowed(ctx.terms, key, m[0], val)) continue;
    // 문서 원천이 다른 프로그램의 화면 이름을 ‘ ’로 인용하고 원문 영어를 괄호로 붙인 곳(예: 개발자 도구의 ‘애플리케이션(Application)’)은 용어집 대상이 아니다.
    // 그 글자가 앱 deck의 허용 항목에도 그대로 있어야 한다(앱 안내와 같은 글자일 때만, cookie-howto-tab-name)
    if (r.glossary && deck.help) {
      const quote = quotedForeignName(val, m.index, m[0].length);
      if (quote !== null && ctx.terms.allow.some((a) => a.word === m[0] && (ctx.appEntries?.get(a.key) ?? '').includes(quote))) continue;
      if (inForeignSettingPath(val, m.index, m[0].length)) continue;
    }
    // 웹 질문형 제목(확인 페이지)은 아래 "?" 규칙과 허용 키가 맡는다
    if (r.deck === 'web' && key !== undefined && /\.title$/.test(key) && /[?？]\s*$/.test(val)) continue;
    // 법률 원천(site/legal/)의 법정 용어 예외(terms.json legal, ADR-0034)
    if (r.glossary && deck.legal && (ctx.terms.legal ?? []).some((l) => l.word.includes(m[0]) || m[0].includes(l.word))) continue;
    out.push({ rule: r.id, file: deck.rel, line: lit.line, text: val, msg: `${r.id} 금지: "${m[0]}"${r.note ? ` (${r.note})` : ''}` });
  }
  if (!hangul) return out;

  // 웹 제목은 명사형(ADR-0034·0046): 제목 키(…title·…Title·label)와 마크다운 제목 줄이 ‘다’·‘요’로 끝나지 않는다
  if (register === 'web') {
    const last = key?.split('.').pop() ?? '';
    const titleKey = key !== undefined && (last === 'title' || last === 'label' || /Title$/.test(last));
    if ((titleKey || lit.heading) && /(?:다|(?<![필중주개])요)[.!]?\s*$/.test(val) && !allowed(ctx.terms, key, '다')) {
      out.push({ rule: 'DC5', file: deck.rel, line: lit.line, text: val, msg: `DC5 웹 제목은 명사형이다(‘다’·‘요’로 끝나지 않는다)${key ? `: ${key}` : ''}` });
    }
  }

  // 키 역할(접미)에 기대는 DC5 규칙
  if (key !== undefined && !deck.help) {
    const last = key.split('.').pop();
    const titleLike = last === 'title' || last === 'label' || key.startsWith('toast.') || key.includes('.status.');
    const push = (rule, word, msg) => {
      if (!allowed(ctx.terms, key, word)) out.push({ rule, file: deck.rel, line: lit.line, text: val, msg });
    };
    if (titleLike && /\.\s*$/.test(val)) push('DC5', '.', `DC5 제목·라벨·토스트·상태 값은 끝에 마침표가 없다: ${key}`);
    if (titleLike && /\. /.test(val)) push('DC5', '. ', `DC5 제목·라벨·토스트·상태 값 안에 ". "가 없다(한 문장): ${key}`);
    if ((last === 'body' || last === 'help') && val !== '' && !/\.$/.test(val)) push('DC5', '.', `DC5 본문·도움말은 끝에 마침표가 있어야 한다: ${key}`);
    // 같은 자리 같은 규칙(DC-35 C-35-3): 설정 › 정보 업데이트 확인 결과 줄 넷은 상태 줄이라 마침표가 없다
    if (UPDATE_RESULT_KEYS.includes(key) && /\.\s*$/.test(val)) push('DC5', '.', `DC5 업데이트 확인 결과 줄은 끝에 마침표가 없다(C-35-3): ${key}`);
    // C-35-1: 오류 알림 안 폴더 바꾸기 라벨은 바꿀 대상(용어집 "저장 폴더")을 라벨 안에 담는다(앞 문맥이 없다)
    if (key === 'action.changeFolder' && !val.includes('저장 폴더')) push('DC5', '저장 폴더', `DC5 오류 알림의 폴더 바꾸기 라벨은 "저장 폴더"를 담는다(C-35-1): ${key}`);
    if (/status\./.test(key) || key.startsWith('list.group.')) {
      if (/[어아여해예에네돼워려나]요(?![가-힣])/.test(val) && !val.includes('곧 끝나요')) push('DC2', '요', `DC2 상태 조각에 해요체 문장이 섞였다: ${key}`);
    }
    if (last === 'title' || last === 'body') {
      // 키에 기대는 DC8은 위 정규식 규칙에서 이미 처리한다
    }
  }
  if (/[?？]/.test(val) && !(key !== undefined && /^dialog\.(?:[^.]+\.)+title$/.test(key))) {
    if (!allowed(ctx.terms, key, '?')) {
      out.push({ rule: 'DC5', file: deck.rel, line: lit.line, text: val, msg: `DC5 "?"는 dialog.*.title에만 쓴다${key ? `: ${key}` : ''}` });
    }
  }
  // 문서 원천의 버튼 인용: 앱에 말줄임 붙은 라벨만 있는데 말줄임을 떼고 인용하면 앱 글자와 다르다(content.md §5.2, app-label-ellipsis-dropped)
  if (deck.help && ctx.appValues !== undefined) {
    for (const b of val.matchAll(/\[([^\]\[]+)\]/g)) {
      const label = b[1];
      if (!label.endsWith('…') && ctx.appValues.has(`${label}…`) && !ctx.appValues.has(label)) {
        out.push({ rule: 'DC5', file: deck.rel, line: lit.line, text: val, msg: `DC5 앱 버튼은 말줄임까지 앱 글자 그대로 인용한다: [${label}] → [${label}…]` });
      }
    }
  }
  // 문서·Worker 원천의 앱 단추 인용 [ ]은 앱과 함께 바꾼다(decisions 개정 24 ②): 앱 deck에는 내려받기 뜻 '받' 라벨이 없으므로
  // [ ] 안의 '받' 활용은 옛 라벨([받기]·[이어받기])을 남긴 인용이다. 마크다운 링크 글자([영상 받기](/docs/…))는 단추 인용이 아니다(M20 리뷰 D4)
  if ((deck.help || deck.kind === 'worker') && ctx.terms.receiveSense) {
    for (const label of staleReceiveQuotes(val, ctx.terms.receiveSense.pattern)) {
      out.push({ rule: 'DC1', file: deck.rel, line: lit.line, text: val, msg: `DC1 앱 단추 인용은 지금 앱 라벨로 쓴다(decisions 개정 24 ②, UI 개편 DC-26 ①): [${label}]` });
    }
  }
  // 문서가 ‘이름’ 페이지·화면·창으로 부르는 이름은 웹·앱 deck의 실제 글자이거나 다른 프로그램의 창 이름(FOREIGN_SCREENS)이다
  if (deck.help && ctx.webValues !== undefined) {
    for (const q of val.matchAll(/‘([^’]+)’ ?(?:페이지|화면|창)/g)) {
      const name = q[1];
      if (!ctx.webValues.has(name) && !ctx.appValues.has(name) && !FOREIGN_SCREENS.includes(name)) {
        out.push({ rule: 'DC5', file: deck.rel, line: lit.line, text: val, msg: `DC5 문서가 부르는 페이지·화면 이름이 웹·앱 글자와 다르다: ‘${name}’` });
      }
    }
  }
  // 다른 창을 여는 버튼 라벨을 [ ]로 인용한 말줄임([변경…])은 라벨의 일부다
  const bare = deck.help ? val.replace(/\[([^\]\[]+)…\]/g, (all, label) => (ctx.terms.opensWindow.includes(label) ? `[${label}]` : all)) : val;
  if (bare.includes('…')) {
    const base = val.replace(/…$/, '').trim();
    const urlExample = /[/.]…|…\//.test(bare);
    const urlKey = key !== undefined && key.split('.')[0] === 'url';
    const ok = urlExample || urlKey || (val.endsWith('…') && ctx.terms.opensWindow.includes(base));
    if (!ok && !allowed(ctx.terms, key, '…')) {
      out.push({ rule: 'DC5', file: deck.rel, line: lit.line, text: val, msg: '…는 다른 창을 여는 버튼 라벨 끝(opensWindow)과 주소 예시에만 쓴다' });
    }
  }
  // 번호 박힌 문자열 외에 DC12(접근성·로그인 키)
  if (key !== undefined) {
    if (deck.kind === 'ko') for (const msg of toastTargetIssues(key, val)) out.push({ rule: 'DC14', file: deck.rel, line: lit.line, text: key, msg });
    if (key.startsWith('a11y.') && !val.startsWith('‘{')) {
      const word = val.split(' ')[0];
      if (!allowed(ctx.terms, key, word)) {
        out.push({ rule: 'DC12', file: deck.rel, line: lit.line, text: key, msg: `DC12 a11y 값은 ‘{…}’(대상)로 시작한다: ${key}` });
      }
    }
    if (key.startsWith('auth.') && val.includes('로그인 정보')) {
      out.push({ rule: 'DC12', file: deck.rel, line: lit.line, text: key, msg: `DC12 auth.* 키에 "로그인 정보"를 쓰지 않는다(앱 로그인은 "로그인"): ${key}` });
    }
    if ((key.startsWith('auth.revoked.') || key.startsWith('auth.reuse.')) && val.includes('관리자')) {
      out.push({ rule: 'DC12', file: deck.rel, line: lit.line, text: key, msg: `DC12 ${key}는 상태만 말한다("관리자" 금지)` });
    }
    // UI 개편 DC-84 C-84-1: 하루 상한은 하루에 새로 허가되는 채널 수다. 다운로드 횟수로 읽히는 낱말('받'·'다운로드')을 쓰지 않는다(DF-63)
    if (key.startsWith('auth.dailyLimit.') && !key.endsWith('.editorHint') && /받|다운로드/.test(val)) {
      out.push({ rule: 'DC12', file: deck.rel, line: lit.line, text: key, msg: `DC12 ${key}는 하루 자동 허가 수를 말한다(다운로드로 읽히는 '받'·'다운로드' 금지, C-84-1)` });
    }
    // UI 개편 DC-76 76-5(C-76-1, DF-X09): 파일 이름 규칙 길이 초과 문장은 줄이라는 동작만 말한다. 사용자가 셀 수 없는 바이트 수·상한 자리를 넣지 않는다
    if (key === 'settings.fileNameTemplate.error.tooLong' && /\d|바이트|\{max\}/.test(val)) {
      out.push({ rule: 'DC12', file: deck.rel, line: lit.line, text: key, msg: `DC12 ${key}에 숫자·'바이트'·{max}를 넣지 않는다(DC-76 76-5)` });
    }
    // DC-84 C-84-6: 다른 길로 로그인하는 대상은 단추 [다른 계정으로 로그인]과 같은 명사 '계정'이다('다른 채널로 로그인' 금지)
    if (key.startsWith('auth.') && /다른 채널로 로그인/.test(val)) {
      out.push({ rule: 'DC12', file: deck.rel, line: lit.line, text: key, msg: `DC12 ${key}: 로그인 대상은 '다른 계정'이다(단추 auth.otherAccount와 같은 명사, C-84-6)` });
    }
  }
  return out;
}

const refCache = new Map();

/** 키가 deck 밖 소스에서 참조되는가(정확한 문자열, 동적 접두, Worker는 COPY.경로) */
function referencedChecker(root, deck) {
  const cacheKey = `${root}|${deck.kind}`;
  if (refCache.has(cacheKey)) return refCache.get(cacheKey);
  const isWorker = deck.kind === 'worker';
  const base = join(root, isWorker ? 'worker/src' : 'app/src');
  // deck 원천 파일의 키 선언은 참조가 아니다(앱 deck은 조각 파일까지 뺀다)
  const sources = new Set([deck.rel, ...(isWorker ? [] : KO_PARTS)].map((rel) => resolve(join(root, rel))));
  const files = walk(base, (n) => /\.(?:ts|svelte)$/.test(n) && !/\.test\.ts$/.test(n)).filter((p) => !sources.has(resolve(p)));
  // 앱 deck의 OS 알림·전원 사유 키(notify.*·power.reason)는 Rust 대조 테스트(app/src-tauri/src)가 참조한다
  if (!isWorker) files.push(...walk(join(root, 'app/src-tauri/src'), (n) => /\.rs$/.test(n)));
  const texts = files.map((p) => readFileSync(p, 'utf8'));
  const prefixes = [];
  for (const t of texts) {
    for (const m of t.matchAll(/`([^`$]*)\$\{/g)) if (m[1].length >= 2) prefixes.push(m[1]);
    for (const m of t.matchAll(/['"]([\w.]+\.)['"]\s*\+/g)) prefixes.push(m[1]);
  }
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const checker = (key) => {
    if (texts.length === 0) return true;
    const quoted = new RegExp(`['"\`]${esc(key)}['"\`]`);
    if (texts.some((t) => quoted.test(t))) return true;
    if (prefixes.some((p) => key.startsWith(p))) return true;
    const segs = key.split('.');
    if (isWorker || !key.includes('.')) {
      const idRe = isWorker
        ? segs.map((_, L) => new RegExp(`\\bCOPY\\s*\\.\\s*${segs.slice(0, L + 1).map(esc).join('\\s*\\.\\s*')}(?![\\w$]|\\s*\\.\\s*[A-Za-z_$])`))
        : [new RegExp(`\\b${esc(key)}\\b`)];
      if (texts.some((t) => idRe.some((re) => re.test(t)))) return true;
    }
    return false;
  };
  refCache.set(cacheKey, checker);
  return checker;
}

/** 확장자(`.mp4`)·상수 이름(`NID_AUT`)·점 경로(`a.b`)만인 값. 제품 이름(macOS)은 식별자가 아니다 */
function isIdentifierOnly(v) {
  return /^\.[A-Za-z0-9]+$/.test(v) || /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+$/.test(v) || /^[A-Za-z0-9]+(?:\.[A-Za-z0-9]+)+$/.test(v);
}

function keyViolations(deck, ctx) {
  const out = [];
  const entries = deck.entries.filter((e) => !e.synthetic);
  const perKey = new Map();
  for (const e of entries) perKey.set(e.key, (perKey.get(e.key) ?? 0) + 1);
  const single = entries.filter((e) => perKey.get(e.key) === 1);
  const v = (e, msg, rule = 'DC11') => out.push({ rule, file: e.rel ?? deck.rel, line: e.line, text: e.key, msg });
  const isRef = ctx.checkRefs ? referencedChecker(ctx.root, deck) : null;
  const seen = new Set();
  for (const e of entries) {
    const last = e.key.split('.').pop();
    if (BANNED_SUFFIXES.includes(last)) v(e, `DC11 키 접미 "${last}"는 쓰지 않는다(title·body·help·label·a11y만): ${e.key}`);
    if (!e.top && !seen.has(e.key)) {
      seen.add(e.key);
      if (isRef && !isRef(e.key)) v(e, `DC11 참조가 없는 키다(지운다): ${e.key}`);
    }
  }
  const firstRel = new Map();
  for (const e of entries) {
    if (!firstRel.has(e.key)) firstRel.set(e.key, e.rel);
    else if (firstRel.get(e.key) !== e.rel) v(e, `DC11 같은 키가 두 파일에 있다(${firstRel.get(e.key)}): ${e.key}`);
  }
  for (const e of single) {
    if (/^\s*[,，、·;:)\]|/]/.test(e.value)) v(e, `DC11 값이 쉼표·구분자로 시작한다(조각 금지): ${e.key}`);
    if (!e.top && isIdentifierOnly(e.value)) {
      v(e, `DC11 값이 식별자·확장자만이다(코드 상수로 둔다): ${e.key}`);
    }
  }
  const byValue = new Map();
  for (const e of single) {
    if (e.value === '' || e.top) continue;
    if (!byValue.has(e.value)) byValue.set(e.value, []);
    byValue.get(e.value).push(e);
  }
  for (const [, list] of byValue) {
    if (list.length < 2) continue;
    // 자리·뜻이 다른 두 키가 같은 글자가 된 경우만 terms.json allow(키 + 그 값)로 남긴다(UI 개편 DC-26 ①: 카드 주 단추와 목록 제목이 '다운로드')
    for (const e of list.slice(1)) if (!ctx.terms.allow.some((a) => a.key === e.key && a.word === e.value)) v(e, `DC11 값이 같은 키가 둘 이상이다(${list[0].key}와 같다): ${e.key}`);
  }
  return out;
}

/** 생방송만 다루는 키 묶음(UI 개편 DC-26 ②, T26.2): 다운로드 낱말 0, 묶음 전체에 '녹화' ≥ 1(decisions 개정 24 ⑤) */
export const LIVE_KEY_PREFIXES = ['card.live.', 'job.live.', 'dialog.stopLive.', 'dialog.cancel.live.'];
/** 묶음 접두사 밖이지만 생방송만 다루는 키(M20 리뷰 nit: 녹화 취소 접근 이름, 녹화만 있을 때의 닫기·업데이트 확인). VOD와 함께 말하는 본문(`dialog.closeLive.body`·`dialog.updateLive.body`)은 뺀다 */
export const LIVE_KEYS = ['a11y.cancelLive', 'dialog.closeLive.title', 'dialog.closeLive.allBody', 'dialog.closeLive.confirm', 'dialog.updateLive.allBody'];
/** Rust 알림 상수 원천(DC-26 ⑦ 범위, T26.1): OS 알림 제목·전원 사유 */
export const RUST_NOTIFY_FILES = ['crates/shell/src/notify.rs'];

/**
 * DC-26 ① T26.1: 앱 deck(`ko.ts`·`errors.ts`)과 Rust 알림 상수에서 내려받기 뜻 '받' 활용 전체(`receiveSense.pattern`)를 막는다.
 * 허용은 `receiveSense.allow`의 키 + 구절뿐이고 맞은 글자가 그 구절 안에 있어야 한다. 맞는 글자가 하나도 없는 허용 항목은
 * 죽은 허용으로 실패한다(키를 지우거나 문장을 바꾼 뒤 남은 항목). errors.ts 문자열의 키는 copy() 호출의 합성 키다.
 * Rust 알림 상수의 키는 파일 경로다. Worker·도움말·사이트 문서는 범위 밖(DC-26 ⑦, decisions 개정 24 ②)
 */
export function receiveViolations(decks, terms, rustFiles = [], { deadAllow = true } = {}) {
  const rs = terms.receiveSense;
  if (!rs) return [];
  const out = [];
  const used = new Set();
  const check = (rel, line, key, val) => {
    const re = new RegExp(rs.pattern, 'gu');
    for (const m of val.matchAll(re)) {
      const hit = rs.allow.findIndex((a) => {
        if (a.key !== key) return false;
        for (let at = val.indexOf(a.word); at >= 0; at = val.indexOf(a.word, at + 1)) {
          if (m.index >= at && m.index < at + a.word.length) return true;
        }
        return false;
      });
      if (hit >= 0) used.add(hit);
      else out.push({ rule: 'DC1', file: rel, line, text: val, msg: `DC1 내려받기 뜻 '받' 금지(UI 개편 DC-26 ①, '다운로드'로): "${m[0]}"${key ? ` (${key})` : ''}` });
    }
  };
  for (const deck of decks) {
    if (deck.kind !== 'ko' && deck.kind !== 'errors') continue;
    for (const lit of deck.literals) check(deck.rel, lit.line, lit.entryKey, lit.v);
  }
  for (const f of rustFiles) for (const s of f.strings) check(f.rel, s.line, f.rel, s.v);
  // 죽은 허용은 실제 deck 전체를 볼 때만 센다(합성 deck 시험은 허용 키 대부분을 갖지 않는다, DC11 참조 검사와 같은 스위치)
  if (deadAllow) rs.allow.forEach((a, i) => {
    if (!used.has(i)) out.push({ rule: 'DC1', file: TERMS_PATH, line: 0, text: `${a.key}/${a.word}`, msg: `DC1 죽은 허용(DC-26 T26.1): ${a.key}의 "${a.word}"에 맞는 '받'이 없다(항목을 지운다)` });
  });
  return out;
}

/** DC-26 ② T26.2: 생방송 키 묶음에 '다운로드' 0, 묶음 전체에 '녹화' ≥ 1 */
export function liveGroupViolations(deck) {
  const out = [];
  const es = deck.entries.filter((e) => !e.synthetic && (LIVE_KEY_PREFIXES.some((p) => e.key.startsWith(p)) || LIVE_KEYS.includes(e.key)));
  for (const e of es) {
    if (e.value.includes('다운로드')) out.push({ rule: 'DC12', file: e.rel ?? deck.rel, line: e.line, text: e.key, msg: `DC12 생방송 키에 '다운로드'를 쓰지 않는다(UI 개편 DC-26 ②, '녹화'): ${e.key}` });
  }
  if (es.length > 0 && !es.some((e) => e.value.includes('녹화'))) {
    out.push({ rule: 'DC12', file: es[0].rel ?? deck.rel, line: es[0].line, text: es[0].key, msg: `DC12 생방송 키 묶음(${LIVE_KEY_PREFIXES.join('·')})에 '녹화'가 하나도 없다(UI 개편 DC-26 ②)` });
  }
  return out;
}

/** DC-38 T38.2: 미리 보기 키(`watch.*`)에 '프리뷰'·'재생'·붙여 쓴 '미리보기' 0('재생'은 완성 파일 열기 몫, content.md §4. 띄어쓰기는 T38.4 확인 결과 '미리 보기', ADR-0603) */
export function watchTermViolations(deck) {
  return deck.entries
    .filter((e) => !e.synthetic && e.key.startsWith('watch.') && /프리뷰|재생|미리보기/u.test(e.value))
    .map((e) => ({ rule: 'DC12', file: e.rel ?? deck.rel, line: e.line, text: e.key, msg: `DC12 미리 보기 키에 '프리뷰'·'재생'·'미리보기'(붙여 씀)를 쓰지 않는다(UI 개편 DC-38, 명사 '미리 보기'·단추 '영상 보기', ADR-0603): ${e.key}` }));
}

/**
 * 잠자기 방지 표시 줄의 주어(UI 개편 DC-58 T58.2, ADR-0070): `power.keepingAwake`는 설정 토글 `settings.keepAwake`가 부르는
 * 주어 낱말(‘X가/이 잠들지’의 X)을 그대로 쓴다. 토글은 ‘컴퓨터’인데 표시 줄이 ‘PC’·‘화면’이면 같은 기능으로 읽히지 않는다
 */
export function keepAwakeSubjectViolations(deck) {
  const one = (k) => {
    const es = deck.entries.filter((e) => e.key === k && !e.synthetic);
    return es.length === 1 ? es[0] : null;
  };
  const toggle = one('settings.keepAwake');
  const line = one('power.keepingAwake');
  if (!toggle || !line) return [];
  const m = /(\S+?)[이가] 잠들/u.exec(toggle.value);
  if (!m) return [];
  if (line.value.includes(`${m[1]}가 잠들`) || line.value.includes(`${m[1]}이 잠들`)) return [];
  return [{ rule: 'DC11', file: line.rel ?? deck.rel, line: line.line, text: line.key, msg: `DC11 잠자기 방지 표시 줄의 주어가 설정 토글(‘${m[1]}’)과 다르다(DC-58 T58.2): ${line.key}` }];
}

/**
 * 엔진 경고 Linux 문장(UI 개편 DC-66 ② T66.2): 배너 한 문장에 배포판 명령을 넣지 않는다(명령은 도움말 `help/engine.md` 코드 블록).
 * `platform.linux.engineFix`에 패키지 관리자·sudo 낱말이 있으면 위반이다
 */
export const ENGINE_FIX_COMMANDS = /\b(apt|apt-get|dnf|yum|pacman|zypper|sudo)\b/;
export function engineFixViolations(deck) {
  return deck.entries
    .filter((e) => e.key === 'platform.linux.engineFix' && ENGINE_FIX_COMMANDS.test(e.value))
    .map((e) => ({ rule: 'DC11', file: e.rel ?? deck.rel, line: e.line, text: e.key, msg: `DC11 엔진 경고 Linux 문장에 배포판 명령이 있다(DC-66 T66.2, 명령은 help/engine.md로): ${e.key}` }));
}

/** 앱 deck 조각을 합친 deck. 항목마다 제 파일(`rel`)을 갖는다 */
function mergedKoDeck(decks) {
  const parts = decks.filter((d) => d.kind === 'ko');
  if (parts.length === 0) return null;
  return { kind: 'ko', rel: FILES.ko, entries: parts.flatMap((d) => d.entries) };
}

function loadDecks(root) {
  const decks = [];
  const sources = [...Object.entries(FILES), ...KO_PARTS.map((rel) => ['ko', rel])];
  for (const [kind, rel] of sources) {
    const text = readText(root, rel);
    if (text === null) continue;
    const toks = tokenize(text);
    const entries = kind === 'errors' ? parseErrors(toks) : parseDeck(toks);
    for (const e of entries) e.rel = rel;
    decks.push({ kind, rel, text, toks, entries, literals: allStrings(toks) });
  }
  return decks;
}

/**
 * 마크다운 한 줄 → 검사할 글자. 문법 표지(제목·목록·인용·콜아웃·표 칸·캡션·메타 머리)와 링크 주소·그림 이름·앵커 id를 뗀다
 * (문법은 scripts/design/worker-gen.mjs, ADR-0039). 반환 { v, heading }. 표 구분 줄·빈 줄은 v가 빈 글자다
 */
export function mdLiteral(raw) {
  if (/^\s*\|?\s*:?-{3,}/.test(raw)) return { v: '', heading: false };
  const heading = /^\s*#{1,6}\s/.test(raw);
  const v = raw
    .replace(/^\s*(?:#{1,6}\s+|[-*+]\s+|\d+[.)]\s+|>\s*(?:\[![^\]]*\]\s*)?|:\s+)/, '')
    .replace(/^(?:요지|수정|시행|관련):\s*/, '')
    .replace(/\s*\{#[a-z0-9-]+\}\s*$/, '')
    .replace(/!\[([^\]]*)\]\(\S+?(?:\s+"([^"]*)")?\)/g, (_, alt, cap) => [alt, cap].filter(Boolean).join(' '))
    .replace(/\[([^\]]*)\]\([^)\s]*\)/g, '$1')
    .replace(/\s*\|\s*/g, ' ')
    .replace(/[*_`]/g, '')
    .trim();
  return { v, heading };
}

/** help/*.md·site/**\/*.md 원천을 웹 deck으로 읽는다 */
function mdDecks(root) {
  const decks = [];
  for (const [kind, base] of [['help', HELP_DIR], ['site', SITE_DIR]]) {
    const dir = join(root, base);
    for (const p of walk(dir, (n) => n.endsWith('.md')).sort()) {
      const rel = `${base}/${p.slice(dir.length + 1).split('\\').join('/')}`;
      const literals = [];
      const lines = readFileSync(p, 'utf8').replace(/\r\n/g, '\n').split('\n');
      let fenced = false;
      lines.forEach((raw, k) => {
        if (/^\s*```/.test(raw)) {
          fenced = !fenced;
          return;
        }
        if (fenced) return;
        const { v, heading } = mdLiteral(raw);
        if (v) literals.push({ t: 'str', v, line: k + 1, heading });
      });
      decks.push({ kind, rel, help: true, legal: rel.startsWith(LEGAL_PREFIX), entries: [], literals });
    }
  }
  return decks;
}

/** NSIS 문자열 이스케이프를 푼다($\n·$\r·$\t·$\"·$$) */
export function nsisUnescape(v) {
  return v.replace(/\$(\\[nrt"]|\$)/g, (_, e) => ({ '\\n': '\n', '\\r': '', '\\t': '\t', '\\"': '"', $: '$' })[e]);
}

/** installer-ui.nsh의 `LangString 이름 ${LANG_KOREAN} "값"` 줄을 리터럴로 읽는다(키 installer.<이름>) */
export function installerLiterals(text) {
  const out = [];
  text
    .replace(/\r\n/g, '\n')
    .split('\n')
    .forEach((raw, k) => {
      const m = /^\s*LangString\s+(\S+)\s+\$\{LANG_KOREAN\}\s+"((?:[^"$]|\$\\.|\$.)*)"/.exec(raw);
      if (m) out.push({ t: 'str', v: nsisUnescape(m[2]), line: k + 1, entryKey: `installer.${m[1]}` });
    });
  return out;
}

function installerDecks(root) {
  const text = readText(root, INSTALLER_NSH);
  if (text === null) return [];
  return [{ kind: 'installer', rel: INSTALLER_NSH, help: true, entries: [], literals: installerLiterals(text) }];
}

/**
 * 링크 글자 끝 받침 ↔ 바로 뒤 조사(DC13, 사이트 개편 5회차 faq-particle-and-link-name-errors).
 * 마크다운 원천의 `[글](주소)` 바로 뒤가 을/를·은/는·이/가·와/과·으로/로이면 글 끝 음절의 받침과 맞는지 본다.
 * 끝 글자가 한글이 아니면(영문·숫자·기호) 읽는 법을 알 수 없어 보지 않는다. ㄹ 받침 뒤 ‘로’는 맞다
 */
export function linkParticleIssues(line) {
  const out = [];
  for (const m of line.matchAll(/\[([^\]]+)\]\([^)\s]*\)(으로|을|를|은|는|이|가|와|과|로)/g)) {
    const text = m[1] ?? '';
    const p = m[2] ?? '';
    const last = text.at(-1) ?? '';
    const code = last.codePointAt(0) ?? 0;
    if (code < 0xac00 || code > 0xd7a3) continue;
    const jong = (code - 0xac00) % 28;
    const has = jong !== 0;
    const rieul = jong === 8;
    const want = { 을: has, 를: !has, 은: has, 는: !has, 이: has, 가: !has, 과: has, 와: !has, 으로: has && !rieul, 로: !has || rieul }[p];
    if (want === false) out.push({ text: `[${text}](…)${p}`, msg: `DC13 링크 글자 ‘${last}’ 뒤 조사 ‘${p}’가 받침과 맞지 않는다` });
  }
  return out;
}

function linkParticleViolations(root) {
  const out = [];
  for (const base of [HELP_DIR, SITE_DIR]) {
    const dir = join(root, base);
    for (const p of walk(dir, (n) => n.endsWith('.md')).sort()) {
      const rel = `${base}/${p.slice(dir.length + 1).split('\\').join('/')}`;
      readFileSync(p, 'utf8')
        .replace(/\r\n/g, '\n')
        .split('\n')
        .forEach((raw, k) => {
          for (const x of linkParticleIssues(raw)) out.push({ rule: 'DC13', file: rel, line: k + 1, text: x.text, msg: x.msg });
        });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// DC14 term/login-pair(UI 개편 DC-28): 로그인 용어 둘을 서로의 자리에 쓰지 않는다
// ---------------------------------------------------------------------------

/** 규칙 이름(출력 머리). 규칙 번호는 허용 목록 꼴(DCn)을 따른다 */
export const LOGIN_PAIR = 'term/login-pair';
/** Rust 사용자 문구 원천(문자열 리터럴만 본다. 주석·식별자는 보지 않는다) */
export const RUST_DIRS = ['crates/core/src', 'crates/shell/src', 'app/src-tauri/src'];

/**
 * 글자 하나의 위반. 쿠키 기능은 늘 "네이버 로그인 정보"(content.md §4 네이버 쿠키 행), 앱 로그인은 "로그인"·"로그인 상태"(앱 로그인 행)다.
 * ① "네이버"가 붙지 않은 "로그인 정보": 두 뜻(쿠키·앱 로그인)으로 읽힌다(content.md §18 4번)
 * ② "정보"가 붙지 않은 "네이버 로그인": 쿠키 기능을 앱 로그인처럼 부른다(쿠키 오류 제목, DC-28)
 */
export function loginPairIssues(val) {
  const out = [];
  for (const m of val.matchAll(/(?<!네이버 )로그인 정보/gu)) out.push({ at: m.index, msg: `${LOGIN_PAIR}: "로그인 정보"는 늘 "네이버 로그인 정보"(쿠키 기능)다. 앱 로그인은 "로그인 상태"` });
  for (const m of val.matchAll(/네이버 로그인(?! 정보)/gu)) out.push({ at: m.index, msg: `${LOGIN_PAIR}: 쿠키 기능은 "네이버 로그인 정보"로 부른다("네이버 로그인" 금지)` });
  return out;
}

/** Rust 원천에서 사용자에게 갈 수 있는 문자열 리터럴(주석 밖)을 줄 번호와 함께 꺼낸다. 일반·raw 문자열을 읽고 문자 리터럴은 건너뛴다 */
export function rustStrings(src) {
  const out = [];
  let i = 0;
  let line = 1;
  const n = src.length;
  while (i < n) {
    const c = src[i];
    if (c === '\n') {
      line++;
      i++;
    } else if (c === '/' && src[i + 1] === '/') {
      while (i < n && src[i] !== '\n') i++;
    } else if (c === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2);
      const stop = end < 0 ? n : end + 2;
      for (; i < stop; i++) if (src[i] === '\n') line++;
    } else if (c === "'") {
      // 문자 리터럴('"'·'\'' 등)만 건너뛴다. 수명('a)은 한 글자씩 지나간다
      if (src[i + 1] === '\\') {
        const end = src.indexOf("'", i + 2);
        i = end < 0 ? n : end + 1;
      } else if (src[i + 2] === "'") i += 3;
      else i++;
    } else if (c === 'r' && /^r#*"/.test(src.slice(i, i + 10)) && !/[A-Za-z0-9_]/.test(src[i - 1] ?? '')) {
      const hashes = /^r(#*)"/.exec(src.slice(i))[1];
      const close = `"${hashes}`;
      const start = i + 2 + hashes.length;
      const end = src.indexOf(close, start);
      const stop = end < 0 ? n : end;
      out.push({ v: src.slice(start, stop), line });
      for (let k = i; k < stop; k++) if (src[k] === '\n') line++;
      i = stop + close.length;
    } else if (c === '"') {
      let j = i + 1;
      let v = '';
      const at = line;
      while (j < n && src[j] !== '"') {
        if (src[j] === '\\') {
          // 줄 이음(\ + 줄바꿈)은 다음 줄 앞 공백까지 지운다
          if (src[j + 1] === '\n') {
            line++;
            j += 2;
            while (j < n && /\s/.test(src[j])) {
              if (src[j] === '\n') line++;
              j++;
            }
            continue;
          }
          v += src[j + 1] === 'n' ? '\n' : src[j + 1];
          j += 2;
          continue;
        }
        if (src[j] === '\n') line++;
        v += src[j];
        j++;
      }
      out.push({ v, line: at });
      i = j + 1;
    } else i++;
  }
  return out;
}

/**
 * DC14 검사. 범위(DC-28): 앱 deck(`ko.ts`·`errors.ts`)·Worker deck(`copy.ts`)·도움말 원천(`help/*.md`)·웹 문서(`site/docs/`, Worker가 `/docs`로
 * 내보내는 사용자 글이라 'Worker 사용자 문구'다: M12 리뷰 D4)·Rust 문자열 리터럴. 법률 원천(`site/legal/`)은 용어가 다른 층이라 범위 밖이다. 허용은 terms.json `loginPair`의 키 이름(`keys`)·파일 경로(`files`)로만 한다
 */
function loginPairViolations(root, decks, terms) {
  const out = [];
  const allow = terms.loginPair ?? { keys: [], files: [] };
  const keyOk = (key) => key !== undefined && allow.keys.some((a) => a.key === key);
  const fileOk = (rel) => allow.files.some((a) => a.file === rel);
  const push = (rel, line, text, issues) => {
    for (const x of issues) out.push({ rule: 'DC14', file: rel, line, text, msg: `DC14 ${x.msg}` });
  };
  for (const deck of decks) {
    if (deck.legal || fileOk(deck.rel)) continue;
    for (const lit of deck.literals) {
      if (keyOk(lit.entryKey)) continue;
      push(deck.rel, lit.line, lit.v, loginPairIssues(lit.v));
    }
  }
  for (const base of RUST_DIRS) {
    const dir = join(root, base);
    for (const p of walk(dir, (n) => n.endsWith('.rs')).sort()) {
      const rel = `${base}/${p.slice(dir.length + 1).split('\\').join('/')}`;
      if (fileOk(rel)) continue;
      for (const s of rustStrings(readFileSync(p, 'utf8').replace(/\r\n/g, '\n'))) push(rel, s.line, s.v, loginPairIssues(s.v));
    }
  }
  return out;
}

function docViolations(root, decks) {
  const out = [];
  const deckKeys = new Map();
  // 웹 deck 값의 원천은 copy.ts다(ADR-0034): content.md §15 값 대조는 앱 deck 키만, 웹 키는 있기만 하면 된다
  const webKeys = new Set();
  for (const d of decks) {
    if (REGISTER[d.kind] === 'web') {
      for (const e of d.entries) if (!e.synthetic) webKeys.add(e.key);
      continue;
    }
    for (const e of d.entries) {
      if (e.synthetic) continue;
      if (!deckKeys.has(e.key)) deckKeys.set(e.key, []);
      deckKeys.get(e.key).push({ ...e, rel: d.rel });
    }
  }
  const md = readText(root, CONTENT_MD);
  if (md === null) return out;
  const { pairs, keys } = parseNewCopyPairs(md);
  for (const p of pairs) {
    const found = deckKeys.get(p.key);
    if (!found && webKeys.has(p.key)) continue;
    if (!found) {
      out.push({ rule: 'DC10', file: CONTENT_MD, line: p.line, text: p.key, msg: `DC10 content.md §15의 키가 deck에 없다: ${p.key}` });
    } else if (!found.some((f) => f.value.replace(/\s+/g, ' ').trim() === p.value)) {
      const f = found[0];
      out.push({ rule: 'DC10', file: f.rel, line: f.line, text: p.key, msg: `DC10 deck 값이 content.md §15와 다르다: ${p.key} (문서 "${p.value}")` });
    }
  }
  for (const rel of DOC_FILES) {
    const doc = readText(root, rel);
    if (doc === null) continue;
    for (const { key, line } of parseDocKeys(doc, keys)) {
      if (!deckKeys.has(key) && !webKeys.has(key)) {
        out.push({ rule: 'DC10', file: rel, line, text: key, msg: `DC10 ${rel}가 적은 키가 deck에 없다: ${key}` });
      }
    }
  }
  return out;
}

function sharedViolations(decks) {
  const out = [];
  const ko = decks.find((d) => d.kind === 'ko');
  const wk = decks.find((d) => d.kind === 'worker');
  if (!ko || !wk) return out;
  const find = (deck, names) => {
    for (const e of deck.entries) if (names.includes(e.key) && deck.entries.filter((x) => x.key === e.key).length === 1) return e;
    return null;
  };
  for (const names of FACT_CONSTANTS) {
    const a = find(ko, names);
    const b = find(wk, names);
    if (a && !b) {
      out.push({ rule: 'DC6', file: wk.rel, line: 0, text: names[0], msg: `DC6 앱 고지 상수 ${a.key}와 같은 키가 웹 deck에 없다` });
      continue;
    }
    if (!a || !b) continue;
    const missing = FACT_WORDS.filter((w) => a.value.includes(w) !== b.value.includes(w));
    if (missing.length > 0) {
      out.push({ rule: 'DC6', file: wk.rel, line: b.line, text: names[0], msg: `DC6 고지 상수의 사실 낱말이 앱 값과 다르다: ${b.key} (${missing.join('·')})` });
    }
    const webMissing = names[0] === 'NOTICE_UNOFFICIAL' ? WEB_FACT_WORDS.filter((w) => !b.value.includes(w)) : [];
    if (webMissing.length > 0) {
      out.push({ rule: 'DC6', file: wk.rel, line: b.line, text: names[0], msg: `DC6 웹 비공식 고지에 사실 낱말이 없다: ${b.key} (${webMissing.join('·')}, ADR-0034)` });
    }
  }
  for (const names of SHARED_CONSTANTS) {
    const a = find(ko, names);
    const b = find(wk, names);
    if (a && b && a.value !== b.value) {
      out.push({
        rule: 'DC6',
        file: wk.rel,
        line: b.line,
        text: names[0],
        msg: `DC6 두 deck의 상수 값이 다르다: ${a.key}(${ko.rel}:${a.line}) ≠ ${b.key}`,
      });
    }
  }
  return out;
}

function sourceViolations(deck) {
  const out = [];
  const t = deck.toks;
  for (let i = 0; i < t.length; i++) {
    if (t[i].t === 'id' && t[i].v === 'toLocaleString') {
      out.push({ rule: 'DC4', file: deck.rel, line: t[i].line, text: 'toLocaleString', msg: 'DC4 toLocaleString를 직접 부르지 않는다(format 함수 사용)' });
    }
    if (t[i].t === 'id' && t[i].v === 'join' && isP(t[i + 1], '(') && t[i + 2]?.t === 'str' && t[i + 2].v === ', ' && isP(t[i + 3], ')')) {
      out.push({ rule: 'DC5', file: deck.rel, line: t[i].line, text: "join(', ')", msg: "DC5 join(', ')로 조각을 잇지 않는다(문장은 deck이 만든다)" });
    }
  }
  if (deck.kind === 'errors') {
    // apiMessage는 L1 "자세히"로만 간다: title·body 값이나 copy() 인자에 들어가면 안 된다
    for (let i = 0; i < t.length; i++) {
      if (t[i].t !== 'id' || t[i].v !== 'apiMessage') continue;
      let s = i;
      while (s > 0 && !(t[s - 1].t === 'p' && [';', '{', '}'].includes(t[s - 1].v))) s--;
      const head = t.slice(s, i).filter((x) => x.t === 'id').map((x) => x.v);
      let inCopy = false;
      for (let j = i; j >= 0; j--) {
        if (t[j].t === 'id' && t[j].v === 'copy' && isP(t[j + 1], '(') && matchClose(t, j + 1) > i) {
          inCopy = true;
          break;
        }
      }
      const toTitleBody = head.some((x, k) => ['const', 'let'].includes(x) && ['title', 'body'].includes(head[k + 1]));
      if (inCopy || toTitleBody) {
        out.push({ rule: 'DC8', file: deck.rel, line: t[i].line, text: 'apiMessage', msg: 'DC8 apiMessage는 title·body 인자로 들어가지 않는다(L1 "자세히"로 내린다)' });
      }
    }
  }
  return out;
}

/**
 * design-copy 검사. 위반 레코드 { rule, file, line, text, msg } 배열을 돌려준다.
 * terms.json·content.md가 없거나 깨졌으면 throw(종료 코드 2).
 */
export function check(root = ROOT, { checkRefs = true } = {}) {
  const terms = loadTerms(root);
  const out = [...glossaryParity(root, terms)];
  const decks = [...loadDecks(root), ...mdDecks(root), ...installerDecks(root)];
  // 앱 deck(ko.ts) 값 전체: 문서 원천이 인용하는 [버튼 라벨]을 앱 글자와 대조한다(app-label-ellipsis-dropped)
  const appEntries = new Map(decks.filter((d) => d.kind === 'ko').flatMap((d) => d.entries.map((e) => [e.key, e.value])));
  const appValues = new Set(appEntries.values());
  // 웹 deck(copy.ts) 값: 문서가 ‘…’ 페이지·화면으로 부르는 이름이 실제 웹 제목과 같은지 본다(docs-start-login-page-title)
  const webValues = new Set(decks.filter((d) => d.kind === 'worker').flatMap((d) => d.entries.map((e) => e.value)));
  const ctx = { terms, rules: compileRules(terms), root, checkRefs, appValues, appEntries, webValues };
  for (const deck of decks) {
    for (const lit of deck.literals) out.push(...literalViolations(deck, lit, ctx));
    if (deck.kind === 'worker') out.push(...keyViolations(deck, ctx));
    if (!deck.help) out.push(...sourceViolations(deck));
  }
  const app = mergedKoDeck(decks);
  if (app) out.push(...keyViolations(app, ctx), ...keepAwakeSubjectViolations(app), ...engineFixViolations(app), ...liveGroupViolations(app), ...watchTermViolations(app));
  out.push(...sharedViolations(app ? [app, ...decks.filter((d) => d.kind !== 'ko')] : decks));
  out.push(...docViolations(root, decks));
  out.push(...linkParticleViolations(root));
  out.push(...loginPairViolations(root, decks, terms));
  const rustNotify = RUST_NOTIFY_FILES.map((rel) => ({ rel, text: readText(root, rel) }))
    .filter((f) => f.text !== null)
    .map((f) => ({ rel: f.rel, strings: rustStrings(f.text.replace(/\r\n/g, '\n')) }));
  out.push(...receiveViolations(decks, terms, rustNotify, { deadAllow: checkRefs }));
  // 같은 (규칙, 파일, 줄, 글자)는 하나로 합친다
  const seen = new Set();
  const uniq = [];
  for (const x of out) {
    const k = `${x.rule}\0${x.file}\0${x.line}\0${x.text}`;
    if (seen.has(k)) continue;
    seen.add(k);
    // 출력이 `RULE: 내용`이므로 메시지 머리의 규칙 번호는 뗀다
    uniq.push({ ...x, msg: x.msg.replace(/^D[CI]\d+ /, '') });
  }
  return uniq.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : a.line - b.line || (a.rule < b.rule ? -1 : a.rule > b.rule ? 1 : 0)));
}

export async function main(argv = process.argv.slice(2)) {
  return runGate({ gate: 'design-copy', families: FAMILIES, check, argv, root: ROOT });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then((code) => process.exit(code));
}

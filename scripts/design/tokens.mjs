// 디자인 토큰 생성기(governance.md 1.3, foundations.md 13).
//   원천  design/tokens/*.tokens.json(DTCG 2025.10 부분집합) + design/ui.css + worker/src/http/site.css
//   생성물 app/src/styles/tokens.css · app/src/styles/ui.css · worker/src/http/site-css.generated.ts
// 사용법
//   node scripts/design/tokens.mjs [--root dir]            생성물 셋을 쓴다
//   node scripts/design/tokens.mjs --check [--root dir]    쓰지 않고 DT1(생성물 = 원천에서 다시 만든 것, 바이트 비교)을 본다
// 종료 코드: 통과 0, 위반 1, 원천·입력 오류 2. 의존성 0(Node 표준 모듈만), 출력은 결정적이다.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { composite, oklchToSrgb, toHex } from './contrast.mjs';

export const ROOT = join(fileURLToPath(import.meta.url), '..', '..', '..');
export const HEADER = '/* 생성물. 원천 design/tokens/·design/ui.css, 생성기 scripts/design/tokens.mjs. 손으로 고치지 않는다 */';
export const OUTPUTS = {
  tokens: 'app/src/styles/tokens.css',
  ui: 'app/src/styles/ui.css',
  worker: 'worker/src/http/site-css.generated.ts',
};
export const SECTIONS = ['root', 'dark-media', 'dark-theme', 'theme-scheme', 'window-inactive', 'reading', 'text-scale', 'contrast', 'coarse', 'text-scale-coarse', 'reduce'];

const UI_SRC = 'design/ui.css';
const SITE_SRC = 'worker/src/http/site.css';
const EXT = 'io.github.chnu-kim.chzzk';
// 토큰 파일 순서(출력 순서의 기준, foundations 13). contrast는 토큰이 아니라 따로 읽는다.
const TOKEN_FILES = ['ref', 'sys', 'type', 'space', 'radius', 'size', 'layout', 'motion', 'layer'];
const BLOCKS = ['window-inactive', 'reading', 'reading-narrow', 'contrast', 'coarse', 'reduce'];
const TYPES = ['color', 'dimension', 'duration', 'cubicBezier', 'fontFamily', 'fontWeight', 'number', 'shadow'];
const GENERIC_FAMILIES = new Set(['system-ui', 'ui-monospace', 'sans-serif', 'serif', 'monospace']);
const ROLES = ['caption', 'body', 'title', 'display'];
const SEGMENT = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const aliasOf = (v) => (typeof v === 'string' ? /^\{([^{}]+)\}$/.exec(v)?.[1] ?? null : null);
const lf = (s) => s.replace(/\r\n/g, '\n');

// ---------- 모델 ----------

export function cssName(path) {
  const p = path.split('.');
  return p[0] === 'ref' ? `--ref-${p.slice(1).join('-')}` : `--${p[p.length - 1]}`;
}

function readJson(root, rel) {
  const full = join(root, rel);
  if (!existsSync(full)) throw new Error(`${rel}: 파일이 없다`);
  try {
    return JSON.parse(lf(readFileSync(full, 'utf8')));
  } catch (e) {
    throw new Error(`${rel}: JSON을 읽을 수 없다(${e.message})`);
  }
}

// 확장 키 검사. 반환은 안쪽 객체
function checkExt(ext, where, allowed) {
  if (!isObj(ext) || Object.keys(ext).length !== 1 || !(EXT in ext) || !isObj(ext[EXT])) {
    throw new Error(`${where}: $extensions는 "${EXT}" 키 하나만 쓸 수 있다`);
  }
  for (const k of Object.keys(ext[EXT])) if (!allowed.includes(k)) throw new Error(`${where}: 허용 밖 확장 키 ${k}`);
  return ext[EXT];
}

function checkNum(v, where) {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`${where}: 숫자가 아니다`);
}

function checkUnitValue(v, unit, where) {
  if (!isObj(v) || Object.keys(v).sort().join() !== 'unit,value') throw new Error(`${where}: {"value","unit"} 모양이 아니다`);
  checkNum(v.value, `${where}.value`);
  if (v.unit !== unit) throw new Error(`${where}: 단위는 ${unit}만 쓸 수 있다(${v.unit})`);
}

function checkColorObject(v, where) {
  if (!isObj(v)) throw new Error(`${where}: 색 객체가 아니다`);
  for (const k of Object.keys(v)) if (!['colorSpace', 'components', 'alpha', 'hex'].includes(k)) throw new Error(`${where}: 허용 밖 색 키 ${k}`);
  if (v.colorSpace !== 'oklch' && v.colorSpace !== 'srgb') throw new Error(`${where}: colorSpace는 oklch·srgb만 쓸 수 있다`);
  if (!Array.isArray(v.components) || v.components.length !== 3) throw new Error(`${where}: components는 숫자 셋이다`);
  v.components.forEach((c, i) => checkNum(c, `${where}.components[${i}]`));
  if (typeof v.hex !== 'string' || !/^#[0-9A-F]{6}$/.test(v.hex)) throw new Error(`${where}: hex는 #RRGGBB(대문자)여야 한다`);
  if (v.alpha !== undefined) {
    checkNum(v.alpha, `${where}.alpha`);
    if (v.alpha < 0 || v.alpha > 1) throw new Error(`${where}: alpha는 0..1이다`);
  }
  const rgb = v.colorSpace === 'oklch' ? oklchToSrgb(...v.components) : v.components;
  const want = toHex(rgb);
  const diff = [1, 3, 5].map((i) => Math.abs(Number.parseInt(want.slice(i, i + 2), 16) - Number.parseInt(v.hex.slice(i, i + 2), 16)));
  if (diff.some((d) => d > 1)) throw new Error(`${where}: hex ${v.hex}가 ${v.colorSpace} 변환값 ${want}와 1/255보다 어긋난다`);
}

// 값 모양 검사. 별칭 문자열은 여기서 통과시키고 대상은 나중에 본다
function checkValue(type, v, where) {
  if (aliasOf(v) !== null) return;
  if (typeof v === 'string') throw new Error(`${where}: 문자열은 {경로} 별칭만 쓸 수 있다`);
  switch (type) {
    case 'color':
      return checkColorObject(v, where);
    case 'dimension':
      return checkUnitValue(v, 'px', where);
    case 'duration':
      return checkUnitValue(v, 'ms', where);
    case 'cubicBezier':
      if (!Array.isArray(v) || v.length !== 4) throw new Error(`${where}: 숫자 넷의 배열이다`);
      v.forEach((n, i) => checkNum(n, `${where}[${i}]`));
      return;
    case 'fontFamily':
      if (!Array.isArray(v) || v.length === 0) throw new Error(`${where}: 글꼴 이름 배열이다`);
      for (const f of v) if (typeof f !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9 -]*$/.test(f)) throw new Error(`${where}: 글꼴 이름이 안전하지 않다(${f})`);
      return;
    case 'fontWeight':
      if (!Number.isInteger(v) || v < 1 || v > 1000) throw new Error(`${where}: 1..1000 정수다`);
      return;
    case 'number':
      return checkNum(v, where);
    case 'shadow':
      if (!Array.isArray(v) || v.length === 0) throw new Error(`${where}: 그림자 층 배열이다`);
      v.forEach((layer, i) => {
        const w = `${where}[${i}]`;
        if (!isObj(layer)) throw new Error(`${w}: 층 객체가 아니다`);
        for (const k of Object.keys(layer)) if (!['color', 'offsetX', 'offsetY', 'blur', 'spread', 'inset'].includes(k)) throw new Error(`${w}: 허용 밖 키 ${k}`);
        for (const k of ['color', 'offsetX', 'offsetY', 'blur', 'spread']) if (!(k in layer)) throw new Error(`${w}: ${k}가 없다`);
        checkValue('color', layer.color, `${w}.color`);
        for (const k of ['offsetX', 'offsetY', 'blur', 'spread']) checkUnitValue(layer[k], 'px', `${w}.${k}`);
        if (layer.inset !== undefined && layer.inset !== true) throw new Error(`${w}: inset은 true만 쓴다`);
      });
      return;
    default:
      throw new Error(`${where}: 알 수 없는 $type ${type}`);
  }
}

// 이 값에 든 별칭 경로 전부(그림자 층의 색 포함)
function aliasesIn(type, v) {
  if (type === 'shadow') return v.map((l) => aliasOf(l.color)).filter((x) => x !== null).map((p) => [p, 'color']);
  const a = aliasOf(v);
  return a === null ? [] : [[a, type]];
}

export function loadModel(root) {
  const tokens = [];
  const byName = new Map();
  const byPath = new Map();
  let textScale = null;

  const addToken = (file, segs, node) => {
    const path = segs.join('.');
    const where = `design/tokens/${file}.tokens.json ${path}`;
    for (const k of Object.keys(node)) if (!['$type', '$value', '$description', '$extensions'].includes(k)) throw new Error(`${where}: 허용 밖 키 ${k}`);
    if (!TYPES.includes(node.$type)) throw new Error(`${where}: $type은 ${TYPES.join('·')} 중 하나다`);
    if (typeof node.$description !== 'string' || node.$description.trim() === '') throw new Error(`${where}: $description이 필요하다`);
    if (!('$value' in node)) throw new Error(`${where}: $value가 필요하다`);
    for (const s of segs) if (!SEGMENT.test(s)) throw new Error(`${where}: 이름 조각 ${s}가 규칙(소문자·숫자·하이픈)을 어긴다`);
    if (file === 'ref' && aliasOf(node.$value) !== null) throw new Error(`${where}: ref 토큰은 별칭이 될 수 없다`);
    checkValue(node.$type, node.$value, `${where} $value`);
    let dark;
    let overrides = {};
    let rootless = false;
    let noCss = false;
    let scales = false;
    if (node.$extensions !== undefined) {
      const e = checkExt(node.$extensions, where, ['dark', 'overrides', 'rootless', 'noCss', 'textScale']);
      if (file === 'ref' && (e.dark !== undefined || e.overrides !== undefined)) throw new Error(`${where}: ref 토큰에는 dark·overrides를 쓸 수 없다`);
      if (e.dark !== undefined) {
        checkValue(node.$type, e.dark, `${where} dark`);
        dark = e.dark;
      }
      if (e.overrides !== undefined) {
        if (!isObj(e.overrides)) throw new Error(`${where}: overrides는 객체다`);
        for (const [b, v] of Object.entries(e.overrides)) {
          if (!BLOCKS.includes(b)) throw new Error(`${where}: 알 수 없는 블록 ${b}(${BLOCKS.join('·')})`);
          checkValue(node.$type, v, `${where} overrides.${b}`);
        }
        overrides = e.overrides;
      }
      for (const k of ['rootless', 'noCss', 'textScale']) if (e[k] !== undefined && e[k] !== true) throw new Error(`${where}: ${k}는 true만 쓴다`);
      rootless = e.rootless === true;
      noCss = e.noCss === true;
      scales = e.textScale === true;
      // 글자 배율을 따르는 크기(foundations §3.2·§5, ADR-0701): size 파일의 px 치수만
      if (scales && (file !== 'size' || node.$type !== 'dimension' || aliasOf(node.$value) !== null)) throw new Error(`${where}: textScale은 size 파일의 px 치수(별칭 아님)에만 쓴다`);
      if (rootless && overrides.reading === undefined) throw new Error(`${where}: rootless 토큰은 overrides.reading이 있어야 한다`);
      if (noCss && Object.keys(overrides).length > 0) throw new Error(`${where}: noCss 토큰에는 overrides를 쓸 수 없다`);
    }
    const name = cssName(path);
    if (byName.has(name)) throw new Error(`${where}: CSS 이름 ${name}이 ${byName.get(name).path}와 겹친다`);
    const t = { name, path, file, type: node.$type, value: node.$value, description: node.$description, dark, overrides, rootless, noCss, scales };
    tokens.push(t);
    byName.set(name, t);
    byPath.set(path, t);
  };

  const walk = (file, segs, node) => {
    for (const [k, child] of Object.entries(node)) {
      const here = [...segs, k];
      const where = `design/tokens/${file}.tokens.json ${here.join('.')}`;
      if (k.startsWith('$')) {
        if (k === '$extensions' && here.join('.') === `type.${k}`) {
          const e = checkExt(child, where, ['textScale']);
          if (!isObj(e.textScale) || Object.keys(e.textScale).sort().join() !== 'large,x-large') throw new Error(`${where}: textScale은 large·x-large 둘이다`);
          for (const s of ['large', 'x-large']) {
            checkNum(e.textScale[s], `${where}.textScale.${s}`);
            if (e.textScale[s] <= 1) throw new Error(`${where}: 배율은 1보다 커야 한다`);
          }
          textScale = { large: e.textScale.large, 'x-large': e.textScale['x-large'] };
          continue;
        }
        throw new Error(`${where}: 그룹에는 ${k}를 쓸 수 없다`);
      }
      if (!isObj(child)) throw new Error(`${where}: 객체가 아니다`);
      if ('$value' in child || '$type' in child) addToken(file, here, child);
      else walk(file, here, child);
    }
  };

  for (const file of TOKEN_FILES) {
    const json = readJson(root, `design/tokens/${file}.tokens.json`);
    if (!isObj(json) || Object.keys(json).length !== 1 || !(file in json)) throw new Error(`design/tokens/${file}.tokens.json: 최상위 키는 "${file}" 하나다`);
    walk(file, [file], json[file]);
  }
  if (textScale === null) throw new Error('design/tokens/type.tokens.json: type 그룹의 textScale($extensions)이 없다');

  // 별칭: 대상 존재·타입 일치·사슬 깊이 ≤ 2(sys → sys → ref)
  const depth = (path, seen = new Set()) => {
    if (seen.has(path)) throw new Error(`${path}: 별칭이 돌고 돈다`);
    const t = byPath.get(path);
    const a = typeof t.value === 'string' ? aliasOf(t.value) : null;
    return a === null ? 0 : 1 + depth(a, new Set([...seen, path]));
  };
  for (const t of tokens) {
    const slots = [['$value', t.value], ...(t.dark !== undefined ? [['dark', t.dark]] : []), ...Object.entries(t.overrides).map(([b, v]) => [`overrides.${b}`, v])];
    for (const [slot, v] of slots) {
      for (const [target, want] of aliasesIn(t.type, v)) {
        const where = `${t.path} ${slot}`;
        const tt = byPath.get(target);
        if (!tt) throw new Error(`${where}: 별칭 대상 {${target}}이 없다`);
        if (tt.type !== want) throw new Error(`${where}: 별칭 대상 {${target}}의 타입 ${tt.type}이 ${want}와 다르다`);
        if (tt.noCss) throw new Error(`${where}: noCss 토큰 {${target}}은 별칭 대상이 될 수 없다`);
        if (1 + depth(target) > 2) throw new Error(`${where}: 별칭 사슬이 깊이 2를 넘는다({${target}})`);
      }
    }
  }

  const bp = byPath.get('layout.breakpoint-narrow');
  if (!bp || bp.type !== 'number' || !bp.noCss) throw new Error('design/tokens/layout.tokens.json: layout.breakpoint-narrow(number, noCss)가 없다');

  // 대비 쌍
  const cj = readJson(root, 'design/tokens/contrast.tokens.json');
  if (!isObj(cj) || Object.keys(cj).sort().join() !== '$description,dark,light' || typeof cj.$description !== 'string') {
    throw new Error('design/tokens/contrast.tokens.json: $description·light·dark 셋만 쓴다');
  }
  const contrast = {};
  for (const theme of ['light', 'dark']) {
    if (!Array.isArray(cj[theme]) || cj[theme].length === 0) throw new Error(`design/tokens/contrast.tokens.json ${theme}: 쌍 배열이 비었다`);
    contrast[theme] = cj[theme].map((row, i) => {
      const where = `design/tokens/contrast.tokens.json ${theme}[${i}]`;
      if (!Array.isArray(row) || row.length !== 3 || typeof row[0] !== 'string' || typeof row[1] !== 'string') throw new Error(`${where}: [전경, 바탕, 최소] 모양이 아니다`);
      checkNum(row[2], `${where}[2]`);
      if (row[2] <= 0) throw new Error(`${where}: 최소 대비는 0보다 크다`);
      // 바탕은 "바탕+덮개"로 알파 색 덮개를 바탕 위에 합성한 색을 쓸 수 있다(예: surface-pressed+scrim)
      const names = [row[0], ...row[1].split('+')];
      if (names.length > 3) throw new Error(`${where}: 바탕 합성은 "바탕+덮개" 둘뿐이다`);
      for (const n of names) {
        const t = byName.get(`--${n}`);
        if (!t || t.file !== 'sys' || t.type !== 'color') throw new Error(`${where}: sys 색 토큰 ${n}이 없다`);
      }
      return { fg: `--${row[0]}`, bg: row[1].split('+').map((n) => `--${n}`).join('+'), min: row[2] };
    });
  }

  // Notice 아이콘 대비(DC-16 T16.5, ADR-0056): 톤 아이콘과 동작 결과 아이콘이 놓이는 [색, 면] 쌍은 두 테마 모두 3:1 이상으로 판정 목록에 있어야 한다
  for (const theme of ['light', 'dark']) {
    for (const [fg, bg] of NOTICE_ICON_PAIRS) {
      const row = contrast[theme].find((p) => p.fg === `--${fg}` && p.bg === `--${bg}`);
      if (!row || row.min < 3) throw new Error(`design/tokens/contrast.tokens.json ${theme}: Notice 아이콘 쌍 ${fg} / ${bg}(최소 3 이상)이 없다(T16.5)`);
    }
  }

  return { tokens, byName, byPath, textScale, breakpointNarrow: bp.value, contrast };
}

/**
 * Notice 아이콘이 놓이는 [아이콘 색, 면] 쌍(ui.css `.notice > .icon`·`.status-icon`). info·success 아이콘은 `fg-muted`이고
 * 면은 inline `surface-2`·toast `raised`·row(투명, 카드 `surface`·본문 `bg`)다. warning·danger는 자기 잉크와 면이고,
 * 동작 결과 아이콘(재확인 실패, DC-35)은 다른 톤 Notice 안에도 놓인다
 */
export const NOTICE_ICON_PAIRS = [
  ['fg-muted', 'surface-2'],
  ['fg-muted', 'raised'],
  ['fg-muted', 'surface'],
  ['fg-muted', 'bg'],
  ['warning-ink', 'warning-soft'],
  ['danger-ink', 'danger-soft'],
  ['warning-ink', 'danger-soft'],
  ['danger-ink', 'warning-soft'],
  ['warning-ink', 'surface-2'],
  ['danger-ink', 'surface-2'],
];

// ---------- 값 → CSS ----------

const lengthCss = (d) => (d.value === 0 ? '0' : `${d.value}px`);

function colorCss(model, raw) {
  const a = aliasOf(raw);
  if (a !== null) return `var(${model.byPath.get(a).name})`;
  if (raw.alpha === undefined || raw.alpha === 1) return raw.hex;
  const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(raw.hex.slice(i, i + 2), 16));
  return `rgba(${r}, ${g}, ${b}, ${raw.alpha.toFixed(2)})`;
}

function fontName(f) {
  if (GENERIC_FAMILIES.has(f)) return f;
  return /[\s0-9]/.test(f) ? `'${f}'` : f;
}

export function cssValue(model, token, raw) {
  const a = aliasOf(raw);
  if (a !== null) return `var(${model.byPath.get(a).name})`;
  switch (token.type) {
    case 'color':
      return colorCss(model, raw);
    case 'dimension':
      return `${raw.value}px`;
    case 'duration':
      return `${raw.value}ms`;
    case 'cubicBezier':
      return `cubic-bezier(${raw.map(String).join(', ')})`;
    case 'fontFamily':
      return raw.map(fontName).join(', ');
    case 'fontWeight':
    case 'number':
      return String(raw);
    case 'shadow':
      return raw
        .map((l) => [l.inset ? 'inset' : null, lengthCss(l.offsetX), lengthCss(l.offsetY), lengthCss(l.blur), l.spread.value !== 0 ? lengthCss(l.spread) : null, colorCss(model, l.color)].filter((x) => x !== null).join(' '))
        .join(', ');
    default:
      throw new Error(`${token.path}: 알 수 없는 $type ${token.type}`);
  }
}

// 그 테마(와 블록)의 원 값
function pickValue(t, theme, block) {
  if (block && t.overrides[block] !== undefined) return t.overrides[block];
  if (theme === 'dark' && t.dark !== undefined) return t.dark;
  return t.value;
}

// 별칭을 ref까지 따라가 그 테마의 색을 낸다
export function resolveColor(model, name, theme, block) {
  // "--바탕+--덮개": 알파 색 덮개를 바탕 위에 합성한 불투명 색(대비 쌍의 바탕 전용)
  if (name.includes('+')) {
    const parts = name.split('+');
    if (parts.length !== 2) throw new Error(`${name}: 합성은 "바탕+덮개" 둘뿐이다`);
    const base = resolveColor(model, parts[0], theme, block);
    const over = resolveColor(model, parts[1], theme, block);
    if (base.alpha < 1) throw new Error(`${parts[0]}: 합성 바탕이 알파 색이다`);
    return { hex: over.alpha < 1 ? composite(over.hex, over.alpha, base.hex) : over.hex, alpha: 1, oklch: null };
  }
  const t = model.byName.get(name);
  if (!t || t.type !== 'color') throw new Error(`${name}: 색 토큰이 아니다`);
  let raw = pickValue(t, theme, block);
  for (let hops = 0; hops < 8; hops++) {
    const a = aliasOf(raw);
    if (a === null) return { hex: raw.hex, alpha: raw.alpha ?? 1, oklch: raw.colorSpace === 'oklch' ? raw.components : null };
    raw = pickValue(model.byPath.get(a), theme);
  }
  throw new Error(`${name}: 별칭이 너무 깊다`);
}

// 글자 크기 배율 k의 유도값(foundations 3.2). 순서 고정
export function textScaleValues(model, k) {
  const base = (n) => model.byName.get(n).value.value;
  const out = [];
  for (const role of ROLES) {
    const size = Math.round(base(`--text-${role}`) * k);
    let lead = Math.ceil(size * 1.25);
    if (lead % 2 !== 0) lead += 1;
    out.push([`--text-${role}`, `${size}px`], [`--leading-${role}`, `${lead}px`]);
  }
  out.push(['--leading-read', `${Math.round(base('--leading-read') * k)}px`]);
  // 글자를 품은 컨트롤과 그 옆 아이콘·표시(원천 textScale 표지, ADR-0701): 크기 = 가장 가까운 짝수(px 유지)
  for (const t of model.tokens) if (t.scales) out.push([t.name, `${scaledSize(t.value.value, k)}px`]);
  return out;
}

/** 배율 치수: 기본 × 배율에 가장 가까운 짝수 */
export const scaledSize = (px, k) => 2 * Math.round((px * k) / 2);

/**
 * 글자 크기 × 터치(any-pointer: coarse): 둘 다 바꾸는 토큰은 큰 값을 쓴다(DC-86 86-1).
 * coarse 블록이 text-scale 블록 뒤라 같은 특이도에서 이기므로, 배율 값이 터치 값보다 큰 것만 coarse 뒤에서 다시 적는다.
 * 반환 [[배율 키, [[이름, 값]…]]…](빈 배율은 뺀다)
 */
export function textScaleCoarseValues(model) {
  const out = [];
  for (const [key, k] of Object.entries(model.textScale)) {
    const decls = [];
    for (const t of model.tokens) {
      const c = t.overrides.coarse;
      if (!t.scales || c === undefined || aliasOf(c) !== null) continue;
      const s = scaledSize(t.value.value, k);
      if (s > c.value) decls.push([t.name, `${s}px`]);
    }
    if (decls.length) out.push([key, decls]);
  }
  return out;
}

// ---------- 생성 ----------

function rule(selector, decls, ind = '') {
  return [`${ind}${selector} {`, ...decls.map(([n, v]) => `${ind}  ${n}: ${v};`), `${ind}}`];
}
function media(cond, inner) {
  return [`@media ${cond} {`, ...inner.map((l) => `  ${l}`), '}'];
}

function sectionBlocks(model) {
  const css = (t, raw) => cssValue(model, t, raw);
  const emitted = model.tokens.filter((t) => !t.noCss);
  const withOverride = (b) => emitted.filter((t) => t.overrides[b] !== undefined).map((t) => [t.name, css(t, t.overrides[b])]);
  const need = (name, decls) => {
    if (decls.length === 0) throw new Error(`${name} 절에 들어갈 토큰이 없다(원천 overrides를 확인한다)`);
    return decls;
  };
  const darkDecls = need('dark', emitted.filter((t) => t.dark !== undefined).map((t) => [t.name, css(t, t.dark)]));
  const bp = model.breakpointNarrow;
  const textScaleRules = Object.keys(model.textScale).flatMap((key) => rule(`:root:where([data-text-scale="${key}"])`, textScaleValues(model, model.textScale[key])));
  const block = (name, desc, lines) => [`/* [${name}] ${desc} */`, ...lines].join('\n');
  return {
    root: block('root', '라이트 기본값. ref 팔레트와 sys 토큰', rule(':root', [['color-scheme', 'light dark'], ...emitted.filter((t) => !t.rootless).map((t) => [t.name, css(t, t.value)])])),
    'dark-media': block('dark-media', 'OS가 다크일 때. data-theme="light"로 고른 라이트는 제외', media('(prefers-color-scheme: dark)', rule(':root:where(:not([data-theme="light"]))', darkDecls))),
    'dark-theme': block('dark-theme', '사용자가 고른 다크(dark-media와 같은 선언)', rule(':root:where([data-theme="dark"])', darkDecls)),
    'theme-scheme': block('theme-scheme', '고른 테마의 color-scheme', [...rule(':root:where([data-theme="light"])', [['color-scheme', 'light']]), ...rule(':root:where([data-theme="dark"])', [['color-scheme', 'dark']])]),
    'window-inactive': block('window-inactive', '비활성 창(macOS): 선택 면을 회색으로. 다크 블록 뒤에 온다', rule(':root:where([data-window-active="false"])', need('window-inactive', withOverride('window-inactive')))),
    reading: block('reading', 'Worker 읽기 척도. main에 붙는다', [
      ...rule('[data-scale="reading"]', need('reading', withOverride('reading'))),
      ...media(`(max-width: ${bp - 1}px)`, rule('[data-scale="reading"]', need('reading-narrow', withOverride('reading-narrow')), '')),
    ]),
    'text-scale': block('text-scale', '앱 글자 크기 설정. 배율에서 유도한다', textScaleRules),
    contrast: block('contrast', '대비 증가. 다크 블록 뒤라 다크에서도 이긴다', media('(prefers-contrast: more)', rule(':root:where(*)', need('contrast', withOverride('contrast'))))),
    coarse: block('coarse', '터치(2-in-1). any-pointer만 본다', media('(any-pointer: coarse)', rule(':root:where(*)', need('coarse', withOverride('coarse'))))),
    'text-scale-coarse': block(
      'text-scale-coarse',
      '글자 크기 × 터치: 둘 중 큰 값. coarse 블록 뒤에 온다',
      media('(any-pointer: coarse)', need('text-scale-coarse', textScaleCoarseValues(model)).flatMap(([key, decls]) => rule(`:root:where([data-text-scale="${key}"])`, decls))),
    ),
    reduce: block('reduce', '움직임 줄이기: 이동·크기는 1ms, 눌림 피드백·불투명도는 남긴다', media('(prefers-reduced-motion: reduce)', rule(':root:where(*)', need('reduce', withOverride('reduce'))))),
  };
}

function readText(root, rel) {
  const full = join(root, rel);
  if (!existsSync(full)) throw new Error(`${rel}: 파일이 없다`);
  return `${lf(readFileSync(full, 'utf8')).replace(/\n+$/, '')}\n`;
}

/**
 * Worker가 쓰지 않는 앱 전용 컴포넌트의 클래스(사이트 개편 css-unused-components). Worker ui 절은 design/ui.css에서
 * 모든 선택자가 이 클래스 가운데 하나를 품는 규칙만 뺀 것이다(pruneCss). 앱 ui.css는 그대로다.
 * 여기 있는 클래스가 worker/src의 화면 코드에 나오면 생성이 실패한다(unusedClassErrors): 쓰게 되면 이 목록에서 뺀다
 */
export const WORKER_UI_DROP = [
  'spinner', 'spinner-sm', 'icon-btn', 'icon-btn-sm', 'switch', 'radiogroup', 'radiogroup-inline',
  'choice', 'choice-label', 'choice-tail', 'choice-description', 'choice-trailing',
  'menu-wrap', 'menu', 'menu-item', 'menu-separator', 'scrim', 'dialog', 'dialog-body',
  'notice-toast', 'toaster', 'progress', 'skeleton', 'skeleton-half', 'skeleton-line', 'skeleton-title', 'skeleton-control', 'skeleton-row',
  'drop-overlay', 'drop-label',
  'toolbar', 'toolbar-end', 'toolbar-title', 'fieldrow', 'fieldrow-actions', 'fieldrow-label', 'fieldrow-value', 'fieldrow-help',
  // 사이트 개편 2회차(css-unused-components): 웹 마크업에 한 번도 나오지 않는 나머지 앱 컴포넌트
  'icon-md', 'btn-label', 'btn-ghost', 'edge-start', 'edge-end', 'field-wrap', 'select-wrap', 'select', 'select-value', 'select-size', 'select-list', 'select-option',
  'disclosure-inline', 'disclosure-group', 'disclosure-head', 'disclosure-toggle', 'disclosure-group-panel', 'disclosure-row',
  'notice-actions', 'notice-help', 'notice-details', 'empty-panel', 'empty-page', 'empty-inline', 'col-reading',
  'surface', 'surface-group', 'card-header', 'card-body', 'card-footer',
  'row-main', 'row-label', 'row-help', 'row-value', 'row-control', 'row-stack', 'app-name',
  // UI 개편 M2(DC-15): 앱 링크 요소. Worker 페이지는 <a> 링크를 쓴다
  'text-link', 'text-link-label', 'text-link-tail', 'text-link-muted', 'link-row',
  // M2 리뷰 D3·D4: 앱 단추 줄(fit-row)·링크 마지막 낱말 묶음(text-link-tail)도 앱 전용이다
  'fit-row',
  // M4 리뷰 D7: 폼 행·자리 표시 개편(DC-21·DC-24)의 앱 전용 클래스. Worker 페이지에는 스위치·라디오·자리 표시가 없다
  'switch-field', 'switch-state', 'switch-state-idle', 'radio', 'choice-main',
  'skeleton-select', 'skeleton-switch', 'skeleton-fit', 'skeleton-ghost',
  // M2b(DC-08 ③·DC-11 ①): 앱 단추 밖 단축키 힌트, 받침을 없애는 라벨 상자. Worker 페이지의 단축키는 도움말 본문 kbd뿐이고
  // 단추 마크업에 라벨 상자가 없다(Worker 채움 단추는 site.css가 ButtonFace로 뒤집는다, K2)
  'kbd-hint', 'btn-label',
  // 다운로드 목록(ADR-0812): 행의 네모만 있는 확인란, 일부만 고른 상태, 앱의 뜨는 층. Worker 페이지에는 없다
  'checkbox-bare', 'checkbox-mixed', 'layer-sticky', 'layer-drop', 'layer-menu',
  // M3(DC-16·DC-35): Notice 동작 뒤 결과 자리·상태 아이콘·복사 라벨 전환. Worker 페이지에는 동작 단추가 있는 Notice·복사 단추가 없다
  'notice-action-status', 'status-icon', 'label-swap',
  // 앱 창의 글 칸 묶음·주소 줄·알림 띠·빈 화면(ADR-0816에서 실제 페이지마다 맞는 선택자를 재어 찾았다)
  'menu-text', 'field-line', 'field-line-input', 'field-line-actions', 'urlbar', 'toast-band', 'toast-probe', 'app-name-box', 'empty',
];

/** Worker 사이트 CSS 크기 상한(바이트, 렌더 차단 리소스). 늘리려면 이유를 커밋에 적는다 */
export const SITE_CSS_BUDGET = 64 * 1024;

/** worker/src 화면 코드(class 속성이 있는 줄)에 WORKER_UI_DROP 클래스가 나오면 오류: 빠진 규칙을 쓰는 화면이 생긴 것이다 */
export function unusedClassErrors(root) {
  const dir = join(root, 'worker/src/http');
  if (!existsSync(dir)) return [];
  const out = [];
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.ts') && !x.endsWith('.generated.ts'))) {
    const text = lf(readFileSync(join(dir, f), 'utf8'));
    for (const [i, line] of text.split('\n').entries()) {
      if (!line.includes('class=')) continue;
      for (const c of WORKER_UI_DROP) if (new RegExp(`class="[^"]*(?<![a-z0-9-])${c}(?![a-z0-9-])`).test(line)) out.push(`worker/src/http/${f}:${i + 1}: Worker CSS에서 뺀 앱 전용 클래스 ${c}를 쓴다(scripts/design/tokens.mjs WORKER_UI_DROP에서 뺀다)`);
    }
  }
  return out;
}

const hasClass = (selector, c) => new RegExp(`\\.${c}(?![a-z0-9-])`).test(selector);

/**
 * 규칙 단위로 걸러 낸다: 선택자 목록의 모든 선택자가 drop 클래스를 하나 이상 품으면 그 규칙을 뺀다(선택자 하나라도 남으면 규칙 전체를 둔다).
 * @media·@supports 안도 같은 규칙이고, 비게 된 묶음은 뺀다. @keyframes와 주석은 그대로 둔다. 글자는 바꾸지 않고 잘라 내기만 한다
 */
export function pruneCss(css, drop) {
  // 선택자 목록은 괄호 밖 쉼표로만 나눈다(:is(a, b)·:not(a, b) 안의 쉼표는 한 선택자 안이다)
  const splitTop = (sel) => {
    const parts = [];
    let depth = 0;
    let start = 0;
    for (let i = 0; i < sel.length; i++) {
      if (sel[i] === '(') depth++;
      else if (sel[i] === ')') depth--;
      else if (sel[i] === ',' && depth === 0) {
        parts.push(sel.slice(start, i));
        start = i + 1;
      }
    }
    parts.push(sel.slice(start));
    return parts;
  };
  const dropRule = (sel) => splitTop(sel).every((x) => drop.some((c) => hasClass(x, c)));
  // [시작, 끝) 구간에서 최상위 항목을 차례로 읽는다
  function walk(text) {
    let out = '';
    let i = 0;
    while (i < text.length) {
      if (text.startsWith('/*', i)) {
        const e = text.indexOf('*/', i + 2);
        const end = e < 0 ? text.length : e + 2;
        out += text.slice(i, end);
        i = end;
        continue;
      }
      const open = text.indexOf('{', i);
      const com = text.indexOf('/*', i);
      if (open < 0 || (com >= 0 && com < open && text.slice(i, com).trim() === '')) {
        if (open < 0) {
          out += text.slice(i);
          break;
        }
      }
      if (com >= 0 && com < open && text.slice(i, com).trim() === '') {
        out += text.slice(i, com);
        i = com;
        continue;
      }
      // 짝 맞는 닫는 괄호
      let depth = 0;
      let j = open;
      for (; j < text.length; j++) {
        if (text.startsWith('/*', j)) {
          j = text.indexOf('*/', j + 2) + 1;
          continue;
        }
        if (text[j] === '{') depth++;
        else if (text[j] === '}' && --depth === 0) break;
      }
      const head = text.slice(i, open);
      const lead = /^\s*/.exec(head)[0];
      const prelude = head.slice(lead.length);
      const inner = text.slice(open + 1, j);
      i = j + 1;
      if (/^@(media|supports)\b/.test(prelude.trim())) {
        const kept = walk(inner);
        if (kept.replace(/\/\*[\s\S]*?\*\//g, '').trim() === '') continue;
        out += `${lead}${prelude}{${kept}}`;
      } else if (prelude.trim().startsWith('@') || !dropRule(prelude.replace(/\/\*[\s\S]*?\*\//g, ''))) {
        out += `${lead}${prelude}{${inner}}`;
      }
    }
    return out;
  }
  return walk(css).replace(/\n{3,}/g, '\n\n');
}

// 배포 CSS에서 주석을 뺀다: 절 표지(0열 한 줄 `/* [이름] … */`)만 남긴다. 한국어 주석이 렌더를 막는 스타일시트의 약 1/3이었다
// (css-budget-counts-chars-not-bytes, 사이트 개편 4회차). 앱 생성물은 주석을 그대로 두고, 같은 이름 절 비교는 양쪽에 이 함수를 거친 뒤 한다
export function stripCssComments(css) {
  const kept = css.replace(/\/\*[\s\S]*?\*\//g, (m, off) => {
    const atLineStart = off === 0 || css[off - 1] === '\n';
    const lineEnd = css.indexOf('\n', off + m.length);
    const rest = css.slice(off + m.length, lineEnd < 0 ? css.length : lineEnd);
    return atLineStart && rest.trim() === '' && MARKER.test(m) ? m : '\u0000';
  });
  // 주석만 있던 줄은 줄째 뺀다(빈 줄로 남기지 않는다). 그 밖의 빈 줄은 하나로 줄인다
  return kept
    .split('\n')
    .filter((l) => l.replace(/\u0000/g, '').trim() !== '' || !l.includes('\u0000'))
    .map((l) => l.replace(/\u0000/g, '').replace(/\s+$/, ''))
    .filter((l, i, arr) => l !== '' || (i > 0 && arr[i - 1] !== ''))
    .join('\n');
}

/** 배포 CSS 크기(UTF-8 바이트). 글자 수가 아니다 */
export const cssBytes = (css) => Buffer.byteLength(css, 'utf8');

const APP_SECTIONS = ['root', 'dark-media', 'dark-theme', 'theme-scheme', 'window-inactive', 'text-scale', 'contrast', 'coarse', 'text-scale-coarse', 'reduce'];
const WORKER_SECTIONS = ['root', 'dark-media', 'dark-theme', 'theme-scheme', 'window-inactive', 'reading', 'contrast', 'coarse', 'reduce'];

export function generate(root) {
  const model = loadModel(root);
  const ui = readText(root, UI_SRC);
  const site = readText(root, SITE_SRC);
  const s = sectionBlocks(model);
  const uiSection = `/* [ui] ${UI_SRC} */\n${ui}`;
  const workerUi = `/* [ui] ${UI_SRC} */\n${pruneCss(ui, WORKER_UI_DROP)}`;
  const css = stripCssComments(`${WORKER_SECTIONS.map((n) => s[n]).join('\n\n')}\n\n${workerUi}\n/* [site] ${SITE_SRC} */\n${site}`);
  if (/[`\\$<]/.test(css)) throw new Error(`Worker CSS에 백틱·백슬래시·$·<가 있다(이스케이프하지 않는다): ${/[`\\$<]/.exec(css)[0]}`);
  for (const bad of ['@import', 'url(']) if (css.includes(bad)) throw new Error(`Worker CSS에 ${bad}가 있다`);
  const hash = createHash('sha256').update(css, 'utf8').digest('hex').slice(0, 16);
  const files = {
    [OUTPUTS.tokens]: `${HEADER}\n${APP_SECTIONS.map((n) => s[n]).join('\n\n')}\n`,
    [OUTPUTS.ui]: `${HEADER}\n${uiSection}`,
    [OUTPUTS.worker]: `${HEADER}\nexport const SITE_CSS = \`${css}\`;\nexport const SITE_CSS_HASH = "${hash}";\n`,
  };
  return { files, siteCss: css, hash };
}

// ---------- 절 나누기 ----------

const MARKER = /^\/\* \[([a-z0-9-]+)\] .*\*\/$/;

// 머리줄 뒤 `/* [이름] … */` 표지(0열 한 줄)로 나눈다. 표지 앞 글자는 버리고 절 끝의 빈 줄은 떼어 낸다
export function splitSections(text) {
  const out = [];
  let cur = null;
  for (const line of lf(text).split('\n')) {
    const m = MARKER.exec(line);
    if (m) {
      cur = { name: m[1], lines: [line] };
      out.push(cur);
    } else if (cur) cur.lines.push(line);
  }
  return out.map(({ name, lines }) => ({ name, text: lines.join('\n').replace(/\n+$/, '') }));
}

// Worker 생성 모듈에서 SITE_CSS 원문을 꺼낸다(모양이 아니면 null)
export function siteCssOf(tsText) {
  const m = /^\/\*[^\n]*\*\/\nexport const SITE_CSS = `([^`]*)`;\nexport const SITE_CSS_HASH = "[0-9a-f]{16}";\n$/.exec(lf(tsText));
  return m ? m[1] : null;
}

// ---------- CLI ----------

function firstDiffLine(a, b) {
  const x = a.split('\n');
  const y = b.split('\n');
  for (let i = 0; i < Math.max(x.length, y.length); i++) if (x[i] !== y[i]) return i + 1;
  return 1;
}

function fmt(file, line, msg, env) {
  return env.GITHUB_ACTIONS === 'true' ? `::error file=${file},line=${line}::DT1: ${msg}` : `${file}:${line}: DT1: ${msg}`;
}

// DT1: (가) 두 번 생성이 같다 (나) 저장소 생성물 셋과 바이트 동일 (다) 앱·Worker의 같은 이름 절 동일, Worker ui 절 = design/ui.css
export function checkOutputs(root, env = process.env) {
  const out = [];
  const g1 = generate(root);
  const g2 = generate(root);
  if (JSON.stringify(g1.files) !== JSON.stringify(g2.files)) out.push(fmt('scripts/design/tokens.mjs', 0, '같은 원천을 두 번 생성한 결과가 다르다(비결정적)', env));
  const stored = {};
  for (const rel of Object.values(OUTPUTS)) {
    const full = join(root, rel);
    if (!existsSync(full)) {
      out.push(fmt(rel, 0, '생성물이 없다. node scripts/design/tokens.mjs로 만든다', env));
      continue;
    }
    stored[rel] = lf(readFileSync(full, 'utf8'));
    if (stored[rel] !== g1.files[rel]) out.push(fmt(rel, firstDiffLine(stored[rel], g1.files[rel]), '원천에서 다시 만든 것과 다르다. 손으로 고치지 않는다(node scripts/design/tokens.mjs)', env));
  }
  if (stored[OUTPUTS.tokens] && stored[OUTPUTS.worker]) {
    const app = new Map(splitSections(stored[OUTPUTS.tokens]).map((x) => [x.name, x.text]));
    const css = siteCssOf(stored[OUTPUTS.worker]);
    if (css === null) out.push(fmt(OUTPUTS.worker, 1, '생성물 모양이 아니다(머리 주석 + SITE_CSS + SITE_CSS_HASH)', env));
    else {
      const wk = new Map(splitSections(css).map((x) => [x.name, x.text]));
      for (const [name, text] of wk) {
        if (app.has(name) && stripCssComments(app.get(name)).replace(/\n+$/, '') !== text) out.push(fmt(OUTPUTS.worker, 0, `${name} 절이 앱 ${OUTPUTS.tokens}와 바이트가 다르다`, env));
      }
      if (cssBytes(css) > SITE_CSS_BUDGET) out.push(fmt(OUTPUTS.worker, 0, `Worker 사이트 CSS가 ${cssBytes(css)}바이트(UTF-8)로 상한 ${SITE_CSS_BUDGET}을 넘는다(SITE_CSS_BUDGET)`, env));
      for (const e of unusedClassErrors(root)) out.push(fmt(OUTPUTS.worker, 0, e, env));
      // Worker ui 절 = design/ui.css에서 WORKER_UI_DROP 규칙만 뺀 것, 앱 ui 절 = design/ui.css 그대로
      const uiWant = splitSections(stripCssComments(`${HEADER}\n/* [ui] ${UI_SRC} */\n${pruneCss(readText(root, UI_SRC), WORKER_UI_DROP)}`))[0].text.replace(/\n+$/, '');
      if (wk.get('ui') !== uiWant) out.push(fmt(OUTPUTS.worker, 0, `ui 절이 ${UI_SRC}(WORKER_UI_DROP을 뺀 것)와 다르다`, env));
      if (stored[OUTPUTS.ui]) {
        const appUi = splitSections(stored[OUTPUTS.ui]).find((x) => x.name === 'ui')?.text;
        const appWant = splitSections(`${HEADER}\n/* [ui] ${UI_SRC} */\n${readText(root, UI_SRC)}`)[0].text;
        if (appUi !== appWant) out.push(fmt(OUTPUTS.ui, 0, `ui 절이 ${UI_SRC}와 다르다`, env));
      }
    }
  }
  return out;
}

export function main(argv, env = process.env) {
  let root = ROOT;
  let check = false;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--check') check = true;
    else if (argv[i] === '--root' && argv[i + 1]) root = resolve(argv[++i]);
    else {
      console.error('사용법: node scripts/design/tokens.mjs [--check] [--root dir]');
      return 2;
    }
  }
  try {
    if (check) {
      const v = checkOutputs(root, env);
      for (const line of v) console.log(line);
      if (v.length) console.log(`[design-tokens] DT1 위반 ${v.length}`);
      return v.length ? 1 : 0;
    }
    const { files } = generate(root);
    for (const [rel, text] of Object.entries(files)) {
      mkdirSync(dirname(join(root, rel)), { recursive: true });
      writeFileSync(join(root, rel), text);
      console.log(`쓴다: ${rel}`);
    }
    return 0;
  } catch (e) {
    console.error(`원천 오류: ${e.message}`);
    return 2;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}

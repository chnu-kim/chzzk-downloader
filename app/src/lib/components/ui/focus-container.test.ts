// 정적 검사(DC-09 09.3, T09.3): 포커스 링을 끄는 예외는 프로그램이 포커스를 옮기는 비대화형 컨테이너뿐이고 모두 `data-focus-container`다.
// `tabindex="-1"`인 비대화형 요소 ↔ `data-focus-container`가 짝으로 맞는지 .svelte 소스 전체에서 본다(patterns.md §9).
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = join(__dirname, '..', '..', '..');

function svelteFiles(dir: string, out: string[] = []): string[] {
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, ent.name);
    if (ent.isDirectory()) svelteFiles(p, out);
    else if (ent.name.endsWith('.svelte')) out.push(p);
  }
  return out;
}

/** 여는 태그 목록: 이름과 속성 글자(따옴표·중괄호 안의 `>`는 건너뛴다) */
function openTags(src: string): { name: string; attrs: string }[] {
  const out: { name: string; attrs: string }[] = [];
  const re = /<([a-z][\w-]*)(?=[\s/>])/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    let i = m.index + m[0].length;
    let depth = 0;
    let quote = '';
    for (; i < src.length; i++) {
      const c = src[i];
      if (quote) {
        if (c === quote) quote = '';
      } else if (c === '"' || c === "'") quote = c;
      else if (c === '{') depth++;
      else if (c === '}') depth--;
      else if (c === '>' && depth === 0) break;
    }
    out.push({ name: m[1], attrs: src.slice(m.index + m[0].length, i) });
    re.lastIndex = i;
  }
  return out;
}

const NATIVE_INTERACTIVE = new Set(['button', 'a', 'input', 'select', 'textarea', 'video', 'audio', 'summary']);
const WIDGET_ROLES = new Set(['menu', 'menuitem', 'menuitemradio', 'menuitemcheckbox', 'option', 'listbox', 'tab', 'radio', 'switch', 'slider', 'button', 'link']);
const tabMinusOne = (attrs: string) => /\btabindex\s*=\s*(?:"-1"|'-1'|\{\s*-1\s*\}|\{[^}]*\?\s*-1\s*:)/.test(attrs);
const container = (attrs: string) => /\bdata-focus-container\b/.test(attrs);
const role = (attrs: string) => /\brole\s*=\s*"([\w-]+)"/.exec(attrs)?.[1] ?? null;

describe('data-focus-container 짝(T09.3)', () => {
  const files = svelteFiles(SRC).filter((f) => !f.includes(`${join('ui', 'test')}`));
  const rows = files.flatMap((f) => openTags(readFileSync(f, 'utf8')).map((t) => ({ file: relative(SRC, f).replaceAll('\\', '/'), ...t })));

  it('tabindex=-1 비대화형 요소는 모두 data-focus-container다', () => {
    const bad = rows
      .filter((r) => tabMinusOne(r.attrs) && !NATIVE_INTERACTIVE.has(r.name) && !WIDGET_ROLES.has(role(r.attrs) ?? ''))
      .filter((r) => !container(r.attrs))
      .map((r) => `${r.file} <${r.name}>`);
    expect(bad).toEqual([]);
  });

  it('data-focus-container는 tabindex=-1과 함께만 쓴다', () => {
    const bad = rows.filter((r) => container(r.attrs) && !tabMinusOne(r.attrs)).map((r) => `${r.file} <${r.name}>`);
    expect(bad).toEqual([]);
  });

  it('설정 절 제목(포커스를 받을 수 있을 때)은 컨테이너다(정보 절 제목 각진 링, DF-X15)', () => {
    const h2 = rows.find((r) => r.file === 'lib/components/settings/SettingsSection.svelte' && r.name === 'h2');
    expect(h2 && tabMinusOne(h2.attrs) && container(h2.attrs)).toBe(true);
  });
});

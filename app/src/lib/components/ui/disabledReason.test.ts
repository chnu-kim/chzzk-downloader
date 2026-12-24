// 막힘(aria-disabled)에는 이유가 붙는다(DC-13 ②·③, T13.4): 앱 소스에서 aria-disabled를 다는 요소는 같은 태그에 aria-describedby도 단다.
// ui/ 컴포넌트 안(Button·IconButton·Menu)은 호출부 값을 넘기기만 하므로 보지 않는다. 문구 키가 아직 없는 자리는 이름으로 적어
// 문구 작업에 넘긴다(C-13-1). 이 목록 밖은 0이어야 한다
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = 'src';
/** 보지 않는 곳: ui/ 컴포넌트 안(호출부 값을 넘기기만 한다)·갤러리(견본 매트릭스, 이유 Note를 잇는다)·시험 하네스 */
const SKIP = ['lib/components/ui/', 'gallery/'];

/** 문구 작업에 넘긴 자리(C-13-1): [파일, 태그 안에 든 표지 글자, 까닭] */
const PENDING: [string, string, string][] = [
  [
    'lib/components/receive/UrlBar.svelte',
    "{t('common.load')}",
    '빈 입력의 [불러오기]: 막힌 이유를 말하는 문구 키가 없다(C-13-1, 문구 작업에 넘김)',
  ],
];

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(join(dir, e.name)) : e.name.endsWith('.svelte') ? [join(dir, e.name)] : [],
  );
}

/** 여는 태그(`<Name ...>`·`<name ...>`) 단위로 자른다. 속성 값 중괄호 안의 `>`는 건너뛴다 */
function tags(src: string): { text: string; end: number }[] {
  const out: { text: string; end: number }[] = [];
  let i = 0;
  while ((i = src.indexOf('<', i)) >= 0) {
    if (!/[A-Za-z]/.test(src[i + 1] ?? '')) {
      i++;
      continue;
    }
    let depth = 0;
    let j = i + 1;
    for (; j < src.length; j++) {
      const c = src[j];
      if (c === '{') depth++;
      else if (c === '}') depth--;
      else if (c === '>' && depth === 0) break;
    }
    out.push({ text: src.slice(i, j + 1), end: j + 1 });
    i = j + 1;
  }
  return out;
}

describe('aria-disabled에는 aria-describedby(T13.4, DC-13 ③)', () => {
  const all = files(ROOT).filter((f) => !SKIP.some((d) => relative(ROOT, f).replaceAll('\\', '/').startsWith(d)));
  const hits = all.flatMap((f) => {
    const rel = relative(ROOT, f).replaceAll('\\', '/');
    const src = readFileSync(f, 'utf8');
    return tags(src)
      .filter((t) => /\saria-disabled[=\s{]/.test(t.text) && !/\saria-describedby[=\s{]/.test(t.text))
      .map((t) => ({ rel, tag: t.text, after: src.slice(t.end, t.end + 200) }));
  });

  it('넘긴 자리 밖에는 이유 없는 막힘이 0이다', () => {
    const unexpected = hits.filter((h) => !PENDING.some(([file, mark]) => file === h.rel && (h.tag + h.after).includes(mark)));
    expect(unexpected.map((h) => `${h.rel}: ${h.tag.slice(0, 80)}`)).toEqual([]);
  });

  it('넘긴 자리 목록은 실제로 남은 자리만 적는다(고쳐지면 목록에서 뺀다)', () => {
    for (const [file, mark] of PENDING) {
      expect(hits.some((h) => h.rel === file && (h.tag + h.after).includes(mark)), file).toBe(true);
    }
  });

  it('검사기는 같은 태그 안의 두 속성을 본다', () => {
    expect(tags('<Button aria-disabled={x ? "true" : undefined} onclick={() => a > b}>막힘</Button>')).toHaveLength(1);
    const [btn] = tags('<Button aria-disabled="true" aria-describedby="why">x</Button>');
    expect(/\saria-describedby[=\s{]/.test(btn.text)).toBe(true);
  });
});

// 숨김 처리는 목록 머리 동작에만(T13.7, DC-13 ②): 쓸 대상이 0개라 쓸 수 없는 동작을 감추는 자리는 목록 머리의 [완료 항목 지우기] 하나다.
// 그 밖에 개수·있음 조건({#if has…}·.length·count·> 0)으로 단추를 통째로 빼거나 단추에 hidden을 다는 자리가 생기면
// 이유 없는 비활성을 숨긴 것이다: disabled로 보이게 두거나(DC-13 ②) 이 목록에 근거와 함께 적는다
/** 숨김을 허용한 자리: [파일, 조건 글자, 까닭] */
const HIDE_ALLOWED: [string, string, string][] = [
  ['lib/components/jobs/JobList.svelte', 'jobs.hasFinished', '목록 머리 [완료 항목 지우기]: 완료가 0개면 숨김(patterns.md §6.4, DC-54)'],
];
/** 단추를 감싼 {#if 조건}의 조건이 "쓸 대상이 있다"인가 */
const EMPTY_GUARD = /\bhas[A-Z]\w*|\.length\b|[cC]ount\b|>\s*0\b|>=\s*1\b|\.size\b/;

function hides(src: string): { cond: string; kind: 'if' | 'hidden' }[] {
  const out: { cond: string; kind: 'if' | 'hidden' }[] = [];
  // {#if 조건} 바로 안의 첫 요소가 단추(사이의 주석은 건너뛴다)
  for (const m of src.matchAll(/\{#if ([^}]*)\}\s*(?:<!--[\s\S]*?-->\s*)*<(?:Button|IconButton|button)\b/g)) {
    if (EMPTY_GUARD.test(m[1])) out.push({ cond: m[1].trim(), kind: 'if' });
  }
  for (const t of tags(src)) {
    if (/^<(?:Button|IconButton|button)\b/.test(t.text) && /\shidden[=\s>{]/.test(t.text)) out.push({ cond: t.text.slice(0, 60), kind: 'hidden' });
  }
  return out;
}

describe('숨김 처리는 목록 머리 동작에만(T13.7, DC-13 ②)', () => {
  const all = files(ROOT).filter((f) => !relative(ROOT, f).replaceAll('\\', '/').startsWith('lib/components/ui/') && !relative(ROOT, f).replaceAll('\\', '/').startsWith('gallery/'));
  const found = all.flatMap((f) => {
    const rel = relative(ROOT, f).replaceAll('\\', '/');
    return hides(readFileSync(f, 'utf8')).map((h) => ({ rel, ...h }));
  });

  it('허용한 자리 밖에서 개수 조건으로 단추를 빼거나 hidden을 다는 곳이 0이다', () => {
    const unexpected = found.filter((h) => !HIDE_ALLOWED.some(([file, cond]) => file === h.rel && h.kind === 'if' && h.cond === cond));
    expect(unexpected.map((h) => `${h.rel}: ${h.kind} ${h.cond}`)).toEqual([]);
  });

  it('허용 목록은 실제로 남은 자리만 적는다', () => {
    for (const [file, cond] of HIDE_ALLOWED) expect(found.some((h) => h.rel === file && h.cond === cond), file).toBe(true);
  });

  it('검사기는 개수 조건으로 감싼 단추와 hidden 단추를 잡고, 다른 조건은 잡지 않는다', () => {
    expect(hides('{#if items.length > 0}\n  <!-- 설명 -->\n  <Button onclick={go}>지우기</Button>\n{/if}')).toHaveLength(1);
    expect(hides('{#if store.hasDone}<IconButton icon="x" label="닫기" />{/if}')).toHaveLength(1);
    expect(hides('<Button hidden={!ready}>받기</Button>')).toEqual([{ cond: '<Button hidden={!ready}>', kind: 'hidden' }]);
    expect(hides('{#if applied}<Button>구간 지우기</Button>{/if}')).toEqual([]);
    expect(hides('{#if open}<p>글</p><Button>x</Button>{/if}')).toEqual([]);
  });
});

// @vitest-environment node
// 필수 표시 없음(DC-18 ②, T18.3 정적 검사): 앱 양식에 선택 칸이 섞인 곳이 없어 필수 칸을 따로 표시하지 않는다.
// 네이티브 `required`(브라우저 검증 말풍선)와 라벨 `*`가 0이고, 꼭 채워야 하는 쿠키 두 칸만 `aria-required="true"`다.
// 선택 칸이 섞인 양식이 생기면 그때 라벨 `*` 규칙을 다시 연다(이 검사가 실패해 알린다).
// 갤러리(src/gallery)는 컴포넌트 상태 견본이라 양식이 아니다: 검사 밖
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ko } from '../../copy/ko';

const LIB = fileURLToPath(new URL('../../', import.meta.url));

function svelteFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return svelteFiles(p);
    return n.endsWith('.svelte') ? [p] : [];
  });
}
const FILES = svelteFiles(LIB);
/** 마크업 부분(스크립트·스타일·주석 뺌) */
const markup = (src: string) =>
  src
    .replace(/<script[\s\S]*?<\/script>/g, '')
    .replace(/<style[\s\S]*?<\/style>/g, '')
    .replace(/<!--[\s\S]*?-->/g, '');

describe('필수 표시 없음(DC-18 ②, T18.3)', () => {
  it('src/lib의 Svelte 파일을 실제로 읽는다', () => {
    expect(FILES.length).toBeGreaterThan(50);
    expect(FILES.some((f) => f.endsWith('CookieSection.svelte'))).toBe(true);
  });

  it('네이티브 required 속성(맨 required·required={…})이 마크업에 없다', () => {
    const hits = FILES.filter((f) => /[\s{](?<!aria-)required(?=[\s=/>}])/.test(markup(readFileSync(f, 'utf8'))));
    expect(hits).toEqual([]);
  });

  it('문구 라벨에 필수 기호 *가 없다', () => {
    const hits = Object.entries(ko).filter(([, v]) => /\*\s*$|^\s*\*|\s\*\s/.test(v));
    expect(hits).toEqual([]);
  });

  it('aria-required는 쿠키 두 칸에만 있다', () => {
    const uses = FILES.flatMap((f) => {
      const m = markup(readFileSync(f, 'utf8')).match(/aria-required="true"/g) ?? [];
      return m.map(() => f.replace(/\\/g, '/').split('/').pop());
    });
    expect(uses).toEqual(['CookieSection.svelte', 'CookieSection.svelte']);
  });
});

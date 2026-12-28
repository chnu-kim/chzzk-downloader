// @vitest-environment node
/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// jsdom은 배치를 계산하지 않으므로 잘림·포커스 링 같은 것은 소스에서 막는다.
function rule(file: string, selector: string): string {
  const src = readFileSync(fileURLToPath(new URL(file, import.meta.url)), 'utf8');
  const style = src.slice(src.indexOf('<style'));
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const bodies = [...style.matchAll(new RegExp(`(?:^|\\n)\\s*${esc}\\s*\\{([^}]*)\\}`, 'g'))].map((m) => m[1]);
  expect(bodies.length, `${file} ${selector}`).toBeGreaterThan(0);
  return bodies.join('\n');
}

describe('스타일 회귀', () => {
  // 갤러리와 함께 만들면(CHZZK_GALLERY=1, 화면 시험이 쓰는 빌드) 둘이 같이 쓰는 CSS가 한 묶음으로 먼저 실린다.
  // 화면별 파일이 갤러리에 없으면 layout.css보다 늦게 실려 좁은 창 규칙을 덮는다
  it.each(['app-v2', 'download', 'files', 'home', 'live', 'guide'])('%s.css는 앱과 갤러리 모두에서 layout.css보다 먼저 싣는다', (name) => {
    for (const entry of ['./main.ts', './gallery/main.ts']) {
      const src = readFileSync(fileURLToPath(new URL(entry, import.meta.url)), 'utf8');
      const at = src.search(new RegExp(`^import '[./]+/styles/${name}\\.css'`, 'm'));
      expect(at, entry).toBeGreaterThan(-1);
      expect(at, entry).toBeLessThan(src.indexOf('/styles/layout.css'));
    }
  });

  // 낮은 창에서 목록을 펼치면 .main은 0까지 줄어야 한다. 안여백은 줄지 않아 아래 막대가 창 밖으로 밀리고 문서가 스크롤됐다
  it('토스트 자리는 .main의 안여백이 아니라 .toast-room의 높이와 바깥 여백이다', () => {
    expect(rule('./App.svelte', '.main.has-toast')).not.toMatch(/(^|\s)padding/);
    expect(rule('./App.svelte', '.toast-room')).toMatch(/margin-bottom:\s*calc\(2 \* var\(--edge\)\)/);
  });

  it('확대한 타임라인의 범위 막대는 누름 자리가 24다(보이는 막대와 링은 틈 8 안)', () => {
    const file = './lib/components/download/EditorTimeline.svelte';
    expect(rule(file, '.bar')).toMatch(/height:\s*var\(--space-24\)/);
    expect(rule(file, '.bar::after')).toMatch(/height:\s*var\(--space-8\)/);
  });

  it('작업 항목은 overflow로 깎지 않는다([⋯] 메뉴가 잘리고 항목 안이 스크롤됐다)', () => {
    expect(rule('./lib/components/jobs/JobItem.svelte', '.item')).not.toMatch(/overflow\s*:\s*(hidden|clip|auto|scroll)/);
  });

  // 프로그램이 포커스를 옮기는 제목은 전역 [data-focus-container]:focus-visible { outline: none }이 링을 끈다(app.css).
  // 파일마다 같은 일을 하는 지역 :focus 끄기 규칙이 남아 있으면 안 된다.
  it.each([
    ['./lib/components/app/AppHeader.svelte', /<h1\b[^>]*\bdata-focus-container\b/],
    ['./lib/components/jobs/JobList.svelte', /<h2\b[^>]*\bclass="list-title"[^>]*\bdata-focus-container\b|<h2\b[^>]*\bdata-focus-container\b[^>]*\bclass="list-title"/],
    ['./lib/views/LoginView.svelte', /<h2\b[^>]*\bclass="title"[^>]*\bdata-focus-container\b/],
  ])('%s: 제목에 data-focus-container가 있고 지역 :focus 끄기 규칙이 없다', (file, heading) => {
    const src = readFileSync(fileURLToPath(new URL(file, import.meta.url)), 'utf8');
    expect(src).toMatch(heading);
    expect(src.slice(src.indexOf('<style') < 0 ? src.length : src.indexOf('<style'))).not.toMatch(/:focus\s*\{/);
  });
});

// 포커스·scrollIntoView가 컨트롤을 스크롤 영역 끝에 맞출 때의 여유(M19b 리뷰 R1)는 전역 링의 offset + 굵기와 같아야 한다
it('조작 요소의 scroll-margin-block = app.css :focus-visible의 outline-offset + outline 굵기', () => {
  const css = readFileSync(fileURLToPath(new URL('./app.css', import.meta.url)), 'utf8');
  const body = /:focus-visible,\s*\[data-focus-ring\]:focus\s*\{([^}]*)\}/.exec(css)![1];
  const width = Number(/outline:\s*(\d+)px/.exec(body)![1]);
  const offset = Number(/outline-offset:\s*(\d+)px/.exec(body)![1]);
  const margin = /:where\(a\[href\], button, input, select, textarea, summary, \[tabindex\]\)\s*\{\s*scroll-margin-block:\s*var\(--space-(\d+)\);/.exec(css);
  expect(margin, 'app.css 조작 요소 scroll-margin-block').not.toBeNull();
  expect(Number(margin![1])).toBe(width + offset);
});

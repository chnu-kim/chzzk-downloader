// 정적 검사(UI 개편 M2, DC-14·DC-15, T14.7·T15.1): 단추 변형과 링크가 정해진 자리에만 쓰인다.
// .svelte 소스를 읽어 여는 태그를 본다(갤러리 견본·시험 하네스는 뺀다: 견본은 모든 조합을 일부러 그린다).
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = join(__dirname, '..', '..', '..');

function files(dir: string, ext: RegExp, out: string[] = []): string[] {
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, ent.name);
    if (ent.isDirectory()) files(p, ext, out);
    else if (ext.test(ent.name) && !/\.test\.ts$/.test(ent.name)) out.push(p);
  }
  return out;
}

/** 여는 태그(이름 + 속성 글자). 따옴표·중괄호 안의 `>`는 건너뛴다 */
function openTags(src: string, name: string): string[] {
  const out: string[] = [];
  const re = new RegExp(`<${name}(?=[\\s/>])`, 'g');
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
    out.push(src.slice(m.index + m[0].length, i));
    re.lastIndex = i;
  }
  return out;
}

const rel = (f: string) => relative(SRC, f).replaceAll('\\', '/');
const isSpecimen = (r: string) => r.startsWith('gallery/') || r.includes('/ui/test/');
const appSvelte = files(SRC, /\.svelte$/)
  .map((f) => ({ file: rel(f), src: readFileSync(f, 'utf8') }))
  .filter((x) => !isSpecimen(x.file));
const read = (r: string) => readFileSync(join(SRC, r), 'utf8');

/**
 * ghost 허용 셋(DC-14 14.1 + X1): 메뉴 트리거 · 도구 줄 토글 · 목록 행 동작 묶음. 목록 머리의 목록 전체 동작은 도구 줄로 본다.
 * 파일 → [개수, 무엇]
 */
const GHOST_ALLOWED: Record<string, [number, string]> = {
  'lib/components/ui/Menu.svelte': [1, '메뉴 트리거(글자 트리거 = 툴바 계정 메뉴, 구현 중 변경 960)'],
  'lib/components/ui/Callout.svelte': [1, '말풍선 단추(처음 안내의 [건너뛰기]·[다음], app.md 구현 중 변경 988)'],
  'lib/components/guide/DonePanel.svelte': [1, '둘러보기 마침 띠의 [닫기](말풍선 단추와 같은 모양, app.md 구현 중 변경 993)'],
  'lib/components/app/AppHeader.svelte': [1, '위 막대의 [내 파일](도구 줄, app.md 구현 중 변경 991)'],
  'lib/components/receive/UrlBar.svelte': [1, '주소 칸 상자 안의 [불러오기]·[취소](한 상자라 단추에 면을 또 두지 않는다, app.md 구현 중 변경 991)'],
  'lib/components/download/NameRow.svelte': [1, '다운로드 창 이름 칸의 [원래 이름으로](칸 머리 동작, ADR-0807)'],
  'lib/components/download/RangePanel.svelte': [1, '찍기 단추(시작·끝이 한 조각을 쓴다, ADR-0807)'],
  'lib/components/files/FileList.svelte': [2, '내 파일 머리 [목록에서 지우기](다운로드 목록과 같다, app.md 구현 중 변경 1010)과 [휴지통으로 이동](1013)'],
  'lib/components/files/FileRow.svelte': [1, '목록 행 동작: 찾을 수 없는 파일(app.md 구현 중 변경 990)'],
  'lib/views/FilesView.svelte': [1, '내 파일 머리의 [폴더에서 찾기…](목록 전체 동작 = 도구 줄, X1)'],
  'lib/components/jobs/JobList.svelte': [2, '다운로드 목록 머리 [목록에서 지우기](고른 것 전체의 동작 = 도구 줄, X1), 묶음 머리 [모두 다시 시도](그 묶음 전체의 동작)'],
  'lib/components/jobs/JobItem.svelte': [1, '작업 행의 동작 하나(ADR-0812)'],
};

describe('단추 변형(T14.7)', () => {
  it('ghost는 허용 컴포넌트 밖에 없다(허용 목록은 이름과 개수로)', () => {
    const found: Record<string, number> = {};
    for (const { file, src } of appSvelte) {
      const n = openTags(src, 'Button').filter((a) => /\bvariant="ghost"/.test(a)).length;
      if (n) found[file] = n;
    }
    expect(found).toEqual(Object.fromEntries(Object.entries(GHOST_ALLOWED).map(([k, [n]]) => [k, n])));
  });

  // 반복은 다운로드 창의 조작 묶음 안 아이콘 단추다. 켜짐이 보조 기술에 들리게 aria-pressed를 단다
  it('[구간 반복하기]는 토글(aria-pressed)이다', () => {
    const loop = openTags(read('lib/components/download/Stage.svelte'), 'IconButton').filter((a) => a.includes("t('watch.range.loop.label')"));
    expect(loop).toHaveLength(1);
    expect(loop[0]).toMatch(/\baria-pressed=\{player\.loop\}/);
  });

  it('btn-inline(밑줄 글자형 단추)은 앱 소스 어디에도 없다(T15.1)', () => {
    const hits = files(SRC, /\.(svelte|ts|css)$/)
      .map((f) => ({ file: rel(f), src: readFileSync(f, 'utf8') }))
      .filter((x) => !x.file.includes('bindings/') && /(?<![\w-])btn-inline(?![\w-])/.test(x.src))
      .map((x) => x.file);
    expect(hits).toEqual([]);
  });

  it('설정·로그 폴더 열기는 폴더 링크, 저장 폴더 열기는 [변경…]과 짝인 secondary sm', () => {
    const about = read('lib/components/settings/AboutSection.svelte');
    const links = openTags(about, 'Link');
    for (const kind of ['config', 'logs']) {
      const tag = links.find((a) => a.includes(`openFolder('${kind}')`));
      expect(tag, kind).toBeDefined();
      expect(tag).toMatch(/\bvariant="folder"/);
    }
    // 정보 절에는 폴더 열기 단추가 없다
    expect(openTags(about, 'Button').some((a) => /openFolder/.test(a))).toBe(false);
    const settings = read('lib/views/SettingsView.svelte');
    const reveal = openTags(settings, 'Button').find((a) => /onclick=\{revealDownloads\}/.test(a));
    const change = openTags(settings, 'Button').find((a) => /onclick=\{changeFolder\}/.test(a));
    for (const tag of [reveal, change]) {
      expect(tag).toBeDefined();
      expect(tag).not.toMatch(/\bvariant=/); // 기본 secondary
      expect(tag).toMatch(/\bsize="sm"/);
    }
  });

  it('웹 링크(처리방침·라이선스·도움말)는 variant="web", 처리방침과 라이선스는 같은 표시 조건 안에 있다', () => {
    const about = read('lib/components/settings/AboutSection.svelte');
    // 정보 절의 features.auth 블록 가운데 처리방침 링크가 든 블록(링크 줄)이 라이선스도 품는다(자동 보내기 스위치 행은 crashReport도 본다, app.md 구현 중 변경 654)
    const block = [...about.matchAll(/\{#if info\?\.features\.auth\}([\s\S]*?)\{\/if\}/g)].map((m) => m[1]).find((b) => b.includes("openPage('privacy')")) ?? '';
    expect(block).toMatch(/<Link variant="web" onclick=\{\(\) => void openPage\('privacy'\)\} label=/);
    expect(block).toMatch(/<Link variant="web" onclick=\{\(\) => void openPage\('licenses'\)\} label=\{t\('settings\.about\.licenses'\)\} \/>/);
    expect(read('lib/components/ui/Notice.svelte')).toMatch(/<Link variant="web" onclick=\{help\.onclick\} label=/);
  });

  it('danger 집합 = 14.3 목록: 행 층은 쿠키 [지우기] 하나, 대화상자 층은 D2·D7·휴지통으로 이동·편집자 그만두기 확인(DC-54) 실행 단추', () => {
    const rowDanger: string[] = [];
    // Dialog.svelte는 대화상자 층 실행 단추의 tone을 호출부에서 받아 넘길 뿐이다(아래 대화상자 층 검사가 본다)
    for (const { file, src } of appSvelte.filter((x) => x.file !== 'lib/components/ui/Dialog.svelte')) {
      for (const a of openTags(src, 'Button')) if (/\btone="danger"/.test(a) || /\btone=\{/.test(a)) rowDanger.push(file);
    }
    expect(rowDanger).toEqual(['lib/components/settings/CookieSection.svelte']);
    const cookie = openTags(read('lib/components/settings/CookieSection.svelte'), 'Button').find((a) => /\btone="danger"/.test(a));
    expect(cookie).toMatch(/onclick=\{clear\}/);
    const dialogDanger = appSvelte.filter((x) => /secondary=\{\{[^}]*tone: 'danger'/.test(x.src)).map((x) => x.file).sort();
    expect(dialogDanger).toEqual(['lib/components/app/OverwriteDialog.svelte', 'lib/components/files/TrashDialog.svelte', 'lib/components/jobs/JobDialogs.svelte', 'lib/components/settings/AccountSection.svelte']);
    // 그만두기 확인의 실행 단추 = 행 단추와 같은 라벨(공통 확인 키 아님), 안전 쪽 = [편집자 유지]
    expect(read('lib/components/settings/AccountSection.svelte')).toMatch(/secondary=\{\{ id: 'leave', tone: 'danger', label: t\('delegated\.leave'\)/);
    // JobDialogs의 실행 단추는 D2(취소하고 지우기) 하나다
    expect(read('lib/components/jobs/JobDialogs.svelte')).toMatch(/secondary=\{\{ id: 'confirm', label: t\('dialog\.cancel\.confirm'\), tone: 'danger'/);
  });

  it('작업 행의 글자 단추는 tone을 받지 않고(neutral, 개정 4), 메뉴 톤은 jobActionTone 한 곳이 정한다(DC-52 ⑦)', () => {
    const item = read('lib/components/jobs/JobItem.svelte');
    const buttons = openTags(item, 'Button');
    expect(buttons.length).toBeGreaterThan(0);
    for (const tag of buttons) expect(tag).not.toMatch(/\btone=/);
    // 메뉴 [목록에서 지우기] danger(옛 'danger' as const)는 없어졌다
    expect(item).not.toMatch(/'danger' as const/);
    expect(item).toMatch(/tone: jobActionTone\(a\)/);
  });
});

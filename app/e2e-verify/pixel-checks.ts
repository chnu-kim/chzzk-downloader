// 노드 쪽 점검(UI 개편 M17h). 브라우저 안 계산으로는 못 재는 것만 둔다:
//   nontext/progress-indeterminate  강제 색에서 값 모름 막대의 가운데 가로 줄(최대 100px) 픽셀이 CanvasText↔Canvas로 4번 이상 바뀌고,
//                                   0% 막대(aria-valuenow="0")는 한 번도 바뀌지 않는다(무늬와 빈 트랙이 구별된다)   T19.6
//   row/title-menu-truncated        작업 행 제목이 실제로 잘렸을 때만 [⋯] 메뉴에 [제목 전체 보기]가 있다(안 잘렸는데 있음·잘렸는데 없음)   T56.5
// 캡처는 page.screenshot(PNG)을 직접 푼다(의존성 없이 node:zlib). Playwright 캡처는 8비트 RGB(A)·비월 없음이다.
import { inflateSync } from 'node:zlib';
import type { Page } from '@playwright/test';
import type { Finding } from './page-checks';

export interface Png {
  width: number;
  height: number;
  /** RGBA 8비트, 행 우선 */
  data: Uint8Array;
}

/** 8비트 RGB·RGBA·회색, 비월 없는 PNG만 푼다(Playwright 캡처 범위). 그 밖은 오류 */
export function decodePng(buf: Buffer): Png {
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error('PNG 아님');
  let off = 8;
  let width = 0;
  let height = 0;
  let ctype = 0;
  const idat: Buffer[] = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('latin1', off + 4, off + 8);
    const body = buf.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      const depth = body[8];
      ctype = body[9];
      if (depth !== 8 || body[12] !== 0 || ![0, 2, 6].includes(ctype)) throw new Error(`지원하지 않는 PNG(깊이 ${depth}, 색 ${ctype}, 비월 ${body[12]})`);
    } else if (type === 'IDAT') idat.push(body);
    else if (type === 'IEND') break;
    off += 12 + len;
  }
  const bpp = ctype === 6 ? 4 : ctype === 2 ? 3 : 1;
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * bpp;
  const cur = new Uint8Array(stride);
  const prev = new Uint8Array(stride);
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? cur[i - bpp] : 0;
      const b = prev[i];
      const c = i >= bpp ? prev[i - bpp] : 0;
      let v = line[i];
      if (f === 1) v += a;
      else if (f === 2) v += b;
      else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      cur[i] = v & 0xff;
    }
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      if (bpp === 1) data.set([cur[x], cur[x], cur[x], 255], o);
      else data.set([cur[x * bpp], cur[x * bpp + 1], cur[x * bpp + 2], bpp === 4 ? cur[x * bpp + 3] : 255], o);
    }
    prev.set(cur);
  }
  return { width, height, data };
}

/**
 * 한 줄 픽셀을 두 기준색(a·b) 가운데 가까운 쪽으로 나눠, a↔b가 바뀐 횟수를 센다. 두 색 거리의 1/4보다 둘 다에서 먼 픽셀
 * (안티앨리어싱 가장자리·다른 색)은 건너뛴다
 */
export function countSwitches(row: number[][], a: number[], b: number[]): number {
  const d = (p: number[], q: number[]) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
  const ab = d(a, b);
  let last: 'a' | 'b' | null = null;
  let n = 0;
  for (const px of row) {
    const da = d(px, a);
    const db = d(px, b);
    const k = da <= ab / 4 ? 'a' : db <= ab / 4 ? 'b' : null;
    if (!k) continue;
    if (last && k !== last) n++;
    last = k;
  }
  return n;
}

/** 진행 막대 가운데 가로 줄(테두리 안, 최대 100 CSS px)의 픽셀 */
async function barRow(page: Page, box: { x: number; y: number; width: number; height: number }): Promise<number[][]> {
  const w = Math.min(100, box.width);
  const buf = await page.screenshot({ clip: { x: box.x, y: box.y + box.height / 2 - 0.5, width: w, height: 1 }, animations: 'disabled', caret: 'hide', scale: 'device' });
  const png = decodePng(buf);
  const y = Math.floor(png.height / 2);
  return Array.from({ length: png.width }, (_, x) => {
    const o = (y * png.width + x) * 4;
    return [png.data[o], png.data[o + 1], png.data[o + 2]];
  });
}

/**
 * 스크롤 위치를 요소 참조째 페이지에 맡겨 두고 되돌린다. 선택자로 적으면 문서 자체(html)가 스크롤됐을 때 `sel()`이 빈 글자를 내
 * `querySelector('')`가 던지고(갤러리 19조건에서 제목 메뉴 점검 결과를 통째로 잃었다), 5단계까지만 오르는 선택자가 다른 요소를
 * 가리킬 수도 있다(M17h 리뷰 D3). 되돌릴 때는 맡긴 뒤 새로 스크롤된 요소(scrollIntoView)를 0으로 돌린다
 */
export async function saveScroll(page: Page, slot: string): Promise<void> {
  await page.evaluate((k) => {
    const w = window as unknown as { __vfScroll?: Record<string, [Element, number][]> };
    const all = new Set<Element | null>([document.scrollingElement, document.documentElement, document.body, ...document.querySelectorAll('*')]);
    (w.__vfScroll ??= {})[k] = [...all].filter((el): el is Element => !!el && el.scrollTop > 0).map((el) => [el, el.scrollTop]);
  }, slot);
}
export async function restoreScroll(page: Page, slot: string): Promise<void> {
  await page.evaluate((k) => {
    const w = window as unknown as { __vfScroll?: Record<string, [Element, number][]> };
    const list = w.__vfScroll?.[k];
    if (!list) return;
    for (const el of [document.scrollingElement, ...document.querySelectorAll('*')]) if (el && el.scrollTop > 0) el.scrollTop = 0;
    for (const [el, top] of list) if (el.isConnected) el.scrollTop = top;
    delete w.__vfScroll![k];
  }, slot);
}

/** 강제 색에서 값 모름 막대의 무늬 줄 수와 0% 막대의 무늬 없음(T19.6) */
export async function progressStripes(page: Page): Promise<{ findings: Finding[]; examined: number }> {
  const bars = await page.evaluate(() => {
    const sys = (kw: string) => {
      const d = document.createElement('div');
      d.style.cssText = `forced-color-adjust:none;color:${kw};position:absolute;left:-9999px`;
      document.body.append(d);
      const c = getComputedStyle(d).color;
      d.remove();
      return (c.match(/\d+(\.\d+)?/g) ?? []).slice(0, 3).map(Number);
    };
    const modal = [...document.querySelectorAll('[aria-modal="true"], dialog[open]')].pop();
    const out = [...document.querySelectorAll('[role="progressbar"]')]
      .filter((pb) => (!modal || modal.contains(pb)) && pb.checkVisibility())
      .map((pb, i) => {
        // 다시 찾을 때는 선택자가 아니라 이 표지로 찾는다(선택자는 유일하지 않을 수 있다, M17h 리뷰 D3)
        pb.setAttribute('data-vf-bar', String(i));
        const r = pb.getBoundingClientRect();
        const cs = getComputedStyle(pb);
        const bl = parseFloat(cs.borderLeftWidth) || 0;
        const bt = parseFloat(cs.borderTopWidth) || 0;
        const now = pb.getAttribute('aria-valuenow');
        return {
          i,
          selector: window.__vf.sel(pb),
          name: window.__vf.name(pb).slice(0, 30),
          box: { x: r.left + bl, y: r.top + bt, width: r.width - 2 * bl, height: r.height - 2 * bt },
          kind: now === null ? 'indeterminate' : now === '0' ? 'zero' : 'value',
        };
      });
    return { bars: out, text: sys('CanvasText'), canvas: sys('Canvas') };
  });
  const findings: Finding[] = [];
  let examined = 0;
  // 앞 점검(상태 강제 등)이 스크롤을 옮겨 막대가 화면 밖일 수 있다: 막대마다 화면 가운데로 옮겨 다시 재고, 끝나면 스크롤을 되돌린다
  await saveScroll(page, 'stripes');
  try {
    for (const b0 of bars.bars) {
      if (b0.kind === 'value') continue;
      const box = await page.evaluate((i) => {
        const pb = document.querySelector(`[data-vf-bar="${i}"]`);
        if (!pb) return null;
        pb.scrollIntoView({ block: 'center', inline: 'nearest' });
        const r = pb.getBoundingClientRect();
        const cs = getComputedStyle(pb);
        const bl = parseFloat(cs.borderLeftWidth) || 0;
        const bt = parseFloat(cs.borderTopWidth) || 0;
        const inView = r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
        return inView ? { x: r.left + bl, y: r.top + bt, width: r.width - 2 * bl, height: r.height - 2 * bt } : null;
      }, b0.i);
      if (!box || box.width < 8 || box.height < 1) continue;
      const b = { ...b0, box };
      examined++;
      const n = countSwitches(await barRow(page, b.box), bars.text, bars.canvas);
      if (b.kind === 'indeterminate' && n < 4)
        findings.push({ check: 'nontext', kind: 'progress-indeterminate', sc: '1.4.11', selector: b.selector, name: b.name, value: `강제 색 값 모름 막대 가로 ${Math.min(100, Math.round(b.box.width))}px에서 CanvasText↔Canvas 바뀜 ${n}회(4회 이상)` });
      if (b.kind === 'zero' && n > 0)
        findings.push({ check: 'nontext', kind: 'progress-indeterminate', sc: '1.4.11', selector: b.selector, name: b.name, value: `강제 색 0% 막대에 무늬가 보임(바뀜 ${n}회, 0회여야 값 모름과 구별된다)` });
    }
  } finally {
    await restoreScroll(page, 'stripes');
    await page.evaluate(() => document.querySelectorAll('[data-vf-bar]').forEach((e) => e.removeAttribute('data-vf-bar')));
  }
  return { findings, examined };
}

/**
 * 작업 행마다 제목이 잘렸는지(scrollHeight > clientHeight + 1)와 [⋯] 메뉴에 [제목 전체 보기]가 있는지 맞춘다(T56.5).
 * 메뉴를 열고 Esc로 닫는다(포커스는 [⋯] 단추로 돌아온다). 대화상자가 열려 있으면 하지 않는다. 행은 앞에서 `limit`개까지
 */
export async function titleMenu(page: Page, showTitleLabel: string, limit = 8): Promise<{ findings: Finding[]; examined: number }> {
  const findings: Finding[] = [];
  const rows = await page.evaluate(() => {
    if ([...document.querySelectorAll('[aria-modal="true"], dialog[open]')].some((m) => m.checkVisibility())) return [];
    return [...document.querySelectorAll('article.item')]
      .filter((a) => a.checkVisibility() && a.querySelector('.job-title') && a.querySelector('[aria-haspopup="menu"]'))
      .map((a, i) => {
        a.setAttribute('data-vf-row', String(i));
        const t = a.querySelector('.job-title') as HTMLElement;
        return { i, selector: window.__vf.sel(a), name: (t.textContent ?? '').trim().slice(0, 30), truncated: t.scrollHeight > t.clientHeight + 1 };
      });
  });
  let examined = 0;
  for (const r of rows.slice(0, limit)) {
    const row = page.locator(`[data-vf-row="${r.i}"]`);
    const trigger = row.locator('[aria-haspopup="menu"]').first();
    if (!(await trigger.isVisible()) || (await trigger.getAttribute('aria-disabled')) === 'true') continue;
    await trigger.scrollIntoViewIfNeeded();
    // 토스트가 [⋯]을 덮으면 포인터 누름이 시간을 넘긴다(아주 크게 320 x-toast-stack): 그때는 포커스 + Enter로 연다(M17h 리뷰 D3)
    try {
      await trigger.click({ timeout: 2000 });
    } catch {
      await trigger.focus();
      await page.keyboard.press('Enter');
    }
    const menu = page.getByRole('menu');
    try {
      await menu.first().waitFor({ timeout: 2000 });
    } catch {
      continue;
    }
    const labels = (await menu.first().getByRole('menuitem').allTextContents()).map((s) => s.trim());
    await page.keyboard.press('Escape');
    await menu.first().waitFor({ state: 'detached', timeout: 2000 }).catch(() => {});
    examined++;
    const has = labels.includes(showTitleLabel);
    if (has !== r.truncated)
      findings.push({
        check: 'row',
        kind: 'title-menu-truncated',
        sc: '1.3.1',
        selector: r.selector,
        name: r.name,
        value: r.truncated ? `제목이 잘렸는데 메뉴에 [${showTitleLabel}] 없음` : `제목이 안 잘렸는데 메뉴에 [${showTitleLabel}] 있음`,
      });
  }
  await page.evaluate(() => document.querySelectorAll('[data-vf-row]').forEach((e) => e.removeAttribute('data-vf-row')));
  return { findings, examined };
}

/**
 * 카드·불러오는 중이 떠 있는 목록의 빈 상태 종류(UI 개편 DC-23 T23.6): 행이 없으면 (b) inline 한 줄 하나, 행이 있으면 빈 상태 0,
 * 둘 다 패널·3단계 0(app.md 구현 중 변경 310 ⑤). 장면 단언이지만 selftest 쌍둥이가 재도록 함수로 둔다(M17h 리뷰 D4)
 */
export async function emptyKind(page: Page): Promise<Finding | null> {
  const ek = await page.evaluate(() => {
    const vis = (q: string) => [...document.querySelectorAll(q)].filter((e) => e.checkVisibility());
    return { rows: vis('article[data-job-id]').length, inline: vis('.empty.empty-inline').length, panel: vis('.empty.empty-panel').length, steps: vis('ol.steps').length };
  });
  if (ek.inline === (ek.rows ? 0 : 1) && ek.panel === 0 && ek.steps === 0) return null;
  return { check: 'layout', kind: 'empty-kind', sc: '-', selector: '.empty', name: '', value: `카드 화면의 빈 상태가 (b) 한 줄이 아님(행 ${ek.rows}): inline ${ek.inline}·panel ${ek.panel}·3단계 ${ek.steps}` };
}

/** 쿠키 펼침 행 탐침의 기대 글자(UI 개편 DC-79 T79.1) */
export interface CookieProbeText {
  /** 펼침 행 머리 라벨(네이버 로그인 정보) */
  label: string;
  saved: string;
  notSaved: string;
}

/**
 * settings/cookie-*(UI 개편 DC-79 T79.1): 펼친 네이버 로그인 정보 행에서
 *   (switch-text)   사용 스위치 왼쪽 24px 띠 안(스위치와 세로로 겹치는 줄)에 스위치 자신의 켬/끔(.switch-state)이 아닌 글자 노드 0
 *   (status-place)  상태 글 시작 x = 머리 라벨 시작 x ±1px, 상태 글 윗변 ≥ 머리 라벨 아랫변
 *   (status-count)  저장됨·저장된 값 없음 글자 노드 수 = 1(펼친 상태 포함, 문서 전체)
 *   (field-width)   비밀값 입력칸(칸 상자 .field-wrap) 폭 = 그 FieldRow 내용 폭 ±1px
 * 행이 없거나 닫혀 있으면 (row) 하나를 낸다. 브라우저 안 계산만 쓴다(page.evaluate)
 */
export async function cookieProbe(page: Page, want: CookieProbeText): Promise<{ findings: Finding[]; examined: number }> {
  const got = await page.evaluate((w) => {
    const out: { kind: string; selector: string; value: string }[] = [];
    const details = [...document.querySelectorAll('details')].find((d) => (d.querySelector(':scope > summary .row-label')?.textContent ?? '').trim() === w.label);
    if (!details || !details.open) return { out: [{ kind: 'cookie-row', selector: 'details', value: details ? '펼침 행이 닫혀 있다' : `"${w.label}" 펼침 행이 없다` }], n: 0 };
    let n = 0;
    const textNodes = (root: Node) => {
      const it = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      const res: Text[] = [];
      for (let t = it.nextNode() as Text | null; t; t = it.nextNode() as Text | null) {
        if (!(t.textContent ?? '').trim()) continue;
        const p = t.parentElement;
        if (!p || !p.checkVisibility({ visibilityProperty: true, opacityProperty: true } as CheckVisibilityOptions)) continue;
        res.push(t);
      }
      return res;
    };
    const rectsOf = (t: Text) => {
      const r = document.createRange();
      r.selectNodeContents(t);
      return [...r.getClientRects()].filter((q) => q.width > 0 && q.height > 0);
    };
    // (status-count)
    n++;
    const status = textNodes(document.body).filter((t) => [w.saved, w.notSaved].includes((t.textContent ?? '').trim()));
    if (status.length !== 1) out.push({ kind: 'cookie-status-count', selector: 'body', value: `저장 상태 글자 노드 ${status.length}개(1개여야 한다)` });
    // (status-place)
    const label = details.querySelector(':scope > summary .row-label');
    const help = details.querySelector(':scope > summary .row-help');
    n++;
    if (!label || !help) out.push({ kind: 'cookie-status-place', selector: 'summary', value: '머리에 라벨·설명 자리가 없다' });
    else {
      const lr = label.getBoundingClientRect();
      const hr = help.getBoundingClientRect();
      const lt = rectsOf(label.firstChild as Text)[0] ?? lr;
      const ht = rectsOf(help.firstChild as Text)[0] ?? hr;
      if (Math.abs(ht.left - lt.left) > 1) out.push({ kind: 'cookie-status-place', selector: 'summary .row-help', value: `상태 글 시작 x ${ht.left.toFixed(1)} ≠ 라벨 시작 x ${lt.left.toFixed(1)}` });
      if (hr.top < lr.bottom - 0.5) out.push({ kind: 'cookie-status-place', selector: 'summary .row-help', value: `상태 글 윗변 ${hr.top.toFixed(1)} < 라벨 아랫변 ${lr.bottom.toFixed(1)}` });
      if (!status.length || !help.contains(status[0])) out.push({ kind: 'cookie-status-place', selector: 'summary .row-help', value: '저장 상태 글이 머리 설명 자리에 없다' });
    }
    // (switch-text)
    const sw = details.querySelector('[role="switch"]');
    n++;
    if (!sw) out.push({ kind: 'cookie-switch-text', selector: 'details', value: '사용 스위치가 없다' });
    else {
      const sr = sw.getBoundingClientRect();
      const own = sw.closest('.switch-field');
      const near = textNodes(details).filter((t) => {
        if (own && own.contains(t)) return false;
        return rectsOf(t).some((q) => q.right > sr.left - 24 && q.left < sr.left && q.bottom > sr.top && q.top < sr.bottom);
      });
      if (near.length) out.push({ kind: 'cookie-switch-text', selector: '[role="switch"]', value: `스위치 왼쪽 24px 안 글자: ${near.map((t) => (t.textContent ?? '').trim()).join(' · ')}` });
    }
    // (field-width)
    for (const inp of details.querySelectorAll('input')) {
      if (inp.type !== 'password' && inp.type !== 'text') continue;
      const row = inp.closest('.fieldrow');
      const box = inp.closest('.field-wrap') ?? inp;
      if (!row) continue;
      n++;
      const cs = getComputedStyle(row);
      const content = row.getBoundingClientRect().width - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - parseFloat(cs.borderLeftWidth) - parseFloat(cs.borderRightWidth);
      const bw = box.getBoundingClientRect().width;
      if (Math.abs(bw - content) > 1) out.push({ kind: 'cookie-field-width', selector: `input[aria-labelledby="${inp.getAttribute('aria-labelledby')}"]`, value: `입력칸 폭 ${bw.toFixed(1)} ≠ 행 내용 폭 ${content.toFixed(1)}` });
    }
    return { out, n };
  }, want);
  return { findings: got.out.map((f) => ({ check: 'settings' as const, kind: f.kind, sc: '1.3.1/3.3.2', selector: f.selector, name: '', value: f.value })), examined: got.n };
}

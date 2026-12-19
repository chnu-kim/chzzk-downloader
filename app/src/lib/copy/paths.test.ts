// 사용자 글(앱 문구·도움말·사이트 문서)이 가리키는 설정 경로 '설정 › 절'이 실제로 있는 설정 절인지(M10 리뷰 D2).
// '고급' 절을 없앤 뒤 옛 안내 넷이 없는 절을 가리켰다. design-copy gate는 경로의 대상을 보지 않으므로 여기서 막는다.
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ko, t } from './ko';

const ROOT = fileURLToPath(new globalThis.URL('../../../../', import.meta.url).href);
/** 설정 화면의 절 제목(verify.spec `SETTINGS_SHAPE`와 같은 순서) */
const SECTIONS = [t('settings.storage'), t('card.download'), t('settings.notifications'), t('settings.view'), t('settings.account'), t('settings.legacy.title'), t('settings.about.title')];

function sources(): { where: string; text: string }[] {
  const out = Object.entries(ko).map(([k, v]) => ({ where: `ko.ts ${k}`, text: String(v) }));
  for (const dir of ['help', 'site/docs']) {
    for (const f of readdirSync(ROOT + dir).filter((n) => n.endsWith('.md'))) out.push({ where: `${dir}/${f}`, text: readFileSync(`${ROOT}${dir}/${f}`, 'utf8') });
  }
  return out;
}

describe('사용자 글의 설정 경로', () => {
  it('"설정 › 절"의 절은 지금 설정 화면에 있는 절이다(운영체제 설정은 빼고)', () => {
    const bad: string[] = [];
    for (const { where, text } of sources()) {
      for (const m of text.matchAll(/설정 › /g)) {
        const before = text.slice(Math.max(0, m.index - 8), m.index);
        if (/(Windows|macOS|시스템) $/.test(before)) continue;
        const rest = text.slice(m.index + m[0].length);
        if (!SECTIONS.some((s) => rest.startsWith(s))) bad.push(`${where}: ${text.slice(m.index, m.index + 20)}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it("없앤 '고급' 절을 가리키는 글이 없다(DC-74)", () => {
    const bad = sources().filter(({ text }) => text.includes('고급')).map(({ where }) => where);
    expect(bad).toEqual([]);
  });
});

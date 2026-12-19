// UI 개편 DC-38 T38.1(R38-1′): 미리 보기 문구의 구조를 고정한다. 값 비교는 정해진 표기 상수 하나로만 한다(ADR-0603).
import { describe, expect, it } from 'vitest';
import { ko } from './ko';

/** T38.4 확인 결과의 표기(표준국어대사전 표제어 없음·Microsoft 한국어 "미리 보기 창") */
const PREVIEW_NOUN = '미리 보기';

describe('미리 보기 문구 구조(DC-38)', () => {
  it('섹션 머리(토글)는 명사 하나다', () => {
    expect(ko['watch.toggle']).toBe(PREVIEW_NOUN);
  });

  it('재생 세션을 여는 단추는 동사 "보기"로 끝나고 명사와 다르다', () => {
    expect(ko['watch.start.label']).toMatch(/ 보기$/u);
    expect(ko['watch.start.label']).not.toBe(PREVIEW_NOUN);
  });

  it('단추의 접근 이름은 보이는 글자를 품는다(2.5.3)', () => {
    expect(ko['watch.start.a11y']).toContain(ko['watch.start.label']);
  });

  it('영상 요소 이름과 실패 본문은 명사 표기를 그대로 품는다', () => {
    expect(ko['watch.player.a11y']).toContain(PREVIEW_NOUN);
    expect(ko['watch.error.body']).toContain(PREVIEW_NOUN);
  });

  it('watch.* 어디에도 붙여 쓴 "미리보기"가 없다', () => {
    const vals = Object.entries(ko).filter(([k]) => k.startsWith('watch.')).map(([, v]) => v);
    expect(vals.length).toBeGreaterThan(0);
    for (const v of vals) expect(v).not.toContain('미리보기');
  });
});

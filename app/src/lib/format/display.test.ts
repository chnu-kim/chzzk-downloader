import { describe, expect, it } from 'vitest';
import { cleanDisplayText, clipGraphemes, keepSepWithPrev } from './display';

describe('cleanDisplayText: 외부 이름 위생', () => {
  it('방향 제어(RLO)·ZWSP·BOM·소프트하이픈을 지운다', () => {
    expect(cleanDisplayText('‮이름​﻿­끝')).toBe('이름끝');
  });
  it('줄바꿈·문단 구분(U+2028)은 공백이 되고 앞뒤는 다듬는다', () => {
    expect(cleanDisplayText('  가\n나 다\t ')).toBe('가 나 다');
  });
  it('보통 글자는 그대로다', () => {
    expect(cleanDisplayText('편집자 하나')).toBe('편집자 하나');
  });
});

describe('clipGraphemes: 자소 경계로 자른다', () => {
  it('40자 이하는 그대로', () => {
    const s = '가'.repeat(40);
    expect(clipGraphemes(s, 40)).toBe(s);
  });
  it('41자면 39자와 말줄임표', () => {
    expect(clipGraphemes('가'.repeat(41), 40)).toBe('가'.repeat(39) + '…');
  });
  it('결합 이모지를 쪼개지 않는다', () => {
    const fam = '👩‍👩‍👧';
    expect(clipGraphemes(fam.repeat(3), 2)).toBe(fam + '…');
  });
});

describe('keepSepWithPrev: 조각 구분 가운뎃점을 앞 조각에 붙인다(UI 개편 MG1)', () => {
  it('가운뎃점 앞 공백만 줄바꿈 없는 공백으로, 뒤 공백은 그대로(줄은 뒤에서 바뀐다)', () => {
    expect(keepSepWithPrev('업데이트 받는 중 · 45%')).toBe('업데이트 받는 중\u00a0· 45%');
    expect(keepSepWithPrev('받는 중 · 1.0GB / 2.0GB · 약 3분 남음')).toBe('받는 중\u00a0· 1.0GB / 2.0GB\u00a0· 약 3분 남음');
  });
  it('조각 구분이 아닌 붙여 쓴 가운뎃점·구분 없는 글은 바꾸지 않는다', () => {
    expect(keepSepWithPrev('네이버·치지직')).toBe('네이버·치지직');
    expect(keepSepWithPrev('설치하고 다시 시작하는 중')).toBe('설치하고 다시 시작하는 중');
  });
});

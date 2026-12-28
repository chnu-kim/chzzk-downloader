import { describe, expect, it } from 'vitest';
import { matches } from './search';

describe('matches', () => {
  it.each([
    ['빈 찾는 말은 모두 맞는다', '아무 제목', '  ', true],
    ['가운데 글자', '금요 게임 방송', '게임', true],
    ['띄어쓰기를 가리지 않는다', '금요 게임 방송', '요게 임방', true],
    ['대소문자를 가리지 않는다', 'Test Game', 'tESTg', true],
    ['기호를 가리지 않는다', '[251003] 금요_게임(1부).v-2', '251003금요게임1부v2', true],
    ['기호만 친 것은 빈 말과 같다', '제목', '._-', true],
    ['다른 글', '금요 게임 방송', '토요', false],
    ['풀어쓴 글(NFD)도 맞는다', '금요 게임'.normalize('NFD'), '금요', true],
    ['초성', '금요 게임 방송', 'ㄱㅇㄱㅇ', true],
    ['초성이 이어지지 않으면 아니다', '금요 게임 방송', 'ㄱㄱ', false],
    ['입력기가 합친 묶음을 두 글자로 푼다', '가수 노래', 'ㄳ', true],
    ['홀소리가 섞이면 초성으로 찾지 않는다', '일반 하루', 'ㅇㅄㅏ', false],
    ['띄어 쓴 제목의 초성', '라면 하나', 'ㄹㅁㅎ', true],
    ['초성 사이의 묶음', '달빛 라디오 하루', 'ㄷㅂㄹㄷㅇㅎㄹ', true],
    ['된소리는 다른 글자다', '까치', 'ㄱ', false],
    ['제목에 있는 홑자음', 'ㅋㅋ 방송', 'ㅋㅋㅂ', true],
    ['초성과 글자를 섞으면 글자로 찾는다', '금요 게임', '금ㅇ', false],
  ])('%s', (_name, text, query, want) => {
    expect(matches(text, query)).toBe(want);
  });

  it('홑자음 묶음 열하나를 모두 푼다', () => {
    const lead = 'ㄱㄴㄷㄹㅁㅂㅅㅇㅈㅎㅌㅍ';
    const syl = '가나다라마바사아자하타파';
    const word = (s: string) => [...s].map((c) => syl[lead.indexOf(c)]).join('');
    for (const [c, two] of Object.entries({ ㄳ: 'ㄱㅅ', ㄵ: 'ㄴㅈ', ㄶ: 'ㄴㅎ', ㄺ: 'ㄹㄱ', ㄻ: 'ㄹㅁ', ㄼ: 'ㄹㅂ', ㄽ: 'ㄹㅅ', ㄾ: 'ㄹㅌ', ㄿ: 'ㄹㅍ', ㅀ: 'ㄹㅎ', ㅄ: 'ㅂㅅ' })) {
      expect(matches(word(two), c), c).toBe(true);
    }
  });
});

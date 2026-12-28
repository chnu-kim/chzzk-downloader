// 제목 찾기. 띄어쓰기·기호·대소문자를 가리지 않고, 홑자음만 치면 초성으로 찾는다.

const IGNORED = /[\s_.,()[\]-]/g;
const LEADS = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
/** 입력기가 이어 친 홑자음을 하나로 합친 것. 초성에는 없는 글자라 두 글자로 푼다 */
const CLUSTERS: Record<string, string> = { ㄳ: 'ㄱㅅ', ㄵ: 'ㄴㅈ', ㄶ: 'ㄴㅎ', ㄺ: 'ㄹㄱ', ㄻ: 'ㄹㅁ', ㄼ: 'ㄹㅂ', ㄽ: 'ㄹㅅ', ㄾ: 'ㄹㅌ', ㄿ: 'ㄹㅍ', ㅀ: 'ㄹㅎ', ㅄ: 'ㅂㅅ' };

function plain(s: string): string {
  return s.normalize('NFC').toLowerCase().replace(IGNORED, '');
}

function split(s: string): string {
  return s.replace(/[ㄳㄵㄶㄺㄻㄼㄽㄾㄿㅀㅄ]/g, (c) => CLUSTERS[c]);
}

/** 한글 글자를 초성으로 바꾼다. 다른 글자는 그대로 둔다 */
function leads(s: string): string {
  return s.replace(/[가-힣]/g, (c) => LEADS[Math.floor((c.charCodeAt(0) - 0xac00) / 588)]);
}

/** `text`에 찾는 말이 들어 있는가. 찾는 말이 비었으면 늘 참 */
export function matches(text: string, query: string): boolean {
  const q = plain(query);
  if (!q) return true;
  if (/^[ㄱ-ㅎ]+$/.test(q)) return split(leads(plain(text))).includes(split(q));
  return plain(text).includes(q);
}

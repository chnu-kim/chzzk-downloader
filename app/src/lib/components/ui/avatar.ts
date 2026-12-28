// 채널 표시(Avatar)의 색과 글자. 프로필 사진이 없거나 못 받았을 때 쓴다.

/** 채널 ID로 정한 색상(0~359). 같은 채널은 늘 같은 색이다 */
export function avatarHue(seed: string): number {
  // FNV-1a 뒤에 한 번 더 섞는다: 끝 글자만 다른 ID도 색이 멀어진다
  let h = 0x811c9dc5;
  for (const c of seed) h = Math.imul(h ^ c.codePointAt(0)!, 0x01000193);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  return ((h ^ (h >>> 13)) >>> 0) % 360;
}

/** 채널 표시의 바탕색. 채도·밝기는 고정이라 어느 색상에서도 흰 글자가 4.5:1을 넘는다. 색은 자료라 토큰이 아니고 CSSOM으로 넣는다 */
export const avatarColor = (seed: string): string => `hsl(${avatarHue(seed)} 42% 32%)`;

/** 이름의 첫 글자(자소 하나). 빈 이름이면 빈 글 */
export function avatarLetter(name: string): string {
  const [first] = new Intl.Segmenter('ko', { granularity: 'grapheme' }).segment(name.trim());
  return first?.segment.toUpperCase() ?? '';
}

// 삭제 요청 확인 값(처리방침 제10조, 사이트 개편 3회차). 순수 함수: 키와 시각은 부르는 쪽이 준다.
//
// 값 = HMAC-SHA256(키, "erase/" + 채널 ID + "/" + 기간 번호)의 앞 40비트를 Crockford base32 8자로 쓴 것.
// 웹 로그인(세션 ID)과 떨어져 있어 로그아웃하거나 웹 로그인이 끝나도 그대로 쓸 수 있다. 기간은 14일이고, 대조는 지금 기간과
// 바로 앞 기간 둘을 받는다: 보인 값은 적어도 14일(최대 28일) 쓸 수 있고, 처리 기한(10일)보다 길다.
// 키는 저장소가 한 번 만들어 meta에 둔다(store/erase.ts). 같은 채널·같은 기간이면 어느 화면(내 기기·로그인 거부 판)이든 같은 값이다.

/** 기간 길이(14일). 화면에 보이는 ‘쓸 수 있는 마지막 시각’은 (기간 번호 + 2) × 이 값이다 */
export const ERASE_CODE_PERIOD_MS = 14 * 86_400_000;
/** 값 길이(글자) */
export const ERASE_CODE_LEN = 8;
// 헷갈리는 글자(I·L·O·U)를 뺀 Crockford base32
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const KEY_HEX = /^[0-9a-f]{64}$/;

const periodOf = (now: number): number => Math.floor(now / ERASE_CODE_PERIOD_MS);

async function codeFor(keyHex: string, channelId: string, period: number): Promise<string> {
  // 키는 JWK(oct)로 들인다
  const k = Uint8Array.fromHex(keyHex).toBase64({ alphabet: "base64url", omitPadding: true });
  const key = await crypto.subtle.importKey("jwk", { kty: "oct", k, alg: "HS256" }, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`erase/${channelId}/${period}`)));
  // 앞 5바이트(40비트) → 5비트씩 8글자
  let bits = 0n;
  for (let i = 0; i < 5; i++) bits = (bits << 8n) | BigInt(mac[i] ?? 0);
  let out = "";
  for (let i = ERASE_CODE_LEN - 1; i >= 0; i--) out += ALPHABET[Number((bits >> BigInt(i * 5)) & 31n)];
  return out;
}

/** 이용자가 적어 보낸 값을 대조용으로 고친다: 공백·하이픈을 빼고 대문자로, Crockford 규칙대로 O→0, I·L→1 */
export function normalizeEraseCode(input: string): string {
  return input
    .replace(/[\s-]/g, "")
    .toUpperCase()
    .replace(/O/g, "0")
    .replace(/[IL]/g, "1");
}

/** 지금 보일 값과 그 값을 쓸 수 있는 마지막 시각(epoch ms) */
export async function eraseCode(keyHex: string, channelId: string, now: number): Promise<{ readonly code: string; readonly validUntil: number }> {
  if (!KEY_HEX.test(keyHex)) throw new TypeError("erase key");
  const p = periodOf(now);
  return { code: await codeFor(keyHex, channelId, p), validUntil: (p + 2) * ERASE_CODE_PERIOD_MS };
}

/** 값이 그 채널의 지금 기간이나 바로 앞 기간 값과 같은지. 길이·글자가 틀리면 계산하지 않고 false */
export async function eraseCodeOk(keyHex: string, channelId: string, input: string, now: number): Promise<boolean> {
  if (!KEY_HEX.test(keyHex)) return false;
  const v = normalizeEraseCode(input);
  if (v.length !== ERASE_CODE_LEN || [...v].some((ch) => !ALPHABET.includes(ch))) return false;
  const p = periodOf(now);
  const [a, b] = await Promise.all([codeFor(keyHex, channelId, p), codeFor(keyHex, channelId, p - 1)]);
  // 길이가 같은 두 값의 글자 차이를 모아 본다(첫 다른 글자에서 멈추지 않는다)
  const same = (x: string): boolean => {
    let d = 0;
    for (let i = 0; i < ERASE_CODE_LEN; i++) d |= x.charCodeAt(i) ^ v.charCodeAt(i);
    return d === 0;
  };
  const ra = same(a);
  const rb = same(b);
  return ra || rb;
}

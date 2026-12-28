// 에셋 표(docs/design/system/web.md §4 "에셋 표", 계약 §2.4). GET /assets/:file은 이 표를 조회한다.
// 표 = 스타일시트(site-css.generated.ts) + 체크인된 바이너리 에셋(assets.generated.ts의 base64). 주소에 내용 해시가 들어가 불변 캐시다.
// 디코드(atob)는 그 에셋이 처음 요청될 때 한 번이고 isolate 안에 남긴다: 그림을 내지 않는 요청(앱 API·/update)의 콜드 스타트에
// 그림 열두 장의 디코드를 싣지 않는다(asset-eager-decode-cold-start). 주소(해시)는 디코드 없이 정해진다. 표 밖 이름은 404 JSON(no-store)이다.
import { contentRange, parseRange, resolveRange, unsatisfiedRange } from "../core/range";
import type { Ctx } from "../routes";
import { ASSETS } from "./assets.generated";
import { errorJson } from "./respond";
import { SITE_CSS, SITE_CSS_HASH } from "./site-css.generated";

/** 앱 화면 그림(ADR-0040): 그림 이름마다 라이트·다크 WebP 두 벌. CSS 크기는 shot.ts SHOT_SIZE.
 * 문서·랜딩이 그림으로 쓰는 이름이다. 랜딩 기능 줄은 부분 잘라 보기 둘(shot-range-card·shot-jobs-active, 2026-12-17) */
export type FigureShotName = "shot-home" | "shot-quality" | "shot-jobs" | "shot-range" | "shot-settings" | "shot-login" | "shot-account" | "shot-range-card" | "shot-jobs-active" | "shot-editors";
/** 휴대폰 판(599 이하)이 있는 그림. 앱을 좁은 창에서 다시 배치해 찍었다 */
export type NarrowName = "shot-login" | "shot-quality" | "shot-range-card" | "shot-editors";
export type ShotName = FigureShotName | `${NarrowName}-narrow`;
export type ShotFile = `${ShotName}-${"light" | "dark"}.webp`;

/** 문서의 짧은 영상(소리 없음, ADR-0801) */
export type ClipFile = `flow-${"" | "narrow-"}${"light" | "dark"}.mp4`;

export type AssetName = "site.css" | "icon.svg" | "favicon.ico" | "apple-touch-icon.png" | "og.png" | ShotFile | ClipFile;

interface Entry {
  readonly type: string;
  /** 본문(처음 부를 때 만들고 그 뒤로는 같은 바이트) */
  readonly body: () => Uint8Array;
  /** `<이름>.<해시>.<확장자>` */
  readonly file: string;
}

const IMMUTABLE = "public, max-age=31536000, immutable";
// 해시 없는 주소(/favicon.ico)는 불변이 아니다
const ALIAS_CACHE = "public, max-age=86400";

/** 이름 → [이름 줄기, 확장자] */
function split(name: AssetName): readonly [string, string] {
  const i = name.lastIndexOf(".");
  return [name.slice(0, i), name.slice(i + 1)];
}

function decode(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** 처음 부를 때 한 번 만들고 기억하는 본문 */
function lazy(make: () => Uint8Array): () => Uint8Array {
  let memo: Uint8Array | null = null;
  return () => (memo ??= make());
}

function entry(name: AssetName, type: string, hash: string, body: () => Uint8Array): Entry {
  const [stem, ext] = split(name);
  return { type, body: lazy(body), file: `${stem}.${hash}.${ext}` };
}

/** 체크인 바이너리 에셋 하나(assets.generated.ts의 항목) */
function bin(name: Exclude<AssetName, "site.css">): Entry {
  const a = ASSETS[name];
  return entry(name, a.type, a.hash, () => decode(a.b64));
}

const TABLE: Readonly<Record<AssetName, Entry>> = {
  "site.css": entry("site.css", "text/css; charset=utf-8", SITE_CSS_HASH, () => new TextEncoder().encode(SITE_CSS)),
  "icon.svg": bin("icon.svg"),
  "favicon.ico": bin("favicon.ico"),
  "apple-touch-icon.png": bin("apple-touch-icon.png"),
  "og.png": bin("og.png"),
  "shot-home-light.webp": bin("shot-home-light.webp"),
  "shot-home-dark.webp": bin("shot-home-dark.webp"),
  "shot-quality-light.webp": bin("shot-quality-light.webp"),
  "shot-quality-dark.webp": bin("shot-quality-dark.webp"),
  "shot-jobs-light.webp": bin("shot-jobs-light.webp"),
  "shot-jobs-dark.webp": bin("shot-jobs-dark.webp"),
  "shot-range-light.webp": bin("shot-range-light.webp"),
  "shot-range-dark.webp": bin("shot-range-dark.webp"),
  "shot-settings-light.webp": bin("shot-settings-light.webp"),
  "shot-settings-dark.webp": bin("shot-settings-dark.webp"),
  "shot-login-light.webp": bin("shot-login-light.webp"),
  "shot-login-dark.webp": bin("shot-login-dark.webp"),
  "shot-account-light.webp": bin("shot-account-light.webp"),
  "shot-account-dark.webp": bin("shot-account-dark.webp"),
  "shot-range-card-light.webp": bin("shot-range-card-light.webp"),
  "shot-range-card-dark.webp": bin("shot-range-card-dark.webp"),
  "shot-jobs-active-light.webp": bin("shot-jobs-active-light.webp"),
  "shot-jobs-active-dark.webp": bin("shot-jobs-active-dark.webp"),
  "shot-editors-light.webp": bin("shot-editors-light.webp"),
  "shot-editors-dark.webp": bin("shot-editors-dark.webp"),
  "shot-login-narrow-light.webp": bin("shot-login-narrow-light.webp"),
  "shot-login-narrow-dark.webp": bin("shot-login-narrow-dark.webp"),
  "shot-quality-narrow-light.webp": bin("shot-quality-narrow-light.webp"),
  "shot-quality-narrow-dark.webp": bin("shot-quality-narrow-dark.webp"),
  "shot-range-card-narrow-light.webp": bin("shot-range-card-narrow-light.webp"),
  "shot-range-card-narrow-dark.webp": bin("shot-range-card-narrow-dark.webp"),
  "shot-editors-narrow-light.webp": bin("shot-editors-narrow-light.webp"),
  "shot-editors-narrow-dark.webp": bin("shot-editors-narrow-dark.webp"),
  "flow-light.mp4": bin("flow-light.mp4"),
  "flow-dark.mp4": bin("flow-dark.mp4"),
  "flow-narrow-light.mp4": bin("flow-narrow-light.mp4"),
  "flow-narrow-dark.mp4": bin("flow-narrow-dark.mp4"),
};

/** 에셋의 공개 경로 `/assets/<줄기>.<해시>.<확장자>` */
export function assetPath(name: AssetName): string {
  return `/assets/${TABLE[name].file}`;
}

function serve(e: Entry, cacheControl: string): Response {
  // 응답마다 본문을 새로 만든다(모듈 값을 여러 응답이 같이 읽는다)
  return new Response(e.body().slice(), { status: 200, headers: { "Content-Type": e.type, "Cache-Control": cacheControl } });
}

/** 영상: Safari는 부분 요청(Range)에 206으로 답하지 않는 서버의 영상을 재생하지 않는다 */
function serveClip(req: Request, e: Entry): Response {
  const body = e.body();
  const headers: Record<string, string> = { "Content-Type": e.type, "Cache-Control": IMMUTABLE, "Accept-Ranges": "bytes" };
  const spec = parseRange(req.headers.get("Range"));
  if (spec === null) return new Response(body.slice(), { status: 200, headers });
  const r = resolveRange(spec, body.length);
  if (r === "unsatisfiable") return new Response(null, { status: 416, headers: { ...headers, "Content-Range": unsatisfiedRange(body.length) } });
  return new Response(body.slice(r.offset, r.offset + r.length), { status: 206, headers: { ...headers, "Content-Range": contentRange(r, body.length) } });
}

/** GET /assets/:file. 해시가 맞는 표의 이름만 200이다 */
export function asset(req: Request, ctx: Ctx): Response {
  const e = Object.values(TABLE).find((x) => x.file === ctx.params.file);
  if (e === undefined) return errorJson(404, "not_found");
  return e.type === "video/mp4" ? serveClip(req, e) : serve(e, IMMUTABLE);
}

/** GET /favicon.ico: 아이콘 에셋의 별칭(주소에 해시가 없다) */
export function faviconAlias(_req: Request, _ctx: Ctx): Response {
  return serve(TABLE["favicon.ico"], ALIAS_CACHE);
}

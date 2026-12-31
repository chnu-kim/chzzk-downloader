// 에셋 주소와 영상 응답(docs/design/system/web.md §4 "에셋 표"·구현 중 변경 65). 스타일시트·그림·아이콘은 정적 자산(worker/public,
// worker-gen.mjs가 만든다)이라 Worker를 부르지 않고 나간다. 여기서는 그 주소(내용 해시)만 정한다. 정적 자산은 Range에 206으로 답하지
// 않아 영상만 Worker가 낸다: 바이트는 정적 자산의 clips/ 폴더에 있고, 처음 요청될 때 바인딩으로 한 번 읽어 isolate 안에 남긴다(구현 중 변경 67).
// 정적 자산에도 영상 표에도 없는 이름은 404 JSON(no-store)이다.
import { contentRange, parseRange, resolveRange, unsatisfiedRange } from "../core/range";
import type { Ctx } from "../routes";
import { ASSETS } from "./assets.generated";
import { errorJson } from "./respond";
import { SITE_CSS_HASH } from "./site-css.generated";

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

const IMMUTABLE = "public, max-age=31536000, immutable";

/** 이름 → 내용 해시 */
const HASH: Readonly<Record<AssetName, string>> = {
  "site.css": SITE_CSS_HASH,
  ...(Object.fromEntries(Object.entries(ASSETS).map(([name, a]) => [name, a.hash])) as Record<keyof typeof ASSETS, string>),
};

/** `<줄기>.<해시>.<확장자>` */
function fileName(name: AssetName): string {
  const i = name.lastIndexOf(".");
  return `${name.slice(0, i)}.${HASH[name]}${name.slice(i)}`;
}

/** 에셋의 공개 경로 `/assets/<줄기>.<해시>.<확장자>` */
export function assetPath(name: AssetName): string {
  return `/assets/${fileName(name)}`;
}

const CLIPS: readonly ClipFile[] = ["flow-light.mp4", "flow-dark.mp4", "flow-narrow-light.mp4", "flow-narrow-dark.mp4"];
const loaded = new Map<ClipFile, Uint8Array>();

/** 정적 자산에 있는 영상 바이트. 읽지 못하면 던지고(500) 기억하지 않는다. 바인딩은 경로만 본다(호스트는 자리표시) */
async function clipBytes(name: ClipFile, ctx: Ctx): Promise<Uint8Array> {
  const hit = loaded.get(name);
  if (hit !== undefined) return hit;
  const res = await ctx.env.ASSETS.fetch(`https://assets.invalid/clips/${fileName(name)}`);
  if (res.status !== 200) {
    await res.body?.cancel();
    throw new Error("clip_missing");
  }
  const out = new Uint8Array(await res.arrayBuffer());
  loaded.set(name, out);
  return out;
}

/** GET /assets/:file. 정적 자산에 없는 이름만 여기로 온다: 해시가 맞는 영상만 200(206)이다.
 * Safari는 부분 요청(Range)에 206으로 답하지 않는 서버의 영상을 재생하지 않는다 */
export async function asset(req: Request, ctx: Ctx): Promise<Response> {
  const name = CLIPS.find((n) => fileName(n) === ctx.params.file);
  if (name === undefined) return errorJson(404, "not_found");
  const body = await clipBytes(name, ctx);
  const headers: Record<string, string> = { "Content-Type": ASSETS[name].type, "Cache-Control": IMMUTABLE, "Accept-Ranges": "bytes" };
  const spec = parseRange(req.headers.get("Range"));
  // 응답마다 본문을 새로 만든다(모듈 값을 여러 응답이 같이 읽는다)
  if (spec === null) return new Response(body.slice(), { status: 200, headers });
  const r = resolveRange(spec, body.length);
  if (r === "unsatisfiable") return new Response(null, { status: 416, headers: { ...headers, "Content-Range": unsatisfiedRange(body.length) } });
  return new Response(body.slice(r.offset, r.offset + r.length), { status: 206, headers: { ...headers, "Content-Range": contentRange(r, body.length) } });
}

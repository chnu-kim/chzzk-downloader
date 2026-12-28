// GET /update/{current}[?os=darwin|windows|linux](docs/design/worker.md §9.3, 구현 중 변경 14 (사)·31·137). 판정: current(400 bad_version, R2 0회)
// → 자격(releaseAuth, 웹 쿠키 불가) → latest.json 읽기 → decideUpdate(url 출처를 PUBLIC_ORIGIN에 맞춘다, 구현 중 변경 103). 롤백 직후에도 맞게 캐시하지 않는다.
// 어느 줄을 보는가(137): darwin = 맥 줄(없으면 맥 항목이 있는 기본 줄), windows·linux = 기본 줄, 없음·모르는 값 = 기본 줄 + 버전이 같은 맥 항목.
// R2는 요청당 2회 이하다. 두 번째 읽기는 맥 줄이 없을 때(darwin)와 옛 앱에게 맥 항목이 없는 새 버전을 줄 때뿐이다.
import { LATEST_KEYS, type ReleaseLine } from "../core/keys";
import type { Version } from "../core/semver";
import { decideUpdate, hasMac, mergeMac, parseCurrentVersion, parseUpdateOs, type UpdateDecision } from "../core/updater";
import type { Ctx } from "../routes";
import { releaseBucket } from "./r2";
import { releaseAuth } from "./release-auth";
import { BODY_CACHE_CONTROL } from "./releases";
import { errorJson } from "./respond";

export const LATEST_MAX = 65_536;

/** 줄의 latest.json 바이트. null = 없음, invalid = 64KiB 초과 */
async function readLatest(ctx: Ctx, line: ReleaseLine): Promise<Uint8Array | null | "invalid"> {
  const obj = await releaseBucket(ctx.env).get(LATEST_KEYS[line], null);
  if (obj === null) return null;
  if (obj.size > LATEST_MAX) {
    await obj.body.cancel();
    return "invalid";
  }
  return new Uint8Array(await obj.arrayBuffer());
}

const decide = (ctx: Ctx, latest: Uint8Array | null | "invalid", current: Version): UpdateDecision =>
  latest === "invalid" ? { kind: "invalid_latest" } : decideUpdate(latest, current, ctx.config.publicOrigin);

/** 맥 앱: 맥 줄만 본다. 맥 줄이 아직 없으면 기본 줄로 물러나되 맥 항목이 있을 때만이다(없으면 받을 것이 없다 = 204) */
async function decideMac(ctx: Ctx, current: Version): Promise<UpdateDecision & { readonly line: ReleaseLine }> {
  const mac = await readLatest(ctx, "mac");
  if (mac !== null) {
    const d = decide(ctx, mac, current);
    // 맥 줄인데 맥 항목이 없으면 깨진 것이다(앱은 어차피 받지 못한다)
    return { ...(d.kind === "update" && !hasMac(d.body) ? { kind: "invalid_latest" } : d), line: "mac" };
  }
  const d = decide(ctx, await readLatest(ctx, "main"), current);
  return { ...(d.kind === "update" && !hasMac(d.body) ? { kind: "none" } : d), line: "main" };
}

/** os를 보내지 않는 옛 앱: 기본 줄의 판정에, 버전이 같은 맥 줄이 있으면 맥 항목을 더한다. 맥 줄이 깨졌거나 R2가 던져도 기본 줄의 답은 그대로다 */
async function decideLegacy(ctx: Ctx, current: Version): Promise<UpdateDecision> {
  const main = await readLatest(ctx, "main");
  const d = decide(ctx, main, current);
  if (d.kind !== "update" || main === null || main === "invalid" || hasMac(main)) return d;
  try {
    const mac = await readLatest(ctx, "mac");
    if (mac === null) return d;
    const m = mac === "invalid" ? ({ kind: "invalid" } as const) : mergeMac(main, mac);
    if (m.kind === "merged") return decide(ctx, m.body, current);
    if (m.kind === "invalid") ctx.log("release.latest_invalid", { level: "error", route: ctx.route, reason: "mac" });
  } catch (e) {
    ctx.log("release.latest_invalid", { level: "error", route: ctx.route, reason: "mac_r2", errorName: e instanceof Error ? e.name : "unknown" });
  }
  return d;
}

export async function update(req: Request, ctx: Ctx): Promise<Response> {
  const current = parseCurrentVersion(ctx.params.current ?? "");
  if (current === null) return errorJson(400, "bad_version");
  const who = await releaseAuth(req, ctx, false);
  if (!who.ok) return who.response;
  const os = parseUpdateOs(new URL(req.url).searchParams.get("os"));
  let d: UpdateDecision;
  let line: ReleaseLine = "main";
  if (os === "darwin") ({ line, ...d } = await decideMac(ctx, current));
  else if (os === null) d = await decideLegacy(ctx, current);
  else d = decide(ctx, await readLatest(ctx, "main"), current);
  switch (d.kind) {
    case "invalid_latest":
      ctx.log("release.latest_invalid", { level: "error", route: ctx.route, ...(line === "mac" ? { reason: "mac" } : {}) });
      return errorJson(500, "internal");
    case "none":
      return new Response(null, { status: 204 });
    case "update":
      return new Response(d.body, {
        status: 200,
        headers: { "Content-Type": "application/json", "Content-Length": String(d.body.byteLength), "Cache-Control": BODY_CACHE_CONTROL },
      });
  }
}

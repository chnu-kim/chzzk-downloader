// updater 판정(docs/design/worker.md §9.3, 구현 중 변경 14 (사)). GET /update/{current}의 순수 부분이다.
// 핸들러(W5)는 current를 먼저 판정하고(400이면 R2를 읽지 않는다), latest.json 바이트를 한 번 읽어 여기에 넘긴다.
//   - latest 없음 → none(204)
//   - UTF-8·JSON·version 문자열·semver 중 하나라도 틀림 → invalid_latest(500 internal + 로그 release.latest_invalid, 204로 숨기지 않는다)
//   - latest > current → update(platforms[*].url의 출처가 이미 origin이면 같은 바이트 객체를 그대로, 아니면 출처만 origin으로 바꾼 본문.
//     앱은 컴파일된 Worker 출처와 다른 url을 거부하므로 두 Worker가 한 R2를 읽는 전환기(구현 중 변경 103)에 응답하는 Worker에 맞춘다)
//   - 그 밖 → none
// 맥 줄(구현 중 변경 138): 맥 앱은 ?os=darwin으로 맥 줄만 본다. os를 보내지 않는 옛 앱(0.25.0 이하)에게는 두 줄의 버전이 같을 때만
// 맥 항목을 합쳐 준다(mergeMac). 버전이 다른데 합치면 맥 앱이 받은 버전과 적힌 버전이 어긋난다.
import { compareVersions, parseVersion, type Version } from "./semver";

/** 매니페스트 platforms에서 맥 항목의 키 */
export const MAC_PLATFORM = "darwin-aarch64";

export type UpdateOs = "darwin" | "windows" | "linux";

/** ?os= 값(플러그인의 {{target}}). 없거나 모르는 값은 null: 옛 앱과 같이 다룬다 */
export const parseUpdateOs = (v: string | null): UpdateOs | null => (v === "darwin" || v === "windows" || v === "linux" ? v : null);

/** 경로 조각(플러그인이 +를 퍼센트 인코딩한다)을 디코드해 semver로. 디코드 실패·semver 아님은 null(400) */
export function parseCurrentVersion(segment: string): Version | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(segment);
  } catch {
    return null;
  }
  return parseVersion(decoded);
}

export type UpdateDecision = { readonly kind: "update"; readonly body: Uint8Array } | { readonly kind: "none" } | { readonly kind: "invalid_latest" };

const INVALID: UpdateDecision = { kind: "invalid_latest" };
const NONE: UpdateDecision = { kind: "none" };

// UTF-8 fatal·BOM 유지(BOM이 있으면 JSON이 아니다: 앱 플러그인의 serde_json과 같이 닫힌 쪽)
function parseManifest(bytes: Uint8Array): Record<string, unknown> | null {
  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes));
  } catch {
    return null;
  }
  return asObject(json);
}

const asObject = (v: unknown): Record<string, unknown> | null => (v === null || typeof v !== "object" || Array.isArray(v) ? null : (v as Record<string, unknown>));

function latestVersion(bytes: Uint8Array): Version | null {
  const v = parseManifest(bytes)?.version;
  return typeof v === "string" ? parseVersion(v) : null;
}

/** 쓸 수 있는 맥 항목(서명 문자열 + 해석되는 url). 앱 플러그인은 항목 하나만 틀려도 매니페스트 전체를 버리므로 합치기 전에 본다 */
function macEntry(manifest: Record<string, unknown> | null): Record<string, unknown> | null {
  const e = asObject(asObject(manifest?.platforms)?.[MAC_PLATFORM]);
  return e !== null && typeof e.signature === "string" && typeof e.url === "string" && URL.canParse(e.url) ? e : null;
}

/** 매니페스트에 쓸 수 있는 맥 항목이 있는가 */
export const hasMac = (latest: Uint8Array): boolean => macEntry(parseManifest(latest)) !== null;

export type MacMerge = { readonly kind: "merged"; readonly body: Uint8Array } | { readonly kind: "other_version" } | { readonly kind: "invalid" };

/** 기본 줄 매니페스트에 맥 줄의 맥 항목을 합친다. 버전 문자열이 똑같을 때만이다. 기본 줄은 해석되는 것이어야 한다(decideUpdate가 update) */
export function mergeMac(main: Uint8Array, mac: Uint8Array): MacMerge {
  const m = parseManifest(mac);
  if (m === null || typeof m.version !== "string" || parseVersion(m.version) === null) return { kind: "invalid" };
  const base = parseManifest(main);
  if (base === null || base.version !== m.version) return { kind: "other_version" };
  const entry = macEntry(m);
  if (entry === null) return { kind: "invalid" };
  const platforms = { ...asObject(base.platforms), [MAC_PLATFORM]: entry };
  return { kind: "merged", body: new TextEncoder().encode(JSON.stringify({ ...base, platforms })) };
}

/** `/releases/`·`/releases-mac/` 아래 https url의 출처만 origin으로. 해석 못 하거나 그 밖 경로면 null(건드리지 않는다) */
function withOrigin(url: unknown, origin: string): string | null {
  if (typeof url !== "string") return null;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.origin === origin || !/^\/releases(?:-mac)?\//.test(u.pathname)) return null;
  return origin + u.pathname + u.search + u.hash;
}

// platforms[*].url 출처 정렬. 바꿀 것이 없으면 null(원본 바이트를 그대로 쓴다). latestVersion이 객체임을 이미 확인했다
function alignOrigin(latest: Uint8Array, origin: string): Uint8Array | null {
  const json = JSON.parse(new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(latest)) as Record<string, unknown>;
  const platforms = json.platforms;
  if (platforms === null || typeof platforms !== "object" || Array.isArray(platforms)) return null;
  let changed = false;
  for (const entry of Object.values(platforms as Record<string, unknown>)) {
    if (entry === null || typeof entry !== "object" || Array.isArray(entry)) continue;
    const next = withOrigin((entry as Record<string, unknown>).url, origin);
    if (next !== null) {
      (entry as Record<string, unknown>).url = next;
      changed = true;
    }
  }
  return changed ? new TextEncoder().encode(JSON.stringify(json)) : null;
}

export function decideUpdate(latest: Uint8Array | null, current: Version, origin: string): UpdateDecision {
  if (latest === null) return NONE;
  const v = latestVersion(latest);
  if (v === null) return INVALID;
  if (compareVersions(v, current) <= 0) return NONE;
  return { kind: "update", body: alignOrigin(latest, origin) ?? latest };
}

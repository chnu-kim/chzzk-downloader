// 앱 화면 그림의 picture(ADR-0040, docs/design/system/web.md §10). 그림마다 라이트·다크 WebP 두 벌이 있고(파일 픽셀 = CSS × 2),
// 다크는 prefers-color-scheme source, 휴대폰 판(잘라 낸 그림)은 max-width 599px source로 고른다. JS·CSS url() 없음(CSP img-src 'self').
// 틀·캡션(figure.shot·figcaption)은 부르는 쪽이 감싼다. alt는 부르는 쪽이 문구 원천(copy.ts 키 또는 마크다운 원천)에서 넘긴다.
import { html, type SafeHtml } from "../core/html";
import { type AssetName, assetPath, type ShotFile, type ShotName } from "./assets";

export type { ShotName };

/** 그림 이름 → CSS 크기(scripts/design/worker-gen.mjs SHOTS와 같은 표, assets.test가 맞춘다) */
export const SHOT_SIZE: Readonly<Record<ShotName, { readonly w: number; readonly h: number }>> = {
  "shot-jobs-wide": { w: 960, h: 700 },
  "shot-jobs-narrow": { w: 400, h: 500 },
  "shot-range": { w: 680, h: 560 },
  "shot-settings": { w: 680, h: 520 },
};

/** 휴대폰 판으로 바꾸는 폭(site.css의 분기점 하나와 같다, ADR-0037) */
const NARROW = "(max-width: 599px)";
const DARK = "(prefers-color-scheme: dark)";

const file = (name: ShotName, scheme: "light" | "dark"): ShotFile => `${name}-${scheme}.webp`;

/** 마크다운 그림 이름(라이트 판 파일)이 앱 화면 그림이면 그 이름. 아니면 null */
export function shotOf(name: AssetName): ShotName | null {
  const m = /^(.+)-light\.webp$/.exec(name);
  const stem = m?.[1];
  return stem !== undefined && Object.hasOwn(SHOT_SIZE, stem) ? (stem as ShotName) : null;
}

export interface ShotOptions {
  /** 대체 글. 그림이 보여 주는 것 한 문장(빈 문자열은 장식 그림) */
  readonly alt: string;
  /** 히어로(첫 화면) 그림이면 false: 늦게 싣지 않는다 */
  readonly lazy: boolean;
  /** 599px 이하에서 쓸 잘라 낸 판(같은 alt가 맞는 범위만 담은 그림) */
  readonly narrow?: ShotName;
}

/**
 * `<picture>`: [휴대폰 다크, 휴대폰 라이트,] 다크 source + 라이트 img. source 순서가 우선순위다(위가 먼저).
 * source에도 width·height를 적어 비율이 다른 휴대폰 판으로 바뀌어도 자리가 밀리지 않는다.
 */
export function shotPicture(name: ShotName, opts: ShotOptions): SafeHtml {
  const { w, h } = SHOT_SIZE[name];
  const narrow =
    opts.narrow === undefined
      ? ""
      : html`<source media="${NARROW} and ${DARK}" srcset="${assetPath(file(opts.narrow, "dark"))}" width="${SHOT_SIZE[opts.narrow].w}" height="${SHOT_SIZE[opts.narrow].h}"><source media="${NARROW}" srcset="${assetPath(file(opts.narrow, "light"))}" width="${SHOT_SIZE[opts.narrow].w}" height="${SHOT_SIZE[opts.narrow].h}">`;
  const img = opts.lazy
    ? html`<img src="${assetPath(file(name, "light"))}" alt="${opts.alt}" width="${w}" height="${h}" loading="lazy">`
    : html`<img src="${assetPath(file(name, "light"))}" alt="${opts.alt}" width="${w}" height="${h}">`;
  return html`<picture>${narrow}<source media="${DARK}" srcset="${assetPath(file(name, "dark"))}" width="${w}" height="${h}">${img}</picture>`;
}

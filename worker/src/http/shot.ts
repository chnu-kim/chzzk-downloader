// 앱 화면 그림의 picture(ADR-0040, docs/design/system/web.md §10). 그림마다 라이트·다크 WebP 두 벌이 있고(파일 픽셀 = CSS × 2.5, 사이트 개편 5회차),
// 다크는 prefers-color-scheme source, 휴대폰 판(잘라 낸 그림)은 max-width 599px source로 고른다. JS·CSS url() 없음(CSP img-src 'self').
// 틀·캡션(figure.shot·figcaption)은 shotFigure가 만든다(넓은 판 링크가 캡션 끝에 들어간다). alt·캡션은 부르는 쪽이 문구 원천(copy.ts 키 또는 마크다운 원천)에서 넘긴다.
import { html, type SafeHtml } from "../core/html";
import { type AssetName, assetPath, type NarrowShotName, type ShotFile, type ShotName, type WideShotName } from "./assets";
import { COPY } from "./copy";

export type { ShotName, WideShotName };

/** 그림 이름 → CSS 크기(scripts/design/worker-gen.mjs SHOTS와 같은 표, assets.test가 맞춘다) */
export const SHOT_SIZE: Readonly<Record<ShotName, { readonly w: number; readonly h: number }>> = {
  "shot-jobs-wide": { w: 960, h: 700 },
  "shot-jobs-narrow": { w: 300, h: 634 },
  "shot-range": { w: 720, h: 560 },
  "shot-range-narrow": { w: 300, h: 388 },
  "shot-settings": { w: 720, h: 516 },
  "shot-settings-narrow": { w: 300, h: 368 },
};

/**
 * 넓은 판 → 휴대폰 판(사이트 개편 K3). 모든 앱 화면 그림은 599px 이하에서 300 폭 판으로 바뀐다. 휴대폰 판은 앱 최소 폭(720) 창의
 * 왼쪽 300을 그대로 잘라 낸 그림이다(앱에 없는 배치를 찍지 않는다, 3회차). 넓은 판과 같은 장면이다(4회차):
 * 720·960 판을 휴대폰 본문 폭(약 280~350)으로 줄이면 그림 속 글자가 5~7px이 되어 읽을 수 없다. 400 폭 판도 320px 화면(본문 280)에서는
 * 앱 보조 글자(12)가 8px대로 줄었다(2회차). 300 폭이면 320px에서 0.93배(보조 글자 11px 이상), 그보다 넓은 화면에서는 원래 크기 그대로다
 * 휴대폰 판은 본문 폭을 채운다(4회차: 300에 멈춰 오른쪽이 비던 것). 오른쪽은 카드 안에서 잘리므로 끝을 흐리게 지워 잘린 그림임을 보이고
 * (site.css .shot-narrow), 대체 글은 휴대폰 판에 보이는 것만 따로 말한다(SHOT_NARROW_COPY). 잘린 쪽의 단추까지 보려는 사람을 위해
 * 캡션 끝에 넓은 판 파일로 가는 링크를 둔다(그림과 캡션 사이에 끼지 않는다, 5회차). 링크는 라이트·다크 두 벌이고 CSS가 보던 색 판 하나만 보인다(JS 0)
 */
export const NARROW_OF: Readonly<Record<WideShotName, NarrowShotName>> = {
  "shot-jobs-wide": "shot-jobs-narrow",
  "shot-range": "shot-range-narrow",
  "shot-settings": "shot-settings-narrow",
};

/** 휴대폰 판으로 바꾸는 폭(site.css의 분기점 하나와 같다, ADR-0037) */
const NARROW = "(max-width: 599px)";
const DARK = "(prefers-color-scheme: dark)";

const file = (name: ShotName, scheme: "light" | "dark"): ShotFile => `${name}-${scheme}.webp`;

/** 마크다운 그림 이름(라이트 판 파일)이 앱 화면 그림(넓은 판)이면 그 이름. 아니면 null. 휴대폰 판은 넓은 판에 딸려 나온다 */
export function shotOf(name: AssetName): WideShotName | null {
  const m = /^(.+)-light\.webp$/.exec(name);
  const stem = m?.[1];
  return stem !== undefined && Object.hasOwn(NARROW_OF, stem) ? (stem as WideShotName) : null;
}

/** 휴대폰 판의 대체 글과 넓은 판 링크 이름(문구 원천 copy.ts shotNarrow). 링크 이름은 캡션의 명사와 같고 그림마다 달라 한 페이지에서 겹치지 않는다 */
const SHOT_NARROW_COPY: Readonly<Record<NarrowShotName, { readonly a11y: string; readonly label: string }>> = {
  "shot-jobs-narrow": COPY.shotNarrow.jobs,
  "shot-range-narrow": COPY.shotNarrow.range,
  "shot-settings-narrow": COPY.shotNarrow.settings,
};

export interface ShotOptions {
  /** 대체 글. 그림이 보여 주는 것 한 문장(빈 문자열은 장식 그림) */
  readonly alt: string;
  /** 히어로(첫 화면) 그림이면 false: 늦게 싣지 않고 먼저 받는다(fetchpriority="high", LCP 후보) */
  readonly lazy: boolean;
}

/**
 * 넓은 판 `<picture class="shot-wide">` + 휴대폰 판 `<picture class="shot-narrow">`. 두 picture의 source는 같아
 * 어느 폭에서나 같은 파일을 고르므로 한 번만 받는다. CSS가 폭에 따라 하나만 보이고(display: none은 접근성 트리에서도 빠진다)
 * 그래서 폭마다 그 그림에 맞는 대체 글이 하나만 읽힌다(narrow-shot-alt-mismatch).
 * source 순서가 우선순위다(휴대폰 다크 → 휴대폰 라이트 → 다크 → 라이트 img). source에도 width·height를 적어 자리가 밀리지 않는다.
 */
export function shotPicture(name: WideShotName, opts: ShotOptions): SafeHtml {
  const { w, h } = SHOT_SIZE[name];
  const n = NARROW_OF[name];
  const ns = SHOT_SIZE[n];
  const nc = SHOT_NARROW_COPY[n];
  const sources = html`<source media="${NARROW} and ${DARK}" srcset="${assetPath(file(n, "dark"))}" width="${ns.w}" height="${ns.h}"><source media="${NARROW}" srcset="${assetPath(file(n, "light"))}" width="${ns.w}" height="${ns.h}"><source media="${DARK}" srcset="${assetPath(file(name, "dark"))}" width="${w}" height="${h}">`;
  const src = assetPath(file(name, "light"));
  const img = (alt: string): SafeHtml =>
    opts.lazy
      ? html`<img src="${src}" alt="${alt}" width="${w}" height="${h}" loading="lazy">`
      : html`<img src="${src}" alt="${alt}" width="${w}" height="${h}" fetchpriority="high">`;
  return html`<picture class="shot-wide">${sources}${img(opts.alt)}</picture><picture class="shot-narrow">${sources}${img(nc.a11y)}</picture>`;
}

/** 넓은 판 파일로 가는 링크 둘(라이트·다크). 휴대폰 폭에서만, 보던 색 판 하나만 보인다(site.css .shot-full-light·.shot-full-dark) */
export function shotFullLinks(name: WideShotName): SafeHtml {
  const label = SHOT_NARROW_COPY[NARROW_OF[name]].label;
  return html`<a class="shot-full shot-full-light" href="${assetPath(file(name, "light"))}">${label}</a><a class="shot-full shot-full-dark" href="${assetPath(file(name, "dark"))}">${label}</a>`;
}

/** figure.shot = 그림 두 판 + 캡션(끝에 넓은 판 링크). 히어로는 shot-hero 틀(그림자)과 즉시 읽기 */
export function shotFigure(name: WideShotName, o: { readonly alt: string; readonly caption: SafeHtml | string; readonly hero?: boolean }): SafeHtml {
  const hero = o.hero === true;
  return html`<figure class="shot${hero ? " shot-hero" : ""}">${shotPicture(name, { alt: o.alt, lazy: !hero })}<figcaption>${o.caption}${shotFullLinks(name)}</figcaption></figure>`;
}

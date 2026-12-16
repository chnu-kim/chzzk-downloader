// 앱 화면 그림의 figure(ADR-0040, docs/design/system/web.md §10). 그림마다 라이트·다크 WebP 두 벌이 있고(파일 픽셀 = CSS × 2.5),
// 다크는 prefers-color-scheme source로 고른다. JS·CSS url() 없음(CSP img-src 'self').
//
// 그림은 어느 폭에서도 원래 크기(1배) 아래로 줄지 않는다(사이트 개편 6회차, desktop-figure-text-too-small·phone-figure-crop-*):
// 앱 글자는 12px 이상이고(worker/scripts/app-shots.spec.ts MIN_TEXT_PX가 찍을 때 잰다) 그림이 1배 이상이면 화면에서도 12px 이상이다.
// 본문 열이 그림보다 좁으면(휴대폰·200% 확대·960 근처 문서 셸) 그림 틀(.shot-scroll)이 가로로 스크롤한다. 틀은 키보드로 스크롤할 수 있게
// tabindex="0"이고 이름은 캡션(role="region" + aria-labelledby, web.md §8 가로 스크롤 규칙)이다. 예전 휴대폰 판(창 왼쪽 300만 잘라 낸 판)은
// 본문이 가리키는 오른쪽 단추와 글자를 잘라 내서 지웠다. 이제 휴대폰도 넓은 화면과 같은 그림·같은 대체 글이다.
// alt·캡션은 부르는 쪽이 문구 원천(copy.ts 키 또는 마크다운 원천)에서 넘긴다.
import { html, type SafeHtml } from "../core/html";
import { type AssetName, assetPath, type FigureShotName, type ShotFile, type ShotName } from "./assets";
import { COPY } from "./copy";

export type { FigureShotName, ShotName };

/** 그림 이름 → CSS 크기(scripts/design/worker-gen.mjs SHOTS와 같은 표, assets.test가 맞춘다) */
export const SHOT_SIZE: Readonly<Record<ShotName, { readonly w: number; readonly h: number }>> = {
  "shot-jobs-wide": { w: 960, h: 700 },
  "shot-jobs": { w: 704, h: 678 },
  "shot-range": { w: 704, h: 560 },
  "shot-settings": { w: 704, h: 516 },
  "shot-login": { w: 704, h: 412 },
  "shot-account": { w: 704, h: 120 },
};

/**
 * 히어로 넓은 판: 1200 이상(히어로 틀 안쪽 1120)에서만 앱 기본 창(960)으로 찍은 판을 쓴다. 그보다 좁으면 앱 최소 창(720)으로 찍은
 * 같은 장면을 쓴다(1199 이하의 틀 안쪽은 536~1135라 960 판이면 1배 아래로 줄거나 스크롤이 길다). 문서 그림은 넓은 판을 쓰지 않는다
 */
export const HERO_WIDE_OF: Readonly<Partial<Record<FigureShotName, ShotName>>> = {
  "shot-jobs": "shot-jobs-wide",
};

/** 히어로 넓은 판으로 바꾸는 폭(site.css 문서 셸의 둘째 분기점과 같은 값, ADR-0037) */
const WIDE = "(min-width: 1200px)";
const DARK = "(prefers-color-scheme: dark)";

const file = (name: ShotName, scheme: "light" | "dark"): ShotFile => `${name}-${scheme}.webp`;

/** 마크다운 그림 이름(라이트 판 파일)이 앱 화면 그림이면 그 이름. 아니면 null. 히어로 넓은 판은 문서에 쓰지 않는다 */
export function shotOf(name: AssetName): FigureShotName | null {
  const m = /^(.+)-light\.webp$/.exec(name);
  const stem = m?.[1];
  return stem !== undefined && stem !== "shot-jobs-wide" && Object.hasOwn(SHOT_SIZE, stem) ? (stem as FigureShotName) : null;
}

export interface ShotOptions {
  /** 대체 글. 그림이 보여 주는 것 한 문장(빈 문자열은 장식 그림) */
  readonly alt: string;
  /** 히어로(첫 화면) 그림이면 false: 늦게 싣지 않고 먼저 받는다(fetchpriority="high", LCP 후보). 히어로는 1200 이상에서 넓은 판을 쓴다 */
  readonly lazy: boolean;
}

/**
 * `<picture>`: (히어로면 넓은 다크 → 넓은 라이트 →) 다크 source → 라이트 img. source에도 width·height를 적어 자리가 밀리지 않고,
 * 고른 판의 width가 그림의 1배 폭이 된다(site.css가 img 폭을 정하지 않고 min-width: 100%만 준다).
 */
export function shotPicture(name: FigureShotName, opts: ShotOptions): SafeHtml {
  const { w, h } = SHOT_SIZE[name];
  const wide = opts.lazy ? undefined : HERO_WIDE_OF[name];
  const dark = html`<source media="${DARK}" srcset="${assetPath(file(name, "dark"))}" width="${w}" height="${h}">`;
  let sources = dark;
  if (wide !== undefined) {
    const ws = SHOT_SIZE[wide];
    sources = html`<source media="${WIDE} and ${DARK}" srcset="${assetPath(file(wide, "dark"))}" width="${ws.w}" height="${ws.h}"><source media="${WIDE}" srcset="${assetPath(file(wide, "light"))}" width="${ws.w}" height="${ws.h}">${dark}`;
  }
  const src = assetPath(file(name, "light"));
  const img = opts.lazy
    ? html`<img src="${src}" alt="${opts.alt}" width="${w}" height="${h}" loading="lazy">`
    : html`<img src="${src}" alt="${opts.alt}" width="${w}" height="${h}" fetchpriority="high">`;
  return html`<picture>${sources}${img}</picture>`;
}

/**
 * figure.shot = 스크롤 틀(.shot-scroll, 키보드 스크롤·이름은 캡션) 안의 picture + 캡션(끝에 휴대폰 안내 한 줄).
 * 캡션 id는 그림 이름에서 만든다(한 페이지에 같은 그림을 두 번 쓰지 않는다, docs.test·landing.test가 id 중복을 본다).
 * 히어로는 shot-hero 틀(그림자)과 즉시 읽기
 */
export function shotFigure(name: FigureShotName, o: { readonly alt: string; readonly caption: SafeHtml | string; readonly hero?: boolean }): SafeHtml {
  const hero = o.hero === true;
  const id = `cap-${name}`;
  return html`<figure class="shot${hero ? " shot-hero" : ""}"><div class="shot-scroll" tabindex="0" role="region" aria-labelledby="${id}">${shotPicture(name, { alt: o.alt, lazy: !hero })}</div><figcaption id="${id}">${o.caption}<span class="shot-hint">${COPY.shotHint}</span></figcaption></figure>`;
}

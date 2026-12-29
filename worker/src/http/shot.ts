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
import { type AssetName, assetPath, type FigureShotName, type NarrowName, type ShotFile, type ShotName } from "./assets";
import { COPY } from "./copy";

export type { FigureShotName, ShotName };

/** 휴대폰 판을 고르는 조건. site.css의 분기 599와 같다 */
const PHONE = "(max-width: 599px)";
const NARROW: ReadonlySet<string> = new Set<NarrowName>(["shot-login", "shot-quality", "shot-range-card", "shot-editors"]);
const hasNarrow = (n: FigureShotName): n is NarrowName => NARROW.has(n);

/** 그림 이름 → CSS 크기(scripts/design/worker-gen.mjs SHOTS와 같은 표, assets.test가 맞춘다) */
export const SHOT_SIZE: Readonly<Record<ShotName, { readonly w: number; readonly h: number }>> = {
  "shot-home": { w: 704, h: 520 },
  "shot-quality": { w: 704, h: 584 },
  "shot-range": { w: 704, h: 584 },
  "shot-jobs": { w: 704, h: 520 },
  "shot-settings": { w: 704, h: 1000 },
  "shot-login": { w: 704, h: 424 },
  "shot-account": { w: 704, h: 204 },
  "shot-range-card": { w: 412, h: 258 },
  "shot-jobs-active": { w: 412, h: 258 },
  "shot-editors": { w: 552, h: 158 },
  "shot-login-narrow": { w: 316, h: 504 },
  "shot-quality-narrow": { w: 316, h: 566 },
  "shot-range-card-narrow": { w: 300, h: 190 },
  "shot-editors-narrow": { w: 300, h: 190 },
};

const DARK = "(prefers-color-scheme: dark)";

const file = (name: ShotName, scheme: "light" | "dark"): ShotFile => `${name}-${scheme}.webp`;

/** 마크다운 그림 이름(라이트 판 파일)이 앱 화면 그림이면 그 이름. 아니면 null */
export function shotOf(name: AssetName): FigureShotName | null {
  const m = /^(.+)-light\.webp$/.exec(name);
  const stem = m?.[1];
  return stem !== undefined && !stem.endsWith("-narrow") && Object.hasOwn(SHOT_SIZE, stem) ? (stem as FigureShotName) : null;
}

export interface ShotOptions {
  /** 대체 글. 그림이 보여 주는 것 한 문장(빈 문자열은 장식 그림) */
  readonly alt: string;
  /** 히어로(첫 화면) 그림이면 false: 늦게 싣지 않고 먼저 받는다(fetchpriority="high", LCP 후보) */
  readonly lazy: boolean;
}

/**
 * `<picture>`: (휴대폰 판이 있으면 휴대폰 다크·라이트 source →) 다크 source → 라이트 img. source에도 width·height를 적어 자리가 밀리지 않고, 고른 판의 width가 그림의 1배 폭이 된다
 * (site.css가 문서 그림의 img 폭을 정하지 않는다. 랜딩 히어로만 바탕판 안에서 폭을 정한다).
 */
export function shotPicture(name: FigureShotName, opts: ShotOptions): SafeHtml {
  const { w, h } = SHOT_SIZE[name];
  const phone = (n: ShotName): SafeHtml => {
    const s = SHOT_SIZE[n];
    const one = (media: string, scheme: "light" | "dark"): SafeHtml => html`<source media="${media}" srcset="${assetPath(file(n, scheme))}" width="${s.w}" height="${s.h}">`;
    return html`${one(`${PHONE} and ${DARK}`, "dark")}${one(PHONE, "light")}`;
  };
  const sources = html`${hasNarrow(name) ? phone(`${name}-narrow`) : ""}<source media="${DARK}" srcset="${assetPath(file(name, "dark"))}" width="${w}" height="${h}">`;
  const src = assetPath(file(name, "light"));
  const img = opts.lazy
    ? html`<img src="${src}" alt="${opts.alt}" width="${w}" height="${h}" loading="lazy">`
    : html`<img src="${src}" alt="${opts.alt}" width="${w}" height="${h}" fetchpriority="high">`;
  return html`<picture>${sources}${img}</picture>`;
}

/**
 * figure.shot = 스크롤 틀(.shot-scroll, 키보드 스크롤·이름은 캡션) 안의 picture + 캡션(끝에 휴대폰 안내 한 줄).
 * 캡션 id는 그림 이름에서 만든다(한 페이지에 같은 그림을 두 번 쓰지 않는다, docs.test·landing.test가 id 중복을 본다).
 * 틀(frame, 랜딩만, 2026-12-17 시안 E2·E3):
 * - stage: 히어로. 브랜드 파랑 바탕판 위에 창 테두리(.win, 장식 창 단추 줄)를 두른 앱 창. 즉시 읽기(LCP 후보)
 * - soft: 기능 줄. 옅은 바탕판 위 부분 잘라 보기 그림
 * 문서 그림은 틀 없이 테두리만이다
 */
export type ShotFrame = "stage" | "soft";

/** 본문이 누르라는 단추가 오른쪽에 있는 문서 그림(계정 메뉴, [초대 주소 만들기]). 좁은 화면에서 오른쪽부터 보인다 */
const END_FIRST: ReadonlySet<FigureShotName> = new Set(["shot-account", "shot-editors"]);
/** 폭 412와 552 그림. 휴대폰 판보다 넓은 화면(600 이상)의 본문 열에는 늘 통째로 들어가 ‘옆으로 밀면’ 안내가 필요 없다(site.css .shot-small) */
const SMALL: ReadonlySet<FigureShotName> = new Set(["shot-range-card", "shot-editors"]);

export function shotFigure(name: FigureShotName, o: { readonly alt: string; readonly caption: SafeHtml | string; readonly frame?: ShotFrame }): SafeHtml {
  const stage = o.frame === "stage";
  const id = `cap-${name}`;
  const pic = shotPicture(name, { alt: o.alt, lazy: !stage });
  // 문서 그림은 가로 스크롤 틀(키보드로 밀 수 있게 tabindex, 이름은 캡션). 바탕판 그림은 일부러 잘라 보이는 장식 구도라 스크롤하지 않는다(내용은 대체 글)
  const scroll = html`<div class="shot-scroll" tabindex="0" role="region" aria-labelledby="${id}">${pic}</div>`;
  const clip = html`<div class="shot-clip">${pic}</div>`;
  const body = o.frame === undefined ? scroll : stage ? html`<div class="stage"><div class="win">${clip}</div></div>` : clip;
  const fit = o.frame === undefined ? `${SMALL.has(name) ? " shot-small" : ""}${hasNarrow(name) ? " shot-phone" : ""}` : "";
  const hint = o.frame === undefined ? html`<span class="shot-hint">${COPY.shotHint}</span>` : "";
  return html`<figure class="shot${o.frame === undefined ? `${END_FIRST.has(name) ? " shot-end" : ""}${fit}` : ` shot-${o.frame}`}">${body}<figcaption id="${id}">${o.caption}${hint}</figcaption></figure>`;
}

/**
 * 문서의 짧은 영상(소리 없음, ADR-0801). 저절로 재생하지 않는다(WCAG 2.2.2): 브라우저의 재생 단추를 쓴다. 스크립트 0개.
 * 다크 판과 휴대폰 판(flow-narrow, 316×620)은 source media로 고른다. video는 source의 크기 속성을 읽지 않아 휴대폰 폭은 site.css(.shot-phone video)가 정한다. #t=0.001은 iOS Safari가 재생 전에 첫 장면을 그리게 한다. 폭은 그림과 같은 원래 크기다
 */
export function clipFigure(o: { readonly alt: string; readonly caption: SafeHtml | string; readonly w: number; readonly h: number }): SafeHtml {
  const id = "cap-flow";
  const dark = `${assetPath("flow-dark.mp4")}#t=0.001`;
  const light = `${assetPath("flow-light.mp4")}#t=0.001`;
  const phone = html`<source media="${PHONE} and ${DARK}" src="${`${assetPath("flow-narrow-dark.mp4")}#t=0.001`}" type="video/mp4"><source media="${PHONE}" src="${`${assetPath("flow-narrow-light.mp4")}#t=0.001`}" type="video/mp4">`;
  return html`<figure class="shot shot-phone"><div class="shot-scroll" tabindex="0" role="region" aria-labelledby="${id}"><video controls muted playsinline preload="metadata" width="${o.w}" height="${o.h}" aria-label="${o.alt}">${phone}<source media="${DARK}" src="${dark}" type="video/mp4"><source src="${light}" type="video/mp4"></video></div><figcaption id="${id}">${o.caption}<span class="shot-hint">${COPY.shotHint}</span></figcaption></figure>`;
}

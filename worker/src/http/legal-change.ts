// 예정된 정책 변경 안내(사이트 개편 5회차 legal-change-notice-channel-inadequate). 약관 제4조 ②·처리방침 제16조는 바뀐 점을 시행일 전부터
// 게시하고 "웹사이트 첫 화면의 공지로" 알린다고 약속한다. R2 운영 공지(service/notice.json)는 72시간이면 저절로 사라지고 80자 평문·링크 금지라
// 그 약속을 지킬 수 없다. 그래서 정책 원천(site/legal/*.md)의 시행일이 아직 오지 않았으면 코드가 안내를 그린다: 홈 맨 위 띠와 그 정책 페이지 머리.
// 시행일이 지나면 저절로 사라진다(사람이 다시 올릴 일이 없다). R2를 읽지 않는다
import { html, type SafeHtml } from "../core/html";
import { COPY } from "./copy";
import { formatDate } from "./format";
import { LEGAL } from "./legal.generated";
import type { MdPage } from "./markup";
import { notice } from "./ui";

/** 바뀐 점 절의 id(docs-view LEGAL_HISTORY_ID와 같다) */
const HISTORY_ID = "history";

/** 시행일(YYYY-MM-DD)의 한국 시간 0시(ms) */
export const startOf = (iso: string): number => Date.parse(`${iso}T00:00:00+09:00`);

/** 아직 시행되지 않은 정책(now는 ctx.now). 시행일이 없거나 읽을 수 없으면 뺀다 */
export function pendingLegal(now: number, pages: readonly MdPage[] = LEGAL): readonly MdPage[] {
  return pages.filter((p) => p.effective !== null && Number.isFinite(startOf(p.effective)) && now < startOf(p.effective));
}

/** 링크 글자는 한 덩어리로 줄을 바꾼다(‘바뀐 / 점’처럼 끝 낱말만 다음 줄로 가지 않게, 가장 긴 것도 13자라 320 화면에 들어간다) */
/** 안내 한 줄: "{날짜}부터 {정책} 내용이 바뀝니다. [{정책} 바뀐 점]" */
function line(p: MdPage): SafeHtml {
  const [y, mo, d] = (p.effective ?? "").split("-").map(Number);
  const date = formatDate({ y: y ?? 0, mo: mo ?? 0, d: d ?? 0, h: 0, mi: 0 });
  return html`<p>${COPY.legalChange.body(p.title, date)} <a href="/${p.slug}#${HISTORY_ID}">${COPY.legalChange.link(p.title).replaceAll(" ", "\u00a0")}</a></p>`;
}

/** 예정 변경 안내 상자(정보 톤, 고정 문구라 라이브 영역이 아니다). 없으면 빈 문자열 */
export function legalChangeNotice(pages: readonly MdPage[]): SafeHtml | "" {
  if (pages.length === 0) return "";
  return notice({ tone: "info", id: "legal-change", body: html`${pages.map(line)}` });
}

// 지금 시행 중인 이용약관 판과 동의 화면을 켤지(ADR-0802). 원천은 site/legal/terms.md의 메타 줄이고 시각은 요청 시각(now)이다.
// 시행일(한국 시간 0시)이 되면 배포 없이 저절로 켜진다.
import type { TermsGate } from "../store/types";
import { startOf } from "./legal-change";
import { LEGAL } from "./legal.generated";
import type { MdPage } from "./markup";

export interface TermsState {
  /** 지금 시행 중인 판의 시행일 YYYY-MM-DD */
  readonly version: string;
  /** null이면 동의 화면이 꺼져 있다 */
  readonly gate: TermsGate | null;
  /** 바뀐 요지. 마지막 동의 판이 시행 중일 때만(예고 중인 판의 요지를 지금 것으로 보이지 않는다) */
  readonly change: string | null;
}

export function termsState(now: number, page: MdPage | undefined = LEGAL.find((d) => d.slug === "terms")): TermsState {
  if (page === undefined || page.effective === null) throw new Error("이용약관 시행일이 없다");
  const t = page.terms;
  const version = t === undefined || startOf(page.effective) <= now ? page.effective : t.previous;
  const required = t?.consent.findLast((d) => startOf(d) <= now) ?? null;
  return { version, gate: required === null ? null : { version, required }, change: t !== undefined && required === t.consent.at(-1) ? t.change : null };
}

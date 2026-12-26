// 문제 해결 주제의 묶음과 순서. 문서 첫 화면의 카드와 /help의 차례가 같이 쓴다
import { COPY } from "./copy";
import { HELP } from "./help.generated";
import type { HelpTopic } from "./markup";

/**
 * /help 차례 묶음(spec-ia S7·spec-design S7: 증상 묶음 다섯). 배열 순서가 차례와 절의 화면 순서다.
 * help/ids.json은 앱 HelpId와 같은 닫힌 집합만 정하고(순서는 Rust 테스트가 보지 않는다) 화면 순서는 여기서 정한다.
 * 모든 주제는 정확히 한 묶음에 있어야 한다(reading.test). 묶음에 없는 주제가 생겨도 사라지지 않게 more 끝에 붙인다.
 */
/** 묶음 이름. 로그인·받기는 랜딩 단계 제목과 같은 값이라 그 키를 쓴다(DC11: 같은 값의 키를 둘 두지 않는다) */
export const HELP_GROUP_LABELS = {
  install: COPY.helpGroups.install,
  login: COPY.landing.steps.login.title,
  download: COPY.landing.steps.get.title,
  more: COPY.helpGroups.more,
  report: COPY.helpGroups.report,
} as const;
export type HelpGroupKey = keyof typeof HELP_GROUP_LABELS;

export const HELP_GROUPS: readonly { readonly key: HelpGroupKey; readonly ids: readonly string[] }[] = [
  { key: "install", ids: ["install-windows", "install-mac", "windows-old-app", "engine"] }, // engine: 웹 구성요소 업데이트(UI 개편 DC-66)
  { key: "login", ids: ["login-browser", "login-denied"] },
  { key: "download", ids: ["cookie", "disk-full", "encrypted", "shortcuts"] },
  { key: "more", ids: ["editors", "delegated-live", "cli"] },
  { key: "report", ids: ["report"] },
];

/** 그래도 안 되면 절(문제 보고). 다른 절의 끝 링크가 이 id를 가리킨다 */
export const HELP_REPORT_ID = "report";

/** 묶음 → 주제(생성 데이터에 있는 것만). 어느 묶음에도 없는 주제는 more 묶음 끝에 붙인다 */
export function helpGroups(): readonly { readonly key: HelpGroupKey; readonly topics: readonly HelpTopic[] }[] {
  const grouped = new Set(HELP_GROUPS.flatMap((g) => g.ids));
  const stray = HELP.filter((t) => !grouped.has(t.id));
  return HELP_GROUPS.map((g) => ({
    key: g.key,
    topics: [...g.ids.flatMap((id) => HELP.filter((t) => t.id === id)), ...(g.key === "more" ? stray : [])],
  })).filter((g) => g.topics.length > 0);
}

# 0060 고정 줄 예산: 머리 + 주소 줄 + 바닥 줄 합이 창 높이 절반을 넘으면 둘 다 풀고, 45% 이하에서 다시 고정

상태: 채택(잠정)   날짜: 2026-12-18   관련: D24, D35, ADR-0702, foundations.md §8·§14, patterns.md §14.1

## 맥락
카드가 열린 화면에서 위 주소 줄과 아래 카드 바닥 줄은 늘 고정(sticky)이었다. 720×520에서 [받기]가 막힌 이유는 본문 Notice라 고정 바닥 줄 아래로 숨었고(DF-07), 주소 줄 아래로 내용이 반쯤 잘려 지나갔으며(DF-31), 320×231에서는 고정 줄이 높이를 다 먹었다(DF-X02). UI 개편 DC-34(AD-12).
## 결정
- 고정 줄 합(툴바 + 주소 줄 + 카드 바닥 줄, 늘 "고정 상태라면의 높이") > 창 높이 × **0.50**이면 둘 다 고정을 풀고, × **0.45** 이하로 돌아와야 다시 고정한다(이력, `stickyBars.ts` `nextSticky`). 판정은 뿌리 `data-sticky="off"`로 CSS에 건넨다. 좁은 레이아웃(폭 600 미만·아주 크게)은 ADR-0702 그대로 늘 풀림.
- 주소 줄 아래 경계선은 주소 줄이 붙어 있고 내용이 그 밑으로 들어갔을 때만(`data-under`, 선 자리는 늘 있어 높이 불변).
- 카드를 열면 고정 상태에서는 카드 위변을 주소 줄 바로 밑(카드 자리 위 여백만큼)에 맞추고, 풀린 상태는 스크롤 0.
- [받기]가 이유 있는 비활성이면 바닥 줄 시작 쪽에 이유 한 줄(`#card-footer-reason`, 요소 ≤ 1). 막힌 바닥 줄 단추는 모두 그 id를 `aria-describedby`로 가진다. 본문 이유 Notice는 그대로 둔다.
- 카드가 열린 `.main`의 포커스 바닥 여백은 잰 바닥 줄 높이(풀리면 0)를 CSS 값(토스트 자리) 위에 더한다.
## 근거
| 주장 | 등급 | 출처 | 표본·날짜 |
|---|---|---|---|
| 고정 줄이 포커스·내용을 가리면 2.4.11 실패 | E0 | WCAG 2.2 2.4.11 | 2026-12-17 |
| 결함: 720 이유 숨음, 주소 줄 아래 잘림, 320×231 높이 소진 | E1 | 1단계 실물 card-not-own·card-watch·x-card-dup-job | 2026-12-17 |
| 0.50·0.45는 우리 값(경계 1px 왕복에서 깜박임 없음을 E2E로 확인) | E1 | `app/e2e/card.spec.ts` T34.2 | 2026-12-18 |

최고 등급: E1 / 결정 영향: 중간 / 판정: 채택(잠정).
## 결과
- 문서: foundations.md §14 상수 표(`STICKY_RELEASE` 0.50·`STICKY_RESTORE` 0.45), patterns.md §14.1, app.md 구현 중 변경 157.
- 코드: `app/src/lib/stickyBars.ts`, `App.svelte`(`{@attach stickyBars}`), `design/ui.css`(`.urlbar[data-under]`·`:root[data-sticky="off"]`), `ResolveCard.svelte`(바닥 줄 이유·`alignCardTop`), `receive.ts`(`footerReasonText`).
- 검사: vitest `card.test.ts`(`nextSticky` 이력·`footerReasonText`), e2e `card.spec.ts`(T34.2~T34.4), 검증 하네스 `sticky/*`.
### 재검증 조건
창 크기 1px 왕복에서 고정이 깜박이거나, 하네스 `sticky/reason-hidden`·`sticky/cut`이 카드 장면에서 다시 늘면 비율을 다시 잰다.
## 대안과 버린 이유
| 대안 | 버린 이유 |
|---|---|
| 늘 고정(현행) | 낮은 창에서 높이를 다 먹고 이유가 숨는다 |
| 바닥 줄만 풀기 | 주소 줄이 남아 320×231에서 여전히 예산을 넘는다 |
| 이력 없이 한 비율 | 경계에서 창을 1px 바꿀 때마다 배치가 뛴다 |

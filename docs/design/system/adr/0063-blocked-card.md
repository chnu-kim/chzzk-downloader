# 0063 막힌 카드: 게이트 거부는 카드 소유권을 갱신하고, 받기 입력은 숨기지 않고 disabled

상태: 채택(잠정)   날짜: 2026-12-18   관련: D64, D66, D67, ADR-0027, patterns.md 소유권 절

## 맥락
미리보기 게이트가 `notOwnContent`·`ownershipUnknown`으로 거부해도 [받기]·[구간 적용하기]가 켜져 있었다(DF-08). 소유권 Notice는 카드 아래쪽에 있어 1366에서도 스크롤해야 보였다. UI 개편 DC-39(AD-15).
## 결정
- 미리보기 게이트 거부(`notOwnContent`·`ownershipUnknown`)는 카드 소유권 상태를 갱신한다: 소유권 Notice 하나, 미리보기 섹션 0, [받기] `aria-disabled` + 바닥 줄 이유(ADR-0060).
- 편집 화면이 열린 채 거부되면 영상 자리 Notice는 두고 [구간 적용하기]를 `aria-disabled` + 그 Notice를 `aria-describedby`로. [닫기]·Esc는 막지 않는다.
- 소유권으로 막힌 카드의 받기 전용 입력(화질·[변경…]·파일 이름)은 숨기지 않고 네이티브 `disabled`(값 유지, 풀리면 그대로 켜짐, 충돌 검사 생략). `.fields`는 `role=group` + 소유권 Notice 본문을 `aria-describedby`로.
- 소유권 Notice는 메타 줄 바로 아래·입력 위. 막힌 빠른 다시보기의 구간 줄은 꺼진 채 보인다.
## 근거
| 주장 | 등급 | 출처 | 표본·날짜 |
|---|---|---|---|
| 이유 있는 비활성은 이유를 같은 자리에서 읽혀야 한다 | E0 | WCAG 2.2 1.3.1·3.3.2 | 2026-12-17 |
| 결함: 거부인데 받기 켜짐 | E1 | 1단계 실물 x-card-watch-denied | 2026-12-17 |

최고 등급: E0 / 결정 영향: 중간 / 판정: 채택(잠정).
## 결과
- 문서: patterns.md 소유권 절, ADR-0027 보충(게이트 거부의 결과), README D66·D67, app.md 구현 중 변경 157.
- 코드: `ResolveCard.svelte`(`deniedOwnership`·`.ownership`·`.fields`), `WatchPanel.svelte`·`RangeEditor.svelte`(`ondenied`), `OwnershipNotice.svelte`, `receive.ts`(`ownershipBlocks`).
- 검사: vitest `receive.test.ts`(게이트 거부 둘·편집 화면 거부·입력 disabled), e2e `card.spec.ts`(T39.1·T39.4), 하네스 장면 `x-card-rewind-not-own`.
### 재검증 조건
게이트 거부 코드가 늘거나 소유권 판정이 셸로 옮겨 가면 다시 본다.
## 대안과 버린 이유
| 대안 | 버린 이유 |
|---|---|
| 막힌 입력 숨기기 | 풀렸을 때 배치가 뛰고 고른 값이 사라진다 |
| 거부 Notice만 미리보기 자리에 | [받기]가 켜진 채라 같은 거부를 받기에서 다시 만난다 |

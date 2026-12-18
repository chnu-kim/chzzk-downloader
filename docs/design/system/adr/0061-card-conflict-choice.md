# 0061 카드 충돌 선택: 카드 안 라디오, 기본은 아무것도 지우지 않는 쪽, 주 단추는 늘 [받기]

상태: 채택(잠정)   날짜: 2026-12-18   관련: D24, D37, ADR-0051, patterns.md §6.5

## 맥락
같은 작업의 받다 만 `.part`·같은 이름 파일이 있을 때 카드는 회색 안내만 보이거나(DF-10) 주 단추 이름을 바꿔 선택을 대신했다. UI 개편 DC-17(AD-06).
## 결정
- 충돌은 카드 안 라디오로 고른다. 기본은 늘 아무것도 지우지 않는 쪽: 같은 작업의 `.part` = 이어받기, 같은 이름 파일·조건이 다른 `.part` = 번호 붙여 받기(`receive.ts`의 기본 선택 표).
- 같은 작업 `.part`는 info Notice 안 라디오([이어받기]·[처음부터 다시 받기]), 같은 이름 파일은 warning Notice 안 라디오. 덮어쓰기를 고르면 보충 문장(`dialog.overwrite.body`)이 라디오 details 자리에 나온다. 번호 이름이 없으면 막힘 warning.
- 주 단추 이름은 늘 [받기], 바닥 줄은 [취소] 다음 [받기].
- 조건이 다른 `.part`(partialOther)는 warning Notice 안 라디오([번호를 붙여 받기] 기본·[처음부터 다시 받기]). 번호를 붙이면 원 `.part`는 그대로라 같은 이름을 다시 열면 이 알림이 다시 보이고, 처음부터를 고르면 `dialog.overwrite.body`가 details 자리에 나온다. 셸 `check_output`은 이 경우에도 번호 이름을 준다. 같은 이름 파일이 함께 있으면 라디오 없이 안내만(이름은 그쪽 선택이 정한다). 문구는 문구표 부록 D(app.md 구현 중 변경 158, M7 리뷰 D2).
## 근거
| 주장 | 등급 | 출처 | 표본·날짜 |
|---|---|---|---|
| 파괴적 동작은 기본값이 되지 않는다 | E0 | HIG Alerts·Fluent 대화상자 지침 | 2026-12-17 |
| 결함: 삭제 예고가 회색이고 고를 수 없음 | E1 | 1단계 실물 x-card-partial-recording | 2026-12-17 |

최고 등급: E0 / 결정 영향: 중간 / 판정: 채택(잠정).
## 결과
- 문서: patterns.md §6.5, app.md 구현 중 변경 157.
- 코드: `receive/ConflictNotice.svelte`, `receive.ts`(기본 선택 표).
- 검사: vitest `receive.test.ts`(T17.1 기본값·details·바닥 순서·partialOther 번호 이름과 다시 열기), `card.test.ts`, e2e `card.spec.ts`(T17.4), rust `crates/shell/tests/output.rs` `numbered_download_keeps_other_partial_bytes`(T17.2).
### 재검증 조건
UI 개편 DC-26(받기 → 다운로드)이 들어오면 라디오 글자가 문구표 부록 D의 최종 글자(번호 붙이기·처음부터 다시 다운로드)로 바뀐다(키는 그대로).
## 대안과 버린 이유
| 대안 | 버린 이유 |
|---|---|
| 주 단추 이름으로 선택(현행 일부) | 무엇을 지우는지 단추 이름만으로 알 수 없다 |
| 확인 대화상자 | 카드 안 선택 한 번으로 충분하고 층이 하나 더 생긴다 |

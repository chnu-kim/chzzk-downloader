# 0303 작업 목록 키보드: article roving 유지, 탭 정지는 현재 행과 그 행 단추, ↑↓는 행 안 단추에서도 행으로

상태: 채택(잠정)   날짜: 2026-12-18   관련: D70, ADR-0033, platform.md §12.2, patterns.md §8·§14.3

## 맥락
작업 목록은 `ul > li > article` roving이지만 모든 행의 [일시정지]·[⋯]가 탭 순서에 있어, 행 열 개면 Tab이 서른 번을 넘었다. 행 안 단추에 포커스가 있으면 ↑↓가 먹지 않아 행을 옮기려면 행으로 되돌아가야 했다. `listbox`·`grid` 전환은 nested-interactive 위반이나 브라우즈 모드 문제로 ADR-0033이 M26 뒤로 미뤘다. UI 개편 DC-59(AD-19).
## 결정
- 59-1 roving 유지, `listbox`·`grid`·`row`·`gridcell`·`option` 쓰지 않는다. 탭 순서 = 현재 행(`tabindex=0`) + 그 행 안 단추들. 다른 행의 단추·[⋯]는 `tabindex=-1`.
- 59-2 ↑↓·Home·End는 행 자체나 행 안 단추·IconButton·메뉴 트리거에 포커스가 있어도 인접 행(`article`)으로 옮긴다. 펼친 메뉴 안·글 입력칸·IME 조합 중은 처리하지 않는다. 그래서 행 안 메뉴 트리거는 ↑↓로 열리지 않는다(Enter·Space만, `Menu` `arrowOpens={false}`).
- 59-3 Space·Enter·Delete·Backspace는 행 자체일 때만. ←·→는 행·행 안 단추 모두 무동작.
## 근거
| 주장 | 등급 | 출처 | 표본·날짜 |
|---|---|---|---|
| 복합 위젯은 탭 정지 하나 + 화살표 이동 | E0 | WAI-ARIA APG Keyboard Interface | 2026-12-18 |
| listbox 안 단추는 nested-interactive 위반 | E0 | axe 규칙, platform.md §12.2 | 2026-12-18 |
| 행 단추가 모두 탭 순서에 있었다 | E1 | `JobItem.svelte`, 하네스 focus-stops | 2026-12-17 |

최고 등급: E1 / 결정 영향: 중간 / 판정: 채택(잠정). 보조 기술 실측 없음.
## 결과
- 문서: patterns.md §8·§14.3, platform.md §12.2, app.md 구현 중 변경 301.
- 코드: `JobItem.svelte`(`innerTab`), `JobList.svelte`(`innerNav`), `ui/Menu.svelte`(`tabindex`·`arrowOpens`).
- 검사: `components/jobs/jobs.test.ts`(T59.1), 하네스 `focus/list-tab-stops`(T59.2, selftest 쌍둥이).
### 재검증 조건
- §21 M26 실기에서 브라우즈 모드가 행 안 단추의 ↑↓를 가로채 행 이동이 안 되거나, 행 안 단추가 탭 순서에 없어 찾지 못한다는 관찰이 나오면 grid 전환 ADR을 연다(T59.3).
## 대안과 버린 이유
| 대안 | 버린 이유 |
|---|---|
| grid(행·칸 이동) | 브라우즈 모드·낭독 실측 전이고 칸 개념이 행마다 다르다 |
| 모든 단추를 탭 순서에 | 행 수에 비례해 Tab이 늘어 목록 뒤 화면에 닿기 어렵다 |

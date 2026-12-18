# 0310 작업 그룹 넷 유지, 대기 = 줄 선 순서, 완료 접힘 11/5 + 숨은 개수 펼침 단추

상태: 채택(잠정)   날짜: 2026-12-18   관련: ADR-0303, components.md §2.8, patterns.md §14.3

## 맥락
대기 그룹이 만든 시각 순으로 그려져 실제 시작 순서와 행이 말하는 순번이 달랐다. 접힌 완료 그룹은 몇 개가 숨었는지 말하지 않았고, 펼침 영역이 닫힌 동안에도 안쪽을 그려 접근 트리에 남았다(DF-05). UI 개편 DC-53(AD-50)·DC-22(AD-31).
## 결정
- 53-1 그룹 넷(받는 중·대기·받다 만·완료) 유지, 실패는 받다 만. 빈 그룹은 없다.
- 53-2 대기 그룹은 셸의 줄 선 순서(`queueOrder`), 0번째가 곧 시작. 다른 그룹은 최신 위.
- 53-3 완료 11개부터 기본 접힘, 미리보기 5행. 펼침 단추 안 제목 옆에 숨은 개수 `list.group.hiddenCount`(제목과 다른 요소, 열리면 뺀다).
- 22-1 Disclosure group: 머리 안 button(`aria-expanded`·`aria-controls`) + 영역 `hidden`. 닫힌 동안 영역은 그리되 hidden이라 접근 트리에 없다. 미리보기 행은 영역 밖 같은 상자(`frame`) 안.
- 22-2 forced-colors 테두리는 section 하나만(inline 펼침에는 테두리 0, 겹 테두리 없음).
## 근거
| 주장 | 등급 | 출처 | 표본·날짜 |
|---|---|---|---|
| 보이는 순서 = 실제 순서 | E0 | WCAG 1.3.2 | 2026-12-18 |
| 펼침 단추는 button + aria-expanded + aria-controls | E0 | WAI-ARIA APG Disclosure | 2026-12-18 |
| 닫힌 영역이 접근 트리에 남았다 | E1 | stage1 결함 DF-05 | 2026-12-17 |

최고 등급: E1 / 결정 영향: 중간 / 판정: 채택(잠정).
## 결과
- 문서: components.md §2.8, patterns.md §14.3, app.md 구현 중 변경 307.
- 코드: `jobs.ts`(`groupJobs(jobs, queueOrder)`·`hiddenCount`), `stores/jobs.svelte.ts`, `ui/Disclosure.svelte`(`note`·`frame`), `jobs/JobList.svelte`.
- 검사: `jobs.test.ts`(T53.1~T53.3), `ui/inputs.test.ts`(T22.4), `components/jobs/jobs.test.ts`(T53.4).
### 재검증 조건
- 완료가 수백 개인 목록에서 펼침이 느리다는 관찰이 나오면 가상화·페이지를 다시 본다.
## 대안과 버린 이유
| 대안 | 버린 이유 |
|---|---|
| 접힌 동안 영역을 그리지 않는다 | 펼칠 때 행이 새로 생겨 포커스·스크롤이 튄다 |
| 숨은 개수를 제목 글에 붙인다 | 제목(그룹 수)과 숨은 수가 한 글이 되어 읽기·번역이 어렵다 |

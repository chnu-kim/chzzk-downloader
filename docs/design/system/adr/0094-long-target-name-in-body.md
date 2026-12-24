# 0094 길이 상한 없는 대상 이름은 대화상자 제목이 아니라 본문 첫 블록, 같은 이름 충돌 알림에 기존 파일 [열기]

상태: 채택(잠정)   날짜: 2026-12-19   관련: D46, ADR-0093, patterns.md §5.3·§6.5, content.md §3.2·§5.3

## 맥락
D7 제목이 `‘{name}’ 파일을 덮어쓸까요?`라 긴 파일 이름(200자 이상)에서 h2가 여러 줄이 되어 질문이 밀렸다(하네스 `dialog/title-lines` 46). 덮어쓸지 판단하려면 기존 파일을 봐야 하는데 카드 경로에는 그 파일을 열 길이 없었다. UI 개편 DC-70(AD-41).
## 결정
- 70.2 길이 상한이 없는 대상 이름은 제목에서 빼 본문 첫 블록(값 그대로, 자르지 않고 `overflow-wrap: anywhere`)에 둔다. 제목은 이름 없는 짧은 질문(h2 ≤ 2줄): D7 `dialog.overwrite.title` = "같은 이름의 파일을 덮어쓸까요?"(C-70-1). D2·D8 제목은 `dialog/title-lines`가 실패할 때만 같은 규칙(C-70-2).
- 70.1 D7에 기존 파일의 위치·크기·날짜를 넣지 않는다. 카드의 같은 이름 충돌 알림에 [열기](`action.openFile`, secondary sm) 하나: 셸 command `open_existing_output(path)`는 이번 실행에서 `check_output`이 "있다"고 돌려준 경로만 연다(웹뷰가 임의 경로를 열지 않게). 건너뜀 행은 [열기]가 [덮어쓰고 받기…]와 같은 동작 줄(현행).
## 근거
| 주장 | 등급 | 출처 | 표본·날짜 |
|---|---|---|---|
| 제목에 이름 없음·본문 첫 블록 = 이름 전체·설명 두 블록 | E1 | vitest `jobs/jobs.test.ts`(T70.1), `receive/receive.test.ts` | 2026-12-19 |
| [열기]가 기존 경로로 1회, 확인하지 않은 경로는 셸이 거부 | E1 | vitest `receive.test.ts`(T70.2), `crates/shell/tests/app.rs` `existing_output_target_opens_only_checked_existing_files` | 2026-12-19 |
| h2 ≤ 2줄(200·255자 이름) | E1 | 하네스 `dialog/title-lines`, 장면 `x-d7-long-name`·`x-d7-long-name-255` | 2026-12-19 |

최고 등급: E1 / 결정 영향: 작음 / 판정: 채택(잠정).
## 결과
- 코드: `app/OverwriteDialog.svelte`, `receive/ConflictNotice.svelte`, `api.openExistingOutput`, 셸 `App::existing_output_target`·command `open_existing_output`.
- 문서: patterns §5.3 대상 이름 행·§6.5 카드 경고 행, content §3.2·§5.3.
### 재검증 조건
DC-26이 D2 제목 낱말을 바꾸면 `dialog/title-lines`를 다시 돈다.
## 대안과 버린 이유
| 대안 | 버린 이유 |
|---|---|
| 제목의 이름을 말줄임 | 덮어쓸 파일을 끝까지 볼 수 없다(긴 이름일수록 앞이 같다) |
| D7에 크기·날짜 | 메타데이터 읽기 command가 새로 필요하고 판단은 파일을 열어 보는 쪽이 정확하다 |
| 경로를 받아 아무 파일이나 여는 command | 웹뷰가 임의 경로를 열 수 있게 된다 |

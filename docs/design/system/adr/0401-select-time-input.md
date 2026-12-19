# 0401 Select 용도에 시각 입력(시·분 두 칸)을 더한다

상태: 채택(잠정)   날짜: 2026-12-19   관련: patterns.md §6.3·§6.5, components.md §2.5, app.md 구현 중 변경 401, UI 개편 DC-F7.11·AF-17

## 맥락
f7 예약 받기는 작업마다 시작 시각 하나(한 번, 24시간 안)를 카드 안에서 고른다(DC-F7.11). patterns.md §6.3은 `Select`를 "숫자 선택"에만 적어 시각 입력을 어떤 컨트롤로 할지 정한 곳이 없었다. 새 시각 피커는 governance §5(새 컴포넌트를 만들지 않는다)에 걸린다.
## 결정
- §6.3 `Select` 용도에 **시각 입력**을 더한다: 시(24칸)·분(00·15·30·45 네 칸) 기존 `Select` 둘. 날짜 칸은 두지 않는다(예약은 "다음에 오는 그 시각").
- 칸 이름은 칸 바로 뒤의 단위 글자(`schedule.hour` 시 · `schedule.minute` 분, `aria-labelledby`)이고, 칸과 단위 글자는 한 덩어리로 감긴다(단위만 다음 줄로 떨어지지 않게).
- 시 라벨은 D49 12시간제 시각 함수의 정시 글자에서 `:00`을 뗀 것(`오전 12`·`오후 9`). 24시간제는 AF-19(이번 범위 밖).
- 값 변경 키는 엔진 기본(Chromium·WebKitGTK 화살표, macOS WebKit Space/화살표로 메뉴 → 화살표 → Enter)이고 새 키를 두지 않는다.
- 묶음에 이름이 필요하면 `role="group"` + 이름(카드 예약 펼침 `schedule.group`).
- AF-17의 다른 몫(목록 머리 "끝난 뒤 동작" 3택 `Select`, 못 하는 선택지가 있는 `Select`의 이유 한 줄을 컨트롤 `aria-describedby`로)은 F6-M4가 이 ADR에 덧붙인다.
## 근거
| 주장 | 등급 | 출처 | 표본·날짜 |
|---|---|---|---|
| 정해진 간격의 시각은 메뉴(팝업)가 맞다 | 1a | rc-f7-13 | 2026-12 조사 |
| 새 시각 피커는 새 컴포넌트다 | — | governance §5 | 저장소 |
| 시·분 두 칸, 카드 인라인, 확정 단추 테두리 | 결정 | decisions.md DC-F7.11(개정 3 M-6·M-8) | 2026-12-17 |

최고 등급: E0 / 결정 영향: 작음 / 판정: 채택(잠정)(E3 미만, governance §5). 근거는 외부 지침 1a(rc-f7-13)와 사용자 결정(DC-F7.11)이다.
## 결과
- 문서: patterns.md §6.3(Select 행)·§6.5(예약 행), content.md §15.1(f7 F7-M3 행), app.md 구현 중 변경 401.
- 코드: `app/src/lib/schedule.ts`(`HOUR_OPTIONS`·`MINUTE_OPTIONS`·`hourLabel`), `components/receive/SchedulePanel.svelte`. `Select.svelte`는 바뀌지 않는다.
- 검사: `schedule.test.ts`(라벨·선택지), `schedule.card.test.ts`(칸 이름·Tab 순서), 웹 E2E `schedule.spec.ts`(키보드만으로 값 변경·axe), 하네스 `layout/select-arrow`·`one-line/wrap`@`x-card-schedule-open`.
### 재검증 조건
- macOS WebKit Select 키보드 실기(AC-F7-19 `[R-5]`)에서 값을 바꾸지 못하면 다시 본다.
## 대안과 버린 이유
| 대안 | 버린 이유 |
|---|---|
| 새 시각 피커·`<input type=time>` | 새 컴포넌트(governance §5), 엔진마다 모양·키가 다르다 |
| 날짜 + 시각 | 예약은 24시간 안 한 번이라 날짜가 필요 없다(DC-F7.1) |
| 96칸(15분 간격) 한 목록 | 키보드로 원하는 칸까지 멀다(DC-F7.11 버린 대안) |

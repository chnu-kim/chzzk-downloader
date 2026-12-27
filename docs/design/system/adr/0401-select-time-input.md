# 0401 Select 용도에 시각 입력(시·분 두 칸)을 더한다

상태: 채택(잠정)   날짜: 2026-12-19   관련: patterns.md §6.3·§6.4·§6.5, components.md §2.5, app.md 구현 중 변경 401·601, UI 개편 DC-F7.11·DC-F6.1·AF-17

## 맥락
f7 예약 받기는 작업마다 시작 시각 하나(한 번, 24시간 안)를 카드 안에서 고른다(DC-F7.11). patterns.md §6.3은 `Select`를 "숫자 선택"에만 적어 시각 입력을 어떤 컨트롤로 할지 정한 곳이 없었다. 새 시각 피커는 governance §5(새 컴포넌트를 만들지 않는다)에 걸린다.
## 결정
- §6.3 `Select` 용도에 **시각 입력**을 더한다: 시(24칸)·분(00·15·30·45 네 칸) 기존 `Select` 둘. 날짜 칸은 두지 않는다(예약은 "다음에 오는 그 시각").
- 칸 이름은 칸 바로 뒤의 단위 글자(`schedule.hour` 시 · `schedule.minute` 분, `aria-labelledby`)이고, 칸과 단위 글자는 한 덩어리로 감긴다(단위만 다음 줄로 떨어지지 않게).
- 시 라벨은 D49 12시간제 시각 함수의 정시 글자에서 `:00`을 뗀 것(`오전 12`·`오후 9`). 24시간제는 AF-19(이번 범위 밖).
- 값 변경 키는 엔진 기본(Chromium·WebKitGTK 화살표, macOS WebKit Space/화살표로 메뉴 → 화살표 → Enter)이고 새 키를 두지 않는다. **ADR-0804(2026-12-27)가 바꿨다**: 이제 세 OS 모두 components.md §2.5의 키다.
- 묶음에 이름이 필요하면 `role="group"` + 이름(카드 예약 펼침 `schedule.group`).
- **덧붙임(F6-M4, AF-17의 다른 몫)**: §6.3 `Select` 용도에 **목록 제목 줄 "모두 마친 뒤 동작" 3택**(아무것도 안 하기·컴퓨터 잠재우기·컴퓨터 끄기, 배타, 기본 아무것도 안 하기)을 더한다. 칸 이름은 칸 앞의 보이는 라벨(`afterDone.label`, `aria-labelledby`)이다. 좁은 창에서는 라벨 글이 먼저 칸 앞에서 감기고, 그래도 모자라면 칸이 다음 줄로 내려간다(칸은 줄지 않는다). 이 컴퓨터에서 못 하는 선택지는 `<option disabled>`로 보이고, §6.4의 이유 한 줄은 선택지가 아니라 **컨트롤 단위**로 단다: 제목 줄 바로 아래 본문 크기 `--fg` 한 줄을 `Select`의 `aria-describedby`가 가리킨다(못 하는 선택지가 없으면 줄도 설명도 없다).
## 근거
| 주장 | 등급 | 출처 | 표본·날짜 |
|---|---|---|---|
| 정해진 간격의 시각은 메뉴(팝업)가 맞다 | 1a | rc-f7-13 | 2026-12 조사 |
| 새 시각 피커는 새 컴포넌트다 | — | governance §5 | 저장소 |
| 시·분 두 칸, 카드 인라인, 확정 단추 테두리 | 결정 | decisions.md DC-F7.11(개정 3 M-6·M-8) | 2026-12-17 |
| 목록 제목 줄 3택·못 하는 선택지 이유를 컨트롤 설명으로 | E1 | vitest `components/app/afterDone.test.ts`, 웹 E2E `after-done.spec.ts`, 하네스 `sticky/reason-hidden`(Select로 넓힘, selftest 쌍둥이)@`jobs-after-action` | 2026-12-19 |

최고 등급: E0 / 결정 영향: 작음 / 판정: 채택(잠정)(E3 미만, governance §5). 근거는 외부 지침 1a(rc-f7-13)와 사용자 결정(DC-F7.11)이다.
## 결과
- 문서: patterns.md §6.3(Select 행)·§6.4(컨트롤 단위 이유)·§6.5(예약 행), content.md §15.1(f7 F7-M3 행·f6 F6-M4 행), app.md 구현 중 변경 401·601.
- 코드: `app/src/lib/schedule.ts`(선택지 배열 상수 이름 `HOUR_OPTIONS`·`MINUTE_OPTIONS`, 조율 상수가 아니라 §14 밖·`hourLabel`), `components/receive/SchedulePanel.svelte`. `Select.svelte`는 바뀌지 않는다.
- 검사: `schedule.test.ts`(라벨·선택지), `schedule.card.test.ts`(칸 이름·Tab 순서), 웹 E2E `schedule.spec.ts`(키보드만으로 값 변경·axe), 하네스 `layout/select-arrow`·`one-line/wrap`@`x-card-schedule-open`.
### 재검증 조건
- macOS WebKit Select 키보드 실기(AC-F7-19 `[R-5]`)에서 값을 바꾸지 못하면 다시 본다.
## 대안과 버린 이유
| 대안 | 버린 이유 |
|---|---|
| 새 시각 피커·`<input type=time>` | 새 컴포넌트(governance §5), 엔진마다 모양·키가 다르다 |
| 날짜 + 시각 | 예약은 24시간 안 한 번이라 날짜가 필요 없다(DC-F7.1) |
| 96칸(15분 간격) 한 목록 | 키보드로 원하는 칸까지 멀다(DC-F7.11 버린 대안) |

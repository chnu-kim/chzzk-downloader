# 0079 대화상자: 한 번에 하나(FIFO), 막 누름은 닫지 않고 포커스를 지킨다, 맨 앞 대화상자 신호

상태: 채택(잠정)   날짜: 2026-12-18   관련: D36, patterns.md §5.3, components.md §2.13

## 맥락
대화상자가 겹치면 aria-modal이 둘이 될 수 있었고, 막을 누르면 포커스가 상자 밖으로 나갔다. 시간 제한 대화상자(D9)는 실제로 보이는 동안만 세야 한다. UI 개편 DC-73(AD-22).
## 결정
- 한 번에 하나, 뒤에 온 것은 FIFO로 기다린다(`[aria-modal=true]` 동시 1).
- 막 mousedown은 기본 동작을 막아 포커스가 상자 안에 남고 닫지 않는다.
- `Dialog`는 `kind`를 받고, 모듈 신호 `dialogFront.kind`가 지금 보이는 대화상자의 kind다(D9 보인 시간 셈은 F6-M2·F6-M4가 쓴다).
- 상자 네 변은 320×231에서도 뷰포트 안.
## 근거
| 주장 | 등급 | 출처 | 표본·날짜 |
|---|---|---|---|
| 막 누름 뒤 열린 채·포커스 안, 신호가 맨 앞 kind | E1 | vitest `ui/feedback.test.ts` | 2026-12-18 |
| aria-modal 하나·뷰포트 안 | E1 | 하네스 `dialog/single-modal`·`dialog/geometry`·`dialog/scrim-click` | 2026-12-18 |

최고 등급: E1 / 결정 영향: 작음 / 판정: 채택(잠정).
## 결과
- 코드: `ui/Dialog.svelte`(`dialogFront`, 막 mousedown), `ui/ConfirmDialog.svelte`.
- 검사: 위 시험. T73.6(D9 보인 시간)은 D9가 생기는 F6-M4 뒤.
### 재검증 조건
D9가 생기면 T73.6으로 신호를 다시 본다.
## 대안과 버린 이유
| 대안 | 버린 이유 |
|---|---|
| 막 누름 = 닫기 | 파괴 동작 확인을 실수로 지나친다(D36) |

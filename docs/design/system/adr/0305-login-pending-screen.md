# 0305 로그인 대기 화면: 회전은 5초 안에 멈추고, 남은 시간 줄 없음, 90초 안내는 warning Notice

상태: 채택(잠정)   날짜: 2026-12-18   관련: D37, patterns.md §13, components.md §2.21, content.md §15.1

## 맥락
대기 화면은 1초마다 바뀌는 "남은 시간 m:ss" 줄을 보이고 회전 표시가 없었으며, 90초 막힘 안내는 다른 회색 도움말과 같은 모양이라 새로 생긴 [다시 로그인]이 묻혔다(DF-68). 다른 계정 안내도 대기 중에는 할 일이 아니다. UI 개편 DC-83(AD-26).
## 결정
- 83-1 제목 바로 옆에 불확정 회전 표시 하나(글자 없음, 지연 없음). 대기 진입(새 대기 포함) 뒤 `SPINNER_STOP_MS`(5000) 안에 멈추고 3/4 호는 남는다. reduce면 처음부터 정지. 확인 중 회전도 같다(DC-84 ⑩).
- 83-2 남은 시간 줄과 `auth.pending.remaining` 키를 없앤다. stuck 계산(`PENDING_STUCK_REMAINING_SECS`)은 그대로다. 2026-10-10에 받아들인 문구 여덟 중 하나였지만 문구 모양만 받아들였고 상시 표시 결정은 아니었다(추적 줄).
- 83-3 [로그인 주소 복사]는 대기 내내 보인다. 83-4 대기·stuck에서 다른 계정 안내를 뺀다.
- 83-5 stuck이면 `auth.pending.stuck`이 인라인 `Notice tone=warning` 본문이고 [다시 로그인]은 그 Notice의 secondary 동작이다. 자리는 주 단추 줄 바로 다음(결과 줄이 있으면 그 다음)이라 단추 위치가 바뀌지 않는다. 채움은 [브라우저 다시 열기] 하나.
- 83-6 대기 패널에 Esc를 묶지 않는다.
## 근거
| 주장 | 등급 | 출처 | 표본·날짜 |
|---|---|---|---|
| 저절로 시작해 5초 넘게 움직이며 다른 내용과 함께 보이면 멈춤 수단이 필요하고, 자동 갱신 정보도 같다 | E0 | WCAG 2.2 SC 2.2.2(Note 4 포함) 원문 | 2026-12-17 |
| "Signing in…"에는 ProgressRing | E0 | Fluent ProgressRing | 2026-12-17 |
| 실물 대기 화면에 남은 시간·다른 계정 안내 없음 | E2 | 실물 5개 중 5개(refs-live) | 2026-12-17 |
| Esc는 경고·대화상자 규칙 | E0 | WAI-ARIA APG dialog | 2026-12-17 |

최고 등급: E0 / 결정 영향: 중간 / 판정: 채택(잠정). 낭독 실기 전.
## 결과
- 문서: patterns.md §13(`pending`·stuck 행), components.md §2.21(`stopAfterMs`·`.spinner-still`), foundations.md §14(`SPINNER_STOP_MS`), content.md §15.1(삭제 추적), app.md 구현 중 변경 303.
- 코드: `ui/Spinner.svelte`, `design/ui.css`(`.spinner-still`), `timing.ts`, `LoginView.svelte`, `ko.ts`.
- 검사: `components/app/auth.test.ts`(T83.1~T83.3), `e2e/login.spec.ts`(T83.4·T84.10), `e2e/announce.spec.ts`(stuck 1회), 하네스 `login-pending`·`login-stuck`(T83.5).
### 재검증 조건
- 실기(§21 M26~M28)에서 stuck Notice가 낭독되지 않거나 두 번 읽히면 다시 연다(T83.6).
## 대안과 버린 이유
| 대안 | 버린 이유 |
|---|---|
| 기한 동안 계속 회전 | WCAG 2.2.2 위반 |
| 남은 시간 유지·마지막 1분만 | 근거 없음, 실물 0 |
| [다시 로그인] 채움 승격·위쪽에 끼우기 | 브라우저에서 진행 중일 수 있고 단추가 밀린다 |
| Esc = 취소 | 별도 규칙, 근거 없음 |

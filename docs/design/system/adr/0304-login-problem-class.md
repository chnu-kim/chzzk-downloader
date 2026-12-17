# 0304 로그인 '문제' 분류: 사용자가 하지 않은 일로 이미 생긴 실패·거부에만 ⊗·alert

상태: 채택(잠정)   날짜: 2026-12-18   관련: D38, patterns.md §13, worker.md §11.7·구현 중 변경 48

## 맥락
로그인 화면은 빨간 ⊗와 본문 `role=alert`로 '문제'를 그린다. 지금은 10분 기한 끝(`loginTimeout`)과 오프라인 유예 끝(`graceExpired`)도 문제로 그려, 60일 만료(문제 아님, worker.md §11.7)와 같은 종류의 '시각으로 정해진 종결'을 오류처럼 알렸다. UI 개편 DC-82(AD-25).
## 결정
- 문제(⊗ + 본문 alert) = `denied`·`removedFromAllowlist`·`dailyLimit`·`blocked`·`revoked`·`reuseDetected`·`error`의 `network`·`server`·`receiver`·`loginLost`·사유 없음·기한 없는 `pending`.
- 문제 아님 = `sessionExpired`(60일)·`loginTimeout`·`graceExpired` + 첫 화면·확인 중·대기. ⊗·alert 없이 제목으로 옮겨지는 포커스가 읽게 한다.
- 문제 화면의 알림은 포커스를 옮기지 않고(`tabindex` 없음) 저절로 사라지지 않는다. `revoked`는 누가 끊었는지 앱이 모르는 종결이라 문제로 남긴다.
## 근거
| 주장 | 등급 | 출처 | 표본·날짜 |
|---|---|---|---|
| InfoBar Error는 이미 생긴 문제에 쓰고 아이콘·색만으로 전하지 않는다 | E0 | Windows InfoBar 지침 원문 | 2026-12-17 |
| alert는 포커스를 건드리지 않고 저절로 사라지지 않는다, 중요하지 않은 alert는 실패 사례 | E0 | WAI-ARIA APG alert | 2026-12-17 |
| 기한 끝 화면을 오류로 그리는 실물 없음 | E2 | 실물 대조(M6 QR 실패·W6 대기) | 2026-12-17 |
| 만료·취소를 오류로 볼지 직접 문장 없음 | E3 | I.verify 67행 | 2026-12-17 |

최고 등급: E0 / 결정 영향: 중간 / 판정: 채택(잠정). 보조 기술 실측 전.
## 결과
- 문서: patterns.md §13 규칙 8, app.md 구현 중 변경 303.
- 코드: `app/src/lib/auth.ts`(`problem`), `LoginView.svelte`(⊗·alert는 `problem`일 때만).
- 검사: `auth.test.ts`(표·전 값), `components/app/auth.test.ts`(T82.1 alert 1·0·tabindex·포커스 불변), 하네스 장면 `x-login-expired-loginTimeout`·`x-login-expired-graceExpired`·`x-login-cancelled`(T82.2), `nontext/icon`.
### 재검증 조건
- 낭독기 실기(§21 M26~M28)에서 기한 끝 화면이 제목 포커스만으로는 상태가 전해지지 않는다는 관찰이 나오면 다시 연다.
## 대안과 버린 이유
| 대안 | 버린 이유 |
|---|---|
| 10분 기한 끝을 Error로 | 60일 만료 자기 규칙·실물과 반대 |
| `graceExpired`를 네트워크 오류 계열로 | 시각으로 정해진 종결이고 연결 실패는 `error.network`가 따로 말한다 |
| `revoked`를 문제 아님으로 | 끊은 주체가 섞여 있다 |

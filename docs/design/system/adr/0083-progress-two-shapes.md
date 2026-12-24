# 0083 진행 막대 모양 둘(확정·값 모름), waiting 폐지, valuetext는 값 모름만, 남은 양 다시 맞춤

상태: 채택(잠정)   날짜: 2026-12-18   관련: D40, ADR-0069, components.md §2.20·§3, patterns.md §3.1 P-4·§3.2, content.md §10

## 맥락
진행 막대에 상태가 넷(active·waiting·paused·failed)이고 연결 대기·링크 갱신이 값을 아는데도 줄무늬로 그려 "값 모름"과 구분이 안 됐다. 확정 막대에도 완결 문장 `aria-valuetext`를 달아 화면 퍼센트와 낭독이 따로 놀았다. 총량 재추정(HLS 길이·바이트 총량이 커짐)이면 퍼센트가 뒤로 갔다(DF-37·DF-80·DF-81). UI 개편 DC-19(AD-55).
## 결정
- 19-1 모양은 둘: 확정(값을 알면 채움 폭 = 값, 상태와 무관) · 값 모름(`aria-valuenow` 없음, 사선 무늬). `waiting` 상태를 없애고 연결 대기·링크 갱신은 확정 막대 active다.
- 19-2 상태 색은 active(accent)·paused(테두리 강)·failed(danger) 셋. 트랙은 1px `--border-strong` 테두리를 두고 바깥 높이는 `--progress-h` 그대로(채움 −2px).
- 19-3 forced-colors: 값 모름 무늬는 `forced-color-adjust: none` + CanvasText 줄·Canvas 바탕으로 그린다(무늬가 지워지지 않게). DL8 예외 선택자에 이 하나만 더한다.
- 19-4 `aria-valuenow`는 화면 퍼센트 정수(`.job-pct`와 같은 값). `aria-valuetext`는 값 모름일 때만 상태 낱말(`statusWord`). 완결 문장 키 `a11y.progress`는 지운다(C-19-3).
- 19-5 남은 양 다시 맞춤(P-4): 코어 퍼센트가 화면 값보다 작아지면 그때의 화면 값 f₀과 남은 양 R₀을 고정하고 f₀ + (99 − f₀)(R₀ − R)/R₀로 채운다. 화면 값은 줄지 않고 마무리 전엔 99를 넘지 않는다. 보정 중 크기 글은 받은 양 한 값(`job.runningNoTotal`, C-19-2). 코어 값이 화면 값 이상으로 돌아오면 보정을 끈다. 대기로 다시 줄 서면 바닥·보정을 지운다.
- 19-6 녹화(생방송) 행은 막대가 없다. 놓친 조각 ≥ 1이면 본문 줄에 풀이 `job.live.gaps.help`(연결 대기 다음, 회복 직후 앞, C-19-1).
## 근거
| 주장 | 등급 | 출처 | 표본·날짜 |
|---|---|---|---|
| 값 모름 표시와 확정 표시는 모양이 달라야 한다 | E0 | WAI-ARIA progressbar(값 없으면 aria-valuenow 생략), Material·Carbon 진행 표시 | 2026-12-18 |
| 확정 막대의 valuetext가 퍼센트와 다른 문장을 읽었다 | E1 | `ProgressBar.svelte`·`a11y.progress` 이전 코드 | 2026-12-17 |
| 재추정 때 퍼센트가 뒤로 갔다 | E1 | stage1 결함 DF-80, `jobs.ts` displayPercent | 2026-12-17 |

최고 등급: E1 / 결정 영향: 중간 / 판정: 채택(잠정).
## 결과
- 문서: components.md §2.20·§3, patterns.md §3.1 P-4·§3.2·§2.6 표, content.md §10, app.md 구현 중 변경 175.
- 코드: `ui/ProgressBar.svelte`, `design/ui.css` `.progress`, `jobs.ts`(`barView`·`nextShown`·`remainingAmount`·`liveGapsShown`), `stores/jobs.apply.ts`(`calib`).
- 검사: `jobs.test.ts`(T19.1~T19.3), `ui/display.test.ts`(valuetext), `components/jobs/jobs.test.ts`, `design-lint` DL8 예외 하나.
### 재검증 조건
- M26 실기에서 화면 읽기가 확정 막대의 퍼센트만으로 상태(멈춤·실패)를 놓친다는 관찰이 나오면 valuetext 범위를 다시 본다.
- 다시 맞춤 중 99에 오래 머무는 사례가 하네스·실기에서 나오면 공식을 다시 본다.
## 대안과 버린 이유
| 대안 | 버린 이유 |
|---|---|
| waiting을 줄무늬로 유지 | 값을 아는데 값 모름과 같은 모양이라 진행 상황을 숨긴다 |
| 확정 막대에도 완결 문장 valuetext | 화면 퍼센트와 낭독이 둘이 되고 퍼센트 칸이 이미 보인다 |
| 재추정 때 그대로 뒤로 가게 둔다 | 줄어드는 진행은 오류로 읽힌다(DF-80) |

# 0069 작업 진행 낭독: 행 이름에서 퍼센트를 빼고, 25% 문턱에 읽는 숫자는 화면 값

상태: 채택(잠정)   날짜: 2026-12-18   관련: D70, D37, P-9, ADR-0033, content.md §10, patterns.md §14.3, platform.md §12.2

## 맥락
작업 행(`article`) 이름이 `‘제목’: 상태, N퍼센트`였고 N은 25% 단위 내림이었다(ADR-0033). 화면 `.job-pct`는 58%인데 보조 기술은 50퍼센트를 읽어, 같은 행이 눈과 귀에 다른 숫자를 냈다. 업데이트 배너의 라이브 글도 25%·100MB 단위 내림 숫자였다. 포커스가 행 자체에 있으면 틱을 건너뛰는 규칙(이름이 대신 알린다)은 이름에서 숫자를 빼면 근거가 없어진다. UI 개편 DC-57(AD-17).
## 결정
- 57-1 행 이름은 `a11y.jobStatus` ‘{제목}’: {상태}만. 숫자·퍼센트를 넣지 않는다. 진행은 행 안 `progressbar`(`aria-valuenow` = 화면 `.job-pct` 정수, `aria-valuetext` = `a11y.progress`)가 가진다.
- 57-2 라이브 틱은 지금처럼 25% 문턱을 처음 넘을 때만 나가고(빈도 그대로, P-9), 그 순간 읽는 숫자는 화면 값(`state.percent`, 99 상한)이다. 포커스가 행에 있어도 읽는다(이름이 숫자를 알리지 않는다).
- 57-3 업데이트 배너의 라이브 글도 같다: 25% 문턱(크기를 모르면 100MB)을 처음 넘을 때만 글이 바뀌고, 그 순간의 숫자 = `updateShown` 값. 문턱 사이의 화면 변화는 라이브 글을 바꾸지 않는다(`spoken.ts` `ThresholdText`).
## 근거
| 주장 | 등급 | 출처 | 표본·날짜 |
|---|---|---|---|
| 화면 58%와 낭독 50퍼센트가 어긋났다 | E1 | `JobItem.svelte` `spokenPercent`, `stores/jobs.svelte.ts` 틱 | 2026-12-17 |
| 보이는 라벨과 접근 이름이 맞아야 한다 | E0 | WCAG 2.2 SC 2.5.3 | 2026-12-18 |
| 진행 틱은 live region으로 자주 읽지 않는다 | E0 | W3C ARIA progressbar, platform.md §12.2 | 2026-12-18 |

최고 등급: E1 / 결정 영향: 중간 / 판정: 채택(잠정). 보조 기술 실측 없음.
## 결과
- 문서: README D70 문장, content.md §10 상태 낭독·작업 행, patterns.md §14.3 행, ADR-0033 결정 마지막 줄·재검증 조건, app.md 구현 중 변경 162.
- 코드: `JobItem.svelte`(`rowLabel`), `jobs.ts`(25% 문턱 상수·`jobSpeech`), `stores/jobs.svelte.ts`(`#tickPercent`), `spoken.ts`(`ThresholdText`), `AppBanners.svelte`(`updateStatus`).
- 검사: `stores/jobs.test.ts`(T57.1), `components/jobs/jobs.test.ts`(행 이름 숫자 0), `components/app/update.test.ts`(T57.2), `e2e/job-list.spec.ts`(T57.3).
- `a11y.jobProgress`(‘{title}’: {status}, {percent}퍼센트)는 행 이름이 아니라 25% 문턱 라이브 틱 문장으로만 쓴다(숫자 = 화면 값).
### 재검증 조건
- §21 M26~M28 실기(VoiceOver·NVDA+WebView2·Orca)에서 행에 포커스를 둔 채 25% 틱과 progressbar 값이 이중으로 들리면 틱을 포커스 밖 행으로 줄인다(T57.4).
## 대안과 버린 이유
| 대안 | 버린 이유 |
|---|---|
| 행 이름에 화면 값 퍼센트를 그대로 | 매초 이름이 바뀌어 포커스 중 보조 기술이 계속 다시 읽는다 |
| 25% 내림 숫자 유지 | 화면과 다른 숫자를 읽는다(이 ADR의 맥락) |

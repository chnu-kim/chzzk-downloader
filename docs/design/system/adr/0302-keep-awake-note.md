# 0302 잠자기 방지 표시: 받는 중 그룹 머리 옆 글 한 줄, 주어는 설정 토글과 같은 낱말

상태: 채택(잠정)   날짜: 2026-12-18   관련: D40, platform.md §15, content.md §15.1, patterns.md §14.3

## 맥락
보호를 얻었을 때의 표시 "받는 동안 잠들지 않아요"는 무엇이 잠들지 않는지 말하지 않았다. 설정 토글 `settings.keepAwake`는 "받는 동안 컴퓨터가 잠들지 않게 하기"라 둘이 같은 기능으로 읽히지 않았다. 표시가 누를 수 있는지·라이브 영역인지도 정해지지 않았다. UI 개편 DC-58(AD-18).
## 결정
- 58-1 셸이 보호를 **실제로 얻었을 때만**(`keep-awake { active: true }`) '받는 중' 그룹 머리 안 제목 옆에 글 한 줄 `.group-note`. 누를 수 없고(단추·링크 아님) 라이브 영역이 아니다.
- 58-2 문구 `power.keepingAwake` "다운로드하는 동안 컴퓨터가 잠들지 않아요". 주어 낱말은 `settings.keepAwake`의 주어(‘컴퓨터’)와 같고 `design-copy`가 토글 값에서 뽑아 검사한다(DC11).
- 58-3 끄는 길은 설정 › 받기 스위치 하나. 표시와 실제 보호는 셸 이벤트 하나로 함께 움직인다(마지막 running이 멈추·실패·완료되면 표시·요청이 함께 사라진다, 실측은 T58.4).
## 근거
| 주장 | 등급 | 출처 | 표본·날짜 |
|---|---|---|---|
| 보호를 얻었을 때만 보이는 짧은 표시 | E2 | `G-POWER-R15`, platform.md §15 | 2026-12-18 |
| 같은 기능은 같은 낱말로 부른다 | E1 | content.md §4 용어집 원칙 | 2026-12-18 |

최고 등급: E1 / 결정 영향: 작음 / 판정: 채택(잠정).
## 결과
- 문서: platform.md §15 표시 행, content.md §15.1 표, governance DC11, app.md 구현 중 변경 301.
- 코드: `ko.ts` `power.keepingAwake`, `JobList.svelte` `.group-note`, `scripts/design/copy.mjs` `keepAwakeSubjectViolations`, 가짜 백엔드 `keepAwake` 장면(jobs-all).
- 검사: `app.test.ts`(T58.1), `copy.test.mjs`(T58.2), `e2e/job-list.spec.ts`(axe), 하네스 jobs-all(T58.3).
- 낱말 ‘다운로드하는’은 DC-26 용어 전환 전이라 `terms.json` allow 한 항목으로 둔다(M12가 지운다).
### 재검증 조건
- Windows `powercfg /requests`·macOS `pmset -g assertions`로 표시가 사라진 뒤 2초 안에 요청이 0인지(T58.4). 어긋나면 표시 시점을 요청 해제 확인 뒤로 옮긴다.
## 대안과 버린 이유
| 대안 | 버린 이유 |
|---|---|
| 표시를 눌러 끄는 단추 | 끄는 길이 둘이 되고, 받는 중 실수로 누르면 잠든다 |
| 라이브 영역으로 알림 | 받기마다 읽혀 잡음이 된다(상태 전이 낭독이 이미 있다) |

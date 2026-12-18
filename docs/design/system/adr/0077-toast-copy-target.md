# 0077 토스트 문구: 대상 자리는 맨 앞, 40자소로 자르고, 복사 실패는 무엇을 복사하지 못했는지

상태: 채택(잠정)   날짜: 2026-12-18   관련: D37, content.md §3.2

## 맥락
지우기 토스트가 무엇을 지웠는지 말하지 않았고(`toast.removed` 고정 문장), 복사 실패는 다섯 곳이 같은 `toast.copyFailed`였다. UI 개편 DC-62(AD-21).
## 결정
- 대상 이름을 넣는 토스트는 ‘{…}’ 자리를 맨 앞에 두고, 이름은 40자소에서 자른다. 40자소 이름을 넣어 60자소 이하(두 줄)여야 한다(design-copy DC14).
- 복사 실패 키 다섯: `toast.copyFailed.report`·`.about`·`.url`·`.loginUrl`·`.invite`.
## 근거
| 주장 | 등급 | 출처 | 표본·날짜 |
|---|---|---|---|
| 다섯 자리가 서로 다른 키 | E1 | vitest `copyFeedback.test.ts` T62.2 | 2026-12-18 |
| 40자소 시험값 60자소 이하 | E1 | design-copy DC14·`copy.test.mjs` | 2026-12-18 |

최고 등급: E1 / 결정 영향: 작음 / 판정: 채택(잠정).
## 결과
- 코드: `copy/ko.ts`, `stores/jobs.svelte.ts`, `report.ts`, `stores/auth.svelte.ts`, `settings/AccountSection.svelte`, `scripts/design/copy.mjs`(DC14).
- 문서: content.md §15, app.md 구현 중 변경 172.
### 재검증 조건
제목이 긴 영상이 많아 잘린 이름으로 구별이 안 된다는 보고가 오면 다시 본다.
## 대안과 버린 이유
| 대안 | 버린 이유 |
|---|---|
| 제목 전체 | 아주 크게에서 토스트가 네 줄 넘게 커져 예산을 다 쓴다 |

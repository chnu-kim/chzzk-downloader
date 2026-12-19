# 0096 파일 이름 규칙 행은 입력칸 줄(단추 같은 줄 끝)·고정 순서·blur 검증, 계정 절은 굵기 + 목록의 두 단 위계

상태: 채택(잠정)   날짜: 2026-12-19   관련: D21, ADR-0049, ADR-0091, patterns.md §6.1·§14.4, components.md §2.17, content.md §4·§15

## 맥락
파일 이름 규칙 행은 [저장]·[기본값으로]가 입력칸 아래 줄이라 단추가 나타날 때마다 행이 28px 밀렸고, 저장 실패 Notice가 예시 줄 앞에 끼어 예시가 Notice 아래로 갔다(DF-X08). 검증은 [저장] 때만이라 값을 고치고 다른 곳으로 가면 이유를 끝내 못 봤고, 길이 초과 문장은 사용자가 셀 수 없는 바이트 수를 말했다(DF-X09). 계정 절은 계정 행·편집자 머리·편집자 행·맡은 채널 머리가 모두 같은 모양이라 위계가 보이지 않았고(DF-53), 늘 참인 '허가받은 채널이에요' 조각이 붙었으며(DF-60), 만든 초대 주소는 한 줄 읽기 전용 칸에서 잘렸고(DF-59) 다시 볼 수 없다는 안내도 앞 주소가 무효가 된다는 안내도 없었다(DF-58). 목록을 읽는 동안 [초대 주소 만들기]가 켜져 있었다(DF-X16). UI 개편 DC-76·DC-78(AD-43의 DC-76 몫·AD-62).
## 결정
- DC-76 76-1 행 안 순서 고정: 입력칸 줄 → 예시 줄('예: …', 읽을 수 있는 규칙일 때만, aria-live 없음) → '저장 안 함' 자리(DC-48) → Notice(형식 오류·저장 실패, 행의 마지막 자식).
- 76-2 입력칸 줄(`.field-line`): 입력칸이 남는 폭, [저장]·[기본값으로]는 같은 줄 끝. 폭이 모자라거나 좁은 레이아웃이면 묶음이 다음 줄 시작선. 좁은 레이아웃에서 기본값이 아닌 규칙을 불러와 한 줄 느는 것은 `layout/load-shift`의 명시 예외.
- 76-4 검증 시점: [저장] 때 + 포커스가 행 밖으로 나갈 때(값 ≠ 저장값 ∧ 조합 중 아님 ∧ 행 안 이동·행 안 pointerdown 직후가 아님 ∧ 보기 전환이 아님). blur 오류는 포커스를 옮기지 않는다. 76-5 길이 초과 문장에 숫자·바이트 없음.
- DC-78 ① 계정 행 설명 = 마지막 확인 또는 오프라인 문구 한 줄. ② 첫 단(계정 행·편집자 머리·맡은 채널 머리·쿠키 펼침 행 머리) 라벨은 같은 x·크기·굵기 `--weight-strong`, 둘째 단은 머리 라벨로 이름 붙은 `role=list` 안 `listitem`(`--weight-regular`), 0개면 목록 없음, 들여쓰기 없음. ③ 보낸 주소는 다시 보이지 않는다: 주소가 없을 때 머리 도움말에 앞 주소 무효 조건, 보일 때 '다시 볼 수 없음' 조각, 값은 자르지 않은 감긴 글(읽기 전용 textbox).
- DF-X16: 목록을 처음 읽는 동안 [초대 주소 만들기]는 바쁨(`aria-busy`, Button `loading`). 이유 문장이 아직 없으므로 이유 없는 막힘(`aria-disabled`)으로 두지 않는다(DC-13 ①의 불러오는 중 예외, M19a 리뷰 D1).
## 근거
| 주장 | 등급 | 출처 | 표본·날짜 |
|---|---|---|---|
| 자식 순서·blur 경우 여덟·describedby 순서·tooLong 숫자 0·단추 조건 | E1 | vitest `settings/settings.test.ts`(T76.1~T76.5) | 2026-12-19 |
| 넓은 창 단추 같은 줄·높이 차 0·칸 ≥ 240, 좁은 창 시작선 ±1 | E1 | 하네스 `settings/template-line` + selftest 쌍둥이, 장면 `settings-template-*`·`x-settings-loading-template` | 2026-12-19 |
| 첫 단·둘째 단 굵기·x·목록 구조 | E1 | vitest `settings/editors.test.ts`(T78.1~T78.6), 하네스 `settings/tier` + selftest | 2026-12-19 |
| 초대 주소 잘림 0 | E1 | 하네스 `clip/input-value`(settings-editors 16조건) | 2026-12-19 |
| 설정 카드 = 머리 + 선택 설명, 늘 참인 문장은 정보 없음 | E2 | rb-H-32, rb-G-24(UI 개편 decisions DC-78) | 2026-12 |
| 다른 칸으로 옮겨 갈 때 검증 | E2 | HIG Dynamically validate(rb-H-25) | 2026-12 |

최고 등급: E1 / 결정 영향: 중간 / 판정: 채택(잠정).
## 결과
- 코드: `settings/FileNameTemplateRow.svelte`, `settings/AccountSection.svelte`, `styles/ui.css`(`.field-line*`·`.row-head`·`.row-list`), `styles/layout.css`(두 블록 `.field-line-input`), `copy/ko.ts`(tooLong·`editors.waiting`·`editors.pending.replaceNote`·`editors.invite.once`, `account.scope` 지움), `scripts/design/copy.mjs` DC12.
- 문서: patterns §6.1·§14.4, components §2.17, content §4·§15, delegation.md §4.1~§4.3·용어 표.
### 재검증 조건
T76.10(Windows 한글 IME 조합 중 다른 칸 클릭)에서 오류가 깜박이거나, T78.11(로컬 Worker 왕복)에서 앞 주소가 `invite.gone`으로 가지 않으면 다시 본다.
## 대안과 버린 이유
| 대안 | 버린 이유 |
|---|---|
| 단추 줄을 칸 아래 그대로 | 단추가 나타날 때마다 행이 밀린다(현행 28px) |
| 단추를 늘 그리고 비활성 | 이유 없는 비활성(patterns §6.4) |
| 입력칸 blur만 검증 | 값이 바뀌면 [저장]이 늘 있어 Tab이 행 안에 머물러 검증이 돌지 않는다 |
| 사람 행 들여쓰기 ≥ 16px | 근거가 약하고 320에서 폭을 줄인다. 굵기 + 목록으로 충분 |
| 보낸 주소 다시 보이기 | 평문 저장이 필요하다(해시만 저장하는 설계) |

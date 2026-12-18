# 0093 확인 대화상자: role alertdialog·설명 = 본문 첫 문단, 단추 자리 OS 분기 없음, danger 실행 단추 넷

상태: 채택(잠정)   날짜: 2026-12-19   관련: D36, ADR-0031, ADR-0079, patterns.md §1.1·§1.5·§5.1·§5.2, components.md §2.10·§2.11

## 맥락
확인 대화상자가 `role="dialog"`였고 설명(`aria-describedby`)이 본문 전체를 가리켜 목록(D3의 `ul`)까지 함께 읽혔다. Windows 리뷰(W4)는 Windows 관례(실행 쪽 오른쪽)를 따를지 물었고, 빨간 실행 단추를 어디까지 쓸지(D8 '녹화 마치기' 등)가 문서마다 달랐다. UI 개편 DC-67(AD-39).
## 결정
- 67.1 채움 = 안전한 쪽(D36) 유지: 오른쪽 끝 = primary = Enter = 첫 포커스 = 연 뒤 아무것도 안 한 결과. **OS 분기 없음**(W4의 답).
- 67.2 위험 단추만 왼쪽 끝으로 뗀다(`.tone-danger { margin-inline-end: auto }`). neutral 실행 단추는 채움 바로 왼쪽(`--gap-sibling`).
- 67.3 대화상자 안 danger 실행 단추는 넷: D2 [취소하고 지우기], D7 [덮어쓰고 받기], 편집자 그만두기(DC-54), 편집기 초안 버리기(DC-48). '녹화 마치기'(D8·D1 생방송 분기)와 D1·D4·D5·D10 실행은 neutral. 비가역은 색이 아니라 본문 문장이 말한다(ADR-0031과 같은 선).
- 67.4 role = `alertdialog`(D1·D2·D4~D10), `aria-modal`·`aria-labelledby`(제목 h2) 유지, `aria-describedby` = 본문 첫 문단 하나(D7은 이름 블록과 문단 둘). `Dialog`가 본문 첫 `describe`개 블록에 id를 달아 잇는다. `ConfirmDialog` 본문은 `<p>` 하나.
## 근거
| 주장 | 등급 | 출처 | 표본·날짜 |
|---|---|---|---|
| role·labelledby·describedby 첫 문단·OS 값을 바꿔도 같은 단추 결과 | E1 | vitest `ui/feedback.test.ts`(T67.1·T67.2) | 2026-12-19 |
| danger 실행 단추 집합 = 넷(초안 버리기는 아직 화면 없음) | E1 | vitest 정적 시험 `ui/feedback.test.ts`(T67.3) | 2026-12-19 |
| 단추 기하·role·설명 연결 | E1 | 하네스 `dialog/role`·`dialog/describedby`·`dialog/button-geometry`(selftest 쌍둥이) | 2026-12-19 |
| 스크린 리더가 제목·본문을 함께 읽음 | [미확인] | T67.6 Windows Narrator·NVDA VM | — |

최고 등급: E1 / 결정 영향: 중간 / 판정: 채택(잠정).
## 결과
- 코드: `ui/Dialog.svelte`(`role="alertdialog"`, `describe` prop), `ui/ConfirmDialog.svelte`(`<p>`), `app/OverwriteDialog.svelte`(`describe={2}`).
- 문서: patterns §1.1·§1.5·§5.1, components §2.10·§2.11, README D36 보충.
- 구간 편집 화면(`Sheet`)은 확인 대화상자가 아니라 `role="dialog"` 그대로.
### 재검증 조건
T67.6 실기에서 alertdialog가 본문을 두 번 읽거나 제목을 빠뜨리면 describedby 대상을 다시 본다.
## 대안과 버린 이유
| 대안 | 버린 이유 |
|---|---|
| Windows만 실행 쪽 오른쪽 | 같은 앱이 OS마다 Enter 결과가 달라져 D36(Enter = 안전)이 깨진다 |
| describedby = 본문 전체 | 목록·확인란까지 질문과 함께 읽혀 길어진다 |
| 비가역이면 모두 danger | 지우지 않는 비가역('녹화 마치기')까지 빨강이 되어 빨강의 뜻(지움)이 흐려진다(ADR-0031) |

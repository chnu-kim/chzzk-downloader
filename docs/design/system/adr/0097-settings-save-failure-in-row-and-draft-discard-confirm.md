# 0097 설정 저장 실패는 조작한 행 아래 Notice, 저장 안 한 입력은 남기고 묻지 않으며, 편집기 초안은 버릴 때만 묻는다

상태: 채택(잠정)   날짜: 2026-12-19   관련: D37, ADR-0005, ADR-0093, ADR-0096, patterns.md §4·§5.2·§10.2·§14.4, range-editor.md RE17, content.md §5.3

## 맥락
설정 화면의 즉시 저장 컨트롤이 저장에 실패하면 배너 B2가 창 맨 위에 떴다. 설정 화면은 스크롤되므로 아래쪽 행을 바꾸면 실패가 화면 밖이었고 어느 행의 실패인지도 보이지 않았다. 셸은 설정 파일 쓰기 실패를 `io`로 올려 프런트가 설정 실패와 다른 파일 실패를 가를 수 없었다(DF-X07). 저장하지 않은 파일 이름 규칙·쿠키 입력은 설정을 떠나면 말없이 사라졌고, 구간 편집 화면은 바뀐 초안이 있어도 [닫기]·Esc 한 번에 초안을 버렸다(RE17). UI 개편 DC-87(AD-44)·DC-48(AD-36).
## 결정
- DC-87 셸: `SettingsService`의 설정 파일 쓰기(`store.update`) 실패만 `ErrorCode::Settings` + 설정 파일 경로 payload로 올린다(`AppError::settings_write`). 경로 검증(`invalidInput`)·자격 증명 파일 읽기·쓰기 실패의 코드는 그대로다. `ErrorCode` 열거는 바꾸지 않는다.
- DC-87 프런트: 설정 화면 컨트롤의 `settings` 실패는 조작한 행(`data-save-row`) 바로 아래 인라인 danger Notice 하나(`SaveFailedNotice`, 동작은 [설정 폴더 열기] 하나). 컨트롤은 저장된 값을 보이고 계속 조작할 수 있다(Z7). 포커스는 조작한 컨트롤에 남고, 컨트롤이 다시 그려져 `body`로 떨어지면 그 행의 조작한 컨트롤(라디오 묶음은 저장값 라디오)로 돌린다. 다른 행의 성공·설정 떠나기에 사라진다. 나타나면 가장 가까운 쪽으로 보이게 스크롤한다(T87.11). 설정 화면 밖(카드 화질 기억·옛 설정 가져오기)의 설정 파일 쓰기 실패만 B2이고(옛 settings.json 형식 오류처럼 경로 없는 `settings`는 토스트) [다시 시도]는 실패한 호출 그대로를 다시 부른다.
- 쿠키: 파일 쓰기 실패는 [저장] 아래 Notice(제목 C-87-1). 처음 저장의 자동 켜기만 못 쓴 `settings` 실패는 쿠키 사용 스위치 아래 Notice이고 입력칸은 비운다(값은 이미 저장됐다).
- DC-48 ⑤~⑧ 설정: 저장하지 않은 파일 이름 규칙·쿠키 입력은 설정 store에 메모리로만 남아 설정을 떠났다 돌아와도 그대로다(디스크·웹 저장소에 쓰지 않는다). 저장값과 다르면 칸에 '저장 안 됨' 조각(describedby 마지막). 떠날 때 묻지 않는다.
- DC-48 ①~④ 편집기(RE17 뒤집기): 초안(시작·끝 칸 글자, 앞뒤 공백 무시)이 열 때와 다르면 [닫기]·Esc가 초안 버리기 확인(alertdialog)을 띄운다. 왼쪽 secondary danger [적용하지 않고 닫기], 오른쪽 채움 [계속 편집](첫 포커스·Enter·Esc). 같으면 바로 닫는다. 버리면 확인 층이 내려간 뒤 편집 화면을 닫아 포커스가 카드의 [구간 편집…]으로 돌아간다.
- 모든 대화상자에서 Mod+Enter는 아무것도 하지 않는다(편집 화면의 Mod+Enter = [구간 적용하기]가 확인 대화상자 아래로 새지 않게).
## 근거
| 주장 | 등급 | 출처 | 표본·날짜 |
|---|---|---|---|
| 설정 쓰기만 settings 코드·경로, 나머지 코드 유지 | E1 | `crates/shell/tests/services.rs`(T87.1~T87.4) | 2026-12-19 |
| 행 Notice 하나·포커스·B2 없음·떠나면 사라짐·밖 실패는 B2 | E1 | vitest `settings/settings.test.ts`(T87.5~T87.10) | 2026-12-19 |
| 1366×768 마지막 행 Notice 윗변이 뷰포트 안 | E1 | Playwright `e2e/settings.spec.ts` T87.11 | 2026-12-19 |
| 입력 남김·5회 왕복·대화상자 0·웹 저장소 쓰기 0 | E1 | vitest T48.5~T48.8, Playwright T48.5 | 2026-12-19 |
| 바뀜 판정·확인 배치·Esc·Mod+Enter·inert·포커스 | E1 | vitest `receive/RangeEditor.test.ts`·`receive.test.ts`(T48.1~T48.4), Playwright T48.4 | 2026-12-19 |
| 실패는 일으킨 컨트롤 가까이 | E2 | patterns §10.2 원칙, UI 개편 decisions DC-87 | 2026-12 |

최고 등급: E1 / 결정 영향: 중간 / 판정: 채택(잠정).
## 결과
- 코드: `crates/shell/src/error.rs`·`services.rs`, `stores/settings.svelte.ts`, `settingsSave.ts`, `settings/SaveFailedNotice.svelte`·`FileNameTemplateRow.svelte`·`CookieSection.svelte`·`ViewSection.svelte`, `views/SettingsView.svelte`, `receive/RangeEditor.svelte`·`ResolveCard.svelte`·`LegacyNotice.svelte`, `ui/Dialog.svelte`·`ui/Sheet.svelte`(aria-modal 덮어쓰기), `copy/ko.ts`·`errors.ts`, `design/copy/terms.json`(제목 ? 허용 한 줄).
- 문서: patterns §4·§5.2·§10.2·§14.4·키 표, range-editor.md RE17, app.md 구현 중 변경 202.
### 재검증 조건
T87.14·T48.11(VM 낭독: 행 Notice가 alert로 한 번 읽히는지, 확인 대화상자 제목·본문이 읽히는지)에서 어긋나면 다시 본다.
## 대안과 버린 이유
| 대안 | 버린 이유 |
|---|---|
| B2 유지 | 아래쪽 행의 실패가 화면 밖이고 어느 행인지 모른다(patterns §10.2) |
| 실패한 값을 컨트롤에 남김 | 저장되지 않은 값을 저장된 것처럼 보인다(Z7) |
| 설정을 떠날 때 저장하지 않은 입력을 묻기 | 즉시 저장 화면에서 떠나기를 막는 대화상자는 드물고, 입력을 남기면 잃는 것이 없다 |
| 편집기 초안을 늘 버림(옛 RE17) | 찍는 중 실수 한 번에 초안을 잃는다(DC-48) |

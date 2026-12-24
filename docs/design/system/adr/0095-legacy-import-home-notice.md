# 0095 예전 설정 가져오기는 대화상자가 아니라 홈 알림(답할 때까지 실행마다, role 없음 + 제목 한 번 낭독)

상태: 채택(잠정)   날짜: 2026-12-19   관련: D36, ADR-0093, patterns.md §5.2·§11, components.md §2.12

## 맥락
D3(예전 설정 찾음)는 첫 실행에 앱이 스스로 연 모달이었다. 사용자가 시킨 일이 아닌데 화면을 막았고, 320×231 아주 크게에서 내용 띠가 71px로 줄었으며(하네스 `sticky/budget`), 한 번 닫으면(또는 답 없이 앱을 끝내면) 다시 볼 길이 설정 절뿐이었다. 같은 대상을 D3는 '예전 설정', 설정 절은 '이전 버전'으로 불렀다(DF-76). UI 개편 DC-71(AD-42).
## 결정
- 71.1 홈 본문 열의 info 알림(`.legacy-notice`, 열 폭) 하나. 띠 순서 = 주소 줄 → 클립보드 제안 → 카드 → 가져오기 알림 → '다운로드' 절. 내용은 옛 D3 그대로(`dialog.legacy.*`), 동작 [가져오기]·[나중에](secondary sm), ✕ 없음, 모달·포커스 이동·inert 없음. 글자 요소에 role이 없고(Notice `live="announcer"`, 이 알림 하나의 예외) 나타날 때 상주 LiveAnnouncer가 제목만 실행 하나에 한 번 읽는다. 사라질 때 포커스가 안에 있었으면 주소 칸으로.
- 셸 '답함' 표식: 첫 실행에 후보를 찾으면 설정 폴더에 `legacy-pending`을 만든다. 있는 동안은 첫 실행이 아니어도 후보를 다시 찾는다(답 없이 끝냈다 다시 열면 같은 알림). [나중에](`answer_legacy`)·[가져오기](`import_legacy(null)`, 찾지 못했어도)가 지운다.
- 71.2 고르기 없음. 71.3 대상 명사 하나('예전 설정', C-71-1). 71.4 설정 절 유지, 행 라벨은 명사구 "예전 명령줄 버전의 설정"(C-71-2), 옛 라벨 문장은 help 줄.
## 근거
| 주장 | 등급 | 출처 | 표본·날짜 |
|---|---|---|---|
| 모달 0·role 0·단추 둘·포커스 불변·낭독 1회·가져오기 1회·사라질 때 주소 칸 | E1 | vitest `settings/settings.test.ts`(T71.1·T71.2) | 2026-12-19 |
| 답 없이 다시 열면 후보, [나중에]·[가져오기] 뒤 0 | E1 | `crates/shell/tests/services.rs`(T71.3) | 2026-12-19 |
| 홈 ↔ 설정 왕복·새로고침 | E1 | e2e-web `settings.spec.ts`(T71.5) | 2026-12-19 |
| 띠 순서·열 폭 | E1 | 하네스 `home/band-order`, 장면 `home-legacy`·`x-home-legacy-*` | 2026-12-19 |

최고 등급: E1 / 결정 영향: 중간 / 판정: 채택(잠정).
## 결과
- 코드: `receive/LegacyNotice.svelte`(옛 `settings/LegacyFound.svelte` 삭제), `ui/Notice.svelte` `live`, `stores/settings.svelte.ts` `answerLegacyLater`, 셸 `SettingsService::answer_legacy`·`LEGACY_PENDING_FILE`·command `answer_legacy`.
- 문서: patterns §5.1·§5.2·§11, components §2.10·§2.12, content §5.3, README D36 보충.
### 재검증 조건
T71.8 Windows 실기에서 알림이 첫 실행 흐름(로그인 → 홈)을 가리면 자리를 다시 본다.
## 대안과 버린 이유
| 대안 | 버린 이유 |
|---|---|
| 모달 유지 | 시키지 않은 일로 화면을 막고 좁은 창에서 내용 띠를 없앤다 |
| 토스트 | 제때 사라져 답할 기회를 잃는다 |
| inline 알림 그대로 role=status | 목록·본문까지 라이브 영역으로 읽힌다. 제목 한 번이면 충분하다 |

# 0091 설정 구조: 절마다 h2 + 그룹 하나, '고급' 절을 없애고 네이버 로그인 정보는 계정 절의 마지막 펼침 행

상태: 채택(잠정)   날짜: 2026-12-18   관련: ADR-0086, patterns.md §14.4, components.md §2.8, app.md 구현 중 변경 194

## 맥락
설정에서 '고급'만 h2 절 제목 없이 펼침 카드였고 안에 쿠키 하나뿐이었다(DF-54). 쿠키 행은 '저장됨' 글자가 꺼진 스위치 바로 왼쪽에 붙어 켜진 것처럼 읽혔다(DF-56). 앱 로그인을 쓰지 않는 상태(`disabled`)에서는 계정 절이 아예 없었다. 기능 사양 f4가 '알림' 절을 더한다(Q-f4-6). UI 개편 DC-74·DC-79(AD-23).
## 결정
- 74-1 설정은 한 페이지 한 칼럼 세로 스크롤이다. `.settings` 바로 아래 절은 모두 h2 하나 + 그 h2로 `aria-labelledby`된 그룹 하나이고, h2 없는 최상위 펼침은 없다('고급' 절 삭제, 키 `settings.advanced` 삭제).
- 74-2 절 순서 = 저장 위치 → 받기 → 알림(f4) → 보기 → 계정 → 이전 버전 → 정보. f6·f7이 새 절을 만들면 받기와 알림 사이. 절 수 = 이 목록 길이.
- 74-3 네이버 로그인 정보는 계정 절의 마지막 행인 펼침 행 하나다(`Disclosure variant="row"`: 네이티브 `details`, summary가 설정 행 모양 — 라벨 + 아래 설명 한 줄, 삼각형은 조작 칸 자리인 오른쪽 끝, 닫힘 → 오른쪽·열림 → 아래). 앱이 잠기지 않은 모든 인증 상태(`disabled`·`signedIn`·오프라인)에서 정확히 하나이고, `signedIn`이 아니면 계정 절 = h2 + 이 행. 라벨은 지금까지 안쪽 h3였던 같은 글자(`dialog.legacy.item.cookies` "네이버 로그인 정보")다. 로그아웃은 쿠키를 지우지 않는다.
- 74-4 펼침 상태는 접근성 트리에 있다(details의 열림 = Playwright `toBeExpanded`), 펼침 중첩 ≤ 2(쿠키 행 > [값을 찾는 방법]).
- 79-1 '저장됨/저장된 값 없음'은 펼침 행 머리의 라벨 아래 설명 자리 한 곳에만 있다. 안쪽 사용 스위치 행에는 상태 글이 없고, 스위치의 `aria-describedby`가 머리 상태 글이다. 값이 없어 스위치가 꺼진 이유도 이 글이 말한다(`settings.cookie.notSaved` 재사용).
- 79-2 입력칸 라벨 `NID_AUT`·`NID_SES` 그대로, 두 칸은 FieldRow 내용 폭 전폭, 값 보기 단추는 칸 안 오른쪽 끝·`type=password`·붙여넣기 허용, [값을 찾는 방법] 자리 유지. 고대비 글자-테두리 여백은 하네스 `text-inset/tight`(4px)로 잰다.
## 근거
| 주장 | 등급 | 출처 | 표본·날짜 |
|---|---|---|---|
| 설정은 한 칼럼, 관련 설정끼리 한 절 머리 아래 | E3 | Windows 앱 설정 지침 rb-H-01·rb-H-03 | 2026-12 조사 |
| 덜 쓰는 설정은 관련 절 안 Expander로, 한 단계보다 깊게 중첩하지 않는다 | E3 | Windows SettingsExpander rb-H-07 | 2026-12 조사 |
| 비활성 이유는 카드 Description에 | E3 | rb-H-52 | 2026-12 조사 |
| 쿠키를 '계정'에 두는 것 | E2 | 추론(rb-H-01 "관련 설정끼리") | 2026-12-17 |

최고 등급: E3 / 결정 영향: 작음 / 판정: 채택(잠정).
## 결과
- 문서: patterns.md §14.4(그림·섹션 순서·고급 행 → 네이버 로그인 정보 행), components.md §2.8(row 변형·중첩 ≤ 2), content.md(`settings.advanced` 삭제), app.md 구현 중 변경 194.
- 코드: `settings/AccountSection.svelte`(절은 늘, 행은 signedIn만, 마지막 `CookieSection`), `settings/CookieSection.svelte`(펼침 행, 상태 글 머리 한 곳), `ui/Disclosure.svelte`·`vocab.ts`(`row`), `design/ui.css`(`.disclosure-row`), `views/SettingsView.svelte`.
- 검사: `settings.test.ts` "설정 구조(DC-74)"·상태 글 한 곳(T74.1·T79.1 단위), `e2e/settings.spec.ts` DC-74(T74.2·T74.3), 하네스 `settings/section-shape`·`settings/expander-depth`·`settings/cookie-*`(장면 `x-settings-cookie-saved-off`)·`text-inset/tight`(T79.2).
### 재검증 조건
- f4 '알림'·f6·f7 절이 들어올 때 절 순서 기대값(하네스 `verify.spec.ts`의 설정 모양 표와 `settings.test.ts`의 순서 표)을 함께 고친다.
- 설정 수가 늘어 한 칼럼 스크롤이 너무 길다는 관찰이 나오면 절 나눔을 다시 본다(Windows "설정 4~5개" 권고는 지키지 못한다 — 기능 범위 결정이라 이 ADR 밖).
## 대안과 버린 이유
| 대안 | 버린 이유 |
|---|---|
| 왼쪽 목록·탭 탐색 | 절 여섯 앱에 2등급 실물뿐, 1a는 한 칼럼 스크롤 |
| '고급' 절을 제목 붙여 유지 | 항목 하나뿐인 절, 1a는 관련 절 안 Expander |
| 쿠키를 '받기' 절에 | 같은 추론 등급, 받기 절은 f7로 이미 길다 |
| 삼각형을 행 왼쪽에 | 계정 절 첫 단 라벨의 왼쪽 x가 어긋난다(DC-78 같은 x) |
| 상태 글을 안쪽 스위치 행에도 | 머리와 중복, DF-56 원인 |

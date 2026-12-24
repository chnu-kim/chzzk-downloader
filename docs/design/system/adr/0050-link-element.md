# 0050 링크 요소: 이동은 링크, 동작은 단추

상태: 채택(잠정)   날짜: 2026-12-17   관련: ADR-0703, D20, D21, D31, D34, D57, components.md §2.34, patterns.md §14.4·§10.1

## 맥락
웹 페이지(개인정보 처리방침·도움말)와 OS 폴더 열기가 밑줄 유령 단추(`btn-inline`)와 평범한 유령 단추로 그려져, 같은 이동이 화면마다 다른 모양이었다. 고대비에서는 단추 테두리를 받아 3px 간격으로 붙은 상자 줄이 됐다(DF-51). 오픈소스 라이선스 전문을 볼 길이 앱에 없었다(I-139). UI 개편 DC-15·DC-80.
## 결정
- 이동은 링크, 동작은 단추. 링크 = 웹 페이지(개인정보 처리방침, Notice L2 도움말, `/licenses`)와 OS 폴더 열기(설정·로그 폴더). Button variant가 아니라 **링크 요소 하나**(`ui/Link.svelte`, `variant: 'web' | 'folder'`).
- 모양: 강조 글자색(`--accent-ink`, D5 글자용) + **평소부터 밑줄**, 면·테두리·안쪽 여백 없음(상자 왼쪽 = 글자 잉크 시작). 고대비 `LinkText` + 밑줄. 웹 링크는 글자 뒤 바깥 아이콘(`external-link`, 장식), 폴더 링크는 아이콘 없음. 링크 사이 16px 이상([우리 값], `.link-row`). 높이는 누름 하한 `--hit-min`.
- 동작: `role="link"`·`tabindex="0"`(href 없음), Enter로 실행(Space·IME 조합 중 Enter는 아님). 웹 링크는 셸 command로 외부 브라우저에 넘기고 웹뷰 안에서 이동하지 않는다.
- 정보 절 링크 줄에 [오픈소스 라이선스] 웹 링크를 더해 `openWebPage('licenses')`로 Worker `/licenses`를 연다(라벨은 기존 키 `settings.about.licenses`). 표시 조건은 [개인정보 처리방침]과 같다(`features.auth`). 이름·버전·라이선스 한 줄 행은 그대로이고 앱 안 모달·전용 화면은 없다(DC-80).
- 따로 선 링크의 평소 밑줄은 1a 직접 규정이 아니라 rb-A-80(평소 단서 둘 이상) + 고대비 상자 제거 + 폴더 링크 아이콘 없음에서 나온 **우리 판단**이다.
## 근거
| 주장 | 등급 | 출처 | 표본·날짜 |
|---|---|---|---|
| HyperlinkButton = 이동(navigation), 동작은 단추 | E0 | rb-A-79 | 2026-12-17 |
| 링크는 평소에도 색 말고 단서가 하나 더 있어야 한다 | E0 | rb-A-80, WCAG 1.4.1 | 2026-12-17 |
| 문장 안 링크 기본 밑줄 | E0 | rb-A-78 | 2026-12-17 |
| 정보 화면의 의존성 고지는 링크로 | E0 | rb-H-63·64 | 2026-12-17 |
| 실물 고대비 링크 상자 없음, 바깥 아이콘 | E1 | M4·W8·W1 직접 | 2026-12-17 |

최고 등급: E0 / 결정 영향: 중간 / 판정: 채택(잠정).
## 결과
- 문서: components.md §2.34 Link·§1 어휘(`LINK_VARIANT`)·§3 forced, patterns.md §14.4.
- 코드: `ui/Link.svelte`, `vocab.ts` `LINK_VARIANT`, `design/ui.css` `.text-link`·`.link-row`, `Notice.svelte`(L2 도움말), `AboutSection.svelte`(처리방침·라이선스·설정 폴더·로그 폴더), `LoginView.svelte`(처리방침), `lib/licenses.ts` `ABOUT_LICENSE_ITEMS`, 갤러리 `buttons` 절 링크 행.
- 검사: `frontend`(`ui/link.test.ts`·`variants.test.ts`·설정 시험), `e2e-web`(`settings.spec.ts` Enter·주소 불변·command 1회), `worker`(`test/unit/licenses-parity.test.ts`: `/licenses` ⊇ 정보 행 항목, 항목마다 본문), 검증 하네스 `link/forced-box`·`link/gap`.
### 재검증 조건
- D31 '설치 폴더 고지'가 번들에 없는 것(`tauri.conf.json` resources·licenses 없음)은 **결함 열림**(T80.3)이다. crate 고지 조사 결과가 나오면 다시 본다.
- Notice 동작 줄의 [설정 폴더 열기](오류 복구 동작, AppBanners)는 동작 줄 단추로 남겼다. 동작 줄에 링크를 섞을지 정해지면 다시 본다.
## 대안과 버린 이유
| 대안 | 버린 이유 |
|---|---|
| 밑줄 유령 단추를 모든 곳에 | rb-A-79 역할 구분 위반, 고대비 상자(DF-51) |
| 밑줄 없는 파란 글자 | 고대비에서 단서가 색 하나(실물 2 다수지만 1a와 어긋남) |
| 폴더 열기를 단추로 | rb-A-79 navigation 범위 안 |
| 라이선스 앱 안 모달·전용 화면 | 실물 2·1a 표현 모두 약함, 링크 5 대 앱 안 2 |

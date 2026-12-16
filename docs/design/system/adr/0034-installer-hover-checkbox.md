# 0034 Windows 설치기: hover 색은 휴지·누름의 한가운데, [설치]로 적용되는 선택은 확인란

상태: 채택(잠정)   날짜: 2026-12-16   관련: D71, D21, D36, D5, app.md 135

## 맥락
Windows 설치기(NSIS, `app/src-tauri/windows/installer-ui.nsh`·`nsis-cui/`)를 「무색」 모양으로 다시 그리면서 앱에 없는 값 둘이 필요했다. (가) 앱 웹뷰는 hover를 CSS로 거의 쓰지 않아 토큰에 hover 색이 없는데, 설치기의 직접 그린 단추는 포인터 올림 피드백이 없으면 눌리는지 알 수 없다(설치기 시안 심사 d1·d2). (나) 시안은 바로 가기·앱 열기·앱 데이터 지우기를 스위치로 그렸지만, 세 선택은 [설치]·[제거]를 눌러야 적용된다.

「무색」 D21은 테두리 버튼·작업 행·스위치에 hover를 두지 않는다(`E-DESK-R30`). 설치기 hover는 이 규칙과 **충돌**한다. 현행 Windows 플랫폼 지침(WinUI 공통 스타일)은 Button·CheckBox에 PointerOver 상태를 둔다. 근거 우선순위는 현행 표준·플랫폼 지침이 「무색」보다 앞서므로 설치기에서만 D21의 예외를 둔다. 앱 화면의 D21은 그대로다.

## 결정
- hover 색은 새 토큰이 아니라 **휴지 색과 누름 색의 sRGB 채널 평균**으로 만든다(주 단추 #005ED2 / 다크 #1368D6, 테두리 단추 #F4F4F4 / #333333, 위험 테두리 #FFF3F2 / #3E2A28, 확인란 끔 테두리 #6E6E6E / #959595). **확인란 켬 면은 예외**: 라이트는 주 단추와 같은 값(hover #005ED2·누름 #0056C5)이고, 다크는 휴지 색 #1E72E4에 흰색을 섞어 **밝은 쪽**으로 간다(hover 15% #4087E8·누름 8% #307DE6). 다크에서 주 단추처럼 어두워지면 켬 면과 상자 면 #2B2B2B의 대비가 3:1 아래로 떨어졌다(hover #1368D6 2.68:1·누름 #085DC7 2.29:1, 2026-12-16 v1-52438309 리뷰, `theme.rs` `check_hover`·`check_pressed`). 직접 그린 단추·확인란 모두에 둔다(D21의 "테두리 버튼·스위치 hover 없음"의 설치기 예외). 설치기 플러그인(`nsis-cui/src/theme.rs`)에만 있고 앱 CSS에는 없다.
- [설치]·[제거]로 적용되는 선택은 **확인란**이다: 정사각 **20 DIP**(WinUI `CheckBoxSize`), 반경 4(WinUI `ControlCornerRadius`), 켬 = accent 채움 + 흰 체크, 끔 = 면 + 1px `--border-strong` 테두리, 누름 영역은 행 전체(478 × 36 DIP), Space로 토글, 접근성 이름 = 보이는 라벨, 포커스 링은 D36의 링 규칙(2px, 키보드로 왔을 때만), 고대비는 시스템 표준 그리기. 스위치는 즉시 적용되는 설정에만 쓴다.
- 대비(내 계산, WCAG 상대 휘도): 끔 테두리 #808080 대 면 #FFFFFF 3.95:1, 다크 #868686 대 #2B2B2B 3.89:1, 켬 채움 #0067DF 대 #FFFFFF 5.24:1, 다크 #1E72E4 대 #2B2B2B 3.09:1, 흰 체크 대 채움 5.24:1·4.58:1. 다크 켬 hover #4087E8 3.94:1·누름 #307DE6 3.51:1(흰 체크 3.59:1·4.04:1). 모두 1.4.11의 3:1 이상이고, 단위 테스트 `checked_fill_contrast_all_states`가 휴지·hover·누름 × 상자 면·창 바탕을 고정한다.

## 근거
| 주장 | 등급 | 출처 | 표본·날짜 |
|---|---|---|---|
| 스위치는 즉시 적용되는 설정, 확인 단추로 적용하는 선택은 확인란 | E0 | Windows apps 지침 "Toggle switches"(learn.microsoft.com, 전문), MSIX App Installer "Launch when ready" 확인란 | 2026-12-16 |
| Windows 확인란 상자는 20, 반경 4 | E0 | WinUI `microsoft-ui-xaml` `CheckBox_themeresources.xaml`(`CheckBoxSize` 20, `CheckBoxGlyphSize` 12, 커밋 8463f451, 2026-05-30)·`CornerRadius_themeresources.xaml`(`ControlCornerRadius` 4). 참고: Fluent 2 웹(React) Checkbox는 보통 16·큰 것 20, 반경 `borderRadiusSmall`(`useCheckboxStyles.styles.ts`, 커밋 d2375b24) | 2026-12-16 직접 열람 |
| Button·CheckBox에는 포인터 올림(PointerOver) 상태가 있다 | E0 | WinUI `Button_themeresources.xaml`(`ButtonBackgroundPointerOver`·`AccentButtonBackgroundPointerOver`), `CheckBox_themeresources.xaml`(`UncheckedPointerOver`·`CheckedPointerOver` 시각 상태, `CheckBoxCheckBackgroundFillUncheckedPointerOver`) | 2026-12-16 직접 열람 |
| 확인란 테두리·채움은 3:1, 누름 영역 24×24 이상, 이름 = 라벨, Space 토글 | E0 | WCAG 2.2 1.4.11·2.5.8, WAI-ARIA APG Checkbox | 2026-12-16 |
| 설치기 마침 화면 "실행" 선택은 확인란이 관례 | E1 | VS Code·Inno Setup·NSIS MUI 마침 화면 관례(실물 캡처에서 옵션 화면을 찍은 것은 국내 설치기 한 곳의 통계 동의 확인란뿐이라 참고 수준) | 2026-12-16 |
| 직접 그린 단추에 hover가 없으면 누를 수 있는지 알기 어렵다 | E1 | 설치기 시안 심사 d1·d2(app.md 135) | 2026-12-16 |
| 휴지·누름 사이 값은 새 색 계열을 들이지 않는다 [취향] 확인: D62 과업 V2 옆 관찰 | E1 | 사용자 결정(설치기 결정 15) | 2026-12-16 |

최고 등급: E0 / 결정 영향: 작음 / 판정: 채택(잠정). 설치기에만 닿고 앱 토큰·D21은 그대로다. 상자 20은 Windows 플랫폼 값을 따랐다(Fluent 2 웹 보통 크기 16이 아니라). 설치기 결정 27의 "상자 16"을 이 값으로 고쳤다.
## 결과
- 코드: `app/src-tauri/windows/nsis-cui/src/theme.rs`(팔레트 hover 값), `ui.rs`(확인란 그리기 `K::Check`, 상자 `r(…, 20.0, 20.0)`, 반경 `4.0 * s`).
- 문서: README D71(D21과의 충돌을 적는다), app.md 구현 중 변경 135.
- gate: `nsis-plugin`(fmt·clippy·테스트·재현성), `scripts-test`. `design-shots`는 앱 화면이 아니라 변화 없음.
### 재검증 조건
- 앱 웹뷰에 hover 토큰을 들이면(새 ADR) 설치기 값을 그 토큰으로 바꾼다.
- 고대비·다크·175%에서 확인란 체크가 2px 미만으로 뭉개지면 체크 선 두께를 다시 본다(하네스 shots).
- WinUI가 `CheckBoxSize`·`ControlCornerRadius`를 바꾸면 따라 바꾼다.
- 다크 켬 채움 대비(3.09:1)가 3:1 아래로 떨어지는 토큰 변경이 있으면 다시 잰다.
## 대안과 버린 이유
| 대안 | 버린 이유 |
|---|---|
| 스위치 유지(시안 그대로) | [설치]를 눌러야 적용되는 선택이라 Windows 지침과 어긋난다(사용자 지적) |
| 상자 16(Fluent 2 웹 보통 크기, 「무색」 `--radio-size`) | 설치기는 Win32 창이고 Windows 플랫폼(WinUI) 값은 20이다. 플랫폼 지침이 「무색」·웹 값보다 앞선다 |
| hover 없음(D21 그대로) | 플랫폼 지침(WinUI PointerOver)과 어긋나고, 직접 그린 단추가 눌리는지 알 수 없다는 심사 지적을 풀지 못한다 |
| hover에 투명 오버레이(검정 4%) | 다크에서 대비가 반대로 가고 색 계열이 늘어난다 |

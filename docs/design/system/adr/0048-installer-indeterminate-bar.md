# 0048 Windows 설치기: 끝을 모르는 단계는 움직이는 불확정 막대(정지 줄무늬 예외)

상태: 채택(잠정)   날짜: 2026-12-16   관련: D72, D40, D23, P-1, components.md §2.20, ADR-0024, app.md 135

## 맥락
설치기의 WebView2 런타임 설치 단계(부트스트래퍼 실행)는 진행 값을 주지 않아 끝을 모른다. 처음 사양은 막대를 그 자리에 멈추고 상태 줄의 경과("1분째")만 바꿨다. 결정 막대가 몇십 초 동안 멈춰 있으면 설치가 멈춘 것처럼 보인다. 「무색」은 총량을 모르는 막대(`value: null`)와 연결 대기(`waiting`, D40)를 **정지한 줄무늬**로 그리고 이동 애니메이션을 두지 않는다(components.md §2.20, "정지가 기본"). 앱 작업 행은 퍼센트·받은 양·상태 줄이 함께 있어 정지 줄무늬로도 진행 중임이 전해지지만, 설치기 진행 창은 그 단계에서 막대와 상태 줄 하나뿐이다.

코드: `app/src-tauri/windows/nsis-cui/src/progress.rs`(`indeterminate`·`sweep`), `ui.rs`(`paint_progress`, 퍼센트 칸 `pct_el`, 작업 표시줄 TBPF_INDETERMINATE), `installer-ui.nsh`(`cuiStepWv2InstallElapsedSec`).

## 결정
- 설치기에서 끝을 모르는 단계(`wv2-install`, 그리고 2026-12-18부터 옛 MSI 지우기 `msi`)는 **움직이는 불확정 막대**다: 막대 폭 40%의 accent 조각이 2초에 한 번 왼쪽에서 오른쪽으로 지나간다(트랙은 그대로). 「무색」의 정지 줄무늬(`waiting`·`value: null`)는 설치기에서 쓰지 않는다.
- 불확정 구간에서는 **퍼센트 칸을 만들지 않는다**(가짜 퍼센트 금지, 퍼센트와 함께 쓰지 않음). 작업 표시줄은 TBPF_INDETERMINATE.
- 움직임 줄이기(SPI_GETCLIENTAREAANIMATION 꺼짐)에서는 조각을 움직이지 않고 채움을 그 자리에 둔 정지 막대 + 10초마다 바뀌는 경과 줄(`cuiStepWv2InstallElapsedSec`, "{elapsed}째")로 대신한다.
- 고대비에서는 표준 마키가 그려지지 않는 경우가 있어 시스템 색으로 직접 그린다(창 글자 색 1px 각진 테두리 + 강조 색 조각).
- 앱(웹뷰)의 ProgressBar 규칙(components.md §2.20)은 바꾸지 않는다.

## 근거
| 주장 | 등급 | 출처 | 표본·날짜 |
|---|---|---|---|
| 끝나는 시간을 모르면 불확정 ProgressBar를 쓴다. 불확정 ProgressBar는 움직이는 애니메이션이다 | E0 | Windows apps "Guidelines for progress controls"(learn.microsoft.com, 갱신 2026-07-09, 불확정 막대 예시 GIF), WinUI `ProgressBar.IsIndeterminate` | 2026-12-16 직접 열람 |
| 결정 막대가 멈춘 것처럼 보여 사용자가 잠겼다고 오해할 때만 불확정 막대를 쓴다. 불확정 막대와 퍼센트·남은 시간을 함께 쓰지 않는다 | E0 | Win32 UX Guidelines "Progress Bars"(보관 지침, Windows 7 기준) | 2026-12-16 전문 재확인 |
| 애니메이션 효과 끔 설정을 존중한다 | E0 | WCAG 2.2 2.3.3, SPI_GETCLIENTAREAANIMATION | 2026-12-16 |
| 실제 설치기도 준비 단계에서 움직이는 불확정 막대를 쓴다 | E1 | 미국 빅테크 온라인 설치기 실물 캡처 한 곳(Windows 10 VM) | 2026-12-16 |

최고 등급: E0 / 결정 영향: 작음 / 판정: 채택(잠정). 설치기에만 닿는다. P5("정지가 기본")의 설치기 예외다.
## 결과
- 코드: `nsis-cui/src/progress.rs`(`indeterminate`·`sweep`, SWEEP_SECS 2), `ui.rs`(`paint_progress`·`pct_el`·작업 표시줄), `fmt.rs`(`elapsed`), `installer-ui.nsh`(`cuiStepWv2InstallElapsedSec`).
- 문서: README D72, app.md 구현 중 변경 135 (아).
- gate: `nsis-plugin`(`indeterminate_stages`·`sweep_moves_and_clips`·`elapsed_text` 단위 테스트). `design-shots`는 앱 화면이 아니라 변화 없음.
### 재검증 조건
- Narrator가 불확정 막대를 어떻게 읽는지 실측(설치기 위험 목록의 Narrator 항목)해 값 없는 막대 낭독이 어색하면 이름·설명을 고친다.
- 새 문구 `cuiStepWv2InstallElapsedSec`는 사용자 확인 전이다. 확인에서 바뀌면 문구만 바꾼다.
- 값 없는 다른 단계를 불확정으로 넣으면 같은 규칙을 넓힌다(움직임 끔 경과 줄 문구가 단계마다 필요). 2026-12-18 `msi`(msiexec `/x /passive`를 기다림)를 넣었다: 경과 줄 `cuiStepRemoveOldElapsed`·`cuiStepRemoveOldElapsedSec`, app.md 구현 중 변경 137 (마). `un-files`도 단계 안 진행 값은 없지만 우리가 쓴 파일 몇 개만 지우는 짧은 단계라 넣지 않았다(시간은 따로 재지 않았다).
## 대안과 버린 이유
| 대안 | 버린 이유 |
|---|---|
| 「무색」 정지 줄무늬(`value: null`) | 진행 창에 막대와 상태 줄뿐이라 정지 줄무늬는 멈춘 것과 구별되지 않는다. 플랫폼 지침의 불확정 막대는 움직인다 |
| 막대를 멈추고 경과만 바꿈(처음 사양) | 결정 막대가 멈춘 것처럼 보이는 바로 그 경우다(Win32 Progress Bars) |
| 가짜 진행(시간에 따라 천천히 차는 막대) | 실제 값이 아니다. 「무색」 P-1·D23과 Win32 지침 모두 금지 |

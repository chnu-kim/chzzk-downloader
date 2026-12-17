# 0053 Skeleton: 고대비 채움, 칸마다 같은 자리·높이, 절 단위 aria-busy

상태: 채택(잠정)   날짜: 2026-12-17   관련: D2, D35, components.md §2.22·§3, patterns.md, platform.md §20

## 맥락
고대비에서 Skeleton은 `GrayText` 테두리 상자라 꺼진 컨트롤로 읽혔고, `CanvasText` 테두리만 있는 빈 상자는 입력칸처럼 보였다(W3 실물). 설정 불러오는 중에는 모든 행이 같은 80×28 상자였다가 불러온 뒤 행 높이·컨트롤 자리가 바뀌었고(DF-X12), 플랫폼의 처음 값이 `linux`라 Windows·macOS에서도 Linux 전용 모양 행이 잠깐 그려졌다. UI 개편 DC-24.
## 결정
- **24-1** 고대비에서 Skeleton은 테두리 없는 `CanvasText` 채운 면이다.
- **24-2** 불러오는 중 Skeleton은 칸마다 불러온 뒤 컨트롤과 같은 자리·높이다. Select 자리는 Select 높이·오른쪽 끝·묶음 폭(ADR-0051), 스위치 자리는 스위치 크기(Windows는 상태 글자 칸까지, ADR-0052), 파일 이름 규칙 행은 전폭 입력 + 예시 줄, 라디오 줄은 숨긴 꺼진 RadioGroup으로 폭·높이를 잡는다. 라벨·도움말·절 제목은 진짜 글자. `aria-busy`는 값 칸을 담는 Surface 단위이고 절 제목(h2)은 그 밖이다.
- **24-3** 플랫폼의 처음 값은 "모름"이고, 모르는 동안 OS 전용 행은 자리도 그리지 않는다.
## 근거
| 주장 | 등급 | 출처 | 표본·날짜 |
|---|---|---|---|
| 고대비 `GrayText`는 비활성 UI의 색이다 | E0 | rb-A-119(1a) | 2026-12-17 |
| 불러오는 중 자리는 결과의 구조를 미리 보인다 | E0 | rb-X-v10, rb-A-117·118(웹 1a) | 2026-12-17 |
| 실물: 고대비 Skeleton 검정 채움 | E1 | 실물 W2 직접 | 2026-12-17 |
| 결함: CanvasText 테두리 빈 상자가 입력칸처럼 보인다 | E1 | 실물 W3 직접 | 2026-12-17 |
| 결함: 모든 행 같은 상자, 불러온 뒤 높이 변화 | E1 | 하네스 `x-settings-loading` | 2026-12-17 |

최고 등급: E0 / 결정 영향: 중간 / 판정: 채택(잠정).
## 결과
- 문서: components.md §2.22·§3 forced 표, platform.md §20(플랫폼 모름).
- 코드: `ui/Skeleton.svelte`(variant `select`·`switch`, `sizer`·`ghost`), `vocab.ts`(Skeleton variant 목록), `design/ui.css` `.skeleton-*`, `stores/platform.svelte.ts`(`known`), `views/SettingsView.svelte`·`settings/SettingsSection.svelte`·`settings/ViewSection.svelte`·`settings/FileNameTemplateRow.svelte`(예시 줄 자리).
- 검사: `frontend`(`display.test.ts`, `settings.test.ts` 자리 수·`aria-busy`·플랫폼별 행 수), 검증 하네스 `state/placeholder-like-disabled`·`layout/load-shift`·`a11y/busy`·`a11y/busy-stuck`·`layout/os-row`(장면 `x-settings-loading-windows`, selftest 쌍둥이).
- 24-1의 `forced-color-adjust: none`은 쓰지 않았다(`design-lint` DL8, `G-A11Y-OS3`). 작성자가 준 시스템 색 `CanvasText`는 forced에서도 그대로 남아 같은 채움이 된다(app.md 구현 중 변경 141).
### 재검증 조건
- Windows VM 고대비 검정·흰 두 테마 실기에서 채움이 보이지 않거나 글자 받침이 겹치면 다시 본다.
## 대안과 버린 이유
| 대안 | 버린 이유 |
|---|---|
| `GrayText` 테두리(현행) | 꺼진 컨트롤로 읽힌다 |
| 고대비에서 숨김 | 불러오는 중이라는 단서가 사라진다 |
| `Highlight` 채움 | 누를 수 있는 것으로 읽힌다 |
| 모든 칸 같은 상자 | DF-X12, 불러온 뒤 자리가 바뀐다 |
| 설정 전체 스피너 | 구조를 아는 곳에서 단서를 버린다 |
| 처음 값을 다른 OS로 | 그 OS 아닌 곳에서 같은 결함 |

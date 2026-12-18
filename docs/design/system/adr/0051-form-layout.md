# 0051 폼 배치: 카드 폼 라벨은 위, 설정 행 컨트롤은 오른쪽 끝, 같은 묶음 Select는 같은 폭

상태: 채택(잠정)   날짜: 2026-12-17   관련: ADR-0013, ADR-0014, ADR-0009, D24, components.md §2.5·§2.7·§2.17·§2.26, patterns.md §6.2

## 맥락
카드 폼(FieldRow)은 라벨 열 `--label-w` 80을 두고 넓은 폭에서만 라벨을 왼쪽에 두었다. 720 안팎에서 값 칸이 눌리고(하네스 `layout/squeezed`), 좁은 레이아웃과 넓은 레이아웃의 배치가 달라 같은 카드가 폭마다 다른 모양이었다(DF-83). 라디오 행은 긴 라벨이 감기면 둘째 줄이 점 밑으로 들어가고 오른쪽 크기 글자가 행 가운데로 떠(`layout/choice-detached`), Select는 각자 가장 긴 선택지 폭이라 잇단 행마다 왼쪽 변이 들쭉날쭉했고 ▾가 상자 밖으로 나간 화면이 있었다(`layout/select-arrow`). UI 개편 DC-21(21-1~21-4).
## 결정
- **21-1** 카드 폼(FieldRow) 라벨은 모든 폭에서 컨트롤 위, 라벨 아래 `--space-8`, 라벨 왼쪽 변 = 값 칸 왼쪽 변. 라벨 열(`--label-w`)은 앱에서 쓰지 않는다(토큰은 Worker 관리 페이지가 쓰므로 남긴다).
- **21-2** 설정 행(SettingsRow)은 라벨 왼쪽·컨트롤 오른쪽 끝 한 줄, 줄이 모자라 내려가면 컨트롤이 라벨 왼쪽 변에서 시작한다(ADR-0049와 함께 들어간 규칙을 여기서 확정).
- **21-3** 라디오 점은 라벨 첫 줄 가운데, 긴 라벨은 라벨 시작 x로 내어쓰기, 오른쪽 보조 글자(trailing)는 라벨 첫 줄 윗변에. trailing이 넓어 라벨 칸이 본문 폭 절반보다 좁아질 때만 trailing이 라벨 아래 줄 라벨 시작 x로 내려간다(라벨이 한 글자씩 감기지 않게, 설정 행 라벨 `flex: 1 1 50%`와 같은 기준).
- **21-4** Select는 자기 내용 폭이고 ▾는 상자 안이다. 한 Surface 안에서 Select 하나만 든 행이 잇달으면 그 묶음은 가장 넓은 Select 폭을 함께 쓴다(칸 폭이 상한, 넘치면 말줄임).
## 근거
| 주장 | 등급 | 출처 | 표본·날짜 |
|---|---|---|---|
| 폼 라벨은 위가 기본, 왼쪽 열은 같은 종류·같은 폭 칸일 때만 | E0 | rb-A-105(웹·MS forms 1a) | 2026-12-17 |
| 라벨과 컨트롤 사이 8epx | E0 | muse-audit-a-16(1a) | 2026-12-17 |
| 라디오·선택 컨트롤 배치 | E0 | rb-A-106·107(1a), rb-A-109(1a 보조) | 2026-12-17 |
| 실물: 라벨 위, 세 드롭다운 같은 폭 | E1 | 실물 E2 직접 | 2026-12-17 |
| 실물: 설정 카드는 라벨 왼쪽·컨트롤 오른쪽 끝 한 줄 | E1 | 실물 M4 직접 | 2026-12-17 |
| 결함 화면: 라벨 11줄·Select 28px 들여씀, ▾ 상자 밖 | E1 | 하네스 `surface-light`·`radio-light`·`select-light` | 2026-12-17 |

최고 등급: E0 / 결정 영향: 중간 / 판정: 채택(잠정). macOS HIG의 폼 정렬은 조사하지 않았다(한계).
## 결과
- 문서: components.md §2.5·§2.7·§2.17·§2.26, patterns.md §6.2, foundations.md §5.2(`--label-w` 설명).
- 코드: `design/ui.css` `.fieldrow`·`.choice`·`.select-wrap`, `app/src/styles/layout.css` 좁은 레이아웃 두 블록, `ui/selectGroup.ts`(Surface가 거는 action), `ui/Surface.svelte`.
- 검사: `frontend`(`selectGroup.test.ts`), `e2e-web`(`forms.spec.ts` T21.4·T21.5), 검증 하네스 `layout/label-above`·`layout/choice-hang`(selftest 쌍둥이)과 기존 `layout/squeezed`·`layout/choice-detached`·`layout/select-arrow`.
### 재검증 조건
- macOS HIG 폼 정렬 조사가 1a로 라벨 왼쪽 정렬을 요구하면 macOS 분기를 다시 본다.
- 같은 묶음 Select 폭을 JS로 맞추는 방식은 CSS subgrid·`field-sizing`이 하한 브라우저(foundations §11) 전부에 들어오면 CSS로 옮긴다.
## 대안과 버린 이유
| 대안 | 버린 이유 |
|---|---|
| 라벨 열 80 유지 + 줄바꿈 | DF-83, 값 칸이 눌린다 |
| 폭에 따라 위/왼쪽 전환(현행) | 같은 카드가 폭마다 다른 모양 |
| 설정 행도 라벨 위 | 1a·실물 모두 설정 행은 한 줄 |
| Select 폭 = 각자 가장 긴 선택지 | E2 실물과 어긋나 행마다 왼쪽 변이 들쭉날쭉 |
| Select 늘 열 전폭·고정 폭 상수 | 짧은 값에 빈 상자, 글자 크기와 어긋남 |
| 라디오 라벨 말줄임 | 1.4.10 위험 |

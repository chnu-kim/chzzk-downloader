# 디스플레이 라디오 줄의 맞춤 (2026-12-30)

설정 › 디스플레이에서 글자 크기 줄과 테마 줄의 동그라미가 위아래로 맞지 않는다(5·18·18px, Windows 글꼴로 잰 값). 칸 너비가 글자 길이를 따라가고 두 줄이 오른쪽 끝에 맞춰져 있어서다. 다른 앱의 실제 화면은 보지 않았고 글로만 조사했다. 인용은 원문 페이지를 받아 그 문장이 있는지 대조했다.

| 정할 것 | 본 사례 | 그렇게 한 이유 | 이유의 종류 | 출처 | 우리에게 맞는가 | 반대 근거 |
|---|---|---|---|---|---|---|
| 가로로 놓은 라디오의 칸 너비 | Apple: 가장 긴 이름에 맞춘 너비를 모든 칸에 똑같이 쓴다 | 이유 설명 없음. 간격을 고르게 하라고만 한다 | 공식 지침 | https://developer.apple.com/design/human-interface-guidelines/toggles "Measure the space needed to accommodate the longest button label, and use that measurement consistently" | 맞음. 이름이 모두 짧고 두 줄이 붙어 있다 | 없음(같은 글에서 찾아봄) |
| 두 줄의 시작선 | Windows: 같은 수준의 컨트롤은 왼쪽을 맞춘다 | 왼쪽에서 오른쪽으로 읽으므로 세로로 훑기 쉽다 | 공식 지침 | https://learn.microsoft.com/en-us/windows/win32/uxguide/vis-layout "Controls that are peers to each other should be left-aligned" | 맞음. 두 줄은 같은 수준이고 같은 부품이다 | Windows 7 때 글이다. 같은 글은 창 오른쪽 끝에 맞춘 컨트롤에는 오른쪽 맞춤도 된다고 한다 |
| 두 줄의 시작선 | Apple: 요소를 맞춘다 | 훑기 쉽고, 맞춘 것끼리 관련 있어 보인다 | 공식 지침 | https://developer.apple.com/design/human-interface-guidelines/layout "Align elements to make them easier to scan" | 맞음 | 없음(같은 글에서 찾아봄) |
| 두 줄의 시작선 | JetBrains: 이웃한 입력칸의 왼쪽을 맞춘다 | 이유 설명 없음 | 공식 지침 | https://plugins.jetbrains.com/docs/intellij/layout.html "align their input boxes on the left side" | 맞음. 우리는 두 줄이 바로 이웃한다 | 같은 글: 라벨 길이가 두 배 넘게 다르면 맞추지 않는다. 라벨 바로 옆에 붙일 때 문제이고, '글자 크기'와 '테마'가 이 경우에 가깝다 |
| 묶음을 오른쪽에 둘지 라벨 옆에 둘지 | Windows 설정 카드: 컨트롤을 카드 오른쪽에 둔다 | 일관되고 접근하기 쉬운 배치라고만 한다 | 공식 지침 | https://learn.microsoft.com/en-us/windows/apps/design/app-settings/guidelines-for-app-settings "an action control aligned to the right side of the card" | 맞음. 우리 설정의 스위치·선택 칸·단추가 모두 오른쪽이다 | 라벨과 멀면 연결이 약해진다: https://www.nngroup.com/articles/gestalt-proximity/ "elements separated by whitespace are perceived as being less related" |
| 가로로 둘지 세로로 둘지 | Windows, Fluent, NN/g: 세로를 권한다 | 가로는 읽기와 번역이 어렵다 | 공식 지침 | https://learn.microsoft.com/en-us/windows/win32/uxguide/ctrl-radio-buttons "Horizontal alignment is harder to read and localize." | 일부. 이름이 셋이고 2~5자라 가로로도 한눈에 보인다(내 추론). 세로로 두면 두 줄이 여섯 줄이 된다 | Fluent는 좁은 자리에서는 가로도 된다고 한다: https://fluent2.microsoft.design/components/web/react/core/radiogroup/usage "work well in crowded layouts to save space" |

## 이 화면에서 정한 것
| 측면 | 이 화면에서 정하는 것 | 조사한 줄 |
|---|---|---|
| 종류 | 라디오를 그대로 쓴다 | 해당 없음: settings-structure.md의 '모양의 부품'에서 정했다 |
| 순서 | 선택지 차례 | 해당 없음: 바꾸지 않는다 |
| 이름 | 선택지 이름 | 해당 없음: 바꾸지 않는다 |
| 배치와 맞춤 | 칸 너비, 두 줄의 시작선, 묶음의 자리 | 가로로 놓은 라디오의 칸 너비; 두 줄의 시작선; 묶음을 오른쪽에 둘지 라벨 옆에 둘지; 가로로 둘지 세로로 둘지 |
| 모양과 상태 | 고른 칸의 면 | 해당 없음: 색과 모양은 그대로이고 너비만 칸을 따른다 |
| 처음과 다시 열 때 | 불러오는 동안의 자리 표시 | 해당 없음: 같은 부품으로 자리를 잡아 너비가 함께 바뀐다 |
| 좁은 창 | 자리가 모자라면 아래 줄로 넘긴다 | 해당 없음: 지금 규칙 그대로다 |
| 키보드와 초점 | 방향키와 초점 테두리 | 해당 없음: 바꾸지 않는다 |
| 오류와 빈 경우 | 저장 실패 안내 | 해당 없음: 바꾸지 않는다 |

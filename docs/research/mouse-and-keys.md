# 마우스 옆 단추와 자주 쓰는 조작 (2026-12-28)

마우스 옆 단추(4번·5번)로 뒤로·앞으로 가기와, 같은 성격의 조작을 함께 조사했다. 원문은 직접 열어 확인했다. 실제 제품을 눌러 본 것은 아니다.

조사할 때의 앱(0.26.0): 마우스 옆 단추는 처리하는 코드가 없다. `Alt+←/→`·`F5`·`Ctrl+R`은 웹뷰의 기본 동작을 막기만 한다(`app/src/lib/guards.ts`). 뒤로 가는 방법은 Esc와 화면의 단추뿐이고 앞으로 가기는 없다.

| 정할 것 | 본 사례 | 그렇게 한 이유 | 이유의 종류 | 출처 | 우리에게 맞는가 | 반대 근거 |
|---|---|---|---|---|---|---|
| 옆 단추로 뒤로·앞으로 | Windows 앱 지침(마우스 뒤로 단추를 뒤로 가기 입력으로 적는다) | 사용자는 뒤로 가기가 바로 앞 위치로 갈 것으로 기대한다 | 공식 지침 | https://learn.microsoft.com/en-us/windows/uwp/ui-input/back-navigation | 맞다. 홈·내 파일·설정과 채널을 오간다 | 지침의 구현 설명은 옛 UWP 앱 기준이다. 옆 단추가 없는 마우스도 많다 |
| Alt+← · Alt+→ | 같은 지침, Windows 탐색기 | 이 키에 기대는 사람은 뒤로와 앞으로를 둘 다 기대한다 | 공식 지침 | https://learn.microsoft.com/en-us/windows/uwp/ui-input/back-navigation | 맞다. 옆 단추가 없어도 같은 일을 할 수 있다. 글 칸 안에서는 지금처럼 가로채지 않는다 | 없음 |
| 다운로드 창이 떠 있을 때 | 우리 규칙(창 뒤의 화면이 바뀌면 초안이 사라진다) | 잘못 눌러 정하던 구간을 잃지 않게 한다 | 내 추론 | `app/src/lib/components/app/GlobalShortcuts.svelte` | 창이 떠 있으면 아무 일도 하지 않는다 | 뒤로 가기로 창이 닫히길 기대할 수 있다 |
| F5 · Ctrl+R | Windows 표준 단축키(지금 창 새로고침) | 앱 화면을 다니지 않고 흔한 동작을 바로 부른다 | 공식 지침 | https://support.microsoft.com/en-us/accessibility/windows/keyboard-shortcuts-in-windows · https://learn.microsoft.com/en-us/windows/apps/develop/input/keyboard-accelerators | 맞다. 채널 화면의 새로고침 단추와 같은 일만 하고 앱을 다시 띄우지 않는다 | 없음 |
| 내 파일을 프리미어 등으로 끌어 놓기 | Windows 끌어 놓기 지침 | 앱 사이에 자료를 옮기는 익숙한 동작이다 | 공식 지침 | https://learn.microsoft.com/en-us/windows/apps/develop/data/drag-and-drop · https://github.com/crabnebula-dev/drag-rs | 편집자에게 맞다. 새 라이브러리와 실제 프리미어 확인이 필요하다 | 끌기는 실수가 잦고 힘들 수 있다(https://www.nngroup.com/articles/drag-drop/) |
| 내 파일 두 번 눌러 열기 | Windows 탐색기 관례 | 공식 설명을 찾지 못했다 | 못 찾음 | 없음 | 맞을 것으로 보인다. 지금 행에는 폴더 단추만 있다 | 눈에 보이는 단추 없이 숨은 동작만 두면 우리 규칙(모든 동작에 버튼)에 어긋난다 |
| 카드 오른쪽 클릭 메뉴 | Apple·NN/g | 메뉴는 눈에 띄지 않아 부차적인 동작에만 쓰고, 같은 동작이 화면에도 있어야 한다 | 연구 | https://developer.apple.com/design/human-interface-guidelines/context-menus · https://www.nngroup.com/articles/contextual-menus-guidelines/ | 지금은 맞지 않다. 카드의 동작이 이미 단추로 보이고, 우리 규칙도 만들지 않는다(`docs/design/system/platform.md` 4.3) | 오른쪽 클릭을 먼저 해 보는 사람은 반응이 없다고 느낄 수 있다 |

공통 근거: 빠른 조작은 몰라도 쓰는 데 지장이 없는 추가 방법이어야 한다(https://www.nngroup.com/articles/ui-accelerators/).

확인한 것(2026-12-30): Windows의 실제 앱 창에 옆 단추 창 메시지를 보내면 화면까지 전해지고 뒤로·앞으로가 동작한다.

확인하지 못한 것: 실물 마우스로 누르기, 마우스 제조사 프로그램이 다른 신호로 바꿔 보내는 경우(Alt+화살표와 BrowserBack·BrowserForward 키는 받는다), macOS와 Linux.

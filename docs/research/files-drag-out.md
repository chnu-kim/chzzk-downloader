# 내 파일을 편집 프로그램으로 끌어 놓기 (2026-12-30)

지금은 내 파일의 줄에서 폴더 단추를 눌러 탐색기를 열고, 거기서 파일을 프리미어 등으로 끌어야 한다. 앱에서 바로 끌어 놓게 하려고 조사했다. 원문은 직접 열어 확인했다. 다른 앱의 실제 화면은 보지 않았고 글로만 읽었다.

| 정할 것 | 본 사례 | 그렇게 한 이유 | 이유의 종류 | 출처 | 우리에게 맞는가 | 반대 근거 |
|---|---|---|---|---|---|---|
| 앱에서 바로 끌게 할지 | Splice 데스크톱: 내려받은 소리를 앱에서 작곡 프로그램의 타임라인으로 바로 끈다 | 작업 프로그램 옆에 두고 흐름을 끊지 않게 한다 | 만든 팀 | https://support.splice.com/en/articles/8652634-how-do-i-add-samples-to-my-daw · https://splice.com/blog/desktop-update-v5-october-2023/ "drag-and-drop into your project without skipping a beat" | 맞다. 내려받은 파일을 편집 프로그램에 넣는 같은 일이다 | 소리는 여러 번 미리 듣고 고르지만 우리는 하루에 몇 개다. 폴더 단추로도 같은 일을 할 수 있다 |
| 앱에서 바로 끌게 할지 | Chrome: 다운로드 목록에서 파일을 끈다 | 변경 기록에 이유가 없다 | 못 찾음 | https://chromeunboxed.com/chrome-nixes-download-schedule-feature-adds-drag-and-drop-support-to-new-download-bubble/ | 다운로드한 것을 끄는 동작을 이미 해 본 사람이 있다 | 없음(같은 글에서 찾아봄) |
| 받는 쪽 | Premiere: 탐색기의 파일을 프로젝트 패널과 타임라인으로 끈다 | 이유 설명 없음. 방법으로만 안내한다 | 공식 지침 | https://helpx.adobe.com/in_hi/premiere-pro/how-to/import-file-directly.html "drag them directly into the Project panel" | 맞다. 탐색기와 같은 형식으로 넘기면 된다 | Premiere를 관리자 권한으로 켜면 탐색기에서도 끌리지 않는다(https://community.adobe.com/questions-729/drag-and-drop-files-not-working-1371567). 우리도 같을 것이다 |
| 어디를 잡는가 | NN/g: 손잡이 아이콘과 커서 바꾸기 두 가지 | 끌 수 있다는 것과 끌면 무엇이 되는지를 함께 알려야 한다 | 연구 | https://www.nngroup.com/articles/drag-drop/ "grab-handle icons and cursor changes" | 둘 다 시안으로 비교한다 | 같은 글: 손잡이 아이콘은 만든 사람 생각만큼 널리 통하지 않고, 메뉴 아이콘과 헷갈린다 |
| 줄의 다른 단추와 부딪히는지 | NN/g: 손잡이는 옆의 단추를 건드리지 않고 잡을 안전한 자리다 | 잘못 누르지 않게 한다 | 연구 | https://www.nngroup.com/articles/drag-drop/ "a safe target to click and drag without activating other nearby controls" | 우리 줄은 눌러도 아무 일이 없고 단추는 폴더 하나다. 줄 전체를 잡아도 부딪히지 않는다 | 줄에 단추가 늘면 다시 본다 |
| 끄는 동안의 그림 | Apple: 3포인트쯤 움직이면 반투명한 그림을 보인다 | 원래 것과 구별되고 아래의 놓을 자리가 보인다 | 공식 지침 | https://developer.apple.com/design/human-interface-guidelines/drag-and-drop "Display a drag image as soon as people drag a selection about three points" | 맞다 | Windows는 그림을 주지 않아도 기본 그림을 보인다(https://learn.microsoft.com/en-us/windows/win32/api/shlobj_core/nf-shlobj_core-shdodragdrop) |
| 끌지 못하는 사람의 길 | WCAG 2.5.7, Apple: 끌기 말고 다른 방법도 둔다 | 손을 떨거나 세밀하게 움직이기 어려운 사람도 할 수 있어야 한다 | 공식 지침 | https://www.w3.org/WAI/WCAG22/Understanding/dragging-movements "provide a simple pointer alternative" | 폴더 단추를 그대로 둔다 | 폴더를 열어도 넣을 때는 탐색기에서 끌거나 편집 프로그램의 가져오기를 써야 한다. Splice는 복사해서 붙여 넣는 길도 둔다 |
| 여러 개를 한꺼번에 | Splice: Shift로 여러 개를 골라 끈다. Apple: 따로따로 끌지 않게 묶어 끌게 한다 | 하나씩 되풀이하지 않게 한다 | 공식 지침 | https://support.splice.com/en/articles/8652634-how-do-i-add-samples-to-my-daw · https://developer.apple.com/design/human-interface-guidelines/drag-and-drop | 나중에 한다. 지금 내 파일에는 고르기가 없어서 고르기부터 새로 만들어야 한다 | 클립을 여러 개 받는 편집자에게는 하나씩이 번거롭다 |
| 옮기기인가 복사인가 | Windows: 받는 쪽이 옮기기를 고르면 보내는 쪽이 원본을 지워야 하는지 확인한다 | 옮긴 것과 복사한 것을 양쪽이 맞춘다 | 공식 지침 | https://learn.microsoft.com/en-us/windows/win32/shell/dragdrop "it must delete the original file" | 복사만 허락한다. 옮기면 내 파일이 파일을 잃는다 | 큰 영상을 탐색기 폴더에 놓으면 용량이 두 배가 된다 |
| 끌기가 끝나지 않을 때 | drag-rs 이슈 94: 드물게 끌기가 돌아오지 않아 앱 화면이 멈춘다. 5초 뒤 스스로 취소한다 | 단추를 뗀 신호를 놓치면 Windows의 끌기 반복이 끝나지 않는다. 놓은 뒤 받는 쪽이 늦을 수 있어 너무 빨리 취소하지 않는다 | 만든 팀 | https://github.com/crabnebula-dev/drag-rs/issues/94 · https://github.com/crabnebula-dev/drag-rs/pull/95 | 같은 안전장치를 처음부터 넣는다 | 한 사람의 측정이다 |
| 줄을 두 번 눌러 열기 | Windows: 고를 수 있는 것은 한 번에 고르고 두 번에 연다. 고를 수 없는 것은 한 번에 연다 | 두 번 누르기는 직관적이지 않고 어디에도 적혀 있지 않은 일이 많아, 늘 같은 규칙이어야 한다 | 공식 지침 | https://learn.microsoft.com/en-us/windows/win32/uxguide/inter-mouse "Selectable objects use single-click to perform selection, so they require a double-click to open" | 이번에는 넣지 않는다. 우리 줄은 고를 수 없어 이 규칙의 짝이 없다 | 탐색기에서는 파일을 두 번 눌러 연다. 고르기를 만들 때 함께 다시 본다 |
| 없는 파일 | 우리 규칙: 없는 파일과 바뀐 파일은 폴더 단추 대신 까닭을 보인다 | 다른 영상을 넘기지 않는다 | 내 추론 | `app/src/lib/components/files/FileRow.svelte` | 그런 줄은 끌리지 않는다. 넘기기 직전에 셸이 한 번 더 확인한다 | 없음 |

## 이 화면에서 정한 것
| 측면 | 이 화면에서 정하는 것 | 조사한 줄 |
|---|---|---|
| 종류 | 줄을 다른 프로그램으로 끌어 파일을 넘긴다 | 앱에서 바로 끌게 할지; 받는 쪽; 옮기기인가 복사인가; 여러 개를 한꺼번에; 줄을 두 번 눌러 열기 |
| 순서 | 줄의 차례 | 해당 없음: 바꾸지 않는다 |
| 이름 | 끌 수 있다는 말 | 조사 안 함: 화면에 새 말을 넣지 않는다. 도움말 문구는 만들 때 따로 보인다 |
| 배치와 맞춤 | 잡는 자리 | 어디를 잡는가; 줄의 다른 단추와 부딪히는지 |
| 모양과 상태 | 올렸을 때와 끄는 동안의 모양 | 어디를 잡는가; 끄는 동안의 그림 |
| 처음과 다시 열 때 | 끈 뒤의 목록 | 해당 없음: 복사라 목록이 그대로다 |
| 좁은 창 | 잡는 자리의 폭 | 해당 없음: 줄의 배치를 따른다 |
| 키보드와 초점 | 끌기를 대신하는 길 | 끌지 못하는 사람의 길 |
| 오류와 빈 경우 | 없는 파일, 끝나지 않는 끌기, 받지 않는 프로그램 | 없는 파일; 끌기가 끝나지 않을 때; 받는 쪽 |

## 만드는 방법에서 확인할 것
- 웹뷰의 기본 끌기는 다른 앱으로 넘길 수 있지만(WebView2 문서) 실제 파일 경로가 아니라 내려받을 주소만 준다. 편집 프로그램에는 탐색기와 같은 파일 형식이 필요해 셸이 직접 끌기를 시작해야 한다.
- Windows는 이미 쓰는 `windows` 크레이트로 만들 수 있다. 다른 OS는 `drag` 크레이트(MIT/Apache-2.0, 2.2.0)가 있다.
- 확인하지 못한 것: 실제 Premiere에 놓기, DaVinci Resolve와 CapCut, 관리자 권한으로 켠 편집 프로그램, macOS와 Linux.

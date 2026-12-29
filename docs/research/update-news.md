# 업데이트 뒤 바뀐 점 알리기 (2026-12-29)

0.26.0까지는 새 버전 배너 안의 접힌 목록(D69, ADR-0032)에서 업데이트하기 전에만 바뀐 점을 볼 수 있다. 업데이트한 뒤에는 볼 곳이 없고 홈페이지에도 없다. 사용자가 "업데이트한 뒤 카드로 보여 주고 자세한 것은 홈페이지에" 두자고 했다.

**결정(2026-12-29, 사용자):** 카드 시안 셋을 본 뒤 앱에는 보이지 않고 홈페이지에만 두기로 했다. 배포가 잦아 피로할 수 있다는 까닭이다(ADR-0815). 아래 표에서 카드에 관한 줄은 쓰지 않았다.

글로만 조사했고 다른 앱의 카드를 직접 띄워 보지는 않았다. 따옴표 안의 인용은 원문 페이지를 받아 그 문장이 있는지 대조했다. Chrome·Edge·Obsidian이 업데이트 뒤 화면을 여는 까닭을 만든 팀이 밝힌 글은 못 찾았다.

| 정할 것 | 본 사례 | 그렇게 한 이유 | 이유의 종류 | 출처 | 우리에게 맞는가 | 반대 근거 |
|---|---|---|---|---|---|---|
| 업데이트 전인지 뒤인지 | MacVim: 업데이트한 뒤 첫 실행에 창을 띄움 | 업데이트 전에 보이는 노트는 마지막 버전 것뿐이고 자동 업데이트를 쓰면 아예 못 본다 | 만든 팀 | https://github.com/macvim-dev/macvim/pull/1414 "This makes it harder to communicate new features" | 맞음. 우리도 배너 안 접힌 줄이라 누르지 않으면 못 본다. 다만 우리는 자동으로 설치하지 않는다 | 업데이트할지 정하는 데 쓰는 사람도 있다. 배너에서 빼면 그 사람은 홈페이지로 가야 한다 |
| 업데이트 전인지 뒤인지 | The Archive(WhatsNewKit을 만든 사람의 앱) | 눈에 띄지 않는 새 기능을 알리려고 | 만든 팀 | https://christiantietze.de/posts/2020/02/whatsnewkit-v1_2_0/ "how do people notice the new feature" | 맞음. 화면 설정처럼 안 열어 보면 모르는 변화가 있다 | 없음(같은 글에서 찾아봄) |
| 화면을 막을지 | NN/g 모달 지침 | 하던 일에서 떼어 놓고, 급하지 않은 내용에 쓰면 다음 창도 안 읽게 된다 | 연구 | https://www.nngroup.com/articles/modal-nonmodal-dialog/ "Do not use modal dialogs for nonessential information" | 막지 않는 쪽이 맞음. 바뀐 점은 몰라도 다운로드할 수 있다 | 처음 안내 카드(ADR-0811)는 막는 가운데 카드이고 사용자가 골랐다 |
| 화면을 막을지 | Windows TeachingTip: 새 기능에 쓰는 떠 있는 안내 | 새롭거나 중요한 업데이트와 기능에 주의를 모으려고 | 공식 지침 | https://learn.microsoft.com/en-us/windows/apps/develop/ui/controls/dialogs-and-flyouts/teaching-tip "focus a user's attention on new or important updates and features" | 맞음. Windows가 바로 이 일에 권하는 부품이고 대상 없이도 띄울 수 있다 | 없음(같은 글에서 찾아봄) |
| 어느 버전에서 띄울지 | WhatsNewKit: 고침 버전(x.y.1)은 따로 정한 것이 없으면 x.y.0 것을 씀 | 이유 설명 없음 | 못 찾음 | https://github.com/SvenTiigi/WhatsNewKit "includes a fallback for patch versions" | 고침 버전에는 띄우지 않는다. 노트를 카드용으로 표시한 버전에만 띄운다(내 추론) | 매번 띄우면 귀찮다는 사용자 글이 있다: https://forum.obsidian.md/t/dont-automatically-show-release-notes/66112 |
| 여러 버전을 건너뛰었을 때 | The Archive: 마지막으로 본 뒤의 것을 모두 보임 | 건너뛴 변화도 알 수 있게 | 만든 팀 | https://christiantietze.de/posts/2020/02/whatsnewkit-v1_2_0/ "displays all that remain" | 일부. 카드는 지금 버전만 짧게, 나머지는 홈페이지에서 본다 | MacVim은 지나친 버전까지 모두 보인다 |
| 카드의 길이 | Windows 글쓰기 지침 | 사람은 글을 훑고 큰 덩어리는 건너뛴다 | 공식 지침 | https://learn.microsoft.com/en-us/windows/apps/design/style/writing-style "will often skip over larger blocks of words entirely" | 맞음. 세 줄까지 | 없음(같은 글에서 찾아봄) |
| 줄의 순서 | App Store 새로운 기능 지침 | 이유 설명 없음 | 공식 지침 | https://developer.apple.com/app-store/product-page/ "in order of importance" | 맞음. 가장 크게 바뀐 것을 맨 위에 | 없음(같은 글에서 찾아봄) |
| 닫는 길 | Windows 대화상자 지침 | 아무 일도 하지 않고 안심하고 닫게 | 공식 지침 | https://learn.microsoft.com/en-us/windows/apps/develop/ui/controls/dialogs-and-flyouts/dialogs "All dialogs should contain at least one safe action button" | 맞음. [닫기]를 둔다 | 없음(같은 글에서 찾아봄) |
| 홈페이지의 순서 | Common Changelog | 맨 위가 가장 중요하고 가장 많이 찾는 버전이라서 | 공식 지침 | https://common-changelog.org/ "most important and frequently sought" | 맞음. 새 버전이 맨 위 | 없음(같은 글에서 찾아봄) |
| 홈페이지를 한 장으로 둘지 | Slack: 모든 버전을 한 장에. Obsidian: 버전마다 한 장 | 두 곳 모두 못 찾음 | 못 찾음 | https://slack.com/release-notes/windows, https://obsidian.md/changelog/ | 한 장. 버전마다 다섯 줄 이하라 따로 두면 빈 페이지가 된다(내 추론) | 버전이 아주 많아지면 해마다 나눈다 |
| 홈페이지의 버전 제목 | Keep a Changelog | 이유 설명 없음 | 공식 지침 | https://keepachangelog.com/ko/1.1.0/ "각 버전의 릴리즈 날짜를 표시해야 합니다." | 맞음. 버전과 날짜를 함께 적고 버전으로 바로 가는 주소를 둔다 | 없음(같은 글에서 찾아봄) |
| 이름 | Notion·JetBrains 한국어 페이지: 새로운 기능. Slack 한국어: 릴리스 노트 | 못 찾음 | 못 찾음 | https://www.notion.com/ko/releases, https://slack.com/intl/ko-kr/release-notes/windows | 이미 정한 말 '바뀐 점'을 그대로 쓴다(D69, content.md 용어집). 고친 문제도 담으므로 '새로운 기능'은 좁다(내 추론) | 다른 서비스에서는 '새로운 기능'이 더 흔해 보인다(본 곳은 셋뿐) |

| 측면 | 이 화면에서 정하는 것 | 조사한 줄 |
|---|---|---|
| 종류 | 카드, 막는 창, 배너 가운데 무엇으로 | 업데이트 전인지 뒤인지; 화면을 막을지 |
| 순서 | 카드의 줄과 홈페이지의 버전 차례 | 줄의 순서; 홈페이지의 순서 |
| 이름 | 카드와 페이지의 제목 | 이름 |
| 배치와 맞춤 | 카드의 자리(가운데인지 오른쪽 아래인지) | 화면을 막을지 |
| 모양과 상태 | 카드의 길이와 그림을 둘지 | 카드의 길이 |
| 처음과 다시 열 때 | 어느 버전에서 몇 번 뜨는지, 건너뛴 버전 | 어느 버전에서 띄울지; 여러 버전을 건너뛰었을 때 |
| 좁은 창 | 720 창에서 카드가 영상을 가리는 정도 | 조사 안 함: 시안을 720으로 찍어 보고 정한다 |
| 키보드와 초점 | 막지 않는 카드로 초점이 가는지, Esc로 닫히는지 | 닫는 길 |
| 오류와 빈 경우 | 노트가 없는 버전, 인터넷이 없을 때 | 해당 없음: 카드 글은 앱 안에 넣어 인터넷 없이 보이고, 노트가 없으면 카드를 띄우지 않는다 |

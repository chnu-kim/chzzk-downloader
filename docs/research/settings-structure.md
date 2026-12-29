# 설정 화면의 구조와 모양 고르기 (2026-12-29)

설정은 지금 한 페이지에 일곱 묶음(저장 위치·다운로드·알림·보기·계정·예전 설정·정보)이 세로로 이어진다. 조사는 글로만 했고 실제 서비스 화면은 보지 않았다. 인용은 원문 페이지를 받아 그 문장이 있는지 대조했다. 자동 접근이 막힌 Windows 11 블로그 글은 뺐다.

| 정할 것 | 본 사례 | 그렇게 한 이유 | 이유의 종류 | 출처 | 우리에게 맞는가 | 반대 근거 |
|---|---|---|---|---|---|---|
| 나눌지, 한 페이지로 둘지 | Discord 데스크톱: 설정을 다시 짜고 항목을 더 맞는 묶음으로 옮김 | 다른 화면과 모양을 맞추고 길 찾기를 쉽게 | 만든 팀 | https://discord.com/blog/a-cornucopia-of-updates-make-discord-on-desktop-fresher-than-a-crisp-fall-breeze "is easier to navigate" | 일부. 항목 수가 우리보다 훨씬 많다 | 같은 글이 옮긴 항목을 못 찾을 수 있다고 알린다 |
| 나눌지, 한 페이지로 둘지 | NN/g 긴 내용 연구 | 데스크톱에서는 무엇을 누를지 고르는 것보다 스크롤이 쉽다 | 연구 | https://www.nngroup.com/articles/accordions-complex-content/ "it is easier to simply scroll the page than to decide" | 맞음. 우리 설정은 약 25줄이라 스크롤로 훑을 수 있다 | 대부분의 내용이 필요할 때의 이야기다. 설정은 하나만 찾는 일이 많다(내 추론) |
| 나눌지, 한 페이지로 둘지 | Windows 앱 설정 지침 | 이유 설명 없음 | 공식 지침 | https://learn.microsoft.com/en-us/windows/apps/design/app-settings/guidelines-for-app-settings "in a single column, scrollable if necessary" | 맞음. 지금 구조가 이 모양이다 | 같은 글이 설정을 네다섯 개로 줄이라고 한다. 우리는 넘는다 |
| 나눈다면 왼쪽 목록인지 위 탭인지 | Windows 탐색 지침 | 왼쪽은 묶음을 눈에 띄게, 위는 내용 자리를 넓게 | 공식 지침 | https://learn.microsoft.com/en-us/windows/apps/develop/ui/controls/navigationview "5 or fewer top-level navigation categories" | 왼쪽은 5~10개라 일곱 묶음 그대로 맞고, 위 탭은 다섯으로 합쳐야 맞다 | 설정이 아니라 앱 전체 탐색 지침이다. 641~1007 폭은 왼쪽 목록을 아이콘만 남기라고 한다(우리 창 960) |
| 나눈다면 왼쪽 목록인지 위 탭인지 | Apple 설정 창 지침: 위 도구 막대 | 바꿀 수 있는 영역을 알리고 오가기를 돕는다 | 공식 지침 | https://developer.apple.com/design/human-interface-guidelines/settings "helps people navigate among those areas" | 일부. 우리는 별도 창이 아니라 앱 안 화면이다 | 없음(같은 글에서 찾아봄) |
| 탭 수 | NN/g 탭 글 | 많으면 숨은 탭을 찾는 조작이 늘어난다 | 연구 | https://www.nngroup.com/articles/tabs-used-right/ "The fewer tabs, the better." | 맞음. 다섯 탭이면 720 창에서도 한 줄이다 | 없음(같은 글에서 찾아봄) |
| 다시 열 때의 자리 | Apple 설정 창 지침 | 사람은 관련 설정을 여러 번 고친다 | 공식 지침 | https://developer.apple.com/design/human-interface-guidelines/settings "Restore the most recently viewed pane." | 맞음. 나누면 마지막 묶음을 기억한다 | 없음(같은 글에서 찾아봄) |
| 찾기 칸 | Discord·VS Code | 찾는 것을 잘 찾게 | 만든 팀 | https://discord.com/blog/discord-patch-notes-december-8-2025 "to improve user's ability to find what they're looking for" | 아직 아님. 약 25줄이라 묶음만으로 충분하다고 본다(내 추론) | 항목이 더 늘면 다시 본다 |
| 바로 저장할지 | Windows 앱 설정 지침, VS Code | 이유 설명 없음 | 공식 지침 | https://learn.microsoft.com/en-us/windows/apps/design/app-settings/guidelines-for-app-settings "don't require a confirmation button" | 맞음. 지금도 바로 저장한다 | 없음(OBS는 적용 단추를 쓰지만 이유는 못 찾음) |
| 모양 고르기를 둘지 | Slack | OS 설정과 상관없이 고를 수 있어야 한다고 봄 | 만든 팀 | https://slack.engineering/building-dark-mode-on-desktop/ "a choice between themes irrespective of their OS setting" | 맞음. 사용자가 직접 요청했다 | Apple은 앱별 설정을 두지 말라고 한다: https://developer.apple.com/design/human-interface-guidelines/dark-mode "Avoid offering an app-specific appearance setting." |
| 모양의 선택지와 처음 값 | Android: 밝게·어둡게·시스템, 처음은 시스템 | 이유 설명 없음 | 공식 지침 | https://developer.android.com/develop/ui/views/theming/darktheme "System default (the recommended default option)" | 맞음. 0.26.0이 이렇게 한다 | GNOME은 글 편집이나 오래 쓰는 앱에 주로 쓸모 있다고 한다 |
| 모양의 부품 | Windows 앱 설정 지침: 콤보 상자 | 콤보인 이유는 못 찾음. 같은 글의 일반 규칙은 다섯 이하면 라디오 | 공식 지침 | https://learn.microsoft.com/en-us/windows/apps/design/app-settings/guidelines-for-app-settings "use radio buttons" | 라디오를 쓴다. 바로 위 글자 크기와 같은 모양이고 셋이 한눈에 보인다 | 같은 글이 테마만은 콤보 상자를 적었다 |

## 아직 모르는 것
- Discord·Slack·Figma의 처음 값과 한국어 표기, 치지직 PC 웹의 밝은 화면 유무는 확인하지 못했다.
- 설정을 몇 줄부터 나눠야 하는지 숫자로 밝힌 연구는 찾지 못했다.

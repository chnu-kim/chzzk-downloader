# 진행 중인 다운로드와 받은 파일: 근거 모음 (2026-12-29 확인)

결론·디자인 제안은 없다. 모든 외부 출처는 **글로만 읽었다. 실제 앱 화면은 하나도 직접 보지 않았다.** "우리에게 맞는가" 칸은 조건이 같은지만 적은 내 판단이다.

## 저장소에 이미 있는 것 (다시 찾지 않음)
- 아래 막대 + 위로 펼치는 목록을 고른 이유와 버린 대안(떠 있는 면, 새 화면): `docs/design/system/adr/0809-home-download-bar.md` (시안에서 사용자가 고름. 내레이터 미확인)
- 완료 11개부터 접고 최신 5개: `adr/0018-completed-group-fold.md`, 그룹 넷: `adr/0086-job-groups-queue-fold.md`
- 목록에서 지우기 = 확인 창 없이 즉시 + [되돌리기], 완료 일괄 지우기도 같음: `docs/design/system/patterns.md` §4. 키보드 Delete: §7
- "목록에서만 지워요. 파일은 그대로예요"(G-REPEAT-R1), 완료 기록 100개 상한(R2), 파일 없음 상태(R5): `docs/research/design-system.md` 1115행 이후. 이 조사 묶음은 그 문서에 "검증 안 됨"으로 표시돼 있다(62행)
- '내 파일'(파일마다 한 줄), 받은 기록을 다운로드 목록과 따로 보관, [완료 항목 지우기]는 기록을 안 건드림: `docs/design/features/channel-library.md` §2.6, 226행
- 내 파일의 끌어 놓기·두 번 눌러 열기: `docs/research/mouse-and-keys.md`

## 표

| 정할 것 | 본 사례 | 그렇게 한 이유 | 이유의 종류 | 출처 | 우리에게 맞는가 | 반대 근거 |
|---|---|---|---|---|---|---|
| A 하단 막대를 둘지 | Chrome: 하단 다운로드 막대를 주소창 옆 트레이로 바꿈(2023) | 막대가 화면 아래 공간을 차지해 본문을 좁혔고, 화면 폭 때문에 한 번에 보일 파일 수가 제한됐으며, 저절로 사라지지 않았다 | 만든 팀(PM 인터뷰) | [C1] "Occupied precious pixels at the bottom of the screen"; "Didn't go away automatically" | 일부. 우리도 세로 520까지 줄어든다. 다만 우리 앱은 받기가 본업이고 Chrome은 곁일이다 | 같은 글: 기존 경험에도 "a lot about it that worked well" 이 있었다고 적음 |
| A 하단 막대를 둘지 | Edge: 하단 막대 → 오른쪽 위 메뉴 + 버튼의 진행 고리(2021) | 새 다운로드를 알아채기 어려웠고, 공간을 비우려 닫으면 진행을 못 봤고, 나중에 다시 찾기 어려웠다 | 만든 팀 | [E1] "hard to notice new downloads in the tray at the bottom" | 일부. "알아채기 어렵다"는 아래 막대의 약점으로 직접 해당 | 같은 메뉴를 고정(pin)해 계속 지켜보는 길을 남김: "monitor your downloads in detail while you browse" |
| A 받는 목록에 남는 기간 | Chrome 트레이: 지난 24시간치만. 전체는 chrome://downloads 별도 화면 | 24시간으로 정한 이유는 글에 없음 | 못 찾음 | [C1] "all your downloads from the past 24 hours" | 구조(임시 목록 + 전체 화면)는 막대 + '내 파일'과 비슷. 시간 기준은 근거 없음 | Edge는 지난 것을 [See more]로 넘기되 시간 상한을 말하지 않음 |
| A 끝난 뒤 저절로 닫힘 | Chrome 트레이: 완료 때 열렸다가 스스로 닫힘. 자주 열리는 정도는 피드백으로 조정, 끄는 설정 있음 | 쉽게 열어 보되 브라우징을 끊지 않으려고 | 만든 팀 | [C1] "opens when you've finished downloading a file and automatically dismisses itself" | 맞는지 불명. 몇 GB를 오래 기다리는 앱이라 끝난 순간 자리에 없을 수 있다(내 추론) | 같은 글: "adjusting the frequency with which the download tray opens" |
| A 완료 항목 자동 제거 | 4K Video Downloader Plus: "받은 항목을 목록에서 없애기"를 **선택 설정**으로 둠 | 파일을 앱이 아니라 폴더에만 두고 싶은 사람을 위해 | 만든 팀(공식 블로그) | [K1] "keep the downloaded items only in your computer folder" | '내 파일'이 있어 조건이 다름. 수동이 기본이라는 뜻으로 읽히지만 기본값은 글에 없음 | 기본값·파일 삭제 여부 확인 못 함 |
| A 배치 근거: 게임 런처 | Steam: 다운로드를 별도 화면으로 새로 만듦(2021). 대기열 끌어 순서 바꾸기, 전체 진행률 | "명확하고 쓰기 쉽게"라고만 함. 하단 띠에 관한 설명은 없음 | 만든 팀(이유는 한 줄) | [S1] "visually redesigned for clarity and ease of use" | 약함. 대기열이 길고 항목이 게임이다 | 하단 띠·완료 항목 처리의 이유는 못 찾음 |
| A 지우기가 목록만인지 | Firefox 버튼 [다운로드 정리]: 완료·취소·실패를 한 번에 | 이유 설명 없음 | 못 찾음 | [F1] "완료, 취소 및 실패한 다운로드 항목 지우기" | 현재 우리 단추와 같은 종류. 다만 Firefox는 실패·취소까지 지운다 | 우리 patterns는 완료·건너뜀만 지움 |
| B 펼치기 방식 | Windows Expander: 제자리에서 펼치고 다른 것을 밀어냄. 위로도 펼칠 수 있음 | 늘 보여야 할 것은 두고 부차 내용은 필요할 때만. 공간이 좁을 때 씀 | 공식 지침 | [M3] "it pushes other UI elements out of the way; it does not overlay" | 맞음. 현재 구조와 같다(ADR-0809) | 목록이 길면 본문이 많이 줄어든다. Expander는 스크롤을 자동 제공하지 않음 |
| B 펼치기 방식 | Edge: 버튼 밑에 뜨는 메뉴(flyout), 고정 가능 | 쉽게 닫고 브라우징을 이어가게 | 만든 팀 | [E1] "This menu is easily dismissible" | 다름. ADR-0809는 카드·초점을 덮어서 버림 | ADR-0809의 대안 표 |
| B 콤보박스처럼 안 보이게 | WinUI DropDownButton: 아래 갈매기표 = 메뉴 flyout이 붙어 있다는 표시 | 눌렀을 때 flyout이 나온다는 것을 알리려고 | 공식 지침 | [M4] "default chevron provides a visual indication that the button includes a flyout" | 맞음. 글+아래 갈매기표는 Windows에서 '메뉴가 뜨는 단추'로 정의돼 있다. 패널 펼침에 쓰면 뜻이 겹친다(겹친다는 판단은 내 추론) | NN/g 연구는 같은 모양(아래 화살촉)을 제자리 펼침으로 가장 잘 읽었다(아래 줄) |
| B 펼침 표시 아이콘 | NN/g 모바일 첫 누름 실험: 아이콘 없음·화살표·화살촉(caret)·더하기 비교 | 화살촉이 "제자리에서 열린다"를 가장 분명히 전함 | 연구 | [N1] "caret icon most clearly indicated to users that it would open an accordion" | 제한적. 모바일 아코디언이며 데스크톱 하단 막대가 아니다 | 같은 글: 표준 아이콘들의 '새 페이지' 예상은 50%와 유의한 차이가 없었다 |
| B 펼침 단추 방향 | Apple HIG: disclosure 단추는 숨김일 때 아래, 보임일 때 위. 삼각형은 옆→아래. 한 화면에 disclosure 단추는 하나 | 펼친 상태를 방향으로 보임. 여러 개면 헷갈림 | 공식 지침 | [H1] "points down when its content is hidden and up when its content is visible" | macOS 기준. 위로 펼치는 패널에 그대로 쓰면 방향이 거꾸로 읽힐 수 있음(내 추론) | Apple은 pop-up 단추를 별도 부품(하나 고르기)으로 정의: "flat list of mutually exclusive options" [H2] |
| B 메뉴 단추의 정의 | Fluent 2: menu button은 선택지 메뉴를 여닫음 | 주 동작 없이 메뉴만 있을 때 | 공식 지침 | [FL] "A menu button toggles the display of a menu of options." | 패널 펼침은 이 정의에 해당하지 않음 | Fluent 2의 disclosure·하단 패널 지침은 못 찾음 |
| C 선택 모드로 들어가기 | Windows: 선택 모드일 때 체크박스가 나타남. 진입점은 대상 옆. 모드 밖 클릭으로 안 꺼짐. 삭제 같은 동작은 확인 창 고려 | 실수로 모드가 꺼지지 않게 | 공식 지침 | [M1] "check boxes appear next to each list item"; "prevent accidental deactivation of the mode" | 늘 보이지 않는 체크박스의 근거. 행에 이미 단추가 있는 우리 목록에 맞을 수 있음 | 아래 Win32 지침은 여러 개 고르기가 잦으면 늘 보이라고 함. 또 "확인 창" 권고는 우리 즉시+되돌리기와 다름 |
| C 체크박스를 늘 보일지 | Windows(Win32, 7 시대 문서): 여러 개 고르기가 꼭 필요하거나 흔하면 체크박스, 아니면 화면이 어지러우니 안 씀 | 일반 목록은 여러 개 고를 수 있다는 단서가 없어서. 초보자에게 특히 | 공식 지침 | [M2] "make multiple selection obvious, especially if your target users aren't advanced" | 비개발자 조건은 맞음. 지우기가 '흔한 작업'인지는 우리 자료 없음 | 문서 스스로 최신 지침이 아니라고 밝힘 |
| C 전체 선택이 맞는 때 | Win32: 항목이 많을 수 있고 전부 고르기·풀기가 잦을 때 Select all·Clear all 추가. 고른 개수(또는 차지 용량) 표시 | 개수·용량이 피드백이 되고 여러 개 고를 수 있음을 알림 | 공식 지침 | [M2] "if there are potentially many items and selecting or clearing all" | 몇 GB 파일이라 용량 표시는 파일 삭제 때 뜻이 있음(내 추론). 목록 지우기에는 약함 | 1~3개일 때를 따로 정한 지침·연구는 못 찾음 |
| C 일괄 동작 | NN/g(영상 소개글): 전체 선택, 맥락 동작 막대, 되돌리기 | 소개글에는 "매끄럽고 효율적으로"뿐 | 연구 기관의 권고(실험 자료는 못 봄) | [N2] "provide a Select All option, use a contextual action bar" | 되돌리기는 이미 있음 | 영상은 안 봤다. 글 3줄만 확인. 단추 하나로 충분한 조건은 말하지 않음 |
| C/D 확인 창 대 되돌리기 | NN/g: 되돌릴 수 없는 것만 확인, 일상 동작에는 확인 창을 쓰지 않음 | 자주 물으면 안 읽게 됨 | 연구 기관의 지침 | [N3] "Do not use confirmation dialogs for routine actions" | 맞음. patterns §4와 같음 | 파일 삭제를 새로 넣으면 반대쪽(확인) 조건에 해당 |
| D 목록만 지우는 문구 | Chrome 한국어 도움말: '삭제'를 쓰고 문장으로 보충 | 이유 설명 없음(효과만 설명) | 못 찾음 | [C2] "Chrome의 다운로드 페이지에서 파일이 삭제되지만, 컴퓨터에서 삭제되지는 않습니다." | 주의 사례. '삭제'라는 낱말에 설명을 붙여야 하는 모양 | Edge 커뮤니티에 '삭제' 대신 'clear'를 달라는 의견이 있다는 검색 요약만 봄(원문 미확인, 근거로 쓰지 않음) |
| D 목록만 지우는 문구 | Edge 한국어 도움말(방문 기록 지우기의 '다운로드 기록') | 실제 파일은 남는다고 알림 | 공식 지침(제품 도움말) | [E2] "다운로드한 실제 파일이 아니라 목록만 삭제합니다." | 맞음. G-REPEAT-R1과 같은 형태 | 다운로드 메뉴 안 문구가 아니라 검색 기록 삭제 설정의 설명 |
| D 두 동작을 낱말로 가름 | Firefox 한국어: [기록에서 삭제] / [삭제](파일 삭제 명령) / [다운로드 정리] | 이유 설명 없음 | 못 찾음 | [F1] "기록에서 삭제", ".label = 삭제" (문자열 원본) | 피해야 할 점 검토용. 두 메뉴가 '삭제'를 같이 쓴다 | 지원 포럼 사용자가 파일 삭제가 확인 없이 기록 삭제 바로 위에 있다고 불평(검색 요약만, 원문 미확인) |
| D 파일까지 지우기를 선택으로 | qBittorrent: 제거 창 [토렌트 제거] + 체크 [콘텐츠 파일도 제거] | 이유 설명 없음 | 못 찾음 | [Q1] "콘텐츠 파일도 제거" (번역 원본) | 한 창에서 두 뜻을 가르는 형태. 사용자는 비개발자라 별도 확인 필요 | 휴지통/영구 삭제가 별도 설정에 따라 갈림(포럼 검색 요약만) |
| E 접힌 상태 요약 | GNOME HIG: 동시에 도는 하위 작업(여러 파일 받기)은 합친 막대 하나 권장. Edge: 버튼 고리에 전체 진행률 | GNOME 문장에는 이유 없음. Edge는 도구 막대에서 바로 지켜보게 하려고 | 공식 지침 / 만든 팀 | [G1] "show a single progress bar that indicates combined progress for all tasks" / [E1] "monitor your overall download progress right from the toolbar" | 검토 대상. 현행은 작업 하나 + [다운로드 n](ADR-0809). 파일 크기 차이가 크고 실패·대기가 섞이면 합계가 흐려질 수 있음(내 추론) | ADR-0809: 단추의 동작이 어느 작업인지 분명해야 함. GNOME은 Windows 지침이 아님 |
| E 끝난 뒤 남는 것 | Edge: 모두 끝날 때까지 버튼이 남고 고리가 초록 체크로. 열어 보면 버튼이 사라짐(항상 보이기 설정 있음). Apple: 진행 표시는 끝나면 사라짐 | Edge: 끝난 것을 확인하게. 항상 보이기는 피드백 때문 | 만든 팀 / 공식 지침 | [E1] "progress ring will change into a green checkmark" / [H3] "disappearing after it completes" | '본 뒤에 사라짐'은 참고. 우리는 초록색 성공 표시를 안 쓰기로 함(adr/0004) | Chrome은 완료 때 스스로 열었다 닫음. 사례가 갈림 |
| 끝난 항목의 보관 기간 | Chrome: 끝난 지 24시간까지, 많아야 30개 | 글에는 기간만 있고 하루로 정한 이유는 없음 | 못 찾음 | [C1], [C3] `kShowItemInBubbleDuration = base::Hours(24)` | 맞음. 우리도 전체 기록(내 파일)이 따로 있다 | 기간의 근거가 없다 |
| 끝난 항목의 보관 기간 | Safari: 기본값으로 하루 뒤 스스로 뺀다. 바꾸는 설정이 있다 | 이유 설명 없음 | 못 찾음 | [A1] "removes an item after one day" | 맞음. 하루라는 같은 값 | 우리는 바꾸는 설정을 두지 않았다 |
| 끝난 항목의 보관 기간 | Firefox: 단추의 목록은 이번 실행 동안만, 전체는 기록 창 | 이유 설명 없음 | 못 찾음 | [F2] `shouldPersistDownload` | 다름. 밤새 받고 앱을 다시 켜면 결과를 못 본다(내 추론) | 하루보다 짧은 쪽의 예다 |
| 끝난 항목의 보관 기간 | JDownloader: 스스로 지우지 않음이 기본 | 이유 설명 없음 | 못 찾음 | [J1] `CleanAfterDownloadAction` 기본 `NEVER` | 다름. 받은 기록을 따로 두는 곳이 목록뿐이다(내 추론) | 스스로 빼는 것을 싫어할 사람이 있을 수 있다 |

## 출처
- [C1] https://blog.chromium.org/2023/08/redesigning-chrome-downloads-to-keep.html (Jasika Bawa, 2023-08-03)
- [C2] https://support.google.com/chrome/answer/95759?hl=ko&co=GENIE.Platform%3DDesktop
- [E1] https://techcommunity.microsoft.com/discussions/edgeinsiderannouncements/introducing-the-new-downloads-experience/2111551 (2021-02)
- [E2] https://support.microsoft.com/ko-kr/edge/view-and-delete-browser-history-in-microsoft-edge
- [F1] https://raw.githubusercontent.com/mozilla-l10n/firefox-l10n/main/ko/browser/browser/downloads.ftl
- [K1] https://www.4kdownload.com/blog/2024/05/17/all-about-downloads-management-in-4k-video-downloader-plus/
- [S1] https://store.steampowered.com/oldnews/88497
- [Q1] https://raw.githubusercontent.com/qbittorrent/qBittorrent/master/src/lang/qbittorrent_ko.ts
- [M1] https://learn.microsoft.com/en-us/windows/apps/develop/ui/controls/selection-modes
- [M2] https://learn.microsoft.com/en-us/windows/win32/uxguide/ctrl-list-views
- [M3] https://learn.microsoft.com/en-us/windows/apps/develop/ui/controls/expander
- [M4] https://learn.microsoft.com/en-us/windows/apps/develop/ui/controls/buttons
- [FL] https://fluent2.microsoft.design/components/web/react/core/button/usage
- [H1] https://developer.apple.com/design/human-interface-guidelines/disclosure-controls (본문은 /tutorials/data/design/human-interface-guidelines/disclosure-controls.json 으로 읽음. H2·H3도 같은 방식)
- [H2] https://developer.apple.com/design/human-interface-guidelines/pop-up-buttons
- [H3] https://developer.apple.com/design/human-interface-guidelines/progress-indicators
- [N1] https://www.nngroup.com/articles/accordion-icons/
- [N2] https://www.nngroup.com/videos/bulk-actions-design-guidelines/
- [N3] https://www.nngroup.com/articles/confirmation-dialog/
- [G1] https://developer.gnome.org/hig/patterns/feedback/progress-bars.html
- [C3] https://chromium.googlesource.com/chromium/src/+/main/chrome/browser/download/bubble/download_bubble_update_service.cc
- [A1] https://support.apple.com/guide/safari/download-items-from-the-web-sfri40598/mac
- [F2] Firefox 소스 `DownloadIntegration.sys.mjs`
- [J1] JDownloader 소스 `CleanAfterDownloadAction`

## 못 찾았거나 확인하지 못한 것
- Spotify, YouTube Studio 업로드 패널, Google Drive·Dropbox·OneDrive 업로드 패널: 목록 구성·완료 항목이 언제 사라지는지·이유. (검색 1~2회. 공식 설명 페이지를 못 엶)
- Epic(도움말 403), JDownloader·IDM(공식 문서 못 엶), Adobe Creative Cloud(검색 결과 없음), Microsoft Store(업데이트 확인 안내만 있고 설계 설명 없음)
- Material 3: 페이지를 직접 열지 않아 쓰지 않음
- Steam 하단 띠를 둔 이유, 완료 항목을 지우는 방식의 이유
- 목록 1~3개와 수십 개에서 체크박스를 달리하라는 지침·연구
- "완료 항목 지우기 단추 하나"와 체크박스 선택을 비교한 연구
- Chrome 24시간 기준의 이유
- Edge 다운로드 메뉴의 현재 한국어 문구

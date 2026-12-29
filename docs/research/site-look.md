# 홈페이지 문서·설치 파일·내 계정 화면 조사

2026-12-30. 홈페이지가 디자인으로 뛰어나 보이지 않는다는 지적에서 시작했다. 우선순위는 문서, 설치 파일, 내 계정 순서다. 시안 단계이고 채택된 안은 아직 없다.

## 어떻게 봤나

- 화면을 직접 찍어 본 곳: 문서 첫 화면(Linear, Raycast, JetBrains, Obsidian, Tailscale, Notion, Spotify), 문서 본문(Linear, Obsidian, Raycast, Notion), 다운로드(Obsidian, JetBrains, Linear, Discord, Spotify, Notion, 1Password, Zed).
- 못 본 곳: Discord 도움말과 Arc는 사람 확인 화면에 막혔다. Raycast 다운로드 주소는 곧바로 파일이 내려와 화면이 없었다. 계정 화면은 로그인이 필요해 실제 화면을 보지 못했고 글로만 읽었다.
- 아래 출처는 원문을 열어 대조했다. 원문이 일부만 뒷받침하면 '반대 근거'에 적었다.
- Discord, Spotify, JetBrains가 문서나 다운로드 화면을 지금처럼 만든 이유는 찾지 못했다. 상을 받은 데스크톱 앱 사이트의 심사평도 찾지 못해 '상을 받았다'를 근거로 쓰지 않는다.

## 지금 화면에서 본 문제

1. 문서 첫 화면은 똑같은 회색 상자 24개다. 문제 해결 14개가 사용법보다 넓은 자리를 차지한다.
2. 문서 첫 화면에는 왼쪽 목록이 없고 글을 열어야 생긴다.
3. 설치 파일은 맨 위 단추와 바로 아래 카드의 단추가 같은 일을 한다.
4. 내 계정은 구분선으로 나눈 곳과 상자로 묶은 곳이 섞여 있다.

## 측면 표

| 측면 | 이 화면에서 정하는 것 | 조사한 줄 |
|---|---|---|
| 종류 | 첫 화면에 무엇을 올리나 | 처음 쓰는 사람용 글 앞세우기 |
| 순서 | 시작하기, 사용법, 문제 해결 | 주제를 늘 보이기 |
| 이름 | 글 제목과 단추 이름 | 단추 이름 |
| 배치와 맞춤 | 목록과 카드, 왼쪽 목록, 글 폭 | 글 목록의 모양 |
| 모양과 상태 | 강조하는 것 하나, 주의 상자 | 가장 크게 보일 것 |
| 처음과 다시 열 때 | 보던 자리 | 해당 없음: 정적 페이지라 브라우저가 스크롤을 되돌린다 |
| 좁은 창 | 목차와 표가 놓이는 자리 | 이 페이지 목차 |
| 키보드와 초점 | 링크와 단추를 차례로 지나기 | 해당 없음: 새 조작이 없고 지금 있는 링크와 단추만 쓴다 |
| 오류와 빈 경우 | 설치 파일이 없거나 맥만 늦게 나올 때 | 조사 안 함: 시안은 평소 화면만 그렸다. 고른 뒤 구현하면서 지금 있는 안내를 옮긴다 |

## 조사 표

| 정할 것 | 본 사례 | 그렇게 한 이유 | 이유의 종류 | 출처 | 우리에게 맞는가 | 반대 근거 |
|---|---|---|---|---|---|---|
| 글 목록의 모양 | NN/g 카드 글 | 답을 찾을 때는 카드보다 세로 목록이 훑기 쉽고 자리를 덜 쓴다 | 연구 | https://www.nngroup.com/articles/cards-component/ | 맞다. 같은 종류의 글을 찾으러 오는 화면이다 | 크기가 제각각인 카드를 두고 한 말이다. Cloudflare 문서 지침은 카드를 기본으로 권한다 |
| 카드를 쓴다면 몇 개까지 | Cloudflare 문서 지침 | 묶음이 다섯 개쯤 넘으면 링크 목록이 더 잘 훑힌다. 첫 화면은 설명이 아니라 방향을 잡아 준다 | 공식 지침 | https://developers.cloudflare.com/style-guide/documentation-content-strategy/content-types/overview/ | 맞다. 그래서 2안의 그림 카드는 셋만 둔다 | 큰 개발자 문서의 내부 지침이고 시험 결과는 없다 |
| 주제를 늘 보이기 | NN/g 검색 글 | 검색은 떠올려야 하지만 메뉴는 알아보면 된다. 사이트에 무엇이 있는지도 보여 준다 | 연구 | https://www.nngroup.com/articles/search-not-enough/ | 맞다. 글이 적어 제목을 모두 보일 수 있다 | 큰 쇼핑 사이트가 예시다. 검색을 없애라는 글은 아니다 |
| 왼쪽 세로 목록 | NN/g 세로 메뉴 글 | 적은 시선으로 항목을 찾고, 항목이 늘어도 다시 짜지 않아도 된다 | 연구 | https://www.nngroup.com/articles/vertical-nav/ | 맞다. 글 폭을 제한하면 옆자리가 남는다 | 본문 자리를 차지한다. 문서 옆 목록을 따로 시험한 것은 아니다 |
| 처음 쓰는 사람용 글 앞세우기 | MediaWiki 첫 화면 지침 | 차례로 읽을 글은 첫 단계만 걸고, 가장 나은 글로 안내한다 | 공식 지침 | https://www.mediawiki.org/wiki/Documentation/Patterns/Landing_page | 일부만. 시작하기 글을 크게 두되 나머지도 모두 남긴다 | 종류가 다른 시작 링크는 묶어서 두라고도 한다 |
| 자주 찾는 글 묶음 | NN/g 도움말 글 | 내용이 많으면 자주 보는 글을 드러낸다 | 연구 | https://www.nngroup.com/articles/help-and-documentation/ | 안 맞다. 글이 적고 조회 수도 모으지 않아 넣지 않는다 | 급한 사람에게는 빠른 길이 도움이 될 수 있다 |
| 문서 검색창 | 글이 적은 도움말 | 찾지 못했다 | 못 찾음 | 없음 | 시안에 넣지 않았다. 제목이 한 화면에 거의 다 보인다는 내 판단이다 | NN/g 도움말 글은 검색을 권한다 |
| 글 폭 | WCAG 1.4.8 설명 | 한글은 라틴 글자보다 넓어 한 줄 40자를 넘지 않게 한다 | 공식 지침 | https://www.w3.org/WAI/WCAG22/Understanding/visual-presentation.html | 맞다. 본문 폭 640px에 16px이면 40자다 | 가장 높은 등급(AAA)의 기준이고 상한이지 목표가 아니다 |
| 본문 크기와 줄 간격 | KRDS | 줄 간격이 좁으면 피로하다. 150% 이상, 본문 16px 이상 | 공식 지침 | https://www.krds.go.kr/html/site/style/style_03.html | 맞다. 한국어 화면용 지침이다 | 공공 사이트용이고 시험 자료는 없다 |
| 이 페이지 목차 | NN/g 목차 글 | 긴 글의 구성을 먼저 보여 준다. 본문 안이면 고정하지 않고 옆이면 고정한다 | 연구 | https://www.nngroup.com/articles/table-of-contents/ | 맞다. 넓은 창은 옆에, 좁은 창은 본문 안에 둔다 | 오른쪽 목차는 광고처럼 보여 지나치기 쉽다 |
| 번호 단계 | Microsoft 글쓰기 지침 | 차례가 있는 일은 번호 목록으로 쓰고 지시마다 나눈다 | 공식 지침 | https://learn.microsoft.com/en-us/style-guide/procedures-instructions/writing-step-by-step-instructions | 맞다. 번호를 더 눈에 띄게 한 모양은 내 판단이다 | 짧은 단계는 합쳐도 된다고 한다 |
| 주의 상자의 수와 색 | GitLab 문서 개편 | 상자가 많으면 아무것도 중요해 보이지 않는다. 수를 줄이고 색을 낮췄다 | 만든 팀 | https://about.gitlab.com/blog/2021/02/12/redesigning-our-docs/ | 원칙은 맞다. 시안에서 본 두 글은 하나씩이라 줄이지 않았다 | 아주 큰 문서의 사례이고 효과 수치는 없다 |
| 문서 속 그림 | GitLab 문서 개편 | 그림이 글보다 튀어 그림자와 여백을 줄였다 | 만든 팀 | https://about.gitlab.com/blog/2021/02/12/redesigning-our-docs/ | 본문 그림에는 그림자를 넣지 않았다. 회색 판은 경계를 보이려는 내 판단이다 | 판이 여백을 늘리므로 같은 글의 '여백 줄이기'와는 어긋난다 |
| 가장 크게 보일 것 | NN/g 홈페이지 원칙 | 가장 중요한 행동 하나를 돋보이게 한다 | 연구 | https://www.nngroup.com/articles/homepage-design-principles/ | 맞다. 설치 파일은 지금 쓰는 운영체제의 단추 하나만 파랗게 한다 | 다운로드 화면을 시험한 글은 아니다 |
| 다운로드 화면의 덧붙임 | Mozilla 2010년 시험 | 상자와 긴 바닥글을 뺀 가장 단순한 화면에서 다운로드가 2.3% 늘었다 | 만든 팀 | https://blog.mozilla.org/metrics/2010/03/22/addition-by-subtraction/ | 방향은 맞다. 같은 일을 하는 단추를 뺀다 | 다운로드 수를 보인 상자는 오히려 도움이 됐다. 이미 아는 제품의 오래된 시험이다 |
| 앱 화면을 앞에 두기 | Mozilla 2013년 개편 | 다른 행동을 줄이고 제품 그림을 앞세웠다. 전체 다운로드가 늘었다 | 만든 팀 | https://blog.mozilla.org/webdev/2013/05/10/a-few-ux-changes-a-single-page-millions-of-new-downloads/ | 일부만. 2안에서 앱 화면을 보인다 | 속도와 모양을 함께 바꿔 그림만의 효과는 모른다 |
| 단추 이름 | NN/g 시작하기 글 | 모호한 말보다 누르면 일어날 일을 적는다 | 연구 | https://www.nngroup.com/articles/get-started/ | 맞다. 지금 이름 'Windows용 다운로드'를 그대로 쓴다 | 다운로드 단추를 다룬 글은 아니다 |
| 다른 운영체제 링크 | MDN 브라우저 판별 문서 | 브라우저가 알려 주는 운영체제는 틀릴 수 있다 | 공식 지침 | https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Browser_detection_using_the_user_agent | 맞다. 다른 운영체제를 접지 않고 늘 보인다 | 판별을 쓰지 말라는 글은 아니다 |
| Windows 경고 안내 | Microsoft SmartScreen 문서 | 새 앱은 경고가 뜰 수 있다고 미리 알리라고 한다 | 공식 지침 | https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation | 맞다. 지금 있는 문장을 그대로 둔다 | 다운로드 화면에 적으라는 말은 없다. 먼저 권하는 것은 서명이다 |
| 파일 확인 값의 자리 | 체크섬 연구를 요약한 글 | 사람이 눈으로 비교하기 어렵다 | 연구 | https://blog.acolyer.org/2018/11/28/towards-usable-checksums-automating-the-integrity-verification-of-web-downloads-for-the-masses/ | 맞다. 지금처럼 접어 둔다 | 변조를 막는 중요한 수단이라 없애지는 않는다 |
| 요구 사항의 자리 | 다운로드 화면 여덟 곳 | 찾지 못했다 | 못 찾음 | 없음 | 단추 바로 아래에 둔 것은 내 판단이다 | 찾지 못했다 |
| 내 기기 목록과 끊기 | OWASP 세션 지침 | 이유는 적지 않고 목록과 끊기를 두라고 권한다 | 공식 지침 | https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html | 맞다. 지금 기능을 그대로 둔다 | 같은 문장이 접속 정보 기록도 권하지만 모으지 않는다 |
| 지우기를 떼어 두기 | NN/g 위험한 선택의 거리 | 자주 누르는 것 옆에 있으면 잘못 누른다 | 연구 | https://www.nngroup.com/articles/proximity-consequential-options/ | 맞다. 맨 아래에 따로 둔다 | 자주 쓰는 화면이 아니라 잘못 누를 일이 적다 |
| 지우기 단추의 색 | GOV.UK 단추 | 되돌리기 어려운 일의 마지막 확인에만 경고 단추를 쓴다 | 공식 지침 | https://design-system.service.gov.uk/components/button/ | 맞다. 이 화면에서는 보통 단추이고 확인 화면이 따로 있다 | 시험 결과는 적혀 있지 않다 |
| 내 계정의 묶는 방식 | 계정 화면은 직접 보지 못함 | 찾지 못했다 | 내 추론 | 없음 | 같은 테두리 줄로 맞춘 것은 내 판단이다 | Baymard는 쇼핑몰 계정에서 아이콘을 권한다. 항목이 많은 곳의 연구다 |

## 시안

문구는 모두 지금 홈페이지에 있는 것이다. 앱 그림은 1배 그대로 두고 잘라 보인다. 웹폰트와 스크립트는 더하지 않았다.

- 문서 첫 화면 1안: 왼쪽 목록을 첫 화면에도 두고 '첫 영상 다운로드'를 크게, 나머지는 설명이 붙은 두 열 목록.
- 문서 첫 화면 2안: 가운데 큰 제목, 그림 카드 셋, 세 열 링크 목록. 왼쪽 목록은 글에서만 보인다.
- 문서 본문: 큰 제목, 번호가 보이는 단계, 회색 판 위의 그림. 1안과 2안에 함께 쓴다.
- 설치 파일 1안: 앱 아이콘과 단추 하나, 아래에 다른 운영체제 목록.
- 설치 파일 2안: 왼쪽에 단추, 오른쪽에 앱 화면.
- 내 계정 1안: 좁은 한 열. 2안: 왼쪽에 프로필, 오른쪽에 묶음.

# 로그인·동의 화면 배치 조사(2026-12-29)

대상은 앱 첫 로그인, 브라우저의 앱 로그인 확인, 이용약관 동의 세 화면이다. 정할 것은 카드 폭, 단추의 폭·높이·자리, 정렬, 제목 크기다.

## 잰 방법

공개 로그인 화면 14곳을 로그인하지 않고 Playwright로 열어(1280×800, 390×844, ko-KR) 제목·입력칸·단추의 상자를 쟀다. 카카오는 "올바르지 않은 접근" 화면이 떠서 뺐다. 그래서 13곳이다. 쿠키 안내는 누르지 않았다. 1280 화면은 12곳을 눈으로 봤고 Twitch·Vercel은 수치만 봤다.

| 서비스 | 주 단추(1280) | 내용 폭을 다 쓰나 | 제목 글자 | 제목 자리 |
|---|---|---|---|---|
| GitHub | 352×40 | 예 | 20 | 가운데 |
| Notion | 360×40 | 예 | 22 | 가운데 |
| Vercel | 320×40 | 예 | 32 | 가운데(수치) |
| Discord | 416×40 | 예 | 24 | 가운데 |
| Linear | 288×44 | 예 | 18 | 가운데 |
| Slack | 400×44 | 예 | 48 | 가운데 |
| 네이버 | 420×48 | 예 | 로고 | 가운데 |
| Figma | 358×48 | 예 | 32 | 가운데 |
| Spotify | 324×48 | 예 | 48 | 가운데 |
| Dropbox | 368×55 | 예 | 24 | 가운데 |
| Twitch | 488×36 | 예 | 24 | 가운데(수치) |
| Google | 76×36 | 아니요, 오른쪽 아래 | 24 | 가운데 |
| Microsoft | 108×32 | 아니요, 오른쪽 아래 | 24 | 왼쪽 |

우리(고치기 전): 앱은 카드 440·단추 400×28·제목 17, 브라우저 확인은 카드 680·단추 76×36·제목 32, 동의는 카드 680·단추 150×36 둘·제목 32. 같은 로그인 흐름인데 세 화면의 카드 폭과 단추 모양이 다르다.

## 정할 것과 근거

| 정할 것 | 본 사례 | 그렇게 한 이유 | 이유의 종류 | 출처 | 우리에게 맞는가 | 반대 근거 |
|---|---|---|---|---|---|---|
| 단추 폭: 내용 폭을 다 쓴다 | 13곳 중 11곳 | "match the button width to the width of other elements on the page" | 공식 지침 | https://carbondesignsystem.com/components/button/usage/ | 맞다. 카드에 단추가 하나뿐이고 라벨이 두 글자라 내용 폭에 맞추지 않으면 76px로 작다 | GOV.UK는 단추를 폼 왼쪽 끝에 맞춘다. Google·Microsoft는 오른쪽 아래다 |
| 카드 폭: 좁힌다 | 단추 폭 288~488, 대부분 320~420 | "To avoid creating very long buttons in large windows, constrain button width" | 공식 지침 | https://m3.material.io/components/buttons/guidelines | 맞다. 680 카드에 꽉 찬 단추를 두면 600이 된다. 앱 카드와 같은 440을 쓴다 | 없음 |
| 단추 높이: 40 안팎 | 36~55, 11곳 중 9곳이 40~48 | "make sure inputs and buttons are large enough to work as touch targets" | 공식 지침 | https://web.dev/articles/sign-in-form-best-practices | 브라우저 화면은 휴대폰에서도 열려 맞다. 앱은 마우스가 주라 36도 된다 | Microsoft는 32다 |
| 최소 단추 폭 | Microsoft 108 | "avoid narrow command buttons by using a minimum button width of 120px" | 공식 지침 | https://learn.microsoft.com/en-us/windows/apps/design/controls/buttons | 맞다. 지금 [계속]은 76이다 | 같은 문서는 카드 안 단추를 오른쪽에 두라고 한다 |
| 제목 정렬 | 13곳 중 12곳 가운데, Microsoft만 왼쪽 | 이유를 적은 글을 못 찾음 | 못 찾음 | 화면만 확인: https://github.com/login , https://linear.app/login . 반대 근거의 Atlassian은 https://atlassian.design/components/button/usage | 취향이다. 우리 규칙은 카드만 가운데, 글자는 왼쪽이다 | Atlassian은 로그인 폼을 가운데 정렬 예외로 둔다 |
| 문의 메일을 카드에서 뺀다 | 눈으로 본 12곳의 로그인 카드에 문의 메일이 없다 | 이유를 적은 글을 못 찾음 | 못 찾음 | 화면만 확인: https://github.com/login , https://nid.naver.com/nidlogin.login | 맞다. 같은 메일이 바닥글에 있다. 거부·오류 화면에는 남긴다 | 없음 |

동의 화면(체크와 단추 둘)은 로그인 뒤에만 열려 다른 서비스의 실제 화면을 재지 못했다. 단추 폭과 카드 폭은 로그인 화면의 근거를 옮겨 적용한다.

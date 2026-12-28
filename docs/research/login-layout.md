# 로그인·동의 화면 배치 조사(2026-12-29)

대상은 앱 첫 로그인, 브라우저의 앱 로그인 확인, 이용약관 동의 세 화면이다. 정할 것은 카드 폭, 단추의 폭·높이·자리, 정렬, 제목 크기다.

## 잰 방법

공개 로그인 화면 14곳을 로그인하지 않고 Playwright로 열어(1280×800, 390×844, ko-KR) 제목·입력칸·단추의 상자를 쟀다. 카카오는 "올바르지 않은 접근" 화면이 떠서 뺐다. 그래서 13곳이다. 쿠키 안내는 누르지 않았다. 1280 화면은 11곳을 눈으로 봤고 Twitch·Vercel은 수치만 봤다. Google은 "large and wide screens"용 새 배치가 있는데(https://support.google.com/accounts/answer/7338427?hl=en) 우리가 받은 것은 좁은 카드라 옛 배치일 수 있다.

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
| 단추 폭: 내용 폭을 다 쓴다 | 13곳 중 11곳 | "match the button width to the width of other elements on the page" | 공식 지침 | https://carbondesignsystem.com/components/button/usage/ | 지침은 어떻게 하라는 말이고 이유는 적지 않았다. 큰 대상이 더 빨리 눌린다는 피츠의 법칙은 이유가 된다(https://www.nngroup.com/articles/fitts-law/). 카드에 단추가 하나뿐이고 라벨이 두 글자라 내용 폭에 맞추지 않으면 76px로 작다 | GOV.UK는 단추를 폼 왼쪽 끝에 맞춘다. Google·Microsoft는 오른쪽 아래다 |
| 카드 폭: 좁힌다 | 단추 폭 288~488, 대부분 320~420 | "To avoid creating very long buttons in large windows, constrain button width" | 공식 지침 | https://m3.material.io/components/buttons/guidelines | 맞다. 680 카드에 꽉 찬 단추를 두면 600이 된다. 앱 카드와 같은 440을 쓴다 | 없음 |
| 단추 높이: 40 안팎 | 36~55, 11곳 중 9곳이 40~48 | "make sure inputs and buttons are large enough to work as touch targets" | 공식 지침 | https://web.dev/articles/sign-in-form-best-practices | 브라우저 화면은 휴대폰에서도 열려 맞다. 앱은 마우스가 주라 36도 된다 | Microsoft는 32다 |
| 화면마다 한 가지만 | 토스 제품 원칙 | "단 한 가지 메시지에 집중하자는 뜻의 One thing per one page". 한 화면에 여러 메시지를 전하려는 시도가 많아져서 다시 강조했다 | 만든 팀 | https://toss.tech/article/design-motivation | 맞다. 로그인 화면은 로그인만, 약관은 동의 화면에서만 | 토스 글은 문구 이야기이고 로그인 화면을 다루지 않는다 |
| 같은 말 반복과 구분선을 줄인다 | 토스, Linear | 토스 "한 화면 안에서 똑같은 말을 불필요하게 반복해서 쓰지 않는", Linear "reduce visual noise with fewer separators" | 만든 팀 | https://toss.tech/article/8-writing-principles-of-toss , https://linear.app/now/behind-the-latest-design-refresh | 맞다. 카드 안 문의 메일과 그 위 구분선은 바닥글과 겹친다 | 두 글 모두 로그인 화면을 다루지 않는다 |
| 최소 단추 폭 | Microsoft 108 | "avoid narrow command buttons by using a minimum button width of 120px" | 공식 지침 | https://learn.microsoft.com/en-us/windows/apps/design/controls/buttons | 맞다. 지금 [계속]은 76이다 | 같은 문서는 카드 안 단추를 오른쪽에 두라고 한다 |
| 제목 정렬 | 글자 제목이 있는 12곳 중 11곳 가운데(둘은 수치 판정), Microsoft만 왼쪽. 아래 모던 서비스는 11곳 중 8곳 | 이유를 적은 글을 못 찾음 | 못 찾음 | 화면만 확인: https://github.com/login , https://linear.app/login . 반대 근거의 Atlassian은 https://atlassian.design/components/button/usage | 취향이다. 우리 규칙은 카드만 가운데, 글자는 왼쪽이다 | NN/g는 왼쪽 정렬이 읽고 훑기 좋다고 한다(https://www.nngroup.com/articles/typography-terms-ux/). 그래서 제목과 한두 줄 안내만 가운데로 둔다. Atlassian의 로그인 예외는 단추 배치 이야기라 제목의 근거가 아니다 |
| 문의 메일을 카드에서 뺀다 | 눈으로 본 11곳의 로그인 카드에 문의 메일이 없다 | 이유를 적은 글을 못 찾음 | 못 찾음 | 화면만 확인: https://github.com/login , https://nid.naver.com/nidlogin.login | 맞다. 같은 메일이 바닥글에 있다. 거부·오류 화면에는 남긴다 | 없음 |

동의 화면(체크와 단추 둘)은 로그인 뒤에만 열려 다른 서비스의 실제 화면을 재지 못했다. 단추 폭과 카드 폭은 로그인 화면의 근거를 옮겨 적용한다.

## 모던 서비스 13곳(1280×800, 같은 방법, 모두 눈으로 봄)

22곳을 열어 로그인 화면이 뜬 13곳만 셌다. 나머지는 봇 확인·오류·빈 화면이었거나(Apple·ChatGPT·Claude·Clerk·Perplexity·Pitch·Raycast·Superhuman) 가입 화면이었다(Attio).

| 서비스 | 주 단추 | 내용 폭을 다 쓰나 | 제목 자리 | 제목 위 로고 |
|---|---|---|---|---|
| Airbnb | 432×48 | 예 | 가운데 | 있음(머리글에도 있음) |
| Cal.com | 366×36 | 예 | 가운데 | 글자 로고가 제목 |
| Duolingo | 375×50 | 예 | 가운데 | 없음 |
| Framer | 230×30 | 예 | 가운데 | 있음 |
| Loom | 400×40 | 예 | 가운데 | 없음(머리글에 있음) |
| Railway | 314×42 | 예 | 가운데 | 있음(머리글에도 있음) |
| Resend | 512×48 | 예 | 가운데 | 있음 |
| WorkOS | 344×40 | 예 | 가운데 | 있음 |
| Stripe | 412×44 | 예 | 왼쪽 | 없음(머리글에 있음) |
| Supabase | 384×42 | 예 | 왼쪽 | 없음(머리글에 있음) |
| Mercury | 105×40 | 아니요, 왼쪽 | 왼쪽 | 없음(머리글에 있음) |
| Tailscale | 320×40 | 예 | 제목 없음 | 로고만 |
| 토스 비즈니스 | 296×48 | 예 | 제목 없음 | 로고만 |

단추는 13곳 중 12곳이 내용 폭을 다 쓰고 11곳이 40 이상이다. 이 서비스들의 팀이 로그인 화면의 폭·정렬을 고른 이유를 직접 적은 글은 못 찾았다.

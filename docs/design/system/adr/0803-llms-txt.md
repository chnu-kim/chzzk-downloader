# 0803 /llms.txt: 색인 페이지의 제목·요지 목록

상태: 채택(잠정)   날짜: 2026-12-26   관련: ADR-0042(색인·sitemap·robots), ADR-0801, worker.md 구현 중 변경 133

## 맥락
홈페이지에는 검색 엔진용 `/robots.txt`·`/sitemap.xml`이 있지만, AI 도구(코딩 에이전트, 사이트를 직접 읽는 어시스턴트)가 사이트 구조를 한 번에 파악할 안내 파일은 없었다. 사용자가 추가를 요청했다.
## 결정
- **경로**: `GET /llms.txt`(HEAD = GET). `Content-Type: text/plain; charset=utf-8`, 캐시는 sitemap·robots와 같은 `public, max-age=3600`. 색인을 막지 않는다.
- **형식**(llmstxt.org v2.1): H1 사이트 이름, 인용 요지 한 줄, 절마다 `- [이름](절대 주소): 설명`. `## Optional` 절은 두지 않는다(v2.1에서 폐지).
- **내용**: sitemap에 싣는 색인 페이지와 정확히 같은 집합을 한 번씩 싣는다. 로그인이 필요한 화면(`/me`·`/admin`·초대)과 `/auth/`·`/api/` 등은 싣지 않는다. 절은 ‘앱과 설치 파일’, 문서 첫 화면의 묶음 순서(시작하기·사용법·문제 해결), ‘약관과 라이선스’다.
- **문구**: 이름은 페이지 제목, 설명은 그 페이지의 og 요지를 그대로 쓴다. 새 문구는 절 제목 둘(`COPY.llmsSections`)뿐이다.
- **하지 않는 것**: 페이지별 `.md` 사본과 `llms-full.txt`는 두지 않는다. 문서 원천에 그림과 자리표시자(`{{…}}`)가 섞여 있어 사본은 따로 렌더링해야 하고, 열 쪽 남짓인 사이트에는 목록으로 충분하다.
## 근거
| 주장 | 등급 | 출처 | 표본·날짜 |
|---|---|---|---|
| H1만 필수, 인용 요지·H2 목록은 선택, `## Optional`은 v2.1에서 폐지, `llms-full.txt`는 명세에 없다 | E0 | llmstxt.org 본문·changes | 2026-12-26 |
| llms.txt는 허가·차단 수단이 아니고 robots.txt와 목적이 다르다 | E0 | llmstxt.org | 2026-12-26 |
| 작은 제품 사이트는 `.md` 사본 없이 HTML 페이지를 링크한다 | E1 | zed.dev·warp.dev의 llms.txt 직접 확인 | 2026-12-26 |
| Content-Type은 text/plain이 다수(Anthropic·Cloudflare·Next.js·Vercel·Svelte·Tauri·토스페이먼츠), text/markdown도 있다(Stripe·Raycast) | E1 | 11개 사이트 직접 요청 | 2026-12-26 |
| 한국어로 쓴 운영 사례가 있다 | E1 | docs.tosspayments.com/llms.txt 직접 확인 | 2026-12-26 |
| Google 검색은 llms.txt를 쓰지 않는다(도움도 해도 없음) | E0 | Google Search AI 최적화 가이드 | 2026-12-26 |
| llms.txt를 낸 도메인의 97%는 한 달 요청이 0건, 요청의 대부분은 봇 | E1 | Ahrefs 137,210개 도메인 조사(2026-06 게시, 2026-05 데이터) | 2026-12-26 |

반대 사례: Stripe·Vercel·토스페이먼츠 같은 문서 사이트는 모든 링크를 `.md` 사본으로 둔다. 효과는 검색 노출이 아니라 사이트를 직접 읽는 도구 쪽에 한정된다고 본다(추정, 주요 AI 회사가 자기 크롤러가 llms.txt를 읽는다고 밝힌 문서는 찾지 못했다).

최고 등급: E0 / 결정 영향: 작음 / 판정: 채택(잠정).
## 결과
- 코드: `worker/src/http/sitemap.ts`(`llmsSections`·`llmsTxt`), `worker/src/routes.ts`(경로 표·HEAD), 문구 `worker/src/http/copy.ts`의 `llmsSections`.
- 시험: `worker/test/http/seo.test.ts`(sitemap과 같은 집합·형식·링크를 깨는 글자 없음), `routes.test.ts`, `matrix.test.ts`.
### 재검증 조건
- 색인 페이지를 더하거나 빼면 시험이 llms.txt와 sitemap이 어긋나는지 잡는다. 문서가 크게 늘거나 `.md` 사본 요청이 생기면 사본 여부를 다시 본다.
## 대안과 버린 이유
| 대안 | 버린 이유 |
|---|---|
| 페이지마다 `.md` 사본을 두고 llms.txt가 사본을 가리킴(Stripe·Vercel·토스페이먼츠 방식) | 문서 원천에 그림과 자리표시자가 섞여 사본을 따로 렌더링해야 한다. 열 쪽 남짓인 사이트에는 HTML 링크로 충분하다(zed·warp) |
| `llms-full.txt`로 본문 전부를 한 파일에 | 명세에 없는 관례이고, 정책 문서의 시행일·판 관리와 같은 내용을 두 번 내야 한다 |
| `Content-Type: text/markdown` | 명세가 정하지 않았고 조사한 사이트 다수가 text/plain이다. 브라우저에서 바로 읽힌다 |
| `## Optional` 절로 약관·라이선스를 묶음 | v2.1에서 폐지된 관례다 |
| 만들지 않음 | 사용자가 추가를 요청했다. 비용은 상수 본문 하나이고 sitemap과 같은 원천이라 어긋나지 않는다 |

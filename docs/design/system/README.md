# VOD 클립 다운로더 디자인 시스템 「무색(無色)」

**정의**: 앱이 자기 색을 지우고 콘텐츠·상태·OS 관례만 남겨, 비기술자인 스트리머와 지인이 설명 없이 "붙여넣고, 받고, 파일을 찾는" 일을 끝내게 하는 디자인 시스템이다. Tauri 2 + Svelte 5 데스크톱 앱(`app/`)과 Cloudflare Worker의 서버 렌더 페이지(`worker/`: 랜딩·로그인·관리)가 **한 시스템**이고 전면 적용한다(사용자 결정 1~4).

이 폴더의 문서가 시각·문구·컴포넌트·패턴의 **단일 원천**이다. `README.md`(이 문서)가 결정을, `foundations.md`가 토큰을 확정하고 나머지 문서는 둘을 참조만 한다. 모든 규칙에는 (a) 근거(ID 또는 출처)와 (b) 강제 수단(gate 이름 또는 리뷰 체크리스트 번호 `R*`)이 붙는다. 강제할 수 없는 규칙은 적지 않았다. 확인되지 않은 값은 **[잠정]**, 출처 없는 선택은 **[취향]**으로 표시했다(§6에 모았다). 예시 값(제목·크기·날짜)은 전부 가짜다.

작성 2026-10-09, 편집 2026-10-10(검토 3편 반영). 입력: 결정 브리프(D1~D62, 제약, 현재 결함), 검증 보고서 6개(refuted 값은 쓰지 않았다), 방향 후보 A「무색」·B「작업대」·C「또렷한 다정함」과 판정. 근거는 `docs/research/design-system.md`의 ID로 인용한다: `E-*`(검증된 사실) · `X-*`(버린 주장, 인용 금지) · `A-*`(현재 코드 결함) · `G-*`(격차 보고서 규칙) · `J-*`(판정) · `C1`~`C8`(어울림 기준) · `UT1`~`UT7`(과업) · `Q*`(열린 질문). ID가 없는 절은 약칭 인용(brief §…·judgment §…·users §…·a-copy §…)으로 남기고 "검증되지 않은 조사 서술"로 읽는다(그 문서 §0.3). 보고서 규칙(`G-*`)과 이 시스템의 결정이 다른 곳은 그 문서 §8.1 표가 "뒤집음"으로 적었다.

---

## 1. 원칙

다섯 개다. 각 원칙은 페르소나(현우: Windows·OBS·밤 편집·끊김 불안 / 소영: Mac·사무용 사용자·설치 장벽, users §1.3)와 어울림 기준 C1~C8(users §6)에 근거를 둔다.

| # | 원칙 | 사용자 근거 | 서비스 근거 | 강제 |
|---|---|---|---|---|
| P1 | **OS의 일부처럼.** 수치는 OS 실측·HIG에서 가져오고, 가져올 수 없는 것만 WCAG로 정한다. WCAG가 더 엄격하면 WCAG가 이긴다. 네이티브 타이틀바, OS 커서, OS 스크롤바, OS 진법 | 비기술자는 "OS와 같은 크기·간격"을 설명 없이 읽는다(desktop §3.1). 소영의 최대 불안은 "수상한 앱"(users §1.3) — OS와 같은 얼굴이 가장 설득력 있는 신뢰 신호다 | 글자 13/16, 컨트롤 24/28/36, 가장자리 20, 형제 8, 라벨 6이 전부 AppKit 실측 confirmed(`E-APPLE-02`·`E-APPLE-17`·`E-APPLE-19`). 어두운 환경·배율 100%가 가장 취약하므로(brief §2.4·§2.6) 대비는 실측 AA 이상 | `design-tokens`(대비 전수), `design-lint`(하한·커서·스크롤바), `tauri`(타이틀바·창 설정) |
| P2 | **색은 두 뜻만.** 파랑 = 켜짐·선택·주 동작, 빨강 = 위험. 바탕은 순수 무채색, 정보는 중립, 종류 배지는 글자, 성공색 없음[잠정] | 색맹·야간 모드·HDR에서 색 판별이 흔들린다(g-scale). 색이 적을수록 세 겹(색+아이콘+문구)의 나머지 두 겹이 강해진다. 현우는 "지금 받는 중인 행"을 보러 창을 연다(T2) | C1 검사가 토큰 스캔으로 끝난다(녹색 토큰 0개). HIG "한 색에 한 의미"(`E-APPLE-12`). 정보 배너가 브랜드색과 겹치던 결함(`A-VIS-41`)과 배지 3색 소음(`A-VIS-31`)이 사라진다 | `design-tokens`(C1 HSL 스캔, 초록 0개), `design-icons`(오류·경고 모양 분리) |
| P3 | **한 화면에 확정 지점 하나.** 채워진 버튼은 창에 하나([받기]). 대화상자는 오른쪽 끝 = 안전 = 채움 = Enter, 파괴 동작은 왼쪽 빨간 글자. 퍼센트는 늘 보인다 | T1 "붙여넣기 + 확정 1회"(C4). 비기술자는 선택지가 많으면 멈춘다. 실수 비용이 0인 배치(안전한 쪽이 기본)라 Enter를 눌러도 손실이 없다 | HIG 주 버튼 뷰당 1~2 + 현행 명세 "하나"(`A-VIS-06`). NN/g "위험한 쪽을 기본으로 두지 않는다"와 HIG "기본 trailing"을 규칙 하나로 동시에 만족한다(`J-Q3`, 사용자 결정) | `frontend`(Dialog 테스트: 채움 1개·Enter 대상·Esc), `design-gallery`, 리뷰 `R6` |
| P4 | **면으로 위계, 선은 의미 있는 경계에만. 그림자는 떠 있는 것에만.** 창 바탕 위 흰 그룹 상자(시스템 설정 방식). 장식선 α.10, 입력칸·버튼 테두리만 3:1. 다크는 반전이 아니라 네 단계 계단 | 편집자는 어두운 중립 UI에 익숙하다(users §3.3). 실패 행에 빨강이 5겹이던 소음(`A-VIS-20`)과 색 레일이 사라져 목록이 조용해진다 | C3(다크 1급·면 단계·그림자는 떠 있는 것에만)을 치지직 색 없이 따른다. Worker도 같은 면 규칙으로 "같은 제품"이 된다(`A-WORKER` §0) | `design-lint`(`box-shadow` 허용 목록, 선 1·2px), `design-tokens`(경계 3:1), `R1` |
| P5 | **정지가 기본이고 말은 짧고 정직하다.** 자주 쓰는 상호작용엔 전환이 없다. 해요체, 탓하지 않기, 못 하는 것은 먼저 말하기, 비공식임을 첫 화면에서 | 하루 몇 번 열어 10초 안에 끝내는 흐름(T1)에서 모션은 지연이다. 방송 중 화면 노출(brief §1.4)에서 움직이는 UI는 방송에 잡힌다. 현우의 불안("처음부터 받게 될까")에는 "받은 부분은 그대로 있어요"가 답이다(C6) | HIG motion(`E-APPLE-29`), 하한 엔진에서 `linear()`·`@starting-style`을 쓸 수 없다(brief §2.1). C2·C8(비공식·본인 영상만을 사전에), 앱인토스 해요체(`E-KO-A1`) | `design-tokens`(모션 3단·reduce), `design-copy`(어미·금지어·고지 문자열), `worker`(CSP) |

---

## 2. 문서 지도

| 문서 | 내용 | 소유하는 결정 |
|---|---|---|
| `README.md`(이 문서) | 이름·원칙·우선순위·결정 표 D1~D79·열린 항목·변경 규칙 | 전부의 색인 |
| `foundations.md` | 토큰 전부(이름·값). 색·대비·forced-colors, 글자·척도·글꼴 스택, 간격, 크기, 반경·선·면·그림자, 모션·z-index, 레이아웃, 아이콘, 테마, CSS 하한, 생성물 기대 모양 | D1 D3 D4 D5 D6 D8 D9 D11~D20 D22 D23 D24 D27 D31 D32 |
| `components.md` | 컴포넌트 명세: API 어휘(`variant`·`tone`·`size`·`kind`·`state`), 상태(hover·pressed·disabled·focus), 치수 조합, forced-colors 행, 접근 이름 강제. Button·IconButton·TextField·SecretField·Select·Switch·RadioGroup·Disclosure·Menu·Dialog·ConfirmDialog·Notice·Toast·ErrorAlert·EmptyState·Surface·SettingsRow·FieldRow·PageContainer·Badge·ProgressBar·Spinner·Skeleton·Kbd·Icon·AppMark·DropOverlay·Toolbar | D21 D35 D37(해부) |
| `patterns.md` | 화면 패턴: 홈(빈 상태 3단계·최근 영상·붙여넣기 힌트), 영상 카드, 작업 행과 상태 어휘, 설정, 로그인·거부, 대화상자 배치, 알림 위계와 상태 6종, 진행 표시, 완료 후 동작, 연결 대기, 공지. 문구 예시는 두지 않고 `content.md`의 키를 가리킨다 | D36 D37 D38 D39 D40 D41 D56 D57 |
| `content.md` | 문구: copy deck 규칙, 용어집, 어미·구두점·조사, 숫자·단위·날짜·남은 시간 format, 오류 3요소·L0~L3, 고지 문구, 도움말 문체, 외부 문자열 위생 | D34(문구) D42~D51 |
| `platform.md` | 앱 셸: 커서, 타이틀바, 스크롤바, 줌·글자 크기 설정, Dock·작업 표시줄, 창 복원, 테마 선택, 메뉴 용어, 단축키 표기, 브라우저 키 차단, 클립보드, 잠자기 방지, 저장 위치·경로, OS별 분기 표(진법·라벨·경로) | D2 D7 D25~D30 D47(OS 분기) D55 D56 |
| `web.md` | Worker 페이지: CSP 안에서의 골격(`theme-color`·skip link·heading·`caption`·`th scope`), 읽기 척도 적용 범위, 랜딩 구조·휴대폰 진입·OG, 무스크립트 폼(PRG·flash·오류 요약·멱등), 위험도 2단, 봇·인앱, `/help`·`/privacy`·`/licenses` | D52 D53 D54 |
| `governance.md` | 강제 장치 구현(§4의 gate 일곱 개 명세 `DT*`·`DL*`·`DS*`·`DP*`·`DC*`·`DI*`, 확장 검사 표, 리뷰 체크리스트 R1~R10 본문), 토큰·UI CSS 파이프라인(`design/tokens/*.tokens.json`·`design/ui.css` → 생성기 → `--check`), 근거 등급 E0~E4와 운영(시험 기록 규칙, 텔레메트리 없음), 변경 흐름, 적용 계획 (a)~(f) | D33(과제 등록) D58~D62 |
| `adr/NNNN-slug.md` | 결정 기록(0001~0032). 템플릿과 쓰는 때는 §7 | 개별 결정 |
| `docs/research/design-system.md` | 근거 문서: 약칭 표, 브리프 요약, 검증 결과(confirmed/refuted 목록), 후보 세 개와 판정 요약, 감사 결함 색인(파일:줄). 설계 문서가 인용하는 ID의 원천 | — |

소유권 규칙: 한 결정은 한 문서에만 적는다. 다른 문서는 "`foundations.md` §5.1"처럼 가리키기만 한다. 수치는 `foundations.md`에만 있고(§13 생성물 블록과 §14 상수 표), 다른 문서는 토큰·상수 **이름**을 쓴다. 이름 옆에 값을 함께 적을 때는 `` `--dialog-w` 440``처럼 쓰고, `design-tokens`(DT14)가 §13과 생성물의 패리티를, `scripts-test`의 `spec-check.mjs`(governance §2.9)가 다른 문서의 "이름 + 값" 쌍이 §13·§14와 같은지를 본다. 문구는 `content.md`에만 있고 다른 문서는 copy deck 키를 가리킨다(`design-copy` DC10 문서 패리티).

---

## 3. 읽는 법과 우선순위

1. **이 시스템이 옛 `docs/design/ui-visual.md` 전체와 `docs/design/app.md` §8(화면)·§9(문구)·§10(컴포넌트)의 시각·문구 규칙을 대체한다.** 그 절들의 흐름 규칙(§8.10)·상태 머신·DTO·command는 유지되고, 색·글자·간격·컴포넌트 모양·문구 형식은 이 폴더가 원천이다. 충돌하면 이 폴더가 이긴다. `ui-visual.md`는 대체 표만 담은 호환 스텁으로 남기고(옛 내용은 git 이력의 커밋 `3b9ea8d` 이전, app.md 구현 중 변경 67), 코드 주석의 `ui-visual §n` 인용을 이 폴더의 절로 바꾸는 적용 단계 (b)·(c)에서 지운다. **강제는 적용 PR (a)부터 켜진다. 그 전까지는 R 체크리스트로 지킨다.**
2. `docs/design/app.md`·`worker.md`·`core.md`의 "구현 중 변경"은 그 문서 본문보다 우선한다. 그중 시각·문구에 관한 항목은 이 폴더로 옮기고 원문에는 번호와 "→ system/…"만 남긴다.
3. 이 폴더 안의 우선순위: `README.md` 결정 표 > `foundations.md` > 나머지. 결정 표와 다른 문서가 어긋나면 결정 표가 맞고, 어긋남 자체가 수정 대상이다.
4. 근거의 등급(brief §0.3, g-evid §7.1): E0 외부 지침·플랫폼 규칙, E1 전문가·정적 감사, E2 사용자 자발 신호, E3 우리 사용자 관찰 3명 미만 한 회, E4 두 회 이상 또는 5명 이상. **지금 E3·E4 근거는 하나도 없다.** 그래서 영향이 큰 결정(D5·D11·D16·D36·D42·D44·D62 등)은 "채택(잠정)"이고 첫 사용자 시험(D62)으로 다시 확인한다. 시험 결과는 "N명 중 M명"으로만 쓴다(brief §6.15-2).
5. 사용자가 직접 고른 다섯 가지는 근거만으로 갈리지 않는 결정이었고 뒤집어도 체계가 깨지지 않는다(judgment §3): **강조색 파랑(D5), 헤더에 마크 + 이름(마크가 나오기 전까지 이름만, D33·D34), 대화상자 오른쪽 끝 = 안전 = 채움 = Enter·파괴 동작은 왼쪽 빨간 글자(D36), 앱 본문 13px(Windows 실기 뒤 `--text-body` 하나로 14 전환 가능, D11), 본문 열 가운데 최대 800(D24).**

---

## 4. 강제 수단

규칙마다 아래 이름 중 하나를 단다. gate는 `node scripts/ci/run.mjs <gate>`로 돌고 `scripts/ci/gates.mjs`에 등록된다(cicd.md `parity`). **강제는 적용 PR (a)부터 켜진다. 그 전까지는 R 체크리스트로 지킨다.** 일곱 `design-*` gate는 새로 만들며 명세는 `governance.md`가 적는다. `R*`는 PR 템플릿의 리뷰 체크리스트 번호다.

### 4.1 자동 gate

| gate | 검사하는 것 | 자리 |
|---|---|---|
| `design-tokens` | `design/tokens/*.tokens.json`·`design/ui.css` → 생성물 셋(`app/src/styles/tokens.css`·`app/src/styles/ui.css`·`worker/src/http/site-css.generated.ts`) `--check`, 미정의·미사용 토큰 0, 모든 길이 px·rem 0, 정수 행간·최소 12px, 간격·반경·높이 값 집합, 이름 규칙(foundations §1), 대비 쌍 전수(foundations §2.4, 라이트·다크 판정 92쌍), C1 HSL 스캔, 다크 두 블록 동일, reduce·coarse·contrast 블록 값과 **계산값**(다크 + 대비 증가에서 `--fg-muted` = `--fg`), 시스템 글꼴만(`url(`·`@font-face` 0), z 토큰 사용처 1개, 문서 패리티(§13 사전·§14 상수) | 기존 `frontend`의 `tokens.test.ts`를 대체·확장. `ci-ok` 필수. 검사 번호 `DT1`~`DT17`(governance §2.2) |
| `design-lint` | 선언 단위 파서(`scripts/design/css.mjs`) + 소스 스캔 + prop 어휘: 컴포넌트의 색·px·ms·z-index·font-size·font-weight·border-radius 리터럴 금지, `calc()`는 피연산자가 토큰·`0px`·`100%`·정수 계수뿐인 것만, `--ref-` 직접 사용 금지, 컴포넌트 안 `--` 선언 금지, `!important`, `transition: all`, `outline: none`·`outline: 0`, `:focus-visible`의 `box-shadow`, `forced-color-adjust`, `letter-spacing`, `-webkit-font-smoothing`, `line-height: normal`·리터럴, `break-word`·`justify`, `backdrop-filter`, `cursor: pointer`(앱만), `::-webkit-scrollbar`, 0.5px·1.5px 선(예외: `--icon-stroke` 정의), `calc(… - 1px)`, `translate(-50%`, 정지 글자 요소 `transform`, `:hover`가 `display`·`visibility`·`opacity`·크기를 바꾸는 규칙(`G-INPUT-IN1`), `title=` 허용 목록(`G-INPUT-IN2`), 컴포넌트 안 `@media (pointer …)`·`(hover …)`·`(width …)`, 폭 미디어 쿼리 허용 파일, 좁은 레이아웃 두 블록 동일, 하한 밖 기능(foundations §11 표), `{@html}`, `<svg` 직접 사용, `AccentColor`, `.svelte` 안 한글 리터럴, 셸 규칙(`data-tauri-drag-region`·`not-allowed`·`readText(`·`isImeKey` import·`compositionend`+`setTimeout`·`navigator.platform` 등, governance §2.9) | 신설. `ci-ok` 필수. 검사 번호 `DL1`~`DL14`·`DS1`~`DS9`·`DP1`~`DP5` + 확장 `DX*` |
| `design-copy` | copy deck(`ko.ts`·`errors.ts`·`copy.ts`·`help/*.md`) 검사: 금지어(`(?<!비)공식`·인증·파트너·제공·클릭·"우리"·감탄사·`~시겠어요`·`되어요`·`~기 바랍니다`), 합니다체 어미, 요청 어미 "해 주세요" 단일, "다시 시도해 주세요" 단독 금지, 변수 뒤 조사 패턴(`{…}이`·`‘{…}’은` 꼴 포함) 금지, 숫자+단위 직접 문자열 금지(format 함수만), `...` 세 점(U+2026만), 역할 접미별 마침표, `?`·`!` 범위, 따옴표 ‘ ’만, 구분 기호, 복합어 표기, 중복 값 키 금지, `a11y.*` 어순, 두 deck의 비공식 고지·저작권 줄 동일, 용어집 비표준 어휘(다운로드 동사·링크·조회·폴더 열기·멈춤·중단·허용) 금지, `ol` 대신 번호 박힌 문자열 금지, 오류 코드·HTTP 번호가 제목·본문에 없음, OS 문자열은 `platform` 분기 객체에만, 문서 패리티(`content.md` §15 표 ↔ deck) | 신설. `ci-ok` 필수. 검사 번호 `DC1`~`DC12`(governance §2.4) |
| `design-icons` | `icons.ts` 항목 메타 `{set,name,version}` 필수, 고지 파일과 세트·버전 일치, Feather 유래면 MIT 단락, 은유 유일성(같은 아이콘 ≠ 다른 동작, 예외 `copy`), IconButton 허용 목록(foundations §9 표), stroke가 화면 px 고정(CSS `var(--icon-stroke)`, SVG 속성 리터럴 금지), `currentColor`만, 16·20 두 크기, 앱·Worker 아이콘 원천 동일 | 신설. `ci-ok` 필수. 검사 번호 `DI1`~`DI7`(governance §2.5). DPR1 번짐 측정은 래스터라 `design-gallery`에 있다 |
| `design-gallery` | `/__gallery`(모든 컴포넌트·상태) + 네 화면 + 로그인 화면을 Playwright로 라이트·다크·720×520·960×700·320×231(Windows 텍스트 225% 흉내)·`prefers-reduced-motion`·`prefers-contrast: more`·`forced-colors: active`·`any-pointer: coarse` 흉내·`data-text-scale="x-large"`·`platform=windows` 고정 데이터에서 axe(대비·이름·대상 크기 24/40·리플로우 320), 계산값 검사(다크 + 대비 증가), 정렬선 x, 채움 1개, 아이콘 DPR1 번짐 측정(`icons-blur.mjs`) | 신설. `e2e-web` 작업 안(app 영역). **D14 관찰 중에는 비차단**이고 편입 예정일은 ROADMAP에 적는다. Worker 정적 HTML은 `design-worker` |
| `design-shots` | Playwright 스냅샷(Linux 한 곳, 720·960, DPR 1·2, 라이트·다크·forced) 회귀 | 신설. 관찰 작업(`OBSERVED_JOBS`, app 영역) |
| `design-worker` | Worker 정적 HTML(랜딩·허가·관리·`/auth/done` 결과·확인 페이지·옛 앱 안내)의 갤러리 검사(axe·대상 크기·리플로우 320·forced·contrast more·계산값)와 스냅샷(Linux 한 곳, 1280·390, DPR 1·2, 라이트·다크·forced). `design-gallery`·`design-shots`의 Worker 몫 | 신설. **worker 영역** 관찰 작업(`OBSERVED_JOBS 'design-worker': 'worker'`, `worker/`에 Playwright 설치·`tools.json` 버전 고정). `worker/src/http/`만 바뀐 PR에서도 돈다. 명세는 governance §2.6b |
| `frontend` | vitest·svelte-check: 컴포넌트 단위 테스트(Dialog 버튼 순서·Enter·Esc·포커스, ProgressBar scaleX·reduce, Switch disabled+켜짐, 접근 이름 필수 타입, format 골든, 플랫폼별 설정 행, 로그인 화면 네 요소 렌더, 지연 삭제·토스트 대기열, 취소 라벨·확인 조건), vite `cssTarget` | 기존 |
| `worker` | `worker-config.mjs`: CSP 인라인 `style`·`<style>`·`url(`·`@import` 금지, 골격 meta(`theme-color`·`color-scheme`), 무스크립트 폼 테스트(PRG·flash·오류 요약·멱등), 경로 표 행렬 | 기존 + 골격 검사 추가 |
| `tauri` | `tauri.conf.json` 테스트(decorations·min 720×520·`zoomHotkeysEnabled: false`·`scrollBarStyle`·`visible: false`·window-state), 알림 문자열, Dock 진행 집계, 메뉴 한국어 | 기존 |
| `rust` | 코어·셸: format 함수 골든(JSON을 TS와 공유), `cleanDisplayText`·파일명 자르기, 오류 DTO 원문 분리 | 기존 |
| `scan` | 공개 저장소 규칙(실제 채널·영상·토큰 금지). 문서·fixture의 예시 값 | 기존 |

### 4.2 리뷰 체크리스트(PR 템플릿, `governance.md`가 본문을 소유)

| 번호 | 항목 |
|---|---|
| R1 | 화면을 바꾼 PR은 **네 장**의 스크린샷을 붙인다: 라이트 960, 다크 960, 720×520, forced-colors. 열 정렬선·12px 단독 정보·`fg-disabled` 오용·장식선 단독 의미를 본다 |
| R2 | 토큰을 더하거나 바꾸면 ADR 번호와 근거 등급(E0~E4)을 적는다. [취향] 값은 [취향]이라고 쓴다 |
| R3 | 문구를 바꾸면 copy deck diff와 `content.md` 용어집 대조 결과를 적는다. OS별 문자열은 `platform.md` 분기 표에만 있다 |
| R4 | 글자 토큰(크기·굵기·스택)을 바꾸면 Windows 실기 스크린샷(맑은 고딕 100%·125%)을 붙인다 |
| R5 | 아이콘을 더하면 `foundations.md` §9.1 은유 표에 행을 더하고 광학 보정 시트(격자 위 16·20)를 붙인다 |
| R6 | 대화상자·확인 흐름을 바꾸면 D36 규칙(오른쪽 끝 = 안전 = 채움 = Enter = 기본 포커스, 파괴 = 왼쪽 끝 빨간 글자, 채움은 층마다 1개, Esc = 닫기)과 대조한 표를 적는다 |
| R7 | 새 알림·상태 표시는 위계(행 상태 > 인라인 > 토스트 > 배너 > 대화상자) 중 어디인지, 한 사건에 수단 하나인지 적는다 |
| R8 | Worker 페이지는 JS 없이, 키보드만으로 완주한 기록(`<details>`·폼·skip link)을 적는다 |
| R9 | 새 컴포넌트는 `foundations.md` §2.7 forced-colors 매핑 표에 행을 더한다 |
| R10 | 영향 큰 결정(흐름·화면 구성·핵심 문구·토큰 어휘)을 바꾸면 D62 시험 항목 목록(`governance.md`)에 확인 과업을 더한다 |

---

## 5. 결정 표 D1~D79

열은 최종 값 · 근거 · 강제 수단이다. 근거 끝의 `[잠정]`·`[취향]`은 §6에 확인 방법이 있다. 값의 상세는 "→ 문서 §절"이 가리키는 곳에 있다.

### A. 기반

| D | 최종 값 | 근거 | 강제 |
|---|---|---|---|
| D1 엔진 하한 | **Safari 16.4 / Chrome 111 / WebKitGTK 2.40**, macOS `minimumSystemVersion` 13.3. `cssTarget ['chrome111','safari16.4']` + lightningcss. 하한 밖 기능은 선택지가 아니라 금지(→ foundations §11). 미달 엔진은 시작 때 알린다. Ubuntu 22.04 미갱신(2.36)은 지원 밖 | g-engine, v-desk §2.1(E-04~E-25 행, `E-DESK-E25`)(13.3이 Safari 16.4를 보장하는 첫 macOS). 세 후보 공통 | `design-lint`(금지 목록), `frontend`(vite 설정), `tauri`(minimumSystemVersion) |
| D2 기준 플랫폼 | **macOS 실측 수치가 원천**(A 뼈대). OS가 **규정하는** 값만 분기: 바이트 진법(D47), "Finder에서 보기"/"폴더에서 보기", 경로 표기(`~`·`\`), 메뉴 용어(Apple 한국어), 단축키 표기(⌘/Ctrl). 버튼 순서는 분기하지 않는다(Windows 관례 미확인) | judgment §2.4. 주 사용자가 Windows라는 반론: Windows 수치 관례(14·32)는 Fluent 웹 관례이고 Win32 다운로더는 13px급(A 설명). 분기는 `naming::Platform`처럼 인자로 받아 한 호스트에서 테스트한다 | `design-copy`(OS 문자열은 `platform.md` 표에만), `rust`·`frontend` 골든 |
| D3 토큰 원천 | **DTCG JSON `design/tokens/*.tokens.json` + UI CSS `design/ui.css` → 생성기 `scripts/design/tokens.mjs` → `app/src/styles/tokens.css`·`app/src/styles/ui.css`·`worker/src/http/site-css.generated.ts` 커밋 + `--check`**. 층 ref → sys, comp 비움. 접두 없음. OKLCH 설계 → hex 커밋. 다크 두 블록은 생성기가 복제 | brief D3 권고(bindings·fixture와 같은 패턴), `G-ENGINE-R4`, `A-WORKER-0`(한 원천). C 후보 구조 + A 후보 2층. ADR-0007 | `design-tokens` |
| D4 루트 단위 | **루트 16px, 모든 토큰 px.** 글자 확대는 D28 설정이 글자 토큰만 재정의 | `A-VIS-01`(루트 14로 모든 rem 토큰이 12.5% 작게 렌더되던 P0), g-input(크기 토큰은 글자와 분리) | `design-tokens`(rem 0개) |

### B. 색

| D | 최종 값 | 근거 | 강제 |
|---|---|---|---|
| D5 강조색 | **파랑 OKLCH h 258**(사용자 결정). 채움 `#0067DF`/다크 `#1E72E4`, 글자·포커스 `#085DC7`/`#70ADFB`, 선택면 `#E2F0FF`/`#233651`(→ foundations §2.2·§2.3). 글자용·채움용 분리 | macOS·Windows 기본 강조색이 파랑, C1 범위에서 멀고 상태색과 ΔH 150° 이상, 비기술자에게 "안전한 시스템 버튼"으로 학습됨(`J-Q1`). "정보 = 강조" 혼동(`A-VIS-41`)은 정보 톤을 중립으로 빼서 푼다(D10). 다크 채움은 macOS 값(#0A84FF 3.4:1)보다 어둡게 잡아 흰 글자 4.58:1 | `design-tokens`(C1 스캔, 대비 쌍) |
| D6 중립색 온도 | **순수 무채색(OKLCH C=0)** | Finder·시스템 설정 창 회색이 무채색(apple §3.4). "바탕이 강조색을 모른다"가 어느 강조색에도 맞는다(judgment §2.4). 편집자 색 판단 방해 주장은 출처 없음이라 보조 근거만 | `design-tokens`(gray HSL S=0) |
| D7 테마 | **처음 값은 OS 따름, 모든 OS에서 앱 안 선택**(시스템/밝게/어둡게, 2026-12-29 바꿈). Worker는 OS만 | 사용자 결정(ADR-0813). HIG는 앱별 외관 설정을 피하라고 한다(`E-APPLE-12`). Linux는 GTK3 다크 감지 불신(`G-A11Y-OS10`) | `frontend`(플랫폼별 행), `design-tokens`(`data-theme` 블록) |
| D8 시스템 강조색 | **고정.** 비활성 창 회색 선택(`data-window-active`)은 채택 | WebKit `AccentColor`는 늘 파랑(`E-DESK-R33`). 업계 고정 우세(desktop). Rust 주입은 v2 후보 | `design-lint`(`AccentColor` 금지), `frontend` |
| D9 다크 바탕·면 | **L .24 / .29 / .32 / .35 계단**(`#1F1F1F` → `#2B2B2B` → `#333333` → `#3A3A3A`), 순흑 없음, 떠 있는 것은 안쪽 1px 흰 α.08~.10 선 | g-scale HDR(brief §6.3-5), K10. 다크 선택면 `#233651`은 fg-muted 4.90:1(`A-VIS-30` 탁함 해소) | `design-tokens`(bg L ≥ .2, 대비) |
| D10 상태·종류 색 | **정보 = 중립**(`--surface-2` + ⓘ), **종류 배지 = 중립 면 + 12px 600 글자**, 성인 = "19" 글자, **성공색 없음[잠정]**, block 공지 = `--warning-soft`(danger 아님) **→ 웹 상태 화면(2026-12-16): 성공색 없음 그대로, 상태 셸 판·명사형 제목·다음 할 일·문의 메일 한 줄(ADR-0046).** | `A-VIS-31`·`A-VIS-41`, g-icon(종류 배지 아이콘 불필요), g-outage(공지는 사용자 잘못도 손실도 아님), HIG 한 색 한 의미. 성공색 재검토 조건은 §6-5 | `design-tokens`(초록 0, info 색 토큰 없음), `design-icons` |

### C. 글자

| D | 최종 값 | 근거 | 강제 |
|---|---|---|---|
| D11 본문 크기 | **앱 13/16[잠정]**(사용자 결정 4). **Worker 읽기 페이지 15/22**(`html[data-scale="reading"]`, 랜딩·help·privacy·licenses만). 로그인·관리 페이지는 앱 척도. `--text-body`·`--leading-body` 두 줄만 바꾸면 14/18로 전환되고 컨트롤 28은 그대로 **→ 웹 개편(2026-12-16): 읽기 척도 본문 16/28(폭 600 미만 16/26), 대상은 공개 페이지 + 상태 셸 페이지(ADR-0036, ADR-0037).** | macOS 기본 13(`E-APPLE-01`), C3 12~14, 치지직 웹 12~14. 데스크톱 수렴 14가 반례. 15는 TDS 작은 본문(confirmed)이고 모바일·문서 맥락이라 앱에는 안 쓴다(judgment §2.5). 맑은 고딕 13px **[미확인]** → §6-1 | `design-tokens`(값), `R4` |
| D12 척도·행간 | **12/16 · 13/16 · 13/16 600 · 15/20 600 · 17/22 600**, 읽기 행간 20. 읽기 척도 13/18 · 15/22 · 17/24 · 22/28 · 28/36[잠정]. 행간은 **정수 px 토큰** `--leading-*`. 글자 크기 설정 ×1/×1.3/×2.0[잠정] **→ 웹 개편(2026-12-16): 읽기 척도 13/20 · 16/28 · 24/32 · 48/56, 새 이름 `--text-section`·`--text-sub`·`--text-lead`·`--text-small`(Worker 전용, ADR-0036).** | macOS 텍스트 스타일(`E-APPLE-02`), bigtech 정수 행간, WCAG 1.4.12·1.4.4. 섹션 13 < 카드 15 < 화면 17 역전 해소(`A-VIS-17`) | `design-tokens`(정수·최소 12), `design-gallery`(x-large 리플로우) |
| D13 굵기 | **400 / 600 두 단계.** 500·700·Light 없음 | SEED "500은 플랫폼마다 다르게 보인다", KRDS 기본 400+700. 맑은 고딕의 굵기는 Semilight·Regular·Bold 셋(`E-A11Y-D25`)이고, CSS 600이 Bold로 폴백돼 400과 구별되는지(렌더)만 **[미확인]** → 두 단계가 어느 결과에서도 안전. Light 금지(`E-APPLE-03`) | `design-lint`(font-weight 리터럴), `R4` |
| D14 자간 | **전면 0.** `letter-spacing` 선언 없음 | SF 트래킹 곡선에 가산(`E-APPLE-04`·`E-APPLE-05`), klreq·KRDS 0 | `design-lint` |
| D15 글자 다듬기 | **설정하지 않음** | macOS 전용(`E-DESK-E31`), 한글 굵기 단계를 흐림(`G-ENGINE-R6`, g-scale) | `design-lint` |

### D. 밀도·형태

| D | 최종 값 | 근거 | 강제 |
|---|---|---|---|
| D16 컨트롤 높이 | **24(sm) / 28(기본) / 36(랜딩 CTA만)**, 설정 행 36, 툴바 44[취향], 터치(`any-pointer: coarse`) 40/40/44·행 44·히트 40 | AppKit regular 24·large 28·XL 36 **confirmed**(`E-APPLE-19`, `E-DESK-R37`). "32 수렴" 부분 refuted. 36 기본은 웹 냄새(desktop). Windows 터치 40epx(`G-INPUT-IN4`) | `design-tokens`(coarse 블록), `design-gallery`(대상 크기) |
| D17 간격 | **2·4·6·8·12·16·20·24·32·40**, 가장자리 20, 형제 8, 라벨 6. 이름 = 값. 광학 보정 토큰 없음 | AppKit 상수(`E-APPLE-17`), bigtech 2px 반단계 confirmed | `design-tokens`(값 집합), `design-lint`(px 리터럴) |
| D18 반경 | **배지 4 · 컨트롤 6 · 그룹 10 · 오버레이 12 · 알약(스위치·막대만)**. 동심 10 − 4 = 6 | WWDC25 356 동심(유도식임 명시), Win11 오버레이 > 표면, HIG 캡슐은 눈에 띄는 동작에만(`E-APPLE-20`) | `design-tokens`, `design-lint` |
| D19 면·경계 | **혼합**: 바탕 > 흰 그룹 상자(α.10 장식선) > 떠 있는 것(그림자 3단, 다크 안쪽 선). 의미 경계 `#808080`/`#868686` 모든 바탕에 ≥ 3:1(3.12~4.53). 선은 1·2px만 | brief §6.3(g-scale 실측: 1px은 모든 배율에서 선명, 흐린 원인은 색 부족), `A-DRIFT-S1`(UrlBar 2.89 위반 해소), K10. HIG 베젤(α.15)보다 진하다 — WCAG가 이긴다(P1) | `design-tokens`(경계 8쌍), `design-lint`(선 굵기·box-shadow 허용 목록) |
| D20 포커스 | **`outline: 2px solid var(--focus)` + `outline-offset: 2px`**, 색 `--accent-ink` 불투명(bg 5.57 / 7.11). 버튼류는 `:focus-visible`(키보드만), 입력칸은 브라우저 휴리스틱. `[tabindex="-1"]` 컨테이너만 링 숨김 **→ UI 개편 M1(2026-12-17): 링 숨김은 프로그램이 포커스를 옮기는 비대화형 컨테이너(`data-focus-container`)뿐(정적 검사), 자르는 조상 안의 포커스 대상은 자르지 않는 상자에 두고, 대화상자 첫 포커스 링은 연 쪽을 따른다(앱이 연 것은 표식 `data-focus-ring`으로 늘 보임, patterns §9).** | g-scale(outline은 정수 스냅, box-shadow 링은 반 픽셀 번짐), `E-KO-B6`(forced-colors에서 box-shadow none → 현재 링이 사라지는 P0 F1 해소), WCAG 2.4.13(2px·3:1). macOS α0.5 링은 3:1 미달이라 불투명 | `design-lint`(`outline: none` 금지, 포커스 box-shadow 금지), `design-gallery`(forced) |
| D21 상태 레이어 | **개별 토큰.** hover는 유령 버튼·아이콘 버튼·메뉴 항목·최근 목록 행만(`--surface-2` 채움), 테두리 버튼·작업 행·스위치는 hover 없음. 눌림은 모든 컨트롤이고 hover와 다른 면(`--surface-pressed`, 위험 톤은 `--danger-soft`). 비활성은 전용 색 `--fg-disabled`(opacity 금지), 사유가 있으면 보인다. hover는 상태(오류 테두리)를 덮지 않는다. 유령 버튼 글자는 `--fg`(파랑 아님: 행마다 파랑·빨강이 겹치지 않게, P2) **→ D71이 설치기(NSIS)만 예외로 둔다(2026-12-16): 직접 그린 단추·확인란 모두 포인터 올림 색(휴지·누름 평균). 앱 화면은 그대로.** **→ UI 개편 M2(2026-12-17): 유령은 메뉴 트리거·도구 줄 토글·목록 행 동작 묶음만, 행 끝·절 안 단독 동작은 테두리, 탐색은 링크 요소(밑줄 + 강조 글자색), 빨강은 확인 없이 곧바로 잃는 단추와 대화상자 실행 단추만(ADR-0703, ADR-0050).** | `E-DESK-R30`(Raycast·Evil Martians), HIG 눌림 필수(`E-APPLE-21`), `A-DRIFT-K4`, `A-PRIM-T1`(hover가 invalid를 덮던 특이도 버그), `A-VIS-29`(비활성 주 버튼 회색 상자 → 홈에 채움 버튼 없음) | `design-lint`(`G-INPUT-IN1`·`G-INPUT-IN7`, opacity 비활성), `frontend`, `design-gallery`(hover ≠ pressed 계산값) |
| D22 모션 | **100 / 200 / 300ms**, `cubic-bezier(.2,0,0,1)` 등장·`(.4,0,1,1)` 퇴장, 스프링 없음. reduce: base·slow·진행 1ms, fast(눌림)·opacity 유지, 정보는 숨기지 않음 | NN/g 100~500·등장 > 퇴장(`E-KO-B2`), HIG bounce 0(`E-APPLE-28`·`E-APPLE-29`), web.dev 1ms. 현재 0ms 전면(transitionend 깨짐, 막대 숨김 버그) 탈락 | `design-tokens`(reduce 블록), `design-lint`(ms 리터럴) |
| D23 진행 막대 전환 | **`transform: scaleX` 250ms linear, 값이 줄면 전환 없이 즉시.** forced-colors: 트랙 1px CanvasText, 채움 Highlight, 일시정지 Canvas + 2px CanvasText | g-launch(합성 단계), `G-INTER-DL6`(뒤로 가지 않음), K9 재정의. 틱 250ms = 전환 길이라 계속 움직여 보인다 | `frontend`(ProgressBar), `design-gallery`(forced·reduce) |
| D24 레이아웃 | **열 하나 `--content-max: 800`**(사용자 결정 5), 가운데, 가장자리 20, 툴바 안쪽·배너·토스트·대화상자 같은 열 기준. **분기 600 하나**[잠정] **→ 웹 개편(2026-12-16): 웹은 셸 넷(띠·문서·상태·UI)이고 틀은 모두 1160 하나(글 열 680·UI 열 800은 틀 안에서), 폭 분기는 600 + 문서 셸 안의 960(문서 목록)·1200(오른쪽 목차)(ADR-0036, ADR-0037 사이트 개편 2회차 갱신).** 앱은 그대로. | `A-VIS-02`~`A-VIS-04`(폭 3종·기준선 3종·840 분기 6곳 P0). 720 창에서 꽉 차고 960에서 좌우 80. 800은 A 720·B 960 사이 절충으로 **출처 없음 → ADR-0001** | `design-tokens`, `design-gallery`(720·960), `design-lint`(폭 쿼리 파일 둘) |

### E. 셸·플랫폼

| D | 최종 값 | 근거 | 강제 |
|---|---|---|---|
| D25 커서 | **앱은 `default`**(선택 가능한 글자·입력칸만 `text`, 진짜 URL만 `pointer`, 비활성도 `default`). **웹은 링크·버튼 `pointer`** | HIG pointing-devices(손가락 = URL 링크, `E-DESK-N07`), MS(클릭 가능 요소에도 화살표), Raycast | `design-lint`(앱 CSS `cursor: pointer` 금지) |
| D26 타이틀바 | **네이티브 유지.** 본문 툴바 44에 왼쪽 [마크 + "VOD 클립 다운로더"(마크 전까지 이름만, 13px 600)], 오른쪽 [계정 ▾]·[설정] **→ UI 개편 DC-01·DC-03: 마크가 나왔다(ADR-0065), 오른쪽은 [계정 단추]·[⚙](메뉴 아님, ADR-0066)** | HIG "커스텀 창 UI 금지"(`E-APPLE-15`), Windows Snap Layout 보존(`G-SHELL-H10`). 이름을 그리는 이유: Linux 일부 창 관리자·전체 화면에서 타이틀바가 숨으면 앱 이름이 어디에도 없다(`J-Q2`, 사용자 결정) | `tauri`(decorations), `frontend`(툴바 이름) |
| D27 스크롤바 | **OS 기본** + Windows `scrollBarStyle: fluentOverlay`. `scrollbar-gutter` 못 쓰므로 여백 예약 없음(열 좌우 여백이 흡수) | `E-DESK-R24`(WebView2 125+), N-12·N-13 | `tauri`, `design-lint`(`::-webkit-scrollbar` 금지) |
| D28 줌·글자 크기 | **웹뷰 줌 끔**(`zoomHotkeysEnabled: false`) + 설정 › 디스플레이 › 글자 크기(기본/크게/아주 크게 = ×1/×1.3/×2.0, `data-text-scale`)[잠정]. 컨트롤은 `min-height`라 따라 늘어난다 **→ UI 개편 M1(2026-12-17): 글자를 품은 컨트롤·아이콘·라디오·스위치·배지·퍼센트 칸 크기 토큰도 배율을 따르고(터치와 겹치면 큰 값), 큰 글자에서 카드 제목 줄 제한을 푼다(ADR-0701, ADR-0702).** | WCAG 1.4.4·HIG 200%(`E-APPLE-08`), macOS에 Dynamic Type 없음, `G-SHELL-H3`(Ctrl+±는 실수로 화면이 깨진다), g-input | `tauri`, `design-tokens`(블록), `design-gallery`(x-large) |
| D29 Dock·작업 표시줄 진행 | **켬.** 집계 규칙 g-shell §5.2, 초당 1회 이하, 고대비에서 숨김, 배지는 v1에서 끔. Windows 상태 PAUSED(노랑) ≠ ERROR | Transmission 선례(users §4), `E-DESK-N31`(상태 우선순위 confirmed). "OS의 일부"라면 OS의 진행 자리를 쓴다(P1). ADR-0022 | `tauri`(집계 테스트) |
| D30 창 상태 복원 | **window-state 플러그인 + `visible: false`** → 첫 그림 뒤 show(안전장치) | HIG launching(이전 상태 복원), `E-DESK-R40`(복원 뒤 보이기), g-launch 흰 번쩍임 3겹 | `tauri` |

### F. 아이콘·정체성

| D | 최종 값 | 근거 | 강제 |
|---|---|---|---|
| D31 아이콘 세트 | **Lucide**(ISC + Feather MIT). path 벤더링 `icons.ts` + `{set,name,version}` 메타. 고지는 앱 정보·`licenses/`·`/licenses`에 **즉시**(현재 고지 0개는 위반 상태) | g-icon(SF Symbols·Segoe Fluent Icons 글꼴 사용 불가, brief §2.7; Tabler·Phosphor 등 탈락 사유), 현재 Feather path와 연속 | `design-icons` |
| D32 아이콘 크기·굵기·은유 | **16 / 20 두 크기**(32 없음, 12 금지), **`non-scaling-stroke` 1.5px 고정[잠정]**, `currentColor`, 광학 보정은 에셋 안. 은유 표(→ foundations §9.1): 이어받기 `play` ≠ 다시 시도 `rotate-cw`, 취소는 글자 필수, 오류 `circle-x` ≠ 경고 `triangle-alert`, 완료 `check`, 파일 `file-video`, 폴더 `folder`(라벨만 OS별). 글자 없는 아이콘 버튼은 foundations §9 허용 목록만 | `G-ICON-3`·`G-ICON-4`(뒤집음: 32 없음, 1.5 고정)·`G-ICON-7`(은유 충돌 `A-VIS-23`·`A-VIS-09`·`A-FEAT-G6` 해소), HIG 옆 글자 굵기(`E-APPLE-31`), NN/g 라벨, 상자−아이콘 차 짝수. 1.5의 DPR1 번짐은 §6-4 | `design-icons` |
| D33 앱 아이콘 | **별도 과제**(ADR로 등록). 조건: 전경·배경 분리 원본, 플레이트 = D5 파랑 하나, 치지직 로고·색과 다름, 16px에서 선 2px 이상, 흑백 식별, 글자 없음. 결과물이 **헤더 마크**가 된다(그 전까지 헤더는 이름만) **→ UI 개편 DC-01(2026-12-18): 앱 마크 확정, D5 파랑 판, 모양은 원천(설치기 브랜치) 그대로, 색만 D5(모양 변경은 #297 범위 밖), 툴바 20·설정 정보 절 64(ADR-0065). 앱·Worker·설치기 원천이 같다(바이트 동일)** **→ 웹 개편(2026-12-16): 웹 마크는 이번에도 정하지 않는다, 머리글은 이름 + 배지(ADR-0041).** **→ #297(2026-12-27, 사용자 결정): 모양은 현행(아래 화살표 + 받침선) 유지. 시안 셋(선·틈 2px 다듬기, 아래 채움 삼각형 + 받침선, 구간 괄호)을 실제 아이콘 층 16~48px로 비교한 뒤 골랐다. 새 모양 검토는 #403으로 미룬다.** | g-id(Icon Composer 레이어·마스크 이중, Windows 다크 작업 표시줄 대비 2.98 경계), C1, `J-Q2` | `governance.md` 과제 등록, `R2`, 5초 시험(D62). 판 색은 2026-12-16 D5 파랑으로 맞췄다(마크 모양은 과제로 남음, app.md 구현 중 변경 135 |
| D34 앱 이름·고지 | **"VOD 클립 다운로더" 유지** + 비공식 고지 **4곳**: 랜딩 히어로 바로 아래(스크롤 없이), 랜딩 바닥글, 로그인 첫 화면, 설정 › 정보. Worker 헤더에만 배지 "비공식 도구"(반경 4, 알약 아님 — D18). 창 제목에는 붙이지 않음. 문구는 상수(긴 판 `NOTICE_UNOFFICIAL`·한 줄 `NOTICE_SHORT`, `content.md` §11). 랜딩 title "VOD 클립 다운로더 — 치지직 영상을 받는 비공식 도구" **→ 웹 개편(2026-12-16): 고지 위치 그대로. 웹 고지는 합쇼체로 쓰고 앱·웹 비교는 같은 키 + 사실 낱말(ADR-0034, ADR-0041). 웹 바닥글은 첫 문장만 둔다. 로그인 첫 화면의 고지와 한 줄 고지 상수는 없앴다(ADR-0901).** | `G-ID-R1`·`G-ID-R2`, C2(미충족 → 충족), YouTube API 브랜딩 관례. 개명 트리거(약관 금지·네이버 이의·공개 스토어·KIPRIS)는 `governance.md` §9. 치지직 약관 상표 조항 **[미확인]** → §6-9 | `design-copy`(금지어·두 deck 동일), `worker`(랜딩 고지 위치 테스트) |

### G. 컴포넌트·패턴

| D | 최종 값 | 근거 | 강제 |
|---|---|---|---|
| D35 API 어휘 | **`variant`(외형만, 컴포넌트별 리터럴) · `tone`(neutral/info/warning/danger, 컴포넌트는 부분집합) · `size`(sm/md/lg) · `kind`(vod/clip/rewind/adult, Badge만) · `state`(active/paused/failed/waiting, ProgressBar만)**. 위험은 `tone=danger`(의미). 알림은 **Notice 하나**(`tone × variant`, variant = inline/banner/row/toast). 불리언 prop은 `disabled`·`open`·`loading`·`required`·`readonly`·`invalid`만(`checked`는 없다: 값은 `value`), `onX` 이벤트 하나씩, 접근 이름 필수 타입, id 생성기 하나. Button `loading` 추가. 유일한 원천은 `ui/vocab.ts`(components §1, governance `DP1`~`DP5`) | gov, `A-PRIM-N1`(variant에 의도·외형 혼재)·`N6`(닫기 이벤트 2종)·`N9`(이름 prop 4종)·`N10`(접근 이름 미강제 P0), `A-FEAT-N1`~`N9`(알림 9갈래) | `frontend`(svelte-check 타입), `design-lint` |
| D36 대화상자 버튼 | **오른쪽 끝 = Enter = 채움 = 기본 포커스 = 안전한 쪽**(사용자 결정 3). **안전한 쪽 = 그 대화상자를 연 뒤 아무것도 하지 않은 것과 같은 결과**(현 상태 유지: 계속 받기·그대로 두기·나중에·로그인 유지). 실행 쪽은 **왼쪽**이고 되돌릴 수 없고 무언가를 지우면 빨간 글자 테두리 버튼(`variant=secondary tone=danger`, 버튼 줄 왼쪽 끝), 그 밖(되돌릴 수 있거나, 되돌릴 수 없어도 지우지 않으면, ADR-0031·D68)은 회색 테두리 버튼(채움 버튼 옆). 채움은 포커스할 수 있는 층마다 하나. **Esc = 닫기**(`onclose`, 어떤 버튼도 실행하지 않는다 = 안전한 쪽과 같은 결과). 포인터로 열어도 포커스는 오른쪽 버튼이고 링은 `:focus-visible` 휴리스틱. OS 분기 없음. **보충(2026-12-19, UI 개편 DC-67·DC-71)**: role `alertdialog`·설명 = 본문 첫 문단, danger 실행 단추는 넷(D2·D7·편집자 그만두기·편집기 초안 버리기; ADR-0093). D3(예전 설정)는 대화상자가 아니라 홈 알림(ADR-0095). **보충(2026-12-19, UI 개편 Q-3·DC-F6.13)**: 시간이 지나면 실행되는 창(D9 카운트다운)에서는 실행을 막는 쪽이 안전한 쪽이다(ADR-0601). 대화상자 10종의 제목·라벨 표는 `content.md` §5.3이 소유한다 | HIG 기본 trailing(`E-APPLE-22`) + NN/g "위험한 쪽을 기본으로 두지 않는다"(`G-INTER-CF4` 뒤집음: 면이 아니라 글자) → 안전한 쪽이 trailing·채움. HIG "취소 leading"과 충돌하는 유일한 경우(취소 확인)는 안전한 쪽이 곧 취소이므로 예외로 명시. 규칙 하나가 대화상자 10종(`A-VIS-05`·`A-VIS-06`)을 모두 덮는다. Windows 관례 **[미확인]**이라 분기 안 함. ADR-0005 | `frontend`(Dialog 테스트), `R6`, D62 과업 V2·V3 |
| D37 알림 해부 | **토스트는 본문 열 기준 하단, 폭 = 열 안쪽 폭, 한 번에 하나 보이고 나머지는 대기열.** 정보·완료 토스트는 **6초[취향]** + hover·포커스 정지, 새 토스트가 오면 즉시 대체된다. 오류·동작 있는 토스트는 대체되지 않고 닫을 때까지 남으며 뒤에 온 것은 줄을 선다(오류가 몰려도 유실 없음). 예외: [되돌리기] 토스트는 6초 + 정지이고 지연 삭제는 그 토스트가 닫힐 때(타이머·[×]·대기열 교체 모두) 확정된다. 같은 동작은 다른 곳에서도. 토스트가 떠 있는 동안 스크롤 영역 바닥에 토스트 높이만큼 여백. 배너는 h1 앞 한 장, 오류 우선, 정보 = `--surface-2`, 경고·block = `--warning-soft`, 오류 = `--danger-soft`. 복사 확인은 버튼 라벨 전환("복사했어요") **→ D70이 보완(2026-11-02): 키보드로 지운 작업 목록 되돌리기 토스트는 닫을 때까지(편집자 빼기는 6초 그대로), Mod+Z, 낭독은 상주 영역(ADR-0033).** **→ ADR-0075·0076이 바꿈(2026-12-18, UI 개편 M9): "한 번에 하나"는 최대 3장 쌓기(정보 ≤ 1, 새 것 아래, 사이 16px, 보이는 장 수는 높이 예산 B로, 넘치면 밀려난 동작·danger 장은 보류)로, [되돌리기] 토스트는 입력 방식과 상관없이 닫을 때까지(편집자 빼기만 6초에 회수 확정, 보류 중에도 제때), 같은 종류 지우기는 한 장으로 합친다. 상수는 foundations.md §14 `TOAST_MAX`·`TOAST_KEPT_FLOOR`·`TOAST_GAP`.** | Carbon·GOV.UK(`E-KO-31`·`E-KO-32`), `G-INTER-NT5`·`G-INTER-NT6`·`G-INTER-NT7`(`NT7` 10초·`NT8` 3개는 뒤집음: 대기열), `G-OUTAGE` 위계, WCAG 2.2.2(포커스 중만 정지는 수단이 아님), `A-VIS-32`(창 기준 토스트가 목록을 가림). 6초는 출처 없음(ADR-0009) | `frontend`(Toast 대기열·지연 삭제·Banner), `design-gallery`, `R7` |
| D38 OS 알림 | 제목 **"다운로드를 마쳤어요"** / 본문 = 정리된 영상 제목(**40자소 절단[취향]**, 묶음 "{첫 제목} 외 {n}개"). 실패는 따로 묶음. 채널명·경로·URL·쿠키·오류 원문 금지. 앱이 앞에 있으면 OS 알림 대신 행 상태. Linux는 `<>&` 이스케이프. 문자열은 `content.md` §14 한 곳. **(f4, 2026-12-17)** 종류별 설정 스위치 둘(완료·문제 = 실패 + 받기 멈춤, 기본 켬)을 따른다: 묶음을 다 모은 뒤 그 시점 값으로 꺼진 종류를 빼고("외 {n}개"에도 세지 않음), 나가는 알림이 없는 묶음은 주의 요청도 없다. f6 끄기 경고는 묶음 대기 없이 즉시이고 종류 표 밖(두 스위치를 꺼도 나간다)(ADR-0089: 잠재우기·끄기 경고 둘, 창 비활성일 때만, 앱 안 D9와 함께) | HIG 알림(앱 이름 금지·제목 끝 구두점 없음·본문 완전한 문장, `E-DESK-N34`), `G-SHELL-NS21`·`G-SHELL-NS22`(20자·3초는 뒤집음, `X-DESK-N45`), `G-UGT-R*`. 서명 없는 macOS에서 알림이 뜨는지 **[미확인]** | `tauri`(문자열 테스트 = deck 상수), `design-copy` **(d)에서 반영**(구현 상태 표시, 결정 본문은 그대로) |
| D39 완료 후 동작 | **[열기] 다음 [Finder에서 보기]/[폴더에서 보기]**(아이콘 `file-video`·`folder`). 파일이 없으면 [열기] 숨김. 완료 11개 넘으면 그룹 접힘 + 최근 5개. 멈춘 지 30일 "{n}일 전에 멈췄어요 · 디스크 {size} 차지". "편집기로 보내기" 없음. 보관 기한은 추정하지 않고 "올린 지 {n}일"만 | g-handoff, g-repeat(Chrome Remove는 목록만), `X-ID-U31`(보관 기한 값은 확정 불가 → 쓰지 않음) | `frontend`, `design-copy` |
| D40 잠자기·대기 | **잠자기 방지 기본 켬**(유휴 잠자기만) + 설정 토글(`settings.keepAwake`). **"연결 대기" 단계**: 막대 줄무늬(forced는 dashed), 퍼센트 유지, 속도·남은 시간 숨김, 빨강·실패 문구 없음. 상태 조각 `job.status.waitingNetwork`("연결 대기 중 · 2분째 · 1.6GB 받음") + 본문 줄 `job.waitingNetwork.body` **→ D72가 설치기(NSIS)만 예외로 둔다(2026-12-16): 끝을 모르는 단계는 정지 줄무늬 대신 움직이는 불확정 막대.** | `G-POWER-R8`·`G-POWER-R11`·`G-POWER-R13`~`G-POWER-R15`(macOS·Windows·systemd inhibitor, Transmission), brief §6.9-7(대기는 오류가 아님). ADR-0024 | `rust`·`tauri`(상태 머신), `frontend`, `design-copy`(상태 조각에 해요체 없음) |
| D41 서비스 공지 | **Worker `GET /notice`**(인증 없음, 활성 1개, 만료 ≤ 72h, fail-open) + 배너 `--warning-soft` + 실패 지점 인라인. 종류별 새 받기만 막고 앱 전체는 막지 않음. 진단 3분류(local/service/unknown)로 "인터넷이 불안정해요"가 치지직 장애에 사용자를 탓하지 않게 | g-outage(어느 사례에도 없어 설계로 정당화, yt-dlp 분류, GOV.UK) | `worker`, `frontend`, `design-copy` |

### H. 문구

| D | 최종 값 | 근거 | 강제 |
|---|---|---|---|
| D42 받기/다운로드 | **앱은 "다운로드" 한 낱말**(명사·동작 모두, UI 개편 DC-26 ①, ADR-0602): 버튼 [다운로드]·[이어서 다운로드]·[처음부터 다시 다운로드], 그룹 "다운로드 중"·"완료되지 않음". 동사 "받다"는 내려받기 뜻으로 쓰지 않는다(다른 뜻 "주소를 새로 받는 중"·"허가를 받다"는 그대로). 생방송은 처음부터 끝까지 "녹화"([녹화하기]·[녹화 마치기]·[녹화 계속], DC-26 ②). 웹(랜딩 "macOS용 받기" 등 사이트 고유 설명문)은 사이트 작업이 정할 때까지 "받기"로 남는 알려진 불일치(DC-26 ⑦, ADR-0602). 카드의 [불러오기]는 테두리 버튼(채움은 [다운로드]만) | a-copy 혼용 해소, `A-FEAT-D11`(주 버튼 둘), 세 후보 일치. 실제 사용자 어휘 **[미확인]**(g-evid §1.5 → D62 과업문에 화면 단어 금지) | `design-copy`(용어집) |
| D43 용어집 | 닫기(창·카드)/취소(작업) · "네이버 로그인 정보"(쿠키만)/"로그인"(앱 계정) · 일시정지·이어받기("멈춤"·"중단" 금지) · 그룹 머리 "받는 중 · 대기 중 · 받다 만 · 완료"("받다 만"은 [잠정], `content.md` §16-1) · 허가("허용" 금지, Worker 포함) · 서버는 "로그인 서버"·"치지직"·"영상 서버" · .part = "받다 만 파일"/"받은 부분" · 주소("링크" 금지) · 불러오기(영상)/가져오기(설정) · 목록/파일("목록에서 지우기"는 파일을 지우지 않음) · "폴더에서 보기"(reveal) · 빠른 다시보기/일반 VOD/클립("다시보기" 단독·상위어 "VOD" 금지 → "영상") · "인터넷"(네트워크 대신) · 메뉴는 Apple 한국어. 전체 표는 `content.md` §4 | `A-COPY-P0-2`·`P0-4`·P1, `G-REPEAT-*`, `G-HANDOFF-H1`, `E-KO-A1`, C 후보 "인터넷". 용어집은 HIG 권고가 아니라 우리 선택(`X-KO-A8a` 반영) | `design-copy` |
| D44 요청 어미 | **"~해 주세요" 전면**(단계 안내 포함). 상태 조각은 명사형("받는 중 · 2.3GB / 4.0GB", "일시정지됨"; 유일한 예외 D50 "곧 끝나요"), 사건 설명 문장은 행의 본문 줄(해요체). "되어요" → "돼요", 금지는 "~하지 마세요", `~시겠어요?` 금지. 도움말은 누르다·고르다·열다("클릭" 금지) **→ 웹 문체(2026-12-16): 이 행은 앱 deck만. 웹 deck은 본문 합쇼체, 요청만 ~하세요, 제목·버튼 명사형(ADR-0034).** | 앱인토스 해요체 전면(`E-KO-A1`), 규칙이 하나면 검사가 하나(A). 현재 3갈래(`A-COPY-P1-8`) | `design-copy` |
| D45 구두점 | 마침표는 **역할**로 정한다: 제목·라벨·버튼·메뉴·배지·placeholder·그룹 머리·상태 줄·토스트 **없음**, 본문·도움말·대화상자 본문·오류 본문·배너·Worker 문단 **있음**(한 문장이어도). 말줄임 U+2026 한 글자, 다른 창을 여는 버튼에 붙임([변경…] [로그아웃…]), 진행 문구에는 붙이지 않음. 구분자 " · "(공백), 열거 "·"(붙임), 메뉴 경로 "›", 따옴표 ‘’(U+2018/2019) **→ 웹에도 그대로 적용(ADR-0034, ADR-0046).** | 국립국어원(표제어·표어 마침표 없음, `E-KO-A7`), HIG(창 여는 버튼 말줄임·알림 제목 끝 구두점 없음). C의 [변경]·[로그아웃] 말줄임 누락 교정(`J-F-C8`) | `design-copy` **(d)에서 반영**(구현 상태 표시, 결정 본문은 그대로) |
| D46 조사 | **변수 뒤에 조사가 오지 않게 재구성** + 따옴표. "‘{제목}’ 받기를 취소할까요?", "새 버전이 있어요: {version}". `을(를)` 이중 표기 안 함 | korea, `A-COPY-P0-1`(버전 조사 하드코딩). MS 이중 표기는 근거가 있지만 해요체와 어울리지 않음 | `design-copy`(패턴 금지) |
| D47 바이트 | **OS 진법**(Windows 1024 / macOS·Linux 1000), 라벨 KB·MB·GB(KiB 금지), 속도 MB/s(Mbps 금지). 완료 유효숫자 3자리(7.82GB), 진행 소수 1자리(2.3GB / 4.0GB), 예상 "약". 바이트 수 툴팁. 저장 공간 오류도 같은 함수. **보충(2026-12-19, UI 개편 DC-68, ADR-0006 개정)**: 정수부 ≤ 999(1024 진법 1000~1023은 다음 단위 `0.xx`), Windows는 탐색기식 두 단계 자르기·그 밖은 반올림, 구분자 없음, 같은 바이트는 같은 함수의 같은 글자 | g-units(Finder 8.4GB vs 탐색기 7.82GB를 각 OS 사용자가 보는 값과 맞춤 — P1의 직접 귀결). Windows 탐색기 진법·자르기는 DC-68로 닫음(§6-10) | `rust`·`frontend` 골든(JSON 공유) **(d)에서 반영**(구현 상태 표시, 결정 본문은 그대로) |
| D48 숫자·단위 띄어쓰기 | **붙임** "7.8GB", "12.4MB/s", "58%". `UNIT_GAP` 상수 하나 | ko-localized `ByteCountFormatter` 실측 "8.4GB"와 CLDR ko(`E-A11Y-U14`. "Finder 문자열" 인용은 `X-A11Y-U16` refuted이나 결론 동일). 국립국어원은 라틴 단위를 다루지 않음(`E-A11Y-U25`) | 골든, `design-copy`(직접 문자열 금지) **(d)에서 반영**(구현 상태 표시, 결정 본문은 그대로) |
| D49 날짜·시각 | **"2026. 10. 3. 오후 9:00"**, 올해는 "10월 3일 오후 9:00", 상대는 방금/N분 전/N시간 전/어제까지, 요일 없음, 12시간. API 날짜는 KST 그대로. Worker 관리 화면도 같은 함수 | g-units(Apple·ICU·문장 부호 규정 공통형, v-a11y U17·`E-A11Y-U19`·v-a11y U27 confirmed). B의 24시간은 취향이라 버림 | 골든 |
| D50 남은 시간 | **"곧 끝나요 / 1분 미만 남음 / 약 14분 남음 / 약 1시간 20분 남음 / 남은 시간 계산 중"**. 영상 길이는 H:MM:SS. ETA는 EMA, 1초 1회 갱신[취향] | Finder 한국어 문자열 "약 N분"(`E-A11Y-U15` confirmed). 초 단위는 흔들린다 | 골든 |
| D51 도움말 | **앱 번들 짧은 판 + 랜딩 `/help` 전체 판**, 원천 `help/<id>.md` 하나, 앵커 id는 추가만. 오류 → L0 제목+본문+동작 / L1 "자세히"(코드·원문·[문제 보고용 정보 복사]) / L2 도움말 링크 / L3 웹. 글·도식 기본(스크린샷은 OS마다 달라짐) **→ 웹 개편(2026-12-16): help·docs·법률 원천이 같은 문법(소제목 id·링크·그림 alt 필수·표·콜아웃), 사용자 문서 `/docs`, 그림은 합성 데이터 + 캡션에 OS(ADR-0039, ADR-0040).** | g-help(앱 CSP connect-src ipc만), C6 | `frontend`, `worker`, `design-copy` |

### I. Worker·웹

| D | 최종 값 | 근거 | 강제 |
|---|---|---|---|
| D52 Worker JS | **계속 없음.** 복사 버튼·테마 토글·QR 없음. xattr 명령은 선택 가능한 코드 블록 + "이 명령 말고 다른 명령을 붙여넣으라고 하지 않아요 … 사기예요" + "이 명령은 '인터넷에서 받은 파일' 표시만 지워요" | a-worker CSP, g-privacy G1(터미널 명령 안내와 사기 패턴 구별), `<details>`는 JS 없이 동작 | `worker`(CSP·인라인 금지) |
| D53 랜딩 구조 | **내 OS 큰 버튼 하나**(36, 유일한 채움) + "다른 운영체제" 접힘 + 설치 안내 펼침 + "파일 확인(선택)" SHA-256 접힘 + 휴대폰 블록 먼저(UA `Mobi`·`Sec-CH-UA-Mobile`만, 숨기지 않음). "Apple Silicon(M1 이후) Mac만 지원해요"·최소 OS 한 줄 상시, "자동 업데이트" 약속 없음. macOS "그래도 열기" 경로 먼저 + xattr 폴백, Windows SAC·Linux libfuse2 안내, "처음 열면 로그인해요"·"막히면"(정보 복사 → 관리자) 절. OG 1200×630 PNG, 카카오 2:1 크롭 안전 영역, 로고·캡처·채널명 없음. `<table caption>` + `th scope`, skip link, `theme-color` 2종 **→ 웹 개편(2026-12-16): 내 OS 큰 버튼 하나는 유지, 다른 운영체제·파일 확인은 `/download`, 웹 로그인·내 기기는 `/me`, 랜딩은 쿠키를 읽지 않는다(ADR-0038, ADR-0043, ADR-0045).** | g-install·`G-WEB-R1`~`G-WEB-R16`, B 후보 골격(brief §6.13-2를 유일하게 다 지킴, judgment §2.2-6), C2(히어로 아래 고지) | `worker`(골격 테스트), `R8` |
| D54 웹 폼 위험도 | **2단**: 차단(예전의 허가 빼기, 2026-10-18 자동 허가 도입)만 확인 페이지(`confirmDisallow.*`: "이 채널을 차단할까요?" / 왼쪽 [차단](빨간 글자) / 오른쪽 링크 "허가한 채널 목록으로"), 나머지 즉시 + 일회 알림. `tone=danger`는 되돌릴 수 없는 것에만(비파괴 "지우기"·대기 취소는 아님) | `G-WEB-R17`~`G-WEB-R24`(GOV.UK·MoJ confirm-an-action, WCAG 3.3.4), `A-WORKER-3.1`(danger 과용) | `worker`(폼 테스트) |

### J. 설치·법

| D | 최종 값 | 근거 | 강제 |
|---|---|---|---|
| D55 서명·SAC | macOS **현재 유지**(손상 경고 + "그래도 열기" 우선·xattr 폴백 안내), ad-hoc 서명은 실기 확인 뒤 결정[잠정]. Windows SAC는 **안내 문단**("켜져 있으면 설치할 수 없어요, 끄는 방법은…"). 비용 0 원칙(서명 구독 없음) | g-install(소영의 최대 마찰), judgment §2.2-6. ad-hoc·SAC 실기 **[미확인]** → §6-11 | `R8`(랜딩 문단), `governance.md` 과제 |
| D56 클립보드 제안 | **macOS `NSPasteboard.accessBehavior == alwaysAllow`일 때만 포커스 시 읽기**, 아니면 제안 끔. 붙여넣기·최근 목록이 대안 경로 | g-ime(15.4+ 기본 ask, 확인 창은 신뢰를 깎음), Wayland 제약. ADR-0023 | `tauri` |
| D57 업데이트 확인 노출 | **늘 보이되** 로그인 필요 상태는 문구로. 버전 "0.1.2"(v 없음), 코어 버전은 [정보 복사]에만. 실패해도 "지금 버전은 계속 쓸 수 있어요" | g-legal D5, g-install(Sparkle 관례) | `frontend`, `design-copy` |
| D58 앱 라이선스 | **사람 결정, 보류.** 정보 화면 "이용 조건" 행과 `/terms`가 이에 달림. 결정 전까지 저작권 줄 "모든 권리 보유" | `G-LEGAL-D1`, `docs/public-release.md:67` | ADR 필수(`R2`) |
| D59 AppImage·LGPL | **사람 결정, 보류.** 먼저 실제 `.so` 목록 확인. 계속 배포하면 LGPL 고지·소스 제안 파일 + `.so` 목록 gate | g-legal D2, libfuse2 문제(brief §2.8) | ADR 필수 |
| D60 이용 조건 페이지 | **`/terms` 없음으로 시작.** 처리방침 `/privacy` + 비공식 고지로 충분. 허가 목록이 커지면 다시 본다 **→ 뒤집힘(2026-12-16): `/terms`를 둔다(ADR-0035).** | g-legal D3 권고 | ADR 필수 |

### K. 운영

| D | 최종 값 | 근거 | 강제 |
|---|---|---|---|
| D61 강제 장치 | §4.1 일곱 gate: `design-tokens`·`design-lint`·`design-copy`·`design-icons`는 `ci-ok` 필수, `design-gallery`는 `e2e-web` 안(D14 관찰 뒤 필수), `design-shots`는 관찰(app 영역), `design-worker`는 관찰(worker 영역: Worker 페이지만 바뀐 PR에서 app 전체를 켜지 않으려고 Worker 촬영을 따로 둔다, 2026-10-10 사용자 결정). 스냅샷은 Linux 한 곳(시스템 글꼴이 OS마다 다름), `--force-device-scale-factor`로 DPR | gov, a-drift §강제 장치 지도(없는 것 9개), g-scale(`deviceScaleFactor`는 스냅 재현 안 함) | `parity`(gates.mjs 등록) |
| D62 첫 사용자 시험 | **둘 다**(적용 전 현재 앱 기준선 + 적용 뒤). 회당 3명(스트리머·지인 각 1명 이상), 두 회 이상, 과업 UT1~UT7(`governance.md` §6.2. 편집자 위임 과업 UT8·UT9는 기능이 들어간 뒤의 회차끼리만 합산한다, ADR-0026), 판정은 관찰 횟수+심각도, "N명 중 M명"으로만. 시험 기록에 채널명·제목 금지. 확인 과업 V1~V10(`governance.md` §6.4): 완료를 색 없이 알아보는가 / 오른쪽 파랑을 안전으로 읽는가 / 왼쪽 빨간 글자를 파괴로 읽는가 / 13px이 작게 느껴지는가 / 헤더 이름만으로 무엇인지 아는가 / 툴바 톱니를 찾는가 / 연결 대기를 오류로 읽는가 / 토스트 6초를 다 읽는가 / 편집자 행이 숨겨지지 않으면서 튀지 않는가 / 로그인 = 수락에 놀라는가(V9·V10, ADR-0026) | `G-EVID-R1`~`G-EVID-R10`, `J-Q1`~`J-Q5` | `R10`, `governance.md` 시험 항목 목록 |
| D63 생방송 녹화 | **종류 배지 "생방송"**, 진행 중인 방송을 받을 때만 명사 **"녹화"**(상태 줄 "녹화 중 · 1시간 2분 · 3.4GB"), 끝내는 버튼 **[녹화 마치기]**(받은 만큼 최종 파일로 마무리). 일시정지·진행 막대·남은 시간 없음. 본인 채널 게이트 그대로 | 사용자 결정(2026-10-16). 길이를 모르는 대상은 퍼센트를 만들지 않는다(D40·patterns §3.2). ADR-0025 | `design-copy`, `frontend` |
| D64 받기 전 미리보기 | 카드 안 `Disclosure variant="inline"` **"미리보기"**, **기본 접힘**, 펼칠 때 `watch_open`·접거나 카드가 사라지면 `watch_close`. 자동재생 없음(`preload="metadata"`), 네이티브 `controls`, 화면은 16:9에 최대 높이 토큰 `--watch-max-h` **360px** [잠정]. 실패는 inline Notice 하나("미리보기를 열 수 없어요." + [다시 시도] + [치지직에서 보기]), 게이트 거부는 받기와 같은 오류 문구. 줄은 받을 수 있는 통짜 mp4 카드와 빠른 다시보기 카드(`ownership`이 `notOwn`·`unknown`이 아니고 재생 방식이 `progressive`·`liveRewindHls`, 후자는 PV-6부터)에만 있고 생방송에는 없다. 새 말은 용어집 "미리보기"(쓰지 않는 말 "프리뷰")이며 "재생"·"재생기"는 DC1이 문구 전체에서 막는다 **→ D66으로 바뀜(2026-10-21): 기본 접힘·펼칠 때 `watch_open`은 D66이 뒤집었다(본문은 기록으로 둔다).** | 사용자 결정(2026-10-20), `docs/design/features/preview.md` PV14, 검토 반영 P3·P4·P9. `--watch-max-h`는 실측(M-PV-1)으로 조인다. ADR-0027. **확정(2026-10-20, PV-8)**: 결정 값은 구현(app.md 110·113·114)과 같다. 확정이 아닌 것은 높이 상수 360px 하나뿐이다(→ 216 상한과 창 높이 30%·열 폭 식으로 조였다, ADR-0064, 2026-12-18). ADR-0027은 근거 등급 E1이라 `채택(잠정)`을 유지한다(DA6: E3 미만은 `채택`이 안 된다)(이후 폐기, D66) | `frontend`, `design-copy`, `design-tokens`, `design-gallery`(카드 미리보기 펼침·실패 장면) |
| D65 구간 막대(미리보기 구간 편집) | **→ D75로 바뀜(2026-12-28).** 빠른 다시보기 미리보기의 `<video>` 아래에 기능 컴포넌트 `receive/RangeTimeline.svelte`를 둔다. 네이티브 `controls`는 그대로다(ADR-0027 결정 2 위에 덧붙임, 뒤집지 않는다). 막대 안에 선택 띠(`--accent`)·재생 위치(`--fg` 2px 선, 높이는 트랙 두께만)·손잡이 둘(`role="slider"`, 면 `--accent`, 대괄호 `[`·`]` 모양, 트랙 밖으로 튀어나옴)을 그린다. 색만이 아니라 높이와 턱 모양이 재생 위치와 손잡이를 가른다(WCAG 1.4.1). 누름 영역은 앵커에서 바깥쪽으로만 펴 붙은 손잡이가 겹치지 않는다. 눌림은 면을 `--accent-pressed`로 채운다. 위치는 `style:--p`(0~1)뿐이고 새 토큰은 없다. 순서가 뒤집히면 띠를 그리지 않고 두 손잡이의 경계는 모두 `[0, floor(길이)]`다. 재생 전 막대(meta 길이)와 결합 조건은 D66 **→ D67로 바뀜(2026-10-22, RE-4): 카드 안 구간 막대는 창 전체 편집 화면의 타임라인 패널(`EditorTimeline`)로 대체되고 `RangeTimeline.svelte`는 지웠다. 손잡이 값 계약(정수 초, 서로 넘지 못함)과 지금 위치선 `--fg`는 그대로 쓴다. 본문은 기록으로 둔다. → UI 개편 M15(2026-12-18): hls.js 경로의 네이티브 `controls`도 끈다(ADR-0080), "네이티브 controls는 그대로다"는 네이티브 재생 경로에만 남는다. → UI 개편 M16(2026-12-18, ADR-0082): 지금 위치선 머리는 눈금 글자 칸 아래(눈금 줄 높이 max(`--hit-min`, 글자 줄 + 8)), 같은 쪽 밖 손잡이 둘은 가로로 나란히, forced에서 구간 안쪽 칠(`Highlight`)과 칠 옆 짝(손잡이 `ButtonFace`+`ButtonText`, 위치선 `Canvas` 윤곽).** | 사용자 결정(2026-10-20), `docs/design/features/preview-ux.md` PVU1·PVU4·PVU9·PVU15·PVU16, 검토 반영. `--p` 예외 범위를 ProgressBar 하나에서 막대 둘로 넓힌다(DL7·DS2·DT2). 막대 실기(M-PVU-2) 전이라 [잠정]. ADR-0028 | `frontend`(옛 `RangeTimeline.test.ts`, 지금은 `EditorTimeline.test.ts`), `design-lint`, `design-tokens`(DT8 `fg / accent` 쌍) |
| D66 미리보기·구간 섹션 | **→ D75로 바뀜(2026-12-28).** 카드 안 `Disclosure variant="inline"` 한 섹션. 빠른 다시보기는 "미리보기·구간"(영상 자리 → 구간 막대 → 조작 줄(결합 때) → 구간 칸 줄), 일반 VOD·클립은 "미리보기"(영상 자리). 기본 펼침이고 열림은 앱 메모리에 기억(앱 재시작 때 펼침). 영상 자리는 처음에 **표지 자리**(16:9 `--surface-2` 상자 + [영상 보기])이고 **[영상 보기]를 누를 때 `watch_open`**, 누르기 전 요청 0. 누른 뒤 `play()`는 한 번 시도하고 거절은 조용히 넘긴다. 섹션이 접히면 구간은 적용되지 않는다. 칸 빈칸 = 전체. `notOwn`·`unknown`·생방송에는 섹션이 없다. **적용 단계**: PS-2(표지 자리·누를 때 세션)가 먼저 들어갔고(그 사이 master는 기본 접힘이었다, PVU-2가 D65를 마운트 전에 쓴 선례), PS-3(한 섹션·기본 펼침·기억·빈칸 = 전체·재생 전 막대)이 이어서 들어갔다. 카드가 길어져 높이 예산은 patterns §15에 다시 적었다 | 사용자 결정(2026-10-21), `docs/design/features/preview-ux2.md` PS5~PS12·PS15~PS17. 근거 등급 E0(사용자 결정)·E1이라 `채택(잠정)`. 실제 표지 이미지는 새 command와 누르기 전 요청이 필요해 후속(§12). ADR-0029가 ADR-0027을 폐기한다 **→ 빠른 다시보기는 D67로 바뀜(2026-10-22). 일반 VOD·클립 "미리보기" 섹션은 그대로** | `frontend`, `e2e-web`, `design-copy`, `design-lint`, `design-shots`(관찰) |
| D67 구간 편집 화면 | **→ D75로 바뀜(2026-12-28).** 빠른 다시보기와 일반 VOD(2026-12-27, app.md 985)의 구간은 **창 전체 편집 화면**(`receive/RangeEditor.svelte`, 레이어는 `ui/Sheet.svelte`)에서 고르고, 카드에는 구간 줄 하나(`RangeSummary`: "구간 · 전체" 또는 "0:10:00~0:40:00 · 길이 0:30:00" + [구간 편집…] + 있으면 [구간 지우기])만 둔다. 상태는 셋이다: 카드의 확정 구간 `applied`, 편집 화면의 초안 `draft`, 열림 `editorOpen`. [구간 적용하기](⌘↩/Ctrl+Enter)가 검증을 통과해야만 초안이 `applied`가 되고, [닫기]·Esc는 초안만 버린다(확인 없음). 레이어는 공용 `modalLayer`(층 스택, 맨 위 층 말고 body의 모든 자식을 inert로 다시 계산)로 body 직속에 붙고 Dialog도 같은 것을 쓴다. 세션은 편집 화면 안 [영상 보기]를 눌렀을 때 연다(D66 그대로). 영상과의 결합(`coupled` = hls.js나 통짜 mp4로 붙고 메타데이터를 읽음)이 되기 전에는 조작 줄이 모두 disabled이고 타임라인·칸이 칸 편집기로만 동작한다. 열린 동안 창 수준 처리기(Mod+L·Mod+,·붙여넣기·드롭·macOS 메뉴·카드의 Mod+Enter)를 거르고 길게 누른 Esc는 한 층만 닫는다. 글자 있는 "편집"을 굳은 한자어 허용 목록에 더하고, 용어집에 "타임라인"(쓰지 않는 말: 막대)·"구간 편집"을 더한다. **ADR-0005(대화상자 버튼 배치)의 범위 밖이다**: 이 화면은 `role="dialog"`지만 확인·선택을 묻는 대화상자가 아니라 창 전체 시트형 편집기라 오른쪽 끝 primary가 상태를 바꾸는 [구간 적용하기]이고 [닫기]가 단독 라벨이다. 안전은 "닫기 = 초안만 버림, 확정값 그대로"로 지킨다. 반복 토글 켜짐은 중립 눌림 면 + 1px `--border-strong`(RE-5), 아이콘 단추 허용 목록 확장(RE-5), 포인터 하나로 하는 확대(RE-4). **적용 단계**: RE-3 셸·상태·진입(타임라인은 옛 막대, 조작 줄은 옛 글자 단추) / RE-4 타임라인(눈금·단색 트랙·흐림 `--range-dim`·띠·`--accent-ink` 손잡이·확대·이동·범위 막대·화면 밖 손잡이·[전체 보기] `scan`, 새 토큰 `--range-dim`·`--timeline-*`와 대비 쌍, 구간 편집 타임라인만 휠 리스너를 직접 단다 DX4) / RE-5 조작 줄·키(D66이 PS-2·PS-3을 나눠 적은 선례). RE-3은 새 토큰 없이 `--z-dialog`를 쓰는 `.fullsheet`(ui.css)와 코드 상수(`VIDEO_MIN_H`·`controlsMinW`)로 구현했다 | 사용자 결정(2026-10-22), `docs/design/features/range-editor.md` RE1~RE21. 근거 등급 E0(사용자 결정, 등급은 쓰지 않는다)·E1이라 `채택(잠정)`. 실기(M-RE-1~9) 전이다. ADR-0030이 ADR-0029를 폐기한다(일반 VOD·클립 섹션 결정은 다시 적는다) | `frontend`(`RangeEditor.test.ts`·`modalLayer.test.ts`), `e2e-web`, `design-copy`, `design-lint`, `design-tokens`, `design-shots`(관찰) |
| D68 생방송 녹화 마치기 확인 | **생방송에는 어느 경로에서도 일시정지가 없다**(셸 `pause` 거부, 끊긴 녹화는 상태 줄 "녹화 끊김", D1·D5 본문은 전부 생방송이면 "일시정지"를 말하지 않는다). 작업 행의 [녹화 마치기]는 **받은 바이트가 있을 때 대화상자 D8**을 연다: 왼쪽 [녹화 마치기](`neutral`, 받은 만큼 저장하므로 지우는 것이 없다), 오른쪽 [계속 받기](채움·Enter·첫 포커스), Esc = 닫기, "다시 묻지 않기" 없음. D36 정밀화: 빨간 글자(`danger`)는 **지우는** 동작(D2·D7)에만 둔다. 방송이 끝난 뒤 [이어받기]는 조회 없이 받은 부분까지 저장하고, `.part`가 없는 `NotLive` 실패와 영상 조각 없이 끊긴 녹화는 [다시 녹화]를 준다 | 사용자 지적(2026-11-01). 근거 E0(HIG 파괴적 동작)·E1(`manager.rs`·`app.rs` 시험)이라 `채택(잠정)`. D62 과업에서 [녹화 마치기]·[계속 받기]를 읽고 고르는지 본다. ADR-0031이 ADR-0025를 보충한다 | `frontend`(`jobs.test.ts`·`closeguard.test.ts`·`update.test.ts`), `rust`(`manager_live.rs`·`app_ownership.rs`), `e2e-web`(`live.spec.ts`), `design-copy`, `design-shots`(관찰) |
| D69 업데이트 바뀐 점 | **새 버전 배너 B4 안 `Disclosure variant="inline"` "이번 버전에서 바뀐 점"(`update.notes.title`), 기본 접힘, 항목은 일반 텍스트 목록**(최대 `UPDATE_NOTES_MAX_LINES`줄, 줄당 `UPDATE_NOTES_LINE_MAX_GRAPHEMES`자소, 넘치면 버리고 `…`, 줄마다 `<bdi>`). notes가 없거나 정리 뒤 0줄이면 접는 줄 자체가 없다("바뀐 점이 없어요" 같은 빈 문구 없음). **HTML·마크다운은 해석하지도 지우지도 않는다**(latest.json은 서명되지 않는다): 셸이 줄로 먼저 나눈 뒤 줄마다 정리하고 프런트가 한 번 더 막는다. 받는 중·설치 중·실패 배너에는 없다. `Notice`의 `details` 슬롯은 동작 줄 뒤·`help` 앞의 자기 줄이고 라이브 영역 밖이다. D5·`ConfirmDialog`는 바꾸지 않는다 | 2026-11-01 채택(잠정: 자리·최소 항목 수는 사용자 확인 완료, 실기 확인 전), ADR-0032 | `frontend`·`design-lint`·`design-copy`·`rust`·`e2e-web`·`design-shots` |
| D70 알림 낭독과 되돌리기 접근 | **앱의 토스트·배너는 시각용이고 낭독은 상주 라이브 영역이 한다**: Notice `toast`·`banner`에는 role이 없고(`inline`은 그대로, Worker는 그대로), 토스트는 보이게 될 때 한 번, 배너는 바뀔 때 한 번 LiveAnnouncer(polite + 오류용 assertive)로 읽는다. 문장에 동작 이름을 넣는다(‘되돌리기’ 버튼, Windows·Linux는 Ctrl+Z). **키보드(또는 보조 기술 클릭)로 지운 작업 목록 되돌리기 토스트는 닫을 때까지 남는다**(작업 지우기만, 지연 삭제는 닫힐 때 확정 그대로). 편집자 빼기는 권한 회수라 입력 방식과 무관하게 6초 + 정지 되돌리기다(회수가 밀리면 보안 상태가 사용자 인식과 어긋난다). D1 [닫기]는 남은 지연 삭제가 끝날 때까지(상한 `QUIT_FLUSH_MS`) 기다린 뒤 종료한다. **Mod+Z = 가장 최근에 올린 되돌리기 토스트 실행**(입력칸 안·대화상자·구간 편집 화면에서는 받지 않는다, RE15). 작업 행 이름은 ‘제목’: 상태(퍼센트 없음, ADR-0069)이고 진행은 25% 문턱을 넘을 때 화면 값으로 읽는다(P-9). 작업 목록 roving은 포커스 모드 role이 없는 예외(platform §12.2) | 감사 C02·C15·K1·K7(2026-11-02), WCAG 2.2.1·2.1.1·4.1.3, MDN live regions("먼저 있어야"), D37이 인용한 WCAG 2.2.2. 보조 기술 실측 전이라 `채택(잠정)`. ADR-0033이 D37을 보완한다(뒤집지 않는다) | `frontend`(`toast.test.ts`·`stores/jobs.test.ts`·`shortcuts.test.ts`·`feedback.test.ts`), `e2e-web`(`announce.spec.ts`), `design-copy`, `design-lint`(DS1), 실기 platform §21 M26~M28 |
| D71 Windows 설치기 hover·확인란 | **설치기(NSIS)만**: 직접 그린 단추·확인란의 포인터 올림 색은 휴지·누름 색의 sRGB 평균(새 토큰 없음). **D21(테두리 버튼·스위치 hover 없음)과 충돌하며 설치기에서만 예외다.** [설치]·[제거]로 적용되는 선택(바로 가기·앱 열기·앱 데이터 지우기)은 확인란(정사각 20, 반경 4, 켬 accent + 흰 체크, 끔 1px `--border-strong`, 누름 영역은 행 전체, 고대비 표준 그리기). 스위치는 즉시 적용 설정에만 | Windows apps Toggle switch 지침·MSIX "Launch when ready"(E0), WinUI 공통 스타일 `CheckBoxSize` 20·`ControlCornerRadius` 4·Button·CheckBox PointerOver 상태(E0, 2026-12-16 직접 열람), WCAG 1.4.11·2.5.8, 사용자 결정. `E-DESK-R30`(D21 근거)보다 플랫폼 지침을 앞세운다. ADR-0047 | `nsis-plugin`, 설치기 하네스(app.md 135) |
| D72 Windows 설치기 진행 표시 | **설치기(NSIS)만**: 진행 창은 상태 글 → 막대(+ 오른쪽 퍼센트 칸) → 세부 줄(설치 폴더) 순서(patterns §3.2 작업 행 배치의 예외). 끝을 모르는 단계(WebView2 설치)는 움직이는 불확정 막대(폭 40% 조각, 2초 한 바퀴)이고 퍼센트 칸을 숨긴다. 움직임 끔이면 정지 막대 + 10초마다 바뀌는 경과 줄. 「무색」 정지 줄무늬(components §2.20 `waiting`·`value: null`)는 설치기에서 쓰지 않는다. 앱 안 업데이트(passive) 창에도 퍼센트 칸 | Windows apps "Guidelines for progress controls"(E0, 불확정 막대는 움직임), Win32 UX Guidelines "Progress Bars"·"Setup"(보관 지침, Windows 7 기준: 라벨은 막대 위, 불확정 막대와 퍼센트를 함께 쓰지 않음), 실물 설치기 캡처(E1). ADR-0048·ADR-0049 | `nsis-plugin`(`progress.rs` 단위 테스트), 설치기 하네스(app.md 135) |
| D73 채널 홈의 묶음 바꾸기 | **셋으로 나눈다**: 내용이 다른 목록은 Tabs, 같은 목록을 좁히는 것은 Chips, 한 창의 두 모양은 Segmented. 셋 다 글자만 쓰고 고른 표시는 단서가 둘 이상이다. 카드는 전체가 한 단추다. 값을 정하는 작업 창(ModalWindow)과 짚어 주는 말풍선(Callout)은 확인 대화상자와 다른 부품이다. 설정의 고르기는 RadioGroup·Select 그대로다 | 사용자 결정 2026-12-26(channel-library.md §2), NN/g·W3C APG(channel-library.md §10). ADR-0805 | `frontend`(`ui/{choices,card,callout,modalWindow}.test.ts`), `design-gallery` |
| D74 '다운로드함' 배지 | 그림 위 상태 배지 가운데 **이것 하나만 `--accent` 면**이다. 체크와 글자가 늘 함께 있다. 성공색(초록)은 여전히 없다. D5의 예외는 이 배지뿐이다 | 사용자 결정 2026-12-26(검정이면 '일부만'과 구별하기 어려웠다), WCAG 1.4.1. ADR-0806 | `design-gallery` |
| D75 다운로드 창 | **화질·폴더·시작 시점·이름·구간을 창 하나에서 정한다.** 카드에서도 주소에서도 같은 창이다. 구간은 창 안의 [구간]이고 따로 여는 편집 화면과 적용 단추가 없다. 구간을 넣으면 창이 남아 다음 구간을 정한다. 단추는 [취소]·[다운로드] 둘이고 ✕가 없다. D36은 확인 창의 규칙이라 여기 적용하지 않는다. **D65·D66·D67을 대신한다** | 사용자 결정 2026-12-26(channel-library.md §2.4·§2.5·§4), Apple HIG·NN/g(§10). ADR-0807 | `frontend`(`components/download/*.test.ts`), `e2e-web`(`download.spec.ts`·`range-editor.spec.ts`) |
| D76 없어진 파일 | 파일이 없어도 기록은 **내 파일**에 남고, 그 줄의 경고색 단추가 파일 창을 연다: 다시 고르기·다시 다운로드·기록 지우기. 드라이브가 빠진 것은 문제로 보이지 않고, 확인하지 못한 것은 말하지 않는다. 기록 지우기는 묻지 않고 [되돌리기]를 준다 | 사용자 결정 2026-12-26·28(channel-library.md §2.6·§2.7), Lightroom·Premiere의 방식(§10). ADR-0808 | `frontend`(`FilesView.test.ts`·`components/files/*.test.ts`), `e2e-web`(`files.spec.ts`) |
| D77 다운로드 목록과 주소 칸 | **다운로드 목록은 위 막대의 단추가 연다**: 단추의 고리가 진행을, 점이 보지 않은 완료·실패를 알리고, 누르면 아래로 목록이 뜬다. 확인란으로 골라 지우고, 끝난 항목은 하루 뒤 목록에서 빠진다(내 파일에는 남는다). 주소 칸은 위 막대에 있고 상태는 칸 아래 뜨는 면이 보인다. 최근 영상 목록은 없다. D39의 최근 영상 규칙을 대신한다 | 사용자 결정 2026-12-29(목록), 2026-12-26(주소 칸, channel-library.md §2). ADR-0812, ADR-0809 | `frontend`(`jobs/downloadButton.test.ts`·`app/urlStatus.test.ts`), `e2e-web`(`home.spec.ts`·`job-list.spec.ts`) |
| D78 생방송 탭 | [녹화하기]는 **다운로드 창 없이 기본 화질·기본 저장 폴더로 바로 시작**한다. 화질을 고르려면 방송 주소를 넣는다. 한 줄에 상태는 하나이고, 이 앱의 녹화 작업이 치지직의 답보다 먼저다. 방송 상태를 주기적으로 묻지 않는다 | 사용자 결정 2026-12-26(channel-library.md §2.8), 구현 판단(바로 시작·묻는 때). ADR-0810 | `frontend`(`live/*.test.ts`·`components/live/live.test.ts`), `e2e-web`(`live.spec.ts`) |
| D79 처음 안내 | **한 번 뜨는 가운데 카드와 직접 해 보는 네 단계뿐이다**(영상 → [구간] → 손잡이 → 닉네임, 고를 채널이 하나면 셋). 단계를 늘리지 않고 새 기능 알림에 쓰지 않는다. 카드는 답하면 다시 뜨지 않고, 다시 보는 길은 설정 › 정보의 '화면 안내' 하나. 카드의 오른쪽 [둘러보기]는 권하는 쪽이라 D36(오른쪽 = 안전한 쪽)의 예외이고 초점은 단추가 아니라 카드에 둔다. 영상이 없는 채널에서는 빈 화면이 대신한다 | 사용자 결정 2026-12-27(channel-library.md §2.9), 근거의 세기는 약하거나 중간(§10). ADR-0811 | `frontend`(`steps.test.ts`·`guide.test.ts`), `e2e-web`(`guide.spec.ts`) |

---

## 6. 열린 항목

[잠정]·[미확인]·[취향]을 모았다. 각 항목은 "어떻게 확인하는가"와 "결과가 나쁘면 무엇을 바꾸는가"를 적는다. 닫힌 항목은 ADR로 옮기고 여기서 지운다.

| # | 항목 | 상태 | 확인 방법 | 나쁘면 |
|---|---|---|---|---|
| 1 | **Windows 맑은 고딕 13px 판독, 600 굵기 렌더(Bold로 폴백돼 400과 구별되는지), `tabular-nums` 동작, `system-ui` 해석** (D11·D13, foundations §3.1·§3.2) | [잠정]/[미확인] | Windows 10 22H2·11 실기, 배율 100%·125%·150%, 홈·목록·설정 스크린샷 + `getComputedStyle(fontFamily)` + 숫자 열 정렬 캡처(줄기 측정은 `scripts/design/stem.mjs`, 단계 (a)에서 scratchpad 도구를 옮긴다). `R4`로 PR에 첨부 | `--text-body`·`--leading-body` → 14/18(두 줄. 글자 크기 설정 블록은 생성기가 배율로 유도하므로 함께 바뀐다). 600이 Bold로 보이면 그대로 둔다(두 단계라 위계 유지). tnum이 안 되면 숫자 요소에 `--font-mono` 폴백 검토(ADR) |
| 2 | **Linux 글꼴·테마 감지**: fontconfig `system-ui`, Noto Sans CJK KR 유무, GNOME `prefers-color-scheme` 정확도, 분수 배율 | [미확인] | Ubuntu 22.04·24.04 실기(WebKitGTK 2.50·2.52), 같은 캡처 | 랜딩 설치 안내에 Noto CJK 설치 한 줄. 테마는 이미 Linux만 앱 안 선택(D7) |
| 3 | **첫 사용자 시험(D62)**: 기준선(현재 앱) + 적용 뒤 | 계획 | §5 D62 과업 6개. 회당 3명 × 2회 이상 | 완료 색(→ 5), 버튼 배치(D36 뒤집기 → ADR), 본문 14(→ 1), 톱니에 글자, 헤더 마크 우선순위 |
| 4 | **아이콘 16px·stroke 1.5의 DPR1 번짐** (D32) | [잠정] | `design-gallery`의 `scripts/design/icons-blur.mjs` 측정("수평선 최대 농도 ≥ .5, 두께합 ≥ 1.0") Chromium DPR1·2 + Windows 100% 실기 아이콘 시트 | 16px만 1.25px로 내린다(`--icon-stroke-sm` 분리, ADR) |
| 5 | **성공색 없음** (D10) | [잠정] | D62 5초 과업 V1 "다 받은 영상을 찾아 보세요", 3명 중 2명 기준(우리 결정, ADR-0004) | C1 밖의 초록(H 140~170° 경계도 피한 H 120~135° 안팎, S는 HSL 50% 이하 [잠정]; B 후보가 든 `#2F7D4B`는 H 142°라 경계 안이므로 쓰지 않는다)을 ✓ 아이콘 색 토큰 하나(`--success-ink`)로 더한다. 채움·면은 안 만든다(ADR) |
| 6 | **본문 열 800** (D24) | [취향]/절충 | ADR-0001에 "720(A)·960(B) 사이, 출처 없음" 기록. D62에서 960 창 좌우 80 여백에 대한 불만 관찰 | 720 또는 960으로 토큰 하나 변경 |
| 7 | **출처 없는 수치 묶음**: 토스트 6초(D37), OS 알림 40자소(D38), 진행 막대 6px, 툴바 44, 대화상자 440, 읽기 열 680, 라벨 열 80, 퍼센트 칸 40, 스피너 800ms, 그림자 수치, 분기 600, 글자 크기 설정 ×1.3/×2.0, 읽기 척도 13/17/22/28, 눌림 면 색, 셸 상수(foundations §14: 1.5초·300/400ms·1초·30분/30초·60초/10초·1.05·1GB·1000ms·`NOTIFY_BATCH_MS`), 공지 72h/24h/80자/3건(D41), 완료 접힘 11개·30일·100행(D39) | [취향]/[잠정]/[제안] | ADR-0009 한 장에 묶어 "제안값"으로 등록. 6초·40자소는 D62 관찰(V8), 600은 Windows 텍스트 크기 225% 리플로우 검사(`design-gallery`), 읽기 척도는 1280·휴대폰 캡처, 셸 상수는 `platform.md` §21 | 각각 토큰·상수 하나 변경. 체계는 깨지지 않는다 |
| 8 | **앱 마크(D33)** | 과제 | `governance.md` 과제 등록 → 별도 ADR. 조건은 §5 D33. 5초 흑백 식별 시험 | 마크 전까지 헤더는 이름만(이미 그렇게 설계) |
| 9 | **치지직 약관 상표 조항**, KIPRIS 조회, 국내 접근성 법령(KWCAG) 적용 여부 | [미확인], 사람 | 사용자가 직접 확인(brief §2.7 1순위). 결과를 `governance.md` 개명 트리거 표에 | 개명 트리거 ①이면 D34를 B("고유 이름 + 치지직용")로 → ADR |
| 10 | **Windows 탐색기 바이트 진법 실측** (D47) | 닫힘(2026-12-19, UI 개편 DC-68·ADR-0006 개정. 1024 진법 + 두 단계 자르기로 정하고 실기 대조는 T68.7 VM 항목으로) | Windows 실기에서 같은 파일의 탐색기 표기와 앱 표기 비교(MS 문서끼리 모순) | 진법 표 수정, 골든 갱신 |
| 11 | **macOS ad-hoc 서명 실기, Smart App Control 두 대 실험, 서명 없는 빌드의 알림 표시** (D55·D38) | [미확인] | 실기 세 가지. 결과를 랜딩 문단과 `platform.md`에 | SAC는 "지원 제외 명시"(C)로 전환, 알림이 안 뜨면 행 상태만 |
| 12 | **로그인 첫 화면**: 세 후보 모두 목업하지 않아 C2·C7의 "로그인 전 고지" 조건이 미증명 | 적용 과제 | `patterns.md` §13에 명세했고 참조 목업 app-11로 확인했다. (2026-12-29 ADR-0901로 제목·주 단추·처리방침 링크만 남겼다.) 상태별 버튼 표(§13)는 `loginScreen`(`app/src/lib/auth.ts`)과 같게 맞췄고 차이는 남기지 않았다(2026-10-10 사용자 결정). 로그인·Worker 문구 제안 여덟 가지(`content.md` §15)는 같은 날 수용되어 적용 단계 (d)에서 반영한다 | — |
| 13 | **Worker 읽기 척도의 title·display·hero 값**(15 외) | [잠정] | 7과 함께 | 값 조정 |
| 14 | **참조 목업 재촬영**(`scratchpad/ds/ref/` 14장은 편집 전 명세로 찍혔다): 문구를 `content.md` §15로, 대화상자 배치·툴바 ⚙ 유지·토스트 폭·배지 위치·유령 버튼 끝자리 보정·forced 막대·Windows 판 한 벌 | 적용 과제 | 단계 (c)에서 갤러리 고정 데이터로 다시 찍는다(`design-shots` 기준선) | — |
| 15 | **보고서가 남긴 빈칸 Q15~Q27**(IME 이벤트 순서 3엔진, 셸 실측 11항목, 치지직 파일 VFR, 탐색기 "폴더에서 보기" 문구, 배율·터치 비율, 사람 결정 D58~D60, 개인정보 운영 빈칸, `Assets.car` 시험, Linux 알림 이름, 사용자 어휘, 엔진 하한 실기, ETA 체감, 선 스냅 실기) | [미확인] | `docs/research/design-system.md` §7.2 표의 확인 방법(실기는 `platform.md` §21 M1~M25) | 같은 표의 "결과가 바꾸는 것" |
| 16 | **미리보기 구간 막대(D65, ADR-0028)**: 3 OS 웹뷰 끌기·키, 화면 낭독기 읽기, 구간 보기 정확도, 길이 축, 네이티브 탐색 막대와의 혼동(M-PVU-1~7) | [잠정] | `docs/design/features/preview-ux.md` §13의 사용자 실기 7항목과 D62 시험(M-PVU-6). 손잡이 모양·치수 조합, 재생 위치 선은 갤러리 측정 | 손잡이 치수·모양 조정(ADR), 혼동이 크면 자체 재생 막대를 후속 ADR로. **UI 개편 M15: 네이티브 탐색 막대와의 혼동은 hls.js 경로에서 controls를 꺼 없앴다(ADR-0080), 실기 항목은 남는다** |
| 17 | **미리보기·구간 한 섹션·표지 자리(D66, ADR-0029)**: 칸 ↑/↓ 3 OS 웹뷰·IME, [영상 보기] 뒤 자동재생 정책, 720×520 기본 펼침 첫 화면, 화면 낭독기, 누르기 전 요청 0, 사용자 시험(M-PVU2-1~6) | [잠정] | `docs/design/features/preview-ux2.md` §13의 사용자 실기 6항목과 D62 시험(M-PVU2-6). 붙은 손잡이 `target-size`는 알려진 한계 | 재생 전 상자 높이 조정(ADR), 열림을 설정 파일에 기억, 실제 표지 이미지 command를 후속으로 |
| 18 | **구간 편집 화면(D67, ADR-0030)**: 트랙패드 핀치·휠 단위·한글 입력 상태의 키(`keyCode` 229), 확대 체감, 영상 전체 화면 Esc, 자동재생 정책, 화면 낭독기, 큰 창·작은 창 배치, 초안을 잃고 놀라는지(M-RE-1~9) | [잠정] | `docs/design/features/range-editor.md` §17의 사용자 실기 항목과 D62 시험. 영상 높이 계산은 갤러리 측정으로 조인다 | 확대 배율·최소 구간 조정(ADR), 닫기 확인 대화상자(초안이 바뀌었을 때), 가장자리 자동 이동을 후속으로 |
| 19 | **업데이트 바뀐 점(D69, ADR-0032)**: 새 버전 배너의 접는 줄이 3 OS에서 눈에 띄는지·펼친 목록이 큰 글자(아주 크게)·forced-colors·화면 낭독기에서 읽히는지, 접힌 줄을 찾는지(V11) | [잠정] | 3 OS 실기에서 새 버전 배너를 띄워 펼침·접힘, D62 시험(V11, governance §6.4) | 못 찾으면 기본 펼침 또는 D5 쪽 자리를 다시 본다 → ADR |
| 20 | **알림 낭독·되돌리기 접근(D70, ADR-0033)**: 상주 영역 토스트·배너 낭독이 VoiceOver(WebKit)·NVDA+WebView2·Orca에서 들리는지, 키보드 Delete 뒤 [되돌리기]·Mod+Z, macOS ⌘Z가 웹뷰에 닿는지, 포커스 행 이름 변경과 25% 틱의 이중 낭독, NVDA·JAWS 브라우즈 모드에서 목록 ↑↓(M26~M28) | [잠정] | platform.md §21 M26~M28, D62 V8 과업 옆에서 관찰 | 이중 낭독이면 행 이름에서 퍼센트를 빼거나 틱을 포커스 밖 행만으로. macOS ⌘Z가 안 닿으면 메뉴 "실행 취소"를 프런트 이벤트로 잇는다(⌘,와 같은 길). 브라우즈 모드가 막으면 grid 전환 ADR |

---

## 7. 변경 규칙(ADR)

### 7.1 언제 쓰나

다음 중 하나면 ADR 없이 머지하지 않는다(`R2`가 번호를 요구한다):

1. 토큰을 더하거나 지우거나 값을 바꾼다(`design/tokens.json` diff가 있다).
2. §5 결정 표의 값을 뒤집는다(D 번호를 적는다).
3. §1 원칙의 예외를 만든다.
4. 새 컴포넌트·새 패턴·새 알림 수단을 만든다.
5. [잠정]·[취향] 항목을 확정하거나 바꾼다(§6의 번호를 적는다).
6. 사용자 시험(D62) 결과로 무엇을 바꾸거나 바꾸지 않기로 한다("발견하지 못함"도 기록한다).

문구 하나·컴포넌트 안 간격 조정처럼 토큰·결정·원칙을 건드리지 않는 변경은 ADR이 아니라 PR 설명과 체크리스트로 끝낸다.

### 7.2 어떻게 쓰나

파일은 `docs/design/system/adr/NNNN-slug.md`(4자리 연번, 영어 slug). 한국어, 짧은 평서문. 틀(`G-EVID-R1`·`G-EVID-R3`, brief §6.2-5). `scripts/design/adr.test.mjs`(DA1~DA10, governance §4.3)가 이 모양을 검사한다:

```
# NNNN 제목
상태: 제안 | 채택(잠정) | 채택 | 폐기(→ NNNN)   날짜: YYYY-MM-DD   관련: D번호, §6-번호, 이전 ADR
## 맥락
무엇이 문제였나. 현재 코드·문서의 위치(파일:줄).
## 결정
한 문장. 바뀌는 토큰·규칙을 이름과 값으로.
## 근거
| 주장 | 등급 | 출처 | 표본·날짜 |

최고 등급: E0~E4 · 결정 영향: 작음|중간|큼 · 판정. refuted 값은 쓰지 않는다. 취향이면 "취향"이라고 쓴다.
## 결과
바뀌는 문서 절, gate, 컴포넌트, 마이그레이션.
### 재검증 조건
어떤 관찰·실측이 나오면 다시 본다. 확인 방법(D62 과업, 실기 OS, gate). 영향 "큼"이면 필수.
## 대안과 버린 이유
```

규칙:
- 등급 E3 미만만으로 영향 큰 결정을 "채택"이라 쓰지 않는다. "채택(잠정)"으로 두고 재검증 조건을 적는다(brief §6.15-1).
- 결정을 뒤집을 때 옛 ADR을 고치지 않는다. 새 ADR을 쓰고 옛것의 상태를 "폐기(→ 새 번호)"로 바꾼다.
- ADR이 토큰을 바꾸면 같은 PR에서 `foundations.md` 표·`design/tokens/`·생성물이 함께 바뀐다. `design-tokens`의 문서 패리티가 셋의 일치를 확인한다.
- 소표본 결과는 "N명 중 M명"으로만 쓴다. 성공률·SUS·평균을 판정 근거로 쓰지 않는다(brief §6.15-2).
- 예시 값은 가짜만 쓴다(`scan`).
### 7.3 처음에 쓴 ADR

판정과 이 문서가 내린 결정의 기록으로 스무 장을 썼다(`adr/`). 모두 E0~E1 근거라 `채택(잠정)`이다. 0011~0016은 적용 단계 (b)의 새 컴포넌트 여섯 장, 0017~0019는 (c)의 기능 화면 결정 셋, 0020·0021은 (e)의 Worker 결정 둘(서비스 공지 D41, 웹 폼 위험도 D54), 0022~0024는 (f)의 셸 결정 셋(Dock 집계 D29, 클립보드 제안 D56, 연결 대기 D40), 0025는 생방송 녹화(D63), 0026은 편집자 위임(맡기기, 새 D 없음), 0027은 받기 전 미리보기(D64), 0028은 미리보기 구간 막대(D65), 0029는 미리보기·구간 섹션(D66, 0027을 폐기), 0030은 구간 편집 화면(D67, 0029를 폐기), 0047~0049는 Windows 설치기의 예외(D71·D72)다.

| 번호 | 제목 | 관련 |
|---|---|---|
| 0001 | 방향 선택: A 「무색」 뼈대 + B 내용물 + C 문구, 사용자 결정 다섯(열 800 포함) | judgment, D5·D11·D24·D26·D36, §6-6 |
| 0002 | 루트 16px과 px 토큰 | D4, `A-VIS-01` |
| 0003 | 상태 레일 폐기 | `A-DRIFT-K3` 번복, `A-VIS-20` |
| 0004 | 성공색 없음(잠정) | D10, §6-5 |
| 0005 | 대화상자 버튼 배치 | D36 |
| 0006 | 바이트 진법을 OS별로 | D47, §6-10 |
| 0007 | 토큰 단일 원천과 생성기 | D3 |
| 0008 | 시각 회귀 기준 OS는 Linux 하나 | D61 |
| 0009 | 출처 없는 수치 묶음(제안값) | §6-7 |
| 0010 | 다크 `--danger-ink` 보정 | foundations §2.1·§12-2 |
| 0011 | Notice: 알림 아홉 갈래를 프리미티브 하나로 | D35·D37, components §2.12 |
| 0012 | Surface: 테두리 있는 면 박스를 하나로 | D19, components §2.16 |
| 0013 | SettingsRow: 설정 행의 라벨·값 색 역할 고정 | D19, components §2.17 |
| 0014 | FieldRow: 카드 폼 행은 SettingsRow와 색 규칙을 같이 한다 | D19, components §2.26 |
| 0015 | DropOverlay: 투명 면 + 점선 테두리 + 가운데 라벨 | components §2.27 |
| 0016 | Toolbar: 열 안쪽 정렬의 start·end 두 칸 | D24·D33, components §2.28 |
| 0017 | 최근 영상 목록: 같은 이름의 회차를 구별하는 둘째 줄과 영속 | D39, patterns §14.1 |
| 0018 | 완료 그룹 접힘: 11개부터 기본 접고 최신 5개만 보인다 | D39, patterns §3·§14.3 |
| 0019 | 글자 크기 단계: 기본·크게·아주 크게(×1·×1.3·×2.0) | D28, foundations §3.2·§12-9 |
| 0020 | 서비스 공지: 사람이 올리는 R2 객체 하나, 읽기만 하는 `GET /notice`, 고장 나면 공지 없음 | D41, web §1, worker.md 100 |
| 0021 | 웹 폼 위험도 두 단계: 허가 빼기만 확인 페이지, 나머지는 즉시 실행과 멱등 303 | D54, D37, web §7.3, worker.md 99 |
| 0022 | Dock·작업 표시줄 진행 집계: 배치 구성원 기준, 단조, 포커스 없을 때만 Error, 1Hz | D29, platform §8.2·§22 32 |
| 0023 | 클립보드 제안: macOS는 alwaysAllow일 때만 읽고, 셀렉터가 없는 OS에서는 읽는다 | D56, platform §17.2·§22 37 |
| 0024 | 연결 대기: 상태가 아니라 phase, 30분 인내, 잠든 시간은 세지 않는다 | D40, D39, platform §15.2·§22 33~35, core.md 56 |
| 0025 | 생방송 녹화: 종류 배지 "생방송", 동사 "녹화", 끝내는 버튼 "녹화 마치기" | D43·D63, content.md §4·§15.2, core.md 58 |
| 0026 | 맡기기: 본인 영상 제한을 채널 주인이 맡긴 채널로 넓힌다 | D37·D43·D52·D63, content.md §4, ADR-0009·ADR-0025, worker.md 105·106 |
| 0027 | 받기 전 미리보기: 카드 안 접힌 줄, 자동재생 없음, 실패는 한 Notice(폐기 → 0029) | D64, content.md §4·§15, components.md §2.29, app.md 110 |
| 0028 | 미리보기 구간 막대: 네이티브 컨트롤 아래 따로 둔 슬라이더 둘, `--p` 예외를 막대로 넓힘(폐기 → 0030) | D65, components.md §2.30, foundations §2.4·§2.7, app.md 116 |
| 0029 | 미리보기·구간 섹션: 표지 자리 + [영상 보기]를 누를 때 세션, 한 섹션·기본 펼침(폐기 → 0030) | D66, components.md §2.29, preview-ux2.md, app.md 121 |
| 0030 | 구간 편집 화면: 창 전체 레이어, 상태 셋(확정·초안·열림), 공용 modalLayer, 닫기 = 초안 버림 | D67, components.md §2.31·§2.33, range-editor.md, app.md 124 |
| 0031 | 생방송 녹화 마치기 확인(D8): 비가역이지만 지우지 않으면 neutral, 생방송에 일시정지 없음 | D68, D63, D36, content.md §5.3, app.md 127 |
| 0032 | 업데이트 바뀐 점: 배너 B4 안 접는 목록(대화상자 아님), 서명되지 않는 일반 텍스트라 줄·길이를 셸과 프런트가 막음 | D69, D5, D36, D57, patterns.md §12, content.md §13, app.md 128 |
| 0033 | 알림 낭독과 되돌리기 접근: 상주 라이브 영역, 키보드로 지운 작업 목록 되돌리기 토스트는 닫을 때까지, Mod+Z | D70, D37, §6-7·§6-20, ADR-0009·ADR-0011, app.md 132 |
| 0034 | 웹 문체 합쇼체와 deck별 문구 검사 | D44, D45, D34 |
| 0035 | 이용약관 `/terms`를 둔다 | D60, D58 |
| 0036 | 웹 활자 척도·간격·폭 토큰 | D11, D12, D24 |
| 0037 | 웹 셸 넷과 문서 셸 분기점 | D24, D11 |
| 0038 | 랜딩 구조 개편 | D53, D34 |
| 0039 | 사용자 문서 `/docs`와 원천·문법 | D51 |
| 0040 | 웹 페이지의 앱 화면 그림 | D51 |
| 0041 | 머리글·바닥글 개편과 nav 링크 표시 | D33, D34 |
| 0042 | 공유 미리보기(OG)를 공개 페이지로 | D53, web.md §9.2 |
| 0043 | 내 기기 `/me`와 웹 로그인 착지 | D53 |
| 0044 | HTML 404와 경로 접두 경계 | web.md §1·§11 |
| 0045 | 설치 파일 페이지 `/download` | D53 |
| 0046 | 상태·오류 화면 틀 | D10, D45 |
| 0047 | Windows 설치기: hover 색은 휴지·누름의 한가운데(D21 예외), [설치]로 적용되는 선택은 확인란(20, 반경 4) | D71, D21, D36, D5, app.md 135 |
| 0048 | Windows 설치기: 끝을 모르는 단계는 움직이는 불확정 막대(정지 줄무늬 예외) | D72, D40, D23, components §2.20, app.md 135 |
| 0049 | Windows 설치기: 진행 상태 글은 막대 위, 세부 줄은 막대 아래 | D72, patterns §3.2, app.md 135 |
| 0050 | 링크 요소: 이동은 링크, 동작은 단추 | D20, D21, D31, D34, D57 |
| 0051 | 폼 배치: 카드 폼 라벨은 위, 설정 행 컨트롤은 오른쪽 끝, 같은 묶음 Select는 같은 폭 | D24, D35 |
| 0052 | Windows 스위치 상태 글자 | D2 |
| 0053 | Skeleton: 고대비 채움, 칸마다 같은 자리·높이, 절 단위 aria-busy | D2, D35 |
| 0054 | 단축키 알림: 단추 밖 힌트·툴팁·aria-keyshortcuts·도움말 한 절, Mod+Z는 보이는 되돌리기 | D20, D21 |
| 0055 | 고대비 채움 단추·토글: Highlight 면 유지, 라벨 상자만 강제 끔, 막힌 주 단추 Canvas·GrayText | D2, D20, D21 |
| 0056 | Notice 톤 넷: info·success·warning·danger, 톤마다 아이콘 하나, 복사 성공은 토스트 없음 | D10, D37 |
| 0057 | 오류·경고 알림의 해결 수단: actions − close를 모두 그리고, 예외는 셋 | D37, D51 |
| 0058 | 홈 상태 칸: 주소 칸 아래 한 자리를 힌트·불러오는 중·오류가 나눠 쓰고, [취소]는 [불러오기] 자리 | D36, D37 |
| 0059 | 최근 영상 목록: 기본 배율 두 줄 + 잘렸을 때만 툴팁, 큰 글자는 제한 없음, 불러오는 동안 자리 유지 | D39 |
| 0060 | 고정 줄 예산: 합이 창 높이 절반을 넘으면 둘 다 풀고 45% 이하에서 다시 고정, 바닥 줄 이유 한 줄 | D24, D35 |
| 0061 | 카드 충돌 선택: 카드 안 라디오, 기본은 아무것도 지우지 않는 쪽, 주 단추는 늘 [받기] | D24, D37 |
| 0062 | 카드 닫기: 머리 ✕ + 바닥 [취소], 어떤 막힘에서도 켜짐 | D36 |
| 0063 | 막힌 카드: 게이트 거부는 카드 소유권을 갱신하고, 받기 입력은 숨기지 않고 disabled | D64, D66, D67 |
| 0064 | 카드 미리보기 상자: 16:9, 높이 min(216, ⌊창 높이 × 0.3⌋, 열 폭 × 9/16), 왼쪽 정렬 | D64, D66 |
| 0065 | 앱 마크: D5 파랑 판 한 장, 모양은 원천 그대로, 툴바 20·정보 절 64 | D5, D26, D33 |
| 0066 | 머리 계정 단추: 메뉴 대신 설정 › 계정 절로 가는 ghost 단추, 로그아웃 한 곳 | D4, D26 |
| 0067 | 화면 전환 뒤 포커스: 뷰 진입·레이어 진입·사라짐 세 규칙 | D24 |
| 0068 | 끌어 놓기 덮개: 창 전체 반투명 막, 안쪽 점선, 불투명도 전환 | D2 |
| 0069 | 작업 진행 낭독: 행 이름에서 퍼센트를 빼고, 25% 문턱에 읽는 숫자는 화면 값 | D70, D37 |
| 0070 | 잠자기 방지 표시: 받는 중 그룹 머리 옆 글 한 줄, 주어는 설정 토글과 같은 낱말 | D40 |
| 0071 | 작업 목록 키보드: article roving 유지, 탭 정지는 현재 행과 그 행 단추, ↑↓는 행 안 단추에서도 행으로 | D70 |
| 0072 | 로그인 '문제' 분류: 사용자가 하지 않은 일로 이미 생긴 실패·거부에만 ⊗·alert | D38 |
| 0073 | 로그인 대기 화면: 회전은 5초 안에 멈추고, 남은 시간 줄 없음, 90초 안내는 warning Notice | D37 |
| 0074 | 로그인 결과 화면: 단추 이름 = 본문이 부르는 이름, 차단은 다른 계정, 실패는 패널 안 결과 줄, 브라우저 쪽 취소 = 앱 취소 | D36, D38 |
| 0075 | 토스트 동시 표시: 최대 3장(정보 ≤ 1), 새 것 아래·16px, 보이는 장 수는 높이 예산으로 | D37 |
| 0076 | 되돌리기 토스트: 입력 방식과 상관없이 닫을 때까지, 같은 종류 지우기는 한 장으로 합침 | D37 |
| 0077 | 토스트 문구: 대상 자리는 맨 앞, 40자소로 자르고, 복사 실패는 무엇을 복사하지 못했는지 | D37 |
| 0078 | 편집자 그만두기는 확인 대화상자를 거친다, 지우기 되돌리기는 대화상자 없이 | D36 |
| 0079 | 대화상자: 한 번에 하나(FIFO), 막 누름은 닫지 않고 포커스를 지킨다, 맨 앞 대화상자 신호 | D36 |
| 0080 | 구간 편집 영상: hls.js 경로는 네이티브 컨트롤 없이 앱 조작 줄 하나, 소리 끄기 토글, 영상은 Tab 정지점이 아니다 | D65, D67 |
| 0081 | 구간 편집 화면 틀: 찍기 글자·감김, 영상 높이 = 패널 최대 높이를 뺀 나머지(하한 VIDEO_MIN_H), 길이 모름 빈 트랙 | D67 |
| 0082 | 구간 편집 타임라인: forced 구간 안쪽 칠·칠 옆 시스템 색 짝, 같은 쪽 밖 칩 가로 배치, 위치선 머리 눈금 글자 아래, 구간 이름 끝 = 길이로 내린 끝 | D65·D67 |
| 0083 | 진행 막대 모양 둘(확정·값 모름), waiting 폐지, valuetext는 값 모름만, 남은 양 다시 맞춤 | D40 |
| 0084 | 빈 상태 변형 둘(inline·panel), 홈 제목 h3, 범위 줄 한 번, 3단계 한 줄/세로 한 열 | components §2.15, patterns §2.4 |
| 0085 | 작업 행 동작 줄: 글자 단추 ≤ 3 + 나가기 ≤ 1 + [⋯], 순서 고정, 메뉴 구분선·아이콘 0 | components §2.9, patterns §3.2 |
| 0086 | 작업 그룹 넷 유지, 대기 = 줄 선 순서, 완료 접힘 11/5 + 숨은 개수 펼침 단추 | components §2.8, patterns §14.3 |
| 0087 | 작업 행 글: 제목 기본 2줄 + 잘렸을 때만 전체 보기, 메타 줄(배지 + 화질), 상태·막힌 이유 줄바꿈 | components §2 JobItem |
| 0088 | 열린 메뉴는 토스트 위, 끌기가 들어오면 닫힘 | foundations §7.2, governance §1.4 |
| 0089 | 모두 받은 뒤 동작 경고 OS 알림: 묶음 대기 없이 바로, 알림 스위치 밖, 앱 안 D9와 함께 | D38 |
| 0090 | 끝난 뒤 동작(절전·끄기): 사용자가 고른 요청만, 강제 없음, 종료 처리 순서 | D40 |
| 0091 | 설정 구조: 절마다 h2 + 그룹 하나, '고급' 절을 없애고 네이버 로그인 정보는 계정 절의 마지막 펼침 행 | components §2.8, patterns §14.4 |
| 0092 | 보기 설정: 글자 크기는 모든 OS, 모양은 Linux만, Windows·macOS는 OS 앱 모드 1초 안 반영 | D7, D28, platform §10.1·§11 |
| 0093 | 확인 대화상자: role alertdialog·설명 = 본문 첫 문단, 단추 자리 OS 분기 없음, danger 실행 단추 넷 | D36, patterns §1.1·§1.5·§5.1, components §2.10·§2.11 |
| 0094 | 길이 상한 없는 대상 이름은 대화상자 제목이 아니라 본문 첫 블록, 같은 이름 충돌 알림에 기존 파일 [열기] | D46, patterns §5.3·§6.5, content §5.3 |
| 0095 | 예전 설정 가져오기는 대화상자가 아니라 홈 알림(답할 때까지 실행마다, role 없음 + 제목 한 번 낭독) | D36, patterns §5.2·§11, components §2.12 |
| 0096 | 파일 이름 규칙 행은 입력칸 줄(단추 같은 줄 끝)·고정 순서·blur 검증, 계정 절은 굵기 + 목록의 두 단 위계 | D21, patterns §6.1·§14.4, components §2.17 |
| 0097 | 설정 저장 실패는 조작한 행 아래 Notice(밖이면 B2), 저장 안 한 입력은 남기고 묻지 않으며, 편집기 초안은 바뀌었을 때만 버리기 확인 | ADR-0005, D37, patterns §4·§5.2·§10.2·§14.4, range-editor RE17 |
| 0401 | Select 용도에 시각 입력(시·분 두 칸)을 더한다(임시 번호, 합칠 때 다시 매김). 덧붙임: 목록 제목 줄 3택·컨트롤 단위 이유(F6-M4) | patterns §6.3·§6.4·§6.5, DC-F7.11·DC-F6.1 |
| 0402 | 알림 종류별 두 스위치(완료·문제)와 설정 › 알림 절, Linux 완료 알림 지우기(임시 번호, 합칠 때 다시 매김) | platform §9, patterns §14.4, DC-F4 |
| 0601 | 대화상자 D9(끝난 뒤 동작 카운트다운)와 D36 안전한 쪽 보충(임시 번호, 합칠 때 다시 매김) | D36, patterns §5.1·§5.2, content §5.3, DC-F6.13 |
| 0701 | 글자 크기 설정이 컨트롤·아이콘 크기도 키운다 | D28, D11 |
| 0702 | 큰 글자에서 카드 제목 줄 제한을 푼다 | D28 |
| 0703 | 단추 변형 규칙: 채움은 층마다 하나, 행 끝은 테두리, 유령은 셋 자리만 | P3, D21, D36, D54 |
| 0801 | 홈페이지 재설계: 밝은 미니멀, 문서 하나, 내 계정 카드 | D34 |
| 0802 | 이용약관 동의: 채널마다 한 번, 로그인 뒤 한 화면 | - |
| 0803 | /llms.txt: 색인 페이지의 제목·요지 목록 | - |
| 0804 | 고르는 칸(Select)은 목록까지 직접 그린다: 고르기 전용 콤보박스 | P1, components §2.5, patterns §6.3 |
| 0805 | 채널 홈의 탭·거르기·떠오르는 면을 새 부품으로 만든다 | D36, D73 |
| 0806 | '다운로드함' 배지에 파랑을 쓴다 | D5, D10, D74, ADR-0004 |
| 0807 | 다운로드는 창 하나에서 정한다: 구간을 같은 창에서 고르고, ✕ 없이 [취소]·[다운로드] 둘 | D36, D64~D67, D75, ADR-0030, ADR-0062, ADR-0080~0082 |
| 0808 | 파일이 없어져도 기록을 남기고 파일 창에서 잇는다 | D5, D10, D76, ADR-0004 |
| 0809 | 다운로드 목록은 창 아래 막대가 품고, 주소 칸은 위 막대로 간다 | D39, D77, ADR-0017, ADR-0059 |
| 0810 | 생방송 탭에서 바로 녹화하고, 방송 상태는 주기적으로 묻지 않는다 | D40, D78 |
| 0811 | 처음 안내는 한 번 뜨는 카드와 직접 해 보는 네 단계뿐이다 | D36, D79, ADR-0095, patterns §11 |
| 0812 | 다운로드 목록은 위 막대의 단추가 연다: 고리·점, 확인란, 하루 보관 | D39, D70, D77, ADR-0809 |
| 0813 | 모양 설정(시스템·밝게·어둡게)을 모든 OS에 둔다 | D7, ADR-0092 |
| 0814 | 설정을 왼쪽 목록에서 하나씩 연다: 묶음은 다섯 | ADR-0091, components §2.37, patterns §14.4 |
| 0901 | 로그인 전 화면: 개인정보 안내를 빼고 처리방침 링크만 둔다. 바닥글 고지와 로그인 경고도 줄인다 | C7, D34, web §5.3, patterns §13 |

그 뒤 D33(앱 마크)·D58·D59·D60(사람 결정)·D55(실기 결과)·§6-1(Windows 실기)이 각각 ADR을 받는다(§6-1은 실기 결과가 나온 뒤).

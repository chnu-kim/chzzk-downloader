# 컴포넌트 (components.md)

`app/src/lib/components/ui/`의 기본 컴포넌트 전부와 Worker 페이지가 같은 모양으로 쓰는 CSS 클래스를 정의한다. 값은 모두 `foundations.md`의 토큰 이름으로만 적는다. 결정의 "무엇"은 `README.md` 결정 표(D21·D35·D36·D37)가 소유하고, 이 문서는 그것을 해부·API·상태·치수·접근성으로 내린다. 초안이 foundations에 요청한 값(`--motion-spin`·`calc()` 정책·forced 행·`<select>` 행간)은 편집에서 모두 foundations에 들어갔다(§6).

읽는 법:
- 근거는 `docs/research/design-system.md`의 ID로 인용한다(README 머리). 감사 코드는 `A-PRIM-<코드>`·`A-FEAT-<코드>`·`A-VIS-<번호>`다. refuted 값은 쓰지 않았다.
- 강제 수단은 `README.md` §4의 gate 이름(`design-lint`·`design-tokens`·`design-icons`·`design-gallery`·`frontend`·`worker`·`design-copy`)과 검사 번호(`DL*`·`DS*`·`DP*`·`DT*`·`DI*`·`DC*`, governance §2), 리뷰 번호 `R1`~`R10`이다. 강제할 수 없는 규칙은 적지 않았다.
- **[잠정]**은 확인되지 않은 값(확인 방법을 같은 줄에), **[취향]**은 출처 없는 선택이다.
- 예시 문구·값은 모두 가짜다. 실제 문구는 `content.md`의 copy deck이 소유한다.

---

## 0. 범위와 구조

### 0.1 대상

| 묶음 | 컴포넌트 | Worker에서 |
|---|---|---|
| 동작 | Button, IconButton, Menu, Toolbar | Button만(`<a class="btn">`·`<button class="btn">`). Menu 없음(JS 없음, README D52). 사이트 헤더는 `web.md` §3 |
| 입력 | TextField, SecretField, Select, Switch, RadioGroup | TextField·RadioGroup은 네이티브 요소 + 같은 클래스, Select는 앱만 직접 그린 콤보박스이고 Worker는 네이티브 `<select>`(ADR-0804). SecretField·Switch 없음 |
| 펼침·겹침 | Disclosure, Dialog, ConfirmDialog, Toast, DropOverlay | Disclosure만(`<details>`). 대화상자는 확인 페이지(D54), 토스트는 flash Notice(web.md), 드롭 없음 |
| 알림 | Notice, ErrorAlert | Notice(`.notice`). ErrorAlert는 Notice 구조의 서버 렌더 |
| 틀 | Surface, SettingsRow, FieldRow, PageContainer, EmptyState | 전부(클래스). FieldRow는 Worker 폼 라벨이 위에 있어 쓰지 않는다(`web.md` §7.1) |
| 표시 | Badge, ProgressBar, Spinner, Skeleton, Kbd, Icon, AppMark | Badge·Kbd·Icon·AppMark. ProgressBar·Spinner·Skeleton 없음(Worker 페이지에는 진행 표시가 없다. ProgressBar의 `style:--p`는 CSSOM이라 CSP가 막는 Worker에서는 쓸 수 없고 쓸 곳도 없다) |

Banner·InlineAlert·ConflictNotice·JobItem 오류 블록·blocked 줄·ClipboardSuggestion·LoginView 자체 표현·인라인 상태 글·Toast의 9갈래(a-feat §2-1 N1~N9)는 **Notice 하나**(tone × variant)와 Toast(Notice variant `toast` + 타이머)로 합친다. Button의 `link`·`danger` variant, Badge의 상태 tone, Disclosure의 `variant` 레이아웃 뜻은 없어진다(§1).

### 0.2 CSS는 한 원천이다

기본 컴포넌트의 CSS는 `design/ui.css` **한 파일**이다. 생성기(`scripts/design/tokens.mjs`, foundations 머리글·governance §1)가 `tokens.css`와 함께 앱(`app/src/styles/ui.css`)과 Worker(`worker/src/http/site-css.generated.ts`의 ui 구간)에 같은 내용을 쓴다. `ui/*.svelte`는 마크업·상태·접근성만 맡고 `<style>` 블록을 두지 않는다. 기능 컴포넌트(`jobs/`·`receive/`·`settings/`)의 레이아웃 CSS만 `.svelte` 안에 둔다.

- 근거: 앱과 Worker가 "같은 제품"이려면 `.btn`·`.notice`가 한 정의여야 한다(brief §6.2-1, `A-WORKER` §0). Worker는 CSP로 인라인 style·JS가 없어 클래스만 쓸 수 있다(brief §2.2). 한 파일이면 `design-lint`의 리터럴 검사 대상이 한 곳이다(judgment §1.5 "A의 ui.css는 리터럴 0").
- 강제: `design-tokens` DT1(`ui.css` 생성물 `--check`, 두 산출물 동일), `design-lint` DL1~DL5(`ui/*.svelte`에 `<style>` 0개, `ui.css`에 색·px·ms·z-index·font-size 리터럴 0개, 예외 `0`·`0px`·`1px`·`2px`·`50%`·`100%`와 foundations §4 `calc()` 정책).
- 클래스 이름: 컴포넌트 `.{이름}`, 외형 `.{이름}-{variant}`, 크기 `.{이름}-{size}`, 의미 `.tone-{tone}`, 상태는 HTML 속성(`[disabled]`·`[aria-pressed="true"]`·`[aria-invalid="true"]`·`[open]`)로만 그린다. 상태 클래스(`.is-open`)는 없다. 근거: 접근성 속성이 곧 스타일 훅이면 둘이 어긋날 수 없다(`A-PRIM-F2` "aria-disabled를 CSS만 알고 동작은 모른다" 해소). 강제: `design-lint` DL11(`ui.css` selector에 `.is-`·`.active`·`.open` 금지. 상태 selector는 `:active`·`:hover`·`[open]`·`[aria-expanded]` 같은 의사 클래스·속성만).

### 0.3 공통 상태 규칙(모든 컴포넌트)

| 상태 | 규칙 | 근거 | 강제 |
|---|---|---|---|
| hover | **유령 버튼·아이콘 버튼·메뉴 항목·최근 목록 행만** `--surface-2` 채움. 테두리 버튼·주 버튼·입력칸·스위치·라디오 행·설정 행은 hover 없음. hover는 배경만 바꾸고 테두리·글자색·크기·표시 여부를 바꾸지 않는다 | README D21, `E-DESK-R30`(Evil Martians: 스타일 버튼·표 행은 hover 없음, 유령·드롭다운 항목은 있음), `G-INPUT-IN1`·`G-INPUT-IN7`, `A-PRIM-T1`(hover가 invalid 테두리를 덮던 특이도 버그는 hover가 테두리를 안 건드리면 사라진다) | `design-lint`(`:hover` 규칙이 `display`·`visibility`·`opacity`·`border-color`·`color`·크기를 바꾸면 실패), `frontend`(ui.css 스냅샷: hover 허용 selector 4종만) |
| pressed(`:active`) | **모든 대화형 컨트롤**에 있고 hover와 다른 면이다. 채움 버튼 `--accent-pressed`, 테두리 버튼 `--surface-2`(hover가 없어 구별된다), 유령·아이콘 버튼·메뉴 항목·라디오 행·최근 목록 행 `--surface-pressed`, 위험 톤은 `--danger-soft`(hover는 `--surface-2`). 눌림 면 위 글자는 `--fg`, 아이콘은 `--fg-muted`. 전환 `--motion-fast` | `E-APPLE-21`(커스텀 버튼엔 눌림 상태), `G-INPUT-IN7`, `A-PRIM-B3`(active가 secondary에만 있었다), foundations §12-11(라이트에서 눌림 = hover이던 결함) | `frontend`(컴포넌트별 `:active` 규칙 존재 스냅샷), `design-gallery`(hover ≠ pressed 계산값) |
| focus-visible | 전역 한 줄 `:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px }`(forced에서는 `outline-color: Highlight`, ADR-0055). 컴포넌트는 포커스 스타일을 재정의하지 않는다. 입력칸도 같다(테두리색을 바꾸지 않는다). `[data-focus-container]:focus-visible { outline: none }`이 유일한 예외(화면 제목 `h1`·카드 제목·대화상자 컨테이너처럼 프로그램이 포커스를 옮기는 비대화형 요소에만 이 속성을 단다. `[tabindex="-1"]` 전체가 아니다: roving tabindex 행이 `-1`일 때 링이 사라지지 않게) **링 자리(UI 개편 MG2, app.md 구현 중 변경 301)**: 링이 그려질 수 있는 요소(`a[href]`·`button`·`input`·`select`·`textarea`·`summary`·`[tabindex]`, `data-focus-container` 뺌)는 `scroll-margin` = 링 굵기 + 간격(`calc(var(--space-2) + var(--space-2))`)을 갖는다: 포커스·`scrollIntoView` 스크롤이 스크롤 영역·창 끝에 링 자리를 남긴다. 겉 상자가 링을 그리는 입력은 그 상자까지 넣는다(`.field-wrap > input` `--space-8`, 숨긴 라디오 입력은 링을 그리는 선택지 `.choice`가 여백을 갖고 키보드 포커스 때 RadioGroup이 선택지를 가까운 쪽으로 보인다. 숨긴 입력은 선택지 안 왼쪽 위에 둔다). Tab 포커스 스크롤이 상자만 보고 멈추면 `.main`의 focusin이 링 자리까지 맞춘다(`keepRing`) | README D20, brief §6.7-1, `A-PRIM-F1`~`F7`(구현 1 + 재정의 5 + 끄기 5 → 1), `E-KO-25`(forced-colors에서 box-shadow는 사라지고 outline은 남는다) | `design-lint` DL8·DL9(`outline: none` 0개(예외 selector 하나), `:focus-visible`에 `box-shadow` 0개, 컴포넌트 CSS에 `:focus` selector 0개), `design-gallery`(forced-colors axe), 검증 하네스 `focus-visible/ring-cut`·`ring-cut-at-rest`(링 일부 잘림, MG2) |
| disabled | 전용 색 `--fg-disabled`, 면 `--surface-2`(채움·입력) 또는 투명(유령), 테두리 `--separator`. `opacity`로 흐리지 않는다. 커서 `default`(앱은 모두 default). 사유가 있으면 `aria-disabled` + `aria-describedby`로 사유 요소를 잇고 포커스를 유지한다. 막힘(`aria-disabled`)은 꺼짐(`disabled`)과 **같은 모양**이다(아이콘 단추·유령 단추 포함, 불러오는 중 제외). 사유 요소는 조작 상자 가까이(세로 간격 `--space-8` 이하 또는 같은 줄)에 두고, 묶음 전체가 꺼진 까닭이면 묶음 바로 다음 형제로 둔다. forced에서는 경계(테두리·윤곽)도 `GrayText`다(DC-13, forced 서명은 ADR-0055) | README D21, brief §6.5-4·§6.9-9, `foundations.md §1` 규칙 5, `A-PRIM-SW1`(켜진 채 비활성이 활성처럼 보였다) | `design-lint`(`opacity`로 비활성 금지: `[disabled]` 규칙 안 `opacity` 0개), `frontend`(aria-disabled 요소는 클릭 무시 + 포커스 가능 테스트, `disabledReason.test.ts`: aria-disabled에 aria-describedby), 검증 하네스 `state/disabled-pair`·`state/disabled-boundary` |
| loading | Button만(§2.1). 폭을 유지하고 `aria-busy="true"` + `aria-disabled="true"`, 포커스 유지 | `A-PRIM-B4`(폭이 흔들리고 포커스를 잃었다) | `frontend` |
| invalid | 입력류만. `aria-invalid="true"` + 테두리 `--danger-ink` + **`aria-describedby`로 오류 문구 필수**(타입이 강제). 색 하나만으로 전하지 않는다 | brief §6.5-1, `A-PRIM-T2`, `E-KO-23`(오류 테두리 3:1은 foundations §2.4 통과) | `frontend`(svelte-check: `invalid: true`면 `aria-describedby: string` 필수) |
| readonly | 입력류만. 면 `--surface-2` + 1px `--border-strong`, 글자 `--fg`, 커서 `default`. 편집 가능한 칸(`--surface`)·비활성(`--separator` 테두리·`--fg-disabled`)과 다르다 | `A-PRIM-T3`(읽기 전용이 비활성처럼 회색이었다), `web.md` §5.1-1(휴대폰 안내의 주소 칸을 비기술 사용자가 고치려 하지 않게) | `frontend` |

전환은 `background-color`·`color`·`transform`·`opacity`에만, 길이는 `--motion-*` 토큰만 쓴다(`transition: all` 금지, `design-lint`). 자주 쓰는 상호작용(hover·pressed)은 `--motion-fast`, 등장·퇴장은 `--motion-base`·`--motion-slow`(README D22).

---

## 1. prop 어휘 규칙

하나의 개념에 하나의 단어, 하나의 값 집합이다(gov §3.3). 강제는 전부 `frontend`(svelte-check 타입 + ui 단위 테스트)와 `design-lint`(prop 이름 grep)다.

| 축 | prop | 값 | 규칙 |
|---|---|---|---|
| 외형 | `variant` | 컴포넌트별 리터럴 유니온(Button `primary`·`secondary`·`ghost`, Notice `inline`·`banner`·`row`·`toast`, Surface `group`·`card`, Disclosure `section`·`inline`, Link `web`·`folder`, EmptyState `inline`·`panel`·`page`, Skeleton `line`·`title`·`control`·`row`·`select`·`switch`, PageContainer `content`·`reading`, Menu 트리거 `icon`·`text`) | 외형만. 의미·위험을 담지 않는다. `link`·`danger` variant는 없다(`A-PRIM-N1`). 링크는 Button 변형이 아니라 별도 요소 Link다(§2.34, ADR-0050). 밑줄 글자형 단추 클래스 `btn-inline`은 폐지했다(`design-lint` DS10). 유일한 원천은 `ui/vocab.ts`(governance DP1) |
| 의미 | `tone` | `neutral` · `info` · `success` · `warning` · `danger` | 색의 의미. 컴포넌트는 **부분집합**만 타입으로 허용한다(Button `neutral`·`danger`, Notice `info`·`success`·`warning`·`danger`(vocab `TONE`, ADR-0056), Toast kind `danger`·`info`·`success`, Menu 항목 `neutral`·`danger`). `success`는 색이 아니라 모양(✓)이다(성공색 없음, README D10 [잠정]: 면·아이콘 색은 info와 같다). `info`는 중립 면 + ⓘ(D10), 상태 어휘로만 남는다 |
| 크기 | `size` | `sm` · `md` · `lg` 문자열 | 기본값은 **`md`**로 통일(IconButton도). 숫자 금지. 아이콘 px 변환표는 §1.2 하나(`A-PRIM-N4`) |
| 종류 | `kind` | `vod` · `clip` · `rewind` · `adult` | Badge만. 도메인 종류이고 의미 색이 아니다(N3) |
| 진행 상태 | `state` | `active` · `paused` · `failed` · `waiting` | **ProgressBar만.** 진행 상태는 tone(의미)도 variant(외형)도 아니라 축을 따로 둔다. 다른 컴포넌트에 `state`를 두면 타입 오류 |
| 불리언 | `disabled` `open` `loading` `required` `readonly` `invalid` | HTML·ARIA 상태와 같은 뜻만 | 그 밖의 불리언 prop(`primary`·`small`·`danger`·`striped`·`mono`·`accentText`·`row`) 금지. `checked`는 Menu 항목의 고름 표시에만 쓴다(그 밖의 값은 `value`). `highlighted`는 VideoCard의 잠깐 두르는 테두리다(ADR-0805) |
| 값 | `value` + `onchange(value)` | TextField `string`, Select·RadioGroup `T extends string \| number`, Switch `boolean`, ProgressBar `number \| null`(0~100 정수, aria-valuenow와 같은 단위) | `value`는 `$bindable()` 하나, 변경 알림은 `onchange(value)` 하나. 인덱스(`selected`)·이벤트 객체 넘기기 금지(N7·N8). ProgressBar는 표시 전용이라 `onchange` 없음 |
| 콜백 | `onclose` · `onchange(value)` · `onclick` | 닫기는 `onclose` 하나(`ondismiss` 없음, N6). 동작 객체(`DialogAction`·`MenuItem`·`NoticeAction`)의 실행도 `onclick` | 이름은 소문자 `on` + 동사. Svelte 네이티브 이벤트는 `...rest`로 통과 |
| 접근 이름 | `label: string` **또는** `labelledby: string` 중 정확히 하나 | TextField·SecretField·Select·Switch·RadioGroup·ProgressBar·Menu·IconButton(label만) | 타입 `NameProps = { label: string; labelledby?: never } \| { labelledby: string; label?: never }`. 이름 없는 입력·진행 막대는 컴파일되지 않는다(`A-PRIM-N10`, `§7 X3` P0). `label`은 `aria-label`로만 쓰이는 보이지 않는 이름이고, 보이는 글자는 `title`(Dialog·Notice·EmptyState) 또는 `children`이다(N9) |
| 내용 | `children`, 구조가 있는 영역은 이름 붙은 snippet(`control`·`header`·`footer`) | 디자인이 박힌 곳(아이콘 크기·색, 버튼 종류·순서)은 snippet이 아니라 **데이터 prop**(`icon`, `actions`, `primary`) | gov §3.3 규칙 3(Primer ADR-004). 대화상자 버튼 순서·알림 동작 버튼 종류를 호출부가 바꿀 수 없다 |
| 항목 키 | 동작·메뉴·라디오 항목 객체는 `id: string` 필수 | `{#each … (item.id)}` | 라벨은 바뀌고 중복될 수 있다(N12) |
| 루트 참조 | `el` `$bindable` | 대화형 컴포넌트 전부 | 포커스 이동(`G-INTER-FC4`)에 필요하다(N15) |
| 통과 | `...rest`는 루트 요소의 HTML 속성(`id`·`name`·`data-*`·`aria-describedby`·네이티브 이벤트). `class`는 루트에만 | 모든 컴포넌트 | `class`는 바깥 여백(margin) 용도만. 색·크기 덮어쓰기는 `design-lint`가 `ui.css` 클래스의 `:global` 재정의를 막는다(gov §3.3 규칙 4, `A-FEAT-D3`) |
| id 생성 | Svelte 5 `$props.id()` 하나 | Dialog·Disclosure·Menu·SettingsRow·RadioGroup | 복붙 생성기 셋을 없앤다(N14). Svelte 5.20 미만이면 `ui/id.ts`의 `uid(prefix)` 하나 |
| 다형 요소 | 없다(`as` 금지) | Worker의 `<a class="btn">`는 CSS 클래스일 뿐 Svelte prop이 아니다 | gov §3.3 규칙 6 |

### 1.1 상태×변형 매트릭스 표기

모든 컴포넌트 표는 열이 같다: **rest · hover · pressed · focus-visible · disabled · loading · invalid**. 해당 없는 칸은 `—`, 전역 규칙과 같으면 `전역`. `/__gallery`가 같은 표를 렌더하고 `design-gallery`가 라이트·다크·720×520·960×700·reduce·contrast·forced·coarse·x-large에서 axe를 돈다(README §4.1).

### 1.2 크기 변환표(유일한 곳)

| `size` | 컨트롤 높이 | 가로 패딩 | 글자 | 안의 아이콘 | 쓰는 곳 |
|---|---|---|---|---|---|
| `sm` | `--control-h-sm` 24 | `--space-8` | `--text-body`/`--leading-body` | `--icon-sm` 16 | 행 안 보조 버튼, 행 아이콘 버튼, 알림 안 동작 버튼 |
| `md`(기본) | `--control-h` 28 | `--space-12` | `--text-body`/`--leading-body` | Button `--icon-sm` 16, IconButton `--icon-md` 20 | 입력칸·버튼·팝업·툴바 아이콘 버튼 |
| `lg` | `--control-h-lg` 36 | `--space-20` | `--text-title`/`--leading-title` `--weight-strong` | 없음(타입이 막는다) | Worker 랜딩 CTA만 |

근거: `foundations.md §5.1`(AppKit regular 24·large 28·XL 36, `E-APPLE-19`), `foundations.md §9`(16은 행·행 버튼, 20은 툴바·안내), 상자−아이콘 차가 짝수(24−16, 28−20, 28−16). Button 안 아이콘이 md에서도 16인 이유: 옆 글자 13px의 굵기·크기에 맞춘다(`E-APPLE-31`). lg에 아이콘이 없는 이유: 랜딩 CTA의 `download` 모티프는 앱 마크가 독점한다(`foundations.md §9.1`). 터치(`any-pointer: coarse`)값은 `tokens.css` 한 곳이 재정의하므로 컴포넌트는 모른다(`gap-input-modality… IN-5`). 강제: `design-icons`(IconButton `size`→px 매핑이 이 표와 같은지), `design-lint`(컴포넌트 CSS 안 `@media (pointer`·`(hover` 0개).

---

## 2. 컴포넌트

각 절은 해부 → API → 매트릭스 → 치수 → 접근성 → Do/Don't 순서다. Do/Don't는 "규칙 한 줄 + 권장/금지 코드"로 적고 Don't 코드는 `<!-- lint-ignore -->`로 린트에서 뺀다(gov §9).

### 2.1 Button

**해부**: `[아이콘 16]? [글자]`를 가운데 정렬한 `<button>`. 글자는 `.btn-label`(`inline-flex; gap: var(--space-8)`)이 감싼다. `kbd`를 주면 단추 **밖** 바로 뒤 형제 `<span class="kbd-hint" aria-hidden="true">`에 Kbd 힌트를 그린다(단추 상자와 겹치지 않음, 거리 = 부모 줄의 gap). 단추가 `disabled`·`aria-disabled`·`loading`이면 힌트는 보이지 않되 자리는 남는다(`data-blocked` → `visibility: hidden`: 줄 끝 정렬인 이웃 단추가 막힘이 풀리고 걸릴 때마다 가로로 뛰지 않는다). 힌트가 같은 줄에 온전히 들어가지 않으면(줄바꿈·부모 상자 넘침·단추 크기 변화) `hidden`(자리째 뺌)이다(DC-08 ③, ADR-0054, app.md 구현 중 변경 153). 단추에는 `title` 툴팁 `{label}({key})`와 `aria-keyshortcuts`를 호출부가 단다. `type="button"` 기본.

**API**
```ts
type ButtonProps = HTMLButtonAttributes & {
  variant?: 'primary' | 'secondary' | 'ghost';   // 기본 secondary
  tone?: 'neutral' | 'danger';                   // 기본 neutral. primary+danger는 타입 오류
  size?: 'sm' | 'md' | 'lg';                     // 기본 md. lg는 icon 불가
  icon?: IconName;                               // 글자 앞 16px. children 없이 icon만은 타입 오류(→ IconButton)
  kbd?: string;                                  // 단축키 힌트. 단추 밖 형제, aria-hidden(ADR-0054)
  loading?: boolean;                             // aria-busy + aria-disabled, 폭 유지
  disabled?: boolean;                            // primary에는 없다(타입 오류). 대신 loading 또는 aria-disabled+사유
  children: Snippet;                             // 필수(접근 이름)
  el?: HTMLButtonElement | null;
};
```

**매트릭스**

| variant·tone | rest | hover | pressed | focus-visible | disabled / aria-disabled | loading |
|---|---|---|---|---|---|---|
| primary·neutral | 면 `--accent`, 테두리 1px `--accent`, 글자 `--on-accent` | 없음 | `--accent-pressed`(면·테두리) | 전역(offset 2 틈으로 바탕이 보여 링 대비는 바탕 기준, foundations §2.4) | `disabled` 불가. `aria-disabled`: 면 `--surface-2`, 테두리 `--surface-2`, 글자 `--fg-disabled` | 글자 `visibility: hidden`, 가운데 Spinner sm `--on-accent` |
| secondary·neutral | 면 `--surface`, 1px `--border-strong`, 글자 `--fg` | 없음 | 면 `--surface-2` | 전역 | 면 `--surface`, 1px `--separator`, 글자 `--fg-disabled` | Spinner `--fg-muted` |
| secondary·danger | 같음, 글자 `--danger-ink` | 없음 | 면 `--danger-soft` | 전역 | 같음 | 같음 |
| ghost·neutral | 면 투명, 테두리 투명, 글자 `--fg`, 아이콘 `--fg-muted`, 가로 패딩 `--space-6` | 면 `--surface-2` | 면 `--surface-pressed` | 전역 | 글자 `--fg-disabled`, 면 투명(변형별로 명세해 `.btn[disabled]`가 `.btn-ghost`를 이기던 특이도 결함을 없앤다, `J-F-A1`). 꺼짐과 잠깐 막힘(`aria-disabled`)이 같은 모양이다(IconButton도, ADR-0703) | Spinner `--fg-muted` |
| ghost·danger | 글자 `--danger-ink` | 면 `--surface-2` | 면 `--danger-soft` | 전역 | 같음 | 같음 |

**토글 단추 `aria-pressed`(RE-5, D67·ADR-0030)**: 글자가 있는 Button이 켜짐·꺼짐을 가지면 `aria-pressed`(`...rest`)를 단다. 켜짐 모양은 CSS가 `.btn[aria-pressed="true"]` 하나로 그린다: 면 `--surface-2`, 글자·아이콘 `--fg`, **1px `--border-strong` 테두리**(꺼짐 유령 단추는 테두리가 없다). 면 차이(`--surface-2` / `--surface` 약 1.24:1)만으로는 상태가 보이지 않아 색이 아닌 둘째 단서로 테두리를 더했다. 파란 면(`--accent`)은 쓰지 않는다(채움은 층마다 하나, 위 규칙). forced-colors에서는 `Highlight` 면 + `HighlightText` 글자·아이콘이다(2px `Highlight` 윤곽은 포커스 outline과 구별되지 않는다). 라벨은 상태가 바뀌어도 그대로다(라벨 전환과 `aria-pressed`를 함께 쓰면 상태가 두 번 전달된다, §2.x SecretField 선례). 쓰는 곳: 구간 편집 화면 [구간 반복하기](ghost sm, 아이콘 `repeat`). 갤러리 `buttons`의 `aria-pressed` 행이 꺼짐·켜짐을 둘 다 그린다.

**치수**: §1.2. 높이는 `min-height`(글자 크기 설정 ×2.0에서 늘어난다, README D28), 반경 `--radius-control`, `min-width: var(--hit-min)`, 아이콘-글자 gap `--space-4`, 글자 `--weight-regular`(600은 lg만, `A-PRIM-B7`), `white-space: nowrap`(라벨 안에서는 줄바꿈하지 않고 버튼 묶음 `.actions { flex-wrap: wrap }`이 다음 줄로 넘긴다). **끝자리 보정**: 테두리 단추는 상자 가장자리가, 줄 시작 링크는 글자 잉크가 열 정렬선에 그대로 선다(보정 없음, DC-14 14.5). 열·행·버튼 줄의 끝(오른쪽 끝 또는 왼쪽 끝)에 오는 유령 버튼만 `.btn-ghost.edge-end { margin-inline-end: calc(0px - var(--space-6)) }`(왼쪽 끝은 `.edge-start`)로 글자 가장자리를 정렬선에 맞춘다(foundations §4 `calc()` 정책). 호출부가 클래스를 준다.

**접근성**: 이름 = `children` 글자(아이콘은 `aria-hidden`, Kbd 힌트는 단추 밖이라 이름에 들지 않는다). `loading`이면 `aria-busy="true"`·`aria-disabled="true"`이고 컴포넌트 안에서 클릭을 막는다(호출부 가드 불필요, B5). `aria-disabled`이면 반드시 `aria-describedby`로 사유를 잇는다(brief §6.9-9, 타입 `{ 'aria-disabled': true; 'aria-describedby': string }`).

**규칙**
- 채움(`primary`)은 **포커스할 수 있는 층마다 하나**다([받기]·랜딩 CTA·대화상자의 오른쪽 버튼·로그인 화면의 주 버튼). 대화상자가 열려 뒤가 `inert`면 뒤의 [받기]는 셈에서 빠진다. 홈의 [불러오기]는 같은 층에 다른 채움이 없으면(카드 없는 홈) `primary`, 카드가 [받기]를 보이면 `secondary`, 불러오는 중 300ms가 지나면 늘 `secondary`다(같은 요소의 class만 바뀐다: DOM·포커스·폭 그대로, DC-14 14.2). 강제: `design-gallery`(`inert`가 아닌 요소 중 `.btn-primary` ≤ 1), `frontend`, 검증 하네스 `variant/primary-count`.
- **변형 자리(ADR-0703)**: 테두리(`secondary`)는 행 끝·카드 줄 끝·절 안 단독 **동작** 단추 전부다([변경…]·[폴더에서 보기]·[로그아웃…]·[편집자 빼기]·[편집자 그만두기]·[문제 보고용 정보 복사]·[업데이트 확인]·[기본값으로]·[로그인 주소 복사]). 카드 줄 끝은 모두 `secondary sm`이고 한 줄 끝 묶음에 변형을 섞지 않는다(하네스 `variant/row-mix`). 유령(`ghost`)은 **메뉴 트리거·도구 줄 토글·목록 행 동작 묶음·툴바 뷰 이동 단추**만이다(툴바 뷰 이동 단추 = 설정 › 계정 절로 가는 계정 단추, UI 개편 DC-03 ②·AD-54). 목록 행 동작은 반복되는 목록의 행마다 같은 자리에 붙는 동작이고 행에 하나뿐이어도 든다(최근 목록 [다시 열기]), 목록 머리의 목록 전체 동작은 도구 줄로 본다([완료 항목 지우기]). 강제: `frontend` 정적 시험 `ui/variants.test.ts`(허용 컴포넌트를 이름과 개수로). 이동은 Link(§2.34)다. 폴더 열기는 OS 파일 관리자를 여는 것이면 링크, 같은 행에 [변경…]과 짝이면 `secondary`.
- **빨강(DC-14 14.3, 개정 4)**: `tone="danger"`는 누르면 **확인 없이 곧바로** 사용자 데이터를 되돌릴 수 없게 잃는 단추에만 쓴다(쿠키 [지우기]). 확인 대화상자를 거치면 여는 단추는 `neutral`이고 빨강은 대화상자 안 실행 단추 한 곳이다(D36: D2·D7·그만두기 확인). 되돌리기 토스트가 있거나 잃는 데이터가 없으면 `neutral`(작업 행 [취소], [로그아웃…]·[편집자 빼기]·[편집자 그만두기]). OS 분기 없음. 채움 빨강 버튼은 없다(`E-APPLE-21`, `foundations.md §2.3` `--danger` 쓰지 않는 곳).
- 다른 창을 여는 버튼은 라벨 끝에 `…`(U+2026)다([변경…] [로그아웃…], README D45. `design-copy`).
- Do: `<Button variant="secondary" tone="danger">취소하고 지우기</Button>` / Don't: `<Button variant="danger">`(의미와 외형을 한 축에, N1).
- Do: `<Button loading={busy}>불러오기</Button>` / Don't: `<Button disabled={busy}><Spinner/></Button>`(폭 흔들림·포커스 상실, B4).

Worker: `<a class="btn btn-primary btn-lg" href="…">macOS용 받기</a>`, `<button class="btn">`. 링크색·밑줄은 `.btn`이 덮는다(`J-F-A2`).

### 2.2 IconButton

**해부**: 아이콘 하나만 있는 정사각 `<button>`. 면 없음.

**API**
```ts
type IconButtonProps = HTMLButtonAttributes & {
  icon: 'x' | 'ellipsis' | 'chevron-down' | 'chevron-up' | 'chevron-left' | 'chevron-right'
      | 'eye' | 'eye-off' | 'arrow-left' | 'settings' | 'scan'
      | 'folder' | 'download' | 'rotate-cw' | 'zoom-in' | 'zoom-out' | 'repeat'; // … 허용 목록 전체는 foundations §9
  label: string;                                          // 필수. aria-label이자 기본 title
  hint?: string;                                          // 툴팁(title)만 덮어쓴다. 단축키를 말할 때: "전체 보기(0)" (RE-4)
  size?: 'sm' | 'md';                                     // 기본 md. lg 없음
  disabled?: boolean;
  el?: HTMLButtonElement | null;
};
```
`aria-pressed`(토글)·`aria-expanded`(메뉴 트리거)는 `...rest`로 받고 CSS가 읽는다.

**매트릭스**

| rest | hover | pressed | focus-visible | disabled | `aria-pressed="true"` / `aria-expanded="true"` |
|---|---|---|---|---|---|
| 면 투명, 아이콘 `--fg-muted` | 면 `--surface-2` | 면 `--surface-pressed`, 아이콘 `--fg` | 전역 | 아이콘 `--fg-disabled` | 면 `--surface-2`, 아이콘 `--fg`(열림·켬·현재 화면 상태가 보인다, `A-PRIM-I1`. 설정 화면의 툴바 [⚙]는 `aria-current="page"`로 이 모양이고 자리를 지킨다) |

**치수**: sm 24×24(아이콘 16), md 28×28(아이콘 20). 반경 `--radius-control`. 정사각은 `width = height`로 고정한다(SecretField의 22.9×24.5 결함, `A-VIS-07`). **끝자리 보정**: 열·행 끝에 오는 아이콘 버튼은 `.edge-end { margin-inline-end: calc(0px - var(--space-4)) }`(`.edge-start`도 같다)로 아이콘 상자 가장자리를 정렬선에 맞춘다(상자 28 − 아이콘 20 = 양쪽 4). 글리프 안쪽 여백(톱니 약 2px)은 보정하지 않는다 [잠정] — 확인: `design-gallery` 잉크 경계 측정(governance §2.6)에서 ±2px 넘게 어긋나면 `foundations.md` §9.1에 "시각 경계 상자" 열을 더한다.

**접근성**: `aria-label={label}`과 `title={hint ?? label}`을 준다. 이름과 같은 `title`은 접근 가능한 설명으로 중복 계산되지 않는다(accname 알고리즘: 이름과 같은 설명은 비운다). `hint`로 이름과 다른 `title`(예: "전체 보기(0)", 문구는 `shortcut.hint.label` "{label}({key})")을 주면 그 글자는 접근 가능한 **설명**으로 계산된다. 단축키가 있는 단추는 `aria-keyshortcuts`도 단다. `title=` 허용 목록에 IconButton이 있다(`G-INPUT-IN2`). 글자 없는 아이콘 버튼은 foundations §9 허용 목록의 11개 모양만이다(`G-ICON-6`, NN/g). 강제: `design-icons` DI7(`icon` prop 리터럴이 허용 목록 밖이면 실패), `frontend`.

- Do: 행의 취소는 `<Button variant="ghost" tone="danger">취소</Button>` / Don't: `<IconButton icon="x" label="취소">`(닫기 `x`와 겸용 금지, `foundations.md §9.1`, `A-FEAT-G6`).

### 2.3 TextField

**해부**: `<input type="text">` 하나. 라벨·도움말·오류는 TextField 바깥의 SettingsRow·폼 행이 소유하고 `labelledby`·`aria-describedby`로 잇는다(`A-PRIM-T5`는 폼 행 패턴으로 `patterns.md`가 답한다).

**API**
```ts
type TextFieldProps = Omit<HTMLInputAttributes, 'type' | 'value'> & NameProps & {
  value: string;                       // $bindable
  onchange?: (value: string) => void;  // 조합(IME)이 끝난 값만. 타이핑 중 검증 금지
  readonly?: boolean; disabled?: boolean; required?: boolean;
  placeholder?: string;
  el?: HTMLInputElement | null;
} & ({ invalid: true; 'aria-describedby': string } | { invalid?: false });
```
컴포넌트가 고정하는 속성: `type="text"`, `autocomplete="off"`, `spellcheck="false"`, `autocorrect="off"`, `autocapitalize="off"`(g-ime §8 R10; URL 타입은 스킴 없는 주소를 막는다). `onchange`는 `input` 이벤트에서 `e.isComposing || e.keyCode === 229`면 건너뛴다(R4). Enter는 바깥 `<form>` submit에 맡기고 keydown을 달지 않는다(R3).

**매트릭스**

| rest | hover | pressed | focus-visible | disabled | readonly | invalid |
|---|---|---|---|---|---|---|
| 면 `--surface`, 1px `--border-strong`, 글자 `--fg`, placeholder `--fg-muted`(`opacity: 1`) | 없음 | — | 전역(테두리색 불변) | 면 `--surface-2`, 테두리 `--separator`, 글자 `--fg-disabled`, placeholder `--fg-disabled` | 면 `--surface-2`, 1px `--border-strong`, 글자 `--fg`, 커서 `default`(§0.3) | 테두리 `--danger-ink`(라이트 6.08·다크 6.00 ≥ 3, foundations §2.4) + `aria-describedby` 오류 Notice |

hover가 없으므로 invalid를 덮을 규칙이 없다(T1 구조적 해소). 커서는 `text`(앱에서 `text`가 허용된 곳, README D25).

**치수**: 높이 `--control-h`(min-height), 패딩 `0 var(--space-8)`, 반경 `--radius-control`, 글자 body, `width: 100%`(폭은 부모가 정한다), `min-width: 0`. 선택 가능(`-webkit-user-select: text`).

**접근성**: `NameProps` 필수. `aria-invalid`·`aria-describedby`·`aria-required`는 prop과 1:1. 필수 표시는 두지 않는다(DC-18 ②, `patterns.md` §6.1 "필수 표시"): 네이티브 `required` 대신 꼭 채워야 하는 칸에만 `aria-required`. 오류 칸 forced 모양은 §3 "오류 TextField" 행. 오류 문구는 입력칸 바로 아래 Notice `variant="row" tone="danger"`로 두고 제출·붙여넣기·드롭 때만 띄운다(brief §6.7-5).

- Do: `<TextField labelledby={labelId} bind:value invalid aria-describedby={errId} />` / Don't: `<TextField bind:value invalid />`(색만으로 오류, T2 — 타입 오류).

Worker: `<input class="field" type="text" …>`. 라벨은 `<label for>`.

### 2.4 SecretField

**해부**: `.field-wrap`(테두리·면을 가진 상자) 안에 테두리 없는 `<input>` + 오른쪽 IconButton sm(`eye`/`eye-off`). 숨김은 `type="password"`, 보임은 `type="text"`. 글꼴 `--font-mono`(쿠키 값).

**API**
```ts
type SecretFieldProps = NameProps & {
  value: string; onchange?: (value: string) => void;
  disabled?: boolean; readonly?: boolean;
  placeholder?: string; name?: string; 'aria-describedby'?: string; 'aria-required'?: 'true';
  el?: HTMLInputElement | null;
} & ({ invalid: true; 'aria-describedby': string } | { invalid?: false });
```
TextField가 고정하는 속성을 모두 고정하고 `autocomplete="off"`를 유지한다(비밀번호 저장 제안 금지).

**매트릭스**: TextField와 같다(자리 글도 TextField와 같은 `--font-sans`다: 값만 고정폭, DF-85). 포커스 링은 `.field-wrap:has(input:focus-visible)`에 그린다(상자 바깥 2px, 안의 토글은 자기 링). 토글 버튼은 IconButton 매트릭스 그대로.

**치수**: 상자 높이 `--control-h` 28, 토글 24(sm) → 위아래 2 = `--space-2` 안쪽 여백, 토글 반경 = 상자 6 − 2 = `--radius-badge` 4(동심, `foundations.md §6.1`). 입력 왼쪽 패딩 `--space-8`, 토글 오른쪽 여백 `--space-2`. 36 옆 28이 붙던 높이 어긋남(`A-PRIM-SF2`) 해소.

**접근성**: 토글은 `aria-pressed={shown}` + **고정 라벨** "값 보이기"(라벨을 바꾸지 않는다. 라벨 전환과 `aria-pressed`를 함께 쓰면 상태가 두 번 전달된다, SF1 P0, APG). 아이콘만 바뀐다. 입력이 `disabled`여도 값이 있으면 토글은 살아 있다(읽기만 하는 사용자, SF4). 강제: `frontend`(라벨 불변 + aria-pressed 토글 테스트).

### 2.5 Select

**해부**: 고르기 전용 콤보박스(ADR-0804). 칸 `<button role="combobox" class="select">`(값 글자 + 폭 견본) + 오른쪽에 겹친 `chevron-down` 16(장식, 열리면 뒤집힌다). 열린 동안에만 형제로 목록 `role="listbox"` > 항목 `role="option"`(체크 16 + 글자)을 그린다. 목록까지 직접 그린다. Worker만 네이티브 `<select>`다.

**API**
```ts
type SelectProps<T extends string | number> = Omit<HTMLButtonAttributes, 'value' | 'onchange' | 'type' | 'role' | 'children'> & NameProps & {
  value: T; options: ReadonlyArray<{ value: T; label: string; detail?: string; disabled?: boolean }>;   // detail: 라벨 뒤 흐린 글(예상 크기)
  variant?: 'field' | 'row';                              // row: 줄 전체 폭(다운로드 창)
  onchange?: (value: T) => void; disabled?: boolean; required?: boolean;
  el?: HTMLButtonElement | null;
} & ({ invalid: true; 'aria-describedby': string } | { invalid?: false });
```
`number` 전용이던 계약(`A-PRIM-S4`)을 제네릭으로 푼다. `onchange`는 다른 값으로 정했을 때만 한 번 부른다.

**매트릭스**

| rest | hover | pressed·열림 | focus-visible | disabled | invalid |
|---|---|---|---|---|---|
| 면 `--surface`, 1px `--border-strong`, 글자 `--fg`, 화살표 `--fg-muted` | 없음 | 면 `--surface-2` | 전역 | 면 `--surface-2`, 테두리 `--separator`, 글자·화살표 `--fg-disabled`, 커서 `default`(S2) | 테두리 `--danger-ink` + describedby |

| 항목: 보통 | 가리킴(키·포인터) | 고름 | 꺼짐 |
|---|---|---|---|
| 면 없음, `--fg` | 면 `--surface-pressed` | 앞에 체크(면 없음). 가리킴과 따로 움직인다 | 글자 `--fg-disabled`(opacity 금지). 눌러도 정해지지 않고 목록이 열린 채다 |

**키**

| 키 | 닫힘 | 열림 |
|---|---|---|
| ↓·↑ | 연다(가리킴 = 고른 항목) | 다음·이전 항목. 꺼진 항목은 건너뛰고 끝에서 멈춘다. Alt+↑는 정하고 닫는다 |
| Enter·Space | 연다 | 가리키는 항목으로 정하고 닫는다 |
| Tab | 다음 칸 | 정하고 닫은 뒤 다음 칸으로 간다 |
| Esc | 위 층이 받는다 | 바꾸지 않고 목록만 닫는다(대화상자는 남는다) |
| Home·End | 열고 처음·끝 | 처음·끝 |
| PageUp·PageDown | 없음 | 보이는 줄 수만큼 |
| 글자 | 열고 찾는다 | 찾는다: 라벨 머리 → 낱말 머리. 700ms 안에 이어 친 글자는 붙이고 같은 글자를 거듭 치면 다음 것. 한글 자판은 조합 중에도 낱자로 찾는다 |

움직이는 동안 값은 바뀌지 않는다. 바깥 누르기, 포커스 잃음, 칸이 움직이는 스크롤, 창 크기 변경, 파일·주소 끌어 오기는 바꾸지 않고 닫는다. 목록이 쓴 키는 밖으로 보내지 않고, 닫힌 칸의 Mod+Enter는 화면 단축키라 보낸다.

**목록**: `position: fixed`, `--z-menu`, 면 `--raised` + `--shadow-menu`, 반경 `--radius-overlay`, 패딩 `--space-6`. 항목은 최소 높이 `--control-h`, 반경 `--radius-control`. 칸 아래 4px에 열고 모자라면 더 넓은 쪽으로 뒤집으며, 그래도 모자라면 남은 높이로 줄여 안에서 스크롤한다. 한 번에 여덟 줄까지 보인다. 폭은 칸 이상·내용만큼이고 창 가장자리와 `--space-8`을 띄운다. 칸의 가운데가 창 가운데보다 오른쪽이면 끝 변에 맞춘다. 나타남은 `--motion-fast` 투명도뿐이라 움직임 줄이기에서도 같다(D22). 열린 동안 위에 배너가 끼어 칸이 밀리면 따라간다.

**치수**: 높이 `--control-h`, 패딩 `0 var(--space-32) 0 var(--space-8)`(오른쪽 32 = 화살표 16 + 양옆 여백), 화살표 `right: var(--space-8)`, 반경 `--radius-control`. 폭은 **지금 값이 아니라 가장 긴 선택지**의 폭이다: 선택지마다 보이지 않는 견본 `.select-size`(높이 0, 글은 CSS 생성 내용)를 같은 격자 칸에 겹친다. 감싸는 `.select-wrap`도 `width: max-content`라 ▾가 늘 상자 안 오른쪽 끝이다. 72px 고정(S3)은 없다. **같은 묶음은 같은 폭**(UI 개편 DC-21 21-4, ADR-0051): 한 Surface 안에서 조작 칸에 Select 하나뿐인 행이 잇달으면 그 묶음의 Select는 가장 넓은 것의 폭을 최소 폭으로 받는다(`ui/selectGroup.ts` action을 Surface가 건다, 글자 크기·폭·글꼴이 바뀌면 다시 잰다). `data-select-pass` 행(설정 › 받기의 시간대 스위치·시각 행, f7)은 이음으로 친다: 묶음에 들지도 끊지도 않아 그 위아래 Select가 한 묶음이다(app.md 구현 중 변경 200). 칸보다 넓으면 칸 폭이 상한이고 넘친 글자는 말줄임이다. 글자 body, `line-height: var(--leading-body)`(브라우저 기본 `normal` 금지, S7).

**접근성**: `NameProps` 필수이고 목록도 같은 이름을 받는다. 포커스는 늘 칸에 있고 `aria-activedescendant`가 가리키는 항목을 말한다. `aria-selected`는 고른 항목만 true다. 필수는 `aria-required`다. 낭독기로 읽은 결과는 **[미확인]**이다(channel-library.md M-CL-2).

Worker: 네이티브 `<select class="select">` + `.select-wrap`에 화살표. 목록 클래스는 앱 전용이라 Worker CSS에서 뺀다.

### 2.6 Switch

**해부**: `<button role="switch" aria-checked>` 트랙 + `::after` 손잡이.

**API**
```ts
type SwitchProps = NameProps & {
  value: boolean; onchange?: (value: boolean) => void;
  disabled?: boolean; 'aria-describedby'?: string; el?: HTMLButtonElement | null;
};
```

**매트릭스**

| 상태 | 트랙 | 손잡이 |
|---|---|---|
| 꺼짐 | `--border-strong`(bg·surface 위 ≥ 3.56, foundations §2.4 경계) | `--surface` |
| 켜짐 | `--accent`(bg·surface 위 ≥ 3.09, 상태 표시 채움) | `--surface` |
| hover | 없음 | 없음 |
| pressed | 변화 없음 | `--surface-2` |
| focus-visible | 전역(알약을 따라간다) | — |
| disabled 꺼짐 | `--surface-2` + 1px `--separator` | `--fg-disabled`, 왼쪽 |
| disabled 켜짐 | `--surface-2` + 1px `--separator` | `--fg-disabled`, 오른쪽(위치가 켜짐을 말한다. `A-PRIM-SW1` 해소) |

**치수**: `--switch-w` 54 × `--switch-h` 24, 손잡이 `--switch-knob` 20, 안쪽 여백 2 = `--space-2`, 이동 거리 = `--switch-w` − `--switch-h` = 30(토큰 산술, §7-2), 반경 `--radius-pill`(알약 허용 둘 중 하나). 전환 `transform var(--motion-fast) var(--ease-out)`(reduce에서도 남는 피드백). 근거: AppKit regular 54×24 실측(`E-APPLE-19`), 높이 24로 WCAG 2.5.8 충족.

**상태 글자(Windows만, UI 개편 DC-21 21-5, ADR-0052)**: 플랫폼이 Windows로 알려졌을 때만 스위치 왼쪽에 `켬`/`끔`(`switch.state.on`·`switch.state.off`)을 둔다(`.switch-field` > `.switch-state` + 스위치, 간격 `--space-8`). 글자 칸은 두 낱말을 한 격자 칸에 겹쳐 넓은 쪽 폭을 갖고 지금 상태가 아닌 쪽은 `visibility: hidden`이라, 켬↔끔에도 스위치 x가 그대로다. 글자는 `aria-hidden`(상태는 `aria-checked`가 읽는다), 색 `--fg`, 꺼진 스위치 옆이면 `--fg-disabled`. 고대비는 `CanvasText`, 비활성일 때만 `GrayText`. macOS·Linux와 플랫폼을 아직 모를 때는 글자가 없다(HIG 스위치, `A-PRIM-X13`).

**접근성**: Space·Enter 토글(네이티브 button). `aria-checked`가 상태의 유일한 원천이고 CSS는 이 속성만 읽는다. 설정 행에서는 `labelledby={labelId}`.

### 2.7 RadioGroup

**해부**: `<fieldset role="radiogroup">` 안에 행(`<label class="choice">`)마다 **네이티브** `<input type="radio" class="sr-only">` + 그린 점 `.radio` + 글자 + 오른쪽 보조(snippet). 네이티브라 Worker에서도 JS 없이 같다(`A-PRIM-R2`).

**API**
```ts
type RadioGroupProps<T extends string | number> = NameProps & {
  name: string;                                    // 네이티브 그룹 이름
  value: T; onchange?: (value: T) => void;
  options: ReadonlyArray<{ id: string; value: T; label: string; description?: string; disabled?: boolean }>;
  tail?: Snippet<[option]>;                        // 라벨 바로 뒤 보조 글자(fps·꼬리표). 대화형 요소 금지
  trailing?: Snippet<[option]>;                    // 행 오른쪽 보조 글자(예상 크기). 대화형 요소 금지
  disabled?: boolean;                              // 그룹 전체
};
```

**매트릭스(행)**

| 행 상태 | 면 | 점 | 글자 |
|---|---|---|---|
| rest | 투명 | 1px `--border-strong`, 면 `--surface` | `--fg`, 보조 `--fg-muted` |
| 선택 | `--accent-soft`(비활성 창은 `--surface-2`, foundations §10) | 면·테두리 `--accent-ink`(surface·surface-2·accent-soft 어디서나 4.5:1, foundations §2.4), `box-shadow: inset 0 0 0 calc(var(--radio-size) / 4) var(--surface)` 고리(허용된 유일한 box-shadow, foundations §6.4. 두께는 점 지름의 1/4이라 글자 크기 단계마다 16→4·20→5·32→8px로 점 비율이 같다, DC-86·app.md 구현 중 변경 802) | 같음 |
| hover | 없음 | — | — |
| pressed | `--surface-pressed` | — | — |
| focus-visible | `.choice:has(input:focus-visible)`에 전역 outline(행 전체, HIG "목록은 행 하이라이트") | — | — |
| disabled | 투명 | 테두리 `--separator`, 면 `--surface-2` | `--fg-disabled` |

**행 배치(UI 개편 DC-21 21-3, ADR-0051)**: 행은 `[점 --radio-size] [본문 1fr]` 격자이고 `align-items: start`다. 점은 라벨 첫 줄 가운데(`margin-top: (--leading-body − --radio-size) / 2`), 긴 라벨이 감기면 둘째 줄부터 라벨 시작 x에 맞춘 내어쓰기. 본문 `.choice-main`은 `[라벨 flex 1 1 50%] [trailing]` 감기는 flex 줄이라 `trailing`은 라벨 첫 줄 윗변·행 오른쪽 끝에 있고, trailing이 넓어 라벨 칸이 본문 절반보다 좁아질 때만(좁은 폭·아주 크게) 라벨 아래 줄 라벨 시작 x로 내려간다(설정 행 라벨 `flex: 1 1 50%`와 같은 기준). `description`은 본문 칸 둘째 줄.

그룹 상자 테두리는 없다(카드 안에 바로 놓인다. 테두리 안 테두리 결함 `A-VIS-27` 해소).

**치수**: 행 높이 `--control-h` 28, 패딩 `0 var(--space-8)`, gap `--space-8`, 반경 `--radius-control`, 점 `--radio-size` 16(AppKit regular 라디오 16). 2~5개(`E-APPLE-25`, 넘으면 Select).

**접근성**: 네이티브 라디오 키보드(방향키 즉시 선택, Tab은 그룹 하나). `fieldset`에 `aria-labelledby` 또는 `aria-label`. `trailing`에 버튼·링크를 넣으면 label 안 대화형 자손이 생기므로 금지(`A-PRIM-R2`, 리뷰 `R1`). 화질 선택에서 꼬리표 "가장 좋은 화질"(`quality.best`, `--text-body` `--fg-muted`)은 **늘 가장 높은 화질 행**에 붙고 기본 선택과 무관하다(기본 선택 규칙은 `patterns.md` §6.5). 행의 면은 FieldRow 값 열 x에서 시작한다(라벨 거터를 침범하지 않는다, `patterns.md` §6.2).

**화질 크기 모름(UI 개편 DC-40)**: 화질 행 `trailing`의 크기를 셀 수 없으면 비우지 않고 "크기 모름"(`quality.sizeUnknown`)을 같은 열·같은 크기·`--fg-muted`로 둔다. 이웃 화질에서 추정하지 않고, 라벨 안 글자라 접근 이름에 한 번 든다(`aria-describedby`를 더하지 않는다). 화질 라벨은 낱말 안에서 감지 않는다(DF-M02).

Worker: 같은 마크업(`<label class="choice"><input type="radio">…`).

### 2.8 Disclosure

**해부**: 앱·Worker 모두 `<details class="disclosure">` + `<summary>`. 마커는 숨기고 `chevron-right` 16을 **왼쪽**에 둔다(macOS 펼침 삼각형 자리, `A-PRIM-DS5`). 열리면 90° 회전(`--motion-fast`). 패널 높이 애니메이션은 없다(정지 기본, README P5. 명세에만 있던 전환 DS1을 폐기).

**API**
```ts
type DisclosureProps = {
  variant?: 'section' | 'inline' | 'group' | 'row';   // 기본 section. group·row는 아래 절
  title: string;                    // summary 글자
  heading?: 'h2' | 'h3';            // section·group에서 제목 요소(기본 h2)
  description?: string;             // row만: 라벨 아래 설명 한 줄
  descriptionId?: string;           // row만: 설명 요소 id(안쪽 컨트롤의 aria-describedby 대상)
  el?: HTMLElement | null;          // row만: $bindable, 바깥 details
  open?: boolean;                   // $bindable, HTML open과 같음
  onchange?: (open: boolean) => void;
  children: Snippet;
};
```

**매트릭스(summary)**

| variant | rest | hover | pressed | focus-visible | open |
|---|---|---|---|---|---|
| section | 글자 `--fg` body 600, 화살표 `--fg-muted`, 면 투명 | 없음 | `--surface-2` | 전역(반경 `--radius-group`) | 화살표 `rotate(90deg)` |
| inline | 글자 `--fg` body, 화살표 `--fg-muted`, 패딩 `0`(삼각형 왼쪽 가장자리 = 본문 글자 x, 들여쓰기 없음), 높이 `--control-h-sm`, 면 투명 | 없음 | 글자 `--fg-muted`로 잠깐 | 전역 | 같음 |

**치수**: section summary `min-height: var(--row-h)` 36, 패딩 `var(--space-6) var(--space-12)`, gap `--space-6`; 패널 패딩 `0 var(--space-12) var(--space-12)`. inline 패널 `margin-top: var(--gap-label)`, 패딩 0(오류 Notice 본문과 같은 x에서 시작).

**접근성**: 네이티브 `details`가 `aria-expanded`를 처리한다. `summary` 안에 `<h2>`를 두면 제목 요소가 생긴다(`A-FEAT-D5`). **펼침 중첩은 2단까지**(펼침 안 펼침 하나, details·`aria-expanded` 단추 모두, UI 개편 DC-74, ADR-0091). `::-webkit-details-marker { display: none }`과 `list-style: none` 둘 다.

Worker: 같은 마크업. 랜딩 "다른 운영체제"·"파일 확인(선택)" 접힘(README D53).

**group 변형(UI 개편 DC-22·DC-53, ADR-0086)**: 앱의 접는 그룹 머리(완료 그룹)는 `details`가 아니라 제목 요소(`h2`/`h3`) 안 `<button aria-expanded aria-controls>` + 영역 `<div hidden>`이다. 닫힌 동안 영역은 DOM에 있지만 `hidden`이라 접근 트리·화면에 없다(22-1, "접힌 동안에도 children을 그린다"를 이 모양으로 뒤집었다). 단추 안은 제목 글 `.disclosure-title` + 선택 꼬리 `.disclosure-note`(`note` prop, 숨은 개수 `list.group.hiddenCount`, 제목과 다른 요소, 줄바꿈 없음·regular). 단추는 `flex-wrap`이라 좁은 폭에서 꼬리가 다음 줄로 내려간다. `frame?: Snippet<[Snippet]>`을 주면 호출부가 영역을 자기 상자 안(미리보기 행 다음)에 놓는다. 삼각형 방향은 현행(1a). forced-colors 테두리는 section 하나만이고 inline에는 0이다(22-2, 겹 테두리 없음).

**row 변형(UI 개편 DC-74·DC-79, ADR-0091)**: 설정 그룹 상자 안의 펼침 행(Expander). `<details class="disclosure-row">` + `<summary class="row">`이고 summary가 설정 행(§2.17) 모양이다: `.row-main`(라벨 `.row-label` + 선택 설명 `.row-help`) + 조작 칸 자리의 `chevron-right` 16(오른쪽 끝, 열리면 90° 회전). 제목 요소를 만들지 않고(절 제목은 그룹의 h2) 상자·테두리가 없다(forced에서도, 바깥 그룹 상자가 테두리를 갖는다). 그룹 안 다른 행과는 `.row`와 같은 구분선. 패널 패딩 `0 var(--space-12) var(--space-12)`. 설명 자리는 행의 상태 글(쿠키 행의 저장됨·저장된 값 없음)이고, 안쪽 컨트롤이 그 id를 `aria-describedby`로 가리킨다. 쓰는 곳: 설정 › 계정의 네이버 로그인 정보 행.

### 2.9 Menu

**해부**: 트리거 + 떠 있는 패널 `<div role="menu">`(면 `--raised`, `--shadow-menu`, 반경 `--radius-overlay`, 패딩 `--space-6`) + 항목 `<button role="menuitem">`(아이콘 16 + 글자). 트리거는 `trigger="icon"`(IconButton `ellipsis`·`settings`) 하나다(글자 트리거는 UI 개편 DC-03에서 없앴다: 툴바 계정 자리는 메뉴가 아니라 계정 단추, §2.28·ADR-0066). `aria-haspopup="menu"` `aria-expanded`. 위험 항목은 맨 아래, 위에 1px `--separator`.

**지우는 동작 묶음(UI 개편 DC-52, ADR-0085)**: 항목에 `separated`를 주면(또는 `danger`) 그 항목들은 메뉴 끝으로 모이고 첫 항목 앞에 구분선 `hr.menu-separator` 하나가 선다. 작업 행 메뉴는 보기 → 복사 → 구분선 → 지우는 동작 순서이고 항목에 아이콘이 없다. 색은 [처음부터 다시 받기]만 `danger`, [목록에서 지우기]는 neutral이다. 패널은 트리거 오른쪽 끝에 맞추되, 왼쪽 변이 창 밖으로 나가면 창 가장자리 8px 안으로 민다(오른쪽 여백 8px을 넘지 않는 만큼, 아주 크게 320).

**API**
```ts
interface MenuItem { id: string; label: string; icon?: IconName; tone?: 'neutral' | 'danger'; disabled?: boolean; onclick: () => void;
  checked?: boolean; group?: string; avatar?: string; }
type MenuProps = { label: string; items: MenuItem[]; size?: 'sm' | 'md'; el?: HTMLButtonElement | null;
  onopen?: () => void; }   // 열릴 때 한 번(채널 메뉴가 맡은 채널을 다시 묻는다)
  & { trigger?: 'icon'; icon?: 'ellipsis' | 'settings' };
```

**고르는 메뉴(ADR-0805)**: `checked`를 준 항목은 `menuitemradio`이고 고른 것의 줄 끝에 체크가 선다. `group`은 묶음의 이름(읽는 말)이다: 이어진 같은 이름의 항목이 그 이름의 `role="group"`으로 묶이고, 고르는 묶음이 있으면 폭이 270, 묶음이 길면 그 안(290)에서만 스크롤된다. 글자 트리거와 항목은 `avatar`(채널 ID, §2.42)를 앞에 둘 수 있다. 채널 바꾸기에 쓴다.

**매트릭스(항목)**

| rest | hover | pressed | focus-visible | `aria-disabled="true"` | tone danger |
|---|---|---|---|---|---|
| 면 투명, 글자 `--fg`, 아이콘 `--fg-muted` | `--surface-2` | `--surface-pressed` | 전역 outline + `--surface-2`(패딩 6 = 링 2 + offset 2 + 여유 2라 이웃을 덮지 않는다, `A-PRIM-M1`) | 글자·아이콘 `--fg-disabled`, 포커스 가능, 실행 안 함(`A-PRIM-X4`: `disabled` 속성 금지) | 글자 `--danger-ink`, hover `--surface-2`, pressed `--danger-soft` |

**치수**: 항목 높이 `--control-h` 28, 패딩 `0 var(--space-12)`, gap `--space-8`, 반경 `--radius-control`(오버레이 12 − 패딩 6 = 6 동심). 패널은 트리거 아래 `--space-4` 띄워 오른쪽 정렬, 창 밖으로 나가면 위로 뒤집는다(JS 측정, M3). 등장 `opacity` + `translateY(var(--space-4)→0)` `--motion-base var(--ease-out)`, 퇴장 없음(즉시). `z-index: var(--z-menu)`(주인 1개).

**접근성**: APG 메뉴 버튼. Enter·Space·↓ 열고 첫 항목, ↑ 열고 마지막, Home/End, Esc 닫고 트리거로 복귀, Tab은 닫고 자연 이동, 바깥 클릭 닫기. 열린 동안 트리거 `aria-expanded="true"`(IconButton 매트릭스가 그린다). 항목이 1개뿐인 메뉴는 만들지 않고 글자 버튼으로 둔다(`A-VIS-33`, 리뷰 `R1`). [⋯] 메뉴의 "제목 전체 보기"는 행 아래 인라인 펼침이다(`patterns.md` §14.3).

### 2.10 Dialog

**해부**: `.scrim`(fixed, `--scrim`, `--z-dialog`, `display: grid; place-items: center`) 안에 `<div role="alertdialog" aria-modal="true" aria-labelledby="(제목 h2)" aria-describedby="(본문 첫 블록)" tabindex="-1" data-focus-container>`(UI 개편 DC-67 67.4, ADR-0093). 안은 `<h2>` 제목 → 본문(스크롤 영역) → 버튼 줄 `.actions`. 네이티브 `<dialog>`는 **[잠정]** 쓰지 않는다: `::backdrop`이 루트의 커스텀 프로퍼티(`--scrim`)를 상속하는지 Safari 16.4에서 확인하지 못했다. 확인 방법: WebKitGTK 2.40·macOS 13.3 실기에서 `dialog::backdrop { background: var(--scrim) }` 렌더 확인 뒤 ADR. 그때까지 열린 동안 형제 요소에 `inert`를 건다(`A-PRIM-D1`, foundations §11 하한 안). `<form method="dialog">`도 쓰지 않는다(암묵 제출은 텍스트 입력에서만 생기고 어느 버튼이 기본 버튼인지 DOM 순서에 끌려간다).

**API**
```ts
interface DialogAction { id: string; label: string; onclick: () => void; }
type DialogProps = {
  open: boolean; title: string;
  primary: DialogAction;                                  // 오른쪽 끝 · 채움 · Enter · 기본 포커스 · 안전한 쪽(아무것도 바꾸지 않는 결과)
  secondary?: DialogAction & { tone?: 'neutral' | 'danger' };   // 왼쪽 · 실행 쪽. danger면 버튼 줄 왼쪽 끝(뒤따르는 primary의 margin-inline-start: auto), neutral이면 primary 옆
  onclose: () => void;                                    // Esc·[×] 없음·바깥 닫기 없음. 어떤 action도 부르지 않고 닫기만 한다. 결과는 primary와 같다
  opener?: 'user' | 'app';                                // 연 쪽(DIALOG_OPENER). app이면 첫 포커스 링을 표식으로 강제한다(접근성 문단)
  describe?: 1 | 2;                                       // aria-describedby로 이을 본문 첫 블록 수(기본 1 = 첫 문단, D7은 2 = 이름 블록 + 문단; ADR-0093)
  children?: Snippet;                                     // 본문. 첫 블록(들)은 질문·결과 문장 문단이고 목록·확인란·펼침·링크를 품지 않는다. 본문 없는 확인 대화상자는 만들지 않는다
};
```
버튼 순서는 컴포넌트가 정한다: `[secondary] [primary]`. 호출부가 바꿀 수 없다. 버튼은 최대 2개다(HIG 최대 3이지만 10종 모두 2개, `E-APPLE-22`). 3개가 필요한 대화상자는 새 패턴이라 ADR이다.

**대기열**: 모달 둘이 겹치지 않게 한 번에 하나만 연다(DC-73). `ui/dialogQueue.svelte.ts`가 갖고, 처음 안내 카드(ModalWindow `card`, §2.46)도 같은 줄에 선다. 카드가 떠 있을 때 대화상자가 오면 카드가 자리를 내주고, 기다리는 것 가운데서는 대화상자가 먼저다.

**규칙(README D36, 사용자 결정 3)**: 오른쪽 끝 = 안전 = 채움 = Enter = 기본 포커스. **안전 = 그 대화상자를 연 뒤 아무것도 하지 않은 것과 같은 결과**다(현 상태 유지). 실행 쪽은 왼쪽이고, 되돌릴 수 없고 무언가를 지우면 `tone=danger`(빨간 글자 테두리, 왼쪽 끝으로 띄워 오클릭을 줄인다), 그 밖(되돌릴 수 있거나, 되돌릴 수 없어도 지우지 않으면, ADR-0031)은 `neutral`(회색 테두리, 채움 옆). 대화상자 10종의 제목·라벨은 `content.md` §5.3 표가 소유한다(예: [취소하고 지우기] … [계속 받기], [업데이트하고 다시 시작] [나중에], [가져오기] [나중에], [로그아웃] [로그인 유지]). HIG "취소 leading"과 어긋나는 유일한 경우(취소 확인)는 안전한 쪽이 곧 취소라 trailing에 둔다(ADR-0005). 근거: `E-APPLE-22`(기본 trailing), `G-INTER-CF4`(NN/g 위험한 쪽을 기본으로 두지 않는다; 면 대신 글자로 뒤집음), `A-VIS-05`·`A-VIS-06`, `A-FEAT-J1`. 강제: `frontend`(Dialog 테스트: `inert` 아닌 층에 `.btn-primary` 1개·DOM 마지막·열리면 `document.activeElement === primary`·Enter(포커스가 primary일 때) → primary·Esc → `onclose`만·포커스가 버튼이 아닐 때 Enter는 아무것도 실행하지 않음·`secondary`가 `tone=danger`면 뒤따르는 primary가 `margin-inline-start: auto`·10종 표(`content.md` §5.3)의 오른쪽 키가 각 호출부의 `primary`와 같음), 리뷰 `R6`.

**매트릭스**: 버튼은 §2.1. 상자: 면 `--raised`, `--shadow-dialog`(다크는 안쪽 1px 흰 선 포함), 반경 `--radius-overlay`. 제목 `--text-title`/`--leading-title` 600 `--fg`, 본문 `--leading-read` `--fg`. 등장: scrim `opacity 0→1` + 상자 `scale(.98)→1` `--motion-slow var(--ease-out)`; 퇴장 `--motion-base var(--ease-in)`; reduce는 토큰이 1ms로 줄인다(foundations §7.1).

**치수**: 폭 `--dialog-w` 440, `max-width: calc(100% - 2 * var(--edge))`, `max-height: calc(100% - 2 * var(--edge))`(넘치면 본문만 스크롤, 제목·버튼 줄은 고정 — Windows 텍스트 225%의 CSS 231px 높이에서도 버튼이 보인다), 패딩 `--space-20`, 제목→본문 `--space-12`, 본문→버튼 `--space-20`, 버튼 gap `--gap-sibling`, 버튼 줄 `justify-content: flex-end; flex-wrap: wrap`(x-large에서 두 버튼이 한 줄에 안 들어가면 다음 줄, 라벨 안 줄바꿈은 없음). **감길 때 모양**: 두 버튼은 함께 같은 끝 열에 쌓인다 — 윗줄 끝에 secondary, 아랫줄 오른쪽 끝에 primary(안전이 오른쪽 끝을 지킨다). danger를 떼는 auto 여백을 danger의 끝 쪽이 아니라 primary의 시작 쪽에 두는 까닭이다: 끝 쪽 auto면 danger가 윗줄 왼쪽에 남고 primary는 아랫줄 오른쪽이라 계단이 된다(검증 v3 visual2-1, 카드 바닥 줄 `.footer-actions`와 같은 원리, app.md 구현 중 변경 801·901). 제목 안 외부 문자열은 `clipGraphemes(NOTIFY_TITLE_MAX_GRAPHEMES)`로 자르고 원문은 본문 첫 줄에 둔다(`content.md` §13).

**접근성**: 열리면 **늘** `primary`에 프로그램 포커스. 첫 포커스 링은 연 쪽을 따른다(DC-09 09.4): 사람이 연 것(`opener="user"`, 기본)은 `:focus-visible` 휴리스틱에 맡겨 포인터로 열면 링이 안 보이고 키보드로 열면 보인다(`A-VIS-26`). 앱이 스스로 연 것(`opener="app"`: D1 창 닫기 요청, 뒤에 D9. D3 이전 설정은 대화상자가 아니다; ADR-0095)은 휴리스틱에 기대지 않고 첫 포커스 요소에 표식 `data-focus-ring`을 달아 링을 그리고(`app.css` `[data-focus-ring]:focus`, 포커스가 떠나면 뗀다), 어휘는 `vocab.ts` `DIALOG_OPENER`. Tab 가둠(`focus.ts` 하나), 닫으면 연 요소로 복귀, scrim 클릭으로 닫지 않는다(brief §6.7-2, `A-DRIFT-K15`), 모달 둘 겹침 금지(런타임 assert + `frontend`, 뒤에 온 요청은 대기열). Esc keydown은 `isComposing || keyCode === 229`면 무시(`G-IME-R4`). `aria-labelledby` 제목, `aria-describedby`는 본문이 있을 때만.

**모달 층(D67, RE-3)**: body 직속 이동·나머지 inert·연 요소로 포커스 복귀는 공용 `ui/modalLayer.ts`가 한다(구간 편집 화면 §2.33 Sheet도 같은 것을 쓴다). 열린 층의 스택을 갖고 층이 붙거나 떨어질 때마다 "맨 위 층 말고 body의 모든 자식은 inert"를 처음부터 다시 계산하므로 층이 생긴 역순으로 닫히지 않아도 앱이 inert로 남지 않는다(층이 붙기 전부터 있던 inert는 기억해 되돌린다). 길게 누른 Esc(`e.repeat`)는 `preventDefault`·`stopPropagation`만 하고 닫지 않는다(한 층만 닫는다, RE16).

Worker: 없다. 되돌릴 수 없는 동작은 확인 페이지(README D54, web.md §7.3: 왼쪽 빨간 글자 폼 버튼, 오른쪽 링크. 웹에는 Enter 기본 버튼이 없어 채움이 없다).
### 2.11 ConfirmDialog

Dialog + `body: string`(해요체 1~2문장, 마침표 있음, `<p>` 하나로 그려 설명이 이 문단을 가리킨다). 제목은 질문 한 문장이다. 길이 상한이 없는 대상 이름(작업 제목·파일 이름)은 제목에 넣지 않고 `target`으로 받아 본문 첫 블록(자르지 않고 `overflow-wrap: anywhere`로 감김, 아래 문단과 `--space-8`)에 두며 설명은 이 두 블록이다(D2·D8 "받기를 취소할까요?" + 작업 제목, D7은 ConfirmDialog가 아니라 Dialog `describe=2`; UI 개편 DC-70·ADR-0094), 버튼은 결과 동사다(`G-INTER-CF2`·`G-INTER-CF3`, README D46). 되돌릴 수 있는 동작에는 쓰지 않고 즉시 실행 + 토스트 [되돌리기]로 처리한다(`patterns.md` §4 판단표: 완료 항목 지우기·설정·대기 취소는 확인 없음; `.part`가 있는 취소·덮어쓰기·창 닫기·업데이트 재시작·로그아웃·이전 설정 가져오기는 대화상자). 강제: `design-copy` DC5(제목 끝 `?`, 버튼 라벨에 "예/아니오/확인" 금지), `R6`.

```ts
type ConfirmDialogProps = Omit<DialogProps, 'children' | 'describe'> & {
  body: string;
  target?: string; // 대상 이름(길이 상한 없음). 있으면 본문 첫 블록, describe 2
};
```

### 2.12 Notice

9갈래 알림의 단일 프리미티브다.

**해부**: `[아이콘][제목?][본문][동작 버튼들?][닫기?]`. **모든 Notice에 아이콘이 있고 tone이 정한다**(DC-16, ADR-0056): `info` → `info` `--fg-muted`, `success` → `circle-check` `--fg-muted`(성공색 없음, D10), `warning` → `triangle-alert` `--warning-ink`, `danger` → `circle-x` `--danger-ink`(경고와 모양이 다르다, `A-PRIM-A2`). 예외는 클립보드 제안 하나(`tone="info"` + `glyph="clipboard-paste"`, `glyph`는 info에만 받는다). 아이콘 색·면 쌍은 두 테마 모두 3:1 이상이다(`design-tokens` `NOTICE_ICON_PAIRS`, foundations §2.4). 제목·본문 글자는 **늘 `--fg`**(제목만 600). 톤 색은 아이콘과 면에만 있다(A3·`A-FEAT-C8` 해소). **세로 정렬**: 줄은 위 정렬(`align-items: flex-start`)이고, 동작 줄이 글과 같은 줄에 있는 banner·inline(Notice가 재서 `data-actions-inline`을 단다. 동작 줄이 아래로 감기면 달지 않는다)은 아이콘과 글 열을 `(--control-h-sm − --leading-read) / 2`만큼 내려 첫 글줄·아이콘 가운데가 같은 줄 단추 가운데와 같다(한 줄이면 상자 높이 그대로, 여러 줄이면 첫 줄 기준. 검증 v3 visual1b-O1, app.md 구현 중 변경 906).

**API**
```ts
interface NoticeAction {
  id: string; label: string; onclick: () => void; loading?: boolean;
  copied?: boolean;                                   // 복사 단추: true면 라벨이 action.copied로 바뀐다(폭 유지, DC-16)
  status?: { tone: 'warning' | 'danger'; text: string } | null;   // 있으면 단추 다음 형제로 빈 role=status 결과 자리를 늘 둔다(DC-35 재확인)
}
type NoticeProps = {
  variant?: 'inline' | 'banner' | 'row' | 'toast';   // 기본 inline
  tone?: 'info' | 'success' | 'warning' | 'danger';   // 기본 info. neutral·icon prop은 없다(ADR-0056)
  glyph?: 'folder';                                   // tone=info일 때만(타입). 폴더에서 찾기 제안 하나(ADR-0809)
  title?: string;                                     // 있으면 600 한 줄. 한 문장 안내는 title 없이 children만(C4)
  children: Snippet;                                  // 본문
  actions?: NoticeAction[];                           // ≤ 3, 전부 Button secondary sm(C6·C7 통일)
  onclose?: () => void;                               // inline·banner·toast(타입). 있으면 IconButton x sm. row에는 없다
  help?: { label: string; onclick: () => void };      // 오류 L2 도움말 링크(§2.14). 동작 줄 뒤 자기 줄(.notice-help), 라이브 영역 밖. row에는 없다(타입)
  details?: Snippet;                                  // 접는 보충 줄(D69). 동작 줄 뒤·help 앞의 자기 줄(.notice-details), 라이브 영역 밖. row에는 없다(타입)
  live?: 'region' | 'announcer';                      // NOTICE_LIVE. 기본 region. announcer면 inline 글자 요소에 role이 없다(예외 하나: 홈의 예전 설정 알림, ADR-0095)
};
```

**variant별 해부**

| variant | 면·테두리 | 아이콘 | 글자 행간 | 패딩 | 쓰는 곳 |
|---|---|---|---|---|---|
| `inline` | tone 면(`info`·`success` `--surface-2`, `warning` `--warning-soft`, `danger` `--danger-soft`), 반경 `--radius-control` | `--icon-md` 20 | `--leading-read` 20(아이콘 20과 첫 줄이 보정 없이 맞는다, `A-PRIM-A7`의 마법 숫자 제거) | `var(--space-8) var(--space-12)`(이 값이 원천. patterns·web은 가리키기만) | 카드 안 안내(충돌·"받다 만 파일"·내 영상 아님), 설정 절 경고, 불러오기 실패, 클립보드 제안([×] 있음) |
| `banner` | inline과 같다. 본문 열 안, h1 앞 한 장 | 20 | 20 | 같음 + 닫기 24 | 중단 안내·저장 실패·새 버전(notes가 있으면 `details`에 `Disclosure inline` "이번 버전에서 바뀐 점", D69)·서비스 공지(README D37·D41), Worker flash |
| `row` | 면 없음, 패딩 0 | `--icon-sm` 16 | `--leading-body` 16 | 0 | 작업 행의 오류·막힘 줄, 입력칸 아래 오류 한 줄 |
| `toast` | `--raised`, `--shadow-toast`, 반경 `--radius-overlay` | 20 | 20 | `var(--space-8) var(--space-8) var(--space-8) var(--space-16)`(닫기 쪽 8) | Toast가 쓴다(§2.13) |

내부 gap `--space-8`, 동작 버튼은 전부 `Button secondary sm`이고 글자 뒤 같은 flex 줄에서 `flex: none`으로 오른쪽, 좁으면 `flex-wrap`으로 아래 줄(규칙 하나, `A-FEAT-C6`의 4종 → 1종). "좁으면"의 기준은 **최소 본문 폭**이다: 동작 버튼이 있는 Notice의 본문 열은 `min-width: min(calc(100% - var(--icon-md) - var(--space-8)), calc(12 * var(--text-body)))`(약 12글자, 글자 크기를 따라 커지고 아이콘과 한 줄에 남도록 열 폭에서 아이콘·gap을 뺀 값을 넘지 않는다)라서, 본문이 이보다 좁아지기 전에 버튼이 아래 줄로 간다(320폭·아주 크게 글자에서 본문이 한 글자씩 쪼개지지 않는다, app.md 구현 중 변경 81 (하) ⑤). 원천은 `design/ui.css`의 `.notice:has(> .notice-actions) > .notice-text`이고 앱·Worker 생성물이 따른다. `row`에는 `actions`·`onclose`가 없다(행의 동작 열이 맡는다). 동작 결과 자리(`status`)에 글이 생기면 동작 줄 전체가 본문 아래 자기 줄로 내려가 본문 열(아이콘 + gap 뒤)에 맞춘다(`.notice-actions:has(> .notice-action-status:not(:empty))`): 본문 옆에 두면 결과 글 폭만큼 본문 열이 좁아져 몇 글자씩 꺾인다(app.md 구현 중 변경 154).

**role**: 앱에서는 `inline`만 라이브 영역이다(예외 하나: 홈의 예전 설정 가져오기 알림은 `live="announcer"`로 글자 요소에 role이 없고 나타날 때 상주 LiveAnnouncer가 제목만 한 번 읽는다, UI 개편 DC-71·ADR-0095): `danger` → `role="alert"`, 그 밖 → `role="status"`(`E-KO-22`, brief §6.9-4, `A-FEAT-C2` ConflictNotice warn alert 위반 해소). 앱의 `toast`·`banner`는 role이 없는 시각 요소이고 낭독은 상주 LiveAnnouncer(polite + 오류용 assertive)가 한다(D70, ADR-0033). Worker 페이지(정적 HTML, 라이브 루트 없음)의 `banner`·flash는 지금처럼 안쪽 글자 요소에 role을 둔다. `row`에는 role이 없다: 작업 행의 실패 줄은 앱 시작 때 수십 개가 한꺼번에 그려질 수 있고 새 실패는 라이브 루트 하나가 알린다(`patterns.md` §1.5). `banner`는 `<section aria-labelledby={titleId}>`로 감싼다(Worker 배너는 role을 **안쪽 글자 요소**에 둔다, GOV.UK 배너·JAWS). role이 있을 때 `aria-atomic="true"`. 강제: `frontend`(tone×variant→role 테스트: 앱은 inline만 role, toast·banner·row 없음), `design-lint` DS1(`role="alert"` 리터럴은 `Notice.svelte`에만).

**tone 사용 기준**(DC-16 R16-3, ADR-0056, `A-FEAT-C3`): 이미 일어난 오류 = `danger`, 막힘·지우는 조건 = `warning`, 잃는 것도 막히는 것도 없음 = `info`, 사용자가 시킨 일의 완료 = `success`. **키 하나에 톤 하나**(같은 제목 키는 어디서나 같은 톤: 불러오기 `duplicateOutput`은 카드 충돌과 같은 `warning`). "확인하지 못함"은 `warning`, "내 영상이 아님"은 `danger`. 작업 행의 보통 상태 줄은 Notice가 아니라 글자다.

**해결 수단**(DC-35 35-R1, ADR-0057): `warning`·`danger` inline에는 그 자리에서 푸는 수단(단추 또는 L2 링크)이 하나 이상 있다. `errorCopy().actions`에서 `close`만 빼고 모두 그리고, 불러오기 오류의 닫기는 ✕ 하나(Esc와 같은 결과)이며 카드 안 Notice에는 닫기가 없다. 예외 셋은 `copy/errors.ts` `NO_ACTION_EXCEPTIONS`(① 입력칸 검증 오류 ② 앱 안에서 풀 길이가 없는 막힘: 지금은 없다. `delegatedLive`·`encrypted`는 도움말 주제 `delegated-live`·`encrypted`의 L2 링크가 생겨 빠졌다, #344 ③ 바로 옆 같은 단추). 동작 결과(재확인 실패)는 누른 단추의 다음 형제 `role=status` 자리에 톤 아이콘과 함께 쓴다. 서비스 공지 block은 `warning`(사용자 잘못도 손실도 아니다, README D10). 강제: 리뷰 `R7`.

- Do: `<Notice tone="warning">같은 이름의 파일이 이미 있어요</Notice>` / Don't: `<Notice tone="warning" title="같은 이름의 파일이 이미 있어요" />`(한 문장을 600 제목으로, C4).

Worker: `<div class="notice tone-warning" role="status"><svg class="icon icon-md">…</svg><p>…</p></div>`. flash 메시지는 `banner`.

### 2.13 Toast

**해부**: Notice `variant="toast"` 하나를 Toaster가 본문 열 하단에 띄운다. **최대 3장이 쌓여 보이고(새 것 아래, 장 사이 `--space-16`, 정보 톤 ≤ 1) 넘치면 FIFO 대기열**(ADR-0075). 정보 토스트는 새 정보 토스트에만 대체된다. 보이는 장 수는 높이 예산 B로 정하고, 밀려난 장은 보류됐다가 id 순서 자리로 돌아온다. [✕]는 첫 줄 끝, 동작 줄은 좁을 때만 아래 줄(`toastFit.ts`). 토스트 안 Esc는 그 토스트만 닫는다.

**API**
```ts
interface ToastItem { id: string; kind: 'danger' | 'info' | 'success'; message: string; action?: NoticeAction; sticky?: boolean; undo?: boolean; }   // kind가 곧 Notice tone(copied 없음, ADR-0056)
type ToastProps = { item: ToastItem; onclose: () => void; };
```
지속: `danger`이거나 `action`이 있으면 닫을 때까지(입력 방식과 상관없이, ADR-0076). 그 밖과 `timed` 동작 토스트(편집자 빼기)는 `TOAST_MS`(합친 `timed` 장은 몫마다: 몫마다 제 시간에 그 몫만 확정하고 글을 남은 수로 줄이며, 마지막 몫에서 장이 닫힌다, app.md 구현 중 변경 181 ⑥)(6초 [취향], foundations §14, ADR-0009), 묶음에 올려 두거나 포커스가 있는 동안 정지, 떠나면 처음부터 다시(`G-INTER-NT5`·`G-INTER-NT6`, Carbon). 같은 `merge` 키의 동작 토스트가 보이는 동안 또 오면 한 장으로 합친다. 지연 삭제의 확정이 비동기면 `onclose`가 그 Promise를 돌려주고, `clear()`는 그것들이 끝나면(실패 포함) 풀리는 Promise를 돌려준다(D1 [닫기]가 `QUIT_FLUSH_MS` 상한으로 기다린다). 어느 쪽이든 지연 삭제는 토스트가 닫힐 때(타이머·[×]·[되돌리기]·Mod+Z·비움) 확정된다(`patterns.md` §4, D70). 포커스를 가져가지 않는다. `action`의 동작은 다른 곳(행 버튼·메뉴)에서도 할 수 있어야 한다(`G-INTER-NT7`, 리뷰 `R7`). 되돌리기는 창 단축키 Mod+Z(가장 최근에 올린 되돌리기 토스트)가 다른 길이다. 토스트는 도착할 때 한 번 상주 영역으로 읽는다(대기열에 들어가도 도착 때, ADR-0075). 동작이 있으면 그 이름을 함께 읽는다(`a11y.noticeAction`·`a11y.noticeUndo`). 복사 확인은 토스트가 아니라 버튼 라벨 전환 "복사했어요"다(D37, ADR-0056: 토스트 kind `copied`를 없앴다. 라벨을 바꿀 단추가 없는 작업 행 메뉴 항목은 낭독만 한다). 메시지 안 외부 문자열은 `clipGraphemes`로 자른다(`content.md` §13).

**치수**: Toaster는 `position: fixed; bottom: var(--edge); left: 0; right: 0; z-index: var(--z-toast)`인 띠이고 그 안에 `.col`(PageContainer와 같은 클래스: `max-width: var(--content-max); margin: 0 auto; padding: 0 var(--edge)`)을 두어 토스트 폭이 **열 안쪽 폭**(`--content-max` − 2·`--edge`, 960 창에서 760, 720 창에서 680)이 된다(`A-VIS-32` 해소. `--content-max`의 사용처는 여전히 `.col`뿐이다, §2.18). `min-height: var(--row-h)`. 등장 `opacity 0→1` + `translateY(var(--space-8))→0` `--motion-base var(--ease-out)`, 퇴장 `opacity` `--motion-base var(--ease-in)`(foundations §7.1). 토스트가 떠 있는 동안 `.main`에 `padding-bottom`·`scroll-padding-bottom: calc(var(--row-h) + 2 * var(--edge))`를 더해 마지막 행의 버튼이 가려지지 않는다(WCAG 2.4.11, `E-KO-19`; 시각 가림도 함께 푼다).

Worker: 없다. 결과는 PRG 뒤 flash `banner`(web.md).
### 2.14 ErrorAlert

`errorCopy()` 결과 하나를 받아 L0~L2를 그린다. 6곳의 title/body/detail 복사본(`A-FEAT-C5`)이 이것 하나로 모인다.

**해부**: Notice `tone="danger"`(variant `inline` 또는 `row`) 안에 ① L0 제목(600) + 본문 + `actions`(≤ 3, 결과 동사. 본문이 "문제 보고용 정보를 복사해"를 말하면 [문제 보고용 정보 복사]가 **여기** 있다 — 본문이 시키는 버튼이 접힌 곳에 있으면 안 된다, C6) ② L1 Disclosure `variant="inline"` "자세히": `오류 코드: {code}` 줄, 원문 메시지(본문 글꼴 `--font-sans` + `tabular-nums` caption, 선택 가능 `<bdi>`, ADR-0057: 고정폭은 한글이 벌어진다) ③ L2 `helpId`가 있으면 ghost 링크 "도움말 보기: {주제}"(`G-HELP-E5`). 코드별 버튼은 `content.md` §15.2의 "버튼" 열이 원천이고 `frontend` 골든이 1:1로 비교한다.

**API**
```ts
type ErrorAlertProps = { error: ErrorCopy /* { title, body, actions: NoticeAction[], detail?: { code: string; raw?: string }, helpId?: string } */; variant?: 'inline' | 'row'; };
```
오류 코드·HTTP 번호는 제목·본문에 들어가지 않는다(`G-HELP-E3`, `design-copy` DC8). 원문은 `cleanDisplayText`를 거친다(brief §6.11). 위치는 그 오류를 일으킨 컨트롤 바로 아래다(`A-FEAT-F5`, 리뷰 `R7`). 강제: `frontend`(ErrorAlert 골든: `content.md` §15.2 버튼 열과 1:1), `design-lint`(`title/body/detail` 클래스를 ui 밖에서 선언 금지).

### 2.15 EmptyState

**해부**: 아이콘 없음(32 아이콘은 없다. HIG writing "빈 화면엔 다음 행동", `foundations.md §9`). 제목 + 본문 + 단계 `<ol>` + 동작 버튼 하나(선택). 가운데 정렬. `<ol>`의 번호는 `::marker` 대신 `counter`로 그린 원형 배지(지름 `--badge-h` 18, 면 `--surface-2`, 글자 `--text-caption` 600 `--fg`) **[취향]**이고 항목은 가로 나열(좁은 레이아웃에서 세로). 첫 실행(`steps` 있음)과 목록을 비운 뒤(`steps` 없음, 본문 한 줄 `list.cleared`)는 다른 문구다(`patterns.md` §2.4).

**API**
```ts
type EmptyStateProps = {
  variant?: 'inline' | 'panel';  // page는 UI 개편 DC-23 23-1에서 지웠다(ADR-0084)
  title?: string;                 // inline에는 없다(타입)
  heading?: 'h2' | 'h3';         // panel 제목 요소(기본 h2). 홈 목록은 목록 제목(h2) 아래라 h3
  children?: Snippet;             // 본문 한두 문장. 없으면 <p>를 두지 않는다(범위 줄을 모를 때)
  steps?: string[];               // 번호는 <ol>이 붙인다. 문자열에 ① ② 금지(design-copy)
  action?: NoticeAction;          // Button secondary md. primary 금지(채움은 창에 하나)
  control?: Snippet;              // action 대신 그 자리에 직접 그리는 단추. 누른 뒤 글과 막힘이 바뀌는 단추에만(내 파일의 [폴더에서 찾기…])
};
```

| variant | 제목 | 본문 | 패딩 | 쓰는 곳 |
|---|---|---|---|---|
| `inline` | — | `--text-body` `--fg-muted` 한 줄(12px 단독 금지, brief §6.4-3; `fg-faint` 힌트 결함 `A-FEAT-S2`) | `var(--space-6) 0` | 최근 목록 비었을 때 |
| `panel` | `--text-display`/`--leading-display` 굵기 600 `--fg` | `--leading-read` `--fg-muted` | `var(--space-32) var(--edge)` | 그룹 상자 안(다운로드 목록 비었을 때, 3단계 안내 judgment §2.3-3) |

높이는 내용대로다. "남는 높이를 다 쓰되 최소 160"(`A-FEAT-S1`·`A-FEAT-F4`)은 부모 flex가 정하고 EmptyState는 모른다. 스켈레톤과 동시에 보이지 않는다(brief §6.9-5, `frontend`). 제목 요소는 `heading`(기본 `<h2>`, `<p>`·`<h2>` 혼용 E5 해소), 클래스 `.empty-title`.

**3단계 배치(UI 개편 DC-23 23-3)**: 단계 `<ol>`은 한 줄에 다 들어가면 가로(`data-layout="row"`, 줄바꿈 없음), 아니면 세로 한 열(`data-layout="column"`, 폭은 내용·가운데)이다. 컴포넌트가 폭·글꼴 준비·항목 크기 변화를 재어 정한다. 항목 안 글은 시작 정렬이고 번호 동그라미는 줄지 않는다(`flex: none`, DF-M01).

### 2.16 Surface

**해부**: 만질 수 있는 흰 면 하나. `--surface` + 1px `--separator` + `--radius-group`(시스템 설정의 그룹 상자, README D19·foundations §6.3). 8곳의 테두리+면 박스(`A-FEAT-D1`)가 이것이다.

**API**
```ts
type SurfaceProps = HTMLAttributes<HTMLElement> & {
  variant?: 'group' | 'card';     // group: 패딩 0, 자식 행이 패딩·구분선을 가진다 / card: 패딩 --space-16
  header?: Snippet; footer?: Snippet;   // card만. 아래·위 1px --separator
  children: Snippet;
};
```
header 패딩 `var(--space-8) var(--space-8) var(--space-8) var(--space-16)`(오른쪽 닫기 IconButton 자리), footer 패딩 `var(--space-12) var(--space-16)` 버튼 오른쪽 정렬 gap `--gap-sibling`. group 안 행 사이는 `.row + .row { border-top: 1px solid var(--separator) }`. 그림자 없음(떠 있지 않다). 스켈레톤 카드는 같은 Surface 안에 Skeleton을 놓아 높이가 결과와 같다(`A-VIS-19`, `patterns.md`).

forced-colors: `1px solid CanvasText`.

### 2.17 SettingsRow

**해부**: Surface `group` 안의 한 행. `[라벨 + 도움말] [현재 값?] [컨트롤]`.

**API**
```ts
type SettingsRowProps = {
  label: string; help?: string; value?: string;     // value: 읽기만 하는 현재 값(경로·버전)
  control?: Snippet<[{ labelId: string; helpId?: string }]>;   // Switch·Select·Button이 labelledby·describedby를 받는다
};
```

**치수·색**: `min-height: var(--row-h)` 36, 패딩 `var(--space-6) var(--space-12)`, gap `--gap-sibling`, 라벨 `--fg` body, 도움말 `--text-caption`/`--leading-caption` `--fg-muted` 라벨 아래 `--space-4`, 값 `--fg-muted` body(`.ellipsis`, 경로는 가운데 말줄임 JS), 컨트롤 `flex: none`. **라벨 = `--fg`, 값·도움말 = `--fg-muted`**로 고정한다(`A-FEAT-E2` 역할 반전 해소. 카드 폼 FieldRow §2.26도 같다). 좁은 폭: 라벨 `flex: 1 1 50%`(최소 폭 `min(100%, 본문 글자 × 8)`: 아주 크게 + 좁은 창에서 글 칸이 한 어절보다 좁아지지 않게 컨트롤을 아래 줄로 보낸다, app.md 구현 중 변경 197), 컨트롤 `flex: none`, `flex-wrap: wrap`으로 자연 줄바꿈한다. 라벨은 왼쪽, 컨트롤은 오른쪽 끝이고 감기면 컨트롤이 라벨 왼쪽 변에서 시작한다(UI 개편 DC-21 21-2, app.md 구현 중 변경 150 ⑥). 폭 미디어 쿼리를 컴포넌트가 갖지 않는다(`design-lint`, foundations §8).

**쌓은 행**(`<SettingsRow class="row-stack">`, app.md 구현 중 변경 97): 컨트롤이 긴 값을 치는 입력칸이면 컨트롤을 `flex: 1 1 100%`로 라벨·도움말 아래 전체 폭에 놓고 버튼은 그 아래로 줄바꿈한다. 입력칸은 TextField 하나가 테두리를 갖고 감싸는 칸에 전역 `.field` 클래스를 쓰지 않는다(겹 테두리). 지금 쓰는 곳은 파일 이름 규칙 행뿐이다.

**입력칸 줄**(`.field-line` > `.field-line-input` + `.field-line-actions`, UI 개편 DC-76 76-2, ADR-0096): 쌓은 행의 컨트롤 칸 안에서 입력칸이 남는 폭(기준 본문 글자 × 15, `min-width: 0`)을 채우고 단추 묶음(sm)은 같은 줄 끝에 선다. sm 단추(`--control-h-sm`) ≤ 입력칸(`--control-h`)이라 단추 유무에 따른 줄 높이 차가 없고 단추 윗변 − 칸 윗변 ≤ 4px다. 폭이 모자라면 묶음이 다음 줄 시작선(칸 왼쪽 변 ±1px)으로 감기고, 좁은 레이아웃(폭 < 600·아주 크게, `layout.css` 두 블록)에서는 늘 다음 줄이다. 불러오는 동안은 기본값인지 몰라 자리 표시가 단추 줄을 잡지 않는다: 좁은 레이아웃에서 기본값이 아닌 규칙을 불러와 한 줄 느는 것은 하네스 `layout/load-shift`의 명시 예외다(`app/e2e-verify/rules.ts`의 load-shift 예외 목록). 하네스 `settings/template-line`이 본다.

**두 단 위계**(UI 개편 DC-78 ②, ADR-0096): 설정 그룹 안 머리 행은 `class="row row-head"`(라벨 `--weight-strong`), 그 아래 묶인 행들은 `<div class="row-list" role="list" aria-labelledby="<머리 라벨 id>">` 안의 `role="listitem"` 행(라벨 `--weight-regular`)이다. 그룹 바로 아래 펼침 행(`.disclosure-row`) 머리 라벨도 첫 단이다. 들여쓰지 않는다. 목록 안 행 사이 구분선은 `.surface-group > .row-list > .row`가 긋는다. 하네스 `settings/tier`가 본다.

Worker 관리 페이지도 같은 클래스(`.row`·`.row-label`·`.row-help`·`.row-value`·`.row-control`).

### 2.18 PageContainer

**해부**: 본문 열 하나. `max-width: var(--content-max)`(reading은 `--reading-max`), `margin: 0 auto`, 패딩 `var(--space-16) var(--edge) var(--space-32)`. 툴바 안쪽·배너·토스트·대화상자가 같은 열 기준이다(README D24, `A-FEAT-A1`~`A-FEAT-A6`).

```ts
type PageContainerProps = { variant?: 'content' | 'reading'; children: Snippet; };
```
`reading`은 Worker 읽기 페이지(랜딩·help·privacy·licenses)만. 폭 토큰은 이 둘과 `--dialog-w`(대화상자·로그인 패널)뿐이고 설정 640·토스트 360 같은 별도 폭은 없다(한 열, brief §3.1(3)). Toaster(§2.13)·툴바(§2.28)·Worker 사이트 헤더도 같은 `.col`을 쓴다. 강제: `design-tokens`(`--content-max`·`--reading-max` 사용처가 `.col`뿐), `design-gallery`(720·960 스냅, 정렬선 x).

### 2.19 Badge

**해부**: 글자 배지. `--surface-2` 면, **`--fg`** `--text-caption`/`--leading-caption` 600(12px 보조색 단독 정보 금지, foundations §3.2), `min-height: var(--badge-h)` 18(flex 가운데, 큰 글자에서 늘어난다), 패딩 `0 var(--space-6)`, 반경 `--radius-badge`, `white-space: nowrap`. 색이 아니라 글자로 종류를 말한다(README D10, `A-VIS-31`). 작업 행에서는 제목 **뒤**에 놓여 제목 시작 x가 행마다 같다(`patterns.md` §3.2).

**종류 다섯(UI 개편 DC-20)**: 일반 VOD·클립·빠른 다시보기·생방송·19는 모두 같은 중립 면·같은 글자 서명이고 아이콘·색으로 가르지 않는다(종류는 글자가 말한다, D10). 성인 배지는 보이는 "19" + 접근 이름 `badge.adult.label`.

```ts
type BadgeProps = { kind: 'vod' | 'clip' | 'rewind' | 'adult' };
```
글자는 `kind`→copy deck(`content.md`: 일반 VOD / 클립 / 빠른 다시보기 / 19). `adult`는 보이는 글자 "19"에 `role="img" aria-label="{성인 인증 문구}"`를 붙인다(`title`만으로는 읽히지 않는다, `A-PRIM-BG2`). 나머지는 보이는 글자가 곧 이름이라 role 없음. `title` 설명은 두지 않는다(IN-2).

### 2.20 ProgressBar

**앱 전용**이다(Worker 페이지에는 진행 표시가 없다). **해부**: 트랙 `<div role="progressbar">` + 채움 `.fill`. 채움은 `width: calc(var(--p, 0) * 100%)`(UI 개편 DC-19, 트랙 테두리 안 폭 기준. 전에는 `scaleX`), `--p`는 컴포넌트가 Svelte `style:--p={value / 100}` **디렉티브**(CSSOM 설정, CSP `style-src 'self'`에 걸리지 않는다. 속성 문자열 `style="--p: …"`는 CSP가 막으므로 쓰지 않는다)로 쓰는 **허용된 컴포넌트 커스텀 프로퍼티**(foundations 머리글, `design-lint` DL7·DS2. 구간 막대 §2.30도 같은 이름·방식으로 쓴다, ADR-0028). 막대는 `--surface` 위에만 놓는다(다크 `--bg` 위에서는 트랙 `--track`이 보이지 않는다, foundations §2.3).

**API**
```ts
type ProgressBarProps = NameProps & {
  value: number | null;            // 0~100 정수(내림). null = 값 모름
  state?: 'active' | 'paused' | 'failed';   // 기본 active. waiting은 UI 개편 DC-19에서 지웠다(ADR-0083)
  valuetext?: string;              // 값 모름(null)일 때만 쓰는 상태 낱말. 확정 막대에는 달지 않는다
};
```

| state | 채움 | 비고 |
|---|---|---|
| `active` | `--accent` | 전환 `transform var(--progress-tween) linear`(이징 `linear`는 `ui.css` 글자 상수, foundations §7.1). 값이 **줄면** 전환 없이 즉시(`transition: none` 토글, README D23) |
| `paused` | `--border-strong`(track 위 3.22 / 4.53) | 일시정지(앱 종료로 멈춘 것도 같다) |
| `failed` | `--danger`(track 위 4.79 / 3.22) | 실패. 테두리·면을 더 붉히지 않는다(`A-VIS-20` 5겹 → 막대·아이콘·글자 3겹) |
| `value: null`(값 모름) | 트랙 전체에 상태 색 사선 줄무늬 `repeating-linear-gradient(-45deg, <상태 색> 0 var(--space-4), transparent var(--space-4) var(--space-8))`, 정지. active = `--accent`, paused = `--border-strong`, failed = `--danger` | 준비 중 등 값을 모를 때만. "정지가 기본"이라 이동 애니메이션은 없다(P5). 연결 대기·주소 재취득은 값을 알므로 확정 막대 `active`다(README D40을 UI 개편 DC-19 19-1이 대체, ADR-0083). 이 값이 원천이고 `patterns.md`는 가리키기만 |

**치수**: 바깥 높이 `--progress-h` 6 [취향](테두리 포함, `box-sizing: border-box`), 트랙 1px `--border-strong` 테두리(채움은 그 안 4, UI 개편 DC-19 19-2), 반경 `--radius-pill`, 트랙 `--track`, `overflow: hidden`, `flex: 1`. `prefers-contrast: more`: `border: 1px solid var(--fg)`(box-sizing으로 높이 유지, foundations §2.5). reduce: `--progress-tween` 1ms(토큰). 막대를 `display: none`으로 숨기지 않는다(`A-PRIM-P3`). forced-colors 매핑(실패 `CanvasText`, 일시정지 `GrayText` [잠정])은 foundations §2.7·§3.

**접근성**: `aria-valuemin="0" aria-valuemax="100" aria-valuenow={value}`(null이면 생략). `aria-valuetext`는 값 모름일 때만 상태 낱말(UI 개편 DC-19 19-4: 확정 막대는 `aria-valuenow` = 화면 퍼센트만 읽힌다). 이름 필수(`A-PRIM-P1` P0). 퍼센트 글자는 막대 바깥 `--pct-w` 칸이 `.num`으로 늘 보인다(C5, `patterns.md` §3.2).
### 2.21 Spinner

**해부**: `<svg aria-hidden="true">` 원 호(3/4) `stroke: currentColor; stroke-width: var(--icon-stroke)` + `vector-effect: non-scaling-stroke`, 회전 `var(--motion-spin) linear infinite`(유일한 `@keyframes`, foundations §7.1). reduce: `@media (prefers-reduced-motion: reduce) { .spinner { animation: none } }`로 회전을 멈추고 정지 호가 남는다(정보 유지, brief §6.6-4).

```ts
type SpinnerProps = { size?: 'sm' | 'md'; stopAfterMs?: number };   // 16 / 20
```
**저절로 시작한 회전은 5초 안에 멈춘다**(WCAG 2.2.2, UI 개편 DC-83 83-1·DC-84 ⑩, ADR-0073): 다른 내용과 함께 보이며 사용자가 시작하지 않은 회전(로그인 대기 제목 옆·확인 중)은 `stopAfterMs={SPINNER_STOP_MS}`(foundations §14)를 주고, 그 시간 뒤 `.spinner-still`(`animation: none`)로 회전만 끄며 3/4 호는 남는다. 다시 돌리려면 호출부가 `{#key}`로 새로 그린다(새 대기). 버튼 `loading` 안 스피너처럼 사용자가 누른 동작의 짧은 진행에는 주지 않는다. 강제: `frontend`(가짜 시계로 `SPINNER_STOP_MS` 뒤 `.spinner-still`·호 남음), `e2e-web`(`getAnimations()` 0).
Spinner는 **장식**이다. `role`·`label`이 없고 뜻은 옆 글자(`resolve.loading` "영상 정보를 불러오는 중")나 Button `loading`의 `aria-busy`가 전한다(`A-PRIM-SP1`: 글자 없는 `role=status`는 읽히지 않는다). 같은 사건에 스피너를 둘 두지 않는다(버튼 `loading` 안의 스피너가 있으면 옆 줄에는 글자만, `patterns.md` §14.2). 띄우는 시점은 `LOADER_DELAY_MS`·`LOADER_MIN_MS`(foundations §14, `patterns.md` §2.2)이고 컴포넌트는 모른다. 강제: `design-lint` DS1(Spinner에 `role`·`aria-label` 속성 0개), 리뷰 `R1`(Spinner 옆에 글자가 있는지), `frontend`(지연 훅 가짜 타이머).
### 2.22 Skeleton

**해부**: 결과와 같은 자리를 차지하는 회색 막대. **반짝임 없음**(정지 기본 P5, WCAG 2.2.2 자동 갱신 5초 예외 없음 `E-KO-24`). 면 `--surface-2`, `aria-hidden`.

```ts
type SkeletonProps = {
  variant: 'line' | 'title' | 'control' | 'row' | 'select' | 'switch'; width?: 'full' | 'half';
  ghost?: Snippet;     // 숨긴 실제 컨트롤로 폭·높이를 잡는다(select: 같은 선택지의 꺼진 Select, 라디오 줄: 꺼진 RadioGroup)
};
```

| variant | 높이 | 반경 |
|---|---|---|
| `line` | `--leading-body` 16 | `--radius-badge` |
| `title` | `--leading-title` 20 | `--radius-badge` |
| `control` | `--control-h` 28 | `--radius-control` |
| `row` | `--row-h` 36 | `--radius-control` |
| `select` | 숨긴 꺼진 Select(`ghost`, 같은 선택지)의 상자: 높이 `--control-h` 28, 폭 = 불러온 Select와 같은 가장 긴 선택지 폭·테두리 | `--radius-control` |
| `switch` | `--switch-h` 24 × `--switch-w` 54 | `--radius-pill` |

폭은 `100%`/`50%`(lint 허용 비율 둘). 숫자 높이·문자열 폭 prop(SK1)은 없다. **자리·높이 일치(UI 개편 DC-24 24-2, ADR-0053)**: 불러오는 중 자리는 불러온 컨트롤과 같은 칸·같은 높이다(Select 자리는 `select`, 스위치 자리는 `switch` + Windows는 상태 글자 칸까지, 라디오 줄은 `ghost`로 숨긴 꺼진 RadioGroup). `aria-busy="true"`는 불러오는 절의 Surface(값 칸 묶음)에만 걸고 절 제목(h2)은 밖에 둔다. 플랫폼을 아직 모르면 OS 전용 행은 자리도 그리지 않는다(24-3). **고대비**: 테두리 없는 `CanvasText` 채움(24-1, GrayText 테두리는 꺼진 컨트롤로 읽힌다). 로딩 규칙(첫 로드 스켈레톤·동작 대기 Spinner·배너 진행은 글, 1초 미만 표시 없음)은 `patterns.md`.

### 2.23 Kbd

**해부**: `<kbd>` `min-height: var(--badge-h)` 18, 패딩 `0 var(--space-4)`, `--text-caption` 12 / `--leading-caption` 16(11px 결함 K1 해소) 400, 면 `--surface-2`, 글자 `--fg-muted`, 반경 `--radius-badge`, `--font-sans`(⌘·↩ 기호). 단추 힌트는 늘 단추 밖 형제(`.kbd-hint`, `aria-hidden`)라 채움 면 위에 놓이지 않는다(DC-08 ③, ADR-0054). macOS 기호 ⌘·↩·⌥·⇧ 뒤에는 U+FE0E(텍스트 표현)를 붙여 컬러 글리프로 그려지지 않게 한다(`textGlyphs`). 도움말 본문의 Kbd는 그대로 읽힌다. 표기(⌘/Ctrl)는 `platform.md`.

### 2.24 Icon

**해부**: `<svg viewBox="0 0 24 24" aria-hidden="true">` + 벤더링 path(`icons.ts`, `{ set: 'lucide', name, version }`). `fill: none; stroke: currentColor; stroke-linecap: round; stroke-linejoin: round`, 모든 path에 `vector-effect: non-scaling-stroke` 속성, 굵기는 `ui.css`의 `.icon path { stroke-width: var(--icon-stroke) }`(화면 1.5px 고정 [잠정], foundations §9. SVG 속성 `stroke-width` 리터럴은 앱·Worker 모두 쓰지 않는다 — Worker `icon()`도 같은 CSS를 쓴다, `web.md` §4).

```ts
type IconProps = { name: IconName; size?: 'sm' | 'md' };   // 16 / 20. 32·12 없음
```
Icon은 늘 장식이다. `label` prop이 없고 뜻은 인접 글자가 전한다(상태 줄 "⊗ 저장 공간이 부족해요"). 은유는 `foundations.md §9.1` 표만 쓴다(같은 아이콘 ≠ 다른 동작). 광학 보정은 에셋 좌표 안이고 CSS `translate`는 금지. 강제: `design-icons` DI1~DI7(메타·허용 모양·`currentColor`·stroke CSS 고정·은유 유일성·앱·Worker 원천 동일), `design-gallery`(DPR1 번짐 측정), `design-lint` DS5(`<svg` 직접 사용 0개, `.svelte` 안은 `<Icon>`만).

### 2.25 AppMark(앱 마크 자리)

툴바 왼쪽 `[마크 20×20][이름 "VOD 클립 다운로더" 13/600]`의 마크 자리다(홈·로그인, 설정 화면은 [←] 자리). **UI 개편 DC-01(ADR-0065)**: 원천 `app/src-tauri/icons/icon-source.svg`(D5 파랑 `#0067DF` 판, 획 96/1024. 모양은 원천(설치기 브랜치) 그대로, 색만 D5. 모양 변경은 #297 범위 밖)를 `<img alt="" aria-hidden="true" class="mark">`로 그린다(`--icon-md` 20, 이름과 gap `--space-8`). 설정 › 정보 절 첫 행 머리에 64px(`.mark-about`) 한 번 더, 로그인 패널·대화상자에는 없다. 장식이라 툴바 접근 트리의 앱 이름은 한 번이다(하네스 `a11y/app-name`). 마크의 모티프(아래 화살표)는 UI 아이콘으로 쓰지 않는다(`foundations.md §9.1`, `A-VIS-23`). Worker 헤더도 같은 자리에 같은 마크 + 이름 + 배지 "비공식 도구"(Badge 모양, 반경 4, `web.md` §3.1). 강제: `design-icons`(`mark.ts` 하나, 앱·Worker 동일 해시), `R2`.

### 2.26 FieldRow

**해부**: 영상 카드의 "라벨 · 값/컨트롤 · 동작" 행. 라벨이 모든 폭에서 **컨트롤 위**에 있고(UI 개편 DC-21 21-1, ADR-0051, `--label-w` 라벨 열 폐지) 그 아래 `[값 또는 컨트롤 1fr] [동작]?`의 grid다. SettingsRow(§2.17)와 다른 점은 라벨이 위라는 것뿐이고 색 규칙은 같다(라벨 `--fg` body, 값 `--fg-muted` body, 도움말 caption `--fg-muted`).

```ts
type FieldRowProps = { label: string; help?: string | readonly string[]; value?: string; control?: Snippet<[{ labelId: string; helpId?: string }]>; actions?: Snippet; };
```

**치수**: 라벨 아래 `--space-8`(라벨 왼쪽 변 = 값 칸 왼쪽 변), 행 사이 `--space-12`, 동작은 값 칸 오른쪽(`--gap-sibling`, 끝자리 유령 버튼은 `.edge-end`). 좁은 레이아웃(`layout.css`의 두 블록, foundations §8)에서는 동작이 값 아래 줄로 내려간다. 근거: `A-FEAT-E2`(화면마다 반대였던 색 역할), `E-APPLE-11`(label 1차 잉크, 값 secondary). 강제: `frontend`(FieldRow 하나만 사용, 라벨·값 색 클래스), `e2e-web`(`forms.spec.ts` 720×520 라벨 위·[받기] 보임), 검증 하네스 `layout/label-above`.

**이름 칸(UI 개편 DC-41, app.md 구현 중 변경 157)**: `help`가 배열이면 줄마다 따로 그리고 입력칸 `aria-describedby`가 모든 줄을 가리킨다(저장될 이름 + 이유 줄: 정리·절단마다 한 줄, 구간 접미사만이면 이유 0). 파일 이름 행의 동작 자리([원래 이름으로])는 늘 단추 폭을 잡고 값이 제안과 같으면 `visibility: hidden`으로 비운다(입력칸 폭·위치 불변, 포커스·접근성 트리에 없음).

Worker: 없다(폼 라벨은 위, `web.md` §7.1).

### 2.27 DropOverlay

**해부**(UI 개편 DC-32, ADR-0068): `--z-drop` 층의 창 전체 요소(툴바 포함). 면은 단색 막 `color-mix(in srgb, var(--bg) 80%, transparent)`(흐림·그림자 없음, 막 아래 본문 글자 ≤ 2:1), 창 가장자리 안쪽 `--space-6`에 `2px dashed var(--accent-ink)` 점선(반지름 `--radius-group`), 가운데 알약(불투명 `--raised` + 1px `--border-strong` + `--shadow-toast`, 패딩 `var(--space-12) var(--space-20)`, `download` 20 + body 13 600 `url.dropHere`, 글은 감김, 덮개 안쪽 여백 `--space-8`이라 창 네 변에서 8px 이상). 드래그 중 `text/uri-list`·`text/plain`이 있을 때만 뜨고 `drop`(즉시)·`dragleave`(전환)에서 사라진다(`platform.md` §17.3). 전환은 불투명도만 0↔1 `--motion-fast`(줄이기 설정에서도 같다), scale·translate 없음. forced-colors: `2px dashed CanvasText`(막은 결정 없음). 강제: `design-lint` DX13(흐림 금지, `color-mix(… transparent)`는 `.drop-overlay` background 하나), `design-gallery`, `e2e-web`(`DataTransfer` 합성, `appframe.spec.ts` T32.8~T32.10), 하네스 허용 ⑨·`overlay/*`·`nontext/pill-edge`.

### 2.28 Toolbar

**해부**: 네이티브 타이틀바 아래 `--toolbar-h` 44 띠(`--bg`, 아래 1px `--separator`). 위아래 링 자리 `--space-4` 안쪽 여백이 있어 단추가 큰 크기에서는 높이가 max(44, 단추 + 8 + 1)이다: 크게 45·터치 49·아주 크게 65(UI 개편 MG2·MV1이 같은 값이라 합치며 하나로 맞춤, `app.md` 구현 중 변경 301 ④·414 ②). 스크롤 영역 `.main` **밖**이라 층이 없다. 안쪽은 PageContainer와 같은 `.col`이라 왼쪽 글자 x·오른쪽 아이콘 상자 x가 열 안쪽 x와 같다(README D24). 왼쪽: `AppMark`? + 앱 이름(body 13 600 `--fg`) 또는 설정 화면의 [←](IconButton md, `.edge-start`) + 화면 제목(display 17 600, [←]와 `--gap-sibling`). 오른쪽: 계정 단추(ghost `Button`, 보이는 글 = 채널 이름 또는 '계정', 말줄임, ▾·팝업 없음, 누르면 설정 › 계정 절, ADR-0066) + [⚙](IconButton md `settings`, `.edge-end`; 설정 화면에서는 `aria-current="page"`로 남아 자리가 흔들리지 않는다, `A-FEAT-A3`·`A6`). 로그인 화면에서는 오른쪽이 비어 있다. 강제: `frontend`(화면별 구성 표), `design-gallery`(툴바 첫·끝 요소 상자 x = 열 안쪽 x ± 2px).

### 2.29 WatchPanel (기능 컴포넌트)

**일반 VOD·클립 전용이다**(range-editor.md RE14, D67). 빠른 다시보기의 구간 기능(막대·조작 줄·찍기·구간 칸·`markable`·`fields`·`below` 등 props)은 구간 편집 화면 §2.31로 옮겼고, 빠른 다시보기 카드에는 이 섹션이 없다(구간 줄 §2.32가 그 자리에 든다). 일반 VOD 카드에는 구간 줄과 이 섹션이 함께 있고, 편집 화면이 열리면 보던 영상을 멈춘다(app.md 985).

**해부**: 영상 카드(`ResolveCard`)의 메타 줄과 화질 사이에 놓는 받기 전 미리보기 줄(`receive/WatchPanel.svelte`, 기능 컴포넌트라 `ui/` 갤러리 매트릭스 대상이 아니다. 화면 몫 갤러리 장면 '카드 미리보기 표지 자리'·'카드 미리보기 펼침'·'카드 미리보기 접힘'·'카드 미리보기 실패'가 본다). `Disclosure variant="inline"` 하나(제목 `watch.toggle`, **기본 펼침**, 열림은 앱 메모리의 `ui.previewOpen`이 기억한다. 마운트 때 펼쳐져 있으면 `idle`로 시작한다)와 안쪽 상태 다섯(D66, ADR-0029·0030): `closed`(아무것도 없음) · `idle`(표지 자리) · `opening`(표지 자리 + 불러오는 중 단추) · `ready`(`<video>`) · `failed`(inline Notice 하나). **펴기만으로는 아무것도 열지 않는다**: 표지 자리(`.stage`, 이미지 없는 16:9 장식 상자) 가운데 [영상 보기](`watch.start.label`, 아이콘 `play`, 접근 이름 `watch.start.a11y`)를 눌렀을 때 `watch_open`을 부르고, 접거나 카드가 사라지면 `watch_close`를 부른다. 접으면 `idle`로 돌아가며 다시 펴도 자동으로 열지 않는다. 준비되면 `play()`를 한 번 시도하고(거절은 조용히) 포커스가 [영상 보기] 단추나 `body`에 있을 때만 `<video>`로 옮긴다. 열기 실패는 같은 조건에서만 섹션 머리로 옮긴다. 알림은 같은 순간 그려지는 Notice의 `role="alert"`가 맡는다(`announcer`는 부르지 않는다). 재생 중 오류도 같고, 포커스가 `<video>`에 있었을 때만 섹션 머리로 옮긴다. 세션 수명은 `watchSession.svelte.ts`(구간 편집 화면과 공용)가 맡는다.

```ts
type WatchPanelProps = {
  view: ResolvedDto;
};
```

**규칙**: ① 펴기만으로는 자동재생도 요청도 없고([영상 보기]를 누른 뒤 `play()` 한 번 시도), `preload="metadata"`, 네이티브 `controls`·`playsinline`. 키 입력은 `<video>` 기본 동작에 맡기고 `GlobalShortcuts`의 Esc는 대상이 미디어 요소면 건너뛴다(카드를 닫지 않는다). ② 접근 이름은 `watch.player.a11y`(`‘{title}’ 미리보기`). ③ 줄은 `ownership`이 `notOwn`·`unknown`이 아니고 `playbackKind`가 통짜 mp4(`progressive`)이거나 HLS(`liveRewindHls`)인 **빠른 다시보기가 아닌** 카드에만 그린다(Disclosure에 비활성 상태가 없어 막힌 카드에는 줄 자체를 두지 않는다). 생방송은 늘 없다. HLS가 오면 hls.js light를 동적으로 불러 붙이고(워커 없음), 못 쓰면 네이티브 m3u8, 그것도 없으면 같은 실패로 간다. hls.js 오류는 `fatal`만 보고 오류 객체의 주소 필드는 쓰지 않는다. ④ 실패는 한 문구 `watch.error.body` + [다시 시도](`action.retry`) + [치지직에서 보기](`watch.openInChzzk.label`, 앱이 정식 주소를 만들어 연다). 게이트 거부(`notLoggedIn`·`notOwnContent`·`ownershipUnknown`)는 받기와 같은 오류 문구(`errorCopy`)를 쓰고 단추는 없다. 웹뷰가 mp4를 읽지 못하면(`canPlayType` 빈 문자열) `src`를 달지 않고 같은 실패로 간다. ⑤ 서명 주소·토큰은 화면에 오지 않는다: `src`는 Rust가 만든 `watch:` 주소뿐이다.

**치수**: 줄은 Disclosure inline 24, 카드 메타 줄 아래 `--space-12`. 화면은 16:9 상자, 높이 = min(`--watch-max-h` 216, ⌊창 높이 × 0.3⌋, 열 안쪽 폭 × 9/16), 시작 쪽 정렬(ADR-0064, 표지와 재생기 같은 상자). 사용자가 펼치면 상자 아랫변이 바닥 줄 위에 오게 가까운 쪽으로 스크롤한다. 게이트 거부(`notOwnContent`·`ownershipUnknown`)는 카드 소유권을 갱신한다(ADR-0063), 모서리 `--radius-control`, 바탕 `--surface-2`(영상이 오기 전·가장자리). forced-colors: `1px solid CanvasText` 윤곽(§3 표). 움직임: 전환 없음.

Worker: 없다.

### 2.30 EditorTimeline (기능 컴포넌트, 구간 편집 타임라인)

옛 구간 막대(`RangeTimeline`, D65·ADR-0028)를 RE-4에서 대체했다(D67·ADR-0030, range-editor.md §6~§7·§10). 기능 컴포넌트라 `ui/` 갤러리 매트릭스 대상이 아니고 화면 몫 갤러리 장면(`editor-zoomed`·`editor-offscreen-end`·`editor-offscreen-both`와 환경 행렬)이 본다.

**해부**: 시간 영역 하나(`role="group"`, 이름 `rangeEditor.timeline.title`, `tabindex="-1"`, `data-timeline`, `aria-describedby` = 안내 줄, `aria-keyshortcuts="Plus Minus 0"`)가 두 칸 격자다. 왼쪽은 이름 칸(`--timeline-label-w` 64, "영상"·"소리", `aria-hidden`, 좁은 레이아웃에서는 접힌다), 오른쪽은 트랙 칸(`.track`)이다. **좌표의 기준은 트랙 칸의 rect 하나**다(범위 막대·눈금·트랙이 같은 칸을 쓴다). 트랙 칸 위에서 아래로: (확대했을 때만) 범위 막대 24(`--hit-min`) → 눈금 줄(높이 max(`--hit-min`, 눈금 글자 줄 + `--space-8`) = 기본 24·크게 28·아주 크게 38, UI 개편 M16 DC-46 ③: 글자 칸 아래 8px은 위치선 머리 자리) → 영상 트랙 `--timeline-lane-h` 48(면 `--surface-pressed`) → 소리 트랙 `--timeline-lane-sm-h` 32(면 `--surface-2`). 구간 밖 흐림(`--range-dim`)과 위아래 띠(`--timeline-band-w` 2px, `--accent-ink`)는 **트랙 줄에만** 그린다(눈금 글자 대비). 지금 위치선(`--fg` 2px, 머리 12×8은 눈금 글자 칸 아래 눈금 줄 아랫변에 붙고 선은 머리 윗변에서 시작, DC-46 ③)은 결합 중이고 보이는 범위 안일 때만 있고 손잡이보다 아래다. 모든 장식(눈금·트랙·흐림·띠·위치선)은 `aria-hidden`이다. (UI 개편 M15 리뷰 처리, DC-44 ②) 결합된 동안 **지금 위치 slider** 하나(`.pos-knob`, 이름 `rangeEditor.position.label` 「지금 위치」, valuetext `rangeEditor.position.value` = `formatClockLong` 현재 / 전체, valuemin 0·valuemax 길이)가 눈금 줄 아랫변에 붙은 `--hit-min` 정사각으로 있다(머리가 아래쪽 가운데). Tab 정지점이고 DOM은 위치선 뒤·손잡이 앞(Tab 순서 지금 위치 → 시작 → 끝). ←/→ ∓`SEEK_STEP_SECS`, Home/End = 처음/끝(`onseek`, 옮긴 자리가 보이게 범위를 옮기고 따라가기를 켠다), 끌면 보이는 범위 안에서 탐색. 보이는 범위 밖이면 가장자리에 붙고 머리만 그린다(위치선 없음).

```ts
type EditorTimelineProps = {
  length: number;                  // 타임라인 길이(초)
  start: number; end: number;      // 손잡이 값(초, rangeEdit.selection)
  band: boolean;                   // 띠를 그리는가(순서가 뒤집히면 false)
  position: number | null;         // 지금 위치(초). 결합 전에는 null
  coupled: boolean;                // 영상과 결합: 눈금·트랙 누름 탐색은 결합 중에만
  view: { start: number; span: number };   // 보이는 범위(부모가 가진다, rangeView)
  describedby?: string;            // 안내 줄 id
  narrow?: boolean;                // 좁은 레이아웃: 이름 칸을 접는다(신호는 부모가 .fullsheet-probe로 읽는다, DL13)
  el?: HTMLElement | null;         // 시간 영역 group
  onmove: (h: 'start' | 'end', secs: number, phase: 'drag' | 'commit') => void;
  onseek: (secs: number) => void;
  onview: (v: View) => void;       // 휠·범위 막대·눈금 두 번 누르기·화면 밖 손잡이가 보이는 범위를 바꿀 때
  onfollow?: (following: boolean) => void;  // 따라가기를 끌 때
  ondrag?: (active: boolean) => void;       // 손잡이 끌기 시작·끝(끌기 중에는 확대 키·범위 조작을 막는다, RE13)
  oncancel?: () => void;           // 끌기를 Esc로 취소(부모가 누르기 전 초안으로 되돌린다)
};
// export function cancelDrag(): boolean  — Esc 사다리 처리기가 부른다(끌기 중이었으면 true)
```

**손잡이 꼴 셋**: ① 보통 — 보이는 폭 `--timeline-handle-w` 12, 누름 폭 `--hit-min`(24, coarse 40)을 앵커에서 구간 **바깥쪽으로만** 편다(붙은 손잡이가 겹치지 않는다). 면 `--accent-ink`, 테두리 1px `--surface`, 가운데 세로 그립. 시작은 오른쪽이 열린 `[`, 끝은 왼쪽이 열린 `]` 모서리. ② 화면 밖 — DOM에서 빼지 않는다(`role="slider"`·값·Tab 순서 그대로). 보이는 범위 밖이면 트랙 칸 왼쪽·오른쪽 가장자리에 붙인 32×64 꼴이고 안에 `chevron-left`·`chevron-right`가 있다. `aria-valuetext`는 `rangeEditor.offscreen.label`("{time} · 보이는 범위 밖"). 누르면 끌기를 시작하지 않고 값은 그대로 둔 채 보이는 범위만 그 손잡이로 옮긴다(`reveal`). 키로 값을 바꾸면 바뀐 값이 보이게 범위를 옮긴다. 포커스만으로는 옮기지 않는다. ③ 같은 쪽 밖 둘 — (UI 개편 M16 DC-46 ②) 시간 순서대로 가로로 나란히, 각 32×64: 앞쪽이면 시작 칩이 가장자리(x = 0)·끝 칩이 그 오른쪽, 뒤쪽이면 끝 칩이 오른쪽 가장자리·시작 칩이 그 왼쪽(`data-pair` = `edge`·`next`, `rangeView.offscreenPair`). 보이는 순서 = 탭 순서(시작 → 끝). 옛 위아래 반 쌓기(`data-stack`)는 없앴다.

**범위 막대**(`role="scrollbar"`, 확대했을 때만): `aria-controls` = 시간 영역 group id, 방향 horizontal, 값 0~100(`start / (L − span)`), `aria-valuetext` `rangeEditor.viewport.value.label`. 엄지 최소 폭 `--hit-min`(`scrollThumb`: 20초 창 / 10800초 / 800px의 비례 폭 1.5px에서도 잡힌다). 엄지 몸통 끌기 = 이동(오프셋 유지), 양 끝 8px 끌기 = 반대쪽 끝을 고정하고 폭 조절(포인터 하나로 하는 확대·축소, WCAG 2.5.1), 엄지 밖 누름 = 그쪽으로 1 span. 키는 ←/→ ∓10% span, Shift+←/→·PageUp/PageDown ∓1 span, Home/End.

**입력**: 휠은 시간 영역에 `addEventListener('wheel', h, { passive: false })`로 직접 단다(Svelte `onwheel`은 passive라 안 된다. 그래서 design-lint DX4가 이 파일을 `guards.ts`와 함께 허용한다). Ctrl(macOS는 ⌘도)+휠은 커서 중심 확대, 그 밖의 휠·Shift+휠·트랙패드 좌우는 이동이다. `preventDefault`는 처리한 이벤트에만 한다(전체 보기이거나 끝에 닿은 이동은 바깥 스크롤로 넘긴다). 끌기 중에는 휠도 `preventDefault`만 하고 보이는 범위를 고정한다. 눈금 줄 두 번 누르기는 그 자리 중심 ×2 확대. 눈금·트랙 누름은 결합 중이면 `onseek` 한 번(포커스를 코드로 옮기지 않는다). 끌기 중 Esc는 취소(손잡이에서 전파를 멈춘다). 첫 줄 `isImeKey`.

**forced-colors**(UI 개편 M16 DC-46 ①, ADR-0082): 구간 안쪽 트랙 면(눈금 줄 제외)을 `.fill-in` `Highlight`로 칠하고 바깥은 `Canvas`, 위아래 띠 선 `CanvasText`. 칠 옆 요소는 짝 규칙: 지금 위치선은 `CanvasText` 심 + 바깥 `Canvas` 1px 윤곽, 손잡이(한쪽만 밖인 칩 포함, 같은 쪽 밖 둘은 칠이 없어 현행 `Highlight` 몸통 + `CanvasText` 테두리 + `HighlightText` chevron)는 `ButtonFace` 몸통 + `ButtonText` 2px 테두리·그립·chevron, 범위 막대 엄지는 `CanvasText` 테두리 + `Canvas` 1px 윤곽. 보통·다크는 흐림 + 띠 그대로(`.fill`을 그리지 않는다). 나머지는 foundations §2.7. **치수**: foundations §13 `--timeline-*`, 대비 쌍은 §2.4. **움직임**: 쪽 넘김·`reveal`은 전환 없이 바로 옮긴다.

**빈 트랙 모드(UI 개편 M15, DC-50, ADR-0081)**: prop `empty?: { id, text } | null`. 길이를 모르면 부모가 `length=0`·`empty`로 같은 격자를 그린다: 이름 칸·트랙 두 칸은 같은 높이, 문장(`rangeEditor.noLength.body`, 본문 글자 `--fg`)은 두 트랙에 걸쳐 가운데, 손잡이·눈금·범위 막대·위치선 없음, group `aria-describedby`에 문장 id를 더하고 `aria-keyshortcuts`는 없다. forced-colors에서 두 트랙은 1px CanvasText 테두리.

Worker: 없다.

---

### 2.31 RangeEditor (기능 컴포넌트, 구간 편집 화면)

> 채널 홈에서는 다운로드 창의 [구간](§2.49)이 이것을 대신한다(ADR-0807). 정리 커밋에서 지운다.

**해부**: 빠른 다시보기·일반 VOD 카드(`ResolveCard`)가 소유하는 창 전체 시트(`receive/RangeEditor.svelte`, 뿌리는 §2.33 Sheet, D67·ADR-0030·range-editor.md). 위에서부터 머리 줄(h1 "구간 편집"(`rangeEditor.title`, `tabindex=-1`·`data-focus-container`) · 부제(`rangeEditor.context.label`, `--fg`, 레이어의 `aria-describedby`) · [닫기] · [구간 적용하기](primary, kbd `submit`)) → 몸통(머리 줄 밑에서 스크롤): 모니터(영상 자리 + 조작 줄) → 타임라인 패널(제목 `rangeEditor.timeline.title` · 타임라인 · 구간 줄(FieldRow + 칸 둘 + 길이 줄 + [구간 지우기] + 오류 Notice)). 타임라인 패널은 RE-4부터 §2.30 EditorTimeline이다(패널 머리: 제목 · 안내 줄 세 문장 · 확대했을 때만 [전체 보기] `scan`. 보이는 범위 `view`와 따라가기 `following`은 이 화면이 갖는다). 조작 줄(RE-5)은 영상 상자 폭의 3칸 격자 `.editor-controls`(`role="group"`, 이름 `rangeEditor.controls.label`)다: 왼쪽 지금 시각(`--accent-ink`, 결합 뒤에만) · 가운데 아이콘 단추 일곱 `IconButton` md([시작 찍기] `flag-triangle-left`, [구간 처음으로 가기] `skip-back`, [5초 뒤로 가기] `rewind`, [영상 보기 ↔ 일시정지] `play`↔`pause`(한 요소에서 아이콘·이름이 바뀐다), [5초 앞으로 가기] `fast-forward`, [구간 끝으로 가기] `skip-forward`, [끝 찍기] `flag-triangle-right`) · 오른쪽 전체 길이(`--fg-muted`). 보이는 시각은 `aria-hidden`이고 숨은 글자가 짝이다. 키가 있는 단추는 툴팁 `{이름}({키})`와 `aria-keyshortcuts`를 단다. 결합 전에는 일곱 모두 `disabled`다. 좁은 레이아웃은 첫 줄 시각 둘, 둘째 줄 단추 일곱(`layout.css`). [구간 반복하기](§2.1 토글 단추)는 패널 머리 오른쪽에 있다.

```ts
type RangeEditorProps = {
  view: ResolvedDto;
  applied: TimeRangeDto | null;      // 카드의 확정 구간. 열 때 초안의 출발점(draftOf)
  sizeOf: (secs: number) => string | null;  // 길이 줄의 예상 크기(고른 화질)
  opener?: HTMLElement | null;       // [구간 편집…]. 닫을 때 포커스 복귀
  onapply: (applied: TimeRangeDto | null) => void; // 검증을 통과한 확정값(카드가 applied를 바꾸고 닫는다)
  onclose: () => void;               // [닫기]·Esc: 초안을 버린다
};
```

**상태**: 초안 `draft`(칸 두 글자) · 적용 오류 `draftErr` · 세션 단계(`idle`·`opening`·`ready`·`failed`, `watchSession`) · `coupled`(hls.js로 붙고 메타데이터를 읽음) · 반복 · 지금 위치. 결합 전에는 조작 줄이 모두 `disabled`이고 손잡이는 초안만 고친다(RE8). 길이를 모르고 결합 전이면 타임라인 자리에 `rangeEditor.noLength.body` 한 줄, 네이티브 m3u8·mp4 대체 경로에는 패널 머리에 `rangeEditor.uncoupled.body`.

**규칙**: ① [구간 적용하기]·Mod+Enter는 `applyDraft`로 검증한다. 통과하면 `onapply`, 실패하면 화면은 열린 채 그 칸 아래 오류(Notice `role=alert`)·`aria-invalid`·`aria-describedby`·포커스(IME 조합이 아니면 전체 선택)이고 초안은 지우지 않는다. ② [닫기]·Esc는 확인 없이 초안을 버린다. ③ 편집 화면 [구간 지우기]는 초안만 지우고 단추는 늘 있다(포커스가 그 자리에 남는다). ④ 열면 포커스는 h1, 닫으면 [구간 편집…]이다(연 단추가 사라졌으면 입력줄). ⑤ 세션은 [영상 보기]를 눌렀을 때만 연다(열기만으로는 요청 0). ⑥ 열린 동안 `ui.rangeEditorOpen`이 true라 창 수준 처리기가 거른다. ⑦ Esc 순서(첫 줄 `isImeKey`): `e.repeat`면 거르기만, 영상이 전체 화면이면 전파만 막고, 아니면 닫는다. 포커스가 body로 떨어져도 Esc 사다리 맨 안쪽 처리기가 같은 규칙으로 받는다. ⑧ 키는 뿌리 하나가 받는다: Esc → Mod+Enter → Tab 순환(`trapTab`) → 편집 키(I/O·Space·←/→, 손잡이·입력칸이 먼저 처리한 키와 IME는 거른다). ⑨ 칸 ↑/↓ ±1초, 칸을 고치고 빠져나가면 영상 탐색(PVU10, 포커스가 타임라인 영역 `data-timeline`·손잡이로 가면 탐색하지 않는다). ⑩ 알림(적용·지우기)은 레이어가 떨어진 뒤 카드가 announcer로 한다(시트 안은 LiveAnnouncer가 inert 아래다).

**UI 개편 M15(DC-44·DC-45·DC-47·DC-49·DC-50, ADR-0080·ADR-0081)**: ① hls.js 경로는 `controls` 없음·`tabindex=-1`, 조작 줄 오른쪽 끝 소리 끄기 `IconButton`(`volume-2`↔`volume-x`, 이름 고정 `rangeEditor.mute.label`, `aria-pressed` = muted). ② 찍기 둘은 `Button` ghost + 깃발 아이콘 + 보이는 글자, 이웃과 간격 +8(`.editor-mark-start`·`-end`), `.editor-cluster`는 감긴다. ③ 안내는 제목 줄 아래 `.help` 블록(문장마다 `<p>`, 키는 `Kbd` 칩, `tParts`로 나눔), 타임라인 group의 describedby = 그 블록, 시작·끝 칸에는 칸 왼쪽 보이는 라벨(`labelledby`). ④ 크기는 아래 치수의 M15 규칙. ⑤ 길이를 모르면 타임라인 빈 트랙 모드(§2.30), 안내 문장은 길이를 알 때와 같다.

**치수**: (M15부터) 영상 높이 = `max(VIDEO_MIN_H 70, 몸통 − 패널 최대 높이 − 조작 줄 − 여백)`(좁은 레이아웃은 `min(폭 16:9, max(70, round(창 높이 × 0.4)))`, 조작 줄 폭 = `max(영상 폭, controlsMinW − 144)`(시각 칸이 윗줄로 접혀 묶음 몫만, 모니터 폭 상한, M15 리뷰 처리)), 패널 최대 높이는 창 조건이 같으면 누적 최댓값이라 상태가 바뀌어도 영상 상자가 그대로다. `controlsMinW = 5 × control-h + 찍기 실측 폭 + 16 + 184`. 아래는 그 전 기록이다. 영상 상자는 `--watch-max-h`를 쓰지 않고 `monitorSize`(`rangeView.ts`)가 모니터 크기에서 16:9로 계산한다(`ResizeObserver`가 없으면 CSS가 폭 100%·16:9). 조작 줄 폭 = 영상 폭과 `controlsMinW(--control-h)`(7×`--control-h` + 184 = 380, coarse 464) 중 큰 쪽(좁은 레이아웃은 모니터 폭). 영상 최소 높이 `VIDEO_MIN_H` 90. 모자라면 몸통이 세로 스크롤된다. 좁은 레이아웃 신호는 `layout.css`가 `block`으로 바꾸는 보이지 않는 표지 `.fullsheet-probe`다(폭 쿼리는 `layout.css`에만, DL13). 머리 줄은 스크롤 밖의 고정 줄이다(sticky 아님). 움직임: 전환 없음.

Worker: 없다.

### 2.32 RangeSummary (기능 컴포넌트, 카드 구간 줄)

**해부**: 빠른 다시보기·일반 VOD 카드에 그리는 구간 줄(`receive/RangeSummary.svelte`). 일반 VOD에서 "오디오만"을 고르면 "전체"로 꺼진다(app.md 985). `FieldRow`(라벨 `range.label` "구간") + 값 글자 + [구간 편집…](`range.edit.label`) + 구간이 있을 때만 [구간 지우기](`range.clear.label`), 둘 다 `Button size=sm`. 값은 `rangeSummary(applied, 길이)`: 확정값이 없으면 "전체", 끝을 모르면 `0:10:00~`, 그 밖에는 "0:10:00~0:40:00 · 길이 0:30:00"(`range.summary.label`). 생방송·`notOwn`·`unknown`에는 그리지 않는다(PS15).

```ts
type RangeSummaryProps = {
  applied: TimeRangeDto | null;
  durationSecs: number | null;
  busy?: boolean;          // 받기 요청 중이면 두 단추를 막는다
  onedit: () => void;
  onclear: () => void;     // 확정값을 곧바로 지운다(초안이 아니다)
  editEl?: HTMLButtonElement | null; // 편집 화면이 닫힐 때 포커스를 돌려받는다
};
```

**규칙**: [구간 지우기]는 단추가 사라지므로 포커스를 [구간 편집…]으로 옮긴다(`body`로 떨어지지 않게, F-4). 줄에는 `aria-live`가 없다. 지우기 알림은 카드가 announcer로 한 번 한다.

**끝 숫자·[구간 지우기](UI 개편 M16 DC-42)**: 값의 끝은 `min(끝, 내림 길이)` 초 내림(그 값이 시작 이하이면 끝 그대로)이고, 저장될 이름 줄·파일 이름 끝 ` (H.MM.SS~H.MM.SS)`·MP4 제목 태그 끝과 같은 숫자다. 규칙의 원천은 Rust `naming::range_suffix(r, duration_secs)` 하나이고 TS `rangeSummary`는 공유 벡터 `crates/core/testdata/range-name-end-vectors.json`으로 대조한다. 실제 요청 범위는 올림 끝 그대로다(range-editor.md A21). [구간 지우기]는 카드(확정 구간 있을 때만)와 편집 화면(늘) 두 자리, 같은 라벨·secondary sm·neutral(카드 세션 값 두 개만 지운다, 개정 4 danger 조건 밖)이고 확인·되돌리기 토스트가 없다. 포커스는 카드에서 [구간 편집…], 편집 화면에서는 단추에 남는다.

Worker: 없다.

### 2.33 Sheet (`ui/Sheet.svelte`, 창 전체 시트)

**해부**: `div.fullsheet`(fixed, `inset: 0`, `--z-dialog`, `--bg`, 세로 flex, `design/ui.css`) 안에 `role="dialog" aria-modal="true" aria-labelledby aria-describedby tabindex="-1"`. 구간 편집 화면의 뿌리다. 붙으면 공용 `modalLayer`로 body 직속으로 옮겨지고 맨 위 층 말고 body의 모든 자식이 `inert`가 된다. 안은 소비자가 나눈다(머리 줄 + 스크롤되는 몸통).

```ts
type SheetProps = HTMLAttributes<HTMLDivElement> & {
  labelledby: string;        // h1 id
  describedby?: string;
  opener?: HTMLElement | null;      // 떨어질 때 포커스를 돌려줄 요소(기본: 붙을 때의 포커스 요소)
  returnFocus?: () => void;  // 연 요소가 사라졌을 때
  el?: HTMLDivElement | null;
  children: Snippet;
};
```

**규칙**: ADR-0005(대화상자 버튼 배치)의 범위 밖이다. 확인을 묻는 작은 상자가 아니라 창 전체 편집기이고 버튼 줄 규칙이 없다. 키 처리·Esc·Tab 순환은 쓰는 쪽이 한다. 움직임 없음.

Worker: 없다.

### 2.34 Link (`ui/Link.svelte`, 링크 요소)

**해부**: `span.text-link[role=link][tabindex=0]` 안에 `span.text-link-label`(글자, 밑줄). 웹 링크면 바깥 아이콘(`external-link` sm, 장식)을 라벨 글자 흐름 안 마지막 낱말 바로 뒤에 두고, 마지막 낱말과 아이콘을 줄바꿈 없는 묶음 `span.text-link-tail`로 감싼다(한글 뒤 인라인 svg 앞은 줄바꿈 자리라 묶지 않으면 아이콘만 다음 줄로 간다. 인라인 svg라 밑줄을 받지 않는다). href가 없어 웹뷰 안에서 이동하지 않는다. 여러 링크를 한 줄에 둘 때는 `.link-row`(사이 `--space-16`).

```ts
type LinkProps = HTMLAttributes<HTMLSpanElement> & {
  variant: 'web' | 'folder';   // LINK_VARIANT. web = 웹 페이지(외부 브라우저), folder = OS 폴더 열기(아이콘 없음)
  onclick: () => void;         // 셸 command(openWebPage·openAppFolder)를 부른다
  label: string;               // 보이는 글자 = 접근 이름(웹 링크는 마지막 낱말을 아이콘과 묶으려고 글자로 받는다)
};
```

| 변형 | rest | hover | pressed | focus-visible | disabled | forced |
|---|---|---|---|---|---|---|
| web·folder | 글자 `--accent-ink`(D5 글자용), 글자에 평소부터 밑줄, 면·테두리·안쪽 여백 없음, 높이 `--hit-min` | 없음 | 없음 | 전역 | 없다(못 여는 링크는 그리지 않는다) | 글자 `LinkText` + 밑줄, 상자 없음 |

**규칙**(ADR-0050, DC-15·DC-80)
- 이동은 링크, 동작은 단추. 링크 대상은 웹 페이지(개인정보 처리방침, Notice L2 도움말, `/licenses`)와 OS 폴더 열기(설정·로그 폴더)뿐이다. 로그인·복사·다시 시도는 동작이라 Button이다.
- Enter로 실행한다(Space·IME 조합 중 Enter·자동 반복은 실행하지 않는다). 웹 링크는 외부 브라우저로 넘기고 웹뷰 안에서 이동하지 않는다.
- 줄 시작 링크는 글자 잉크가 본문 시작선에 선다(안쪽 여백 0, 하네스 `align/edge-inline`). 링크 사이 16px 이상([우리 값], `link/gap`). 고대비에서 상자가 없다(`link/forced-box`, DF-51).
- 긴 글자(도움말 주제)는 줄을 바꾼다(가로 스크롤 0). 감겨도 바깥 아이콘은 마지막 낱말과 같은 줄이다(e2e-web `login.spec` 아주 크게 320). 밑줄은 글자에만, 아이콘에는 없다.

Worker: `<a href>`(사이트 링크 규칙, web.md).

### 2.35 ReportBlock (`ui/ReportBlock.svelte`, 고정폭 보고 블록)

**해부**: `<pre class="report-block selectable">` 하나. 복사될 보고 글(빌더 출력)을 그대로 보이는 읽기 전용 블록이다. 무엇을 넣을지와 설명 caption은 호출부가 정하고, caption은 블록 바로 앞 형제 DOM에 둔다(설명 연결 대신 읽는 순서, DC-F3.3). 쓰는 곳: 설정 › 정보 [복사할 내용] 펼침(F3), F2 D10 크래시 보고 동의가 자기 caption으로 재사용(DC-F3.11).

```ts
type ReportBlockProps = {
  text: string;   // 보일 글 그대로(앞 공백·줄바꿈 포함). 변형·크기·상태 prop이 없다
};
```

| 상태 | rest | forced | contrast: more | reduce |
|---|---|---|---|---|
| (하나뿐) | 고정폭 `--font-mono` `--text-caption`/`--leading-caption`, 글자 `--fg-muted`, 면·테두리·안쪽 여백 없음(AF-09: 오류 행 "자세히" 원문 줄 `.job-detail-text`와 같은 글자) | 글자 `CanvasText`, 상자 없음 | 토큰이 처리 | 움직임 없음 |

**규칙**(app.md 구현 중 변경 168, F3-M4 리뷰 고침 402)
- 포커스를 받지 않는다(Tab 정지 없음, `tabindex` 없음). 선택은 포인터·OS 선택 키로 한다(`.selectable`).
- 긴 줄은 블록 안에서 감는다(`white-space: pre-wrap` + `overflow-wrap: anywhere`, 앞 공백 유지). 가로 스크롤 영역으로 두지 않는다: 포커스를 받지 않는 스크롤 영역은 axe `scrollable-region-focusable`에 걸린다. 감긴 글을 복사해도 원래 줄 그대로다.
- 보이는 동안 글이 바뀌면 선택이 풀린다. 호출부는 뜻이 같은 갱신(진행 이벤트마다 바뀌는 시각 줄 등)으로 `text`를 바꾸지 않는다(정보 절은 시각을 고정한 본문이 바뀔 때만 시각을 다시 찍는다, `report.ts` `stampReportTime`).
- 진입 심사(governance §5 단계 2): 두 곳(F3 정보 절·F2 D10)에서 쓰고, 기존 Notice·Disclosure는 고정폭 읽기 전용 글 상자를 그리지 않는다.

Worker: 없다.

### 2.36 Checkbox (`ui/Checkbox.svelte`, 확인란, ADR-0501)

| prop | 타입 | 기본 | 비고 |
|---|---|---|---|
| `value` | boolean | — | `$bindable`. 켜짐 = 체크 |
| `label` | string | — | 보이는 라벨 = 접근 이름 |

- 네이티브 `input type=checkbox`를 `label.checkbox`가 감싼다(`for`·`id` 짝). 이름·Space·상태 낭독은 엔진 기본이고 줄 전체를 눌러도 바뀐다. 줄 높이 ≥ max(`--control-h`, `--hit-min`)(대상 크기 2.5.8, 누를 자리는 라벨 줄), 라벨과 `--gap-sibling`.
- 모양은 CSS로 그린다(`appearance: none`): 라디오 동그라미와 같은 크기(`--radio-size`)·테두리(`--border-strong`)의 네모(`--radius-badge`), 켜짐 = `--accent-ink` 면 + `--surface` 체크 표시. forced: 테두리 CanvasText, 켜짐 면 Highlight + 체크 HighlightText. 엔진 기본 그림은 켜짐·꺼짐이 계산 스타일에 나타나지 않아 하네스 `state/same`이 구별을 잴 수 없고 `accent-color`는 웹뷰 하한 밖이다(foundations §11).
- 쓰는 곳: 대화상자 안에서 [실행] 단추와 함께 정해지는 덧붙임 선택 하나(D10 '앞으로 자동으로 보내기', 기본 해제). 곧바로 저장되는 켜고 끄기는 `Switch`(§2.6)다. 진입 심사: 즉시 저장이 아닌 "고를 때 함께 정함"을 Switch로 그리면 [보내지 않기]를 골라도 켜진 것으로 읽힌다.

Worker: 이용약관 동의 화면(`/auth/terms`)의 [필수] 두 줄에 쓴다(ADR-0802). `required`이고 미리 표시하지 않는다.

### 2.37 Tabs (`ui/Tabs.svelte`, ADR-0805)

`label`(묶음 이름) · `tabs: { id, label }[]` · `value` · `onchange(id)` · `controls`(탭 판의 id).

- W3C 탭: `tablist` > `tab`, 고른 탭만 Tab 순서에 있고 ←→·Home·End가 옮기면서 고른다(판이 이미 준비돼 있다). 탭의 id는 `{controls}-tab-{id}`이고 판이 `role="tabpanel" aria-labelledby`로 잇는다.
- 고른 탭: 굵기 + 아래 줄(`--accent`) + `aria-selected`. 글자만 쓴다(아이콘 없음). forced: 줄이 Highlight.
- 글자 키는 단축키가 아니다. IME 조합 중인 키는 보지 않는다(`isImeKey`).

Worker: 없음(페이지는 링크로 나눈다).

### 2.38 Chips (`ui/Chips.svelte`, ADR-0805)

`label` · `options: { id, label, count?, disabled? }[]` · `value` · `onchange(id)`.

- 하나를 고르는 거르기다: `radiogroup` > `radio`(`aria-checked`), 화살표 이동이 곧 고르기(APG 라디오). `count`를 모르면 넘기지 않는다: 0으로 보이지 않게.
- 고른 칩: 옅은 파란 면(`--accent-soft`)·`--accent-ink` 글자와 테두리 + 굵기. 안 고른 칩은 `--surface` + `--separator` 테두리. 면이 꽉 찬 파랑은 받은 영상의 배지뿐이다(ADR-0806). 굵은 글의 자리를 미리 잡아 고를 때 옆 칩이 밀리지 않는다. forced: 고른 칩만 Highlight 테두리 두 겹.
- 꺼진 칩은 `disabled`이고 화살표가 건너뛴다(받은 기록을 읽지 못해 거를 수 없을 때).

Worker: 없음.

### 2.39 Segmented (`ui/Segmented.svelte`, ADR-0805)

`label` · `options: { id, label, disabled?, guide? }[]` · `value` · `onchange(id)`.

- 한 화면의 두 모양을 바꾼다(영상 전체 / 구간). `radiogroup`이고 키보드는 Chips와 같다. 꺼진 선택지는 화살표가 건너뛴다.
- 고른 자리는 떠오른 면(`--raised` + 1px `--border-strong`, forced는 2px Highlight)이 옮겨 간다(`--motion-base`, 움직임 줄이기에서는 바로). 2~3개까지다. 설정의 고르기는 지금처럼 RadioGroup·Select다.

Worker: 없음.

### 2.40 Thumb (`ui/Thumb.svelte`)

`src: string | null` · `fallback?` · `kind`(`THUMB_KIND`: `image` 영상·클립, `video` 녹화) · `duration?` · `children`(그림 위에 얹는 것).

- 16:9, `--radius-control`, `object-fit: cover`. 그림은 장식이다(`alt=""`): 뜻은 옆의 제목이 말한다. `src`를 못 받으면 `fallback`, 그것도 없으면 아이콘이다. 자리 크기는 그림이 오기 전에도 같다.
- 길이 칸은 오른쪽 아래, 바탕 `--stage-chip`·글자 `--on-stage`(테마와 무관하게 어둡다: 그림 위라서).

Worker: 없음.

### 2.41 StatusBadge (`ui/StatusBadge.svelte`, ADR-0806)

`tone`(`STATUS_BADGE_TONE`: `done`·`part`·`active`·`problem`) · `icon` · `label` · `lead?` · `id?`.

- 그림 위 왼쪽 위의 상태 하나다. 아이콘과 글자가 늘 함께 있다. `done`만 `--accent` 면이고 나머지는 모두 `--stage-chip`이다. 두 단어까지 쓰고, 상태가 아닌 정보(파일 수)는 카드의 알림 줄에 둔다. 글자 배지 Badge(§2.17)와 다른 부품이다: 저쪽은 종류를 말하고 그림 위에 놓이지 않는다.

- 숫자만 보이는 배지(받는 중 57%)는 `lead`에 무엇의 값인지 적는다. 보이지 않고 먼저 읽힌다.

Worker: 없음.

### 2.42 Avatar (`ui/Avatar.svelte`, 계산 `ui/avatar.ts`)

`name` · `seed`(채널 ID) · `size` 24 | 44.

- 채널 그림을 받지 않으므로 첫 글자와 색으로 그린다. 색상각만 `seed`에서 나오고 밝기·채도는 고정이라 흰 글자의 대비가 어느 색에서도 4.5:1 이상이다. 늘 이름 옆에 놓이는 장식이다(`aria-hidden`).

- 원은 글자 줄보다 작아지지 않는다: 아주 크게에서는 24가 글자 줄 높이(30)로 커진다.

Worker: 없음.

### 2.43 SearchField (`ui/SearchField.svelte`)

`label`(접근 이름이자 자리표시) · `value`(`$bindable`) · `onchange(value)` · `el`(`$bindable`) · 나머지 input 속성.

- `type="search"`, 앞에 `search` 아이콘(장식). 폭 220까지이고 좁으면 줄어든다.
- 치는 대로 알린다. TextField와 달리 한글을 조합하는 중에도 알린다: 초성으로 찾을 수 있어 중간 글자도 뜻이 있다.

Worker: 없음.

### 2.44 TextArea (`ui/TextArea.svelte`)

`label` 또는 `labelledby` · `value`(`$bindable`) · `onchange(value)` · `rows`(기본 2) · TextField와 같은 `invalid`·`readonly`·`disabled`·`required` · `el`.

- 면·테두리·꺼짐·오류는 TextField(§2.3)와 같다. 한글 조합이 끝나야 알린다. 긴 파일 이름을 두 줄로 보이는 칸에 쓴다.

Worker: 네이티브 `<textarea>`(문의 화면)가 따로 있다.

### 2.45 RowButton (`ui/RowButton.svelte`)

`label`(왼쪽) · `children`(오른쪽 값) · `icon?`(끝) · `disabled` · `el` · 나머지 단추 속성.

- 값 하나를 보이고 누르면 그 값을 바꾸는 줄(저장 폴더·파일 이름)에 쓴다. 높이 40, 창 높이 560 이하면 36(`Select` `row`도 같다). hover `--surface-2`, 눌림 `--surface-pressed`. 안에 다른 누르는 것을 두지 않는다: 있으면 카드(§2.48)처럼 제목 단추를 넓힌다.

Worker: 없음.

### 2.46 ModalWindow (`ui/ModalWindow.svelte`, ADR-0805)

`labelledby` · `describedby?` · `size`(`MODAL_WINDOW_SIZE`: `card`·`normal`·`wide`) · `opener?` · `returnFocus?` · `onclose(why?)` · snippet `media?`·`children`·`footer?`.

- **Dialog(§2.10)와 다른 것이다.** Dialog는 질문 하나와 답 둘이고, 이것은 값을 정하는 작업 창이다. `role="dialog" aria-modal`이고 D36의 단추 순서 규칙은 따르지 않는다. 앞뒤를 가리고(바깥 `inert`) Tab이 안에서 돈다.
- `{#if}`로 그리면 열린 것이다. 닫히면 `opener`로, 그것이 없거나 초점을 받지 못하면 `returnFocus`로 간다. 바깥을 눌러서는 닫히지 않는다.
- 대기열(§2.10)에는 `card`만 선다. `normal`·`wide`는 서지 않아 덮어쓰기(D7)·닫기 확인(D1)이 그 위에 뜬다. `card`는 대화상자가 기다리면 `onclose('yield')`로 자리를 내준다.
- 창이 낮으면 `media`부터 줄고, 그다음 본문이 스크롤된다. 바닥 줄은 늘 보인다.

Worker: 없음.

### 2.47 Callout (`ui/Callout.svelte`, 자리 계산 `ui/callout.ts`, ADR-0805)

`anchor` · `ring?` · `ringgap?` · `ringshade?`(`dim`·`clear`) · `placement`(`CALLOUT_PLACEMENT`: `below`·`above`·`side`) · `entry`(`CALLOUT_ENTRY`: `focus`·`announce`) · `role?`(`dialog` 기본·`group`) · `title` · `body?` · `progress? { label, total, now }` · `close? { label }` · `actions` · `onclose`. `anchor`가 Svelte의 옵션 이름과 겹치므로 시험에서는 `{ props: {…} }`로 감싼다.

- 짚은 요소 옆의 말풍선이다. 모달이 아니다: 짚은 것을 그대로 누를 수 있다. 자리가 없으면 반대쪽, 위아래가 모두 없으면 옆(왼쪽, 없으면 오른쪽), 그래도 없으면 창 안(8px)으로 밀고 화살표가 대상을 따라간다. 창 크기·스크롤·안쪽 스크롤이 바뀌면 다시 잰다. 대상이 스크롤에 가려지면 고리만 숨고 말풍선은 창 가장자리에 남는다. 다음으로 넘어가는 안내는 `dialog`, 알리기만 하는 말(마침, 채널 바꾸기 귀띔)은 `group`이다.
- 고리는 대상 둘레의 2px 선이고 `dim`이면 바깥을 어둡게 한다(`--shadow-spotlight`). 고리는 누름을 막지 않는다. forced: 어둠이 없고 선은 Highlight.
- 제목이 바뀔 때 한 번만 읽는다. Esc는 `onclose`다. 창 안에서 쓸 때 Tab을 함께 도는 일은 쓰는 쪽이 맡는다.
- 대상이 크기 변화 없이 자리만 옮겼으면 쓰는 쪽이 `refresh()`로 다시 재게 한다. 강조하지 않는 단추의 글자는 `--fg-muted`다.

Worker: 없음.

### 2.48 VideoCard (`ui/VideoCard.svelte`, ADR-0805·ADR-0806)

`id?` · `title` · `meta` · `thumb { src, fallback?, kind, duration?, spoken? }` · `badge?` · `notes?: CardNote[]` · `action?` · `folder?` · `progress? { value, state }` · `highlighted` · `guide?` · `status?` · `children`.

- **차례**: 그림(배지 왼쪽 위, 길이 오른쪽 아래, 진행 막대 아래 끝) → 제목 두 줄 → 알림 줄들 → 한 줄(`meta`, 카드 맨 아래에서 가지런하다) → `children`.
- **누르는 자리는 제목 단추 하나**이고 카드 전체로 넓힌다. 한 줄 제목에서도 단추 상자는 `--hit-min` 이상이다(글자 자리는 그대로). 단추 안에 단추를 두지 않는다. Tab은 제목 → 폴더 → 알림 줄 차례다. 제목의 이름은 `제목, 동작`, 설명은 배지 · 한 줄 · 길이다. 진행 퍼센트가 바뀌어도 읽지 않는다.
- 올리거나 초점이 들어오면 카드 바깥 `--space-6`까지 면이 깔리고 그림 오른쪽 위에 흰 단추가 보인다. 맨 오른쪽은 카드 전체의 동작을 그린 장식이고, 왼쪽의 폴더 단추만 진짜 단추다. `action`이 없으면 셋 모두 없다. 말풍선은 `CARD_TIP_MS` 뒤에 뜬다.
- 잘린 제목에는 포인터가 올 때 제목 전체를 `title`로 단다(`ui/clipTitle.ts`). 제목 글의 id는 `{id}-title`이라 `children`의 단추가 `aria-labelledby`로 제목을 자기 이름에 넣는다. 말풍선이 떠 있으면 Esc는 말풍선만 없앤다(메뉴·창 안의 Esc는 그쪽이 받는다).
- 알림 줄은 `CARD_NOTE_TONE`(`plain`·`neutral`·`warning`)이고 `onclick`이 있으면 꺾쇠가 붙은 단추다.

Worker: 없음.

### 2.49 다운로드 창 (기능 컴포넌트, `components/download/`, ADR-0807)

기능 컴포넌트라 `ui/` 갤러리 매트릭스의 대상이 아니다. 화면 규칙은 patterns.md §6.6이다.

| 부품 | 맡는 것 |
|---|---|
| `DownloadDialog` | `ModalWindow size=wide`를 띄운다. 닫힐 때 초안을 적고 `ui.downloadOpen`을 끈다 |
| `DownloadBody` | 불러오는 중·실패·다 불러온 폼 가운데 하나. 제목은 셋이 같은 요소라 초점이 남는다 |
| `DownloadForm` | 검사(`check_output`)·막힘·넣기 전 확인·넣기 |
| `HadLines` · `SettingRows` · `NameRow` | 받은 것, 설정 네 줄, 이름 고치기 |
| `Stage` | 그림·재생 단추·영상·조작 줄·시각 배지. [영상 전체]는 브라우저 조작 줄, [구간]은 앱 조작 줄이고 같은 `<video>`를 이어 쓴다 |
| `RangePanel` | 타임라인·확대·시각 칸·찍기·안내 한 줄 |
| `EditorTimeline` | 트랙 하나와 손잡이 둘, 지금 위치, 확대한 범위 막대 |
| `Player`(`player.svelte.ts`) | 시각·지금 위치·반복·확대의 상태. 영상을 여는 일은 `WatchSession`에 맡긴다 |

- **손잡이**는 `role="slider"`이고 보이는 몸통(`--timeline-handle-w`)보다 상자가 넓다(`--hit-min` 이상). 두 손잡이가 붙어도 서로 덮지 않게 바깥쪽으로 더 넓고, 초점 링은 몸통에 그린다. 확대해서 화면 밖에 있으면 가장자리에 흐리게 남고 누르면 그쪽을 보인다.
- **넣은 구간**(받은 기록과 목록의 작업)은 트랙에 빗금으로 보인다. 장식이라 읽지 않는다: 글은 받은 것 줄에 있다.
- 시각 칸이 비면 그쪽 끝이고 화면에는 그 시각을 보인다. 틀린 값은 칸을 떠나거나 Enter를 누른 뒤에 말한다.
- 키는 `EDITOR_KEYS`(재생·5초·찍기·확대)다. 글자 칸에서는 찍기 키가 글자다.
- 보는 동안 조작 줄은 `CONTROLS_IDLE_MS` 뒤에 흐려지고, 포인터나 초점이 오면 돌아온다.

Worker: 없음.

## 3. forced-colors · 대비 증가 · 움직임 줄이기 종합표

`foundations.md §2.7`의 매핑을 컴포넌트별로 내린 것이다. 표에 없는 컴포넌트를 더하면 §2.7과 이 표에 행을 더한다(`R9`). 강제: `design-gallery`(`forcedColors: 'active'`·`prefers-contrast: more`·`reduce` 에뮬레이션 axe + 스냅).

| 컴포넌트 | forced-colors | contrast: more | reduce |
|---|---|---|---|
| Button primary | 면 `Highlight`, 글자 `HighlightText`, 1px `CanvasText` 테두리. 눌림·hover·불러오는 중도 `Highlight` 면을 지킨다. 막힘(불러오는 중 아님)은 면 `Canvas` + 테두리·글자 `GrayText`. 라벨 상자 `.btn-label`만 `forced-color-adjust: none`이고 그 안 색은 상태별 시스템 색을 직접 적는다(보통 `ButtonText`, 꺼짐·막힘 `GrayText`, 채움·켜진 토글 `HighlightText`. Chromium 받침이 `HighlightText` 글자 밑에 `Canvas` 사각형을 그리지 않게, DC-11 ①·③, ADR-0055) | 토큰이 처리 | 눌림 전환 유지 |
| Button secondary·ghost, IconButton, Select, TextField, SecretField | `1px solid CanvasText`, 글자 `ButtonText`/`CanvasText`, 비활성 `GrayText`(단추·아이콘 단추는 꺼짐·잠깐 막힘의 테두리도 `GrayText`, 불러오는 중은 테두리 유지, ADR-0703). IconButton도 테두리가 있다(옆 버튼과 같은 모양) | `--border-strong`→`--fg` | — |
| Switch | 켜짐 트랙 `Highlight` + 손잡이 `Canvas`, 꺼짐 트랙 `Canvas` + 1px `CanvasText` + 손잡이 `CanvasText`. Windows 상태 글자 `CanvasText`, 비활성일 때만 `GrayText`(ADR-0052) | — | 손잡이 이동 `--motion-fast` 유지(피드백) |
| RadioGroup | 선택 행 `outline: 1px solid Highlight`, 점 `CanvasText` 테두리, 선택 점 `CanvasText` | `--separator`→`--fg` | — |
| Disclosure·Menu·Dialog·Toast·Surface | 그룹·행 `1px solid CanvasText`, 떠 있는 것(`Menu`·`Dialog`·`Toast`) `2px solid CanvasText`(그림자는 사라진다). Disclosure `inline`은 보통 때처럼 상자가 없다(`.disclosure-inline { border: 0 }`, 오류 "자세히"·업데이트 새 기능 펼침·정보 절 [복사할 내용] 모두, app.md 구현 중 변경 168 ⑥) | — | 등장·퇴장 1ms(토큰) |
| Notice | `1px solid CanvasText`, 아이콘은 톤 색을 남기지 않고 `color: inherit`로 곁 글자와 같은 시스템 색(토스트 포함, DC-12 12.1). 톤은 아이콘 모양(ⓘ·⚠·⊗)이 전한다 | 면 유지, 글자 `--fg` | — |
| ProgressBar | 트랙 `1px solid CanvasText`, 채움 `Highlight`, `paused` 채움 `GrayText` + 오른쪽 `2px solid CanvasText` [잠정], `failed` 채움 `CanvasText`(+ 행의 ⊗), 값 모름(null) 무늬는 `forced-color-adjust: none` + `repeating-linear-gradient(-45deg, CanvasText …, Canvas …)`로 시스템 색 줄무늬를 그리고 트랙 테두리는 0(UI 개편 DC-19 19-3, `design-lint` DL8 예외 선택자) | `1px solid var(--fg)` 테두리 | `--progress-tween` 1ms |
| 토글 단추(`aria-pressed="true"`) | 면 `Highlight` + 글자·아이콘 `HighlightText`(hover·active 포함, 라벨 상자는 primary와 같은 `none` + 시스템 색, ADR-0055). 토글 아이콘 단추(SecretField 보기)는 면·테두리 `Highlight` + 아이콘 `HighlightText`. 보통 모드의 토글 아이콘 단추도 `.btn` 토글처럼 눌림 면 + 1px `--border-strong` 테두리다(꺼짐은 투명 테두리 자리, 두 단서, T11.4) | — | — |
| Select의 펼친 목록(ADR-0804) | 목록 테두리 `2px solid CanvasText`(그림자가 사라진다), 가리키는 항목 `Highlight` 윤곽선, 고른 항목 체크, 꺼진 항목 글자 `GrayText` | 가리키는 항목 윤곽선 | — |
| 막힌 TextField·Select·꺼진 묶음의 라디오 | 테두리 `GrayText`, 선택 라디오 윤곽·점도 `GrayText`(켜진 것과 경계가 달라야 한다, DC-13 ④) | — | — |
| 오류 TextField·SecretField·Select(`aria-invalid="true"`) | 굵기로 가른다(DC-18 ①): 오류 `2px solid CanvasText`(늘어난 1px만큼 안쪽 여백 −1px, 글자 자리 ±0.5px) · 보통 1px `CanvasText` · 꺼짐 1px `GrayText`. 그림자·outline을 쓰지 않는다(포커스 링과 겹친다): 포커스된 오류 칸은 2px 테두리와 2px offset 링이 둘 다 보인다. 자리 글은 시스템 관례대로 `GrayText`(꺼진 칸 글자와 같은 색이라 경계 색이 둘을 가른다, DF-M04, `app.md` 구현 중 변경 159) | — | — |
| 다운로드 창(§2.49) | 트랙·설정 면 `1px solid CanvasText`, 고른 구간 안쪽 `Highlight` + 위아래 선 `CanvasText`, 손잡이 `ButtonFace` 면 + `ButtonText` 2px 테두리·홈, 넣은 구간 빗금 `GrayText`, 위치선 `CanvasText` + `Canvas` 윤곽(ADR-0082의 짝) | — | 손잡이·위치선에는 처음부터 전환이 없다 |
| Badge·Kbd·FieldRow 라벨 | `1px solid CanvasText`(배지·kbd), 라벨은 `CanvasText` | — | — |
| ReportBlock | 글자 `CanvasText`, 상자 없음 | 토큰이 처리 | 움직임 없음 |
| Spinner·Icon·DropOverlay | `currentColor`, 오버레이 `2px dashed CanvasText` | — | Spinner `animation: none`, 호 유지 |
| Skeleton·Toolbar | Skeleton은 테두리 없는 `CanvasText` 채움(ADR-0053, 꺼진 컨트롤·입력칸과 구별), 툴바 아래 `1px solid CanvasText` | — | 애니메이션이 없다 |
| WatchPanel 화면 | `1px solid CanvasText` 윤곽(`<video>`·열리는 중 자리) | — | 애니메이션이 없다 |
| EditorTimeline | 트랙 `Canvas` + `1px solid CanvasText`(흐림은 그리지 않는다), 띠·손잡이·범위 막대 구간 위치 `Highlight`, 손잡이 테두리 `CanvasText`, 지금 위치선·범위 막대 엄지 `CanvasText`, 화면 밖 손잡이 `Highlight` 면 + chevron `HighlightText` | 손잡이 모양·가장자리 chevron이 위치를 말한다(foundations §2.7) |
| Link | 글자 `LinkText` + 밑줄, 테두리·면 없음 | 토큰이 처리 | — |
| 포커스 링 | outline을 `Highlight`로 명시한다(2px, offset 2px. `.field-wrap` 겉 상자 링 포함, DC-11 ②) | — | — |

---

## 4. Worker 클래스 표

한 `ui.css`의 클래스를 서버 렌더 마크업에 그대로 쓴다. JS·인라인 style 없음(`worker` gate: CSP, 인라인 `style` 0개, `<style>` 0개).

| 컴포넌트 | 마크업 |
|---|---|
| Button | `<a class="btn btn-primary btn-lg">` `<button class="btn">` `<button class="btn btn-secondary tone-danger">` |
| TextField | `<input class="field">` + `<label for>`; 오류는 `aria-invalid` + `aria-describedby` → `.notice.notice-row.tone-danger` |
| Select | `<span class="select-wrap"><select class="select">…</select></span>`(Worker). 앱은 §2.5의 콤보박스 |
| RadioGroup | `<fieldset class="radiogroup"><label class="choice"><input type="radio" class="sr-only">…` |
| Disclosure | `<details class="disclosure"><summary>…</summary>…</details>` |
| Notice | `<div class="notice notice-inline tone-info" role="status">`, banner는 `<section aria-labelledby>` 안. 진행 표시(ProgressBar)는 없다 |
| EmptyState | `.empty.empty-panel` |
| Surface·SettingsRow | `.surface.surface-group > .row` |
| PageContainer | `.col`, 읽기 페이지 `.col.col-reading` + `html[data-scale="reading"]` |
| Badge·Kbd·Icon·AppMark | `.badge`, `<kbd class="kbd">`, `icon(name)`이 만드는 `<svg class="icon icon-md">`(path마다 `vector-effect`, 굵기는 CSS. 스프라이트·인라인 `style` 금지, `J-F-A3`), `.mark` |

---

## 5. 감사 결함 대조표

코드는 `docs/research/design-system.md` §4의 `A-PRIM-<코드>`·`A-FEAT-<코드>`다(§4에 없는 코드는 적용 PR이 코드에서 찾는다, 그 문서 §8.4). "해소"는 이 명세가 닫는 것, "→ 문서"는 다른 문서가 닫는 것, "보류"는 근거 부족으로 남긴 것.

### 5.1 audit-primitives

| ID | 결함 | 처리 |
|---|---|---|
| §1 rest 통과 | Select·Switch·SecretField가 HTML 속성을 못 받음 | 해소 §1(`...rest` 루트 통과 전 컴포넌트) |
| §1 테스트 6/20 | 단위 테스트 부족 | → `governance.md`(`frontend` 컴포넌트별 테스트 목록) |
| N1 variant/tone/kind 혼재 | | 해소 §1 |
| N2 info/accent 이름 혼재 | | 해소 §1(tone 넷, `accent`는 토큰 이름일 뿐) |
| N3 tone 집합 상이·Badge 종류+상태 | | 해소 §1·§2.12·§2.19(`kind`) |
| N4 size 기본값 반대·숫자/문자 | | 해소 §1.2(기본 `md`, 변환표 하나) |
| N5 크기 축 없음·Skeleton 숫자 | | 해소 §2.22 |
| N6 `ondismiss` | | 해소 §1(`onclose`) |
| N7 value/checked/selected/open·ProgressBar 단위 | | 해소 §1(`value` 통일, 0~100) |
| N8 onchange 시그니처 | | 해소 §1(`onchange(value)`) |
| N9 label/labelledby/title | | 해소 §1(`NameProps`) |
| N10 이름 미강제 | P0 | 해소 §1(타입) |
| N11 bindable 이중 채널 | | 해소 §1(`value` bindable + `onchange` 알림 하나씩, 의미 분리) |
| N12 라벨 키 | | 해소 §1(`id` 필수) |
| N13 `autofocus` 이름 충돌 | | 해소 §2.10(`primary`가 포커스, prop 없음) |
| N14 id 생성기 셋 | | 해소 §1(`$props.id()`) |
| N15 `el` | | 해소 §1 |
| B1 link+sm 특이도 | P0 | 해소 §2.1(`link` 폐지, ghost는 size별 명세) |
| B2 link 높이 가변 | | 해소 §2.1(ghost도 고정 높이) |
| B3 active secondary만 | | 해소 §0.3 |
| B4 loading 없음 | | 해소 §2.1 |
| B5 aria-disabled 차단 호출부 | | 해소 §2.1 |
| B6 간격 리터럴 | | 해소 §1.2·§2.1(토큰) |
| B7 굵기 500 | | 해소 §2.1(400, lg만 600) |
| B8 아이콘만 Button | | 해소 §2.1(타입 오류) |
| B9 kbd margin 꼼수 | | 해소 §2.1(Kbd 힌트가 단추 밖 형제, ADR-0054) |
| T1 invalid가 hover에 덮임 | P0 | 해소 §0.3·§2.3(입력칸 hover 없음) |
| T2 invalid 색만 | | 해소 §0.3(describedby 필수) |
| T3 readonly = disabled 모양 | | 해소 §0.3 |
| T4 포커스 규칙 중복·`:focus` 테두리 | | 해소 §0.3(전역 한 줄) |
| T5 라벨·도움말·오류 묶음 없음 | | → `patterns.md`(폼 행) + §2.17 |
| T6 mono가 글자 크기 변경 | | 해소 §2.3(`mono` 없음, SecretField만 mono) |
| T7 value 기본값 | | 해소 §2.3(`value` 필수 string) |
| T8 placeholder 색 | | 해소 §2.3(`--fg-muted` 4.5:1, 라벨은 별도 요소 HIG `E-APPLE-27`) |
| S1~S7 Select | | 해소 §2.5 |
| SF1 토글 이중 상태 | P0 | 해소 §2.4 |
| SF2 높이 어긋남 | | 해소 §2.4 |
| SF3 label→aria-label만 | | 해소 §1(`NameProps`) |
| SF4 비활성에서 토글 | | 해소 §2.4 |
| I1~I4 IconButton | | 해소 §2.2(I3 크기 근거: §1.2) |
| SW1 disabled+checked | P0 | 해소 §2.6 |
| SW2~SW6 | | 해소 §2.6·§1 |
| R1 disabled 없음 | | 해소 §2.7 |
| R2 네이티브 아님·대화형 자손 | | 해소 §2.7 |
| R3 포커스·선택 겹침 | | 해소 §2.7(outline은 행, 그룹 테두리 없음) |
| R4 selected 인덱스 | | 해소 §1 |
| R5·R6·R7 | | 해소 §2.7(R7 방향키 즉시 선택은 네이티브 관례로 명시) |
| BG1~BG3 | | 해소 §2.19 |
| A1~A10 알림 | | 해소 §2.12·§2.13(A10 폭: 토스트는 열 폭, 대화상자 `--dialog-w`, 메뉴 내용 폭) |
| D1 inert·트랩 | | 해소 §2.10(`inert`) + `focus.ts` 선택자 보강 → `governance.md` 테스트 |
| D2 describedby 항상 | | 해소 §2.10 |
| D3 패딩 비대칭 | | 해소 §2.10(20 균일) |
| D4 h2 고정 | | 유지(대화상자는 늘 h1 아래, `patterns.md` 헤딩 구조) |
| D5 버튼 순서 | | 해소 §2.10(`[secondary][primary]`, danger는 왼쪽 끝) |
| D6 outline:none 복붙 | | 해소 §0.3(`[tabindex="-1"]` 한 줄) |
| M1~M6 Menu | | 해소 §2.9 |
| DS1 애니메이션 명세 불일치 | | 해소 §2.8(전환 없음으로 명세 수정) |
| DS2~DS5 | | 해소 §2.8 |
| P1~P6 ProgressBar | | 해소 §2.20(P2 striped→`state`, P3 reduce display:none 폐기, P4 애니메이션 없음·`--progress-tween`) |
| SP1·SP2 | | 해소 §2.21 |
| SK1·SK2 | | 해소 §2.22(반짝임 폐기) |
| K1·K2 | | 해소 §2.23 |
| IC1·IC2 | | 해소 §2.24(`focusable="false"`는 두지 않는다) |
| F1 forced-colors 링 소멸 | P0 | 해소 §0.3 |
| F2~F7 | | 해소 §0.3 |
| X1~X14 | | X1·X2·X3·X4·X5·X6·X7·X8·X9·X10·X11·X12 해소(각 절). X13 보류(HIG 스위치 글자 없음, D62에서 켜짐 식별 관찰). X14 해소 §3 |

### 5.2 audit-features

| ID | 결함 | 처리 |
|---|---|---|
| A1~A7 정렬선·헤더 | | 해소 §2.18·§2.28(열 하나, 툴바 `.col`, [⚙] 자리 유지). A2 특이도 버그는 폭 쿼리 금지로 구조 소멸 |
| B1~B5 수직 리듬·광학 보정 | | → `patterns.md`(부모 `gap` 소유). B5 보정 꼼수는 §2.1 ghost 패딩 6·§2.2 정사각으로 규칙화 |
| 1-3 폭 상수 | | 해소 §2.18(열 둘 + `--dialog-w`)·§2.26(`--label-w`) |
| C1 InlineAlert info 미사용·ConflictNotice 직접 구현 | | 해소 §2.12 |
| C2 warn에 role=alert | P0 | 해소 §2.12 |
| C3 톤 기준 | | 해소 §2.12 |
| C4 한 문장을 600 제목으로 | | 해소 §2.12 |
| C5 오류 3단 6곳 복사 | | 해소 §2.14 |
| C6·C7 동작 버튼 위치·종류 4종 | | 해소 §2.12 |
| C8 info 아이콘 색 | | 해소 §2.12 |
| C9 성공 글자색만 | | 해소 §2.12(`neutral` + `circle-check` + 글자) |
| C10 Banner warning 없음 | | 해소 §2.12 |
| C11 토스트 대상 표 없음 | | → `patterns.md`(알림 위계 표) |
| D1 테두리+면 8곳 | | 해소 §2.16 |
| D2 EmptyState 없음 | | 해소 §2.15 |
| D3 `:global` 공급 | | 해소 §0.2·§2.17 |
| D4 설정 행 3번 복사 | | 해소 §2.17 |
| D5 Disclosure 제목 요소 없음·8px 어긋남 | | 해소 §2.8(summary 안 h2, 패딩 12 = 행과 같음) |
| D6 라디오 두 종류 | | 해소 §2.7(ConflictNotice 선택지도 RadioGroup) |
| D7 라벨 요소 혼용 | | 해소 §2.17(`labelId`) |
| D8 suffix 입력 | | → `patterns.md`(파일 이름 행) |
| D9·D10 하드코딩 크기·Spinner 크기 기준 | | 해소 §1.2·§2.21 |
| D11 primary 둘 | | 해소 §2.1 |
| D12 아이콘 유무 혼재 | | → `patterns.md`(행 버튼 표, 은유 표는 foundations §9.1) |
| E1~E9 글자 위계 | | E2·E5 해소 §2.17·§2.15. 나머지 → `foundations.md §3.2`(척도)·`patterns.md` |
| F1 로딩 5종 | | → `patterns.md`(§2.21·§2.22가 수단을 준다) |
| F2 설정 가짜 기본값 | | → `patterns.md`(Skeleton `control`) |
| F3 빈 상태 규칙 | | 해소 §2.15 |
| F4 빈 상태 높이 | | → `patterns.md` |
| F5 오류 위치 | | 해소 §2.14 규칙 + `R7` |
| F6 오류 동작 유무 | | → `content.md`(errorCopy actions) |
| F7 비활성 표현 혼재 | | 해소 §0.3 |
| G1 `drop` 과적 | | 해소 §2.25 + foundations §9.1 |
| G2 알림 아이콘 16/20 | | 해소 §2.12(variant가 정한다) |
| G3 아이콘 색 역할 | | 해소 §2.12 |
| G4 상태 아이콘 일부만 | | → `patterns.md`(행 상태 어휘, 아이콘 슬롯 고정) |
| G5 크기 규칙표 | | 해소 §1.2 |
| G6 `x` 겸용 | | 해소 §2.2 |
| G7 계정 메뉴 아이콘 | | 해소 §2.28(UI 개편 DC-03: 계정 메뉴를 없애고 ghost 계정 단추로 바꿨다. 옛 해소 §2.9 `trigger="text"`는 삭제) |
| R1~R9 반응 | | → `patterns.md`·`foundations.md §8`(분기 600 하나). R4·R5 해소 §2.17·§2.12(wrap) |
| H1 미정의 토큰 | | → `design-tokens`(미정의 0) |
| H2·H3 리터럴 | | 해소 §0.2(ui.css 리터럴 0) + `patterns.md` |
| H4 keyframes 중복 | | 해소 §2.9·§2.13(모션은 토큰 + 두 전환만, keyframes는 Spinner 하나) |
| S1~S18 명세 차이 | | S3·S4·S5·S6·S7·S8·S12·S15 해소(각 절, S4는 §2.27). S2·S9·S10·S13·S14·S16·S17 → `patterns.md`. S18 범위 밖 |
| §10 1~7 명세 모순 | | 1·5 → `foundations.md §3.2`(라벨 층 = caption 600 그룹 머리). 2 해소(`fg-disabled` 비활성 전용). 3 해소 §2.2. 4 해소(2px 반단계 격자, foundations §4). 6 → `patterns.md`. 7 해소 §2.10 |
| J1 버튼 순서 | | 해소 §2.10 |
| J2 취소 계열 라벨 4종 | | → `content.md`(대화상자 라벨 표) |
| J3 파괴 판단 | | 해소 §2.11(되돌릴 수 없는 것만 `destructive`) |

---

## 6. 편집에서 닫은 것(2026-10-10)

초안이 §6·§7에 남긴 충돌·요청은 모두 처리됐다. 남은 [잠정]은 §2.10(네이티브 `<dialog>`)·§2.2(글리프 안쪽 여백)·§3(일시정지 `GrayText`)뿐이고 각각 확인 방법을 같은 줄에 적었다.

| 초안 항목 | 처리 |
|---|---|
| `tone`에 `info` 있음 | README D35가 넷으로 확정 |
| `checked` 미사용, ProgressBar `state` 축 | D35에 반영 |
| `design/ui.css` 파이프라인 | foundations 머리·governance §1 |
| FieldRow 라벨 `--fg` | §2.26 신설, patterns §6.2와 같음 |
| Skeleton 반짝임·Disclosure 전환 폐기 | `ui-visual.md`가 스텁이라 상대 문장이 없다 |
| `--motion-spin`·`calc()` 정책·forced 행·`<select>` 행간 | foundations §7.1·§4·§2.7·§3.2 |
| 로그아웃 확인 없음(초안 §2.11) | README D36·content §5.3대로 대화상자 있음으로 통일 |
| 유령 버튼 글자 `--accent-ink` | `--fg`로(README D21) |

---

## 7. 구현 중 변경(이 문서와 `design/ui.css`가 다르게 정한 것)

적용 단계 (a)가 `design/ui.css`를 쓰며 고른 것이다. 번호는 적은 순서이고 `ui.css`가 코드 기준이다.

1. **`.col`은 PageContainer처럼 세로 패딩(16/32)을 갖는다.** 툴바·토스트 띠·Worker 헤더 안의 `.col`은 `.toolbar > .col, .toaster > .col, .site-header > .col { padding-top: 0; padding-bottom: 0 }`로 덮는다. 명세가 `.col`을 PageContainer와 Toaster에 같은 클래스로 쓰라면서 세로 패딩이 서로 달라서 이렇게 풀었다.
2. **메뉴·토스트·대화상자의 등장·퇴장 전환은 `ui.css`에 없다.** `@starting-style`이 금지이고 `@keyframes`는 Spinner 하나뿐이라 CSS만으로는 못 한다. 그래서 `--motion-base`·`--motion-slow`·`--ease-in` 사용처가 `ui.css`에 없고 DT3 허용 항목이다. (b)에서 컴포넌트가 처리하거나 ADR이 필요하다(governance §12 단계 메모).
3. **속성 훅 두 개.** `.progress[data-instant]`는 값이 줄 때 전환을 끈다(D23). `.menu[data-placement="top"]`는 메뉴를 위로 뒤집는다(M3). 진행 막대 상태는 `.fill.paused` 클래스 대신 `.progress[data-state=…]`로, 총량 모름(null)은 `:not([aria-valuenow])`로 읽는다. `--p`는 `var(--p, 0)` 폴백을 둔다.
4. **SecretField의 안쪽 입력칸은 `outline: none`을 못 쓰므로** `outline-color: transparent`로 이중 링을 막고 링은 `.field-wrap:has(input:focus-visible)`에 그린다.
5. **스위치 비활성 테두리는 box-shadow가 아니라 `::before`의 1px `--separator`**로 그린다(DL9가 box-shadow를 막는다). forced-colors도 같은 `::before`를 쓴다. 라디오 선택 행의 forced-colors 윤곽은 `Highlight` 1px이고 포커스 윤곽 2px 규칙을 뒤에 다시 선언한다. Spinner는 `--motion-spin` + `linear infinite`, reduce에서 `animation: none`이다.
6. **`.empty .steps`의 세로 배치는 컴포넌트 측정(`data-layout`)으로** 정한다(폭 `@media`·`layout.css` 규칙 없음, UI 개편 DC-23 23-3·app.md 구현 중 변경 176). 대화상자는 flex 열이고 본문만 스크롤되며(`max-height: calc(100% - 2 * var(--edge))`) 위험 secondary는 뒤따르는 primary의 `margin-inline-start: auto`로 왼쪽 끝에 떨어진다(감기면 두 버튼이 같은 끝 열에 쌓인다, §2.10). `.card-footer`는 `position: sticky; bottom: 0`에 면(`--surface`)과 아래 모서리 반경을 준다(foundations §8, 520 높이).
7. **클래스 표에 없는 `.row-main`(라벨과 도움말을 묶는 칸)과 `.choice-description`을 더했다.** 마크업상 필요하다. Notice 톤 색은 `:where(.notice).tone-*`로 특이도를 낮추고 `.notice-row`·`.notice-toast`를 뒤에 둬서 이기게 했다.
8. **`ui.css`에 넣지 않은 것**(feature 몫): `.btn-block`·`.login-*`·`.job*`·`.urlbar`·`.section-head`·`.group-head`·`.segment`·`.code`·`.percent`와 Worker 전용 규칙(`.site-*`·`.cta` 등)은 (c)·(e)의 몫이다. 전역 규칙(`box-sizing`·`html { font-size: 16px }`·`body`·`body.web`·마진 리셋·`font: inherit`·`:focus-visible` 전역 한 줄·글자 유틸·`.sr-only`)과 `cursor`·`user-select` 선언 전부(DX2)도 넣지 않았다. (b)의 `app.css`가 가져가야 하고 `.field`·`.select`의 텍스트 커서와 선택 가능 여부도 거기서 정한다.
9. **hover는 유령 버튼·아이콘 버튼·메뉴 항목에만 있다.** 옛 참조의 `.row-recent:hover`·`.disclosure-inline > summary:hover`·`.site-nav a:hover`는 뺐다. 아이콘 버튼 열림 상태는 `aria-pressed`·`aria-expanded`·`aria-current="page"` 셋 모두 `--surface-2`다.
10. **(b) 등장·퇴장 전환은 ADR 없이 `data-motion="enter"|"leave"` 속성 훅 + transition으로 했다**(7-2 해소). 메뉴는 등장만, 토스트·대화상자는 등장·퇴장이다. 숫자 타이머 없이 `transitionend`로 떼고, 전환 시간이 0(또는 움직임 줄이기)이면 즉시 뗀다. `--motion-base`·`--motion-slow`·`--ease-in`은 이 훅이 쓴다.
11. **(b) 어휘의 원천 `ui/vocab.ts`는 컴포넌트마다 `<이름>_VARIANT` 배열을 두고 메뉴 트리거 배열을 더했다.** `NameProps`·`InvalidProps`·`Action`(= `DialogAction` = `NoticeAction`) 타입도 여기 있다. 컴포넌트는 리터럴 유니온을 새로 쓰지 않고 여기서 import한다.
12. **(b) Dialog의 `primary`·`secondary`에 `loading?: boolean`을 더했다**(진행 중인 창 닫기). 열린 동안 `.scrim`을 `body` 직속으로 옮기고 body의 다른 자식에 `inert`를 건다(닫으면 원래 값 복원). 둘째 대화상자는 먼저 것이 닫힐 때까지 대기열에서 기다린다.
13. **(b) Notice의 role은 모든 variant에서 `.notice-text`에 둔다**(§2.12는 banner만 안쪽 글자 요소라 했다. 동작 버튼이 라이브 영역에 들어가지 않게 규칙을 넓혔다). banner의 `aria-labelledby`는 제목이 없으면 본문 요소를 가리킨다.
14. **(b) ErrorAlert는 만들지 않았다.** `errorCopy` 모양(detail·helpId·NoticeAction)이 (d)에서 정해지므로 (d)가 만든다. 그때까지 불러오기 실패는 Notice `tone="danger"` + actions다.
15. **(b) 토스트 store는 `push(message, kind, opts)`와 `ToastItem { kind, message, action: { label, run } }` 모양을 유지하고 표시 때 tone·icon으로 바꾼다**(`success`·`copied` → neutral + `circle-check`). `items`는 보이는 것 + 대기열(보일 순서)이고, 새 토스트에 대체된 정보 토스트는 빠진다.
16. **(b) SecretField 토글의 고정 라벨은 지금 deck의 `settings.cookie.show`를 쓴다.** DropOverlay 라벨은 `url.dropHere`다(§2.27의 `url.dropHere`는 없는 키). 키 이름 정리는 (d)다.
17. **(b) `ui/DropOverlay`는 표시만(`open`) 맡고 끌기 이벤트 처리는 `receive/DropOverlay.svelte`에 남는다.** Toolbar는 `start`·`end` snippet 두 칸이다. AppMark는 만들지 않는다(README D26: 마크가 나오기 전까지 없다).
18. **(b) `app.css`의 `.sr-only`는 1px 리터럴 대신 `--space-2` 상자를 `clip-path`로 자른다**(DL2). `.tnum`은 `.num`으로 바꿨다. 화면 제목 포커스 끄기는 `[data-focus-container]`로만 한다(7-8의 전역 규칙을 `app.css`가 가져갔다).
19. **(b) Icon의 기본 크기는 `md`다**(숫자 size·`label` prop 없음, 늘 `aria-hidden`). Lucide 1.48.0을 벤더링하며 circle·rect·line을 path d로 바꿨다(`.icon path`만 굵기를 받는다). 고지는 `licenses/lucide.txt`다.
20. **(b) `ui.css`는 `main.ts`가 전역 import한다.** 기능 컴포넌트의 지역 클래스가 `ui.css`와 겹치면(`row`·`actions`·`field`·`empty`·`notice`·`icon`·`mark`·`steps` 등) 사용처가 접두를 붙여 피했다(`srow`·`cacts`·`cfield`·`hsteps`·`name-row`·`card-acts`·`list-empty`·`skel-card`·`video-card`·`conflict` 등). (c)가 지역 `<style>`을 걷으며 이름을 다시 본다.
21. **(b) Button은 `loading`이거나 `aria-disabled="true"`면 `preventDefault` 하고 `onclick`을 부르지 않는다**(포커스는 유지). primary에는 `disabled`를 줄 수 없고(타입이 막는다), 막고 싶은 곳은 `loading` 또는 `aria-disabled`를 쓴다. 아이콘은 `.btn-label` 안에 둔다. 불러오는 중 글자는 `visibility: hidden`이 아니라 `opacity: 0`으로 숨긴다(접근 이름이 지워져 axe `button-name`에 걸렸다). `size`는 `sm`·`md`·`lg`, `lg`는 아이콘과 함께 쓰지 못한다(판별 유니온).
22. **(b) TextField·SecretField는 조합 입력(IME) 중 `onchange`를 부르지 않고 `compositionend`에서 한 번 부른다.** 브라우저가 마지막 input을 `isComposing`으로 보내 최종 값을 놓칠 수 있어서다. SecretField는 `id`를 받지 않는다(라벨은 `labelledby`로 잇는다). Disclosure의 `onchange`는 toggle 이벤트의 `open`이 prop과 다를 때만, 곧 사용자가 바꿀 때만 부른다. Select의 `{#each}` 키는 `option.value`다.
23. **(b) Menu의 `label`은 §1 표(`NameProps`)와 §2.9(`label: string`)가 달라 `Extract<NameProps, { label: string }>`로 둘을 만족시킨다.** `trigger="text"`의 트리거는 보이는 글자가 이름이고 `label`은 패널 이름만 맡는다. 위험 항목 앞 구분선은 `<hr class="menu-separator">`다.
24. **(b) 진행 막대 `.progress`는 `flex: 1 1 auto`다**(§2.20의 `flex: 1`을 정정). `flex: 1`은 `flex-basis: 0`이라 세로로 쌓이는 곳에서 높이 6이 무너졌다. ProgressBar의 `state` prop은 `$state` 룬과 이름이 겹쳐 안쪽에서 `progressState`로 받는다. `value`는 0~100으로 자르고 내린다.
25. **(b) EmptyState는 `panel`에도 `empty-<variant>` 클래스를 붙인다**(패딩이 variant 규칙에 있다). `.row-main`은 세로 flex에 `gap: var(--space-4)`이고 `.row-help`는 자체 위 여백이 없다(§2.17의 "라벨 아래 `--space-4`"를 이 gap이 맡는다). RadioGroup의 `description`은 명세에 자리가 없어 라벨 아래 줄·caption 크기(12px)로 두고 글자 시작을 라벨에 맞춘다(`.choice`는 `flex-wrap`, `.choice-description`은 `order: 1`·너비 100%).
26. **(b) Toast·Notice 세부.** 새 토스트가 오면 보이는 것과 대기열의 정보·완료 토스트가 함께 빠진다(danger·action이 있는 것은 순서대로 남는다). 타이머는 보이는 토스트에만 걸리고 danger는 없으며, 재개(`resume`)는 처음부터 다시 센다. hover·focus 중 하나라도 있으면 멈춘다. 동작 버튼은 3개까지 보이고 닫기 버튼은 `.notice-actions` 안에 둔다(`margin-inline-start: auto`). inline·banner에도 `notice-<variant>` 클래스를 늘 붙인다. Notice는 `HTMLAttributes` 전체가 아니라 `id`·`class`·`aria-describedby`·hover/focus 이벤트·`data-*`만 통과시킨다(전체를 곱하면 `svelte-check`가 타입을 풀지 못했다). 등장·퇴장 도우미 `enterMotion`/`leaveMotion`은 `focus.ts`에 있다. 퇴장은 `transitionDuration`이 비었거나 0이면 즉시 끝낸다.
27. **(b) 갤러리의 범위는 `ui/` 매트릭스 17섹션과 아이콘 시트다**(governance §10 (c) 완료 조건이 네 화면·로그인·Windows 고정 데이터를 맡는다). 열린 대화상자 4종(confirm·danger·custom·loading)과 열린 메뉴는 섹션 스냅샷에 넣지 않고(inert·포커스 규칙과 섞이지 않게 갤러리에 정적 열린 변형을 두지 않는다) `e2e/shots.spec.ts`가 트리거를 눌러 연 뒤 `dialog-open-<변형>-<테마>`·`menu-open-<테마>`로 찍는다(라이트·다크·forced-colors, 해소). `gallery.spec`도 대화상자 4종·메뉴 트리거 4개를 라이트·다크로 열어 axe로 본다. Menu는 섹션에서는 닫힌 채로 그린다. Button의 무공백 긴 견본은 라벨 `nowrap`(§2.1) 때문에 뺐다.
28. **(b) forced-colors에서 primary 버튼이 Chromium 에뮬레이션으로 흰 사각형처럼 보여도 규칙은 §3(`Highlight`/`HighlightText`) 그대로 둔다.** 반투명 Highlight 에뮬레이션 때문으로 추정하고, Windows 실기 확인이 남았다(platform.md 과제).
29. **(b) 이월.** `NoticeAction`에 `loading`이 없어 UpdateBanner의 [지금 업데이트]는 눌러도 막기만 하고 `aria-disabled`를 못 준다. `copyReport`가 경로 경고 직후 `copied`를 push해 경고가 바로 대체된다. `kindLabel`·`isAccentAction`은 쓰는 곳이 없다. `useDelayedLoading` 훅이 없어 갤러리가 지역 상수로 우회했다. 모두 (c)·(d)에서 닫는다.
30. **(c) Toast는 닫힌 까닭을 알린다.** `toast.push(msg, kind, { action, timeout, onclose })`의 `onclose(reason)`은 목록에서 빠질 때 한 번 불리고 `reason`은 `'action' | 'dismiss' | 'timeout' | 'replaced' | 'clear'`다. `ui/Toast.svelte`·`app/Toaster.svelte`가 `onclose(reason?)`로 까닭을 넘긴다(`toasts.dismiss(id, reason)`). 지연 삭제(patterns §17-23)는 `reason !== 'action'`일 때만 확정한다. 동작이 있는 토스트는 대체되지 않고 줄을 선다.
31. **(c) `OverwriteDialog`(D7)와 `LogoutDialog`(D4)는 `components/app/`에 둔다.** `OverwriteDialog`는 props `{ open, name, busy?, onconfirm, onclose }`이고 오른쪽 primary [그대로 두기](`dialog.overwrite.keep`), 왼쪽 secondary danger [덮어쓰고 받기](`dialog.overwrite.confirm`)다. 카드와 건너뜀 행이 각자 하나씩 둔다. `LogoutDialog`는 오른쪽 primary [로그인 유지](`dialog.logout.cancel`), 왼쪽 secondary neutral [로그아웃](`dialog.logout.confirm`)이고 App이 하나만 마운트한다. 로그아웃은 툴바 계정 Menu와 설정 계정 행이 `ui.logoutConfirm = true`로 요청한다. 로그인 화면이 열린 동안은 D3·D5와 같이 끈다. 대화상자 여섯 종(D1·D2·D3·D4·D5·D7)은 모두 "오른쪽 끝 = 안전 = 채움 = Enter = 첫 포커스"다.
32. **(c) `useDelayedLoading(() => busy)`가 `{ visible }`를 돌려준다**(`app/src/lib/useDelayedLoading.svelte.ts`, 컴포넌트 초기화 중에 부른다). `LOADER_DELAY_MS`(300) 뒤에 보이고 한 번 보이면 `LOADER_MIN_MS`(400)는 유지한다. 기능 컴포넌트의 `<Spinner>`·`<Skeleton>`은 반드시 이것을 거친다(DX10: 파일 스크립트에 `useDelayedLoading` 글자가 있어야 한다).
33. **(c) §7-29 이월의 해소.** (가) `NoticeAction`에 `loading?: boolean`을 더했다(`vocab.ts`·`Notice.svelte`). UpdateBanner [지금 업데이트]가 `aria-disabled`·loading을 받는다. (나) `copyReport`는 경로가 들어 있으면 `toast.copied` 대신 `toast.reportHasPath`(정보) 한 장만 낸다(한 사건 한 토스트). (다) `kindLabel`은 최근 영상 둘째 줄이 쓰고 `isAccentAction`은 레일 제거로 지웠다. (라) 갤러리의 가짜 `useDelayedLoading` 두 곳(`ButtonsSection`·`DisplaySections`)을 진짜 훅으로 바꿨다. 지역 클래스 접두(7-20)는 기능 컴포넌트가 지역 `<style>`을 걷으며 대부분 ui.css 클래스로 대체했다.
34. **(c) 열린 이월.** 툴바 계정 Menu 트리거에는 말줄임이 없다(`Button`이 nowrap·`flex: none`이고 `max-width`에 쓸 토큰이 없다). `Disclosure`의 섹션 변형은 상자 안 패딩 12가 있어 목록 용도에는 어색하다. 모두 (d)·후속 정리에서 본다. (`ui/Dialog`의 `.dialog-body`는 넘칠 때만 `tabindex=0`을 받도록 `ResizeObserver`로 갱신해 해소했다.)
35. **(c) 시각 대조 보정.** (가) `RadioGroup`에 `tail` 스니펫을 더했다: 라벨 바로 뒤 보조 글자(`.choice-tail`)로, 화질 행의 fps·`quality.best`가 여기 들어가고 오른쪽 `trailing`은 크기만 둔다. (나) `.btn.btn-inline`(밑줄)을 더했다: 문장 속 링크형 버튼(로그인 거부의 "다른 계정으로 로그인")이 색만으로 구별되지 않게 한다(WCAG 1.4.1). (다) forced-colors에서는 `.edge-start`·`.edge-end` 끝자리 보정을 0으로 접는다(테두리가 생겨 상자가 열 밖으로 나오지 않게). (라) 배너 아래 8(`AppBanners`의 `.banner-slot`)과 입력줄 아래 카드까지 24(`InputPanel`의 `.card-slot`)를 둔다: 세로 예산 "배너 +48"·"입력줄 28 + 8 + 24"의 간격이다. 720×520 최악 조합의 [받기]는 sticky 바닥줄이라 뷰포트 안에 남는다(예산 506은 sticky가 없을 때의 자연 위치다). e2e 갤러리 spec(screens)이 두 여백 값을 잰다.
36. **(c) 최종 시각 판정 보정 6건.** (가) `Disclosure`에 `variant="group"`을 더했다(`vocab.ts`): 목록 그룹 머리용이다. 네이티브 `<details>`가 아니라 `<h3><button aria-expanded aria-controls>`(삼각형 왼쪽, caption 12/600 `--fg-muted`, 상자 없음, 머리 줄 전체가 토글)이고, 접힌 동안에도 `children`을 그린다(완료 그룹의 최신 5개 미리보기는 펼침과 같은 그룹 `Surface` 안이라 호출부가 `open`으로 개수를 정한다). `.disclosure-group`·`.disclosure-toggle`. 완료 그룹은 이것으로 바꿨고 `.preview`·`.in-fold` 지역 CSS(이월 34의 음수 margin)는 없어졌다. (나) `RadioGroup`에 `variant="list"|"inline"`을 더했다(`vocab.ts`, 갤러리 inline 줄): inline은 `.radiogroup-inline`(행 방향, 간격 `--gap-sibling`, 좁으면 줄바꿈)이고 설정 › 보기의 글자 크기·모양(Linux)이 쓴다(patterns §14.4 한 줄). (다) 로그인 화면의 링크형 버튼(처음 로그인 [개인정보 처리방침], pending·stuck [로그인 주소 복사], 표의 `link` 변형)은 `.btn-inline`(밑줄)을 받는다(§7-35 (나)와 같은 규칙, WCAG 1.4.1). (라) [받기]는 글자만이고(download 아이콘 제거), 작업 행 [취소…]·[취소]에도 x 아이콘이 없다(작업 동작 아이콘 표에서 `cancel` 삭제. foundations §9.1: download 모티프는 앱 마크·드롭 오버레이만, 취소는 글자). (마) 작업 행 퍼센트 칸은 400이다(§3.2에 굵기 지정이 없고 목업이 400). (바) forced-colors에서 `summary`가 LinkText로 나오지 않게 `.disclosure > summary`·`.disclosure-toggle`을 `ButtonText`로 고정했다.
37. **(d) 컴포넌트 구조는 바뀌지 않았다.** 문구 단계가 `ui/`와 `ui.css`를 건드린 곳은 없다. `DropOverlay`의 라벨은 `url.dropHere`(옛 drop.hint 이름은 content §15.1이 정정했다). 작업 행 접근 이름은 `aria-label={job.title}` 그대로다(`content.md` §19-20).
38. **(①-6, 앱 app.md 구현 중 변경 84) ErrorAlert의 L2를 Notice `help` prop으로 그린다.** 따로 `ErrorAlert` 컴포넌트를 두지 않은 지금 구조에서 L2 "도움말 보기: {주제}"를 그리는 가장 작은 자리다. `help`가 있으면 Notice 루트의 마지막 자식 `div.notice-help`(`flex: 1 0 100%`, 본문 열에 맞춰 `padding-inline-start: calc(var(--icon-md) + var(--space-8))`) 안에 Button `ghost sm` + `edge-start btn-inline`(로그인 화면 [개인정보 처리방침]과 같은 링크형) 하나를 둔다. 동작 버튼 줄(`.notice-actions`)과 라이브 영역(`.notice-text`) 밖이라 버튼 수(≤ 3)에 들지 않고 낭독에 섞이지 않는다. `row`에는 타입으로 없다.
39. **(D69, 앱 app.md 구현 중 변경 128) Notice에 `details` 슬롯을 더했다.** 새 버전 배너가 "이번 버전에서 바뀐 점" 접는 목록을 동작 줄 아래에 두는 자리다. `details`가 있으면 Notice 루트의 `.notice-actions` 뒤·`.notice-help` 앞 자식 `div.notice-details`(`flex: 1 0 100%`, `help`와 같이 본문 열에 맞춘 `padding-inline-start`)에 그린다. 라이브 영역(`.notice-text`) 밖이라 펼치고 접어도 알림이 다시 읽히지 않고, `row`에는 타입으로 없다. 원천은 `design/ui.css`의 `.notice-details`다. forced-colors는 기존 Disclosure 행(§3)이 덮는다.
40. **(UI 개편 M1, DC-09·DC-12) 대화상자 첫 포커스 링과 forced 막.** Dialog에 `opener`(`DIALOG_OPENER` = `user`·`app`)를 더했다. 앱이 연 대화상자(CloseGuard D1·LegacyFound D3)는 첫 포커스에 `data-focus-ring`을 달아 링을 강제한다(표식 이름은 구현이 정했다. 불리언 prop은 DP2가 막아 어휘 prop으로 했다). forced에서 `.scrim`은 칠하지 않는다(`background: transparent`, 알파 0). 대화상자 2px `CanvasText` 테두리와 뒤 `inert`는 이미 있었다. 상태 아이콘은 forced에서 `.notice > .icon { color: inherit }`. 갤러리 대화상자 줄은 `DIALOG_OPENER:user`·`app` 두 줄로 나뉘고 [진행 중 대화상자](창 닫기 꼴)가 `app` 예다.
41. **(UI 개편 M1, DC-86) 글자를 품은 컨트롤의 위아래 여백.** `.btn`·`.btn-sm`·`.btn-lg`·`.field`·`.field-wrap > input`·`.select`의 `padding-block`은 `calc((높이 토큰 - 행간 토큰) / 4)`이다(foundations §5.1·§12-30, DL15). `.field-wrap`은 테두리 상자에 [보기] 아이콘 단추(`--control-h-sm`)가 들어 있어 상자 대신 안의 입력칸이 여백을 갖는다(상자에 두면 단추 때문에 기본 높이가 28을 넘는다). `.select-wrap`이 부모에 늘어나면 `.select`도 따라 는다(`flex: 1 1 auto`, 화살표가 상자 밖에 남던 하네스 `layout/select-arrow`). `.select` 오른쪽 여백은 화살표 아이콘 토큰으로 잰다(`calc(8 + --icon-sm + 8)`, 기본 32 그대로): 아이콘이 글자 크기를 따라 커지므로 고정 32면 큰 글자에서 화살표가 글자 자리에 들어온다. 카드 제목은 `app.css` `.clamp-2`로 두 줄이고 큰 글자에서 풀린다(ADR-0702).
42. **(UI 개편 F3-M4, DC-F3.3·DC-F3.11, app.md 구현 중 변경 168·169) 새 부품 ReportBlock과 forced의 inline 펼침.** §2.35를 더했다(문자열 하나만 받는 읽기 전용 고정폭 블록, 갤러리 섹션 `report-block`). forced-colors에서 `.disclosure` 전부에 주던 1px 테두리를 `inline` 변형에서는 뺐다(보통 때 상자가 없는데 forced에서만 상자가 되어 글자가 왼쪽 변에 닿았다, 하네스 `text-inset/touch`). 이 레인의 지시로 ADR 대신 app.md 구현 중 변경에 적었다(AF-06~AF-09). 갤러리 `disclosure-forced`·`report-block-*` 기준선은 Linux CI에서 받는다.
43. **(UI 개편 M14, DC-64·DC-25, app.md 구현 중 변경 183·185) Notice 동작 `blocked`·`describedby`, ProgressBar `valuetext` 선택, 배너 모양 어휘.** `NoticeAction`에 `blocked`(라벨 그대로 `aria-disabled`, 회전·`aria-busy` 없음, DC-13 ① 흐린 모양)과 `describedby`(`aria-describedby`)를 더했다: 받는 중 [지금 업데이트]가 쓴다. `loading`은 눌린 동작이 진행 중일 때만(회전). ProgressBar `valuetext`는 값을 알고 이름이 그 값을 말하면 뺄 수 있다(§2.20, T64.2). `vocab.ts`에 배너 모양 배열(톤-동작 수(link = 도움말 링크)-✕ 유무)를 더하고 갤러리 `notice` 절이 값마다 견본 하나를 둔다. 같은 절에 `ui/Toast` 견본(완료·오류·긴 이름, 흐름 안·움직임 0), `toolbar` 절에 세 구성(홈·설정·로그인) × 계정 이름 짧은·긴 것을 더했다. 기준선은 Linux CI에서 받는다.

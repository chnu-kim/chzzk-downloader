# Phase 2 앱 설계 (Tauri 셸 + Svelte 화면, 확정안)

UX 설계안과 셸 아키텍처 설계안을 대조해 판정한 Phase 2의 기준 문서다. 기준은 `docs/ROADMAP.md`, `docs/design/core.md`(§3 공개 API와 "구현 중 변경" 7·12·27·33·35·47·52), `docs/research/stack.md`, `docs/research/chzzk-oauth.md`(Phase 3 자리), 그리고 `crates/core/src/lib.rs`가 실제로 재노출하는 API다. 코어 API는 바꾸지 않는다. 설계와 다르게 구현한 것은 이 문서 끝 "구현 중 변경"에 번호를 붙여 적는다.

## 0. 판정 요약

| 주제 | 결정 | 한 줄 근거 |
|---|---|---|
| 프런트 형태 | **순수 Vite + Svelte 5 + TS**. SvelteKit은 쓰지 않는다 | 화면이 한 창에 뷰 3개(홈·설정·로그인)라 라우터가 필요 없다. kit 3.0.0·adapter-static 4.0.0이 2026-10-01에 나와 템플릿(kit ^2.65)과 어긋나므로 어느 쪽을 골라도 템플릿을 그대로 따를 수 없다(2026-10-05 npm 확인) |
| Rust 배치 | **`crates/shell`(Tauri 비의존) + `app/src-tauri`(얇은 어댑터)** | DownloadManager·DTO·오류 매핑·작업 저장을 webkit 의존성과 프런트 빌드 없이 3 OS에서 `cargo test -p chzzk-shell`로 검사한다 |
| 상태 판단 위치 | **큐·상태 머신·중복 검사·소유 검사는 Rust**. 프런트는 표시와 입력만 | 재시작 복원과 종료 처리가 Rust에 있어야 하고, UI만 믿지 않기 위해서다 |
| 진행률 전달 | **앱 수명 동안 구독 하나**(`subscribe_jobs`, `Channel<JobEvent>`), 모든 이벤트에 `jobId` | 작업이 `invoke` 한 번보다 오래 살고, 복원된 작업에는 Channel이 없으며, 웹뷰 새로고침 뒤 재구독·스냅샷으로 맞춘다 |
| 스로틀 | 코어 `Meter`(`progress_interval = 250ms`)만 | 간격 제한·단계 변경 강제 전송이 이미 구현·테스트돼 있다 |
| 숫자 표시 | DTO는 숫자만, 문자열 포맷은 TS(`format/bytes.ts`가 코어 `format_bytes` golden을 그대로 이식) | 한국어 문구("약 5.1 GB", "2분 18초 남음")가 copy deck과 함께 TS에 있으므로 한 곳에서 조합한다 |
| 타입 생성 | **ts-rs 12.0.1**을 `crates/shell` DTO에만, `TS_RS_LARGE_INT=number` | tauri-specta는 `2.0.0-rc.25`로 정체 중. 코어에는 TS derive를 넣지 않는다 |
| 작업 저장 | `{app_data_dir}/jobs.json`, 상태 전이 때만 원자적 쓰기, 시작 때 reconcile | 진행률 틱마다 쓰지 않는다. 설정이 아니라 상태라 config가 아닌 data 폴더다 |
| 재시작 후 | **자동 재개하지 않는다.** `interrupted`로 복원하고 배너의 `[모두 이어받기]`로 시작 | 데이터 사용량이 크고 쿠키 만료처럼 상황이 바뀌었을 수 있다 |
| 동시 다운로드 | v1 상수 **2**(HLS 연결은 작업당 `segment_concurrency`) | 설정으로 열면 코어 `UserSettings` 변경이 필요하다. 실측 뒤 결정(열린 질문 1) |
| 새 설정 | **코어 `UserSettings`를 바꾸지 않는다.** 중복 정책 설정·동시 작업 수·클립보드 감시는 v1에서 뺀다 | 셸이 같은 `settings.json`에 모르는 키를 쓰면 `SettingsStore::update`가 지운다. 필요해지면 코어에 `#[serde(default)]` 필드로 더한다 |
| 중복 처리 | 카드에서 묻는다: 완성 파일이 있으면 "번호 붙여 저장(기본) / 덮어쓰기", 같은 작업 `.part`가 있으면 "이어받기(기본) / 처음부터" | 코어가 버린 `Ask`·`Rename`을 셸이 경로 선택으로 구현한다. `Skip`은 UI에 노출하지 않는다 |
| 작업 상태 | `queued · running · pausing · paused · interrupted · completed · skipped · failed` 8개 | UX안의 `needsChoice`·`canceling`, 셸안의 `cancelled`는 뺐다. 화질 재선택은 "다시 불러오기"로, 취소는 `remove_job`으로 표현한다 |
| 창 닫기 | Rust `WindowEvent::CloseRequested`에서 막고 프런트가 D1을 띄움. 확인하면 `quit` command가 전부 일시정지(최대 3초) 후 종료 | 종료 처리가 Rust에 있어야 크래시 불변식과 맞물린다 |
| 플러그인 | `single-instance`(맨 먼저), `dialog`(Rust에서만), `opener`(Rust에서만). `updater`는 Phase 4 | JS에 플러그인 권한을 주지 않는다. capabilities는 `core:default` + 앱 command뿐 |
| 로그 | `tracing-subscriber` + `tracing-appender`(daily, 7개)로 `app_log_dir` | 코어가 `tracing`을 쓴다. `tauri-plugin-log`는 `log` 브리지가 하나 더 필요하다 |
| 스타일 | 일반 CSS 커스텀 프로퍼티 + Svelte scoped style. Tailwind·번들 글꼴 없음 | 컴포넌트 20여 개 규모라 빌드 플러그인과 2 MB 글꼴을 더할 이유가 없다. 테마는 `prefers-color-scheme` |
| 인증(Phase 3) | 토큰은 Rust에만. JS는 `{signedIn, channelId, channelName}`만 본다. 자리는 Phase 2에 미리 둔다 | CSP `connect-src`를 IPC로 고정할 수 있다 |

### 각 설계안에서 가져온 것

- **UX안**: 화면 목록과 와이어프레임, 종류 라벨(빠른 다시보기/일반 VOD/클립), 카드의 충돌 안내 세 형태, 진행률 표시 규칙(HLS 퍼센트는 `media_secs`), 오류 문구와 복구 동작 표, copy deck, 단축키·접근성 규칙, 상태별 시각 표현, 레거시 가져오기 흐름(첫 실행은 D3로 확인), Phase 3 자리(AuthGate·AccountSlot·OwnershipNotice).
- **셸안**: `crates/shell` 분리와 `Backend` trait(가짜 코어 seam), 구독 하나 Channel, ts-rs, `jobs.json`과 reconcile 표, `remove_job`의 "태스크 종료를 기다린 뒤 `discard_partial`", `partial_bytes`를 실제 `.part`로 채우기, `check_output`의 "서로 독립인 두 질문", AppManifest·capabilities·CSP, 로그, 비밀 누출 테스트, CI 3단(shell/frontend/tauri), 버전 표.
- **뺀 것(v1 불필요)**: 클립보드 감시(플러그인 필요), 텍스트 드래그 앤 드롭(3 OS 검증 필요), 중복 정책 설정·동시 작업 수 설정(코어 변경 필요), `needsChoice` 상태와 `choose_quality`, `cancel_resolve`(프런트의 세대 번호로 낡은 결과를 버린다), `resume_all_interrupted`(프런트가 반복 호출), "치지직에서 열기", 업데이트 확인 UI(Phase 4), OS 알림, 트레이, 썸네일, Tailwind, Pretendard.

---

## 1. 범위

### 1.1 코어가 주는 것과 셸이 맡는 것

| 코어(`chzzk_core`) | 셸(`chzzk_shell` + `chzzk_app`) | 프런트(`app/src`) |
|---|---|---|
| `parse_content_url`, `Chzzk::resolve` → `Resolved`, `Resolved::default_quality` | `resolve` command, `ResolvedDto`(서명 URL 제외) | URL 입력(직접 입력·붙여넣기·최근 VOD), 카드 |
| `Chzzk::download` 한 건, `.part` 이어받기, `discard_partial` | **DownloadManager**: 큐(동시 2), 상태 머신, 취소 토큰, `jobs.json`, reconcile | 목록 표시, 버튼 → command |
| `Progress`(숫자) + `Meter` 스로틀 | `ProgressDto`(튜플을 평평하게) → Channel | `format/*`로 문자열 조합, 진행 막대 |
| `naming::{default_filename, sanitize_filename, output_path}` | `check_output`: 최종 경로 계산, 완성 파일·`.part`·목록 중복 판정, 빈 이름 제안 | 파일 이름 편집, 충돌 안내 |
| `SettingsStore`, `CredentialStore`, `import_legacy`, `add_recent_vod` | `SettingsService`: 저장소 열기, 클라이언트 교체, 첫 실행 가져오기 | 설정 화면(즉시 저장), 가져오기 안내 |
| `Error` + `ErrorKind`(20종), `is_resumable` | `AppError`(code + payload + stage) | `errorCopy`로 한국어 제목·설명·동작 |
| `is_own_content` | `OwnershipGate`(Phase 2는 항상 허용) | `OwnershipNotice`(Phase 2는 렌더링 없음) |

### 1.2 v1에서 하지 않는 것

- 창은 하나다. 설정과 로그인은 같은 창 안의 뷰다. 트레이·OS 알림·작업 표시줄 진행률은 없다. 창에 포커스가 없을 때 완료되면 `request_user_attention`만 쓴다.
- 썸네일(요구사항), 일괄 URL 입력, 채널 전체 받기, 재생 미리보기, 목록에서 파일 이름 변경(이어받기가 끊긴다)은 없다.
- 두 번째 실행은 기존 창에 포커스만 준다. 인자로 URL을 넘기지 않는다.

---

## 2. 디렉토리 레이아웃

```
Cargo.toml                    # members = ["crates/core", "crates/shell", "app/src-tauri"]
.cargo/config.toml            # TS_RS_EXPORT_DIR, TS_RS_LARGE_INT
crates/
  core/                       # 그대로
  shell/                      # package "chzzk-shell" (lib chzzk_shell). tauri 의존 없음
    src/
      lib.rs
      backend.rs              # trait Backend + impl for Chzzk
      manager.rs              # DownloadManager: 큐·동시성·취소·상태 전이·종료
      jobs.rs                 # JobRecord, JobStore(jobs.json), reconcile
      events.rs               # trait EventSink, JobEvent
      dto.rs                  # 프런트로 가는 모든 타입 (#[derive(Serialize, TS)])
      error.rs                # AppError, ErrorCode, ErrorPayload, From<chzzk_core::Error>
      output.rs               # check_output 판정, 빈 이름 제안 ("이름 (2)")
      services.rs             # AppPaths, SettingsService(SettingsStore+CredentialStore+Chzzk 교체, legacy)
      ownership.rs            # OwnershipGate (Phase 2: 항상 허용)
    tests/                    # 매니저 통합 테스트(가짜 Backend), DTO JSON 스냅샷, 비밀 누출
app/
  package.json                # pnpm, "type": "module"
  pnpm-lock.yaml
  index.html
  vite.config.ts              # port 1420 strictPort, clearScreen false, envPrefix TAURI_, test 블록
  tsconfig.json
  src/
    main.ts  App.svelte       # view: 'home' | 'settings' | 'login' ($state)
    app.css                   # 커스텀 프로퍼티(라이트/다크), 기본 타이포
    lib/
      bindings/               # ts-rs 생성물(커밋, 손대지 않음)
      api.ts                  # invoke를 부르는 유일한 파일
      copy/ko.ts  copy/errors.ts
      format/{bytes,duration,date}.ts
      stores/{jobs,settings,resolve,auth,toast}.svelte.ts
      components/...          # §10
    test/setup.ts
  src-tauri/                  # package "chzzk-app" (lib chzzk_app_lib)
    Cargo.toml  build.rs  tauri.conf.json
    capabilities/default.json
    icons/
    src/main.rs  src/lib.rs   # Builder, 플러그인, setup(경로·로그·legacy), 창 닫기 이벤트
    src/commands.rs           # #[tauri::command] → chzzk_shell 호출
    src/sink.rs               # ChannelSink: EventSink for tauri::ipc::Channel<JobEvent>
```

- `app/`은 독립 pnpm 프로젝트다. 나중의 `worker/`는 vitest 4(Workers 플러그인 peer)를 쓰므로 루트 workspace로 묶지 않는다.
- `tauri.conf.json`: `frontendDist = "../dist"`, `devUrl = "http://localhost:1420"`, `beforeDevCommand = "pnpm dev"`, `beforeBuildCommand = "pnpm build"`. 창은 `width 960, height 700, minWidth 720, minHeight 520`, 제목 `VOD 클립 다운로더`, `dragDropEnabled: false`.
- `identifier`는 한 번 정하면 바꾸지 않는다(`app_config_dir`·`app_data_dir`·`app_log_dir`이 여기서 나온다). 치지직 금칙어(`chzzk`, `naver`)를 피해 `io.github.chnu-kim.vod-downloader`로 둔다. `productName`은 `VOD 클립 다운로더`.
- `chzzk-app`은 `crate-type = ["rlib"]`(모바일용 `staticlib`·`cdylib` 불필요).
- `.gitignore`에 `app/dist/`, `app/src-tauri/gen/`을 더한다. 루트 `dist/`·`node_modules/`·`target/`은 이미 있다.

---

## 3. 코어와 셸의 경계

셸이 쓰는 코어 API는 다음뿐이다(2026-10-05 `lib.rs` 기준 확인).

- 재노출: `Chzzk, ClientConfig, Endpoints, CredentialStore, DownloadOutcome, DownloadRequest, DuplicatePolicy, discard_partial, Error, ErrorKind, NaverCookies, Secret, LegacyImport, import_legacy, ContentKind, ContentMeta, ContentRef, PlaybackKind, Quality, Resolved, Source, Platform, is_own_content, Phase, Progress, RecentVod, SettingsStore, UserSettings, add_recent_vod, CancellationToken, parse_content_url`.
- 모듈 경로: `download::part::{part_path, sidecar_path, Sidecar}`(`Sidecar`는 `Serialize + Deserialize`, `same_job(content, quality_id, kind)`), `download::{DEFAULT_CONCURRENCY, MAX_CONCURRENCY}`, `fsutil::atomic_write`, `naming::{default_filename, sanitize_filename, output_path, MAX_FILENAME_BYTES}`, `settings::{SETTINGS_FILE, MAX_RECENT_VODS}`, `legacy::WARN_PLAINTEXT_COOKIES`.
- 코어 타입 중 `Resolved`·`Source`·`PdRep`는 `Serialize`가 아니다(서명 URL을 품는다). 셸이 DTO로 옮기고 URL은 보내지 않는다.
- `Error`는 crate 밖에서 `#[non_exhaustive]`라 변형 match에 `_` arm이 필요하다. `ErrorKind`는 exhaustive라 `kind()` 기준 match는 빠짐없이 강제된다.
- `is_own_content(meta, "")`는 `Some(false)`, 컨텐츠에 채널 ID가 없을 때만 `None`이다(core.md 구현 중 변경 19).

### Backend trait (가짜 코어 seam)

```rust
// crates/shell/src/backend.rs
pub trait Backend: Send + Sync + 'static {
    fn resolve(&self, c: &ContentRef)
        -> impl Future<Output = Result<Resolved, chzzk_core::Error>> + Send;
    fn download(&self, req: DownloadRequest, cancel: CancellationToken,
                on_progress: &(dyn Fn(Progress) + Send + Sync))
        -> impl Future<Output = Result<DownloadOutcome, chzzk_core::Error>> + Send;
}
impl Backend for Chzzk { /* 위임 */ }
```

- RPITIT에 `+ Send`를 명시한다. `Chzzk::download`·`resolve`의 future가 `Send`인 것은 2026-10-05 별도 crate에서 `assert_send`로 확인했고, `crates/shell`의 컴파일 테스트로 고정한다.
- `on_progress`는 `&dyn Fn`이므로 spawn한 async 블록 안에 `Arc` 클로저를 두고 빌려 넘긴다.
- `Resolved`·`Source`·`PdRep`·`Quality`·`ContentMeta`는 필드가 공개라 테스트에서 직접 만든다.

### 쿠키 토글은 클라이언트 교체

`Chzzk`는 만들 때 `ClientConfig.cookies`를 굳힌다. 셸은 `RwLock<Arc<Chzzk>>`를 들고 `use_naver_cookies` 변경·쿠키 저장·삭제 때 새로 만든다. 실행 중인 작업은 시작할 때 받은 `Arc`를 끝까지 쓴다. `ClientConfig { cookies: use_naver_cookies.then(|| creds.load().ok().flatten()).flatten(), progress_interval: 250ms, ..Default::default() }`.

### TLS provider (core.md 구현 중 변경 52의 이월)

1단계에서 tauri를 넣은 뒤 `cargo tree -i aws-lc-sys`·`cargo tree -i ring`을 본다. 기본은 현행 유지(aws-lc-rs, CI `AWS_LC_SYS_PREBUILT_NASM=1`). tauri가 이미 `ring`을 끌어오고 aws-lc가 빌드 시간을 크게 늘리면 `rustls-no-provider + ring`을 검토하고 결과를 core.md 구현 중 변경에 적는다.

---

## 4. Command / Event API

- Rust command 이름은 snake_case, JS 인자는 Tauri v2 기본대로 camelCase다.
- 모든 command는 `Result<T, AppError>`를 반환하고 I/O가 있는 것은 `async`다.
- `app/src/lib/api.ts`가 `invoke`를 부르는 유일한 파일이다. 아래 TS 시그니처가 그 파일의 공개 함수다.

| command | 인자 | 반환 | 메모 |
|---|---|---|---|
| `app_info` | - | `AppInfo` | 버전, 경로, 기본 폴더, `features`, 첫 실행 가져오기 후보(`legacyCandidate`) |
| `get_settings` | - | `SettingsDto` | `UserSettings` 미러 + `naverCookiesSaved` + `effectiveDownloadFolder`. 쿠키 값은 절대 보내지 않는다 |
| `update_settings` | `patch: SettingsPatch` | `SettingsDto` | `downloadFolder?`, `useNaverCookies?`, `segmentConcurrency?`(1~8로 자름). 쿠키 관련이 바뀌면 클라이언트 교체 |
| `set_naver_cookies` | `nidAut, nidSes` | `SettingsDto` | trim 후 둘 다 비어 있지 않아야 한다. 아니면 `invalidInput` |
| `clear_naver_cookies` | - | `SettingsDto` | `CredentialStore::clear` + `use_naver_cookies = false` + 교체 |
| `import_legacy` | `dir: string \| null` | `LegacyImportDto \| null` | `null`이면 `app_info`가 찾은 후보 폴더를 적용한다. `SettingsStore::update` + `CredentialStore::save` |
| `pick_folder` | `initial?: string` | `string \| null` | Rust `tauri_plugin_dialog`(`spawn_blocking` 안에서 `blocking_pick_folder`). JS에 dialog 권한을 주지 않는다 |
| `resolve` | `url: string` | `ResolvedDto` | `parse_content_url` → `client().resolve`. 서명 URL은 보내지 않는다 |
| `check_output` | `folder: string \| null, fileName: string, content: ContentRef, qualityId: string, expectedKind: PlaybackKind` | `OutputCheck` | 최종 경로 계산과 세 가지 판정(§6.4). 디바운스는 프런트(150ms) |
| `enqueue` | `req: EnqueueRequest` | `JobDto` | §6.2. 성공 시 `last_quality_label`·`last_url`·`add_recent_vod`를 `SettingsStore::update` 한 번으로 갱신 |
| `list_jobs` | - | `JobDto[]` | 재동기화 스냅샷 |
| `subscribe_jobs` | `onEvent: Channel<JobEvent>` | `JobDto[]` | 구독자를 교체하고 스냅샷을 반환. 앱 시작 때와 웹뷰 새로고침 때 |
| `pause_job` | `id` | `()` | `running` → `pausing` → `paused`. `.part` 유지. **생방송이면 `stop_job`과 같다**(77) |
| `stop_job` | `id` | `()` | 생방송만(아니면 `invalidInput`). `running` → `pausing` → `completed`: 코어 `live_stop`을 취소해 받은 만큼 최종 파일로 마무리한다(취소가 아니다). `queued`면 `paused`. 받은 것이 없으면 `failed{nothingRecorded}`. 로그인 필요(허용 목록 밖) |
| `resume_job` | `id, restart: boolean` | `()` | `paused · failed · interrupted · skipped` → `queued`. `restart`면 첫 시작 전에 `discard_partial`. `skipped`에서 부르면 `onExisting = overwrite`로 바꿔 `queued` |
| `remove_job` | `id` | `()` | 종료 상태면 레코드만 지운다. `queued`면 지운다. `running · pausing`이면 취소 → 태스크 종료 대기 → `discard_partial` → 지운다(= UX의 "취소"). `paused · interrupted · failed`면 `discard_partial` 후 지운다 |
| `clear_finished` | - | `()` | `completed · skipped` 제거 |
| `open_output` | `id` | `()` | Rust opener `open_path`. 파일이 없으면 `fileMissing` |
| `reveal_output` | `id` | `()` | Rust opener `reveal_item_in_dir`. 파일이 없으면 폴더를 연다 |
| `quit` | - | `()` | D1 확인 뒤. 모든 `running`을 `pausing`으로, 최대 3초 대기, 저장, `app.exit(0)` |
| (Phase 3) `auth_status`, `auth_login`, `auth_cancel`, `auth_logout` | - | `AuthStatusDto` | §12. Phase 2에는 `auth_status`만 있고 늘 `{state: "disabled"}` |

**이벤트**: `subscribe_jobs`의 Channel로 `JobEvent`가 온다. 그 밖의 저빈도 알림은 `emit`이다: `close-requested`(Rust가 창 닫기를 막았을 때, payload `{running: number}`), `auth-changed`(Phase 3).

### Rust 시그니처 (`app/src-tauri/src/commands.rs`)

```rust
#[tauri::command] async fn app_info(state: State<'_, App>) -> Result<AppInfo, AppError>;
#[tauri::command] async fn get_settings(state: State<'_, App>) -> Result<SettingsDto, AppError>;
#[tauri::command] async fn update_settings(state: State<'_, App>, patch: SettingsPatch) -> Result<SettingsDto, AppError>;
#[tauri::command] async fn set_naver_cookies(state: State<'_, App>, nid_aut: String, nid_ses: String) -> Result<SettingsDto, AppError>;
#[tauri::command] async fn clear_naver_cookies(state: State<'_, App>) -> Result<SettingsDto, AppError>;
#[tauri::command] async fn import_legacy(state: State<'_, App>, dir: Option<String>) -> Result<Option<LegacyImportDto>, AppError>;
#[tauri::command] async fn pick_folder(app: AppHandle, initial: Option<String>) -> Result<Option<String>, AppError>;
#[tauri::command] async fn resolve(state: State<'_, App>, url: String) -> Result<ResolvedDto, AppError>;
#[tauri::command] async fn check_output(state: State<'_, App>, folder: Option<String>, file_name: String,
    content: ContentRef, quality_id: String, expected_kind: PlaybackKind) -> Result<OutputCheck, AppError>;
#[tauri::command] async fn enqueue(state: State<'_, App>, req: EnqueueRequest) -> Result<JobDto, AppError>;
#[tauri::command] async fn list_jobs(state: State<'_, App>) -> Result<Vec<JobDto>, AppError>;
#[tauri::command] async fn subscribe_jobs(state: State<'_, App>, on_event: Channel<JobEvent>) -> Result<Vec<JobDto>, AppError>;
#[tauri::command] async fn pause_job(state: State<'_, App>, id: JobId) -> Result<(), AppError>;
#[tauri::command] async fn resume_job(state: State<'_, App>, id: JobId, restart: bool) -> Result<(), AppError>;
#[tauri::command] async fn remove_job(state: State<'_, App>, id: JobId) -> Result<(), AppError>;
#[tauri::command] async fn clear_finished(state: State<'_, App>) -> Result<(), AppError>;
#[tauri::command] async fn open_output(app: AppHandle, state: State<'_, App>, id: JobId) -> Result<(), AppError>;
#[tauri::command] async fn reveal_output(app: AppHandle, state: State<'_, App>, id: JobId) -> Result<(), AppError>;
#[tauri::command] async fn quit(app: AppHandle, state: State<'_, App>) -> Result<(), AppError>;
#[tauri::command] async fn auth_status(state: State<'_, App>) -> Result<AuthStatusDto, AppError>;
```

`App`은 `{ manager: DownloadManager<Chzzk>, settings: SettingsService, paths: AppPaths, gate: OwnershipGate }`다. command 함수는 인자를 풀어 `chzzk_shell`을 부르는 한 줄짜리여야 한다. 로직은 `crates/shell`에 둔다.

### TS 시그니처 (`app/src/lib/api.ts`)

```ts
import { invoke, Channel } from '@tauri-apps/api/core';
import type { AppInfo, SettingsDto, SettingsPatch, LegacyImportDto, ResolvedDto, OutputCheck,
  EnqueueRequest, JobDto, JobEvent, JobId, ContentRef, PlaybackKind, AuthStatusDto, AppError } from './bindings';

export const appInfo = () => invoke<AppInfo>('app_info');
export const getSettings = () => invoke<SettingsDto>('get_settings');
export const updateSettings = (patch: SettingsPatch) => invoke<SettingsDto>('update_settings', { patch });
export const setNaverCookies = (nidAut: string, nidSes: string) => invoke<SettingsDto>('set_naver_cookies', { nidAut, nidSes });
export const clearNaverCookies = () => invoke<SettingsDto>('clear_naver_cookies');
export const importLegacy = (dir: string | null) => invoke<LegacyImportDto | null>('import_legacy', { dir });
export const pickFolder = (initial?: string) => invoke<string | null>('pick_folder', { initial: initial ?? null });
export const resolve = (url: string) => invoke<ResolvedDto>('resolve', { url });
export const checkOutput = (a: { folder: string | null; fileName: string; content: ContentRef; qualityId: string; expectedKind: PlaybackKind }) =>
  invoke<OutputCheck>('check_output', a);
export const enqueue = (req: EnqueueRequest) => invoke<JobDto>('enqueue', { req });
export const listJobs = () => invoke<JobDto[]>('list_jobs');
export const subscribeJobs = (onEvent: Channel<JobEvent>) => invoke<JobDto[]>('subscribe_jobs', { onEvent });
export const pauseJob = (id: JobId) => invoke<void>('pause_job', { id });
export const resumeJob = (id: JobId, restart = false) => invoke<void>('resume_job', { id, restart });
export const removeJob = (id: JobId) => invoke<void>('remove_job', { id });
export const clearFinished = () => invoke<void>('clear_finished');
export const openOutput = (id: JobId) => invoke<void>('open_output', { id });
export const revealOutput = (id: JobId) => invoke<void>('reveal_output', { id });
export const quit = () => invoke<void>('quit');
export const authStatus = () => invoke<AuthStatusDto>('auth_status');
export function isAppError(e: unknown): e is AppError;   // invoke가 던진 값을 좁힌다
```

---

## 5. DTO (`crates/shell/src/dto.rs`)

모두 `#[derive(Serialize, TS)] #[ts(export)] #[serde(rename_all = "camelCase")]`다. enum은 `rename_all_fields = "camelCase"`도 붙인다(core.md 구현 중 변경 7의 함정). `u64`는 `TS_RS_LARGE_INT=number`로 `number`가 된다(바이트·초·id 모두 2^53 미만 전제).

```rust
pub type JobId = u64;                      // jobs.json의 nextId로 단조 증가

pub struct AppInfo {
    pub version: String, pub core_version: String,
    pub config_dir: String, pub data_dir: String, pub log_dir: String,
    pub default_download_folder: String,
    pub features: Features,                // { auth: bool }  Phase 2: false
    pub legacy_candidate: Option<LegacyCandidate>,   // 첫 실행에 옛 설정을 찾았을 때 한 번 (D3)
}
pub struct LegacyCandidate { pub dir: String, pub recent_count: u32, pub has_cookies: bool }
pub struct LegacyImportDto { pub recent_count: u32, pub has_cookies: bool, pub warnings: Vec<String> }

pub struct SettingsDto {                   // UserSettings 미러. 쿠키 값 없음
    pub download_folder: Option<String>, pub effective_download_folder: String,
    pub use_naver_cookies: bool, pub naver_cookies_saved: bool,
    pub last_quality_label: Option<String>, pub last_url: Option<String>,
    pub recent_vods: Vec<RecentVodDto>,    // { url, title }
    pub segment_concurrency: u8, pub imported_from: Option<String>,
}
#[derive(Deserialize)] pub struct SettingsPatch {
    pub download_folder: Option<Option<String>>,   // Some(None) = 기본값으로
    pub use_naver_cookies: Option<bool>, pub segment_concurrency: Option<u8>,
}

pub struct ResolvedDto {
    pub url: String,                       // 정규화된 입력 주소
    pub content: ContentRef,               // 코어 타입 그대로 (#[ts(type = ...)]로 모양 고정)
    pub meta: ContentMetaDto,              // { kind: "video"|"clip", title, channelName, channelId?, liveOpenDate?, publishDate?, adult, durationSecs? }
    pub playback_kind: PlaybackKind,       // "progressive" | "liveRewindHls"
    pub qualities: Vec<QualityDto>,        // { id, label, resolution?, width?, height?, bandwidth?, frameRate? } 원래 순서
    pub default_quality_index: usize,      // Resolved::default_quality(last_quality_label)
    pub suggested_file_name: String,       // default_filename(meta, Platform::current())에서 ".mp4"를 뗀 것
    pub ownership: Ownership,              // "unchecked" | "own" | "notOwn" | "unknown"  (Phase 2: unchecked)
}

pub struct OutputCheck {
    pub file_name: String,                 // sanitize + 200바이트 절단 후 (확장자 제외)
    pub path: String,                      // 최종 경로
    pub truncated: bool,                   // 입력과 file_name이 다르면 true
    pub exists: bool,                      // 완성 파일이 있다
    pub free_file_name: Option<String>,    // exists일 때 "이름 (2)"처럼 비어 있는 이름
    pub partial: Option<PartialInfo>,      // .part가 있다. { bytes: u64, same_job: bool }
    pub duplicate_job_id: Option<JobId>,   // 같은 경로의 활성(queued·running·pausing·paused·interrupted) 작업
}

#[derive(Deserialize)] pub struct EnqueueRequest {
    pub url: String, pub content: ContentRef, pub title: String, pub channel_name: String,
    pub channel_id: Option<String>,        // Phase 3 소유 재검사용
    pub quality_id: String, pub quality_label: String, pub expected_kind: PlaybackKind,
    pub folder: Option<String>, pub file_name: String,
    pub on_existing: OnExisting,           // "overwrite" | "skip"  (UI는 overwrite만 보낸다)
    pub restart: bool,                     // true면 첫 시작 전에 discard_partial(output)
}

pub enum JobStatus { Queued, Running, Pausing, Paused, Interrupted, Completed, Skipped, Failed }

pub struct JobDto {
    pub id: JobId, pub url: String, pub title: String, pub channel_name: String,
    pub kind: ContentKind, pub playback_kind: PlaybackKind, pub quality_label: String,
    pub output: String, pub status: JobStatus,
    pub progress: Option<ProgressDto>,     // 마지막 진행률(running·pausing·paused에서 표시)
    pub error: Option<AppError>,           // failed
    pub partial_bytes: Option<u64>,        // 작업이 멈춘 뒤 .part를 실제로 확인한 값 (sidecar committed_len)
    pub final_bytes: Option<u64>,          // completed
    pub missing: bool,                     // completed인데 파일이 없다 (reconcile)
    pub created_at: u64, pub finished_at: Option<u64>,   // unix secs
}

pub struct ProgressDto {
    pub phase: Phase,                      // "resolving" | "downloading" | "reresolving" | "finalizing"
    pub bytes: u64, pub total_bytes: Option<u64>, pub total_bytes_estimate: Option<u64>,
    pub segments_done: Option<u32>, pub segments_total: Option<u32>,
    pub media_secs_done: Option<f64>, pub media_secs_total: Option<f64>,
    pub speed_bps: Option<u64>, pub eta_secs: Option<u64>,
    pub resumed_from: u64, pub refreshes: u32,
}

#[serde(tag = "type")]
pub enum JobEvent {                        // "added" | "status" | "progress" | "removed"
    Added { job: JobDto },
    Status { job: JobDto },                // 상태가 바뀔 때 전체 레코드
    Progress { id: JobId, progress: ProgressDto },
    Removed { id: JobId },
}

pub struct AuthStatusDto { pub state: AuthState, pub channel_id: Option<String>, pub channel_name: Option<String> }
pub enum AuthState { Disabled, SignedOut, Pending, SignedIn, Denied, Expired, Cancelled, Error }
```

- 코어 `Progress.segments`·`media_secs`(튜플)는 JSON 배열이 되므로 평평하게 편다.
- `ContentRef`·`PlaybackKind`·`Phase`·`ContentKind`는 코어 타입을 그대로 직렬화한다. ts-rs는 코어에 넣지 않으므로 `#[ts(type = "...")]`로 모양을 적고, `tests/dto_json.rs`의 스냅샷이 코어 직렬화와 일치하는지 검사한다.
- `JobEvent::Status`는 `JobDto` 전체를 보낸다. 프런트 `applyEvent`가 단순해지고, 복원·전이·오류·`partialBytes`를 한 모양으로 다룬다.

### 오류 DTO (`crates/shell/src/error.rs`)

```rust
pub struct AppError {
    pub code: ErrorCode,                   // UI 분기 키
    pub message: String,                   // 코어 Error의 Display (비밀 없음은 코어 불변식). 문제 보고용
    pub stage: Option<Stage>,              // "resolve" | "download"  (작업 오류에만)
    pub resumable: bool,                   // Error::is_resumable()
    pub payload: Option<ErrorPayload>,
}
pub enum ErrorCode {
    // chzzk_core::ErrorKind와 1:1 (exhaustive match)
    InvalidUrl, Api, Http, AuthRequired, NoPlayback, Encrypted, NoQualities, QualityNotFound,
    PlaybackChanged, SourceChanged, RefreshExhausted, Unsupported, Parse, LengthMismatch,
    Network, DiskFull, FileLocked, Io, Settings, Cancelled,
    // 셸 전용
    JobNotFound, DuplicateOutput, InvalidInput, FileMissing, NotLoggedIn, NotOwnContent, OwnershipUnknown, Internal,
}
#[serde(tag = "type")]
pub enum ErrorPayload {
    Api { code: i64, api_message: Option<String> },
    Http { status: u16, request_kind: RequestKind },     // "api" | "mpd" | "media"
    AuthRequired { status: u16 },
    NoPlayback { adult: bool },
    QualityNotFound { requested: String, available: Vec<String> },
    PlaybackChanged { was: PlaybackKind, now: PlaybackKind },
    Path { path: String },                               // DiskFull, FileLocked, Io
    DuplicateOutput { job_id: JobId },
}
```

- `code`는 `e.kind()`를 빠짐없이 match해서, `payload`는 `Error` 변형을 match(`_ => None`)해서 정한다.
- **`resumable`과 "`.part`가 남았다"는 다르다.** `resolve` 실패는 `is_resumable() == false`여도 `.part`를 남긴다(core.md 구현 중 변경 35). 그래서 매니저는 작업이 멈출 때마다 `part_path(output)`와 sidecar를 읽어 `partial_bytes`를 채우고, UI의 "이어받기" 버튼은 `partialBytes`로, "다시 시도" 버튼은 그 밖의 경우로 정한다.
- `Cancelled`는 오류로 표시하지 않는다. 매니저가 `paused`로 바꾸거나 제거한다. `AppError.code == cancelled`가 프런트에 오는 일은 없어야 하며, 오면 `Internal`로 취급한다.

---

## 6. DownloadManager와 작업 상태 머신

### 6.1 구조

```rust
pub struct DownloadManager<B: Backend> { inner: Arc<Inner<B>> }
struct Inner<B> {
    client: Arc<dyn Fn() -> Arc<B> + Send + Sync>,     // 작업 시작 시점의 클라이언트
    state: Mutex<State>,                               // jobs: BTreeMap<JobId, Job>, next_id, scheduler_enabled
    sink: Mutex<Option<Box<dyn EventSink>>>,
    store: JobStore,
    max_running: usize,                                // v1 상수 2
    spawner: Spawner,                                  // tokio::runtime::Handle
}
struct Job { rec: JobRecord, cancel: Option<CancellationToken>, handle: Option<JoinHandle<()>>,
             last_progress: Option<ProgressDto>, stop_reason: Option<StopReason /* Pause | Remove | Quit */> }
pub trait EventSink: Send + Sync { fn send(&self, e: JobEvent) -> bool; }
```

- **spawn**: `tokio::runtime::Handle`을 주입한다. 앱은 `tauri::async_runtime::handle().inner().clone()`으로 얻는다(1단계에서 확인. 안 되면 `tauri::async_runtime::spawn` 클로저를 넘기는 2안). 테스트는 `#[tokio::test(start_paused = true)]`의 `Handle::current()`.
- **큐**: `enqueue`는 `queued`로 넣고 `pump()`를 부른다. `pump()`는 `scheduler_enabled`이고 `running + pausing < max_running`인 동안 가장 오래된 `queued`를 `running`으로 바꿔 spawn한다. 작업이 끝나면 다시 `pump()`.
- **취소**: 작업마다 `CancellationToken`. `pause_job`·`remove_job`·`quit`은 `stop_reason`을 먼저 적고 토큰을 취소한다. 태스크가 `Err(Cancelled)`로 끝나면 `stop_reason`에 따라 `paused`(Pause·Quit) 또는 제거(Remove)다. `stop_reason`이 없는데 `Cancelled`가 오면 `failed{internal}`이다.
- **`remove_job`의 순서**: `JoinHandle`을 꺼내고 **state 뮤텍스를 놓은 뒤** 기다린 다음 `discard_partial`을 부른다. 끝나는 태스크가 같은 뮤텍스를 잡으므로 잡은 채 기다리면 교착이고, 먼저 `discard_partial`을 부르면 `.part` 잠금 때문에 `FileLocked`다.
- **진행률**: `on_progress`가 `ProgressDto`로 바꿔 `last_progress`에 저장하고 sink로 보낸다. 셸에 두 번째 스로틀은 없다.
- **순서**: `Status` 이벤트는 `download()`가 반환된 뒤 같은 태스크에서 보낸다. Channel이 순서를 보장하므로 마지막 `Progress`가 `Status`보다 먼저 도착한다. 테스트로 고정한다.
- **sink**: `ChannelSink`는 `Channel::send` 실패 시 `false`를 돌려주고 매니저는 구독자를 비운다. 전송 실패가 작업을 실패시키지 않는다. `subscribe_jobs`가 구독자를 교체하고 스냅샷을 돌려주므로 새로고침 뒤에도 동기화된다.
- **완료 처리**: `Completed{bytes}` → `completed` + `final_bytes` + `finished_at`. `Skipped` → `skipped`. `Err(e)` → `failed` + `AppError{stage}` + `partial_bytes`. 앱 어댑터는 `completed` 이벤트를 받으면 창에 포커스가 없을 때 `request_user_attention(Informational)`을 부른다.
- **중복 방지 세 겹**: (1) 같은 `output`의 활성 작업이 있으면 `duplicateOutput{jobId}`, (2) 다른 프로세스는 `single-instance`, (3) 코어의 `.part` `try_lock`(`FileLocked`).
- **종료(`quit`)**: `scheduler_enabled = false` → 모든 `running`을 `stop_reason = Quit`로 취소 → 최대 3초 동안 `Cancelled`를 기다린다(코어가 checkpoint를 쓴다) → `paused`로 저장(3초를 넘긴 것은 `interrupted`로 저장) → `app.exit(0)`. 비정상 종료라면 다음 시작 때 `interrupted`가 되고, 코어의 크래시 불변식(`committed_len`) 덕분에 이어받을 수 있다.

### 6.2 `enqueue`

1. `OwnershipGate::check(req)`(Phase 2는 항상 `Ok`).
2. `folder = req.folder.or(settings.download_folder).unwrap_or(default_download_folder)`.
3. `output = output_path(folder, sanitize_filename(req.file_name), Platform::current())`. **최종 경로를 계산해 저장한다.** 설정 폴더가 바뀌어도 이어받기가 같은 `.part`를 찾게 하기 위해서다.
4. 같은 `output`의 활성 작업이 있으면 `duplicateOutput`.
5. `JobRecord`를 `queued`로 넣고 저장 → `Added` 이벤트 → `pump()`.
6. `SettingsStore::update` 한 번으로 `last_quality_label = quality_label`, `add_recent_vod(url, title)`(이 함수가 `last_url`도 바꾼다).
7. `restart`면 태스크 시작 직후 `download()` 전에 `discard_partial(output)`.

### 6.3 상태와 전이

| 상태 | 영속 | 표시 | 비고 |
|---|---|---|---|
| `queued` | O | 대기 중 · 앞에 N개 | FIFO |
| `running` | X(→ `interrupted`) | `phase`에 따라: 준비 중 / 받는 중 / 영상 링크를 새로 받는 중 / 마무리 중 | |
| `pausing` | X(→ `interrupted`) | 멈추는 중… | 토큰 취소 후 `Cancelled` 대기 |
| `paused` | O | 일시정지됨 · N 받음 | `.part` 유지 |
| `interrupted` | O | 중단됨 · N 받음 | 앱이 꺼질 때 `running`·`pausing`·`queued`였던 항목 |
| `failed` | O | 오류 문구(§9) | `error`, `partial_bytes` |
| `completed` | O | 완료 · 크기 · 시각 | `missing`이면 "파일을 찾을 수 없어요" |
| `skipped` | O | 이미 같은 이름의 파일이 있어 받지 않았어요 (받은 `.part`가 남았으면 "받는 동안 같은 이름의 파일이 생겨 저장하지 않았어요") | `DownloadOutcome::Skipped`, `partial_bytes`(구현 중 변경 53) |

```
                 enqueue
                   │
                   ▼
   ┌─────────── queued ◄──────────────────────────────────────────────┐
   │ REMOVE        │ pump() (슬롯 있음, scheduler_enabled)             │ RESUME(restart?)
   │               ▼                                                  │
   │           running ──PROGRESS──► running (phase 갱신)             │
   │           │  │  │                                                │
   │     PAUSE │  │  └── Ok(Completed) ──► completed                  │
   │     QUIT  │  ├──── Ok(Skipped) ────► skipped ───────────────────┤ (onExisting=overwrite로)
   │           ▼  │                                                   │
   │       pausing │ Err(e), e ≠ Cancelled                            │
   │          │    └──► failed { error, partialBytes } ───────────────┤
   │          │ Err(Cancelled)                                        │
   │          ▼                                                       │
   │       paused ───────────────────────────────────────────────────┤
   │                                                                  │
   └─► REMOVE: (running·pausing이면 취소→종료 대기) → discard_partial → (제거됨)
   앱 시작: 저장된 running·pausing·queued → interrupted ───────────────┘ (RESUME, 배너 "모두 이어받기")
```

규칙

- 일시정지와 제거(취소)는 서로 다른 사용자 동작이다. 코어는 둘 다 `Error::Cancelled`로 끝나므로 `stop_reason`으로 구분한다.
- 목록의 "취소"는 `remove_job`이다. 받은 바이트가 512 MiB를 넘으면 프런트가 D2로 확인한다. `queued`나 0바이트는 묻지 않는다.
- `RESUME`(`.part` 있음)·`RETRY`(`.part` 없음)는 둘 다 `resume_job(id, false)`다. 버튼 라벨만 다르다. `download()`가 안에서 다시 resolve하므로 셸이 따로 재조회하지 않는다.
- `qualityNotFound`·`playbackChanged`로 실패한 항목의 동작은 "다시 불러오기"다: 프런트가 그 URL을 입력줄에 넣고 `resolve`해 카드를 띄운다. 사용자가 화질을 골라 `enqueue`하면 새 작업이 되고, 옛 항목은 "목록에서 지우기"로 지운다. 옛 `.part`는 코어가 sidecar 불일치로 지운다(카드의 충돌 안내가 `sameJob = false`를 보여 "처음부터 받아요"로 안내).
- 재시작 후 자동으로 이어받지 않는다. `interrupted`는 배너 `[모두 이어받기]`(프런트가 `resume_job`을 반복 호출)로 시작한다. 배너를 누르기 전에도 새로 `enqueue`한 작업은 돈다(`scheduler_enabled`는 `quit` 때만 false).
- `completed`·`skipped`는 최근 100개만 남긴다(오래된 것부터 지운다). `clear_finished`가 둘을 지운다.

### 6.4 `check_output`과 중복 처리

`check_output(folder, file_name, content, quality_id, expected_kind)`:

1. `file_name = sanitize_filename(file_name, Platform::current())`, `path = output_path(folder_or_default, file_name, platform)`. 결과 이름이 입력과 다르면 `truncated = true`.
2. `exists = path.exists()`. `exists`면 `free_file_name`을 `"{name} (2)"`, `(3)`…으로 완성 파일·`.part`·활성 작업 어디에도 없는 첫 이름으로 채운다. 접미사까지 `output_path`를 다시 거쳐 200바이트 안에 둔다.
3. `.part`가 있으면 `partial = { bytes: sidecar.committed_len (sidecar가 없거나 깨졌으면 .part 길이), same_job: sidecar.same_job(content, quality_id, kind) }`. sidecar는 잠그지 않고 읽기만 한다(`atomic_write`로 쓰이므로 반쯤 쓴 파일은 없다).
4. 같은 `path`의 활성 작업이 있으면 `duplicate_job_id`.

UI는 결과로 **서로 독립인 세 안내**를 한다(§8.3 ConflictNotice).

| 상황 | 안내 | `enqueue`에 넘기는 값 |
|---|---|---|
| `exists` | "같은 이름의 파일이 이미 있어요" (●) 번호 붙여 새로 저장 ( ) 덮어쓰기 | 번호: `file_name = free_file_name`, `on_existing = skip`. 덮어쓰기: 그대로, `on_existing = overwrite`(구현 중 변경 53) |
| `partial.same_job` | "이전에 받다 만 파일이 있어요 (1.2 GB). 이어서 받아요" [처음부터 받기] | 이어받기: `restart = false`. 처음부터: `restart = true` |
| `partial && !same_job` | "다른 화질로 받다 만 파일이 있어요. 처음부터 받아요" (안내만) | `restart = false`(코어가 지우고 새로 시작) |
| `duplicate_job_id` | "이 파일은 이미 다운로드 목록에 있어요" [목록에서 보기]. 다운로드 버튼 비활성 | - |

`.part`만 있고 완성 파일이 없으면 중복이 아니라 이어받기 후보다. ~~코어 `DuplicatePolicy::Skip`은 UI에서 쓰지 않는다~~ → 덮어쓰기를 직접 고른 때만 `overwrite`, 그 밖은 모두 `skip`이다(구현 중 변경 53).

---

## 7. 영속화

### 7.1 `jobs.json` (`crates/shell/src/jobs.rs`)

위치 `{app_data_dir}/jobs.json`. `fsutil::atomic_write`로 **상태가 바뀔 때만** 쓴다. 깨졌으면 `jobs.json.bad-{ts}`로 옮기고 빈 목록으로 시작한다.

```json
{ "v": 1, "nextId": 42,
  "jobs": [ { "id": 41, "url": "https://chzzk.naver.com/video/123",
    "content": {"kind":"video","videoNo":123}, "title": "...", "channelName": "...",
    "channelId": "000…a1", "kind": "video", "qualityId": "PD_720P_1280_2048_192", "qualityLabel": "720p",
    "expectedKind": "progressive", "output": "/…/[251005] 채널 - 제목.mp4",
    "onExisting": "overwrite", "concurrency": 4, "status": "paused",
    "createdAt": 1759650000, "finishedAt": null, "finalBytes": null,
    "lastError": null } ] }
```

- `DownloadRequest`·`DuplicatePolicy`·`NonZeroU8`는 serde 타입이 아니므로 `JobRecord`가 같은 내용을 미러로 들고 `to_request()`로 요청을 만든다. **이어받기 동일성 키**(`content`, `qualityId`, `expectedKind`, `output`)는 `.part`가 생긴 뒤 바꾸지 않는다.
- `concurrency`는 추가 당시의 `segment_concurrency`다. 설정을 바꿔도 진행 중·대기 중 작업에는 적용되지 않는다.
- `channelId`는 Phase 3 소유 재검사용이다.

**시작 때 reconcile** (한 번):

| 저장된 상태 | 파일 상태 | 복원 상태 |
|---|---|---|
| `running`, `pausing`, `queued` | - | `interrupted`. 자동 재개하지 않는다 |
| `paused`, `interrupted`, `failed`, `skipped`(구현 중 변경 53) | `.part`와 sidecar가 있고 `same_job` | 상태 유지, `partial_bytes = committed_len` |
| 〃 | `.part`는 있는데 sidecar가 없거나 다른 작업 | `partial_bytes = None`. 재개하면 코어가 새로 시작 |
| 〃 | `.part` 없음 | `partial_bytes = None` (버튼이 "다시 시도") |
| `completed` | 최종 파일 없음 | `completed` + `missing = true` |

목록에 없는 고아 `.part`는 찾지 않는다.

### 7.2 설정과 자격증명

- `setup()`에서 `AppPaths { config: app_config_dir(), data: app_data_dir(), log: app_log_dir(), default_download }`를 만든다. `default_download`는 `video_dir()/치지직` → 실패하면 `download_dir()/치지직` → 그것도 실패하면 `{data}/downloads`. 폴더는 첫 다운로드 때 코어가 만든다.
- `SettingsStore::open(config)`, `CredentialStore::new(config)`. 셸은 코어 `UserSettings`에 필드를 더하지 않는다(§0).
- **첫 실행 가져오기**: `SettingsStore::open` 전에 `settings.json`이 있었는지 기록한다. 없었고 `imported_from`도 `None`이면 `import_legacy(current_exe().parent())`를 한 번 시도해 결과를 **적용하지 않고** `AppInfo.legacy_candidate`로 보낸다. 프런트가 D3로 확인하면 `import_legacy(null)`이 적용한다. 쿠키가 포함되므로 자동 적용하지 않는다. 설치형 번들에서는 이 경로가 사실상 맞지 않고 Windows 포터블 사용에만 해당하므로 주 경로는 설정 화면의 폴더 선택이다.
- `warnings`(평문 쿠키 경고 등)는 토스트가 아니라 설정 화면의 InlineAlert로 남긴다. 사용자가 행동해야 하는 내용이라 사라지면 안 된다. `imported_from`이 기록되면 첫 실행 검사를 다시 하지 않는다.

### 7.3 로그

`tracing-subscriber`(`fmt`, `env-filter`) + `tracing-appender::rolling::Builder`(daily, `max_log_files(7)`)로 `{app_log_dir}`에 쓴다. 개발 빌드는 stdout에도. 기본 필터 `info,chzzk_shell=debug,chzzk_core=debug`, `RUST_LOG`로 덮어쓴다. 패닉 훅에서 `tracing::error!`.

비밀 규칙: 쿠키·세션 토큰·`sid`는 코어 `Secret<String>`으로 감싸고, 이런 값을 담는 셸 타입은 `Debug`를 직접 구현한다. URL은 `redact_url`을 거쳐서만 로그에 쓴다. `AppError.message`는 코어 Display만 쓴다. 비밀 누출 테스트(§14)가 로그와 모든 `JobEvent` JSON을 검사한다.

---

## 8. 화면

창 기본 960x700, 최소 720x520. 아래 그림은 약 720 폭이다. 아이콘은 `[설정]`처럼 표시했다(실제로는 아이콘에 `aria-label`).

| ID | 화면·영역 | 뷰 | Phase |
|---|---|---|---|
| S1 | 홈: 입력 영역(URL 입력줄, 최근 VOD)과 다운로드 목록 | `home` | 2 |
| S1-a/b/c/d | 홈의 불러오는 중 / 영상 카드 / 불러오기 실패 / 빈 목록 | `home` 상태 | 2 |
| S2 | 설정(저장, 다운로드, 네이버 로그인 정보(고급), 이전 버전, 정보) | `settings` | 2 |
| S2-a | 계정 섹션 | `settings` | 3 |
| S3 | 로그인 | `login` | 3(Phase 2에는 뷰만 있고 들어갈 수 없다) |
| D1 | 창 닫기 확인 | 모달 | 2 |
| D2 | 취소 확인(받은 부분 삭제, 512 MiB 초과일 때) | 모달 | 2 |
| D3 | 첫 실행에 이전 설정을 찾음 | 모달 | 2 |
| B1 | 배너: 중단된 다운로드 N개 | 상단 | 2 |
| B2 | 배너: 설정 저장 실패(`settings`) | 상단 | 2 |
| B3 | 배너: 로그인 만료 | 상단 | 3 |
| T | 토스트: 완료, 복사됨, 가져오기 결과, 파일 없음 | 오버레이 | 2 |

### 8.1 S1 홈, 빈 상태

```
┌────────────────────────────────────────────────────────────────────────┐
│ VOD 클립 다운로더                                    {AccountSlot} [설정] │  ← AppHeader (48px)
├────────────────────────────────────────────────────────────────────────┤
│ ┌──────────────────────────────────────────────────────────┐ ┌───────┐ │
│ │ 치지직 VOD나 클립 주소를 붙여넣으세요                     │ │불러오기│ │  ← UrlBar
│ └──────────────────────────────────────────────────────────┘ └───────┘ │
│                                                                        │
│  최근 VOD                                                              │  ← RecentList (카드가 없을 때만)
│   [251003] 금요 노가리 방송 - 신작 게임 해보기               [다시 열기] │
│   역대급 반응 모음                                           [다시 열기] │
│   ...(최대 5개)                                                        │
├────────────────────────────────────────────────────────────────────────┤
│ 다운로드                                                [완료 항목 지우기]│  ← 비활성
│                                                                        │
│                     아직 받은 영상이 없어요                             │
│              위에 치지직 영상 주소를 붙여넣으세요                        │
│                                                                        │
└────────────────────────────────────────────────────────────────────────┘
```

최근 VOD가 없으면 그 자리에 `예: https://chzzk.naver.com/video/1234567` 한 줄을 둔다. 최근 VOD는 `{url, title}`만 있으므로 날짜·종류를 표시하지 않는다.

### 8.2 S1-a 불러오는 중

```
│ ┌──────────────────────────────────────────────────────────┐ ┌───────┐ │
│ │ https://chzzk.naver.com/video/1234567                    │ │ [....] │ │  ← 버튼 자리에 스피너, 입력 잠금
│ └──────────────────────────────────────────────────────────┘ └───────┘ │
│ ┌──────────────────────────────────────────────────────────────────┐   │
│ │ ▒▒▒▒▒▒▒▒                                                         │   │
│ │ ▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒                                    │   │  ← 스켈레톤 (aria-busy)
│ │ 영상 정보를 불러오는 중이에요…                        [취소 (Esc)] │   │
│ └──────────────────────────────────────────────────────────────────┘   │
```

취소는 프런트가 세대 번호(`generation`)를 올려 늦게 온 결과를 버리는 것이다. Rust 요청은 코어 타임아웃(연결 10초, idle 30초)까지 혼자 끝난다.

### 8.3 S1-b 영상 카드

```
│ ┌ 불러온 영상 ───────────────────────────────────────────── [닫기] ┐   │
│ │ [빠른 다시보기] [19]                                              │   │  ← KindBadge, AdultBadge
│ │ 금요 노가리 방송 - 신작 게임 해보기                                │   │  ← 제목 (2줄, 넘치면 말줄임 + title)
│ │ 채널이름  ·  2026.10.03 21:00 방송  ·  3:12:45                    │   │
│ │                                                                   │   │
│ │ 화질                                                              │   │
│ │  (●) 1080p   60fps   약 7.8 GB                                    │   │  ← 기본: defaultQualityIndex
│ │  ( ) 720p    60fps   약 4.1 GB                                    │   │
│ │  ( ) 480p    30fps   약 1.6 GB                                    │   │
│ │                                                                   │   │
│ │ 저장 폴더   ~/Movies/치지직                               [변경]  │   │
│ │ 파일 이름  ┌──────────────────────────────────────────┐ .mp4      │   │
│ │            │[251003] 채널이름 - 금요 노가리 방송 - 신…│ [되돌리기]│   │
│ │            └──────────────────────────────────────────┘           │   │
│ │  (있을 때만) ConflictNotice                                        │   │
│ │  (Phase 3, 본인 영상이 아닐 때만) OwnershipNotice                   │   │
│ │                                                                   │   │
│ │                                     [취소]  [ 다운로드  Ctrl+Enter ]│   │
│ └───────────────────────────────────────────────────────────────────┘   │
```

- 종류 라벨: `Clip` → **클립**, `Video + LiveRewindHls` → **빠른 다시보기**, `Video + Progressive` → **일반 VOD**.
- 날짜: `liveOpenDate`가 있으면 `YYYY.MM.DD HH:MM 방송`, 없으면 `publishDate`를 `YYYY.MM.DD 업로드`, 둘 다 없으면 생략. 재생 시간은 `durationSecs`를 `H:MM:SS`로, 없으면 생략.
- 예상 크기는 `bandwidth × durationSecs / 8`에 "약"을 붙인다. 둘 중 하나라도 없으면 비운다.
- 폴더를 카드에서 바꾸면 `update_settings({downloadFolder})`도 부른다("마지막 화질"과 같은 기억 방식).
- 파일 이름 편집마다 150ms 디바운스로 `check_output`을 부른다. `truncated`면 입력 아래 `저장될 이름: …`을 회색으로 보여 준다. 확장자 `.mp4`는 입력칸 밖 라벨이다. `[되돌리기]`는 `suggestedFileName`으로.
- ConflictNotice 세 형태(§6.4). 폭이 720이면 메타 줄이 두 줄로 접힌다.

### 8.4 S1-c 불러오기 실패

```
│ ┌──────────────────────────────────────────────────────────┐ ┌───────┐ │
│ │ https://chzzk.naver.com/live/abcd                        │ │불러오기│ │  ← 입력은 지우지 않는다. aria-invalid
│ └──────────────────────────────────────────────────────────┘ └───────┘ │
│ ┌──────────────────────────────────────────────────────────────────┐   │
│ │ [!] 치지직 VOD나 클립 주소가 아니에요                              │   │  ← role="alert"
│ │     영상 주소는 chzzk.naver.com/video/… 또는 /clips/… 형태예요    │   │
│ │                                                [다시 시도]        │   │
│ └──────────────────────────────────────────────────────────────────┘   │
```

### 8.5 다운로드 목록 항목 (JobItem)

```
진행 중 (일반 VOD, progressive)
│ [일반 VOD] 금요 노가리 방송 - 신작 게임 해보기                    1080p  │
│ ███████████████████░░░░░░░░░░░░░░░  58%                                 │
│ 받는 중 · 2.3 GB / 4.0 GB · 12.4 MB/s · 2분 18초 남음  [일시정지][취소][…]│

진행 중 (빠른 다시보기, HLS)
│ [빠른 다시보기] 새벽 방송                                          720p  │
│ ████████░░░░░░░░░░░░░░░░░░░░░░░░░░  23%                                 │
│ 받는 중 · 1.2 GB / 약 5.1 GB · 조각 1,210/5,580 · 8.1 MB/s · 14분 남음   │
│                                                    [일시정지][취소][…]   │

링크 갱신 (phase = reresolving)
│ ████████░░░░░░░░ (막대가 줄무늬)  23%                                   │
│ 영상 링크를 새로 받는 중이에요 · 1.2 GB / 약 5.1 GB                      │

대기
│ [클립] 역대급 반응 모음                                             720p │
│ 대기 중 · 앞에 2개                                       [취소][…]       │

일시정지 / 중단
│ ██████████░░░░░░░░░░░  41% (회색)                                       │
│ 일시정지됨 · 1.6 GB 받음                                 [이어받기][취소][…]│

실패 (partialBytes 있음)
│ ██████████░░░░░░░░░░░  41% (빨강 테두리)                                │
│ [!] 저장 공간이 부족해요. 공간을 비운 뒤 이어받으세요.                    │
│                                         [이어받기][폴더 열기][…]         │

실패 (partialBytes 없음)
│ [!] 원본 영상이 바뀌어 이어받을 수 없어요.        [처음부터 다시][…]     │

완료
│ [일반 VOD] 금요 노가리 방송 - 신작 게임 해보기                    1080p  │
│ 완료 · 4.0 GB · 오후 9:41                       [파일 열기][폴더 열기][…]│

건너뜀
│ 이미 같은 이름의 파일이 있어 받지 않았어요      [파일 열기][덮어쓰고 받기][…]│
```

`[…]` 메뉴: 주소 복사(항상), 처음부터 다시 받기(`partialBytes`가 있을 때, `resume_job(id, true)`), 문제 보고용 정보 복사(`failed`), 목록에서 지우기(종료 상태). 정렬은 진행 중 → 대기 → 일시정지·중단·실패 → 완료·건너뜀 순, 같은 그룹 안에서는 최신이 위. 그룹 헤더(`받는 중 2`, `완료 5`)를 붙인다.

### 8.6 B1 재시작 직후 배너

```
├────────────────────────────────────────────────────────────────────────┤
│ 지난번에 받다가 멈춘 다운로드가 3개 있어요.       [모두 이어받기] [닫기] │
├────────────────────────────────────────────────────────────────────────┤
```

### 8.7 S2 설정

```
┌────────────────────────────────────────────────────────────────────────┐
│ [뒤로]  설정                                                           │
├────────────────────────────────────────────────────────────────────────┤
│ 저장                                                                   │
│   기본 저장 폴더    ~/Movies/치지직                   [변경] [폴더 열기] │
│                                                                        │
│ 다운로드                                                               │
│   빠른 다시보기 연결 수         [ 4 v ]  (1~8)                          │
│     빠른 다시보기는 영상을 작은 조각으로 나눠 받아요. 숫자가 클수록       │
│     빠르지만 네트워크를 더 많이 써요.                                   │
│                                                                        │
│ (Phase 3) 계정                                                         │
│   치지직 채널: 채널이름                               [로그아웃]         │
│                                                                        │
│ 고급: 네이버 로그인 정보                                       [펼치기] │
│   ┌──────────────────────────────────────────────────────────────┐    │
│   │ 연령 제한이나 구독자 전용 영상은 네이버에 로그인한 상태여야      │    │
│   │ 받을 수 있어요. 브라우저의 네이버 로그인 쿠키 두 개를 넣으면     │    │
│   │ 이 컴퓨터에만 저장되고 치지직 영상 정보를 조회할 때만 쓰여요.    │    │
│   │ 이 값은 비밀번호와 같아요. 다른 사람에게 보여 주지 마세요.       │    │
│   └──────────────────────────────────────────────────────────────┘    │
│   로그인 정보 사용          [꺼짐]   (저장된 값이 없으면 켤 수 없다)     │
│   NID_AUT   [                    ]  [보기]                             │
│   NID_SES   [                    ]  [보기]                             │
│   [저장] [지우기]   저장됨 / 저장된 값 없음   > 값을 찾는 방법            │
│                                                                        │
│ 이전 버전                                                              │
│   예전 VOD 클립 다운로더(명령줄 버전)의 설정과 최근 VOD를 가져와요.         │
│   [폴더 선택해서 가져오기]     마지막 가져오기: D:\tools\chzzk           │
│   (가져온 뒤) [!] 옛 파일에 평문 쿠키가 남아 있습니다 …                  │
│                                                                        │
│ 정보                                                                   │
│   버전 0.1.0 (코어 0.1.0)                                              │
│   설정 폴더 열기   로그 폴더 열기   문제 보고용 정보 복사                 │
└────────────────────────────────────────────────────────────────────────┘
```

즉시 저장 방식이다. 쿠키만 `[저장]` 버튼을 둔다. 쿠키 값은 프런트로 다시 보내지 않으며 "저장됨" 여부만 보여 준다. 저장 실패(`settings`)는 B2 배너다.

### 8.8 D1 창 닫기 확인

```
┌ 다운로드를 멈추고 닫을까요? ─────────────────────────────┐
│ 받는 중인 영상이 2개 있어요. 닫으면 일시정지되고,         │
│ 다음에 앱을 열면 이어받을 수 있어요.                      │
│                                     [계속 받기] [닫기]    │
└──────────────────────────────────────────────────────────┘
```

기본 포커스는 `[계속 받기]`. Rust가 `CloseRequested`를 막고 `close-requested`를 emit하면 프런트가 띄운다. 받는 중인 작업이 없으면 Rust가 막지 않고 바로 닫힌다. `[닫기]`는 `quit()`.

### 8.9 S3 로그인 (Phase 3)

```
idle                                         pending (폴링 중, 약 5분)
┌──────────────────────────────────┐        ┌──────────────────────────────────┐
│       VOD 클립 다운로더            │        │   브라우저에서 로그인해 주세요     │
│  허가된 채널만 사용할 수 있어요.   │        │   로그인을 마치면 자동으로        │
│  치지직 계정으로 로그인하세요.     │        │   넘어가요.  남은 시간 4:12       │
│   [ 치지직으로 로그인 ]           │        │  [브라우저 다시 열기]  [취소]     │
└──────────────────────────────────┘        └──────────────────────────────────┘
denied                                       expired / cancelled / error
│ [!] 사용 허가가 없는 채널이에요   │        │ [!] 로그인 시간이 지났어요        │
│     채널: 채널이름               │        │   [다시 로그인]                   │
│   [다른 계정으로 로그인]          │        │                                  │
```

### 8.10 흐름 규칙

- 입력 경로는 직접 입력, 붙여넣기(입력줄 밖에서 Mod+V도 받는다), 최근 VOD `[다시 열기]` 셋이다. 붙여넣기와 `[다시 열기]`는 곧바로 불러온다. 직접 입력은 Enter나 `[불러오기]`.
- 불러오기가 끝나면 카드 제목(`tabindex=-1`)으로 포커스를 옮긴다. `[다운로드]`를 누르면 카드를 접고 입력줄을 비운 뒤 포커스를 입력줄로 되돌리고, 새 항목을 목록 맨 위에 넣어 1초 강조한다.
- `completed` 항목의 `[파일 열기]`가 `fileMissing`이면 토스트 "파일을 찾을 수 없어요. 옮기거나 지웠을 수 있어요"를 띄운다.

### 8.11 진행률 표시 규칙

| 값 | progressive(일반 VOD·클립) | HLS(빠른 다시보기) |
|---|---|---|
| 퍼센트 | `bytes / totalBytes` | `mediaSecsDone / mediaSecsTotal`. 세그먼트 비율은 쓰지 않는다(ETA와 맞춘다) |
| 크기 | `2.3 GB / 4.0 GB` | `1.2 GB / 약 5.1 GB`(`totalBytesEstimate`) |
| 보조 | 없음 | `조각 1,210/5,580`. 폭 720이면 숨긴다 |
| 속도 | `speedBps`가 있으면 `12.4 MB/s` | 같음 |
| ETA | `etaSecs`가 있으면 `2분 18초 남음`, 없으면 `남은 시간 계산 중` | 같음 |
| 이어받음 | `resumedFrom > 0`이면 크기 옆 `(1.1 GB부터 이어받음)`, 첫 10초만 | 같음 |
| 링크 갱신 | - | `phase == reresolving`이면 `영상 링크를 새로 받는 중이에요`. 오류가 아니다. `refreshes`는 툴팁 |
| 총량 모름 | 막대 indeterminate, 퍼센트 숨김 | 같음 |

숫자는 `font-variant-numeric: tabular-nums`. 크기는 코어 `format_bytes`(1024 단위, 소수 한 자리)를 TS로 그대로 옮기고 같은 golden 12건으로 검사한다. 시간은 `1시간 2분`, `2분 18초`, `45초`.

---

## 9. 오류 문구와 복구 동작 (copy deck)

문체는 해요체. **제목**은 무엇이 일어났는지 한 줄, **설명**은 왜 또는 무엇을 하면 되는지. 버튼은 동사로 끝낸다. 위치는 R(불러오기 InlineAlert)과 D(목록 항목). `download()`가 안에서 다시 resolve하므로 resolve 계열 오류가 D에도 나온다. `errorCopy(err, ctx)`가 이 표를 조합한다(`ctx = { place: 'resolve' | 'job', partialBytes?, cookiesEnabled }`).

| code | 위치 | 제목 / 설명 | 동작 |
|---|---|---|---|
| `invalidUrl` | R | 치지직 VOD나 클립 주소가 아니에요 / 영상 주소는 `chzzk.naver.com/video/…` 또는 `…/clips/…` 형태예요. 라이브 주소는 받을 수 없어요. | 입력 선택, 다시 시도 |
| `api` | R·D | 치지직이 요청을 거절했어요 / `apiMessage`가 있으면 그대로. 없으면 "잠시 뒤 다시 시도해 주세요. (코드 {code})" | 다시 시도 / 이어받기 |
| `http` 404·410 | R·D | 영상을 찾을 수 없어요 / 삭제됐거나 비공개로 바뀌었을 수 있어요. | R: 닫기. D: 목록에서 지우기 |
| `http` 429 | R·D | 요청이 너무 많아요 / 1분쯤 뒤에 다시 시도해 주세요. | 다시 시도 / 이어받기 |
| `http` 그 밖 | R·D | 치지직 서버에 문제가 있어요 (HTTP {status}) / 잠시 뒤 다시 시도해 주세요. | 다시 시도 / 이어받기 |
| `authRequired` (stage resolve, 쿠키 꺼짐) | R·D | 네이버 로그인이 필요한 영상이에요 / 연령 제한이나 구독자 전용 영상이에요. 설정에서 네이버 로그인 정보를 넣으면 받을 수 있어요. | `[네이버 로그인 정보 설정]`(설정의 고급 섹션을 펼쳐 연다), 다시 시도 |
| `authRequired` (stage resolve, 쿠키 켜짐) | R·D | 네이버 로그인 정보가 만료됐어요 / 브라우저에서 네이버에 다시 로그인한 뒤 새 값을 넣어 주세요. | `[로그인 정보 다시 넣기]`, 이어받기(`.part` 유지) |
| `authRequired` (stage download) | D | 영상 서버가 접근을 막았어요 / 링크를 새로 받아도 계속 거절돼요. 받던 부분은 지워졌어요. | 처음부터 다시 |
| `noPlayback` adult | R·D | 성인 인증이 필요한 영상이에요 / 네이버 로그인 정보가 있어야 받을 수 있어요. (쿠키 켜짐: 성인 인증한 계정의 로그인 정보인지 확인해 주세요.) | `[네이버 로그인 정보 설정]`, 다시 시도 |
| `noPlayback` | R·D | 아직 받을 수 없는 영상이에요 / 방송 직후라 처리 중이거나 다시보기가 꺼져 있을 수 있어요. | 다시 시도 |
| `encrypted` | R·D | 보호된 영상이라 받을 수 없어요 / 중계권 등의 이유로 암호화된 영상은 지원하지 않아요. | 닫기 / 목록에서 지우기. **우회 방법이나 쿠키 안내를 넣지 않는다** |
| `noQualities` | R | 받을 수 있는 화질이 없어요 / 영상 처리가 끝나지 않았을 수 있어요. 잠시 뒤 다시 시도해 주세요. | 다시 시도 |
| `qualityNotFound` | D | 고른 화질({requested})이 더 이상 없어요 / 다시 불러와서 다른 화질을 골라 주세요. 받던 부분은 지우고 새로 받아요. | `[다시 불러오기]`, 목록에서 지우기 |
| `playbackChanged` | D | 영상 형식이 바뀌었어요 / 치지직이 영상을 다시 처리했어요. 다시 불러와서 화질을 골라 처음부터 받아야 해요. | `[다시 불러오기]`, 목록에서 지우기 |
| `sourceChanged` | D | 원본 영상이 바뀌어 이어받을 수 없어요 / 받던 부분은 지웠어요. 처음부터 다시 받아 주세요. | 처음부터 다시 |
| `refreshExhausted` | D | 영상 링크가 계속 만료돼요 / 링크를 여러 번 새로 받았지만 받기를 이어 가지 못했어요. 받은 부분은 남아 있어요. | 이어받기 |
| `unsupported` | R·D | 아직 지원하지 않는 영상 형식이에요 / 문제 보고용 정보를 복사해 개발자에게 보내 주세요. | `[문제 보고용 정보 복사]`, 목록에서 지우기 |
| `parse` | R·D | 치지직 응답을 읽지 못했어요 / 치지직이 바뀌었을 수 있어요. 잠시 뒤 다시 시도하고, 계속되면 앱을 업데이트해 주세요. | 다시 시도 / 이어받기, 문제 보고용 정보 복사 |
| `lengthMismatch` | D | 받은 파일이 손상됐어요 / 받은 크기가 예상과 달라 받던 부분을 지웠어요. 처음부터 다시 받아 주세요. | 처음부터 다시 |
| `network` | R·D | 인터넷 연결이 불안정해요 / 연결을 확인한 뒤 다시 시도해 주세요. (D에 `.part`가 있으면: 받은 부분은 남아 있어요.) | 다시 시도 / 이어받기 |
| `diskFull` | D | 저장 공간이 부족해요 / `{path}`가 있는 디스크의 공간을 비운 뒤 이어받으세요. (R이면 "…비운 뒤 다시 시도해 주세요.", 구현 중 변경 44) | 이어받기, 폴더 열기 |
| `fileLocked` | D | 다른 프로그램이 파일을 쓰고 있어요 / 이 파일을 연 플레이어나 백신 검사가 끝난 뒤 다시 시도해 주세요. `{path}` | 이어받기, 폴더 열기 |
| `io` | D(드물게 R) | 파일을 저장하지 못했어요 / 폴더에 쓸 권한이 있는지 확인해 주세요. `{path}` | 다시 시도 / 이어받기, 폴더 열기 |
| `settings` | B2 | 설정을 저장하지 못했어요 / 설정 폴더에 쓸 수 없어요. 디스크 공간과 권한을 확인해 주세요. | `[설정 폴더 열기]`, `[다시 시도]` |
| `duplicateOutput` | R(카드) | 이 파일은 이미 다운로드 목록에 있어요 | `[목록에서 보기]` |
| `fileMissing` | T | 파일을 찾을 수 없어요. 옮기거나 지웠을 수 있어요 | 폴더 열기 |
| `invalidInput` | 인라인 | (쿠키) 두 값을 모두 넣어 주세요 | - |
| `jobNotFound`·`internal` | T | 문제가 생겼어요. 앱을 다시 시작해 주세요. ({message}) | 문제 보고용 정보 복사 |
| `cancelled` | - | 표시하지 않는다 | - |
| `notLoggedIn`·`notOwnContent`·`ownershipUnknown` (Phase 3) | R(카드) | 내 채널의 영상만 받을 수 있어요 / 이 영상은 '{channelName}' 채널의 영상이에요. 로그인한 채널: '{myChannel}' · 영상의 채널을 확인하지 못해 받을 수 없어요 | 다운로드 비활성, 닫기 / 다시 불러오기 |

`[문제 보고용 정보 복사]`는 `{앱 버전, OS, code, status?, message, stage, 시각}`을 클립보드에 넣는다(`navigator.clipboard.writeText`, 사용자 제스처 안). 경로에 사용자 이름이 들어갈 수 있으므로 복사 직전 토스트 "복사한 정보에 파일 경로가 들어 있어요"를 띄운다.

### 그 밖의 문구 (`app/src/lib/copy/ko.ts`)

| 키 | 문구 |
|---|---|
| `app.title` / `header.settings` | VOD 클립 다운로더 / 설정 |
| `url.placeholder` / `url.submit` / `url.hintExample` | 치지직 VOD나 클립 주소를 붙여넣으세요 / 불러오기 / 예: https://chzzk.naver.com/video/1234567 |
| `recent.title` / `recent.reopen` | 최근 VOD / 다시 열기 |
| `resolve.loading` / `resolve.cancel` | 영상 정보를 불러오는 중이에요… / 취소 |
| `card.title` / `card.close` / `card.download` | 불러온 영상 / 닫기 / 다운로드 |
| `kind.liveRewind` / `kind.vod` / `kind.clip` | 빠른 다시보기 / 일반 VOD / 클립 |
| `kind.liveRewind.tip` | 방송이 끝난 뒤 바로 볼 수 있는 다시보기예요. 조각으로 나눠 받아요. |
| `badge.adult` | 19 (aria-label: 연령 제한) |
| `meta.liveDate` / `meta.publishDate` | {date} 방송 / {date} 업로드 |
| `quality.title` / `quality.sizeEstimate` | 화질 / 약 {size} |
| `folder.label` / `folder.change` | 저장 폴더 / 변경 |
| `filename.label` / `filename.reset` / `filename.willSaveAs` | 파일 이름 / 되돌리기 / 저장될 이름: {name} |
| `conflict.exists` / `conflict.number` / `conflict.overwrite` | 같은 이름의 파일이 이미 있어요. / 번호 붙여 새로 저장 / 덮어쓰기 |
| `conflict.partial` / `conflict.partial.fresh` | 이전에 받다 만 파일이 있어요 ({size}). 이어서 받아요. / 처음부터 받기 |
| `conflict.partialOther` | 다른 화질로 받다 만 파일이 있어요. 처음부터 받아요. |
| `conflict.inQueue` / `conflict.showInList` | 이 파일은 이미 다운로드 목록에 있어요. / 목록에서 보기 |
| `list.title` / `list.clearFinished` | 다운로드 / 완료 항목 지우기 |
| `list.empty.title` / `list.empty.body` | 아직 받은 영상이 없어요 / 위에 치지직 영상 주소를 붙여넣으세요 |
| `list.group.running` / `.queued` / `.stopped` / `.finished` | 받는 중 {n} / 대기 {n} / 멈춤 {n} / 완료 {n} |
| `job.queued` | 대기 중 · 앞에 {n}개 |
| `job.phase.resolving` / `.downloading` / `.reresolving` / `.finalizing` | 준비 중 / 받는 중 / 영상 링크를 새로 받는 중이에요 / 마무리 중 |
| `job.pausing` / `job.paused` / `job.interrupted` | 멈추는 중… / 일시정지됨 · {bytes} 받음 / 중단됨 · {bytes} 받음 |
| `job.completed` / `job.completedMissing` | 완료 · {size} · {time} / 완료 · 파일을 찾을 수 없어요 |
| `job.skipped` / `job.skippedMeanwhile` | 이미 같은 이름의 파일이 있어 받지 않았어요 / 받는 동안 같은 이름의 파일이 생겨 저장하지 않았어요 |
| `job.eta` / `job.etaUnknown` / `job.segments` / `job.resumedFrom` | {t} 남음 / 남은 시간 계산 중 / 조각 {done}/{total} / {size}부터 이어받음 |
| `action.pause` / `.resume` / `.retry` / `.restartFresh` / `.cancel` | 일시정지 / 이어받기 / 다시 시도 / 처음부터 다시 받기 / 취소 |
| `action.openFile` / `.openFolder` / `.remove` / `.copyUrl` / `.copyReport` | 파일 열기 / 폴더 열기 / 목록에서 지우기 / 주소 복사 / 문제 보고용 정보 복사 |
| `action.reresolve` / `action.overwriteAndDownload` | 다시 불러오기 / 덮어쓰고 받기 |
| `toast.completed` / `toast.copied` / `toast.reportHasPath` | '{title}' 다운로드를 마쳤어요 / 복사했어요 / 복사한 정보에 파일 경로가 들어 있어요 |
| `toast.copyFailed` | 복사하지 못했어요. 다시 시도해 주세요. |
| `banner.interrupted` / `banner.resumeAll` | 지난번에 받다가 멈춘 다운로드가 {n}개 있어요. / 모두 이어받기 |
| `dialog.close.*` | 다운로드를 멈추고 닫을까요? / 받는 중인 영상이 {n}개 있어요. 닫으면 일시정지되고, 다음에 앱을 열면 이어받을 수 있어요. / 계속 받기 / 닫기 |
| `dialog.cancel.*` | 다운로드를 취소할까요? / 지금까지 받은 {size}도 함께 지워져요. / 취소하고 지우기 / 돌아가기 |
| `dialog.legacy.*` | 이전 버전 설정을 찾았어요 / 예전 VOD 클립 다운로더의 저장 폴더와 최근 VOD {n}개{cookies}를 가져올까요? / , 네이버 로그인 정보 / 가져오기 / 나중에 |
| `legacy.done` / `legacy.notFound` | 설정을 가져왔어요 / 이 폴더에서 예전 설정을 찾지 못했어요 |
| `settings.*` | 설정 / 저장 / 기본 저장 폴더 / 다운로드 / 빠른 다시보기 연결 수 / (도움말) 빠른 다시보기는 영상을 작은 조각으로 나눠 받아요. 숫자가 클수록 빠르지만 네트워크를 더 많이 써요. |
| `settings.cookie.*` | 고급: 네이버 로그인 정보 / (why) 연령 제한이나 구독자 전용 영상은 네이버에 로그인한 상태여야 받을 수 있어요. 브라우저의 네이버 로그인 쿠키 두 개를 넣으면 이 컴퓨터에만 저장되고, 치지직 영상 정보를 조회할 때만 쓰여요. / (danger) 이 값은 비밀번호와 같아요. 다른 사람에게 보여 주지 마세요. 네이버에서 로그아웃하면 값이 만료돼 다시 넣어야 해요. / 로그인 정보 사용 / 저장됨 / 저장된 값 없음 / 저장 / 지우기 / 값을 찾는 방법 / 두 값을 모두 넣어 주세요 |
| `settings.cookie.howto.steps` | 1. 브라우저에서 chzzk.naver.com에 로그인해요. 2. F12를 눌러 개발자 도구를 열어요. 3. 애플리케이션(Application) > 쿠키 > https://chzzk.naver.com 을 열어요. 4. NID_AUT, NID_SES의 값을 각각 복사해 붙여넣어요. |
| `settings.legacy.*` | 이전 버전 / 예전 VOD 클립 다운로더(명령줄 버전)의 설정과 최근 VOD를 가져와요. / 폴더 선택해서 가져오기 / 마지막 가져오기: {path} |
| `settings.about.*` | 정보 / 버전 {app} (코어 {core}) / 설정 폴더 열기 / 로그 폴더 열기 |
| `banner.settingsError` | 설정을 저장하지 못했어요. 디스크 공간과 권한을 확인해 주세요. |
| `auth.*` (Phase 3) | 허가된 채널만 사용할 수 있어요. 치지직 계정으로 로그인하세요. / 치지직으로 로그인 / 브라우저에서 로그인해 주세요 / 로그인을 마치면 자동으로 넘어가요. 남은 시간 {mm:ss} / 브라우저 다시 열기 / 취소 / 사용 허가가 없는 채널이에요 / 채널: {channelName}. 허가를 받으려면 관리자에게 채널 이름을 알려 주세요. / 다른 계정으로 로그인 / 로그인 시간이 지났어요. 다시 시도해 주세요. / 로그인을 취소했어요. / 로그인 서버에 연결하지 못했어요. 인터넷 연결을 확인해 주세요. / 다시 로그인 / 로그아웃 / 로그아웃할까요? 받는 중인 다운로드는 계속돼요. |
| `banner.sessionExpired` (Phase 3) | 로그인이 만료됐어요. 새 영상을 불러오려면 다시 로그인해 주세요. |

---

## 10. 컴포넌트 트리

Svelte 5 runes. 스토어는 `.svelte.ts` 클래스. `JobItem`은 `job`과 `progress`만 보고 그리고 동작은 전부 `JobsStore` 메서드를 거친다. 상태 판단은 Rust가 하고 프런트는 표시만 맡는다.

```
App.svelte                        view = $state<'home'|'settings'|'login'>('home')
├ AppHeader                        ├ AccountSlot (Phase 3; disabled면 빈 노드, 폭 0)  └ IconButton[설정]
├ AppBanners                       InterruptedBanner(B1) · SettingsErrorBanner(B2) · SessionBanner(B3)
├ AuthGate                         features.auth && !signedIn → view = 'login'
├ {#if view === 'home'} HomeView
│   ├ InputPanel
│   │  ├ UrlBar                    TextField + Button, 붙여넣기 즉시 resolve, 세대 번호
│   │  ├ ResolveError              InlineAlert + errorCopy
│   │  └ {#if ready} ResolveCard {:else if loading} ResolveSkeleton {:else} RecentList
│   │       ResolveCard
│   │       ├ KindBadge · AdultBadge · ContentMetaLine
│   │       ├ QualityPicker        RadioGroup, 예상 크기
│   │       ├ FolderField          pickFolder → updateSettings
│   │       ├ FilenameField        checkOutput 디바운스 150ms
│   │       ├ ConflictNotice       exists / partial(sameJob) / partialOther / duplicate
│   │       ├ OwnershipNotice      Phase 3 슬롯
│   │       └ CardActions
│   └ JobList
│      ├ JobListHeader             완료 항목 지우기
│      ├ EmptyJobs
│      └ JobGroup* → JobItem*
│           ├ KindBadge · 제목 · 화질
│           ├ JobProgress          ProgressBar + aria-valuenow/valuetext
│           ├ JobStatusLine        phase / 크기 / 조각 / 속도 / ETA / 오류 문구
│           ├ JobActions           상태별 기본 버튼 1~3개
│           └ JobMenu
├ {:else if view === 'settings'} SettingsView
│   ├ StorageSection · DownloadSection · AccountSection(Phase 3)
│   ├ CookieSection                Disclosure: 설명, Switch, SecretField x2, HowTo
│   ├ LegacySection                pick → 요약 → 적용, warnings InlineAlert
│   └ AboutSection
├ {:else} LoginView (Phase 3)      LoginIdle | LoginPending | LoginResult
├ Dialogs                          CloseGuard(D1, 'close-requested' 이벤트) · ConfirmCancel(D2) · LegacyFound(D3)
├ Toaster
├ LiveAnnouncer                    aria-live="polite" 하나
└ GlobalShortcuts

lib/
  api.ts                           invoke 래퍼 (§4)
  bindings/                        ts-rs 생성물
  stores/jobs.svelte.ts            JobsStore(Map<id, JobDto>, progress Map, 그룹·정렬 파생값, 동작 메서드, 재구독)
  stores/jobs.apply.ts             applyEvent(state, JobEvent) 순수 함수
  stores/settings.svelte.ts        SettingsStore(get/patch, 저장 오류 → 배너)
  stores/resolve.svelte.ts         ResolveStore(idle | loading{gen} | ready(view) | error(AppError))
  stores/auth.svelte.ts            AuthStore(disabled | … , Phase 3 폴링 타이머)
  stores/toast.svelte.ts
  copy/ko.ts  copy/errors.ts       errorCopy(err, ctx) → { title, body, actions: ActionId[] }
  format/{bytes,duration,date}.ts
  components/ui/                   Button, IconButton, Badge, ProgressBar, RadioGroup, Switch, TextField, SecretField,
                                   Dialog, ConfirmDialog, Menu, Toast, InlineAlert, Banner, Spinner, Skeleton, Kbd, Disclosure
```

### 단축키 (macOS는 Cmd, 그 외 Ctrl)

| 키 | 동작 |
|---|---|
| Mod+L | URL 입력줄로 포커스 |
| Mod+V (입력칸 밖) | 입력줄에 붙여넣고 바로 불러오기 |
| Enter (입력줄) / Mod+Enter (카드) | 불러오기 / 다운로드 |
| Esc | 불러오기 취소 → 카드 닫기 → 대화상자 닫기 → 설정에서 뒤로(가장 안쪽부터) |
| Mod+, | 설정 |
| Mod+Z (입력칸 밖, 대화상자·구간 편집 화면 밖) | 가장 최근에 올린 되돌리기 토스트 실행(구현 중 변경 132, D70). 되돌릴 것이 없으면 기본 동작을 막지 않는다 |
| 목록에서 위·아래 / Space / Enter / Delete | 항목 이동(roving tabindex) / 일시정지·이어받기 / 완료 항목은 파일 열기, 그 밖은 기본 버튼 / 종료 항목은 지우기, 진행 항목은 취소(D2) |

### 접근성·시각 기본

- 랜드마크 `header`, `main`, `section aria-labelledby="list-title"`, URL 입력은 `form`. 진행 막대는 `role="progressbar"` + `aria-valuenow`(정수 %) + `aria-valuetext`("58퍼센트, 2분 18초 남음"). 총량을 모르면 `aria-valuenow` 생략.
- `aria-live="polite"` 하나를 루트에 두고 상태 전이와 불러오기 결과만 읽는다. 진행률 틱은 읽지 않는다. 오류 InlineAlert는 `role="alert"`.
- 대화상자는 기본 버튼에 포커스, 포커스 가둠, 닫으면 연 요소로 복귀. 아이콘 버튼은 모두 `aria-label`. 색만으로 상태를 전달하지 않는다(아이콘·문구·테두리 병행). 대비 본문 4.5:1, 보조 3:1. `prefers-reduced-motion`이면 스켈레톤·줄무늬·강조 애니메이션을 끈다.
- `lang="ko"`, 긴 제목은 `word-break: keep-all; overflow-wrap: anywhere`. 본문 14px, 최소 12px, rem 단위.
- 색은 `app.css`의 커스텀 프로퍼티(`--bg --surface --surface-2 --border --fg --fg-muted --accent --accent-soft --danger --danger-soft --warning --success --kind-rewind --kind-vod --kind-clip --focus`)로 라이트·다크 두 벌. 강조색은 중립 청록(치지직 브랜드 색·로고를 쓰지 않는다). 글꼴 `system-ui, "Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans KR", sans-serif`. 모서리 8px(배지 6px), 진행 막대 6px, 그림자는 대화상자·메뉴에만.
- 상태별 표현: 진행 `accent`, 링크 갱신 `accent` 줄무늬, 일시정지·중단 `fg-muted`, 실패 `danger` 테두리 + `danger-soft` 오류 줄, 완료는 막대를 숨기고 `success` 체크. 배지는 `kind-*` 테두리와 글자만, 면은 투명. 성인 배지는 `danger` 테두리.

---

## 11. 플러그인·capabilities·CSP

```rust
tauri::Builder::default()
    .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| { /* main 창 show + unminimize + set_focus */ }))  // 반드시 처음
    .plugin(tauri_plugin_dialog::init())
    .plugin(tauri_plugin_opener::init())
    .setup(setup)
    .on_window_event(|w, e| if let WindowEvent::CloseRequested { api, .. } = e { /* running > 0이면 api.prevent_close(); emit("close-requested", {running}) */ })
    .invoke_handler(tauri::generate_handler![...])
```

- `single-instance`는 `cfg(any(target_os = "macos", windows, target_os = "linux"))` 타깃 의존성. `dialog`·`opener`는 Rust에서만 부르고 JS 권한을 주지 않는다. `window-state`·`store`·`fs`·`log`·`deep-link`·`notification`은 쓰지 않는다. `updater`는 Phase 4(그때까지 `createUpdaterArtifacts`·`plugins.updater`가 없으므로 PR 빌드에 서명 키가 필요 없다).
- `build.rs`의 `AppManifest::new().commands(&[...])`로 앱 command를 명시적 허가제로 바꾼다. 권한 식별자 형식(`allow-app-info` 등)은 1단계에서 생성된 `gen/schemas`로 확인한다.

```json
{ "$schema": "../gen/schemas/desktop-schema.json", "identifier": "default", "windows": ["main"],
  "permissions": ["core:default",
    "allow-app-info", "allow-get-settings", "allow-update-settings", "allow-set-naver-cookies", "allow-clear-naver-cookies",
    "allow-import-legacy", "allow-pick-folder", "allow-resolve", "allow-check-output", "allow-enqueue", "allow-list-jobs",
    "allow-subscribe-jobs", "allow-pause-job", "allow-resume-job", "allow-remove-job", "allow-clear-finished",
    "allow-open-output", "allow-reveal-output", "allow-quit", "allow-auth-status"] }
```

```json
"app": { "withGlobalTauri": false, "security": {
  "csp": { "default-src": "'self'", "script-src": "'self'", "style-src": "'self'", "img-src": "'self' data:",
           "media-src": "'self' watch: http://watch.localhost blob:", "connect-src": "ipc: http://ipc.localhost watch: http://watch.localhost", "object-src": "'none'", "base-uri": "'none'",
           "frame-ancestors": "'none'", "form-action": "'none'" },
  "freezePrototype": true } }
```

- `media-src`는 받기 전 미리보기 `<video>`가 `watch:` 주소(Windows는 `http://watch.localhost`)를 읽게 PV-3에서 더했다(구현 중 변경 109). PV-6에서 `blob:`(hls.js가 만든 MediaSource를 video에 붙인다)를 더했다(구현 중 변경 113). `connect-src`는 hls.js가 `watch:` 주소의 playlist·조각을 fetch하므로 PV-6에서 `watch: http://watch.localhost`를 더했다. `worker-src`는 더하지 않는다(hls.js `enableWorker: false`).
- Svelte 5 + Vite는 CSS를 파일로 뽑고 `style:` 지시자는 CSSOM이라 `'unsafe-inline'`이 필요 없을 것으로 본다. 1단계 `tauri build --debug`에서 CSP 위반을 확인한다. `devCsp`를 쓰면 HMR용 `ws://localhost:1421`을 더한다.
- `core:default`로 시작한다. 더 좁힐 때는 Channel 전달과 `listen('close-requested')`가 여전히 되는지 함께 확인한다.

---

## 12. Phase 3 자리 (Phase 2에서는 꺼 둠)

- **기능 플래그**: `AppInfo.features.auth`. cargo feature `auth`로 정하고 Phase 2 빌드는 `false`. 프런트는 이 값 하나로만 분기한다.
- **AuthStore**: `disabled`(Phase 2 고정) | `signedOut` | `pending{expiresAt}` | `signedIn{channelId, channelName}` | `denied{channelName}` | `expired` | `cancelled` | `error`. `auth-changed` emit으로 갱신한다.
- **AuthGate**(`App.svelte`): `auth !== disabled && !signedIn`이면 `view = 'login'`. 다운로드 목록은 로그인 화면 뒤에서도 계속 돈다(코어는 앱 세션 토큰을 쓰지 않는다).
- **AccountSlot**: Phase 2에서는 빈 노드. Phase 3에서 `채널이름 v` + 로그아웃.
- **셸**: `AuthState { Unknown | SignedOut | Pending { sid: Secret, poll_secret: Secret, started } | SignedIn { channel_id, channel_name, token: Secret, expires_at } }`. 토큰은 `{app_config_dir}/session.json`(0600, `atomic_write`, `SessionStore`). `CredentialStore`는 네이버 쿠키 전용 스키마라 섞지 않는다. 로그인 흐름(chzzk-oauth.md §9): `auth_login`이 Rust reqwest로 Worker `POST /auth/start` → Rust opener `open_url`로 브라우저 → Rust 태스크가 2초 간격 최대 5분 poll → `SessionStore` 저장 + `emit("auth-changed")`. JS는 Worker 주소도 토큰도 모른다. reqwest는 코어와 같은 버전·feature로 TLS 스택을 하나로 둔다.
- **본인 영상 검사**: `resolve`가 `ResolvedDto.ownership`을 채워 UI가 미리 막고(`notOwn`·`unknown`이면 다운로드 비활성), `enqueue` 앞의 `OwnershipGate`가 실제로 강제한다(최근 resolve 캐시 32개, 없으면 다시 resolve. 로그인 안 함 → `notLoggedIn`, `Some(false)` → `notOwnContent`, `None` → `ownershipUnknown`으로 **거부**). `JobRecord.channel_id`로 `resume_job`과 `auth-changed` 때 현재 채널과 다시 비교해 다르면 재개를 거부한다(`.part`는 유지). 클립은 `ownerChannel` 기준(제작자 포함 여부는 열린 질문 4). Phase 2의 게이트는 항상 허용이다. 기능 ① 편집자 위임으로 판정 대상은 "로그인 채널 또는 그 채널 주인이 맡긴 채널"로 넓어진다(맡은 채널의 생방송은 v1에서 제외). 설계는 `docs/design/features/delegation.md` §9, Worker 쪽은 `worker.md` 구현 중 변경 105·106, 문구·용어는 디자인 시스템 ADR-0026이고, 셸 구현은 ①-4의 구현 중 변경 항목이 기록한다.
- **세션 만료**: 새 resolve가 401이면 B3 배너 + `view = 'login'`. 진행 중인 다운로드는 유지.
- **업데이트**: Phase 4에서 Bearer 토큰이 생기면 설정 > 정보에 `[업데이트 확인]`을 더한다. 업데이트 확인·설치는 Rust command로 하고 `updater_builder().header(...)`로 토큰을 붙인다.

---

## 13. 테스트 전략

| 층 | 도구 | 무엇을 |
|---|---|---|
| `crates/shell` | `tokio::test(start_paused)`, 가짜 `Backend`, `tempfile` | 동시성 상한 2, FIFO, pause/resume/remove 전이, `remove_job`의 종료 대기 → `discard_partial` 순서, `restart`, `Progress` → `Status` 순서, sink 실패 무시, 구독 교체 시 스냅샷, `duplicateOutput`, `quit`(3초 상한, `paused` 저장), 오류 매핑(`ErrorKind` 전체 + payload), `partial_bytes`가 실제 `.part`·sidecar 기준인지(코어 `Sidecar::new`로 만든다), `check_output` 세 판정과 `free_file_name`(200바이트 안), jobs.json 왕복과 `.bad-{ts}`, reconcile 각 행, 쿠키 토글 교체, 첫 실행 legacy 후보 1회, Send 컴파일 검사, 비밀 누출(쿠키 `NIDSECRET` 넣고 전체 흐름 → 로그·모든 `JobEvent` JSON에 없음), DTO JSON 스냅샷(`{"type":"status",…,"partialBytes":…}`, `ContentRef`·`PlaybackKind` 모양, `u64`가 `number`) |
| `app/src-tauri` | `tauri` `test` feature, `mock_builder` + `get_ipc_response` | command 인자의 camelCase와 `AppError` 직렬화. 가능하면 `generate_context!()`로 AppManifest·capabilities까지(11단계에서 확인). 안 되면 command 목록과 capabilities 파일을 비교하는 테스트 |
| 프런트 단위 | vitest 5 + jsdom | `applyEvent` 순수 함수, `errorCopy` 표 테스트(모든 code × 위치), `format/bytes`(코어 golden 12건), `format/duration` |
| `api.ts` | `mockIPC` + `clearMocks` | command 이름과 인자. mock은 인자를 직렬화하지 않고 Channel 객체를 그대로 넘기므로 `args.onEvent.onmessage(...)`를 직접 불러 전달을 흉내 낸다 |
| 컴포넌트 | `@testing-library/svelte` 5.4(`svelteTesting()`), user-event, jest-dom | `vi.mock('$lib/api')`. UrlBar의 `invalidUrl`과 세대 번호, QualityPicker 기본 선택, ConflictNotice 세 형태 → `EnqueueRequest` 값, JobItem의 상태별 버튼(표 전체), SettingsView가 쿠키 값을 다시 채우지 않는지, CloseGuard |
| 타입 | `svelte-check`, bindings drift(`git diff --exit-code`) | |
| e2e | v1에서는 하지 않는다 | tauri-driver가 macOS를 지원하지 않는다. 3 OS 빌드 스모크 + 수동 체크리스트(`docs/design/app.md` 끝) |

`test/setup.ts`는 jsdom에 `crypto.getRandomValues`를 채우고 `afterEach(clearMocks)`를 건다.

---

## 14. CI

`core.yml`은 그대로 둔다. 새로 `.github/workflows/app.yml`:

```yaml
on:
  pull_request: { paths: ["app/**", "crates/**", "Cargo.toml", "Cargo.lock", ".cargo/**", ".github/workflows/app.yml"] }
  push: { branches: [master], paths: [같음] }
env: { CARGO_TERM_COLOR: always, CARGO_INCREMENTAL: "0", AWS_LC_SYS_PREBUILT_NASM: "1" }
jobs:
  shell:      # 3 OS. webkit·프런트 빌드 불필요
    - cargo clippy -p chzzk-shell --all-targets --locked -- -D warnings
    - cargo test -p chzzk-shell --locked
    - git diff --exit-code app/src/lib/bindings      # ubuntu에서만
  frontend:   # ubuntu, pnpm/action-setup@v6, setup-node@v7 (node 24, cache pnpm)
    - pnpm install --frozen-lockfile; pnpm check; pnpm test; pnpm build
  tauri:      # 3 OS, needs [shell, frontend]. ubuntu는 apt
    - pnpm install --frozen-lockfile && pnpm build   # frontendDist 선행
    - cargo clippy -p chzzk-app --all-targets --locked -- -D warnings
    - cargo test -p chzzk-app --locked
    - pnpm tauri build --ci --debug --no-bundle      # PR
    # master·workflow_dispatch: pnpm tauri build --ci --no-sign (번들) + upload-artifact 7일
```

- 모든 작업은 checkout 전에 `core.autocrlf=false`, rust-cache는 `workspaces: ". -> target"`.
- Ubuntu apt: `libwebkit2gtk-4.1-dev build-essential curl wget file libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev`(번들 때 `patchelf`). 러너는 `ubuntu-22.04` 유지(산출물의 최소 glibc).
- `core.yml`의 `paths`에는 `crates/**`가 이미 있어 셸 변경도 코어 CI를 돌린다. 코어 작업은 `-p chzzk-core`라 영향 없다.
- `CLAUDE.md` 검증 게이트에 `cargo clippy -p chzzk-shell …`, `cargo test -p chzzk-shell`, `pnpm check`, `pnpm test`를 더하고 `chzzk-app`은 `pnpm build` 뒤에만 컴파일된다고 적는다.

---

## 15. 구현 순서 (작은 커밋, 각 커밋에 해당 테스트 포함)

1~10단계는 Tauri 없이 진행되므로 stacked PR을 둘로 나눈다: **PR A** `crates/shell`(1~10), **PR B** 앱 + 화면(11~19). 각 단계가 끝나면 ROADMAP "현재 위치"를 갱신한다.

| # | 커밋 | 파일 | 통과해야 할 것 |
|---|---|---|---|
| 1 | 골격 | `app/`(Vite + Svelte 5 + TS, `index.html`, `vite.config.ts`, `App.svelte` 빈 화면), `app/src-tauri/`(Builder·플러그인·빈 command), `Cargo.toml` members, `.gitignore`, `tauri.conf.json`(창·CSP·identifier). 확인해서 이 문서 "구현 중 변경"에 적는다: `frontendDist` 없이 `cargo check -p chzzk-app`이 되는지, `tauri::async_runtime::handle().inner()`로 tokio `Handle`을 얻는지, TLS provider(`cargo tree -i aws-lc-sys/ring`), 권한 식별자 형식, `app_log_dir` 실제 경로, CSP 위반 | `pnpm tauri dev`, `pnpm tauri build --debug --no-bundle`, `pnpm check` |
| 2 | shell 골격 + 오류 DTO | `crates/shell/{Cargo.toml,src/lib.rs,src/error.rs,src/dto.rs(빈)}`, `.cargo/config.toml`, `tests/error_map.rs` | `ErrorKind` 전체 → `ErrorCode` 매핑, payload, JSON 스냅샷, bindings 생성 |
| 3 | 나머지 DTO | `dto.rs`(`ResolvedDto`, `OutputCheck`, `EnqueueRequest`, `JobDto`, `ProgressDto`, `JobEvent`, `SettingsDto`, `AppInfo`), `tests/dto_json.rs` | 스냅샷, `u64` → `number`, `ContentRef`·`PlaybackKind` 모양 일치 |
| 4 | Backend trait | `backend.rs`, `tests/common/fake.rs`(스크립트형 가짜 Backend: 진행률 시퀀스·오류·취소 대기) | Send 컴파일 검사 |
| 5 | JobStore | `jobs.rs`(JobRecord, 읽기/쓰기, `.bad-{ts}`) | 왕복, nextId, 깨진 파일 |
| 6 | reconcile | `jobs.rs` | §7.1 표 각 행(코어 `Sidecar::new` + `atomic_write`로 sidecar 생성) |
| 7 | 매니저 큐 | `manager.rs`, `events.rs` | 동시성 2, FIFO, `Added`→`Progress`→`Status` 순서, sink 실패 무시, 구독 교체 스냅샷, `duplicateOutput` |
| 8 | 매니저 제어 | `manager.rs`(pause/resume/remove/quit/restart), `output.rs`(`check_output`, `free_file_name`) | 상태 전이 표, remove 순서, `partial_bytes`, resolve 실패 시 `.part` 반영, `quit` 3초, `check_output` 세 판정 |
| 9 | SettingsService | `services.rs`(AppPaths 폴백, 클라이언트 교체, 최근 VOD, 첫 실행 legacy 후보, `ownership.rs` 항상 허용 게이트) | 교체, legacy 1회, 비밀 누출 |
| 10 | shell CI | `app.yml`의 `shell` 작업, CLAUDE.md 게이트 | 3 OS 녹색 |
| 11 | command 배선 | `commands.rs`, `sink.rs`, `lib.rs`(setup·로그·창 닫기 이벤트·`request_user_attention`), `build.rs` AppManifest, `capabilities/default.json` | IPC 테스트, CSP 위반 없음, `pnpm tauri dev`로 `resolve` 수동 확인 |
| 12 | 프런트 기반 | `api.ts`, `bindings` import, `stores/jobs.apply.ts`, `copy/ko.ts`, `copy/errors.ts`, `format/*`, vitest 설정, `test/setup.ts`, `app.css` | `applyEvent`, `errorCopy` 표, `format` golden, `mockIPC` |
| 13 | UI 기본 요소 | `components/ui/*`, `App.svelte` 뷰 전환, AppHeader, Toaster, LiveAnnouncer, GlobalShortcuts | 컴포넌트 테스트(Dialog 포커스 가둠, RadioGroup) |
| 14 | 받기 화면 | UrlBar(세대 번호), ResolveSkeleton, ResolveError, RecentList, ResolveCard 일체(QualityPicker, FolderField, FilenameField, ConflictNotice, OwnershipNotice 슬롯) | 컴포넌트 테스트: `invalidUrl`, 기본 화질, 충돌 세 형태 → `EnqueueRequest`. (웹뷰 수동 확인 — CSP 위반 없음, 실제 주소로 `resolve` — 은 17행으로 옮겼다, 구현 중 변경 42·44) |
| 15 | 작업 목록 화면 | JobsStore(재구독), JobList·JobGroup·JobItem·JobProgress·JobStatusLine·JobActions·JobMenu, EmptyJobs, D2, B1 | 상태별 버튼 표, 정렬·그룹, 512 MiB 확인, 모두 이어받기 |
| 16 | 설정 화면 | SettingsView 다섯 섹션, D3, B2 | 쿠키 값 미복원, 즉시 저장, 가져오기 warnings InlineAlert |
| 17 | 창 닫기·마무리 | CloseGuard(D1) ↔ `close-requested`·`quit`, `request_user_attention`, 접근성 점검(aria, 포커스 복귀, reduced-motion), setup 실패 안내(38(바)) | 수동 3 OS 스모크 체크리스트(14에서 옮긴 `pnpm tauri dev` 웹뷰 콘솔 CSP 위반 없음·실제 주소로 `resolve`·텍스트 드롭·창 포커스·입력칸 밖 붙여넣기 포함) |
| 18 | 앱 CI | `app.yml`의 `frontend`·`tauri` 작업 | 3 OS 녹색 |
| 19 | 문서 | ROADMAP, CLAUDE.md(레이아웃·명령·게이트), 이 문서 "구현 중 변경" 정리 | - |

**수동 스모크 체크리스트(17단계)**: 빠른 다시보기·일반 VOD·클립 각 1건 받기 → 일시정지 → 앱 종료(D1) → 재시작(B1) → 이어받기 → 완료 → 파일 열기·폴더 열기. 같은 경로 두 번 추가(`duplicateOutput`). 완성 파일이 있는 이름으로 추가(번호 붙이기). D1 `[닫기]` 두 번 누르기·3초 대기 중 Cmd+Q(38(가)). 읽을 수 없는 `jobs.json`으로 시작(38(바)). 쿠키 넣고 켜기·끄기. 옛 폴더 가져오기. 창 폭 720에서 레이아웃. 다크 모드.

---

## 16. 열린 질문 (사용자 결정)

### 사용자 답변 (2026-10-05) — 아래 질문보다 우선한다

- **identifier: `io.github.chnu-kim.chzzk-downloader`** (repo 이름과 일치)
- **클립 소유: 원 채널(`ownerChannel`)만.** 채널 ID를 모르면(`None`) 거부(fail closed)
- **기본 저장 폴더: OS 비디오 폴더/치지직** (설계안 기본값 유지, 없으면 다운로드/치지직)
- **v1에 모두 포함**: 완료 OS 알림(`notification` 플러그인), 동시 다운로드 수 설정(기본 2, 1~3, 코어 `UserSettings`에 필드 추가), 재시작 후 자동 이어받기 설정 토글, 드래그 앤 드롭·클립보드 감지(창 포커스 때 치지직 링크 제안, `clipboard-manager` 읽기 권한만)
- "항상 Windows 파일명 규칙"(질문 7)은 v1 제외

1. **동시 다운로드 상한.** v1은 상수 2(빠른 다시보기 둘이면 연결 8개). 실측 뒤 1로 낮추거나 설정(1~3)으로 열 것인가? 설정으로 열면 코어 `UserSettings`에 `max_parallel_downloads`를 더한다.
2. **재시작 후 자동 이어받기.** v1은 배너를 한 번 눌러야 한다. 설정 토글이 필요한가?
3. **기본 저장 폴더.** `~/Movies/치지직`(OS 비디오 폴더) → 없으면 `다운로드/치지직`. 다운로드 폴더를 우선할 것인가?
4. **본인 영상 검사에서 `None`(채널 ID 없음)의 기본.** 거부(fail closed)를 권장한다. 클립 제작자(`makerChannel`)도 허용할지는 chzzk-oauth.md 열린 질문 5.
5. **`identifier`.** `io.github.chnu-kim.vod-downloader`로 둔다. 한 번 정하면 바꿀 수 없으므로 1단계 전에 확정이 필요하다.
6. **클립보드 감시·드래그 앤 드롭.** v1에서 뺐다. 필요하면 v1.1에 `clipboard-manager` 플러그인(읽기 권한만)과 `dragDropEnabled` 검증을 더한다.
7. **"항상 Windows 파일명 규칙" 설정**(core.md §6 보류). macOS에서 만든 파일을 NTFS로 옮기는 사용자가 있는가?
8. **완료 알림.** `request_user_attention`만으로 충분한가? OS 알림이 필요하면 `notification` 플러그인을 더한다.

---

## 17. 확인한 버전 (2026-10-05, crates.io·npm 재조회)

| 패키지 | 버전 | 메모 |
|---|---|---|
| `tauri` / `tauri-build` | 2.12.1 / 2.7.1 | 3.0.0-alpha는 쓰지 않는다 |
| `tauri-plugin-dialog` / `-opener` / `-single-instance` | 2.8.1 / 2.7.0 / 2.5.2 | Rust에서만 |
| `tauri-plugin-updater` | 2.13.1 | Phase 4 |
| `ts-rs` | 12.0.1 | `TS_RS_LARGE_INT=number` |
| `tracing-subscriber` / `tracing-appender` | 0.3.23 / 0.2.5 | |
| `@tauri-apps/api` / `cli` | 2.12.1 | |
| `svelte` / `vite` / `@sveltejs/vite-plugin-svelte` | 5.57.1 / 8.3.2 / 7.3.1 | |
| `@sveltejs/kit` / `adapter-static` | 3.0.0 / 4.0.0 (2026-10-01) | 쓰지 않는다 |
| `typescript` | ~6.0 | 최신 7.0.2는 svelte-check 4.7.6 peer(^5 \|\| ^6) 밖 |
| `svelte-check` / `vitest` / `jsdom` | 4.7.6 / 5.0.3 / 30.1.2 | vitest 5는 node ^22.12 또는 ^24 |
| `@testing-library/svelte` / `jest-dom` / `user-event` | 5.4.2 / 7.0.1 / 14.6.7 | |
| Node / pnpm | 24 LTS / 12.x | `packageManager` 필드로 고정 |

---

## 구현 중 변경

구현하면서 설계와 달라졌거나 설계가 모호해 고른 내용이다. 단계 번호는 §15 기준이다.

**읽는 법.** 번호는 적은 순서이고 고치지 않는다. 같은 주제를 뒤 항목이 다시 다루면 **뒤 항목이 이긴다**. 위 본문(§0~§17)보다 이 절이 우선하고, 이 절보다 §16 "사용자 답변"이 우선한다. 본문을 읽다가 아래 주제에 닿으면 오른쪽 항목을 먼저 본다.

| 주제 (본문 위치) | 지금 기준 |
|---|---|
| identifier·플러그인 다섯 개·JS 플러그인 권한 없음 (§2·§11) | 1, 2 (클립보드도 Rust command `clipboard_link`로 읽는다, 37) |
| bindings 생성·최신 검사 (§2·§14의 `git diff`) | 14 (`cargo test -p chzzk-shell --test bindings`) |
| 코어 `UserSettings` 필드 (§1·§3 "코어 API 그대로") | 28 (22를 앞당김, core.md 구현 중 변경 53) |
| `jobs.json` 쓰기 위치 (§7.1·29(다)) | 32 (잠금 밖 쓰기 스레드) |
| `quit`이 멈춘 작업 상태 (§6.1) | 30 (`interrupted`), 종료 한 번만은 38(가) |
| 쿠키 가져오기·토글 (§7.2·34) | 36, 130(처음 저장하면 켬·저장됨·꺼짐 문구) |
| 드래그 앤 드롭·`dragDropEnabled: false` (§11) | 5, 44(가) |
| 상태별 버튼 (§8.5 그림) | 45 (ui-visual §6.5) |
| 완료 알림 (§6.1·§16) | 37, 47 (실패에도 OS 알림) |
| macOS Cmd+Q·메뉴 Quit (§6.1 D1, 37 "창 닫기와 앱 종료") | 52 (기본 메뉴의 Quit은 가드를 지나친다 → 보통 메뉴 항목 + `request_quit`) |
| CI 작업 (§14) | **55** (단일 `ci.yml`, `docs/design/cicd.md`가 기준). 35·49는 기록, 51(가)(Linux 패키지 이름)는 그대로 |
| 다른 프로세스 막기 (§6.1 "중복 방지 세 겹"의 (2)) | 51(다) (single-instance + 데이터 폴더 `app.lock`) |
| 컴포넌트 나눔 (§10) | 48 "하지 않은 것" (3) |
| `on_existing`·`skipped`의 `.part` (§6.4 표·§6.1 상태 표) | 53 |
| 경로 열쇠·`..` 거부 (§6.1 중복 방지·§6.4) | 54 |
| e2e (§13 표의 "v1에서는 하지 않는다") | **57** (웹 E2E Playwright + 네이티브 E2E tauri-driver, `docs/design/cicd.md` 구현 중 변경 36~) |
| 웹뷰·OS 수동 확인 (§15 14·17행) | 아래 "수동 스모크 체크리스트 결과" 표. 미확인 항목은 사람이 3 OS에서 본다 |
| Phase 3 자리·로그인 화면·업데이트 (§12·§8.9·§9 auth 문구) | 본인 영상 검사·이어받기는 **63**(worker.md 구현 중 변경 82·83), 맡은 채널 판정·판정 직전 확인·자동 이어받기 둘째 깃발은 **79**. **59** (`docs/design/worker.md` §11이 기준: 빌드 env로 켜는 auth, 토큰 둘, 3일 유예, 10분 pending, 런타임 updater endpoint, 시작 때 자동 확인). 화면(로그인 화면·AccountSlot·copy)은 **61** (worker.md 구현 중 변경 62~66). 업데이트 배선·[다시 연결] 보강은 **62**(worker.md 구현 중 변경 67~78) |
| 시각·문구 규칙의 코드 원천·검사 (§8·§9·§10, 디자인 시스템 적용 단계 (a)) | **67**이 규칙의 소유를 `docs/design/system/`으로 옮겼고, 원천·생성기·gate 넷의 구현에서 고른 것은 **68** |
| 서비스 공지 `GET /notice`를 앱이 읽는 계약 (§0·§12·§8.9, D41) | **72** (Worker 쪽은 `worker.md` 구현 중 변경 100, 앱의 소비는 (f)) |
| 구간 받기(기능 ②, `docs/design/features/range.md`) | 셸 **80**, 앱 카드 **88**, 끝난 상태와 남은 관찰 **89**(코어는 `core.md` 구현 중 변경 64) |
| 작업 행 접근 이름·낭독·토스트 수명·단축키 Mod+Z (§10, 45) | **132** (D70, ADR-0033) |

1. **§15-1 identifier.** §2의 `io.github.chnu-kim.vod-downloader` 대신 §16 답변대로 `io.github.chnu-kim.chzzk-downloader`를 쓴다. `app/src/tauri-conf.test.ts`가 identifier·창 크기·CSP·`withGlobalTauri`·`dragDropEnabled`를 고정한다.
2. **§15-1 플러그인.** §0·§11의 세 개에 더해 §16 답변대로 `tauri-plugin-notification` 2.5.1·`tauri-plugin-clipboard-manager` 2.4.1을 골격에서부터 Builder에 등록한다. 다섯 개 모두 Rust에서만 부르므로 JS 패키지(`@tauri-apps/plugin-*`)와 capabilities 플러그인 권한은 넣지 않았다. 클립보드를 JS에서 읽기로 하면 그때 `clipboard-manager:allow-read-text` 하나만 더한다.
3. **§15-1 `crates/shell` 앞당김.** workspace members를 §2대로 한 번에 맞추려고 의존성 없는 `crates/shell`(빈 `lib.rs`)을 1단계에 만들었다. 내용은 §15-2부터 채운다.
4. **§15-1 `envPrefix`.** §2의 `TAURI_` 대신 `['VITE_', 'TAURI_ENV_']`. Tauri v2가 빌드 변수를 `TAURI_ENV_*`로 넘기고, `TAURI_`는 Phase 4의 `TAURI_SIGNING_PRIVATE_KEY`까지 번들에 노출할 수 있다. 템플릿대로 `server.watch.ignored: ['**/src-tauri/**']`도 둔다.
5. **§15-1 `dragDropEnabled: false` 유지.** §16에서 URL 드래그 앤 드롭을 넣지만 네이티브 드롭 핸들러는 파일 경로만 넘기고, 이것을 꺼야 웹뷰가 HTML5 `drop`(`text/uri-list`·`text/plain`)을 받는다(Windows는 필수). `true`로 "고치지" 않는다. 3 OS 실제 동작은 드래그 앤 드롭 구현 단계에서 확인한다.
6. **§15-1 확인: `frontendDist` 없이 컴파일.** `app/dist`가 없는 상태에서 `cargo check -p chzzk-app`이 통과한다(macOS, 2026-10-05). `custom-protocol` feature 없이(=`cargo` 직접 실행) 빌드하면 `generate_context!`가 `devUrl`을 쓰기 때문이다. `app/dist`·`gen/`·`permissions/autogenerated/`를 모두 치운 깨끗한 상태에서도 `cargo clippy/test -p chzzk-app`이 통과하고 두 생성 폴더가 다시 만들어졌다. 따라서 `cargo clippy/test --workspace`는 프런트 빌드 없이 돈다. `pnpm tauri build`만 `beforeBuildCommand`로 `dist`를 먼저 만든다.
7. **§15-1 확인: tokio `Handle`.** `tauri::async_runtime::handle().inner().clone()`으로 `tokio::runtime::Handle`을 얻는다(`chzzk_app_lib::tokio_handle`, setup에서 한 번 호출). 앱 crate는 `tokio`(features `rt`)를 직접 의존한다.
8. **§15-1 확인: TLS provider.** 현행 유지(aws-lc-rs). `cargo tree -i ring --target all`은 출력 없음(ring을 끌어오는 crate가 없다). `cargo tree -i aws-lc-sys`는 `aws-lc-rs → rustls → reqwest → chzzk-core` 한 갈래뿐이다. tauri 2.12.1도 `reqwest` 0.13.5를 쓰지만 TLS feature 없이 쓰므로 `-p chzzk-app`에는 `rustls`·`aws-lc-sys`가 없다. 코어를 셸에 붙이면 같은 0.13.5라 한 벌로 합쳐질 것으로 보며, §15-11에서 `cargo tree -i aws-lc-sys -p chzzk-app`로 다시 확인한다.
9. **§15-1 확인: 권한 식별자 형식.** `build.rs`의 `AppManifest::new().commands(&["app_info"])`로 생성된 `gen/schemas/desktop-schema.json`에 `allow-app-info`·`deny-app-info`가 있다. 접두사 없는 `allow-<kebab-command>` 형식이 §11과 같다. 골격의 capabilities는 `core:default` + `allow-app-info`다. `gen/`과 `tauri-build`가 매 빌드 다시 쓰는 `permissions/autogenerated/`는 `.gitignore`에 둔다.
10. **§15-1 확인: `app_log_dir`.** macOS 실측 `~/Library/Logs/io.github.chnu-kim.chzzk-downloader`(debug 빌드 setup에서 출력). Windows·Linux는 §15-11 로그 배선 때 확인한다.
11. **§15-1 확인: CSP(정적 확인만).** `pnpm build` 결과 `dist/index.html`에 인라인 `<script>`·`<style>`·`style=`가 없고 JS·CSS가 `/assets/*` 파일로만 나온다. `pnpm tauri build --debug --no-bundle` 바이너리와 `pnpm tauri dev`가 창을 띄우는 것까지 확인했지만 웹뷰 콘솔을 CLI에서 읽을 수 없어 **런타임 CSP 위반 여부는 확인하지 못했다**. §15-11에서 개발자 도구로 다시 본다. `devCsp`는 아직 두지 않는다(dev에서 Vite가 주입하는 `<style>`이 막히면 그때 더한다).
12. **§15-1 pnpm·도구 버전.** `packageManager: "pnpm@12.9.1"`(로컬 pnpm 10.28이 자동 전환함). `typescript ~6.0`(6.0.3). `vite.config.ts`는 `process`를 쓰므로 `tsconfig.node.json`(`@types/node` 24.19.1)으로 따로 검사하고 `pnpm check`가 `svelte-check`와 `tsc -p tsconfig.node.json`을 함께 돈다. vitest는 §15-12보다 앞당겨 `tauri.conf.json` 불변식 테스트 하나로 시작한다(`pnpm test`가 빈 상태로 실패하지 않게).
13. **§15-1 아이콘.** 치지직 로고·브랜드 색 없이 청록 바탕 아래 화살표의 `icons/icon-source.svg`를 만들고 `pnpm tauri icon`으로 생성했다. 데스크톱 전용이라 `android/`·`ios/` 산출물은 커밋하지 않는다.
14. **§15-2 bindings 생성 방식.** `#[ts(export)]`와 `.cargo/config.toml`(`TS_RS_EXPORT_DIR`·`TS_RS_LARGE_INT`)을 쓰지 않는다. `#[ts(export)]`는 `cargo test`마다 파일을 고쳐 써서 "bindings가 최신인가" 검사를 스스로 통과시킨다. 대신 `chzzk_shell::bindings::export(dir)`가 `ts_rs::Config::new().with_large_int("number")`로 루트 타입과 의존 타입을 모두 쓰고 `index.ts`(`export type * from "./X"`)를 만든다. `tests/bindings.rs`가 임시 폴더에 만든 결과와 커밋된 `app/src/lib/bindings`를 파일 목록·내용 양쪽으로 비교한다(낡은 파일도 잡는다). 다시 만들기: `UPDATE_BINDINGS=1 cargo test -p chzzk-shell --test bindings`. 그래서 §14 CI의 `git diff --exit-code app/src/lib/bindings`는 `cargo test`가 대신한다. derive만 해도 `output_path`가 생기는 것은 ts-rs-macros 12.0.1 소스로 확인했다.
15. **§15-2 `JobId`.** `pub type JobId = u64` 대신 newtype `pub struct JobId(pub u64)`. 타입 별칭은 TS 정의가 생기지 않아 `api.ts`가 `JobId`를 import할 수 없다. serde newtype이라 JSON은 그대로 숫자이고 TS는 `export type JobId = number`다. (`#[serde(transparent)]`는 ts-rs가 경고를 내므로 붙이지 않는다. 붙이지 않아도 직렬화 모양은 같다.)
16. **§15-2 코어 타입의 TS 모양.** `#[ts(type = "...")]` 문자열 대신 셸 미러 타입(`PlaybackKindTs` 등, 코어와 같은 serde 속성, `#[ts(rename = "PlaybackKind")]`)을 `#[ts(as = "...")]`로 붙인다. 이름 있는 TS 타입과 import가 생기고, 미러와 코어의 직렬화가 같은지는 `tests/dto_json.rs`(§15-3)가 검사한다.
17. **§15-2 `RequestKind`.** 코어 `RequestKind`는 `Serialize`가 아니어서 셸 `RequestKindDto`(`"api"|"mpd"|"media"`, TS 이름 `RequestKind`)로 옮긴다.
18. **§15-2 `AppError` 세부.** `Serialize`와 함께 `Deserialize`도 붙인다(`jobs.json`의 `lastError`). 셸 오류 생성자는 `job_not_found`·`duplicate_output`·`invalid_input`·`file_missing`(payload `path`)·`not_logged_in`·`not_own_content`·`ownership_unknown`·`internal`이고 모두 `resumable = false`·`stage = None`이다. 작업 오류는 `AppError::from(e).at(Stage::Download)`로 단계를 붙인다. `Encrypted`·`Unsupported`·`Parse`·`SourceChanged`·`LengthMismatch` 등은 §5대로 payload가 없고 `message`(코어 Display)에 세부가 있다. `Network` 표본을 만들려고 `reqwest`를 dev-dependency로 둔다(잘못된 주소의 `build()` 오류, 네트워크 없음).
19. **§15-3 `ContentKind`.** 코어 `ContentKind`에는 `rename_all`이 없어 `"Video"`·`"Clip"`으로 직렬화된다. §5·§7.1이 적은 `"video"`·`"clip"`이 되도록 셸 `ContentKindDto`(camelCase, TS 이름 `ContentKind`, `From<ContentKind>`)를 `JobDto.kind`·`ContentMetaDto.kind`에 쓴다. 코어는 바꾸지 않는다. `ContentRef`·`PlaybackKind`·`Phase`는 코어 직렬화 그대로이고 미러(`ContentRefTs`·`PlaybackKindTs`·`PhaseTs`)는 TS 모양에만 쓴다.
20. **§15-3 `defaultQualityIndex`.** `usize` 대신 `u32`(TS `number`). 플랫폼마다 폭이 다른 타입을 DTO에 두지 않는다.
21. **§15-3 `SettingsPatch.downloadFolder`.** `Option<Option<String>>` 대신 `Nullable<String>`(`Keep`·`Clear`·`Set`). serde는 `null`을 바깥 `None`으로 읽어 키 없음과 구분하지 못하고, `deserialize_with`는 ts-rs가 읽지 못해 빌드마다 경고를 낸다. TS 모양은 `downloadFolder?: string | null`이다. 나머지 패치 필드도 `?:`(키 없음 = 그대로, `null`도 그대로)다.
22. **§15-3 §16 설정 필드.** `SettingsDto`·`SettingsPatch`에 `maxParallelDownloads`(1~3, 기본 2)와 `autoResumeInterrupted`(기본 꺼짐)를 지금 넣어 bindings가 나중에 흔들리지 않게 한다. 코어 `UserSettings` 필드 추가(`#[serde(default)]`)와 `UserSettings` → `SettingsDto` 변환·패치 적용(범위 자르기 포함)은 그것을 쓰는 §15-9 `SettingsService`에서 한다.
23. **§15-3 DTO 보조 함수.** `ResolvedDto::new(url, &Resolved, last_label, platform, ownership)`(서명 URL을 버리고 `default_filename`에서 `.mp4`를 뗀다), `ProgressDto: From<&Progress>`(튜플 평탄화), `ContentMetaDto`·`QualityDto`·`RecentVodDto`·`LegacyImportDto`의 `From`, `OnExisting` → `DuplicatePolicy`, `JobStatus::is_active`(중복 검사 대상 다섯 상태), `AuthStatusDto::disabled()`를 DTO 옆에 둔다. `EnqueueRequest`·`SettingsPatch`는 `Deserialize`만, `JobStatus`·`OnExisting`·`ContentKindDto`는 `jobs.json`에 쓰므로 양방향이다.
24. **§15-4 Backend와 가짜 Backend.** `Backend`는 §3 시그니처 그대로이고 `impl Backend for Chzzk`가 컴파일되는 것 자체가 `Chzzk`의 두 future가 `Send`라는 검사다. `tests/backend.rs`는 여기에 더해 매니저가 spawn할 모양(`Arc<B>`와 `Arc<dyn Fn(Progress)>`를 async 블록으로 옮겨 빌려 넘김)이 `Send + 'static`인지를 반환 타입 경계로 고정한다(그래서 `clippy::manual_async_fn`을 그 두 함수에만 허용). 가짜(`tests/common/fake.rs`)는 대본을 **출력 경로별 줄** → 공용 줄 → 기본 `Completed{bytes: 마지막 진행률}` 순으로 고른다(동시 작업의 시작 순서에 기대지 않으려고). 단계는 `Progress`·`Sleep`·`Hold(Notify)`·`WaitCancel`이고 대기 단계는 모두 취소 토큰을 함께 기다려 `Err(Cancelled)`로 끝난다. 호출 기록과 동시 실행 수(`active`·`max_active`)를 남겨 §15-7의 동시성 상한 검사에 쓴다. 대본이 없는 `resolve`는 패닉 대신 `Parse` 오류다. `tokio`(`test-util`)는 아직 dev-dependency뿐이고 셸 본체 의존은 매니저(§15-7)에서 더한다.
25. **§15-2~4 리뷰 반영.** (가) 미러(`PlaybackKindTs`·`PhaseTs`·`ContentRefTs`)에 `_` arm 없는 `From<코어>`를 두고 `tests/dto_json.rs`의 미러 검사를 그 변환으로 돌린다. 코어에 변형이 늘면 셸 컴파일이 깨진다(16·19 보완). (나) `ProgressDto`·`ContentMetaDto`·`QualityDto`의 `From`은 코어 구조체를 `..` 없이 분해하고, 테스트가 코어 JSON과 DTO JSON을 필드 단위로 맞춰 본다(빠진 필드 검출). (다) **HLS playlist 암호화는 `encrypted`.** 코어는 미디어 playlist의 `EXT-X-KEY`(METHOD≠NONE)를 `Unsupported::Encrypted`(kind `unsupported`)로 돌려준다. 사용자에게는 정보 API의 `EncryptedVod`와 같은 "보호된 영상"이므로 셸 `AppError`가 이 변형만 `code: encrypted`로 올린다(§9 문구 "보호된 영상이라 받을 수 없어요", 우회·문제 보고 안내 없음). `message`는 코어 Display 그대로, `resumable = false`, payload 없음. 코어 `kind()`는 바꾸지 않는다. 나머지 `Unsupported`는 `unsupported`. (라) 가짜 Backend가 `download` 요청 전체를 `download_requests()`로 남긴다(§15-8의 "건너뛴 작업 이어받기 = `overwrite`", 추가 시점 `concurrency` 유지 검사용). `DownloadRequest`가 `PartialEq`가 아니라 `Call::Download(PathBuf)`는 그대로 둔다.
26. **§15-5 `JobStore` 세부.** (가) `JobRecord`에 `discardOnStart`(기본 false)를 더한다. `restart`로 추가·재개한 작업이 시작하기 전에 앱이 꺼지면 reconcile 뒤 이어받기가 옛 `.part`를 쓰게 되므로, "처음부터"를 저장해 두고 태스크가 `discard_partial`을 마친 뒤 false로 저장한다. (나) `partialBytes`·`missing`은 `#[serde(skip)]`로 저장하지 않는다. 시작 때 reconcile, 실행 중에는 매니저가 실제 파일로 다시 채운다. (다) 깨진 파일은 JSON 오류·최상위가 object가 아님·`v != 1`(모르는 형식 버전)이고 `jobs.json.bad-{ts}`(같은 초면 `-1`, `-2` …)로 옮긴다. 권한 같은 읽기 오류는 옮기지 않고 `Io`다. (라) 읽을 때 `nextId`를 저장된 가장 큰 id + 1 이상으로 맞춘다. (마) `concurrency`는 `to_request()`에서 1~8로 자른다. `ContentRef`·`PlaybackKind`는 코어 serde 그대로 쓴다(`Sidecar`와 같은 모양).
27. **§15-6 reconcile 세부.** `jobs::reconcile(&mut JobsFile)`은 파일 시스템만 읽는 함수이고 저장은 매니저가 한다. `paused`·`interrupted`·`failed`(1행에서 `interrupted`가 된 것 포함)의 `partial_bytes`는 `jobs::partial_bytes`로 정한다: `.part`가 파일로 있고 sidecar가 읽히며 `same_job`일 때만 `committed_len`이다(`.part`가 더 길어도 크래시 불변식대로 `committed_len`). 매니저도 작업이 멈출 때 같은 함수를 쓴다. `check_output`의 `partial.bytes`(sidecar가 없으면 `.part` 길이)와는 규칙이 달라 함수를 나눈다. `completed`·`skipped`는 `partial_bytes`를 보지 않는다(→ `skipped`는 본다, 53).
28. **§15-7 앞당김: 코어 `UserSettings` 필드.** 22번은 코어 필드 추가를 §15-9로 미뤘지만, 매니저가 동시 작업 수와 자동 이어받기를 설정에서 읽어야 하므로 §15-7 앞에 코어 커밋으로 더했다(core.md 구현 중 변경 53). §1·§3의 "코어 API는 바꾸지 않는다"의 예외이며 §16 사용자 답변이 근거다. `UserSettings` → `SettingsDto` 변환·패치 적용은 그대로 §15-9다.
29. **§15-7 매니저 큐 세부.** (가) **동시 작업 수는 상수가 아니라 설정이다**(§16). `ManagerConfig.max_parallel`(설정 `max_parallel_downloads`)로 시작하고 `set_max_parallel(n)`(1~3으로 자름)으로 바꾼다. 늘리면 바로 `pump()`하고, 줄여도 도는 작업은 멈추지 않으며 슬롯이 빌 때까지 새로 시작하지 않는다. `pausing`도 슬롯을 차지한다(태스크가 아직 연결·`.part` 잠금을 쥐고 있다). (나) FIFO는 id가 아니라 **줄 선 순서**(`queued`가 될 때마다 새 번호)다. 오래된 작업을 다시 시작하면 맨 뒤에 선다. (다) **이벤트 순서**: 상태 변경·`jobs.json` 쓰기·sink 전송을 모두 상태 잠금 안에서 한다(잠금 순서는 상태 → sink 하나). `Added`는 저장 뒤 `pump()` 전에 보내고, `Status(running)`은 태스크를 띄운 잠금 안에서 보내므로 다중 스레드 런타임에서도 태스크의 첫 `Progress`보다 먼저다. `subscribe`도 같은 잠금 안에서 sink를 바꾸고 스냅샷을 떠서 빠지거나 겹치는 이벤트가 없다. sink는 `EventSink::send -> bool`이고 클로저도 sink다. (라) **중복 방지**: `enqueue`가 `output_path`로 최종 경로를 먼저 계산한 뒤 활성 작업(`JobStatus::is_active`)과 비교한다. Windows·macOS는 대소문자를 무시해 비교한다(`manager::output_key`, NTFS·APFS 기본). 두 작업이 같은 파일을 마무리(rename)하는 Windows 경합을 여기서 막는다. macOS 유니코드 정규화 차이는 보지 않는다. (마) `enqueue(req, &JobDefaults{download_folder, segment_concurrency})`: 폴더는 요청 값(공백뿐이면 무시) → `JobDefaults.download_folder`이고, 절대 경로가 아니면 `invalidInput`이다. §6.2의 1단계(`OwnershipGate`)와 6단계(설정의 최근 VOD·마지막 화질 갱신)는 매니저가 `SettingsStore`를 모르게 하려고 command 쪽(§15-9 `SettingsService`, §15-11)에서 한다. (바) 작업 태스크는 바깥 태스크가 안쪽 다운로드 태스크를 기다리는 두 겹이라, 다운로드가 패닉해도 `failed{internal}`로 끝나고 다음 작업이 시작된다. (사) 실패의 `stage`는 마지막 진행률 단계로 정한다: 없음·`resolving`·`reresolving`이면 `resolve`, `downloading`·`finalizing`이면 `download`(코어가 단계를 따로 알려 주지 않는다. §9의 `authRequired` 문구 분기에 쓴다). 실패 항목은 마지막 진행률을 남기고(막대 표시), 완료·건너뜀은 비운다. `finishedAt`은 완료·건너뜀에만 둔다. (아) `jobs.json` 쓰기 실패는 로그만 남기고 작업을 멈추지 않는다(다음 전이 때 다시 쓴다). (자) 셸이 `tokio`(`rt`·`sync`·`time`)와 `tracing`을 본 의존성으로 쓴다.
30. **§15-8 매니저 제어 세부.**
    - **`quit`이 멈춘 작업은 `interrupted`로 저장한다**(§6.1의 "`paused`로 저장"을 바꾼다). 자동 이어받기(§16)와 B1 배너는 `interrupted`만 보므로, `paused`로 두면 정상 종료 뒤에는 자동 이어받기가 아무것도 하지 않고 D1의 "다음에 앱을 열면 이어받을 수 있어요"와도 어긋난다. §6.3 표의 `interrupted` 정의("앱이 꺼질 때 받던 항목")와도 맞는다. 사용자가 이미 일시정지한(`pausing`) 작업은 `paused`로 남고 자동으로 이어받지 않는다. 3초(`QUIT_TIMEOUT`) 안에 멈추지 않은 작업도 `interrupted`다. `queued`는 그대로 저장되고 다음 시작 때 reconcile이 `interrupted`로 바꾼다. `quit` 뒤에는 `pump()`하지 않는다. `app.exit(0)`은 앱 어댑터가 부른다.
    - **재시작 후 자동 이어받기**: `ManagerConfig.auto_resume`(설정 `auto_resume_interrupted`)이 켜져 있으면 `open`이 reconcile·저장 뒤 `resume_interrupted()`로 `interrupted`를 id 순으로 다시 줄 세운다. 같은 메서드를 앱이 따로 부를 수도 있다(배너 "모두 이어받기"는 §4대로 프런트가 `resume_job`을 반복해도 된다). 꺼져 있으면 §6.3대로 배너를 기다린다.
    - **중복 검사는 `resume`도 한다.** `failed`·`completed`·`skipped`는 활성이 아니라 새 작업이 같은 경로를 가져갈 수 있으므로, 옛 작업을 다시 줄 세울 때 다른 활성 작업과 경로가 겹치면 `duplicateOutput`이다(자동 이어받기는 그 작업을 건너뛴다).
    - **`resume`**: `paused`·`failed`·`interrupted`·`skipped` → `queued`(줄 맨 뒤), `skipped`는 `onExisting = overwrite`로 저장. `restart`면 `discardOnStart = true`와 진행률·`partialBytes`를 비운다. `queued`·`running`·`pausing`에는 아무것도 하지 않고(배너의 반복 호출이 안전하다) `completed`는 `invalidInput`이다.
    - **`pause`**: `running` → `pausing`(토큰 취소) → 태스크가 `Cancelled`로 끝나면 `paused`, `queued` → 바로 `paused`. 그 밖의 상태는 아무것도 하지 않는다. 멈추는 중 코어가 진짜 오류로 끝나면 오류가 이긴다(`failed`).
    - **`remove`**: 표의 `queued`도 `discard_partial`한다(다시 줄 선 작업은 `.part`가 있을 수 있다). `running`·`pausing`은 `pausing`을 한 번 보낸 뒤 취소 → 잠금 밖에서 `JoinHandle` 대기 → `discard_partial` → `Removed`. 지우는 동안(`removing`) 다른 동작은 그 작업을 없는 것(`jobNotFound`)으로 보지만 중복 검사에는 남는다. `.part`를 지우지 못하면(다른 프로그램의 잠금 등) 오류를 돌려주고 레코드를 멈춘 상태(`paused`)로 남겨 다시 지울 수 있게 한다. `completed`·`skipped`는 레코드만 지운다.
    - **`partial_bytes`**는 작업이 멈출 때마다(`paused`·`interrupted`·`failed`, 대기 중 일시정지 포함) 구현 중 변경 27의 `jobs::partial_bytes`로 실제 파일에서 채운다. resolve 실패처럼 `resumable = false`여도 `.part`가 남으면 채워진다.
    - **`check_output`**: `output::check_output`(파일 시스템 판정)과 매니저의 `check_output(folder, default_folder, …)`(활성 경로를 잠금 안에서 떠 둔 뒤 잠금 밖에서 판정)으로 나눴다. 폴더 규칙은 `enqueue`와 같다(공백뿐이면 기본 폴더, 상대 경로는 `invalidInput`). `truncated`는 정리된 이름이 입력과 다르면 true다(사용자가 `.mp4`를 붙여도 true). `free_file_name`은 `" (n)"`이 들어갈 자리를 먼저 비워 200바이트 안에 두고, 완성 파일·`.part`·활성 작업을 모두 피하며 `(9999)`까지 찾는다. `partial`은 `.part`가 파일로 있을 때만이고 sidecar만 남은 것은 무시한다.
    - 그 밖의 공개 메서드: `clear_finished`, `output_of(id)`(`open_output`·`reveal_output`용), `running_count`(D1). 매니저 테스트에 다중 스레드 런타임 이벤트 순서 검사를 더했다(dev `tokio`에 `rt-multi-thread`). 가짜 Backend에 `UntilCancelled`(취소 뒤 계속)·`Linger`(취소 무시)·`Write`(파일 쓰기) 단계를 더해 "종료 대기 뒤 `discard_partial`" 순서와 `quit` 시간 초과를 검사한다.
31. **§15-7~8 자체 점검 수정.** (가) **중복 검사 열쇠를 경로 구성 요소로 정규화한다.** `output_key`가 문자열 그대로였으면 `D:/Videos\a.mp4`와 `D:\Videos\a.mp4`, `/x/./d/a.mp4`와 `/x/d/a.mp4`, 겹친·끝 구분자가 서로 다른 작업이 되어 한 `.part`에 두 작업이 붙을 수 있었다(옛 Go 설정의 `downloadFolder`는 친 그대로 저장돼 Windows에서 `/`가 흔하고, 폴더 선택기는 `\`를 준다). 이제 `components()`로 다시 조립한 뒤(Windows는 `/`·`\` 통일, 모든 OS에서 `.`·겹친 구분자 제거, `..`는 풀지 않음) Windows·macOS는 소문자로 비교한다. `check_output`의 `duplicateJobId`·`freeFileName`도 같은 열쇠를 쓴다. (나) 지우는 중(`removing`)인 작업에 다시 온 `remove`·`pause`·`resume`은 `jobNotFound` 대신 조용히 `Ok`다(두 번 누른 "취소"가 "앱을 다시 시작해 주세요" 토스트가 되지 않게). `output_of`는 여전히 `jobNotFound`다. (다) `discardOnStart`가 켜진 작업의 `partialBytes`는 늘 `None`이다(다음 시작 때 지울 `.part`를 "이어받기" 버튼으로 보여 주지 않는다). (라) `finish`는 `Status`를 보낸 뒤 완료 항목 정리(`Removed`)를 한다. 방금 끝난 작업이 정리 대상이 되는 경우에도 프런트에 유령 항목이 남지 않는다.
32. **§15-5~8 리뷰 반영: `jobs.json`은 잠금 밖 쓰기 스레드가 쓴다**(29(다)의 "쓰기도 잠금 안" 일부를 바꾼다). `atomic_write`는 `fsync`와 Windows rename 재시도(100+200+400+800+1600ms `thread::sleep`)를 하므로 잠금 안에서 쓰면 백신이 `jobs.json`을 잠깐 잡을 때 상태 잠금을 약 3초 쥐고, 그동안 다른 작업의 진행률 콜백(런타임 워커)과 command가 모두 멈췄다. 이제 잠금 안에서는 `JobStore::encode`로 바이트만 만들어 `writer::JobsWriter`(전용 스레드 하나)에 넘기고, 쓰기 스레드는 **가장 최근 목록만** 쓴다(밀린 중간 상태는 건너뛴다). 제출이 잠금 안이라 제출 순서 = 전이 순서이고 오래된 목록이 새 목록을 덮지 않는다. 이벤트 순서는 디스크 쓰기와 무관하므로 그대로다. `DownloadManager::flush()`는 부른 시점까지 제출된 목록의 쓰기 **시도**를 기다리고(실패해도 돌아온다), `quit`은 마지막 저장 뒤 `spawn_blocking`으로 `flush`해 `app.exit` 전에 디스크에 닿게 한다. 매니저를 버리면 남은 것을 쓰고 스레드를 끝낸다. 쓰기 실패는 여전히 로그만 남기고 다음 전이 때 다시 쓴다(29(아)). 테스트용으로 `JobStore::with_write_fn`(숨김)이 마지막 파일 쓰기를 바꾼다. 테스트: 쓰기가 막힌 동안 추가·진행률·일시정지가 기다리지 않고 풀린 뒤 최근 것만 쓰는지, 데이터 폴더 자리에 파일이 있어 쓰기가 실패해도 작업이 끝나고 다시 쓸 수 있게 되면 다음 전이 때 쓰는지(`tests/manager_persist.rs`). 테스트 도구의 `jobs_json()`·`reopen()`은 먼저 `flush`한다.
33. **§15-5~8 리뷰 반영: `remove`·폴더 검사.** (가) **경로를 넘긴 `failed`를 지울 때 `.part`를 건드리지 않는다.** `failed`는 활성이 아니라 새 작업이 같은 최종 경로를 가져갈 수 있는데(30 "중복 검사는 `resume`도 한다"), 옛 작업의 `remove`가 `discard_partial`을 부르면 새 작업이 멈춰 있을 때(`.part` 잠금이 없을 때) 그 작업의 `.part`·sidecar를 지워 이어받기가 처음부터가 됐다. 이제 다른 활성 작업이 그 경로를 쥐고 있으면 레코드만 지운다. 또 지우는 중(`removing`)인 작업은 상태와 상관없이 중복 검사(`enqueue`·`resume`·`check_output`)에서 경로를 차지한다(30의 "지우는 동안 중복 검사에는 남는다"를 `failed`에도 지킨다). (나) **종료 중의 `remove`는 받는 중 작업에 아무것도 하지 않는다.** `quit`이 태스크 핸들을 먼저 가져가므로 그 사이 온 `remove`는 기다릴 핸들이 없어 태스크가 `.part`를 쥔 채 `discard_partial`을 부르고, 실패하면 살아 있는 태스크를 `paused`로 적어 결국 `failed{internal}`이 됐다. 스케줄러가 꺼진 뒤(`quit` 뒤) `running`·`pausing`의 `remove`는 조용히 `Ok`이고 작업은 `quit`대로 `interrupted`가 된다(앱이 곧 꺼진다). 멈춘 작업의 `remove`와 다른 제어는 종료 중에도 그대로다. (다) **UTF-8이 아닌 저장 폴더는 `invalidInput`**("저장 폴더 경로에 쓸 수 없는 글자가 있습니다: …"). serde는 `PathBuf`를 UTF-8로만 직렬화하므로 그런 작업 하나가 `jobs.json` 저장 전체를 실패시켰다. 요청 폴더는 이미 문자열이라 기본 폴더(Linux XDG 동영상 폴더 등)만 걸린다. `enqueue`와 `check_output`이 같은 `resolve_folder`를 쓴다. 테스트: `remove_failed_keeps_partial_of_new_owner`, `remove_during_quit_is_ignored`, `non_utf8_default_folder_is_rejected`(unix).
34. **§15-9 `SettingsService` 세부.**
    - **기본 저장 폴더**(§16): `AppPaths::new(config, data, log, video, downloads)`가 OS 폴더를 인자로 받아 `video/치지직` → `downloads/치지직` → `{data}/downloads`로 정한다(`services::default_download_folder`). OS 폴더는 **절대 경로이고 UTF-8이며 실제로 있는 폴더**일 때만 쓴다. "없으면"을 "폴더가 없으면"으로 읽었고, UTF-8이 아닌 폴더는 매니저가 거부하므로(33(다)) 처음부터 고르지 않는다. 앱은 Tauri `video_dir()`·`download_dir()`의 `ok()`를 넘긴다.
    - **클라이언트 교체 순서**: 새 `Chzzk`를 먼저 만들고(헤더로 보낼 수 없는 쿠키면 여기서 실패) → 저장하고 → 바꿔 끼운다. 저장이 실패하면 바꾸지 않는다. 예외로 `clear_naver_cookies`는 쿠키 파일을 지운 뒤 설정 저장 전에 바꾼다(파일이 이미 없으므로 쿠키 없는 클라이언트가 맞다). 쿠키에 닿는 변경(`update`·`set_naver_cookies`·`clear_naver_cookies`·`import_legacy`)은 `ops` 잠금 하나로 줄 세운다. 매니저에는 `client_fn()`(부를 때마다 그 시점 클라이언트)을 넘긴다.
    - **패치 규칙**: `useNaverCookies: true`는 저장된 쿠키가 없으면 `invalidInput`(S2 "저장된 값이 없으면 켤 수 없다"). `set_naver_cookies`는 사용 여부를 바꾸지 않는다(켜져 있으면 새 값으로 바로 교체). `downloadFolder` 문자열은 앞뒤 공백을 지운 절대 경로여야 하고(빈 값·상대 경로는 `invalidInput`), 기본 폴더로 되돌리기는 `null`이다. 거부된 패치는 아무 필드도 바꾸지 않는다.
    - **동시 작업 수 반영**: `update_and_apply(patch, &manager)`가 저장 뒤 `set_max_parallel`을 부른다. 자동 이어받기는 매니저를 열 때만 읽으므로 앱 setup은 `SettingsService`를 먼저 열고 그 값으로 `ManagerConfig`를 만든다.
    - **작업 추가**: `services::enqueue(settings, gate, manager, req)`가 §6.2의 1단계(게이트)·폴더 기본값(`job_defaults`)·6단계(`record_enqueued`: 마지막 화질 + `add_recent_vod`를 `update` 한 번으로)를 묶는다. 설정 저장 실패는 작업이 이미 추가됐으므로 로그만 남긴다. `resolve`도 `SettingsService::resolve`(지금 클라이언트 + 마지막 화질 라벨, `ownership: unchecked`)로 둔다.
    - **깨진 `credentials.json`·쓸 수 없는 저장 쿠키**는 시작을 막지 않는다. 로그만 남기고 쿠키 없는 클라이언트로 시작하며 `naverCookiesSaved = false`다.
    - **첫 실행 후보는 한 번**: `settings.json`이 없었고 `imported_from`이 없을 때만 `import_legacy(legacy_dir)`를 미리 읽는다. 후보를 찾으면 **바로 빈 패치로 `settings.json`을 만든다**. 그러지 않으면 D3를 닫고 아무것도 바꾸지 않은 사용자에게 다음 실행마다 다시 묻는다. 같은 실행 안에서는 적용할 때까지 `legacy_candidate()`가 계속 돌려준다(웹뷰 새로고침). 옛 파일이 깨졌으면 로그만 남기고 후보가 없다. 후보가 없을 때 `import_legacy(null)`은 `Ok(None)`, 고른 폴더는 절대 경로여야 한다.
    - **가져오기 적용은 병합이다**: 옛 값이 있는 항목(폴더·마지막 화질·마지막 주소)만 덮고 최근 VOD는 지금 목록 뒤에 옛 목록을 붙여 5개로 자른다. `segmentConcurrency`·`maxParallelDownloads`·`autoResumeInterrupted`는 그대로다(코어 `LegacyImport.settings`를 통째로 쓰면 기본값으로 되돌아간다). 옛 쿠키가 있으면 저장하고 옛 "성인 컨텐츠" 값으로 사용 여부를 정한다. 헤더로 보낼 수 없는 옛 쿠키는 건너뛰고 `warnings`에 남긴다.
    - **`OwnershipGate`**(`ownership.rs`)는 Phase 2에서 늘 허용한다. Phase 3용 판정 `ownership::verdict(is_own_content 결과)`만 미리 두었다: `Some(false)` → `notOwnContent`, `None` → `ownershipUnknown`(§16 fail closed). 클립의 `ownerChannel` 기준은 코어 `ContentMeta.channel_id`가 이미 지킨다.
    - **비밀 누출 테스트**(`tests/secrets.rs`): 실제 코어 클라이언트를 wiremock에 붙여 조회 성공·실패와 다운로드 성공·실패를 끝까지 돌린다. 쿠키가 API 요청에 실렸고 `credentials.json`에 있다는 양성 대조를 먼저 확인한 뒤, `NIDSECRET`이 로그(`chzzk_core`·`chzzk_shell` TRACE)·모든 `JobEvent` JSON·`SettingsDto`·`ResolvedDto`·`AppError`·`settings.json`·`jobs.json`·`Debug` 출력에 없는지 본다. 로그는 전역 subscriber로 모든 스레드(쓰기 스레드·`spawn_blocking`)에서 잡는다(그 테스트 바이너리에는 테스트가 하나뿐이다). 쿠키 값을 일부러 로그에 쓰면 이 테스트가 실패하는 것을 확인했다. `SettingsService`의 `Debug`는 직접 구현했다(폴더만 보인다). dev 의존성에 `wiremock` 0.6.5와 `tracing-subscriber` 0.3.23을 더했다.
    - 코어 `UserSettings` 필드 두 개와 그 테스트는 28번에서 이미 더했다.
35. **§15-10 shell CI.** `.github/workflows/app.yml`에 `shell` 작업만 둔다(3 OS, `core.autocrlf=false`, rust-cache `workspaces: ". -> target"`, `AWS_LC_SYS_PREBUILT_NASM=1`). §14와 다른 점: (가) `git diff --exit-code app/src/lib/bindings` 대신 `cargo test -p chzzk-shell`의 `tests/bindings.rs`가 최신 검사를 한다(14번). (나) `paths`에 `testdata/**`를 더했다(`tests/secrets.rs`가 코어 fixture를 읽는다). (다) `cargo fmt --all --check`도 돈다(`app/src-tauri`만 바꾼 PR은 `core.yml`이 돌지 않는다). (라) §14의 "`chzzk-app`은 `pnpm build` 뒤에만 컴파일된다"는 6번 실측과 어긋나므로 CLAUDE.md에는 "`app/dist` 없이도 `cargo`로 컴파일되지만 Linux는 webkit 패키지가 필요해 CI `shell` 작업은 `-p chzzk-shell`만 돈다"로 적었다. CLAUDE.md 게이트는 `--workspace` clippy·test + `pnpm check`·`pnpm test`다. 로컬에서 `actionlint`로 검사했고, 아직 푸시하지 않아 3 OS 녹색은 확인하지 못했다(PR A를 올릴 때 확인).
36. **§15-9~10 리뷰 반영: `SettingsService` 쿠키·동시 작업 수.** (가) **가져오기는 저장된 쿠키를 덮지 않는다.** 34의 "옛 쿠키가 있으면 저장하고 옛 성인 컨텐츠 값으로 사용 여부를 정한다"를 바꾼다. 옛 쿠키는 `credentials.json`에 읽을 수 있는 쿠키가 **없을 때만** 저장하고 그때만 옛 값으로 사용 여부를 정한다. 이미 있으면 지금 쿠키·사용 여부를 지키고 `warnings`에 "이미 저장된 네이버 로그인 정보가 있어 옛 쿠키는 가져오지 않았습니다"를 남긴다(`hasCookies: false`). 깨진 `credentials.json`은 없는 것으로 본다. (나) **가져오기의 설정 저장이 실패하면 방금 저장한 옛 쿠키를 지운다**(전에는 저장된 쿠키가 없었으므로 되돌리기 = 지우기). 클라이언트는 바꾸지 않는다. (다) **`useNaverCookies`는 실제로 쿠키를 보낼 때만 `true`다**(`설정 && 지금 클라이언트에 쿠키`). 깨진 `credentials.json`으로 쿠키 없이 시작하면 S2에 꺼짐으로 보이고, `authRequired` 문구도 "쿠키 꺼짐" 행을 고른다. `useNaverCookies: true` 패치는 이 실제 값과 비교하므로 조용히 무시되지 않고 쿠키를 다시 읽는다(없으면 거부). 설정 파일의 값은 고치지 않는다(일시적으로 못 읽은 경우 다음 실행에 되살아난다). (라) **`update_and_apply`는 저장과 `set_max_parallel`을 `ops` 잠금 하나 안에서 한다.** 동시에 온 패치가 저장 순서와 다른 순서로 매니저에 반영되던 경합을 막는다. 경합 창이 `fsync` 뒤 수 마이크로초라 스레드 테스트로 재현되지 않아 회귀 테스트는 두지 않았다. (마) **쿠키 검사 실패만 "쿠키 값에 쓸 수 없는 문자"로 바꾼다.** `Chzzk::new`의 `Error::Settings`(코어는 쿠키 헤더 검사에서만 낸다)만 쿠키 문제로 보고, HTTP 클라이언트 초기화·엔드포인트 오류는 그대로 돌려준다(`set_naver_cookies`·`import_legacy`). 정상 설정에서는 다른 실패를 만들 수 없어 테스트는 없다. 테스트: `import_keeps_saved_cookies`, `failed_import_rolls_back_cookies`, `corrupt_credentials_start_without_cookies` 확장.
37. **§15-11 command 배선 세부.**
    - **command 판단은 셸 `App`(`crates/shell/src/app.rs`)에 둔다.** §4의 `App { manager, settings, paths, gate }`를 셸로 옮겨 `App::open`(설정 → 그 값으로 매니저, 34)·`info`·`update_settings`(`update_and_apply`)·`check_output`(폴더가 없으면 **설정 폴더**, `enqueue`와 같은 `job_defaults().download_folder`)·`enqueue`(`services::enqueue`)·`open_target`·`reveal_target`을 webkit 없이 검사한다(`tests/app.rs`). `open_output`은 최종 파일이 없으면 `fileMissing`, `reveal_output`은 파일 → 폴더 → 둘 다 없으면 `fileMissing`(폴더 경로)이다. 앱의 `commands.rs`는 인자를 풀어 부르는 한 줄과 플러그인 호출만 남는다. 모든 command는 `async`다(동기 command는 메인 스레드에서 돌아 설정 `fsync`가 창을 멈춘다). `AppHandle`을 받는 command는 mock 런타임 테스트를 위해 `R: Runtime` 제네릭이다.
    - **코어 `VERSION`.** `AppInfo.coreVersion`을 채우려고 코어에 `pub const VERSION = env!("CARGO_PKG_VERSION")` 한 줄을 더했다(코어 API 추가만).
    - **capabilities는 `core:default` + 앱 command 21개뿐이다.** §15-11 지시문은 dialog·opener·notification·clipboard-manager(읽기)를 capabilities에 적었지만, 네 플러그인 모두 Rust command 안에서만 부르므로 JS 권한은 쓰는 곳 없이 공격 면만 넓힌다(§0·§11, 2번). §16의 "`clipboard-manager` 읽기 권한만"은 **Rust command `clipboard_link`**로 지킨다: Rust가 `read_text`로 읽고 `app::chzzk_link`가 공백으로 나눈 토큰 중 `parse_content_url`이 받는 첫 토큰만 돌려준다(4096바이트 넘는 글은 보지 않는다). 클립보드의 다른 글(비밀번호 등)은 웹뷰에 닿지 않고 로그에도 쓰지 않는다. 프런트는 창 포커스 때 이것을 부른다. 드래그 앤 드롭은 HTML5 `drop`이라 Rust 배선이 없다(5번).
    - **command 목록은 한 곳(`src/command_names.rs`)**이다(`generate_handler!` 목록과의 일치는 38(라)). `build.rs`(AppManifest)와 `lib.rs`(`COMMANDS`)가 `include!`로 함께 쓰고, `tests/ipc.rs`가 capabilities 권한 집합 = `core:default` ∪ `allow-<kebab>`(목록 전체)인지 검사한다.
    - **완료 알림(§16 OS 알림 + §6.1 `request_user_attention`)은 sink 밖 태스크가 한다.** 매니저는 상태 잠금을 쥔 채 sink를 부르고, 창 API·OS 알림은 메인 스레드를 오가므로 sink에서 부르면 메인 스레드의 창 닫기 처리(`running_count`가 같은 잠금)와 교착할 수 있다. `ChannelSink`는 `Status(completed)`의 제목을 큐(`Notifier`, 구독이 바뀌어도 하나)에 넣고 `channel.send(e).is_ok()`만 돌려준다. `spawn_notifier` 태스크가 main 창에 포커스가 **없을 때만** 주의 요청(`Informational`)과 OS 알림(제목 `VOD 클립 다운로더`, 본문 copy deck `toast.completed` "'{title}' 다운로드를 마쳤어요")을 띄운다. 포커스가 있으면 프런트 토스트로 충분하다. 알림 끄기 설정은 v1에 없다. 문구 두 개가 Rust(`sink.rs`)에도 있어 copy deck과 함께 고쳐야 한다.
    - **창 닫기와 앱 종료.** `CloseRequested`(main)와 `RunEvent::ExitRequested { code: None }`(macOS Cmd+Q·Dock 종료는 창 닫기 없이 여기로 온다) 둘 다 `guard_close`를 거친다(38(가)·(나)·(다)에서 바뀜): `quit` 중이 아니고 `running_count() > 0`이면 막고 main 창을 앞으로 가져와 `close-requested`(`CloseRequestedPayload { running }`, ts-rs 바인딩 추가)를 보낸다. `quit` command는 `Quitting` 깃발을 먼저 세워 3초 대기 중 D1이 다시 뜨지 않게 하고, `manager.quit` 뒤 `app.exit(0)`(`code: Some(0)`이라 막지 않는다). `RunEvent::Exit`에서 `manager.flush()`로 쓰기 스레드에 밀린 `jobs.json`을 디스크에 닿게 한다(완료 직후 창을 닫는 경우). 실제 Cmd+Q가 `ExitRequested`로 오는지는 macOS에서 수동으로 확인해야 한다(§15-17 스모크).
    - **로그**(§7.3): `tracing-appender` daily·7개, 이름 `chzzk-downloader.YYYY-MM-DD.log`, 개발 빌드는 stdout에도. 필터 기본값에 `chzzk_app_lib=debug`를 더했다. 폴더를 먼저 만든다(없으면 appender가 오래된 파일 정리 중 오류를 찍는 것을 실측). 파일을 열지 못해도 앱은 뜬다. `WorkerGuard`는 managed state로 앱 수명 동안 둔다. 패닉 훅이 `tracing::error!` 뒤 기존 훅을 부른다.
    - **남은 command**: S2의 "설정 폴더 열기 / 로그 폴더 열기"(copy deck `settings.about.*`)는 JS에 opener 권한이 없으므로 §15-16에서 Rust command(예: `open_app_folder(kind)`)를 더해야 한다. 그때 `command_names.rs`·`handler`·capabilities를 함께 고친다.
    - **`pick_folder`**는 `spawn_blocking` 안에서 `blocking_pick_folder`, `initial`이 있으면 시작 폴더로 둔다. UTF-8이 아닌 폴더는 `invalidInput`(33(다)와 같은 이유).
    - **IPC 테스트**(`app/src-tauri/tests/ipc.rs`): `mock_builder` + `generate_context!(test = true)`로 실제 capabilities를 붙인다. camelCase 인자(`patch`·`nidAut`·`fileName`·`expectedKind`·`req`), `AppError` JSON(`code`·`resumable`·`stage`), main이 아닌 창에서 같은 command가 `not allowed`로 거부되는지(ACL이 실제로 걸린다), 받는 중인 작업이 있을 때만 닫기를 막고 `{running: 1}`을 보내는지, `quit` 중엔 막지 않는지(38에서 판정 함수만 보던 것을 mock 이벤트 루프로, `quit` 중엔 조용히 막는 것으로 바꿨다). dev 의존성 `tauri`(`test`)·`wiremock`·`url`·`tempfile`·`tokio`.
    - **확인한 것(macOS)**: `pnpm tauri build --debug --no-bundle` 바이너리를 띄워 setup이 끝까지 돌고 `~/Library/Logs/io.github.chnu-kim.chzzk-downloader/chzzk-downloader.2026-10-05.log`에 시작 로그가, `~/Library/Application Support/…/jobs.json`이 생기는 것, 기본 폴더가 `~/Movies/치지직`인 것. macOS는 config·data 폴더가 같다. TLS(8번 이월): `cargo tree -i aws-lc-sys -p chzzk-app`은 `aws-lc-rs → rustls → hyper-rustls → reqwest 0.13.5 → chzzk-core` 한 갈래, `ring`은 없다. **확인하지 못한 것**: 웹뷰 런타임 CSP 위반과 `pnpm tauri dev`의 `resolve` 수동 확인(CLI에서 웹뷰 콘솔·화면을 조작할 수 없고 프런트에 아직 `api.ts`·화면이 없다, §15-12~14에서 확인), Windows·Linux의 `app_log_dir`(10번), OS 알림이 서명 안 된 debug 빌드에서 실제로 뜨는지.
38. **§15-11 리뷰 반영: 종료·닫기 가드, 진행 Channel·배선 검사.**
    - (가) **`quit`은 한 번만 돈다.** `begin_quit`이 `Quitting.swap(true)`로 먼저 선 호출만 `manager.quit`을 돌리고 `true`를 돌려준다(그때만 `app.exit(0)`). 전에는 두 번째 호출(D1 `[닫기]` 두 번 누르기)이 첫 호출의 3초 대기 중에 빈 작업 집합으로 곧바로 끝나, 사용자 일시정지로 `pausing`인 작업을 `interrupted`로 저장하고(자동 이어받기가 켜져 있으면 다음 실행에 사용자 뜻과 달리 다시 받는다) 먼저 종료했다. **`quit` 중의 창 닫기·Cmd+Q는 D1 없이 조용히 막는다**(37의 "quit 중엔 막지 않는다"를 바꾼다): 막지 않으면 대기 중에 창이 닫히고 `RunEvent::Exit`로 프로세스가 끝나 마지막 상태 저장을 건너뛴다. 대기는 최대 3초 + flush이고 `app.exit`는 `ExitRequested { code: Some(0) }`만 보내고 `CloseRequested`를 보내지 않으므로(tauri-runtime-wry 2.12.1 `Message::RequestExit` 확인) 막는 시간은 마지막 flush가 멈추지 않는 한 유한하다. flush에는 시간 제한이 없고, `quit`이 도중에 패닉하면 `Quitting`이 선 채로 남아 닫기가 계속 막힌다. 둘 다 정상 경로에서는 일어나지 않아 코드는 더하지 않았다.
    - (나) **main 창이 이미 없으면 종료를 막지 않는다.** 판단을 순수 함수 `close_decision(quitting, running, has_main) -> Allow | PreventSilently | Ask(n)`로 뽑았다. 닫기 검사(작업 0개)를 통과해 창이 닫힌 뒤 경합으로 작업이 시작되면 이어 오는 `ExitRequested { code: None }`가 막혀 창 없는 프로세스만 남았다. 이제는 그대로 끝나고, 남은 `running`은 다음 실행의 reconcile(§7.1)이 `interrupted`로 바꾼다(파일은 코어 `committed_len` 불변식으로 안전). wry는 `Destroyed`를 Tauri에 먼저 알려 창 목록에서 지운 뒤 `ExitRequested`를 보내므로 `get_webview_window("main")`이 `None`이다. mock 런타임은 `Destroyed`를 보내지 않아 이 경우는 `lib.rs` 단위 테스트(`close_decision_table`)로만 본다.
    - (다) **창 닫기를 `RunEvent::WindowEvent`에서 막는다.** `Builder::on_window_event` 대신 `on_run_event` 한 함수가 `CloseRequested`(main)·`ExitRequested { code: None }`·`Exit`(flush)를 처리한다. wry의 `on_close_requested`는 창 리스너와 run 콜백에 같은 신호를 주고 둘 중 하나라도 막으면 막히므로 동작은 같고, mock 런타임은 run 콜백만 부르므로 IPC 테스트가 실제 처리를 돌린다(`closing_the_main_window_*`: mock 루프를 `run_return`으로 돌려 작업이 없으면 닫혀 끝나고, 받는 중이면 `{running: 1}`을 보내고 막는다. mock은 막지 않은 닫기 바로 뒤에 `ExitRequested { code: None }`을 보내므로 그 수가 0인지로 막힘을 본다. 작업을 멈추면 끝난다). Tauri가 macOS 개발 빌드의 `Ready`에서 Dock 아이콘을 AppKit으로 그리므로 루프 테스트는 한 번에 하나만 돈다(동시에 돌면 SIGTRAP을 실측).
    - (라) **IPC 테스트 보강.** `every_command_is_wired`: `COMMANDS` 전부를 main 창에서 불러 `not allowed`(ACL)도 `Command … not found`(처리기 없음)도 아님을 본다. command_names.rs·capabilities·`generate_handler!` 세 목록이 함께 맞아야 통과한다(`pick_folder`는 실제 창을 열지 않게 잘못된 인자로, `quit`은 종료 중으로 두고 부른다. 이 테스트만 clipboard-manager 플러그인을 등록해 `clipboard_link`도 실제로 돈다. 반대 방향, 처리기에만 있고 목록에 없는 command는 검사하지 않는다. 그런 command는 처음 부를 때 ACL에 거부되어 바로 드러난다). `subscribe_jobs_takes_an_on_event_channel`: `{ onEvent: "__CHANNEL__:1" }`은 받고 `on_event`는 거부한다. `channel_sink_delivers_job_events_and_queues_completion_notice`: 실제 `tauri::ipc::Channel`로 만든 `ChannelSink`를 구독시키고 wiremock 상대로 progressive 작업을 끝까지 받아 `added` → `status(running)` → `status(completed)`가 Channel로 오고 완료 제목이 알림 큐에 한 번 들어가는지 본다. `channel_sink_reports_a_closed_channel`: 전송 실패면 `false`. `quit_runs_once_and_blocks_close_silently_meanwhile`.
    - (마) **CSP·`resolve` 수동 확인은 §15-14의 통과 조건으로 옮겼다**(§15 표 14행). 프런트 `api.ts`와 받기 화면이 생기는 단계라 그때 웹뷰 콘솔과 실제 주소로 확인한다.
    - (바) **setup 실패 안내는 고치지 않고 §15-17로 넘긴다.** `jobs.json`을 읽지 못하거나(NotFound가 아닌 오류) 깨진 파일을 `.bad-*`로 옮기지 못하면 `App::open`이 실패하고 `build()`의 `expect`가 패닉한다. 릴리스 Windows 빌드는 콘솔이 없어 아무것도 보이지 않는다(로그 파일에는 남는다). 고치려면 setup에서 오류를 삼키고 main 창을 숨긴 채 네이티브 오류 창(로그 폴더 경로·오류 문구)을 띄운 뒤 `exit(1)`해야 하는데, setup 시점에 이벤트 루프 밖에서 비동기 메시지 창이 macOS·Windows에서 실제로 뜨는지는 GUI로만 확인할 수 있고 mock 런타임으로는 검사할 수 없다. 문구(copy deck)와 함께 §15-17에서 만들고 스모크 체크리스트("읽을 수 없는 `jobs.json`으로 시작")로 확인한다.
39. **시각 설계(`docs/design/ui-visual.md`)와 디자인 토큰(§15-12 앞당김).** 화면을 만들기 전에 색·글자·간격·모서리·높이·움직임·아이콘·컴포넌트 스펙을 한 문서로 정하고 토큰을 `app/src/styles/tokens.css`에 뒀다(`app.css`가 `@import`, Vite가 합친다). §10과 달라진 것: (가) 토큰 목록에 `--surface-raised --border-strong --scrim --fg-faint --accent-hover --accent-fg --danger-hover --danger-fg --warning-soft --success-soft`와 글꼴·크기·간격·모서리·그림자·`--dur-*`·`--ease-*`·z 토큰을 더했다. `--border`는 장식선, `--border-strong`(3:1)은 입력·라디오·스위치 테두리다. (나) 작업 항목 왼쪽에 3px 상태 레일(받는 중 `accent`, 멈춤 `fg-muted`, 실패 `danger`, 완료 `success`, 대기·건너뜀 `border-strong`)을 더했다. 실패 항목의 `danger` 테두리는 그대로다. (다) 다크 바탕은 검정이 아닌 청회색(`#141A1E`)이고 대화상자·메뉴·토스트는 `--surface-raised`로 한 단계 밝다. (라) 글꼴 스택에 `-apple-system`·`Noto Sans CJK KR`·`Segoe UI`를 더했고 굵기는 400·500·600만 쓴다. (마) `prefers-reduced-motion`은 `--dur-*`를 0ms로 만들어 transition 전부를 끄고, 스켈레톤·줄무늬·스피너 회전·강조는 CSS에서 따로 끈다. 진행 막대 `width`는 transition하지 않는다. (바) §8.7 설정 그림에 없던 §16 설정 두 행("동시에 받는 영상 수" 1~3, "앱을 열면 멈춘 다운로드를 자동으로 이어받기")과 §8에 없던 UrlBar의 드래그 오버·클립보드 제안 상태를 ui-visual.md §6.4·§6.8에 그렸다. copy deck에 `settings.parallel(.help)`·`settings.autoResume(.help)`·`url.dropHere`·`url.clipboard.title`·`url.clipboard.load`를 §15-12에서 더한다. (사) `app/src/styles/tokens.test.ts`가 라이트·다크 토큰 1:1, 두 다크 블록 동일, WCAG 쌍(본문 4.5:1, 보조·비텍스트 3:1) 31개, reduced-motion, 번들 글꼴 없음을 검사한다. `data-theme="light|dark"` 루트 속성은 테스트·스크린샷용 테마 고정이며 사용자 설정이 아니다. 아이콘은 인라인 SVG 22개(`Icon.svelte`, §15-13).
40. **§15-12 프런트 기반 세부.**
    - **`api.ts`는 command 21개 전부**다. §4 TS 목록에 없던 `clipboardLink()`(37번 `clipboard_link`)를 더했다. 모든 함수가 실패를 `toAppError`로 바꿔 던진다: ACL 거부·처리기 없음처럼 문자열로 오는 거부와 프런트에 와서는 안 되는 `cancelled`(§5)는 `internal`이 된다. 그래서 호출하는 쪽의 `catch (e)`는 늘 `AppError`다. `isAppError`·`toAppError`는 `copy/errors.ts`에 두고 `api.ts`가 다시 내보낸다. `api.test.ts`가 `src-tauri/src/command_names.rs`를 읽어 함수와 command가 1:1인지, `mockIPC`로 이름·camelCase 인자(`nidAut`·`fileName`·`expectedKind`·`onEvent`·`initial`)를 검사한다.
    - **`errorCopy(err, ctx)`는 `{ title, body, detail, actions }`**다. `detail`은 문장 밖에 작게 보이는 값(`fileLocked`·`io`·`fileMissing`의 경로, `internal`·`jobNotFound`의 원문 메시지)이다. `diskFull`의 경로는 §9대로 문장 안이다. `ctx.place`에 §9의 R·D 말고 `cookie`(설정 쿠키 입력)·`other`(토스트·배너)를 더했다. `invalidInput`은 `cookie`일 때만 "두 값을 모두 넣어 주세요"이고 그 밖(폴더 이름이 UTF-8이 아님 등)은 "입력한 값을 쓸 수 없어요" + 원문이다. §9 "다시 시도 / 이어받기"는 R이면 `retry`, D면 `partialBytes`가 있을 때 `resume`, 없을 때 `retry`다(§6.3). `noPlayback`(성인) 쿠키 켜짐은 설명을 바꾸고 동작을 `reenterCookies`로 한다. Phase 3 `notLoggedIn`의 설명은 표에 없어 "치지직 계정으로 로그인한 뒤 다시 불러와 주세요."로 정했다. 코드가 늘면 `switch`의 `never` 검사와 `Record<ErrorCode, …>`로 `pnpm check`가 깨진다. 표 테스트는 28 code × 위치 4 × `.part` 유무 × 쿠키 사용 전부를 돈다.
    - **copy deck 키**: §9의 `dialog.*`·`settings.*`·`settings.cookie.*`·`auth.*` 묶음을 이름 있는 키(`dialog.close.title` 등)로 풀었다. 39(바)의 일곱 키에 더해 화면이 쓰는 `header.back`·`common.close`·`url.label`·`resolve.done`(LiveAnnouncer)·`card.cancel`·`badge.adult.label`·`filename.ext`·`conflict.partial.continue`·`action.close/openCookieSettings/reenterCookies/openConfigFolder/showInList`·`settings.cookie.show/hide`를 더했다.
    - **시간 표시 규칙.** §8.11의 `2분 18초`와 ui-visual.md §6.5의 `14분 남음`을 함께 만족하도록 `formatSpan`은 가장 큰 두 단위만 쓰고 둘째가 0이면 뗀다(`1시간 2분`, `2분 18초`, `14분`, `45초`; 한 시간이 넘으면 초를 쓰지 않는다). 카드의 영상 길이는 `formatClock`(`H:MM:SS`, 코어 `format_hms`의 `HH`와 다르다). `liveOpenDate`·`publishDate`는 이미 KST 벽시계 문자열이라 `Date`를 거치지 않고 글자로 바꾼다. 완료 시각은 unix 초를 `Intl`(`ko-KR`)로 `오후 9:41`.
    - **`formatBytes`는 정수 나눗셈 + 짝수 반올림**이다. JS `toFixed`는 `1.25 → "1.3"`이라 코어 golden(`1280 → "1.2 KB"`)과 다르다. BigInt로 몫과 나머지를 구해 정확한 .x5만 짝수로 보낸다. 코어 golden 12건을 그대로 쓴다.
    - **vitest**: 기본 환경을 jsdom(30.1.2)으로 바꾸고 `src/test/setup.ts`(crypto 보강, `afterEach(clearMocks)`)를 건다. jsdom 전역 `URL`은 `file:`을 `readFileSync`에 넘길 수 없어 파일을 읽는 테스트는 `fileURLToPath`를 쓰거나 `// @vitest-environment node`로 node 환경을 고른다(`tokens.test.ts`). `$lib` 별칭은 두지 않고 상대 경로로 가져온다(SvelteKit이 아니다).
    - **pnpm 12 `minimumReleaseAge`**: 막 나온 jsdom 30.1.2와 그 의존성 셋을 받으려고 pnpm이 `app/pnpm-workspace.yaml`에 `minimumReleaseAgeExclude`를 적었다. 이 파일이 없으면 `--frozen-lockfile` 설치가 거부되므로 커밋한다.
41. **§15-13 UI 기본 요소 세부.**
    - **`components/ui/`**: §10 목록(Button·IconButton·Badge·ProgressBar·RadioGroup·Switch·TextField·SecretField·Dialog·ConfirmDialog·Menu·Toast·InlineAlert·Banner·Spinner·Skeleton·Kbd·Disclosure)에 ui-visual.md §5·§7의 `Icon`(아이콘 22개, `icons.ts`. 모양은 Feather Icons(MIT) path를 바탕으로 했다)과 `Select`(네이티브 `<select>`), 포커스 도우미 `focus.ts`를 더했다. EmptyState는 목록 단계(§15-15 EmptyJobs)에서 만든다.
    - **Dialog는 `<dialog>` 요소가 아니라 `role="dialog" aria-modal`**이다. jsdom에 `showModal`이 없어 포커스 가둠을 테스트할 수 없고, 가둠·Esc·포커스 복귀를 직접 해야 하는 것은 같다. 열릴 때 `[data-autofocus]`(기본 버튼) → 첫 요소 순으로 포커스, Tab·Shift+Tab을 안에서 돌리고, Esc는 `onclose`(안전한 쪽), 닫히면 연 요소로 돌아간다. scrim을 눌러 닫지 않는다(D1·D2에서 실수로 닫히지 않게). ConfirmDialog는 버튼 목록(`buttons`, 왼쪽부터, `autofocus` 하나)을 받아 D1(계속 받기 = 기본)·D2(돌아가기 = 기본, 취소하고 지우기 = danger)·D3를 한 모양으로 그린다.
    - **단축키는 `UiStore`가 잇는다.** Esc는 처리기 스택(`ui.onEscape`, 나중에 쌓은 것이 먼저)이고 아무도 받지 않으면 설정에서 홈으로 간다. 대화상자·메뉴는 스스로 Esc를 받아 `preventDefault`하므로 스택에 넣지 않는다. Mod+L은 `ui.urlTarget.focus()`, Mod+,는 설정이다. **입력칸 밖 Mod+V는 `navigator.clipboard`가 아니라 문서 `paste` 이벤트의 글**을 쓴다(사용자 제스처 안이라 권한이 필요 없고 웹뷰에 클립보드 읽기 권한을 주지 않는다). 입력칸이 아닌 곳에 포커스가 있을 때 macOS·Windows 웹뷰가 `paste`를 body로 보내는지는 §15-14 수동 확인 항목이다.
    - **LoginView(S3)는 아직 그리지 않는다.** Phase 2에는 `features.auth`가 늘 false라 들어갈 길이 없다. 뷰 이름 `login`만 `UiStore`에 둔다.
    - **움직임**: `app.css`의 reduced-motion 블록이 모든 `animation`을 즉시 끝낸다(`--dur-*` 0ms는 transition만 끈다). 줄무늬·스피너는 정지 모양을 컴포넌트 CSS가 따로 정한다(ui-visual §4).
    - **CSP 가드**: Svelte는 마크업을 `innerHTML`로 만들기 때문에 템플릿의 `style="…"` 속성은 `style-src 'self'`에 막힌다. 값은 `style:prop` 지시자(Svelte가 `style.cssText`·`setProperty`로 넣는다, CSSOM이라 허용)로만 준다. `src/csp.test.ts`가 모든 `.svelte`에 `style=`·`{@html}`이 없는지 본다. `pnpm build` 결과에 `style="`·`setAttribute("style"`이 없는 것도 확인했다.
    - **테스트 도구**: `@testing-library/svelte` 5.4.2(`svelteTesting()` vite 플러그인, VITEST일 때만 동작)·`jest-dom` 7.0.1·`user-event` 14.6.7. 슬롯이 필요한 컴포넌트는 `components/ui/test/*Harness.svelte`로 감싸 테스트한다.
42. **§15-14 받기 화면 세부.**
    - **판단은 순수 함수(`lib/receive.ts`)**: `buildEnqueueRequest`(§6.4 표), `notices`(충돌 안내 넷), `canDownload`, `shouldSuggestClipboard`, 종류 라벨·메타 줄·화질 행. "번호 붙여 새로 저장"은 `freeFileName`을 보내고 `restart = false`다(새 이름에는 `.part`가 없다). 그래서 번호를 고른 동안은 받다 만 안내를 숨기고, 덮어쓰기를 고르면 그 이름의 `.part` 안내가 다시 나온다. 이름은 입력 그대로가 아니라 `check_output`이 정리한 `fileName`을 보낸다(검사한 경로와 같게). `exists`인데 `freeFileName`이 없으면(셸은 늘 채운다) 번호 쪽 다운로드를 막는다(덮어쓰게 되므로).
    - **낡은 검사 결과로 받지 않는다.** 파일 이름·화질·폴더가 바뀌면 150ms 뒤 `check_output`을 부르고, 결과는 그때의 열쇠(`checkKey(folder, fileName, qualityId)`)가 지금 열쇠와 같을 때만 쓴다. 지금 입력의 결과가 올 때까지, 그리고 `duplicateJobId`가 있으면 [다운로드]를 막는다. `enqueue`가 실패하면 같은 입력으로 다시 검사한다.
    - **같은 작업의 `.part` 안내**는 §8.3의 `[처음부터 받기]`를 토글로 했다. 누르면 "받다 만 파일을 지우고 처음부터 받아요."(`conflict.partial.freshChosen`)와 `[이어서 받기]`(`conflict.partial.continue`)로 바뀐다. 완성 파일 안내의 두 선택지는 네이티브 라디오다(한 줄 안의 작은 선택이라 RadioGroup 묶음 모양을 쓰지 않는다).
    - **최소 `SettingsStore`를 앞당겼다**(§15-16에서 넓힌다): `load`(설정 + `app_info`, 앱 시작 때), `refresh`(enqueue 뒤 최근 VOD·마지막 화질), `patch`(카드에서 폴더를 바꾸면 `downloadFolder` 저장). 저장 실패는 `saveError`에 두고 B2 배너는 §15-16이다. `cookiesEnabled = useNaverCookies && naverCookiesSaved`가 오류 문구 분기(§9)에 쓰인다.
    - **드래그 앤 드롭**(ui-visual §6.4와 다른 점): dragover 동안 브라우저는 끌고 있는 글의 내용을 보여 주지 않는다(보호 모드, `getData`가 빈 문자열). 그래서 "치지직 주소가 아니면 면을 띄우지 않는다"는 할 수 없고, **종류만 본다**: `text/uri-list`나 `text/plain`이 있고 `Files`가 없으면 면을 띄운다. 놓으면 `textFromDrop`이 `text/uri-list`(주석 줄 제외) → `text/plain` 순으로 첫 치지직 주소를 고르고(셸 `chzzk_link`와 같은 규칙의 TS 판 `lib/chzzkUrl.ts`, 코어 url 테스트 사례로 검사), 없으면 첫 줄을 그대로 불러와 Rust가 `invalidUrl`로 알려 준다. 파일 드롭은 dragover·drop 모두 `preventDefault` + `dropEffect = 'none'`으로 막는다(막지 않으면 `dragDropEnabled: false`인 웹뷰가 그 파일로 이동한다). dragenter·dragleave를 세어 자식 요소 사이를 지날 때 깜빡이지 않게 한다. 놓는다고 받지 않는다(불러오기만).
    - **클립보드 제안**: 홈이 열릴 때와 창 `focus` 이벤트 때 `clipboardLink()`를 부른다(창이 처음부터 포커스를 가진 채 열리면 focus 이벤트가 없다). 입력줄이 비어 있고 불러오기·카드·오류가 없을 때만 묻고, 답이 온 뒤 조건을 다시 본다(그 사이 입력했을 수 있다). 닫거나 불러온 주소는 이번 실행 동안 다시 제안하지 않는다. 제안은 불러오기만 하고 받지 않는다.
    - **붙여넣기**: 입력줄이 비었거나 전체 선택일 때 붙여넣으면 바로 불러온다. 글 중간에 붙여넣는 것은 그대로 둔다(§8.10의 "붙여넣기는 곧바로 불러온다"를 고치는 중인 글에 적용하지 않는다).
    - **copy deck 추가**: `card.added`(다운로드 목록에 넣었어요, LiveAnnouncer), `conflict.partial.freshChosen`.
    - **[목록에서 보기]**와 카드 오류의 목록 동작은 `onshowjob(jobId)`로 위에 넘긴다. 목록이 없는 지금은 아무것도 하지 않고 §15-15 JobList가 받는다.
    - **문제 보고용 정보**(`lib/report.ts`): §9의 항목을 줄마다 적어 `navigator.clipboard.writeText`(버튼 클릭 안)로 복사한다. 경로가 들어 있을 수 있으면(`path` payload 또는 메시지에 `/`·`\`) 먼저 `toast.reportHasPath`를 띄운다.
    - **확인하지 못한 것**(§15 표 14행의 수동 확인): `pnpm tauri dev` 웹뷰 콘솔의 런타임 CSP 위반과 실제 주소로의 `resolve`, 3 OS 웹뷰에서 텍스트 드래그 앤 드롭·창 `focus` 이벤트·입력칸 밖 `paste` 이벤트가 실제로 오는지. CLI에서 웹뷰 화면·콘솔을 조작할 수 없어 하지 못했다. 정적으로는 `pnpm build` 결과에 `style="`·`setAttribute("style"`이 없고 `src/csp.test.ts`가 통과한다. §15-17 스모크 체크리스트로 넘긴다.
43. **§15-12~14 자체 점검 수정.** (가) **불러오기(R) 자리에 `폴더 열기`를 두지 않는다.** `diskFull`·`fileLocked`·`io`는 R에서도(`check_output`·`enqueue`·`pick_folder`) 나오지만, 여는 command가 작업 id를 받는 `reveal_output`뿐이라 카드에서 누르면 아무 일도 없는 버튼이었다. `openFolder`는 D(작업)와 토스트(`fileMissing`, 그 작업의 폴더)에만 붙이고 표 테스트의 "R에 없는 동작"에 넣었다. 같은 종류인 `settings`의 `openConfigFolder`는 B2(§15-16, 설정 폴더 열기 command와 함께)에서만 나오므로 그대로 둔다. (나) **파일·링크 드롭 막기를 창 전체로.** 기본 동작을 막는 처리가 홈의 DropOverlay에만 있어 설정 화면에서 파일이나 링크를 떨어뜨리면 웹뷰가 그곳으로 이동할 수 있었다. `GlobalShortcuts`가 window `dragover`(`dropEffect = 'none'`)·`drop`을 늘 막고, 주소 글은 홈의 DropOverlay가 먼저 받아 `copy`로 둔다(`defaultPrevented`면 덮지 않는다). (다) Esc 테스트가 store를 직접 부르던 것을 `ui.escape()`로 바꿔 InputPanel이 쌓은 처리기(불러오기 취소·카드 닫기)를 검사하고, `GlobalShortcuts`의 Esc·Mod+,·드롭 막기 테스트를 더했다. (라) 카드 안 오류에도 `detail`(경로)을 보인다.
    - **알려진 빈자리(§15-16까지)**: 오류 동작 `openCookieSettings`·`reenterCookies`는 설정 뷰로 가지만 설정 화면이 아직 비어 있다.
44. **§15-12~14 리뷰 반영.** (가) **창 안에서 시작한 끌기는 주소 드롭이 아니다.** 카드의 파일 이름 글을 끌어 옮기면 DropOverlay가 받아 카드를 버리고 `invalidUrl`로 바꿨다. `lib/inPageDrag.ts`가 window `dragstart`(capture)에 표시하고 `dragend`·`pointerdown`에 푼다(바깥에서 끌어오면 이 창에 `dragstart`가 없다). 끌던 요소가 끌기 중에 사라지면(카드가 닫힘) `dragend`가 window까지 오지 않아 다음 `pointerdown` 전까지 바깥 드롭을 한 번 놓칠 수 있다(클릭하면 풀린다, §15-17 스모크에서 확인). DropOverlay는 창 안 끌기를 받지 않고, GlobalShortcuts는 창 안 끌기를 입력칸에 놓을 때만 기본 동작(글 옮기기)을 두고 그 밖은 그대로 막는다(웹뷰 이동 방지). 또 카드·오류·불러오기가 열려 있으면 치지직 주소(`pickChzzkLink`)를 놓았을 때만 바꾼다. (나) **클립보드 제안은 주소마다 한 번.** 어느 길로든 불러오기 시작한 주소(`loading.url`)를 `dismissed`에 넣고, 입력줄에 글이 생기면 숨긴 제안을 버린다. 붙여넣기로 받아 목록에 넣은 주소가 입력줄이 비자마자 다시 제안되던 문제다. (다) **닫기·취소 뒤 포커스를 입력줄로.** 카드 [닫기]·[취소], 오류 [닫기], Esc(취소·닫기)가 누르던 버튼을 없애 포커스가 `body`로 떨어졌다. 다운로드 뒤처럼 `tick` 뒤 `ui.urlTarget.focus()`(§8.10). (라) Button의 단축키 표시(`Kbd`)를 `aria-hidden`으로 감싸 버튼 이름이 "다운로드"로 남는다. (마) R의 `diskFull` 설명은 "이어받으세요" 대신 "다시 시도해 주세요"(카드에는 이어받을 `.part`가 없고 동작도 [다시 시도]). `fileLocked`·`io`의 설명은 원래 이어받기 말이 없어 그대로다. (바) 문제 보고용 정보 복사가 실패하면 `toast.copyFailed`(danger)를 띄운다. (사) §15 표 14행의 웹뷰 수동 확인 조건을 17행으로 옮겨 ROADMAP 체크와 맞췄다(42의 "확인하지 못한 것").
45. **§15-15 작업 목록 화면 세부.**
    - **판단은 순수 함수(`lib/jobs.ts`)**: 그룹·정렬(`groupJobs`, `pausing`은 "받는 중" 그룹), 상태 줄 조각(`statusParts`), 진행 막대(`barView`), 상태별 버튼(`jobButtons`), D2 판정(`needsCancelConfirm`), 키보드 동작, 읽어 주기 문장. `JobsStore`(`stores/jobs.svelte.ts`)는 구독·이벤트 반영·command 호출만 한다.
    - **상태별 버튼은 ui-visual §6.5를 따른다**(§8.5 그림보다 우선): 받는 중·링크 갱신 [일시정지][×], 준비 중 [×], 마무리 중·멈추는 중은 메뉴만, 대기 [×], 일시정지·중단 [이어받기][×], 실패는 §9 표(`errorCopy(…, {place: 'job', partialBytes})`)의 동작, 완료 [파일 열기][폴더 열기](파일이 없으면 [폴더 열기]만), 건너뜀 [파일 열기][덮어쓰고 받기]. 메뉴는 주소 복사(늘)·처음부터 다시 받기(멈춘·실패 작업에 `.part`가 있을 때)·문제 보고용 정보 복사(실패)·목록에서 지우기(끝난 항목)이고 기본 버튼에 이미 있는 것은 넣지 않는다.
    - **일시정지·중단 항목의 버튼은 `.part`와 상관없이 "이어받기"다.** §6.3의 "`.part`가 있으면 이어받기, 없으면 다시 시도"는 실패 항목(§9 표)에만 적용한다. 대기 중에 일시정지해 `.part`가 없는 항목에 "다시 시도"는 실패한 적이 없어 맞지 않는다. 받은 바이트가 없으면 상태 줄은 `일시정지됨`·`중단됨`만 쓴다(copy deck `job.pausedNoBytes`·`job.interruptedNoBytes` 추가).
    - **대기 순서("앞에 N개")는 프런트가 따라간다.** `JobDto`에 줄 번호가 없고 매니저의 FIFO는 id 순이 아니다(29(나)). `nextQueueOrder`가 `queued`가 된 순서대로 줄을 쌓고(스냅샷은 id 순), 앞이 0이면 `대기 중 · 곧 시작해요`(`job.queuedNext` 추가)다. 웹뷰를 새로 고친 뒤에는 id 순으로 다시 시작하므로 다시 줄 선 작업이 있으면 잠시 어긋날 수 있다(표시만의 문제다).
    - **D2는 실패 항목의 "목록에서 지우기"에도 건다.** `remove_job`은 `paused`·`interrupted`·`failed`의 `.part`를 지우므로 같은 데이터 손실이다. 받은 바이트는 받는 중이면 마지막 진행률, 멈춘 작업이면 `partialBytes`이고, 512 MiB와 **같으면 묻지 않는다**(초과만). 대기·완료·건너뜀은 묻지 않는다.
    - **구독 순서**: `start()`는 Channel 메시지가 `subscribe_jobs` 응답보다 먼저 오면 모아 두었다가 스냅샷 뒤에 순서대로 반영하고, 다시 구독하면(세대 번호) 앞 Channel의 늦은 메시지·스냅샷을 버린다. 앱 `onMount`에서 한 번 부른다(웹뷰 새로고침이면 다시 돈다).
    - **완료 토스트**는 상태가 완료로 바뀌는 `status` 이벤트에서만 띄운다(스냅샷·`added`의 완료 항목은 알리지 않는다, Rust `completed_title`과 같은 규칙). 포커스가 없을 때의 OS 알림은 Rust가 따로 한다(37). **1초 강조**는 `added`만. LiveAnnouncer는 실패·일시정지·중단·건너뜀·받기 시작을 읽고(진행률 틱과 완료는 읽지 않는다, 완료는 토스트가 `role=status`), 문구 `job.failed`·`job.status` 추가.
    - **진행률 표시**: 막대 퍼센트는 내림(`Math.floor`, `aria-valuenow`와 같다). 진행률이 없는 준비 중은 indeterminate. 진행률이 없는 멈춘 작업(재시작 뒤 복원, `progress`는 저장하지 않는다)은 막대를 그리지 않고 상태 줄의 받은 크기만 보인다. 실패 막대는 `.part`가 있을 때만. "이어받음" 괄호는 프런트가 `running`이 된 시각을 기록해 10초 동안만 붙인다.
    - **항목 키보드**: 항목이 `article`(`aria-label` = 제목)이고 roving tabindex다. `tabindex`·`keydown`을 비대화형 요소에 두는 Svelte a11y 경고 두 개는 이유를 적어 `svelte-ignore`했다. 항목 안 버튼에서 온 키는 무시한다(Space·Enter가 두 번 돌지 않게). Delete와 macOS를 위해 Backspace도 받는다. 포커스를 가진 항목이 지워지면 같은 자리의 이웃 항목, 없으면 목록 제목(`tabindex=-1`)으로 옮긴다. 포커스가 목록 밖에 있으면 옮기지 않는다.
    - **[목록에서 보기]**(받기 카드 충돌 안내·중복 오류)는 `jobs.reveal(id)`로 그 항목에 포커스를 준다. "다시 불러오기"는 홈으로 가서 그 주소를 불러온다.
    - **B1**은 `interrupted` 수를 실시간으로 세어 0이면 숨고, [닫기]는 이번 실행 동안만이다. "모두 이어받기"는 id 순으로 `resume_job`을 부르고 하나가 거부돼도(`duplicateOutput` 등) 토스트로 알린 뒤 계속한다. B2(§15-16)가 있으면 B2가 먼저다.
    - 테스트: `lib/jobs.test.ts`(버튼 표 18행 + 쿠키 분기, 정렬·그룹, 대기 순서, 상태 줄·막대, 512 MiB 경계, 키보드, 읽어 주기), `stores/jobs.test.ts`(이른 이벤트 모으기, 늦은 Channel 버리기, 완료 토스트 규칙, 강조, 모두 이어받기 계속, D2), `components/jobs/jobs.test.ts`(command 연결, 실패 줄, D2 포커스, 키보드, 지운 뒤 포커스, B1).
46. **§15-16 설정 화면 세부.**
    - **폴더 여는 command `open_app_folder(kind)`**(37 "남은 command"). `kind`는 `"config" | "logs" | "downloads"`(셸 `AppFolder`, ts-rs 바인딩 추가)이고, 셸 `App::folder_target`이 경로를 정해 **없으면 만든 뒤** 연다. 저장 폴더는 첫 다운로드 때 코어가 만들므로 설정 화면의 [폴더 열기]가 아직 없는 폴더를 만날 수 있다. 만들지 못하면 코어 `Io`와 같은 `io`(경로 payload)다. command 목록은 22개가 됐고(`command_names.rs`·`handler`·capabilities·`api.ts`), IPC 테스트는 실제 창이 열리지 않게 거부되는 값(`{}`·`"Config"`·`"settings"`)만 보내 camelCase 값과 배선을 보고 경로는 셸 `tests/app.rs`가 본다.
    - **저장 오류 두 갈래.** `SettingsStore.patch`는 이제 던지지 않고 오류를 돌려준다. `settings`(설정 파일을 못 씀)만 B2 배너(`saveError`)에 올리고 [다시 시도]가 **실패한 마지막 패치**를 다시 보낸다. 그 밖(`invalidInput` 등)은 부른 자리에 InlineAlert로 보인다(쿠키는 `place: 'cookie'`). 쿠키 저장·지우기 실패는 B2에 올리지 않는다(다시 보낼 값을 프런트가 들고 있지 않다).
    - **컨트롤은 저장된 값만 읽는다.** Select·Switch를 `settings.dto`에 `bind:`하지 않고 `onchange`에서 패치를 보낸다. 저장이 실패하면 `settings.revision`이 올라 `{#key}`가 컨트롤을 저장된 값으로 되돌린다(컨트롤 안의 상태가 실패한 값을 들고 남지 않게).
    - **쿠키**: 입력칸은 `naverCookiesSaved`와 상관없이 늘 비어서 시작하고 저장 성공·지우기 뒤에 비운다. 두 칸 중 하나라도 비면 Rust로 보내지 않고 "두 값을 모두 넣어 주세요"와 빈 칸에 `aria-invalid`. "로그인 정보 사용" 스위치와 [지우기]는 저장된 값이 없으면 비활성이고, 스위치 값은 `useNaverCookies && naverCookiesSaved`(36(다)와 같은 "실제로 보내는가")다. 오류 동작 [네이버 로그인 정보 설정]·[로그인 정보 다시 넣기]로 들어오면 고급 섹션을 펼치고 첫 입력칸으로 포커스를 옮긴다. "값을 찾는 방법"은 copy deck의 한 줄 단계를 번호로 나눠 목록으로 보인다.
    - **이전 버전 가져오기**: 폴더 선택 → `import_legacy(dir)` → 결과 토스트(`legacy.done`/`legacy.notFound`). 경고는 `SettingsStore.legacyWarnings`에 남겨 D3로 가져온 경우에도 설정 > 이전 버전에 warning InlineAlert로 보인다(§7.2, 이번 실행 동안). 가져온 뒤 설정을 다시 읽어 최근 VOD·폴더·쿠키 상태·"마지막 가져오기"가 바뀐다.
    - **D3**는 `app_info.legacyCandidate`가 있을 때 앱 시작 뒤 한 번 뜬다. [가져오기](기본 포커스)는 `import_legacy(null)`, [나중에]·Esc는 아무것도 바꾸지 않는다. 어느 쪽이든 이번 실행에서 다시 묻지 않는다(셸은 후보를 찾을 때 `settings.json`을 만들어 다음 실행에도 묻지 않는다, 34).
    - **정보**: "버전 {app} (코어 {core})", 설정 폴더 열기 · 로그 폴더 열기 · 문제 보고용 정보 복사. 이 보고는 오류가 없으므로 `buildAppReport`가 앱 버전·OS·시각만 넣고 경로는 넣지 않는다(경로 토스트가 필요 없다).
    - **B2와 B1**: 배너는 하나만 보이고 B2가 먼저다(ui-visual §6.6). B2의 [설정 폴더 열기]는 `open_app_folder("config")`.
    - **반응 폭**: 720~839에서 "기본 저장 폴더" 행의 값이 라벨 아래로 내려간다(ui-visual §8). 섹션 묶음·행 48·도움말 13 `fg-muted`는 ui-visual §6.8 그대로다.
    - 테스트: `components/settings/settings.test.ts`(즉시 저장 3종, B2와 되돌림·다시 시도, 입력 오류는 화면 안, 폴더 열기 3종·버전, 쿠키 값 미복원·저장 뒤 비움·둘 다 필요·비활성·지우기, 오류 동작으로 펼침, 가져오기 경고·마지막 경로·못 찾음, D3 가져오기·나중에), `report.test.ts`(`buildAppReport`에 경로 없음), 셸 `folder_targets_follow_paths_and_settings`, IPC `open_app_folder_takes_camel_case_kind`.
47. **§15-17 창 닫기·알림·접근성·마무리 세부.**
    - **D1 `CloseGuard`**: `api.onCloseRequested`(이 파일만 `listen`을 부른다, `core:default`의 이벤트 권한으로 충분하다)로 `close-requested`를 듣고 `{running}`을 문구에 넣는다. 열린 채 다시 오면 수만 바꾼다. [계속 받기](기본 포커스)·Esc는 닫기만, [닫기]는 `quit()`을 **한 번만** 부르고 그동안 버튼을 막는다(Rust도 38(가)로 한 번만 돈다). `quit`이 실패하면 토스트로 알리고 다시 누를 수 있게 한다. `ConfirmDialog`의 버튼에 `disabled`를 더했다. `core:default`가 `core:event:default`(`allow-listen`·`allow-unlisten`)를 포함하는 것을 `gen/schemas/acl-manifests.json`으로 확인했고, IPC `main_window_may_listen_for_close_requested`가 실제 ACL에서 `plugin:event|listen`이 허락되는지 본다.
    - **OS 알림을 실패에도 띄운다**(§16 "완료 OS 알림"을 완료·실패로 넓힘). 받는 동안 창을 내려 둔 사용자가 실패를 놓치면 다시 열 때까지 아무 일도 없기 때문이다. `sink::notice_of`가 `Status(completed)`→`Completed`, `Status(failed)`→`Failed`를 큐에 넣고(`Added`·건너뜀·멈춤은 알리지 않는다), 알림 태스크는 그대로 main 창에 포커스가 없을 때만 `request_user_attention(Informational)`과 OS 알림을 띄운다. 실패 본문은 copy deck `job.failed`("'{title}' 다운로드에 실패했어요", LiveAnnouncer와 같은 문구)이고 `sink.rs`에도 있다. `quit`이 멈춘 작업은 `interrupted`라 종료 때 실패 알림이 쏟아지지 않는다.
    - **시작 실패 안내(38(바))**: `App::open`이 실패하면 `setup`이 오류를 삼키고 main 창을 숨긴 뒤 dialog 플러그인의 비동기 오류 창(제목 "VOD 클립 다운로더를 시작하지 못했어요", 본문 `startup_failure_message`: 할 일 + 로그 폴더 + 원문 오류)을 띄우고 닫으면 `exit(1)`한다. Tauri 2.12.1 소스로 확인한 것: config 창은 사용자 `setup`보다 먼저 만들어지고(`app.rs` `setup()`), 상태가 없는 command는 패닉하지 않고 "state not managed" 오류를 돌려준다(`state.rs`). 닫기 가드는 상태가 없으면 막지 않는다. `blocking_show`는 메인 스레드(setup)에서 멈추므로 `show(콜백)`을 쓴다. 이 문구는 웹뷰가 뜨기 전이라 Rust에만 있다. **GUI 경로는 확인하지 못했다**(아래 스모크 표).
    - **접근성 점검**: (가) 뷰를 바꾸면 누르던 버튼이 사라져 포커스가 body로 떨어지던 것을, 설정은 제목(`h1 tabindex=-1`), 홈은 입력줄로 옮긴다(다른 곳이 이미 옮겼으면 두고, 쿠키 섹션 펼치기는 첫 입력칸). (나) `src/a11y.test.ts`가 앱 전체를 그려 랜드마크(`banner`·`main`·"다운로드" 구획), 홈·설정의 모든 버튼·스위치·셀렉트·진행 막대에 이름이 있는지, 뷰 전환·Esc 뒤 포커스, 멈춤·완료 항목이 아이콘과 문구를 함께 쓰는지 본다. (다) reduced-motion: 새 항목 강조는 CSS에서 끈다(줄무늬·스피너·스켈레톤은 41에서 이미). (마) 자체 점검 수정: [목록에서 보기] 포커스 요청을 한 번 쓰고 비운다(남아 있으면 설정에서 돌아와 목록이 다시 그려질 때 옛 항목이 입력줄 포커스를 빼앗았다). JobList가 사라지면(뷰 전환) 열린 D2를 닫는다(돌아왔을 때 다시 뜨지 않게). (라) 진행 막대 `aria-valuetext`("57퍼센트, 2분 18초 남음")·대화상자 포커스 가둠·복귀는 45·41의 테스트가 본다.
    - 빌드 확인(macOS, 2026-10-05): `pnpm build` 결과에 `style="`·`setAttribute("style"`이 없고, `pnpm tauri build --debug --no-bundle`이 통과하며 그 바이너리가 setup을 끝까지 돌아 시작 로그를 남긴다(패닉 없음).
48. **§15-15~17 리뷰 반영.**
    - (가) **작업 항목을 `overflow: hidden`으로 깎지 않는다.** [⋯] 메뉴가 항목 테두리에서 잘리고, 메뉴를 열며 첫 항목에 포커스를 주면 브라우저가 항목 안을 스크롤해 제목·오류 줄이 사라졌다. 레일은 항목 전체를 덮는 `::before`(테두리 안쪽 radius, `pointer-events: none`)에 레일 폭만 그라디언트로 칠한다. Menu는 `focus({ preventScroll: true })`. Vite + mock IPC로 960px에서 중단·실패 항목의 메뉴가 모두 보이고 눌리며 `scrollTop`이 0임을 확인했다. 테스트: `styles.test.ts`(소스 검사), `ui.test.ts` Menu `preventScroll`.
    - (나) **상태 줄 구분점은 ` · `.** Svelte가 요소 안 빈칸을 깎아 `받는 중· 2.3 GB`가 됐다. 조각 사이 빈칸을 문자열로만 넣는다(`{' · '}`). `components/jobs/jobs.test.ts`가 글을 본다.
    - (다) **쿠키 스위치의 `settings` 오류는 B2에만**(46과 같은 규칙). 화면 안 알림이 B2 [다시 시도] 뒤에도 남았다.
    - (라) **`fileMissing` 토스트**: §9 문구 그대로(경로를 붙이지 않는다) + [폴더 열기](그 작업의 `reveal_output`). 토스트에 동작 버튼 하나(`ToastAction`)를 더했고, 누르면 실행하고 닫는다. 동작 버튼이 있으므로 마우스뿐 아니라 포커스가 안에 있어도 타이머를 멈춘다. 작업 id가 없는 자리의 오류 토스트에는 버튼을 달지 않는다. 항목을 `missing`으로 바꾸지는 않는다(Rust가 다음 스냅샷에서 정한다).
    - (마) **실패 토스트는 `role=alert`**, 나머지는 `role=status`. 시간(5초)은 그대로다(멈춤은 위 (라)).
    - (바) **D1 종료 중에는 [계속 받기]도 막는다.** 눌러도 아무 일이 없는 살아 있는 버튼이었다.
    - (사) **프로그램으로 준 제목 포커스에 링을 그리지 않는다.** 전역 `:focus-visible`이 `box-shadow`라 `.title:focus { outline: none }`만으로는 설정 제목·목록 제목에 링이 남았다. `box-shadow: none`을 더했다(`styles.test.ts`).
    - (아) **두 번째 실행은 상태가 없으면 창을 꺼내지 않는다.** 시작에 실패해 숨긴 빈 창(command마다 "state not managed")이 앞으로 나왔다. `focus_main`이 `try_state::<App>()`을 먼저 본다. IPC `second_instance_does_not_reveal_the_window_of_a_failed_startup`.
    - (자) **알림 판단을 순수 함수로**: `sink::should_notify(has_main, focused)`(포커스가 있으면 안 함, 묻지 못하면 포커스 없음으로 봄) 단위 테스트, IPC `channel_sink_queues_failure_notice`(404 → `Notice::Failed` 한 번). OS 알림·주의 요청 자체는 여전히 수동 확인이다.
    - (차) a11y 테스트의 "색만으로 말하지 않는다"를 상태 줄 안의 아이콘으로 좁혔다(버튼 아이콘 때문에 실패할 수 없었다). 멈춤 아이콘을 지우면 실패하는 것을 확인했다.
    - **하지 않은 것**: (1) §8.11 "`refreshes`는 툴팁"은 넣지 않는다. copy deck에 문구가 없고, `title` 툴팁은 키보드·화면 낭독기에 닿지 않으며 상태 줄 문구와 줄무늬 막대로 링크 갱신은 이미 알린다. (2) `subscribe_jobs` 실패 시 목록 자리의 오류·다시 시도는 두지 않는다. 그 실패는 상태 없음(시작 실패, 이제 창이 보이지 않는다, (아))이나 ACL 거부(IPC `capabilities_allow_exactly_the_app_commands`가 막는다)뿐이라 사용자에게 닿을 길이 없다. 토스트는 그대로다. (3) **컴포넌트 나눔**: §10·§15-15의 `JobGroup`·`EmptyJobs`는 `JobList.svelte`에, `JobProgress`·`JobStatusLine`·`JobActions`·`JobMenu`는 `JobItem.svelte`에 합쳤다. 판단은 `lib/jobs.ts` 순수 함수에 있어(45) 컴포넌트는 그리기만 하고, 나누면 props만 늘어난다.

49. **§15-18 앱 CI.** `app.yml`에 `frontend`·`tauri` 작업을 더했다(`shell`은 35 그대로). §14와 다른 점:
    - (가) **`tauri` 작업은 `pnpm build`를 따로 돌리지 않는다.** `cargo clippy/test -p chzzk-app`은 `app/dist` 없이 컴파일되고(6), 앱 빌드는 `pnpm tauri build`의 `beforeBuildCommand`가 `dist`를 만든다. `pnpm install`만 앞에 둔다(`tauri` CLI가 `node_modules`에 있다).
    - (나) **pnpm은 `package_json_file: app/package.json`으로 고정한다.** `pnpm/action-setup`은 루트 `package.json`의 `packageManager`만 읽는데 이 저장소의 `package.json`은 `app/`에 있다. `setup-node`의 pnpm 캐시도 `cache-dependency-path: app/pnpm-lock.yaml`.
    - (다) **번들은 `push`(master)·`workflow_dispatch`에서만**(`if: github.event_name != 'pull_request'`): `pnpm tauri build --ci --no-sign` 뒤 workspace `target/release/bundle/`(`app/src-tauri/target`이 아니다)을 `upload-artifact` 7일, 없으면 실패. PR은 `--ci --debug --no-bundle`. `createUpdaterArtifacts`·서명 키 환경 변수는 두지 않는다(updater는 Phase 4). `workflow_dispatch`를 트리거에 더했다.
    - (라) **Linux apt는 §14 목록 + `patchelf`**를 clippy 전에 설치한다(clippy도 webkit2gtk에 링크한다). 러너는 `ubuntu-22.04` 그대로.
    - (마) **액션 버전**: 새 액션은 §14대로 `pnpm/action-setup@v6`·`actions/setup-node@v7`(node 24)과 `actions/upload-artifact@v7`(2026-10-05 최신). `actions/checkout`은 `core.yml`·`shell`과 같게 `@v4`로 둔다(한 파일 안에서 갈리지 않게, 올리려면 두 워크플로를 함께).
    - (바) `frontend`는 `ubuntu-22.04` 하나, `tauri`는 3 OS `needs: [shell, frontend]`, `fail-fast: false`. `tauri`의 rust-toolchain은 `clippy`만(fmt는 `shell`이 본다).
    - (사) **MSI는 `bundle.windows.wix.language: "ko-KR"`로 만든다.** 한글 `productName`("VOD 클립 다운로더")은 WiX 기본 en-US(코드 페이지 1252)로 MSI를 만들 때 `light.exe`가 LGHT0311로 실패한다(같은 문제의 공개 사례: 중국어 `productName` → `zh-CN`). 949 코드 페이지인 `ko-KR`로 바꾸고 `tauri-conf.test.ts`가 고정한다. **Linux deb·rpm의 패키지 이름**은 `productName`을 소문자 kebab으로 만든 것이라 한글이 들어가 거부될 수 있다. 확인하지 못해 그대로 두고, master 첫 번들 실행에서 실패하면 `tauri.linux.conf.json`에 ASCII `productName`을 두는 것(창 제목은 `windows[].title`이 따로 정한다)을 가장 작은 고침으로 본다.
    - **확인한 것**: `actionlint` 통과. macOS에서 `pnpm tauri build --ci --debug --no-bundle`(custom-protocol, `dist`를 바이너리에 넣는 경로)이 성공하고 그 바이너리가 시작 로그를 남기며 떴다(아래 표). Linux는 `ubuntu:22.04` 컨테이너(arm64, Docker)에서 위 apt 목록으로 `cargo clippy -p chzzk-app --all-targets --locked -- -D warnings`와 `cargo test -p chzzk-app --locked`(IPC 17개 포함)가 화면·D-Bus 없이 통과했다. 그래서 `xvfb-run`은 두지 않는다. **GitHub에서 3 OS로 돌려 보지는 않았다**(푸시 금지). Windows `tauri` 작업과 Linux `targets: all` 번들(AppImage·deb·rpm, linuxdeploy 내려받기)은 첫 master 실행에서 확인한다.

50. **§15-19 문서 정리.** 1~49는 고치거나 다시 번호를 매기지 않고, 이 절 머리에 "읽는 법"(뒤 항목 우선, 우선순위 §16 > 이 절 > 본문)과 주제별 "지금 기준" 표를 더했다. 본문(§0~§17)은 설계 당시 기록으로 두고 고치지 않는다(§14의 `git diff`·`pnpm build` 선행 같은 어긋남은 표가 35·49로 보낸다). CLAUDE.md는 레이아웃(`crates/shell`·`app/`·`app/src-tauri`·`app.yml`), 앱 실행·빌드 명령, Linux 의존성 메모, app.md 기준 규칙으로 갱신했다.

51. **§15-18~19 리뷰 반영.**
    - (가) **Linux에서는 `productName`을 ASCII로 덮는다.** 49(사)는 deb·rpm 패키지 이름을 첫 master 번들 실패 때 고치기로 했지만 실패하지 않는다. tauri-bundler가 `.deb`를 `ar`·`tar` crate로 직접 만들고 `dpkg-deb`를 부르지 않아, 빌드는 `Package: 치지직-다운로더`로 통과하고 설치(`dpkg -i`)에서야 거부된다(dpkg 패키지 이름은 소문자 ASCII·숫자·`+-.`만). Tauri 설정에 deb·rpm 패키지 이름 항목이 없어 `app/src-tauri/tauri.linux.conf.json`(Tauri CLI가 Linux에서 합치는 플랫폼 설정)에 `productName: "chzzk-downloader"` 하나만 둔다. 창 제목(`windows[].title`)·알림 제목(`sink::NOTIFY_TITLE`)·앱 데이터 폴더(identifier)는 따로 정해지므로 그대로고, Windows·macOS 번들 이름도 그대로다. Linux 메뉴의 `.desktop` `Name`이 `chzzk-downloader`가 되는 것은 받아들인다(한글로 하려면 `bundle.linux.deb.desktopTemplate`를 둔다, 후속). `tauri-conf.test.ts`가 합친 이름의 kebab이 `/^[a-z0-9][a-z0-9+.-]*$/`인지 고정한다. 플랫폼 설정 합치기는 소스로 확인했다(`tauri-utils` 2.10.1 `config/parse.rs`가 Linux 대상에서 `tauri.linux.conf.json`을 JSON merge patch로 합친다. `generate_context!`도 같은 경로라 Linux의 `package_info().name`도 바뀌지만 Rust 코드는 이것을 읽지 않는다). 실제 `.deb` 설치는 첫 master·수동 번들 실행에서 본다.
    - (나) **ROADMAP §15-18을 둘로 나눴다.** 작업을 쓴 것은 끝, "3 OS 녹색 + 번들(Windows MSI ko-KR, Linux deb·rpm·AppImage)"은 GitHub에서 한 번 돌 때까지 열어 둔다(`workflow_dispatch`로 머지 전에 돌릴 수 있다).
    - (다) **데이터 폴더 잠금(`<app_data_dir>/app.lock`).** macOS의 `tauri-plugin-single-instance` 2.5.2는 소켓 확인(`NotFound`)과 생성 사이에 경합이 있어, 거의 동시에(debug 빌드에서 약 2초 안) 뜬 두 실행이 둘 다 첫 실행이 되고(뒤의 것이 앞의 소켓을 지운다) 각자 매니저로 같은 `jobs.json`을 덮어써 한쪽 작업이 사라졌다(리뷰어 실측: 두 "앱 시작" 로그 3ms 차, 둘 다 살아 있음). setup이 `App::open` 전에 `acquire_instance_lock`으로 `File::try_lock`(코어 `.part`와 같은 방식)을 쥐고 프로세스 끝까지 `manage`해 둔다. 이미 잡혀 있으면 main 창을 숨기고 경고 로그를 남긴 뒤 `exit(0)`한다(시작 실패 창은 띄우지 않는다. 다른 실행이 멀쩡히 돈다). 잠금 파일을 열지 못하면 잠금 없이 계속한다(폴더 문제는 `App::open`이 시작 실패 창으로 알린다). 그래서 §6.1 "중복 방지 세 겹"의 (2)는 single-instance(창 포커스 넘기기) + `app.lock`(상태 단일 소유)이다. 남는 것: 경합에서 진 쪽이 살아 있는 소켓의 주인이었다면 이긴 쪽은 소켓이 없어, 이후 명령줄 실행(`open -n` 등)은 포커스를 넘기지 못하고 잠금에 막혀 조용히 끝난다. 데이터는 안전하고, Finder·Dock 실행은 macOS가 이미 떠 있는 앱을 앞으로 가져오므로 받아들인다. `lib.rs` 단위 테스트가 두 번째 잠금이 `HeldElsewhere`이고 놓으면 다시 잡히는지 고정한다.
    - (라) **실제 실행(2026-10-05 macOS).** `pnpm tauri build --ci --debug --no-bundle` 성공. 다른 세션이 띄워 둔 debug 앱(부모가 끝난 고아 프로세스)이 돌고 있어 기본 identifier 바이너리는 single-instance로 그 창에 포커스를 넘기고 시작 로그 없이 끝났다(순차 실행 넘기기 확인). 그 프로세스는 건드리지 않고 `--config '{"identifier":"io.github.chnu-kim.chzzk-downloader.smoke"}'`로 소켓·데이터·로그 폴더가 따로인 사본을 만들어 봤다. (1) 혼자 실행: 떠 있고, 시작 로그(기본 폴더 `~/Movies/치지직`)와 데이터 폴더의 `app.lock`·`jobs.json`이 생겼다. (2) 한 줄에서 두 개 실행: 시작 로그 두 줄(10ms 차)로 **둘 다 single-instance를 지났고**(경합 재현), 뒤의 것이 `다른 실행이 데이터 폴더를 쓰는 중이라 이 실행을 끝냄`을 남기고 끝나 하나만 남았다. 확인 뒤 기본 identifier로 다시 빌드했다.

52. **Phase 2 최종 리뷰(macOS 실행): Cmd+Q·메뉴 Quit이 D1을 지나쳤다.** 37의 "macOS Cmd+Q·Dock 종료는 `ExitRequested { code: None }`로 온다"는 틀렸다. Tauri 기본 macOS 메뉴(`Menu::default`)의 Quit(=Cmd+Q)은 muda `PredefinedMenuItem::quit`이고 macOS에서는 `NSApp terminate:` 셀렉터다. tao 0.37.1의 앱 델리게이트는 `applicationShouldTerminate:`를 두지 않고 `applicationWillTerminate:`에서 `AppState::exit()` → `LoopDestroyed` → `RunEvent::Exit`만 보내므로(소스 확인), 받는 중에 메뉴 Quit을 누르면 D1 없이 프로세스가 끝나고 `manager.quit`이 돌지 않아 작업이 `running`으로 남았다(실측: `jobs.json`에 `running`, 다음 실행의 reconcile이 `interrupted`로 바꿈. `RunEvent::Exit`의 flush는 돌아 데이터는 안전했다). 고침: macOS에서만 `Builder::menu`로 기본 메뉴와 같은 구성(앱·File·Edit·View·Window)을 만들되 Quit을 보통 `MenuItem`(id `quit`, "Quit {앱 이름}", `CmdOrCtrl+Q`)으로 두고 `on_menu_event`에서 `request_quit`(= `guard_close` → 막히지 않으면 `app.exit(0)`)을 부른다. Edit 메뉴의 predefined 항목은 WKWebView의 붙여넣기·전체 선택이 responder chain으로 받으므로 그대로 둔다. **남는 것**: Dock의 "종료", AppleScript `quit`, 로그아웃·시스템 종료는 여전히 `terminate:`라 가드를 지나친다(데이터는 flush + reconcile로 안전, D1만 없다). 막으려면 tao 델리게이트 클래스에 objc 런타임으로 `applicationShouldTerminate:`를 덧붙여야 해 후속으로 둔다. 테스트: IPC `quit_menu_is_guarded_while_a_job_runs`(받는 중이면 `close-requested` 한 번·끝내지 않음, `quit` 중이면 조용히 막음). 실제 메뉴 Quit → D1 → [닫기] → `interrupted` 저장 → 종료 → 재시작 B1 → 이어받기 완료까지 GUI로 확인했다(아래 표).

53. **PR #14 Codex 리뷰: 번호 붙인 새 이름이 그사이 생긴 파일을 덮어쓸 수 있었다.** §6.4 표는 번호·덮어쓰기 모두 `on_existing = overwrite`였고, 코어 `finalize`는 정책과 상관없이 덮어썼다(core.md 구현 중 변경 27). 그래서 `check_output`이 빈 이름 `이름 (2)`를 준 뒤 다운로드가 끝나기 전(몇 분~몇 시간)에 다른 프로그램이나 다른 실행이 같은 이름을 만들면 마무리 rename이 그 파일을 지웠다. 고친 것:
    - (가) **프런트**: `buildEnqueueRequest`는 완성 파일이 있고 사용자가 덮어쓰기를 직접 고른 때만 `overwrite`, 그 밖(번호 붙인 새 이름·충돌 없음·`.part`만 있음)은 `skip`을 보낸다.
    - (나) **코어 `finalize(policy)`**: `Skip`이면 덮어쓰지 않는 rename(`fsutil::rename_noclobber_with_retry`)을 쓴다. 시작 전 `exists()` 검사만으로는 받는 동안 생긴 파일을 막지 못하기 때문이다. 대상이 있으면 옮기지 않고 `Finalized::TargetExists` → `DownloadOutcome::Skipped`이고, 받은 `.part`와 sidecar는 남는다(core.md 구현 중 변경 55).
    - (다) **셸**: `Skipped`로 끝나면 `partial_bytes`를 채운다(reconcile도 `skipped`를 본다). 받은 `.part`가 남은 `skipped`는 "완료 지우기"·`MAX_FINISHED` 정리가 레코드만 지우지 않는다(`Job::clearable`, 지우면 수 GB `.part`가 주인 없이 남는다). `remove`는 `failed`와 같은 규칙으로 `.part`도 지운다.
    - (라) **알림**: 새 대화 상자 없이 기존 흐름을 쓴다. 작업 줄은 새 문구 `job.skippedMeanwhile`("받는 동안 같은 이름의 파일이 생겨 저장하지 않았어요")이고 [파일 열기][덮어쓰고 받기]는 그대로다. "목록에서 지우기"는 다 받은 `.part`까지 지우므로 실패 항목과 같이 받은 크기가 512 MiB를 넘으면 D2로 묻는다(`receivedBytes`가 `skipped`의 `partialBytes`를 센다). "덮어쓰고 받기"(`resume` → `overwrite`)는 남은 `.part`를 이어받아(점진 다운로드는 `416, offset == total`, HLS는 `next_index == n`) 바로 마무리한다.
    - 테스트: 코어 `tests/progressive.rs` `skip_does_not_clobber_file_created_while_downloading`(실제 엔진: 받는 중 진행률 콜백에서 같은 이름의 파일을 만들면 `Skipped` + `.part` 보존, 같은 요청을 `Overwrite`로 다시 부르면 416으로 `resumed_from == total` 완료), `finalize_skip_does_not_clobber_file_created_meanwhile`·`finalize_skip_moves_when_free`·`rename_noclobber_real_file`·`rename_noclobber_missing_source_is_io`, 셸 `skipped_with_partial_is_kept_and_removable`·`skipped_without_partial_clears`, 프런트 `receive.test.ts`(번호·충돌 없음 → `skip`, 덮어쓰기 → `overwrite`)·`jobs.test.ts`·`stores/jobs.test.ts`.
54. **PR #14 Codex 리뷰: `..` 별칭으로 중복 경로 검사를 지나칠 수 있었다.** 31(가)의 `output_key`는 구성 요소로 다시 조립해 `.`·구분자 차이는 없애지만 `..`는 풀지 않아, `/tmp/videos/a.mp4`와 `/tmp/videos/../videos/a.mp4`가 서로 다른 열쇠가 되어 같은 파일에 두 작업이 붙을 수 있었다(`.part` 잠금이 두 번째 작업을 `fileLocked`로 막지만 마무리 rename·`discard_partial` 경합은 31(가)가 막으려던 그것이다). `..`를 글자로 풀면 심볼릭 링크를 지날 때 실제 위치와 달라지므로 **입력에서 거부한다**: `manager::check_folder_segments`가 원래 글자를 구분자(Windows는 `/`·`\` 둘 다)로 나눠 `.`이나 `..` 구성 요소가 있으면 `invalidInput`이다(`Path::components()`는 중간의 `.`를 말없이 버려 쓰지 않는다). `resolve_folder`(`check_output`·`enqueue`, 요청 폴더와 설정에서 온 기본 폴더 모두)와 `update_settings`·`import_legacy`의 `absolute_dir`이 부른다. 절대 경로 요구는 전과 같다. `resume`은 검사를 지난 `enqueue`가 저장한 `rec.output`을 같은 `output_key`로 비교하므로 세 곳의 열쇠가 같다. 31(가)의 "`/x/./d/a.mp4`와 `/x/d/a.mp4`를 같은 열쇠로" 보던 것은 이제 `.` 쪽이 거부된다(`duplicate_output_normalizes_path_spelling`에서 `.` 경우를 `dot_segments_in_folder_are_rejected`로 옮겼다). Windows 드라이브 글자·경로 대소문자와 구분자 차이는 31(가)대로 같은 열쇠다(`windows_path_variants_are_keyed_consistently`, `#[cfg(windows)]`라 이 Mac에서는 돌리지 못했고 CI에서 본다). **하지 않은 것**: 심볼릭 링크·하드 링크 별칭(macOS `/tmp` 대 `/private/tmp`, Windows `\\?\` 접두사·8.3 짧은 이름), Windows가 구성 요소 끝의 `.`·공백을 떼는 것(`C:\Videos.\a.mp4`와 `C:\Videos\a.mp4`)은 같은 파일로 보지 않는다. 폴더 선택기와 OS 기본 폴더가 주는 경로는 이런 별칭을 섞지 않고, 두 작업이 정말 같은 파일에 붙으면 `.part` 잠금이 뒤 작업을 `fileLocked`로 멈춘다. 테스트: `dot_segments_in_folder_are_rejected`(`..`·`.`·끝 `..`, 설정 기본 폴더, 이름 일부인 `..videos`는 허용), `services.rs` `defaults_and_patch_rules`(설정 폴더 `/tmp/videos/../videos`·`/tmp/videos/./x`·`/tmp/videos/..`).

55. **CI를 `ci.yml` 하나로 옮김(Phase 4 G1, `docs/design/cicd.md`).** §14와 35·49의 `core.yml`·`app.yml`(그리고 `public-scan.yml`)을 지우고 경로 필터 없는 `.github/workflows/ci.yml`로 합쳤다. 작업은 `changes` → `lint`·`scripts (windows)`·`supply`·`rust`(3 OS, `-p chzzk-core -p chzzk-shell`)·`frontend`·`tauri`(3 OS, `-p chzzk-app` clippy·test + `pnpm tauri build --ci --debug --no-bundle`) → 집계 `ci-ok`이고, 모든 `run:`은 `node scripts/ci/run.mjs <gate>`다. 달라진 점: (가) `tauri`는 `shell`·`frontend`를 기다리지 않고 바로 돈다(gate 안에서 `pnpm install`, `dist`는 `beforeBuildCommand`가 만든다). (나) 러너는 `ubuntu-24.04`다(22.04는 deprecated). 산출물의 glibc 하한은 G3의 번들 작업이 `ubuntu:22.04` 컨테이너와 `glibc-floor` gate로 지킨다. (다) master push의 서명 없는 번들 업로드(49)는 G3의 `bundle`·`smoke-install`이 대신할 때까지 없다. (라) Linux apt 목록에서 `curl wget file patchelf`를 뺐다(번들 없음, `--no-install-recommends`). 명령과 이유는 cicd.md "구현 중 변경"에 있다.

56. **기동 스모크 `--smoke`와 command `frontend_ready`(Phase 4 G3, `docs/design/cicd.md` §6).** CI가 실제 바이너리·webview를 띄워 프런트가 `dist`를 읽고 CSP를 지나 IPC에 닿는지 본다. (가) **command `frontend_ready`**(23번째)를 `command_names.rs`·`commands.rs`·`generate_handler!`·`capabilities/default.json`(`allow-frontend-ready`)·`api.ts`(`frontendReady`)에 더했다. 프런트 `main.ts`가 mount 직후 `lib/ready.ts`의 `signalReady()`로 한 번 부른다(몇 번 불려도 한 번, 실패는 삼킨다). 보통 실행에서 Rust는 아무것도 하지 않는다(`SmokeState`가 없다). (나) **`--smoke`**(`src/smoke.rs`): 명령행에 정확히 `--smoke`가 있으면 single-instance 플러그인을 붙이지 않고(이미 떠 있는 앱에 포커스만 주고 끝나면 아무것도 증명하지 못한다), 설정·데이터·로그를 `CHZZK_SMOKE_DIR`(없으면 `<temp>/chzzk-smoke-<pid>`) 아래 `config`·`data`·`logs`로 바꾸고, OS 비디오·다운로드 폴더와 실행 파일 옆 옛 설정(legacy)을 보지 않는다. `frontend_ready`가 오면 `CHZZK_SMOKE_OUT`에 `{"version":"…","ready":true}` 한 줄을 쓰고 `exit(0)`, 쓰지 못하면 `exit(3)`. 60초 안에 오지 않으면 감시 스레드가 `ready:false`를 쓰고 `exit(2)`(시작 실패 창이 떠 멈춘 경우도 여기서 끝난다). 네트워크는 쓰지 않는다. 테스트: `smoke.rs`(인자 판정, 폴더, 마커 JSON, 시간 초과·한 번만 신호), `src/ready.test.ts`(main.ts를 실으면 한 번, 여러 번 불러도 한 번, `#app`이 없으면 0번), `api.test.ts` 표. 실측(macOS, debug 빌드): `CHZZK_SMOKE_OUT=… chzzk-app --smoke` → 약 2초에 exit 0, 마커 `{"version":"0.1.0","ready":true}`, 임시 폴더에 `data`·`logs`만 생김.

57. **e2e를 한다(Phase 4 G4, §13 표 마지막 행을 바꾼다, `docs/design/cicd.md` §6·구현 중 변경 36~).** §13의 "e2e는 v1에서 하지 않는다(tauri-driver가 macOS를 지원하지 않는다)"는 macOS만의 한계였다. 두 층으로 한다. (가) **웹 E2E**(`app/e2e/`, PR마다): 실제 프로덕션 `dist`를 `vite preview`로 띄우고 가짜 Rust 백엔드(`app/e2e/mock/backend.ts`, `@tauri-apps/api/mocks`의 `mockIPC`)를 앱보다 먼저 싣는다. 23개 command를 모두 받고 `subscribe_jobs` Channel에는 실제 IPC와 같은 `{index, message}`로 이벤트를 보낸다. 시간을 쓰지 않는다: 진행·완료·실패는 테스트가 `window.__e2e`로 하나씩 일으킨다. 흐름은 URL → 카드 → 화질 고르기 → `enqueue` 인자 전체 → 진행 → 일시정지·이어받기 → 완료 알림 → 완료 지우기, 받는 중 취소(D2), copy deck의 오류 카드 전부(28개 코드 × 불러오기·목록 항목), 설정(즉시 저장 패치 세 개·쿠키 저장 뒤 비움), 닫기 가드(D1)이고, 화면마다 `axe-core` 위반 0과 `pageerror`·`console.error` 0을 본다. (나) **네이티브 E2E**(`scripts/ci/e2e-native.mjs`, master·nightly Linux, weekly Windows): cargo feature `e2e`(`app/src-tauri/src/e2e.rs`)로 만든 debug 앱이 `CHZZK_E2E_API_BASE`(루프백 http만)·`CHZZK_E2E_DIR`(절대 경로, 설정·데이터·로그·기본 저장 폴더 `data/downloads`)이 둘 다 있을 때만 로컬 fixture 서버(`testdata/hls/`)에 붙는다. 하나만 있으면 시작하지 않는다. single-instance와 옛 설정 찾기를 끈다(스모크와 같다). tauri-driver로 받기 흐름 하나를 끝까지 돌리고 결과 파일의 sha256이 init‖seg0‖seg1과 같은지 본다. 릴리스 빌드에는 이 코드가 없다(`release-hygiene`, 그 씨앗 `hygiene-seed`). macOS는 여전히 수동 체크리스트(아래 표)와 `--smoke`(56)뿐이다.

58. **axe가 찾은 대비 문제 둘(57의 웹 E2E 첫 실행).** (가) 입력줄 아래 예시 글자(`RecentList` `.hint`, `url.hintExample`)가 `--fg-faint`(3:1, "본문에 쓰지 않음" 토큰)였다 → `--fg-muted`(4.5:1). (나) `SettingsView`의 `.settings :global(.label)`이 `Button`의 `<span class="label">`에도 걸려 쿠키 [저장](강조 버튼)의 글자가 흰색이 아니라 본문색(#1c262e, 청록 바탕에서 대비 2.77)이었다 → `.settings :global(.label:not(.btn > .label))`. 둘 다 vitest(jsdom)는 계산된 색을 보지 않아 잡지 못했다. 재발 검사: `app/e2e/flow.spec.ts`('빈 홈')·`settings.spec.ts`('쿠키 섹션')의 axe.

59. **Phase 3 앱 설계는 `docs/design/worker.md` §11이 기준이다(§12 "Phase 3 자리"와 §8.9를 대체한다. 설계만이고 구현은 Phase 3b A1~A5).** §12와 다른 점: (가) **기능 플래그는 cargo feature `auth`가 아니라 빌드 env `CHZZK_WORKER_BASE`의 유무**다(`features.auth = 주소가 있음`). `build.rs`가 읽어 `cargo:rustc-env`로 넘기고(`cargo:rerun-if-env-changed=CHZZK_WORKER_BASE`도 찍는다 — 값이 바뀌면 다시 빌드되게), 릴리스 프로필에서 값이 없거나 `https://`가 아니거나 경로·쿼리가 있으면 **컴파일 실패**(조용히 `auth=false`인 릴리스가 나가지 않게). debug는 없으면 `false`, 있으면 https 또는 루프백 http. `--features e2e`만 런타임 env `CHZZK_E2E_WORKER_BASE`(루프백 http)로 덮고 코드는 `e2e.rs`에만. PR·리허설 릴리스 빌드는 `https://worker.example.invalid`를 받고 태그 모드만 `DIST_BASE_URL`과 일치를 검사한다(cicd.md 82). (나) **토큰은 둘**: access `cda_…`(24h, Bearer)와 refresh `cdr_…`(30일 슬라이딩 rotation + 세션 절대 상한 60일, 사용자 결정 2026-10-06. POST 본문). §12의 `token: Secret`·`expires_at` 하나가 아니다. 갱신은 `tokio::sync::Mutex`로 single-flight, 새 쌍을 `session.json`에 원자적으로 쓴 뒤 상태를 바꾼다. 응답 유실은 같은 refresh로 1회 재시도(Worker가 60초 안 후계 미사용이면 재발급). `session.json`에 `origin` 필드를 두고 현재 빌드의 Worker 출처와 다르면 무시한다. (다) **`AuthState`에 `Checking`**을 더하고 `AuthStatusDto`에 `reason: Option<AuthReason>`(LoginTimeout·SessionExpired·Revoked·RemovedFromAllowlist·ReuseDetected·GraceExpired·Network·Server·LoginLost)·`pending: Option<PendingDto{user_code, expires_at}>`·`offline: Option<OfflineDto{since, grace_until}>`·`verified_at`을 더한다. 유예 중도 `signedIn`이고 오프라인은 필드로. bindings 재생성. (라) **3일 유예**: 마지막 성공 갱신 `verifiedAt` + 72h 안(단 `session.json`의 `refreshExpiresAt` = 60일 상한을 넘지 않는다)이고 실패가 네트워크 계열(연결·DNS·TLS·시간 초과·5xx·429·Worker 형식 `{code}`가 아닌 응답)일 때만 저장 세션으로 사용. 형식 있는 401·403은 즉시 차단. 유예 밖에서도 파일은 지우지 않아 [다시 연결]이 로그인 없이 복구한다. 시작은 유예 안이면 바로 메인(낙관), 밖이면 `checking`(최대 10초). 재확인은 `verifiedAt + 24h`, 10분마다 벽시계·창 포커스·절전 복귀에도. 판정은 순수 함수 `classify_verify` 표 하나. (마) **pending은 10분**(서버 `expiresAt`, §8.9 그림의 "약 5분"을 바꾼다). 확인 코드(`userCode`)를 앱 화면과 브라우저 확인 페이지에 함께 보여 공격자가 시작한 로그인 URL을 눈에 보이게 한다. `auth_copy_login_url`(URL에는 handle뿐)을 더한다. (바) **§12 "세션 만료: 새 resolve가 401이면"은 성립하지 않는다**(코어는 앱 세션을 쓰지 않는다). 세션 판정은 Worker 갱신 결과로만 한다. 진행 중·대기 중 다운로드는 어떤 전이에서도 계속되고, `resume_job`·재시작 후 자동 이어받기만 `signedIn`(같은 채널)을 요구한다(보류 시 B1 문구 "로그인하면 이어받을 수 있어요"). (사) **업데이트**(§12 "Phase 4에서 설정에만"을 바꾼다): 시작 후 첫 성공 갱신 직후 한 번 자동 `update_check` → 배너 B4, 설치는 사용자. endpoint는 `tauri.conf.json`에 커밋하지 않고 런타임 `updater_builder().endpoints([base + "/update/{{current_version}}"]).header("Authorization", …)`로 넣는다(헤더는 확인·다운로드 요청 둘 다에 붙는다). `check()`는 401과 네트워크를 구분하지 못하므로 세션 판정이 유효할 때만 부르고, `Update.download_url`의 출처가 Worker 출처와 다르면 받지 않는다(`update.untrusted`). 설치 전에 받는 중 작업이 있으면 D1식 확인 뒤 `quit` 경로로 일시정지·`jobs.json` flush. (아) **OwnershipGate는 G-ID 게이트(worker.md §15)가 녹색일 때만 켠다**(별 커밋). 판정 채널 ID는 토큰 묶음의 `channelId`(Worker가 본인 판정용 값을 채운다) 하나다. (자) 새 command: `auth_login`·`auth_reopen`·`auth_copy_login_url`·`auth_cancel`·`auth_retry`·`auth_logout`·`update_check`·`update_install`, 이벤트 `auth-changed`·`update-available`·`update-progress`. copy deck 추가 키는 worker.md §11.7. CSP의 `connect-src`는 그대로(Worker 호출은 전부 Rust).

60. **Phase 3b A2(worker.md 구현 중 변경 54~61).** 59 (가)의 `features.auth`는 로그인 서비스가 있는지이고 릴리스는 늘 켜져 있다(59, 설치 스모크가 확인). 셸 command 층 게이트가 생겼다: 로그인 전에는 허용 목록(`app_info`·`auth_*`·`frontend_ready`·`quit`·`list_jobs`·`subscribe_jobs`) 밖 command가 `notLoggedIn`이다. A3 화면은 (1) `onAuthChanged`를 먼저 듣고 `authStatus()`를 부르고 (2) `features.auth`이고 `signedIn`이 아니면 로그인 화면만 그리며 (3) `get_settings` 등 게이트 뒤 command는 `signedIn`이 된 뒤에 부른다(`subscribe_jobs`는 그 전에도 된다). `notLoggedIn` 오류 문구(`errors.ts`의 "내 채널의 영상만…")는 로그인 전 거부와 맞지 않으므로 A3에서 나눈다. 시각 DTO는 유닉스 초다.

61. Phase 3b A3(worker.md 구현 중 변경 62~66). §8.9 S3 그림·§9 `auth.*` 문구·§12 AccountSlot·B3를 바꾼다. 화면은 `LoginView`(뷰가 아니라 App의 게이트 분기, `View`에서 `'login'`을 지웠다), 헤더 `AccountSlot`(채널 이름 + 오프라인 배지 `Badge tone=warning` + 계정 메뉴 [다시 연결]·[로그아웃], 로그아웃 확인 대화상자 기본 [취소]), 표시 전용 `UpdateBanner`(A4가 배선). copy deck의 `auth.retry`는 `auth.relogin`(다시 로그인)으로 이름을 바꿨다(command `auth_retry` = [다시 연결]과 헷갈리지 않게). `banner.sessionExpired`(B3)는 지웠다. `errors.ts`의 `notLoggedIn`은 '로그인이 필요해요 / 치지직 계정으로 로그인한 뒤 다시 시도해 주세요.'로 나눴다(60). 설정 화면 로드는 로그인 상태가 열릴 때마다 한다(`get_settings`가 게이트 뒤).

62. Phase 3b A4(worker.md 구현 중 변경 67~78). 59 (사)의 업데이트를 배선한다. 배너 B4: `UpdateBanner`를 `AppBanners`의 B1 뒤에 두고 하나만 보인다. 받는 중·설치 중에는 진행 문구가 나오고 닫을 수 없으며 B2·B1보다 앞선다(73). 확인 대화상자: `UpdateDialog`는 `dialog.update.*`이고 기본은 [나중에]다. 설정 > 정보: [업데이트 확인]은 로그인했을 때만 있고 결과는 `settings.about.*` 한 줄이다(`settings.about.checking` 새 키). 프런트 `update` store는 `update-available`·`update-progress`를 듣고, 잠금이 풀릴 때 `update_available`로 캐시를 읽는다. [나중에]는 이 실행 동안 그 버전만 숨긴다. 로그인 화면은 `canReconnect`이면 [다시 연결]을 붙인다. 배너 노드 유지·`aria-disabled`·퍼센트 `aria-hidden`·대화상자 문구는 worker.md 77다. `Button`은 `aria-disabled='true'`에도 비활성 색을 쓴다.

63. Phase 3b A5(worker.md 구현 중 변경 82~85). §12 "본인 영상 검사"를 켰다. 판정 채널은 로그인 묶음의 channelId다. 캐시는 채널 ID를 들고 판정은 enqueue 때 한다. 셸은 웹뷰의 `channelId`를 믿지 않는다. `JobDto.channelId`를 더했다. 목록 항목에는 막힌 작업 안내(`job.otherChannel`·`job.ownerUnknown`)가 붙고 이어받기 계열 버튼이 빠진다. B1은 이어받을 수 있는 작업만 센다. `OwnershipNotice`는 로그인한 채널 이름을 보인다. §12 "Phase 2의 게이트는 항상 허용"은 로그인을 쓰지 않는 빌드에만 남는다. 실패이면서 막힌 항목은 오류 제목만 남기고 본문·자세히("다시 시도해 주세요" 같은 안내)를 숨긴다: 누를 버튼이 없기 때문이다. 막힌 이유 문장은 항목의 `aria-describedby`로 묶어 항목에 포커스하면 함께 읽힌다.

64. Phase 3b A5 리뷰(worker.md 구현 중 변경 86). `resume_job`은 async이고 다시 줄 세울 작업의 컨텐츠를 `OwnershipGate::admit`으로 다시 판정해 통과한 채널 ID로 기록을 고친다. §12의 "`JobRecord.channel_id`로 `resume_job`… 다시 비교"는 자동 이어받기에만 남는다. 63의 막힌 작업 안내에서 `job.ownerUnknown`을 지웠다: 채널 ID가 없는 작업은 막지 않고 이어받기 버튼을 보인다(셸이 판정한다). `enqueue`는 `url`과 `content`가 같은 영상이어야 한다(아니면 `invalidInput`).

65. 앱 로그인 루프백 전환(worker.md 구현 중 변경 88, 사용자 결정 2026-10-09). §8.9·59·61의 로그인 화면에서 확인 코드를 없애고 폴링 수령을 루프백 수령으로 바꾼다. 계약 원천은 worker.md 88 (마)(바)다. 이 항목은 요약이고, 어긋나면 worker.md 88이 이긴다. 요지: (가) 셸 `crates/shell/src/auth/loopback.rs`가 로그인마다 `127.0.0.1:0`에 1회용 수신기를 연다(Tauri 비의존, tokio `net`·`io-util`은 이미 의존 그래프에 있어 새 크레이트 없음). OS가 준 포트가 1024 미만이거나 Fetch 표준 bad port면 다시 바인딩하고 5번 안에 못 얻으면 `Error{Receiver}`. 고정 경로 `GET /chzzk-downloader/login?grant=…&state=…`만, `Host` 검사, state(loginVerifier에서 계산, worker.md 88 (나))가 상수 시간 비교로 다르면 400이고 서비스에 넘기지 않음, `/favicon.ico` 등 다른 경로는 grant를 소비하지 않는 404, `Referer`는 로그에 남기지 않음, 서비스 줄은 용량 1(처리 중 요청·같은 grant 새로고침은 바로 일반 페이지), 결과 페이지는 셸 Rust 상수 문구(웹뷰 copy deck 밖)이고 외부 리소스·스크립트가 없으며 `data:` 아이콘을 둔다. 수신기는 `GrantSource::bind(expected_state) -> (port, GrantRx, CloseHandle)` seam으로 주입한다. (나) `AuthService`는 `run_login_poll` 대신 `run_login_wait`로 grant를 받아 `/auth/redeem`한다. 서비스에 오는 grant는 state를 통과한 이 로그인의 유일한 grant이므로 **수령 404는 바로 `Error{LoginLost}`**(앞선 일시 오류 여부와 무관), 그 밖 Worker 4xx·200 계약 위반은 바로 `Error{Server}`. 일시 오류는 같은 grant를 수령 기한 min(받은 시각 + 100초, 로그인 기한)까지 다시 시도하고, 그래도 안 되면 로그인 기한을 기다리지 않고 바로 `Error{Network|Server}`. 기한은 벽시계(`Clock`)로 보고 `select!`에 최대 5초 틱을 둔다(절전 중 tokio 시계가 멈출 수 있다). 수신기를 못 열면 `Error{Receiver}`. `auth_login`은 대기 태스크를 먼저 띄운 뒤 opener를 부른다(grant가 소비자보다 먼저 닿는 경쟁을 없앤다). (다) DTO: `PendingDto`에서 `userCode`를 빼고 `AuthReason`에 `receiver`를 더한다(`UPDATE_BINDINGS=1`). command 일곱·이벤트·AuthGate 허용 목록은 그대로. (라) LoginView pending은 코드 없이 제목·남은 시간·[브라우저 다시 열기]·[로그인 주소 복사](+"이 컴퓨터의 브라우저에서" 안내)·[취소]. pending 90초 뒤에는 `auth.pending.stuck`("브라우저에 연결할 수 없다는 오류가 보이면 다시 로그인해 주세요.") + [다시 로그인]을 더 보인다(`loginScreen` pending의 `stuck`, 남은 시간 ≤ 510초). copy deck: `auth.pending.code`·`auth.pending.codeLabel` 지움, `auth.pending.body` 바꿈, `auth.pending.sameDevice`·`auth.pending.stuck`·`auth.receiver.title`·`.body` 새로. 확인 페이지 경고("로그인 뒤 주소창에 나오는 주소는 다른 사람에게 보내지 마세요" 포함)는 Worker `copy.ts`의 몫이다(worker.md 88 (가)). 가짜 백엔드 `app/e2e/mock/backend.ts`·`login.spec.ts`·`auth.test.ts`를 함께 고친다. (마) 네이티브 E2E는 `e2e.rs`의 `E2eAuthIo::open_url`이 브라우저 대신 스텁의 303을 따라 수신기에 GET한다(`--features e2e` 코드는 `e2e.rs`에만). 이 변경은 앱 변경과 같은 PR(worker.md 88 (차) L2)에 들어간다.

66. 루프백 L2 앱 구현(worker.md 구현 중 변경 92). (가) `AuthReason`은 10개(`receiver` 추가), `PendingDto`는 `expiresAt`만이다. (나) `loginScreen(status, nowMs)`가 pending의 `stuck`(남은 시간 ≤ 510초)을 정하고 `LoginView`가 1초마다 다시 계산한다. stuck의 [다시 로그인]은 `auth.restartLogin()`(취소 → 로그인, worker.md 92 (사))이다. (다) `error`·`receiver` 화면은 `auth.receiver.*` + [다시 로그인]이고 `otherAccount`는 없다. (라) 수신기 결과 페이지 문구는 셸 Rust 상수(`ReceiverPage`)이고 copy deck 밖이다. (마) `auth_login`은 `run_login_wait`를 먼저 spawn한 뒤 opener를 부른다.

67. **시각·문구 규칙은 `docs/design/system/`이 대체한다(디자인 시스템 「무색」, 2026-10-10).** §8(화면)·§9(문구)·§10(컴포넌트)의 색·글자·간격·컴포넌트 모양·문구 형식과 `docs/design/ui-visual.md` 전체가 그 폴더로 옮겨 갔고 `ui-visual.md`는 대체 표만 담은 호환 스텁으로 남기고 (b)·(c)에서 지운다(옛 내용은 git 이력, 커밋 `3b9ea8d` 이전). 흐름 규칙(§8.10)·상태 머신·DTO·command는 그대로다. 충돌하면 system/이 이긴다(system/README.md §3). 코드 주석의 `ui-visual §n` 인용은 적용 단계 (b)·(c)에서 바꾼다. 이 결정으로 바뀌는 본문 항목: (가) §8.2 불러오기 스켈레톤 카드 → [불러오기] `loading` + 한 줄(patterns.md §17-2). (나) §8 D2 "512 MiB 미만이면 확인 없이 취소" → `.part`가 있으면 크기와 무관하게 확인(patterns.md §4·§17-14). (다) §8.9 확인 코드 화면 → 루프백(patterns.md §13). (라) §9 오류 문구 표 전체 → content.md §15.2(용어집 D42~D51, 해요체·"~해 주세요"·조사 재구성·마침표 역할 규칙). (마) 52행 "작업 표시줄 진행률은 없다" → D29 켬(platform.md §8). (바) 37·47의 OS 알림 제목 = 앱 이름·본문 형식 → D38(content.md §14, 제목 "다운로드를 마쳤어요", 본문 영상 제목 40자소). (사) §16 답변 3의 마지막 폴백 `{data}/downloads` → 홈 아래 `치지직`(platform.md §16.1). (아) §10 단축키 표의 모든 `keydown`은 `isImeKey` 전제(platform.md §17.1). (자) 37·44(나) 클립보드 제안에 macOS `accessBehavior == alwaysAllow` 조건(D56). (차) 완료 행 버튼 [파일 열기][폴더 열기] → [열기] [Finder에서 보기]/[폴더에서 보기](D39). 적용은 system/governance.md §10의 stacked PR (a)~(f).

68. **디자인 시스템 적용 단계 (a): 토큰 원천·생성기·gate 넷(2026-10-10, `docs/design/system/governance.md` §10 (a)).** 구현에서 명세가 틀렸거나 모호해 고른 것은 해당 문서의 "구현 중 변경"에 번호를 붙여 적었다. 이 항목은 색인이다. (가) 토큰: `design/tokens/*.tokens.json` 열 개가 원천이고 `app/src/styles/tokens.css`·`ui.css`·`worker/src/http/site-css.generated.ts`는 `scripts/design/tokens.mjs`의 생성물이다(손으로 고치지 않는다, `design-tokens` DT1). sys → sys 별칭 허용, `--ref-black-a8` 추가, ref 이름 규칙, `--space-N` 번호 이름의 값 보존 치환(`--space-12` 48 → 40 한 곳), legacy `--fg-faint` → `var(--fg-muted)`, 생성물 절 표지, §14 상수의 코드 자리(`app/src/lib/timing.ts`, `crates/shell/src/consts.rs`)는 `system/foundations.md` §12-20~27. 이 단계에서 앱 화면은 바뀌지 않는다(옛 이름은 `tokens.css` 끝의 `/* [legacy] */` 별칭 블록, (c)에서 제거, `ui.css` 생성물은 앱이 import하지 않는다). `app/src/styles/tokens.test.ts`(66개)는 지웠고 같은 검사는 `design-tokens`(DT8·DT10~DT12)가 한다(`tests.vitest` 491 → 425, `RATCHET_LOG.md`). `auth.ts`의 `PENDING_STUCK_REMAINING_SECS`는 `timing.ts`로 옮기고 같은 이름으로 다시 export한다. (나) gate: `design-tokens`·`design-lint`·`design-copy`·`design-icons` 넷을 `gates.mjs`·ci.yml `lint`·훅에 등록했다. 허용 목록 `scripts/design/allow.json`(497개) 하나를 넷이 규칙 접두로 나눠 쓰고 `design.allow_entries`(첫 기준 497, 늘면 실패)로 조인다. selftest 씨앗은 아홉 줄이다. 세부는 `system/governance.md` §12 1~11. (다) `design/ui.css`·`design/copy/terms.json`의 선택은 `system/components.md` §7, `system/content.md` §19. (라) Worker 생성 CSS 모듈의 검사 방식은 `worker.md` 구현 중 변경 95. (마) `design-shots`는 (a)가 아니라 (b)에서 `design-gallery`와 함께 만든다(governance §12-12, §10 「단계 공통」의 D14 시작일은 (b) 머지 뒤로 바뀐다). (바) (b)·(c)·(d)·(e)로 넘긴 문제(등장·퇴장 전환, `app.css` 전역 규칙, 문구 키 불일치, `site.css` 링크 색)는 governance §12 「다음 단계로 넘기는 문제」.

69. **디자인 시스템 적용 단계 (b): `ui/` 기본 컴포넌트·갤러리·`design-shots`(2026-10-10, `docs/design/system/governance.md` §10 (b)).** 고른 것은 components.md §7 10~29, governance.md §12 (b) 1~8, ADR 0011~0016(Notice·Surface·SettingsRow·FieldRow·DropOverlay·Toolbar)에 있다. 앱에 닿는 것만 적는다. (가) 토스트 store는 `push(message, kind, opts)`와 `ToastItem` 모양을 유지해 호출부 20곳은 그대로이고, `items`는 보이는 것 + 대기열이며 새 토스트가 정보·완료 토스트를 대체한다. (나) 옛 `ConfirmAction.disabled`(D1 닫는 중)는 Dialog `primary`·`secondary`의 `loading`이 대신한다. 대화상자 버튼은 오른쪽 primary(첫 포커스)·왼쪽 secondary로 바뀌었다(D2 취소 확인은 primary가 [돌아가기], 위험 secondary가 [취소하고 지우기]이고, D1 닫기 확인은 primary [계속 받기]·secondary [닫기]다. 오른쪽 끝 = 안전 = 채움 = Enter). (다) primary Button은 `disabled`를 못 가져 [불러오기]·[다운로드]는 `aria-disabled="true"`, 로그인·쿠키 저장은 `loading`이다. (라) 설정 화면에도 [⚙]이 남고 `aria-current="page"`를 단다. 누른 버튼이 사라지지 않으므로 [⚙]에 `data-view-trigger`를 달고, App의 화면 전환 포커스 이동은 포커스가 body이거나 그 버튼일 때 제목(설정)·입력줄(홈)로 옮긴다. (마) 홈의 앱 이름은 `<span class="app-name">`이라 홈에는 h1이 없고, 설정의 `h1.toolbar-title`이 `data-focus-container`를 가진다. (바) `ui.css`가 전역 import돼 기능 컴포넌트의 지역 클래스에 접두를 붙였다(components §7-20). (사) `app.css`의 `.tnum`은 `.num`, `.sr-only`는 `clip-path`로 바뀌었다. (아) copy deck은 `settings.about.licenses`를 더하고 `settings.cookie.hide`를 지웠다(Lucide 고지 행). 문구 자체는 (d)가 바꾼다. (자) CI에 `design-shots`(Linux 기준선 PNG, 첫 실행은 기준선이 없어 실패하며 artifact `design-shots-actual`을 낸다. `shots.mjs --accept <run id>`로 받는다)가 생기고 `e2e-web` 안에 `gallery` 프로젝트가 생겼다. 둘의 D14 관찰은 (b) 머지 뒤 첫 master 녹색 실행부터다.

70. **디자인 시스템 적용 단계 (c): 기능 화면(2026-10-10, `docs/design/system/governance.md` §10 (c)).** 고른 것은 patterns.md §17 22~30, components.md §7 30~34, foundations.md §12 28~29, platform.md §22 23~24, governance.md §12 (c) 1~11, ADR 0017~0019에 있다. 앱에 닿는 것만 색인한다. (가) 설정 DTO: `UserSettings.text_scale`(`default|large|x-large`)·`theme`(`system|light|dark`)와 `RecentVod.kind`(`vod|rewind|clip`)·`date`가 `settings.json`에 영속한다(스키마 버전 2 그대로, 모르는 값은 기본·None). `AppInfo`가 `platform`·`textScale`·`theme`를 싣고(로그인 전 적용) `EnqueueRequest.contentDate`가 최근 영상의 날짜가 된다. (나) 새 command `open_web_page('privacy'|'licenses')`는 AuthGate 허용 목록에 있다(로그인 화면 개인정보 처리방침, worker.md 구현 중 변경 96). (다) 새 이벤트 `window-focus {focused}`: main 창 포커스마다 보내고 프런트가 macOS에서 `data-window-active`와 완료 토스트 조건에 쓴다. (라) 화면: §8.1~8.9의 홈·카드·작업 행·설정·로그인 배치를 patterns.md가 다시 정한다(열은 App이 소유, 입력줄 sticky, 상태 어휘 두 층, 지연 삭제와 [되돌리기], 완료 그룹 접힘, 글자 크기·모양 RadioGroup, 계정 행, 대화상자 D4·D7). §8.10의 흐름 규칙·상태 머신은 그대로다. (마) §9 copy deck 키 정리와 §10 컴포넌트 목록의 옛 이름은 content.md §15.1 (c) 행과 components.md §7이 대신한다. 연결 대기·회복·멈춘 지 30일 행은 (f)로 넘겼다.

71. **디자인 시스템 적용 단계 (d): 문구(2026-10-10, `docs/design/system/governance.md` §10 (d)).** `ko.ts`·`errors.ts`·`format`(TS `app/src/lib/format/`, Rust `crates/shell/src/format.rs`, 골든 `design/format/*.json`)·OS 알림(`crates/shell/src/notify.rs`)·수신기(`loopback.rs` `ReceiverPage`)·시작 실패 창·Worker `copy.ts`의 문구를 `content.md` §15 표대로 바꿨다. 고른 것은 `content.md` §19 11~20번에 있다: `invalidInput` 사유 코드 없이 L1에만, Windows 반올림 상수, `Wall` 날짜(Intl 금지), 같은 값 키 합침(`common.keepUsing`·`notify.many`), 화면 없는 키는 deck에 두지 않음, 저작권 줄 생략, L1 라벨 예외, 알림 상수 ↔ ko.ts 대조 테스트(`app/src-tauri/src/notify_copy.rs`). 네이티브 E2E 셀렉터는 `받기`·`브라우저에서 치지직 로그인을 마치면`으로 바꾸고 ko.ts와 대조하는 테스트를 더했다(`scripts/ci/e2e-native.test.mjs`). 허용 목록은 185 → 11이다.

### 수동 스모크 체크리스트 결과 (§15 17행, 2026-10-05 macOS)

**최종 리뷰 추가 실행(2026-10-05, macOS, 52를 고친 debug 바이너리).** CLI에서 `screencapture`로 창을 찍고 `cliclick`·System Events로 눌러 확인했다(합성 키 입력은 메뉴 가속키(Cmd+A·V·Q)에 닿지 않고 한글 IME가 켜져 있으면 글자가 깨져, 붙여넣기·Cmd+Q 자체는 사람이 확인해야 한다). 확인한 것: 창이 디자인대로 그려짐(다크, 토큰·레이아웃, 런타임 CSP로 깨진 스타일 없음) · 실제 주소 `resolve`(없는 VOD → `notFound` 카드, 잘못된 주소 → `invalidUrl` 카드, 클립 2건 → 카드에 종류 배지·제목·채널·화질 1~2개·폴더·파일 이름) · 창 포커스 때 클립보드 제안(블러 뒤 다시 포커스하면 "복사한 주소가 있어요", 이미 불러온 주소는 다시 제안하지 않음) · 제안 [불러오기] → [다운로드] → 목록 "받는 중"(막대·크기·속도·남은 시간) → 완료 토스트·"완료 · 12.7 MB · 오후 2:12" · 일시정지(95%, "일시정지됨 · 12.4 MB 받음") → 이어받기 → 완료 · 메뉴 Quit(작업 없음) → "앱 종료" 로그 · 메뉴 Quit(받는 중) → D1 → [닫기] → `interrupted` + `.part`·sidecar → 종료 · 재시작 → B1 "지난번에 받다가 멈춘 다운로드가 1개 있어요" → [모두 이어받기] → 완료 · 최근 VOD 2건 · 설정 화면 다섯 섹션(기본 폴더 `~/Movies/치지직`, 동시 2, 연결 4, 자동 이어받기 꺼짐, 고급 접힘, 이전 버전, 버전 0.1.0 (코어 0.1.0)). 번들 없는 debug 바이너리라 메뉴 바 앱 이름은 `chzzk-app`이다(.app 번들에서는 `productName`).

CLI 세션에서는 웹뷰 화면·개발자 도구를 조작할 수 없어 대부분을 실행하지 못했다. 자동 테스트가 같은 판단을 대신 보는 항목은 "대신 본 것"에 적었다. **미확인 항목은 사람이 3 OS에서 돌려야 한다.**

| 항목 | 결과 | 대신 본 것 |
|---|---|---|
| 웹뷰 콘솔 런타임 CSP 위반 없음 | **화면으로 확인**(콘솔은 미확인) | `csp.test.ts`(템플릿 `style=`·`{@html}` 없음), `pnpm build` 결과 정적 검사 |
| 실제 주소로 `resolve` → 빠른 다시보기·일반 VOD·클립 각 1건 받기 | **클립 2건 확인**(빠른 다시보기·일반 VOD는 미확인) | 셸 `tests/secrets.rs`·IPC `channel_sink_delivers_job_events…`(wiremock 끝까지 받기) |
| 일시정지 → D1 → 재시작 → B1 → 이어받기 → 완료 → 파일 열기·폴더 열기 | **확인**(파일 열기·폴더 열기 버튼은 미확인, 52) | 매니저 전이·`quit` 테스트, `jobs.test.ts`·`closeguard.test.ts`·`a11y.test.ts` |
| 같은 경로 두 번 추가(`duplicateOutput`), 완성 파일 이름으로 추가(번호 붙이기) | 미확인 | 셸 매니저 테스트, `receive.test.ts` 충돌 세 형태 |
| D1 `[닫기]` 두 번·3초 대기 중 Cmd+Q(`ExitRequested`로 오는지) | **메뉴 Quit → D1 확인**(52에서 고침). 두 번 누르기·대기 중 Cmd+Q는 미확인 | IPC `quit_runs_once_and_blocks_close_silently_meanwhile`, `closeguard.test.ts` |
| 읽을 수 없는 `jobs.json`으로 시작 → 시작 실패 창 | 미확인 | `startup_failure_message` 단위 테스트, Tauri 소스 확인(위) |
| 쿠키 넣고 켜기·끄기, 옛 폴더 가져오기 | 미확인 | `settings.test.ts`, 셸 `SettingsService` 테스트 |
| 텍스트 드래그 앤 드롭·창 포커스 클립보드 제안·입력칸 밖 붙여넣기(3 OS 웹뷰가 이벤트를 주는지) | **macOS 클립보드 제안 확인**(드롭·붙여넣기는 미확인) | `receive.test.ts`·`shortcuts.test.ts`(jsdom 이벤트) |
| 끌던 요소가 사라진 뒤 바깥 드롭 한 번 놓침(44(가)) | 미확인 | - |
| 창 포커스가 없을 때 완료·실패 OS 알림과 Dock·작업 표시줄 주의(서명 안 된 debug 빌드) | 미확인 | `sink.rs` 단위 테스트(알릴 일·본문·`should_notify`), IPC 완료·실패 알림 큐 |
| 창 폭 720 레이아웃, 다크 모드 | **다크 모드 확인**(960px). 720은 미확인 | `tokens.test.ts`(다크 토큰·대비). 960px 브라우저(mock IPC)에서 작업 메뉴·상태 줄·토스트는 48(가)에서 봤다 |
| debug 바이너리 시작·로그 | **확인** | `~/Library/Logs/…/chzzk-downloader.*.log`에 시작 로그, 패닉 없음 |
| `pnpm tauri build --ci --debug --no-bundle`(넣은 `dist`) 바이너리 시작(§15-18, 49) | **확인**(창 내용은 미확인) | 빌드 성공, `target/debug/chzzk-app`이 떠서 시작 로그(기본 폴더 `~/Movies/치지직`)를 남기고 패닉 없이 돌다 종료 신호로 끝남. 창이 다른 앱 뒤에 떠 화면 캡처로 내용을 보지 못했다 |
| 거의 동시 두 실행 → 하나만 남음(51(다)) | **확인**(`.smoke` identifier 사본) | `instance_lock_admits_one_holder_and_frees_on_drop` |
| 51 고친 바이너리 시작(`app.lock` 생성·시작 로그) | **확인**(`.smoke` identifier 사본, 창 내용은 미확인) | 51(라) |
72. **디자인 시스템 적용 단계 (e): Worker 쪽 결정 둘이 앱에 닿는다(2026-10-10, `docs/design/system/governance.md` §10 (e)).** (가) **`GET /notice` 계약을 앱이 (f)에서 읽는다**(D41, ADR-0020, `worker.md` 구현 중 변경 100). 인증 없는 `200 application/json`(`no-store`)이고 본문은 `{"schema":1,"notice":null}` 또는 `{"schema":1,"notice":{"id","level","kinds","text","expiresAt"}}`다. `level`은 `info|warn|block`, `kinds`는 `("vod"|"clip")[]`(빈 배열 = 전체), `text`는 80자 이하 평문(링크·마크업 없음), `expiresAt`은 RFC 3339(Worker가 올린 시각 + 72시간 이내로 이미 줄였다). 읽는 쪽 규칙: 모르는 `schema`·해석 실패·네트워크 실패·시간 초과는 모두 공지 없음이다(fail-open: 공지 읽기 장애가 받기를 막지 않는다). `block`도 해당 종류의 **새 받기**만 막고 앱 전체나 이어받기는 막지 않는다. 앱은 `text`를 평문으로만 그린다. 같은 `id`는 닫으면 이번 실행 동안 다시 보이지 않는다(`G-OUTAGE-R7`). 배너 우선순위(B5)와 막았던 종류가 풀릴 때의 토스트는 (f)가 `platform.md`에서 정한다. 지금(e)까지 앱은 이 경로를 부르지 않는다. (나) **`/privacy`·`/licenses` 페이지가 생겨 `open_web_page`의 404가 끝났다**(구현 중 변경 70 (나), `worker.md` 구현 중 변경 96·101). 로그인 화면의 [개인정보 처리방침] 링크(`{origin}/privacy`)와 `{origin}/licenses` 호출이 연다. 앱 코드는 바뀌지 않았다. `/privacy` 본문은 초안이라 법적 검토와 실제 연락처는 출시 전에 사람이 정한다(`content.md` §19-24). 앱 아이콘(청록)과 Worker 파비콘(D5 파랑)의 어긋남은 D33(앱 마크)이 정해질 때 (f)가 맞춘다(`web.md` §15-21).

73. **디자인 시스템 적용 단계 (f): 셸·OS 통합(2026-10-10, `docs/design/system/governance.md` §10 (f), 본문은 `platform.md` §22 26~45, ADR-0022~0024).** 색인이다. (가) **첫 프레임**: main 창은 `visible:false`·`backgroundColor` `#F3F3F3`로 시작하고 `frontend_ready` 또는 1.5초 안전장치가 `App` 상태가 있을 때만 한 번 `show()`한다(`show.rs`, §22 26). `index.html`이 `color-scheme` meta와 `first.css`(`html{background:var(--bg)}`)를 스크립트보다 앞에 둔다. (나) **창 상태**: `tauri-plugin-window-state` 2.4.1(뒤에 2.5.0으로 올렸다, `platform.md` §22 27)(POSITION·SIZE·MAXIMIZED, 격리 실행엔 미등록, §22 27). `zoomHotkeysEnabled:false`·`scrollBarStyle:fluentOverlay`·`allowLinkPreview:false`·`minimumSystemVersion 13.3`(§22 28). (다) **가드**: `guards.ts`의 우클릭·브라우저 키·핀치 차단은 프로덕션 번들에서만 설치한다(§22 29). Windows는 릴리스에서 WebView2 가속키·자동 완성을 끈다(§22 40). (라) **macOS 메뉴**: 전수 한국어, 표는 cfg 없는 데이터, 설정(⌘,)·정보·도움말(`WebPage::Help` → `/help`) 항목, `menu-settings`·`menu-about` 이벤트(§22 31). 52행 "작업 표시줄 진행률은 없다"는 **67 (마)와 §22 32가 뒤집은 대로 Dock·작업 표시줄 진행이 있다**(1Hz 집계, 배지 없음, ADR-0022). (마) **잠자기 방지**: 설정 `keepAwake`(기본 켬)와 `keep-awake` 이벤트·목록 머리의 "받는 동안 잠들지 않아요"(§22 33). (바) **연결 대기**: `Phase::WaitingNetwork`(PhaseTs `waitingNetwork`)와 `JobDto.stoppedAt`, 인내 30분(`core.md` 56), 회복·멈춘 지 30일 줄(`patterns.md` §17-33, ADR-0024, §22 34·35). (사) **저장 위치**: 기본 저장 폴더 폴백이 영상/치지직 → 다운로드/치지직 → **홈/치지직** → `{data}/downloads`이고 `AppPaths::new`에 `home`이 생겼다. 파일 이름 규칙은 저장 폴더의 볼륨 기준이다(`core.md` 57, §22 36). 67 (사)의 폴백 변경을 이 항목이 이행한다. (아) **클립보드 제안**: macOS `alwaysAllow`·셀렉터 없음일 때만 읽는다(ADR-0023, §22 37). (자) **`frontend_ready(probe)`**: 인자 `EngineProbe`가 필수가 됐다. 이벤트 셋(`menu-settings`·`menu-about`·`keep-awake`)과 스모크 마커 여섯 키(cicd.md 114)가 생겼고 엔진 프로브가 false면 경고 배너가 뜬다(§22 38·39). (차) **이월**: 72의 `GET /notice` 소비(배너 B5·종류 차단·서킷)는 **(f) 다음 후속 PR**이다. 앱 아이콘 ↔ 파비콘 정렬(D33 선행), `VolumeProbe` block/warn, 깨어남 OS 신호는 §22 44가 적는다.

74. **관리자는 남의 영상도 받는다(2026-10-11, `worker.md` 구현 중 변경 102).** `AuthStatusDto.isAdmin`(**이번 실행에서 서버가 확인한 권한**: SignedIn·온라인·확인됨일 때만 true, disabled는 false, 셸이 거부할 이어받기 버튼을 화면이 보이지 않게 하려고 판정과 같은 계산을 쓴다. worker.md 102)과 `Ownership::AdminOverride`(TS `'adminOverride'`)가 생겼다. 프런트: `OwnershipNotice`는 `adminOverride`일 때 막힘이 아닌 **info 안내**를 그리고(채널 ID를 알면 "다른 채널의 영상이에요 / 관리자라서 받을 수 있어요.", 모르면 "영상의 채널을 확인하지 못했어요 / 관리자라서 그대로 받을 수 있어요.", copy deck `receive.admin.*`) [받기]의 `aria-describedby`에는 잇지 않는다. `downloadBlock`은 `adminOverride`를 막지 않고 `jobBlock`은 `me.isAdmin`이면 null이라 다른 채널의 멈춘 작업도 이어받기·B1에 든다. 가짜 백엔드의 `resume_job`은 관리자면 채널 검사를 생략한다. 네이티브 E2E 픽스처는 비관리자 그대로다.
75. **기본 저장 폴더 이름을 `VOD Clip Downloader`로 바꾼다(2026-10-11, 사용자 결정, 제품명 변경과 한 묶음).** 상표 위험을 줄이려고 제품명을 「VOD 클립 다운로더」로 바꿨으므로 기본 폴더에서도 서비스 이름 `치지직`을 뺀다. 사용자가 한글을 원치 않아 영문으로 하고, 다른 다운로더의 관행(앱 이름의 하위 폴더, 예: 4K Video Downloader)을 따라 제품명을 영문으로 옮긴 이름으로 정했다. 순서는 그대로(`비디오` → `다운로드` → `홈` → `{data}/downloads`)이고 위 3·§16과 74 앞의 서술에서 `치지직`은 이 이름으로 읽는다. **호환**: 기본 폴더는 설정에 저장되지 않고 매번 계산하므로 이름만 바꾸면 기존 사용자의 새 다운로드가 갈라진다. 그래서 고른 상위 폴더에 옛 `치지직` 폴더가 이미 있으면(폴더일 때만) 그것을 계속 쓴다(`services::LEGACY_FOLDER_NAME`, 테스트 `default_folder_keeps_existing_legacy_folder`). 사용자가 직접 고른 폴더(`download_folder`)는 건드리지 않는다.
76. **Linux 실행 메뉴(`.desktop`) 이름을 제품명으로 덮는다(2026-10-11, 사용자 요청, 제품명 변경과 한 묶음).** 51(가)가 Linux `productName`을 ASCII `chzzk-downloader`로 덮어 deb 패키지 이름을 정하는데, 번들러가 `.desktop`의 `Name`도 이 값으로 채워 실행 메뉴에 `chzzk-downloader`(서비스 이름)가 보였다. 패키지 이름을 바꾸면 기존 설치와 `/usr/bin/chzzk-app`이 겹쳐 dpkg 업그레이드가 깨지므로 `productName`은 그대로 두고, `tauri.linux.conf.json`의 `bundle.linux.deb.desktopTemplate`(`app/src-tauri/linux/main.desktop`)로 `Name=VOD 클립 다운로더`만 덮는다. 나머지 항목(`Categories`·`Comment`·`Exec`·`StartupWMClass`·`Icon`·`Terminal`·`Type`)은 이전 산출물 그대로다. 테스트 `tauri-conf.test.ts`가 템플릿 경로·`Name`·서비스 이름 부재를 고정한다. deb·AppImage 모두 같은 템플릿을 쓴다: PR #88의 `bundle (linux)` 산출물(0.6.0 빌드)에서 deb의 `usr/share/applications/chzzk-downloader.desktop`과 AppImage 안의 같은 경로(squashfs를 열어 읽었다) 모두 `Name=VOD 클립 다운로더`였고 나머지 항목은 이전 산출물과 같았다(스키마에 AppImage용 `desktopTemplate`은 없지만 번들러가 deb 템플릿을 공유한다).
77. **생방송 녹화(2026-10-16, 사용자 결정, core.md 58·디자인 시스템 ADR-0025·D63).** 진행 중인 생방송을 방송이 끝나거나 사용자가 마칠 때까지 받는다.
    - **주소.** `chzzk.naver.com/live/{채널 ID(32자리 hex)}` → `ContentRef::Live`. 프런트 `chzzkUrl.ts`도 같은 모양을 받는다(판정은 늘 Rust). `invalidUrl` 본문에서 "라이브 주소는 받을 수 없어요"를 지웠다.
    - **게이트는 그대로다.** `OwnershipGate`는 `live-detail`의 채널 ID로 본인 채널을 판정한다(관리자 예외 포함). 별도 규칙이 없다.
    - **큐는 별도 lane이다.** 생방송은 `MAX_LIVE`(3)개까지 VOD 슬롯(`max_parallel_downloads`)과 따로 센다: 몇 시간씩 도는 녹화가 VOD·클립을 막지 않고, VOD가 슬롯을 다 써도 녹화는 바로 시작한다. `running_count`(창 닫기 확인)에는 둘 다 센다.
    - **멈춤과 취소는 다르다.** 새 command `stop_job`(`StopReason::Finish`)은 `live_stop`을 취소해 받은 만큼 최종 파일로 마무리하고 `completed`로 끝난다. `pause_job`은 생방송에서 같은 뜻이다(`.part`를 남기는 일시정지는 방송 흐름이 끊겨 이어 붙일 수 없다). `remove_job`(UX의 "취소")은 예전처럼 받은 것까지 지운다. **`quit`도 생방송은 마무리한다**(`completed`): 앱을 닫을 때 받은 만큼이 바로 재생 가능한 파일이 된다.
    - **재시작 복원.** 크래시·강제 종료로 `.part`가 남은 생방송은 `interrupted`로 복원되고, 다시 줄 세우면(이어받기·자동 이어받기) 코어가 이어 붙이지 않고 받은 만큼을 마무리한다(core.md 58). `.part`가 없으면(받은 것이 없었다) 방송 중일 때 새로 녹화를 시작한다.
    - **DTO.** `ContentRef`·`ContentKind`·`PlaybackKind`·`ErrorCode`(`notLive`·`nothingRecorded`)에 생방송이 늘었고 `ProgressDto.liveRecordedSecs`·`liveGaps`가 생겼다(전체 길이를 몰라 총량·ETA는 없다). 최근 영상(`RecentKind`)에는 넣지 않는다(`recent_kind`가 `Option`).
    - **화면.** 종류 배지 "생방송", 카드에 방송 중 안내(`card.live.body`), 작업 행은 막대·퍼센트 없이 상태 줄 "녹화 중 · {길이} · {받은 양}"(놓친 조각이 있으면 끝에 더한다), 버튼은 [녹화 마치기]·[취소](일시정지 없음, Space·Enter로는 마치지 않는다). 취소 확인 본문과 창 닫기 확인("녹화를 마치고 닫을까요?")이 생방송용으로 갈린다. 문구·용어는 ADR-0025, 키는 `content.md` §15.1.
    - **갤러리.** `vocab.ts` `KIND`에 `live`가 늘어 갤러리 배지 행이 하나 늘었다. 스냅샷 기준선은 Linux CI에서만 만든다(`design-shots --accept`).
    - 테스트: `crates/shell/tests/manager_live.rs`(lane·`stop_job`·`quit`), 프런트 `jobs.test.ts`·`jobs/jobs.test.ts`·`closeguard.test.ts`, 웹 E2E `app/e2e/live.spec.ts`.
78. **(생방송 사후 점검 ⑤ fix, 2026-10-16, core.md 61) 받다 만 녹화를 지우거나 가로채지 않는다.**
    - **셸.** `JobRecord.recordingId`(선택 필드, `enqueue`가 생방송에만 만든다, `to_request`가 코어에 넘긴다). `Job::holds_output` = `uses_output`(활성·지우는 중·quit 기한을 넘긴 옛 태스크) 또는 `keeps_recording`(생방송이고 failed·skipped이고 `partial_bytes`가 있음. 생방송의 `partial_bytes`는 영상 조각이 있을 때만 값이 있다(`has_live_media`, init만이면 None)): 끝난 녹화는 `.part`가 남은 동안 같은 경로를 잡는다. `JobStatus::is_active`는 넓히지 않았다(실패한 VOD를 자기 경로에 다시 줄 세우는 일까지 막힌다). `check_output`의 `duplicate_job_id`는 `uses_output`만 본다(끝난 녹화를 중복으로 보이면 같은 방송을 다시 받으려는 카드가 막히는데, 해법이 번호 이름이다). `PartialInfo.recording`: sidecar `kind = live`인 `.part`면 true, `same_job`은 늘 false이고 완성 파일이 없어도 `free_file_name`(번호 이름)을 준다. 자동 이어받기는 `live_media_ready`(영상 조각이 있는 녹화만). `remove`·"처음부터"는 코어 `discard_partial(owner)`를 거쳐 남의 `.part`를 지우지 않는다(`NotOwned`는 레코드만 지운다). `resume(restart = true)`는 받다 만 녹화를 `invalidInput`으로 거부한다(화면 밖 방어). 오류 코드 `partialRecording`·`fileTooLarge`(코어 `ErrorKind`와 1:1, 이제 24개).
    - **화면.** 카드: 받다 만 녹화가 있는 이름이면 `conflict.partialRecording.*`(neutral, 버튼 없음) 한 줄만 보이고 늘 번호 이름으로 받는다(`restart = false`, `onExisting = skip`, 같은 이름 파일 안내·라디오·"처음부터"·"이어받기" 없음, 빈 번호 이름이 없으면 [받기] 비활성). 목록 행: 받다 만 생방송 녹화에서 [처음부터 다시 받기]를 기본 버튼·메뉴에서 뺀다(확인 없이 녹화를 지우는 길이었다. 지우려면 [취소]·[목록에서 지우기]의 확인을 거친다). `authRequired`가 받던 중(download 단계)에 난 생방송은 `.part`가 남으므로 "받은 부분은 그대로 있어요" + [이어받기]다(VOD는 코어가 지워 그대로 "받다 만 파일은 지웠어요"). 그 밖의 오류(`unsupported`·`playbackChanged`·resolve 단계 `authRequired`·성인 `noPlayback` 등)로 끝난 받다 만 녹화도 기본 버튼 맨 앞이 [이어받기]이고 본문 끝에 받은 부분 문장이 붙는다(`ErrorContext.keptRecording`, 코어가 다음 실행에서 조회 없이 받은 만큼 마무리한다). 문구·표는 `content.md` §15.1·§15.2, 패턴은 `patterns.md` §6.5.
    - 테스트: `crates/shell/tests/manager_live.rs`·`manager_persist.rs`(`v070_failed_recording_upgrade`). M1은 둘로 나뉜다: `remove_vod_keeps_recording_part`는 실패한 녹화가 경로를 잡아(`holds_output`) VOD `remove`가 레코드만 지우는 방어를, `remove_vod_keeps_orphan_recording_part`·`vod_failed_on_foreign_recording_keeps_it_on_remove`(보호 오류 `PartialRecording`로 끝난 VOD는 `partial_bytes`가 None이고 경로를 잡지 않는다)는 `discard_partial`의 소유 판정을 고정한다·`output.rs`·`error_map.rs`, 프런트 `receive.test.ts`·`jobs.test.ts`·`errors.test.ts`, 웹 E2E `app/e2e/live.spec.ts`.
79. **(기능 ① 편집자 위임 ①-4, 2026-10-16) 셸이 맡은 채널을 판정에 넣고 판정 직전에 확인한다.** 설계 `docs/design/features/delegation.md` §9·§10·§14, 결정 D2(b)·L-D1·C4. Worker 계약은 `/api/me`·`/api/editors/{invite,remove}`·`/api/delegations/leave`(①-3)이고, 이 항목이 설계 문서와 다르면 이 항목이 이긴다.
    - (가) **판정 표는 `ownership::classify` 하나**다. 순서 Own > Delegated > AdminOverride > NotOwn/Unknown. 생방송은 v1에서 맡은 채널로 받지 않는다(L-D1 (A)): `Live`면 맡은 목록을 보지 않는다. 같은 규칙이 `on_resolved`·`admit`·자동 이어받기 필터(`delegated_resume_target`) 세 곳에 있다. `Ownership`에 `delegated`가 늘었다.
    - (나) **판정 직전 확인은 게이트가 아니라 App이 클로저로 주입한다**(`admit_checked`·`resolve_checked`·`enqueue_checked`). 게이트는 `AuthService`를 모른다. 확인 대상은 Delegated(디스크 목록에만 남은 회수를 잡는다)와 NotOwn(방금 맡은 채널을 잡는다)이고, 비관리자·생방송 아님일 때만이다(`needs_recheck`). 확인 뒤 같은 컨텐츠를 다시 판정한다.
    - (다) **`/api/me`와 편집자 API는 refresh와 같은 `refresh_lock`을 잡는다(N2)**. 잠금은 순서를 세운다: `/api/me`가 쥐는 동안 refresh가 나가지 않고, 기다린 뒤에는 회전한 access를 읽는다. 늦은 `/api/me` 응답이 뒤 refresh의 빈 목록을 덮는 것은 잠금과 세대 비교(`refresh_gen`) 두 겹으로 막는다. 그래서 N2 테스트가 잠금 쪽에서 고정하는 것은 "잠금을 쥔 동안 refresh가 me 응답 전에 나가지 않는다"는 중간 단언이고, 끝 상태(빈 목록 유지)는 잠금이 없어도 세대 검사로 녹색이다(리뷰 지적). 세대(`session_epoch`·`refresh_gen`)는 이중 장치이고 `me`는 `refresh_gen`을 올리지 않는다(올리면 뒤 refresh가 "다른 호출이 끝냈다"고 보고 안 나간다). access는 잠금을 잡은 뒤 읽는다. 계정이 바뀐 결과(`Discarded`)는 상태를 건드리지 않는다.
    - (라) **`me_outcome`**(→ (파) ②가 바꿨다: `session_expired`는 즉시 차단, 재전송의 401은 그 코드대로): 403 `not_allowed` → Denied 전이, 401 `session_revoked` → Expired(Revoked, 파일 삭제) 전이(refresh와 같은 `apply_next`), **그 밖의 모든 401 → refresh 한 번 뒤 같은 요청을 한 번 다시 보낸다**(설계 §9.4 (다)(a)의 "refresh 묶음으로 판정"을 재전송으로 바꿨다: 편집자 목록이 필요한 `editors_list`와 쓰기 API가 같은 규칙을 쓰게). 재전송도 401이면 로그아웃하지 않고 실패한다(access 만료·회전은 하루에 한 번 정상으로 생긴다). 나머지(네트워크·5xx·그 밖 4xx)는 상태를 바꾸지 않는다. refresh가 네트워크로 실패하면 오프라인 유예 규칙 그대로다.
    - (마) **404는 `code`로 가른다**(→ (하)가 바꿨다: `not_found`만으로는 멱등 성공이 아니다): `not_enabled` = 아직 쓸 수 없음(차단 아님, 상태 불변, `unsupported`), `not_found`(빼기·그만두기) = 멱등 성공. 409 `limit` → `invalidInput`. 경로는 `/api/editors/invite`·`/api/editors/remove`·`/api/delegations/leave`.
    - (바) **자동 간격** `DELEGATION_RECHECK_MIN_GAP_MS`(5분 [잠정], foundations §14, ADR-0009 묶음)는 자동 확인에만 쓴다. 수동([다시 불러오기]·설정 열기)은 늘 보내고, 자동만 진행 중인 호출의 결과를 함께 쓴다. 간격은 성공 시각(`last_me_at`, 상태의 `delegationsCheckedAt`)이 아니라 **마지막 시도가 끝난 시각 `last_me_try_at`으로 잰다**: 5xx·연결 실패·형식 밖·계정 불일치·재전송도 (차단이 아닌) 401로 끝난 시도도 간격을 시작해, 온라인인데 `/api/me`만 실패하는 동안 판정마다 `/api/me`(최대 `REQUEST_TIMEOUT` 지연)와 refresh(토큰 회전)를 되풀이하지 않는다(리뷰 지적, Cloudflare 무료 한도). 함께 기다린 자동 호출은 앞 호출이 실패했으면 다시 보내지 않고 `Skipped`(`me_try_gen`). 둘 다 메모리에만 두어 앱을 켠 뒤 첫 판정은 늘 확인하고, 로그인·로그아웃·세션 버림에서 비운다. 시계가 되돌려졌으면 확인할 때로 본다. 오프라인이면 자동은 건너뛴다. 수동은 실패 뒤에도 늘 보낸다. 대가: 실패한 뒤 5분 안의 판정은 디스크 목록으로 한다(아래 (카)).
    - (사) **`session.json`에 `delegatedChannels`**(serde default, `v=1` 그대로, `deny_unknown_fields` 없음: 옛 앱이 새 파일을 읽는다). 필드를 `serde_json::Value`로 받아 손으로 거른다: 틀린 원소는 버릴 뿐 파일 전체를 `Corrupt`(= 로그아웃)로 만들지 않는다. 오프라인 유예 중에도 디스크 목록 그대로 판정한다(D2 (b) 신뢰 수준).
    - (아) **자동 이어받기 깃발이 둘**이다(맡은 채널 쪽은 → (파) ④: 컨텐츠 재판정, 비동기). 본인·관리자는 처음 SignedIn, 맡은 채널은 `delegations_verified`(이번 실행에서 묶음 수락 또는 `/api/me` 성공) 뒤 첫 SignedIn이다. 실행 내내 서버 확인이 없으면 둘째 깃발은 쓰이지 않는다. 매니저 필터 `resume_interrupted_where`가 컨텐츠를 받는다.
    - (자) **새 `ErrorCode`는 없다**(copy deck 전수 검사를 끌고 오지 않는다): 서버에 닿지 못함 `network`, 아직 안 열림 `unsupported`, 상한 `invalidInput`. command 다섯(`editors_list`·`editors_invite`·`editors_remove`·`delegations_leave`·`ownership_recheck`)은 허용 목록에 없어 로그인이 있어야 한다. 프런트 최소 반영: `jobBlock`이 맡은 채널(생방송 제외)을 막지 않는다. `InviteDto`는 직렬화는 그대로, `Debug`는 주소를 가린다.
    - (차) **하지 않은 것**: `redact_url`의 `/invite/` 규칙(셸은 초대 주소를 요청·로그하지 않고 `InviteUrl`·`InviteDto`의 `Debug`가 가린다: 설계 §11의 대책을 이것으로 갈음), 네이티브 E2E의 맡은 채널 영상 받기 흐름(새 영상 fixture와 화면 단언이 필요해 ①-5로), 화면·copy(①-5). 픽스처 서버(`e2e-fixture-server.mjs`)는 `delegated` 옵션과 `/api/me` 본문만 준비해 뒀다.
    - (카) **온라인인데 `/api/me`만 실패하는 동안에도 디스크 목록으로 Delegated를 허용한다**(fail open, 리뷰 지적을 받아들임). 5xx·형식 밖(`NotWorker`·계약 위반)·계정 불일치는 상태를 바꾸지 않고, 판정은 디스크 목록으로 계속한다. 설계 D2 (b)의 "서버 확인을 못 하는 동안 디스크 목록을 믿는다" 대가에 ④로 더했다(`delegation.md` §15 2행). 상한은 refresh 묶음 갱신(≤24h, 묶음이 목록을 바꾼다)이라 72h를 넘지 않는다. 형식 밖 응답에서 Delegated만 막는 fail closed는 하지 않았다: 5xx와 형식 밖을 사용자에게 다르게 보일 문구가 없고(①-5 범위), 서버 쪽 거부는 403·401 형식 거부로 이미 그 자리에서 막힌다.
    - (타) **resolve의 판정 직전 확인이 명시적 거부(Denied·Expired 전이)로 끝나면 `notLoggedIn` 오류**다(`unchecked` 카드를 돌려주지 않는다, 리뷰 지적). `admit_checked`와 같은 규칙이고, 게이트는 `has_signer`로 주체가 남았는지 본다.
    - 테스트: `crates/shell/tests/auth_delegation.rs`(S·N1·N2·E·W 표, 실패 간격 S15~S18), `auth_http.rs`(H·P), `auth_session.rs`(SS), `auth_secrets.rs`, `app_ownership.rs`(A, 거부 뒤 본인 채널 A4b·resolve 거부 A4c), `ownership.rs` 단위(O, 확인 중 계정 전환 O10), `dto_json.rs`, `manager_control.rs`, 프런트 `api.test.ts`·`jobs.test.ts`, `scripts/ci/e2e-fixture-server.test.mjs`.
    - (파) **PR 리뷰(Codex) 반영 넷.** ① **쓰기(와 `/api/me`)는 시작한 계정에 묶인다(P1).** `authed`는 시작 세대 `session_epoch`를 `refresh_lock`을 기다리기 **전에** 잡고, 잠금을 얻어 access를 읽는 자리(첫 시도와 refresh 뒤 재전송 모두)마다 같은지 본다. 다르면 보내지 않고 `Discarded`(App은 기존 `internal` "로그인 계정이 바뀌어 결과를 버렸습니다", 새 `ErrorCode` 없음)다. 로그인 수락·로그아웃은 `refresh_lock`을 잡지 않으므로 잠금 뒤에 잡은 세대로는 A에서 시작해 잠금을 기다리던 `editors_remove`·`editors_invite`·`delegations_leave`가 B의 토큰으로 나갔다. 세대는 로그인·로그아웃마다 오르므로 계정 ID를 따로 잡지 않는다. access를 잠금 뒤에 읽는 규칙은 그대로다. 테스트 `auth_delegation.rs` X1~X3(셋 각각, me가 잠금을 쥔 동안 A→B 전환)·X4(첫 시도 401 → refresh 뒤 재전송이 잠금을 기다리는 동안 전환).
      ② **(라)를 바꾼다: 세션 자체를 거부하는 형식 있는 401은 즉시 차단(P1).** ROADMAP Phase 3 결정 "유예는 네트워크 계열 실패에만, Worker의 형식 있는 401·403은 즉시 차단"과 (라)의 "그 밖의 모든 401 → refresh"가 부딪쳤다: `401 session_expired` 뒤 refresh가 연결 실패면 이미 받은 인증 거부가 72h 유예로 바뀌었다. 이제 `me_outcome(e, resent)`: 403 `not_allowed` → Denied, 401 `session_revoked` → Expired(Revoked, 파일 삭제), 401 `session_expired` → Expired(SessionExpired, 파일 삭제)(refresh 표 `classify_verify`와 같은 전이), **첫 시도의 401 `invalid_token`만** refresh 한 번 뒤 재전송한다. 현 Worker의 Bearer 판정(`worker/src/store/sessions.ts` `judge`·`http/release-auth.ts`)은 `invalid_token`·`session_revoked`·`not_allowed`만 내고, `invalid_token`은 access 만료·회전 외에 세션 만료·60일 상한도 덮으므로 refresh(refresh 표가 세션을 판정한다)로 넘기는 것이 맞다. 재전송도 401이면 Unreachable이 아니라 그 코드대로다: 방금 성공한 refresh가 준 access를 `invalid_token`으로 거부했다면 access 만료일 수 없어 refresh 표의 `InvalidToken`처럼 Expired(SessionExpired, 파일 삭제), `session_revoked`·`session_expired`는 위와 같다. 모르는 401 코드는 refresh 표(`outcome_of_error`)에서도 형식 거부가 아니라 Transient라 그 표를 따른다: 첫 시도는 refresh로 묻고, 재전송에서 또 나오면 상태를 바꾸지 않고 실패한다(간격은 시작한다, S16이 이 경우로 바뀌었다). 뒤집은 테스트: N1-5(`session_expired` → refresh 없이 Expired, 예전엔 refresh 뒤 SignedIn 고정), N1-6(재전송 `invalid_token` → Expired, 예전엔 로그아웃 없이 Unreachable). 더한 테스트: N1-5b(모르는 코드는 refresh)·N1-6b(재전송의 모르는 코드·`session_revoked`)·N1-8(쓰기 API도 같은 표).
      ③ **그만두기 성공은 그 자리에서 회수한다(P2).** (→ (하)가 바꿨다: 404는 같은 세션의 `/api/me`로 없음을 확인한 뒤에만 성공·회수) 204와 멱등 `404 not_found` 모두 그 채널을 메모리 세션·`session.json`·공유 응답(`last_me`)에서 뺀다(대소문자 무시, 확인 시각·깃발은 그대로). 404는 send 안에서 성공으로 바꿔 `authed`의 세대 검사 뒤 같은 잠금 안의 apply에서 뺀다(잠금 밖에서 빼면 계정이 바뀐 뒤 B의 목록을 건드릴 수 있다). 이 클라이언트는 회수 성공을 직접 받았으므로 5분 간격 안의 판정이 디스크 목록으로 그 채널을 Delegated로 허용하면 안 된다. 테스트 L1(서비스)·A16(App: leave 직후 resolve `notOwn`·enqueue `notOwnContent`, `/api/me`를 다시 묻지 않는다). 받아들인 범위: 회수는 새 resolve·enqueue·이어받기(command 쪽 소유 검사)만 막고, 이미 줄 서 있거나 받는 중인 그 채널 작업은 계속된다(매니저는 작업을 시작할 때 다시 판정하지 않는다, `manager.rs` "소유 검사는 부르는 쪽(command)이 한다"). 서버 쪽 회수(다른 기기의 받기)와 같은 수준이다.
      ④ **(아)의 맡은 채널 자동 이어받기는 컨텐츠를 다시 판정한다(P2, 넣음).** 기록의 `channelId`는 후보를 고르는 데만 쓰고(`DownloadManager::interrupted_where`, 거르기는 `resume_interrupted_where`와 같다), 작업마다 `resume_job`과 같은 `OwnershipGate::admit_checked`로 컨텐츠를 판정한 뒤에만 줄 세운다. 넣은 근거: 비용이 작다(새 네트워크 호출은 작업마다 info 한 번 이하, 최근 resolve 캐시면 0. 판정 직전 확인은 간격 규칙이라 묶음 전체에서 `/api/me` 한 번 이하), 실패·조회 불가·NotOwn은 줄 세우지 않고(fail closed), 남의 영상이면 기록을 실제 채널로 고친다(86과 같다). 대가: 둘째 깃발은 한 번뿐이라, 시작 때 네트워크가 없어 재판정이 실패한 작업은 이번 실행에서 다시 자동으로 이어받지 않는다(사용자가 이어받기를 누른다). 본인·관리자 자동 이어받기(첫 깃발)는 바꾸지 않았다(동기, 기록의 `channelId`, 82 (바)·83 (나)의 받아들인 위험 그대로: worker.md 997). 그래서 `on_auth_status`는 첫 깃발만 하고 둘째 깃발은 `take_delegated_resume`(SignedIn·채널 있음·`delegations_verified`, 한 번) → 앱 어댑터가 띄우는 `resume_delegated_interrupted`(비동기)로 나뉘었다. `on_auth_status`가 돌려주는 수에는 맡은 채널 작업이 들지 않는다. 테스트 A8~A10(바뀐 나눔)·A17(기록만 맡은 채널로 바꾼 남의 영상 → 줄 세우지 않고 실제 채널로 고침)·A18(채널 ID 없는 info → 줄 세우지 않음).
    - (하) **확인(2차 Codex 지적 검증) 반영: 경로가 없을 때의 404와 멱등 404를 가른다, refresh도 시작한 계정에 묶는다.** ① (마)·(파) ③을 바꾼다. Worker의 경로 표 밖 응답(`worker/src/routes.ts` 맞는 경로 없음 → 404 `not_found`)과 ①-3 Worker의 멱등 응답(`removeEditor`·`leaveDelegation`의 "없음" → 404 `not_found`)이 같은 모양이라, ①-2만 있고 ①-3 경로가 없는 Worker(지금 master)와 이 앱을 함께 쓰면 그만두기가 거짓 성공을 내고 로컬에서 X를 지웠다(다음 refresh 묶음이 되살린다. 빼기는 원래 있던 거짓 성공). 앱과 Worker는 따로 배포되므로(되돌리기 포함) 어긋난 조합은 생긴다. 이제 빼기·그만두기가 404 `not_found`를 받으면 **같은 access로 `/api/me`를 한 번 묻는다**(`confirm_gone`, 같은 `refresh_lock`·같은 세션이라 계정 혼동 창이 없고 `authed`의 세대 검사를 그대로 거친다). 같은 계정이고 대상(그만두기는 `delegatedChannels`, 빼기는 `editors`의 로그인 ID, 대소문자 무시)이 없을 때만 멱등 성공이고 그만두기는 그때만 회수한다. 아직 있으면 `NotEnabled`(`unsupported`, 상태 불변), 확인 me가 실패하면 그 오류 규칙대로(연결 실패 `network`, 401은 refresh 한 번 뒤 쓰기부터 다시), 다른 계정을 말하면 형식 밖 `Unreachable`. 초대에는 멱등 `not_found`가 없으므로 404 `not_found`는 `NotEnabled`다(예전 `Rejected`). 확인 me는 `last_me`·간격(`last_me_try_at`)·`delegations_verified`를 건드리지 않는다(판정용 확인이 아니라 쓰기 결과 판정). 고르지 않은 것: me 확인을 `authed` 밖에서 `check_delegations(true)`로 따로 부르는 안(잠금 밖이라 세대를 다시 대조해야 하고 간격 상태를 바꾼다), Worker 쪽 해결(멱등 "없음"을 204로 내거나 경로 표 밖과 다른 code로 내기)은 이 브랜치 밖(①-3 `feat/delegation-worker-web`)이라 ①-3·①-5의 과제로 남긴다: 그쪽이 바뀌어도 옛 Worker와의 조합 때문에 앱의 확인은 남는다. 대가: 멱등 404 한 번에 `/api/me` 한 번(드문 경로). ② **`authed`의 401 뒤 refresh도 시작 세대에 묶는다(낮음).** `refresh_inner`의 single-flight 검사(`refresh_gen`)는 로그인 수락이 세대를 올리지 않아 잠금을 기다리는 사이 A→B 전환을 보지 못했고, A의 쓰기가 B의 refresh 토큰을 회전시켰다(쓰기는 뒤에서 버려지지만 B의 회전·rate_limited gate 소모·실패 시 B 상태 변화). 이제 `refresh_bound(Some(epoch))`가 잠금을 얻은 뒤 세대가 다르면 보내지 않는다. ③ **①-5에 넘기는 공백**: 세대 묶음은 셸 호출 시점(`authed` 진입) 기준이고 UI 의도 시점 기준이 아니다. `editors_remove`는 토스트가 닫힌 뒤 부르는 지연 호출이라, 토스트가 떠 있는 동안 A→B로 바꾸면 B의 편집자 빼기가 나간다. 지금은 `api.ts` 래퍼만 있고 화면 호출자가 없어 막지 않았다. 화면을 붙일 때 command가 기대 채널 ID(로그인 채널)를 받아 셸이 대조하거나, `auth-changed`에서 토스트를 취소한다. ④ 닫은 것: 재전송 `invalid_token` → Expired가 정상 사용자를 로그아웃시키는 경로는 없다(guard를 쥔 채 잠금 뒤 access를 읽고, Worker는 세션마다 access_hash 하나를 rotate에서 바꾼다: 방금 받은 access의 거부는 세션 끝), 교착 없음(`resume_delegated_interrupted`는 따로 띄운 task, refresh 재진입 전 `drop(guard)`). 테스트 `auth_delegation.rs` W6(확인된 멱등만 성공, 확인은 같은 access, 초대 `not_found` → NotEnabled)·W10(경로 없는 Worker: 빼기·그만두기 NotEnabled, 메모리·파일·상태 불변, refresh 0)·W11(확인 실패·다른 계정 → Unreachable)·X5(401 뒤 refresh가 잠금을 기다리는 동안 전환 → B refresh 0)·X6(확인 me를 기다리는 동안 전환 → Discarded, B 목록 불변)·L1(404 경우에 확인 me), `app_ownership.rs` A16(404 경우는 서버 목록이 빈 뒤)·A16b(경로 없는 Worker → `unsupported`, 그대로 Delegated).
80. **(구간 받기 셸 ②-2, 2026-10-16, 브랜치 `feat/range-shell`, 설계 `docs/design/features/range.md` §4·core.md 64) 셸이 구간을 싣고 이름을 정한다.** 번호는 #122가 79를 쓰므로 80이다. 앱 카드의 구간 UI는 ②-3이고, 이 변경은 셸·DTO·bindings·가짜 백엔드·프런트 타입이 깨지지 않을 만큼만 반영한다.
    1. **DTO.** `TimeRangeDto { startMs, endMs: number | null }`를 더하고 `EnqueueRequest.range`(optional)·`JobDto.range`(`TimeRangeDto | null`)·`check_output`의 `range` 인자(`App::check_output`·`DownloadManager::check_output`·`OutputQuery.range`·command·`api.ts` `CheckOutputArgs.range`)를 더했다. `JobRecord.range: Option<TimeRange>`는 `serde(default, skip_serializing_if)`라 `JOBS_VERSION`은 1 그대로이고 옛 레코드는 구간 없는 작업이다.
    2. **원값을 기록하고 정규화는 하지 않는다.** 셸은 영상 길이를 모른다(`EnqueueRequest`에 길이가 없다). 사용자 입력 원값(끝 없음은 `None`, 초 미만 그대로)을 `JobRecord.range`에 적고 코어 요청·sidecar 비교에는 그 값이 그대로 간다(`u64::MAX` 같은 센티널 없음). `DownloadManager::enqueue`의 `validated_range`가 값을 바꾸지 않는 형 변환 한 번이다. 재개 요청(`to_request`)과 `owner()`(`partial_bytes`·`same_owner`)는 같은 필드를 쓴다.
    3. **재검증은 길이 없이 되는 것만(R42·R43).** 방식이 `LiveRewindHls`가 아니면(클립·일반 VOD·생방송) `invalidInput`, 끝이 있고 시작 ≥ 끝이어도 `invalidInput`. 시작이 길이를 넘는지·끝을 자를지는 코어 `select_range`의 `rangeOutOfBounds`가 낸다.
    4. **이름 접미사는 `check_output` 한 곳에서만 붙인다.** 코어 `naming::range_suffix`(` (H.MM.SS~H.MM.SS)`, 끝 없음 ` (H.MM.SS~)`)와 `naming::range_stem`(제목을 `sanitize_filename` 하고 `.mp4`까지 200바이트 안이 되도록 **제목 쪽을 줄인다**)을 새로 만들었다. `dl --range`의 `range_name`도 이 함수를 쓴다(중복 제거). 번호 이름은 `{제목을 줄인 것}{구간 접미사} ({n})`이다. `enqueue`는 접미사를 붙이지 않고 받은 이름을 그대로 `output_path`에 넘긴다(`output_path(check.fileName) == check.path`는 세 `Platform`으로 `tests/output.rs`가 고정한다). `OutputCheck.truncated`는 이름 그대로 두고 뜻을 "최종 이름이 입력과 다르다(잘림·정리·구간 접미사)"로 넓혔다(`ResolveCard`의 `filename.willSaveAs` 조건과 맞는다. 필드 이름은 `truncated` 그대로 둔다(②-2 리뷰에서 정했다: 바꾸면 bindings·fixture·카드가 모두 흔들리고 얻는 것이 이름뿐이다). 디자인 시스템 `patterns.md` 파일 이름 행·와이어프레임 주석도 같은 뜻과 실제 키 `filename.willSaveAs`로 고쳤다).
    5. **`partialSame`·`partialOther`가 구간을 본다.** `partial_info`가 `Sidecar::same_job(…, range)`로 비교한다. 같은 이름·다른 구간(접미사가 같은 초 미만 차이 등)은 `sameJob = false`다. `conflict.partialOther` 문구를 R4대로 "조건이 다른 받다 만 파일이 있어요. 지우고 처음부터 받아요."로 고쳤다(`ko.ts`, `content.md` §15.1 행, `patterns.md` 카드 안 경고 행). 이 경고를 단언하는 e2e·갤러리 장면은 없어(`grep`) 기준선은 그대로다.
    6. **가짜 백엔드.** `app/e2e/mock/backend.ts`의 `check_output`이 `range`가 있으면 접미사를 붙인 이름과 `truncated: true`를 돌려주고, `enqueue`가 `JobDto.range`를 채운다(번호 이름 흉내는 없다).
    7. **리뷰 반영.** `EnqueueRequest.range`는 `#[ts(optional = nullable)]`라 `range?: TimeRangeDto | null`이다(`CheckOutputArgs`와 같아 ②-3 카드가 같은 값을 둘에 넘긴다). `DownloadManager::check_output`도 `validated_range`를 거쳐 `enqueue`가 거부할 구간(일반 VOD·시작 ≥ 끝)에는 `invalidInput`을 낸다. app.md 본문 §8.3 477행·§9 837행의 옛 `partialOther` 문구("다른 화질로 받다 만 파일이…")는 `content.md` §15.1이 대체한다(구현 중 변경 67). 이제 `!same_job`은 화질뿐 아니라 구간 차이(초 미만 포함)도 뜻한다. 옛 앱으로 내리면 구간 작업은 sidecar v2 불일치로 `.part`가 지워지고 전체 받기로 다시 받는다(`recording_id`와 같은 선례, 수동 다운그레이드에서만 생기고 데이터 손실은 없다).
    - 테스트: `crates/core/src/naming.rs`(`range_*`, 세 `Platform`), `crates/shell/tests/output.rs`(접미사 한 번·세 `Platform` 왕복·긴 제목·번호 이름·같은 이름 다른 구간 `partialOther`·끝 없음 행), `manager_range.rs`(원값 기록·재검증·재개 요청·`jobs.json` 왕복·옛 레코드), `dto_json.rs`, 프런트 `api.test.ts`.

81. **(기능 ① 편집자 위임 ①-5, 2026-10-16) 설정의 편집자·맡은 채널 행, 막힌 카드의 [다시 불러오기], 메타 조각.** 번호는 #123(②-2)이 80을 쓰므로 81이고 머지 순서로 맞춘다. (가) **화면 범위**: 설정 › 계정에 편집자 머리 행(상태 하나 + [초대 주소 만들기] secondary sm, 만든 직후 같은 행이 펼쳐져 읽기 전용 주소 칸 + [주소 복사])·편집자마다 행([편집자 빼기] ghost sm)·맡은 채널이 있을 때만 머리 행 + 채널마다 행([편집자 그만두기]), 막힌 카드의 둘째 문장·[다시 불러오기], 카드 메타 조각 `delegated.title`, 홈 빈 상태 `list.empty.scopeDelegated`, 로그인 거부 화면 한 줄 `auth.denied.editorHint`. 새 디자인 시스템 컴포넌트는 없고(Button·Notice·FieldRow·TextField·Skeleton) 배너·대화상자·메뉴 항목·Badge·채움 버튼도 더하지 않는다. 늘 보이는 새 요소는 편집자 행(+맡은 채널 행)·막힌 카드의 한 문장과 [다시 불러오기]·메타 조각 셋이다. (나) **지연 빼기 중 계정 전환(79 (하) ③을 닫는다)**: command 인자는 그대로(Rust 변경 0), 프런트 두 겹이다. ① `auth-changed`로 계정이 바뀌거나 로그인 상태를 벗어나면 `EditorsStore.onAuth`가 대기 중인 빼기를 보내지 않고 토스트를 닫는다(`checking`은 지나가는 상태라 대기 중인 빼기를 그대로 둔다. `checking` 중에 토스트가 닫히면 보내기를 판단하지 않고 미뤄 두었다가(행은 숨긴 채) 같은 계정으로 `signedIn`이 돌아오면 보내고(②의 대조를 한 번 더 거친다) 다른 계정이나 로그인 밖이 되면 버리고 행을 되돌린다, (하) ③) ② 토스트가 닫혀 보내기 직전에 지금 `auth.status`가 같은 계정(`signedIn` ∧ 같은 `channelId`)인지 동기로 다시 본다. 셸은 `authed` 진입 때 세대를 묶어 그 뒤의 전환은 이미 막으므로(79 (파) ①) 남은 창은 "셸이 B 로그인을 마친 순간 ~ 웹뷰가 그 `auth-changed`를 받는 순간"(같은 프로세스 안 IPC, 수 ms)에 토스트 타이머가 끝나는 경우뿐이고, 그때도 B의 편집자 목록에 같은 ID가 없으면 Worker 404 → `confirm_gone`(79 (하) ①)로 아무것도 바뀌지 않는다. 인자를 늘리면 bindings·ipc 테스트·tauri 빌드가 따라오는데 얻는 것이 이 ms 창뿐이라 하지 않았다. (다) **`not_enabled`(옛 Worker) = 아직 쓸 수 없음**: 만들기·빼기·그만두기 실패 줄을 `editors.notReady` 한 키로("로그인 서버가 아직 이 기능을 준비하지 못했어요. 잠시 뒤 다시 시도해 주세요.")  같은 자리(inline danger)에 이유만 바꾼다. 셸이 `unsupported`로 주고(79 (마)), release.yml은 앱 매니페스트 promote 뒤 Worker를 배포하므로 "잠시 뒤"가 사실이다. (라) **막힌 카드 Notice**: 안에는 [다시 불러오기]만 그린다(`errorCopy`의 `actions`에는 `close`도 남겨 골든은 설계대로, 카드 바닥에 [닫기]가 이미 있고 머리에 [×]도 있어 같은 동작 버튼 셋은 튄다). 본문은 한 문자열 "이 영상은 다른 채널의 영상이에요. 이 채널의 편집자라면 채널 주인에게 초대 주소를 받아 열어 주세요."로 두고(`ErrorCopy.body`가 한 문자열이고 [받기]의 `aria-describedby`가 제목+본문을 읽어야 한다. 새 ko 키 `receive.notOwn.editorHint`는 만들지 않았다) 그 아래 두 채널 행, caption `account.lastSeen`(맡은 채널의 생방송이면 없다) 순이다. [받기]의 설명 id는 Notice 루트가 아니라 제목+본문만 담은 숨은 span에 둔다(루트 id면 버튼 글자가 설명에 섞인다). (마) **도움말 L2 링크는 이번에 그리지 않는다**: `help/editors.md`·`ids.json`·Worker `/help`는 만들었지만 앱에는 L2 장치가 없다(`ErrorCopy`에 `helpId` 없음, `WebPage`에 앵커가 없다). 앵커 있는 웹 페이지 열기(Z4)는 Rust `WebPage`·bindings 변경이라 ①-6 범위로 따로 한다(ROADMAP 남은 것, UT8 전에 확인). 다음 행동은 Notice 둘째 문장이 이미 말한다. (바) 주소 칸은 `TextField readonly`(mono 아님: 컴포넌트 계약상 mono는 SecretField 전용), 낭독은 `announcer.say(t('editors.invite.made'))`. (사) **[다시 불러오기] 결과**(`ResolveStore.recheck`): 카드(`gen`)마다 한 번에 하나(single-flight, 가드는 `recheckGen === state.gen`)로 `ownership_recheck`를 부른다. 앞 카드의 늦은 요청이 새 카드의 [다시 불러오기]를 막지 않고, 늦은 응답은 `gen`이 달라 버린다. 판정이 같으면 카드를 그대로 두며(caption만 `auth-changed`로 바뀐다. caption `account.lastSeen`의 상대 시각은 카드가 열려 있는 동안 고정되고 `auth-changed`가 올 때만 다시 그린다: 계정 행 상태 줄과 같은 선례라 받아들인 범위다) 바뀌면 새 카드로 다시 그린다(`{#key gen}`: 제목 포커스·`a11y.resolved` 낭독은 카드가 한다). 네트워크 실패는 `receive.recheck.offline` 한 줄. (아) 로그인 거부 화면의 편집자 한 줄은 한 문장 "초대 주소를 열었다면 관리자가 허가할 때 편집자가 돼요."다(설계의 둘째 문장은 바로 위 `auth.denied.body`의 끝 문장과 글자까지 같아 같은 화면에 두 번 나왔다). (자) **고지 셋째 문장**: "이 앱은 로그인한 채널과 맡은 채널의 영상과 클립만 받아요."(용어집 "맡은 채널" 그대로, 설계 문구의 절반 길이). 앱 `notice.unofficial`과 Worker `copy.ts`가 바이트 동일(DC6). `EDITOR_API_PROD`를 `true`로 켠다(worker.md 107). Worker `inviteDone.refresh`("앱이 이미 열려 있다면 영상 카드의 [다시 불러오기]를 눌러 주세요.")와 앱 `action.reresolve`가 이미 일치함을 확인했다(맞춤 확인, 바꾸지 않음). (차) **네이티브 E2E 맡은 채널 받기 1회(79 (차)가 ①-5로 넘김)는 이번에 하지 않는다**: tauri 빌드를 하지 않는 환경이라 e2e-native(관찰 작업) 실패를 로컬에서 고칠 수 없다. ①-6 또는 따로 한다. (카) 날짜는 새 순수 함수 `formatMonthDay`(`dayText`): 같은 해 `10월 23일`, 다른 해 `2027년 1월 2일`. 기존 `formatDate`는 끝 마침표라 "{date}까지"가 어색하다. 오프라인에서는 [편집자 빼기]도 [편집자 그만두기]처럼 `aria-disabled` + `aria-describedby` = 계정 행 도움말이다(빼기는 토스트가 닫힐 때 보내므로 오프라인에서 누르게 두면 6초 뒤 반드시 실패한다). (타) **외부 이름 위생이 앱에 처음 들어왔다**: 편집자·맡은 채널 이름에 `cleanDisplayText`(BIDI 제어·ZWSP·BOM·소프트하이픈 제거, 줄바꿈 → 공백), 토스트·접근 이름에는 `clipGraphemes`(40자, `NOTIFY_TITLE_MAX_GRAPHEMES`), 화면에는 `<bdi>`. 영상 제목·카드 행의 채널 이름은 그대로다. (파) **테스트**: vitest — `format/format.test.ts`(`formatMonthDay`)·`when.test.ts`(`dayText`)·`format/display.test.ts`·`copy/errors.test.ts`(notOwnContent 갈래·`recheck`)·`stores/editors.test.ts`(EZ1~EZ18: 지연 빼기·되돌리기·둘째 빼기 대기열·계정 전환·로그아웃·보내기 직전 대조·실패·늦은 응답·checking 미루기(EZ16·EZ17)·openView 계정 맞춤(EZ18))·`stores/resolve.test.ts`(카드 단위 single-flight)·`jobs.test.ts`(작업 행 제목)·`components/settings/editors.test.ts`(EV1~EV11)·`components/receive/receive.test.ts`(RV1~RV10: 막힌 생방송 info 숨김 RV9, 오류 Notice [다시 불러오기] RV10)·`receive.test.ts`(메타 조각)·`auth.test.ts`(거부 `hint`)·`components/jobs/jobs.test.ts`(빈 상태). Playwright — `app/e2e/delegation.spec.ts`(D1~D12: D5는 시계를 고정해 `{days}` = 7을 보고, D12는 320폭·아주 크게 글자에서 Notice 본문 폭과 버튼 줄을 본다)와 갤러리 화면 둘(`settings-editors`·`card-not-own`), 가짜 백엔드 `fail`·`failNext`·`setDelegated`. Worker — IV16a·IV16b와 `config.test.ts`. 기준선: `design-shots`(`screen-settings*`·`screen-login-denied*`·새 두 화면)와 `design-worker`(바닥글 고지·`/help`)는 CI 실행 뒤 `node scripts/design/shots.mjs --accept <run id>`(`--target worker`)가 필요하다. (하) **리뷰 반영(2026-10-17)**: ① **막힌 생방송 카드의 info 숨김**: 소유권으로 막힌 카드(`notOwn`·`unknown`)에서는 생방송 info Notice `card.live.body`(받기를 누르면 녹화가 시작된다)를 그리지 않는다. 막힌 안내와 반대 말을 하지 않게 한다(patterns.md §1.1 규칙 1). 막히지 않은 생방송 카드에는 그대로다. ② **받기 실패 오류 Notice(notOwnContent)의 [다시 불러오기]**: `loading: resolver.rechecking`(aria-busy)을 싣고, 막히지 않은 카드에서는 recheck 실패 줄(`receive.recheck.offline` 등)을 이 Notice 안에 그린다. `errorCopy` ctx에 `delegatedCount`를 넘겨 제목이 막힌 카드 Notice와 같은 규칙을 따르고, 작업 행 제목도 `failedCopy(job, cookiesEnabled, delegatedCount)`로 같다(낭독 상태 낱말 `statusWord`의 failed는 넓히지 않았다). 판정이 같으면 오류는 그대로 둔다(서버가 마지막에 거부한 사실은 바뀌지 않는다). ③ **checking 중 미루기**: (나) ①의 괄호대로 `EditorsStore`가 `#deferred`에 미룬다. ④ **`openView` 계정 맞춤**: `openView`가 `ownerOf(auth.status)`로 지금 계정을 잡고 `#owner`와 다르면 `onAuth`를 먼저 부른다(App effect보다 먼저 돌아도 응답을 버리지 않는다). `AccountSection`은 `signedIn` 여부 대신 로그인 채널 ID가 바뀌는지를 보고 다시 읽는다(설정이 열린 채 A → B 직행). ⑤ **Notice 버튼 줄바꿈 규칙**: 동작 버튼이 있는 Notice는 본문 열에 최소 폭 `min(100% − --icon-md − --space-8, 12 × --text-body)`를 준다(`design/ui.css` 원천, 앱·Worker 생성물). 320폭·아주 크게 글자에서 본문이 한 글자씩 세로로 쪼개지던 것을 고쳐 components.md §2.12의 "좁으면 아래 줄"을 실제로 지킨다. 동작 버튼이 있는 모든 Notice에 걸리므로 좁은 폭·큰 글자 기준선이 바뀔 수 있다. ⑥ **`delegated.help`**: "맡은 채널의 영상과 클립도 받을 수 있어요."(옛 "이 채널의…"는 머리 행에서 가리키는 채널이 없었다). ko.ts·content.md §15.1·patterns.md·delegation.md §5.6·§7을 함께 고쳤다. (거) **리뷰 반영 둘째(2026-10-17, 화면 수명·늦은 응답·포커스)**: ① **설정 밖에서 실패한 지연 빼기**: `openView`가 실패 줄(`rowError`·`leaveError`)을 지우지 않고 `closeView`만 지운다. 설정을 떠난 뒤 토스트가 닫혀 회수가 실패하면 그 행이 돌아오고 실패 줄이 남아 다음 설정 진입에 그 행 아래 inline danger로 보인다(본 뒤 닫으면 지운다). 토스트로 알리지 않은 것은 `editors.remove.failed`가 두 문장이라 토스트에 그대로 쓸 수 없고(content.md §3.2 토스트 한 문장) 새 한 문장 키를 더하는 것보다 delegation.md §4.4의 "다음에 설정을 열면 행이 그대로 보인다"(앱 종료 때와 같은 성질)에 맞추는 것이 가장 작아서다. ② **초대 응답은 화면 세대에 묶는다**: `EditorsStore`의 `#viewGen`을 `closeView`·계정 바뀜에 올리고 `createInvite`는 시작 때의 세대·계정이 둘 다 같을 때만 주소·실패 줄·낭독을 적용한다. `closeView`가 `inviting`도 내리고 앞 요청의 `finally`는 세대가 같을 때만 내리므로, 닫았다 다시 연 화면의 새 요청이 막히거나 표시가 꺼지지 않는다. 지연 빼기 전송(`#send`)에는 세대를 걸지 않는다(①이 그 결과를 보존해야 한다). ③ **늦은 목록이 회수 성공을 덮지 않는다**: 읽기를 시작할 때 비우는 `#goneEditors`·`#goneDelegated`(같은 ID가 양쪽에 있을 수 있어 따로)에 빼기(지연·즉시)·그만두기 성공을 더하고, 목록을 적용할 때 걸러 낸다. 성공 때 `#loadSeq`를 올려 응답을 버리는 방법은 `dto`가 없을 때(auth에서 온 맡은 채널만 있을 때) `load`가 `loading`에 남아 쓰지 않았다. 다음 읽기는 새 목록을 그대로 믿는다(같은 ID가 다시 편집자가 됐을 수 있다). ④ **[복사했어요]는 복사한 주소에 묶는다**: `copied` 불리언 대신 `copiedUrl`을 쥐고 지금 주소와 같을 때만 라벨을 바꾼다. 다시 만들면(앞 주소는 무효, delegation.md §4.2) 곧바로 [주소 복사]로 돌아간다. ⑤ **비동기 성공 뒤 포커스**: [편집자 그만두기]·기다리는 편집자 빼기의 응답 뒤 다음 행 포커스 이동은 지금 포커스가 body(또는 없음)일 때만 한다(사라진 행의 포커스는 body로 떨어진다). 기다리는 사이 사용자가 옮긴 포커스는 빼앗지 않는다(`JobList.svelte`의 F-4 복구와 같은 규칙, [되돌리기] 복귀도 같은 검사를 `focusRowButton` 한 곳으로 모았다). 테스트: `stores/editors.test.ts` EZ19~EZ22, `components/settings/editors.test.ts` EV12~EV15. command·DTO·문구는 그대로라 가짜 백엔드·Playwright spec은 바꾸지 않았다. ⑥ **알려진 한계**: 설정을 닫았다가 다시 열 때 앞의 초대 요청이 refresh 재전송 경로에 있으면 두 번째 초대가 먼저 발급될 수 있다. 다시 만들면 복구, 근거 crates/shell/src/auth/service.rs authed 루프. ⑦ **후속(커밋 a926983 다음)**: dto가 없어 행이 auth-changed 뒤에야 사라지는 그만두기 경로는 응답 때 포커스가 그 행에 있었으면 기억해 두었다가 행이 사라질 때 body이면 다음 행으로 옮긴다(EV13 추가 둘). 주소 복사는 기다리는 사이 주소가 바뀌면 낭독하지 않는다.
82. **(생방송 사후 점검 ⑤-F3, 2026-10-16, 브랜치 `feat/live-end-reason`, core.md 65, 결정 L8) 끝난 녹화 행에 끝난 이유와 [다시 녹화]를 보인다.** 번호는 머지 순서로 맞춘다(①-5가 81을 쓰려 한다. 먼저 머지되는 쪽에 따라 다시 매긴다).
    1. **셸.** `JobRecord.live_end`(jobs.json 선택 필드, `JOBS_VERSION` 1 그대로, 모르는 값은 `None`으로 읽는다)와 `JobDto.liveEnd`(`LiveEndDto { reason: ended | stopped | restarted | other, gaps: number | null }`, 늘 직렬화·없으면 null)를 더했다. `finish`의 완료 갈래에서만 채우고 `start()`가 지운다. 앱을 다시 켜도 보인다.
    2. **화면.** 완료된 생방송 행의 상태 줄 끝에 놓친 조각(있을 때만, `job.live.gaps`), 본문 줄에 끝난 이유 한 문장(`job.live.end.{ended,stopped,restarted,other}.body`, 완료 행의 상태 줄에는 늘 ✓·⚠ 아이콘이 있으므로 아이콘 폭만큼 들여쓴다, 디자인 시스템 patterns.md §10.3), `restarted`면 동작 줄에 [다시 녹화](ghost, 아이콘 없음)를 더한다. 옛 기록(`liveEnd` 없음)·VOD는 그대로다. 새 컴포넌트·배너·대화상자는 없다(본문 줄은 기존 `job-body` 문단).
    3. **[다시 녹화].** `reresolve`와 같은 동작이다(주소를 입력줄에 넣고 불러온다 → 생방송 카드 → 사용자가 [받기] → 기존 `enqueue`·소유 판정·번호 이름). 새 셸 command가 없다. 설계 초안의 "방송이 아직 중이면"은 뺐다: 끝날 때와 앱을 다시 켠 뒤에는 방송 상태를 모르고, 방송이 끝났으면 카드가 기존 `notLive` 안내를 보인다.
    4. **`stopped` 문구.** `stopped`는 [녹화 마치기]뿐 아니라 앱 닫기(`quit`·창 닫기 확인의 [녹화를 마치고 닫기])와 생방송 `pause`도 `live_stop`을 쓰므로(`StopReason::Finish`) 문구가 버튼 이름을 말하지 않는다("직접 녹화를 마쳤어요.").
    5. **ADR 없음.** [다시 녹화]는 시작 버튼이 아니라 다시 불러오는 동작의 라벨이고 시작은 카드의 [받기]다. 명사 "녹화"는 D63 범위 안이다(디자인 시스템 README §7.1 "문구 하나"). content.md §4 용어집 행의 예시에 더했다.
    6. **그대로 둔 것.** OS 알림("다운로드를 마쳤어요")·LiveAnnouncer 문장·Dock 집계. 끝난 이유가 모르는 값이면(뒤 버전이 더한 이유) 본문이 없는 옛 기록처럼 보인다.
    7. **테스트.** 셸 `manager_live.rs`(`stop_job_finalizes_recording`·`restarted_live_end_survives_reopen`·`vod_completion_has_no_live_end`)·`jobs.rs`(옛 레코드·왕복·모르는 이유)·`dto_json.rs`, 프런트 `jobs.test.ts`(상태 줄·본문·버튼 표)·`components/jobs/jobs.test.ts`([다시 녹화]가 주소를 다시 불러옴), 웹 E2E `live.spec.ts`.
    8. **알려진 한계(이번에 고치지 않았다).** ① 위 core.md 65의 7: `Skipped` 뒤 [덮어쓰고 받기]로 같은 `.part`를 저장하면 기록의 끝난 이유와 놓친 조각 수가 `Other`/`None`으로 바뀌고, 재시작 안내와 [다시 녹화]도 사라진다(녹화 파일은 보존). ② 다운그레이드: `liveEnd` 필드가 없는 옛 앱이 시작 때 `jobs.json`을 다시 저장하면 `liveEnd`가 사라진다. `JobRecord`에 모르는 필드를 보존하는 장치가 없기 때문이다. 목록과 파일은 유지되고 읽기 호환은 된다.
83. **(기능 ① 편집자 위임 ①-6 후속, 2026-10-17, 브랜치 `test/native-e2e-delegated`) 네이티브 E2E에 맡은 채널 영상 받기 1회를 더한다.** 79 (차)·81 (차)가 미룬 것이다. 번호는 머지 순서로 맞춘다.
    1. **흐름.** 본인 영상 받기가 끝난 뒤, 남의 영상 확인 앞에 둔다: 맡은 채널 영상 주소 → [불러오기] → 카드에 그 채널 이름과 메타 조각 "맡은 채널"(`metaParts`, 셸 판정 `delegated`의 화면 증거)이 보인 뒤에 [받기] → 목록 항목 둘이 모두 "완료". 본인 영상 카드가 남은 동안 버튼을 누르지 않게 카드가 바뀐 것을 먼저 기다린다. 목록 순서는 보지 않는다.
    2. **seam은 Rust에 두지 않았다.** 맡은 채널 상태는 실제 로그인 경로 그대로 Worker 스텁이 준다: `startWorker({ delegated: [DELEGATED] })`가 redeem 묶음과 `/api/me`의 `delegatedChannels`에 그 채널을 싣는다(79 (차)가 준비해 둔 옵션). 원소는 실제 Worker `tokenBundleJson`과 같은 두 키(`channelId`·`channelName`), `/api/me`는 `since`를 더한다(`worker/src/http/session.ts`와 대조). 그래서 `e2e.rs`에 세션·맡은 채널을 주입하는 seam이 필요 없고, `release-hygiene`·`hygiene-seed`가 보는 E2E 전용 코드도 늘지 않는다. `tests.app_e2e` 테스트 수도 그대로다(Rust 변경 없음).
    3. **fixture.** `e2e-fixture-server.mjs`가 같은 HLS info에서 영상 번호·채널 ID·채널 이름만 바꾼 맡은 채널 영상(`DELEGATED_VIDEO_NO`·`DELEGATED_CHANNEL_ID`(소문자 hex 32자, 셸 `token::is_channel_id`를 지난다)·`DELEGATED_CHANNEL_NAME`)을 준다. 변형은 `variantVideoInfo` 하나이고 남의 영상(`otherVideoInfo`)도 그것을 쓴다. 바꿀 문자열이 없으면 throw한다.
    4. **판정.** 결과 `.mp4`가 정확히 둘(본인 채널 이름·맡은 채널 이름이 든 것 하나씩, 남의 채널 이름이 든 것 없음), 둘 다 init‖seg0‖seg1과 sha256·크기가 같음, fixture 서버가 맡은 채널 영상 info도 받음. `/api/me` 횟수는 보지 않는다(판정 직전 확인 시점이 OS마다 다르다). 계정에 맡은 채널이 생겼으므로 뒤따르는 남의 영상 카드 안내는 맡은 채널이 있을 때의 문구 "내 채널이나 맡은 채널의 영상만 받을 수 있어요"(`copy/errors.ts` `notOwnContent`)를 기다린다(첫 CI에서 옛 문구를 기다리다 시간 초과).
    5. **테스트.** `scripts/ci/e2e-native.test.mjs`(판정 표: 하나만·본인 둘·남의 영상·셋·해시 없음·맡은 채널 info 누락), `e2e-fixture-server.test.mjs`(맡은 채널 info·경로·스텁 원소 모양). 실제 흐름은 PR CI `e2e-native (linux)`·`(windows)`가 돌린다(macOS에는 WebDriver가 없다).
84. **(기능 ① 편집자 위임 ①-6 Z4, 2026-10-17, 브랜치 `feat/help-anchor-link`) 오류 L2 도움말 링크: 앵커 있는 웹 도움말 열기.** 81 (마)가 미룬 것을 닫는다. 번호는 머지 순서로 맞춘다. (가) **셸 계약**: `open_web_page(page, anchor?)`에 선택 인자 `anchor: HelpId`를 더했다. `HelpId`는 `help/ids.json`의 `ids`와 같은 닫힌 enum(kebab-case, `cookie`·`disk-full`·`install-mac`·`install-windows`·`login-browser`·`report`·`windows-old-app`·`editors`)이고 ts-rs로 `bindings/HelpId.ts`가 된다. 주소는 `{origin}/help#<id>`이고 Worker `/help`가 주제마다 `h2 id`를 단다(`reading-view.ts`, D51 "앵커 id는 추가만"). 앵커는 `help`에만 붙는다: 다른 페이지에 붙이면 `invalidInput`이고 브라우저를 열지 않는다. 집합 밖의 id(`terms`·`Editors`·`editors#x`·`../privacy`)는 command 역직렬화에서 거부된다(모르는 `page`와 같은 선례라 `AppError`가 아니라 문자열 오류이고 프런트는 `internal`로 받는다. 화면은 `HelpId` 타입만 넘기므로 닿지 않는 길이다). `WebPage`는 단위 enum 그대로라 기존 호출(`{page}`)·macOS 도움말 메뉴(`anchor` 없음)는 바뀌지 않는다. command 이름이 같아 AuthGate 허용 목록·`command_names.rs`는 그대로다. (나) **집합 대조**: `crates/shell/tests/dto_json.rs`가 `help/ids.json`을 읽어 `HelpId::ALL`과 같은지 본다(한쪽만 고치면 깨진다). 프런트 `errors.test.ts`는 링크하는 주제가 `ids.json`에 있고 주제 이름이 `help/<id>.md` 첫 제목과 같은지 본다. (다) **어느 오류에 붙나(최소)**: `ErrorCopy.helpId`(없으면 `null`)는 지금 `notOwnContent`의 카드(R) 갈래 하나에만 `editors`다. 맡은 채널의 생방송 갈래(`delegatedLive`)는 편집자 안내가 막다른 길이라 없고, 작업 행(D)은 `job.otherChannel.body`가 맡아 없다. 주제 이름 키는 링크하는 주제만 둔다(`HELP_TOPIC` 표, 쓰지 않는 키 0 DC11): 새 오류에 helpId를 붙이려면 그 표에 주제를 더해야 컴파일된다. `diskFull`→`disk-full`·쿠키 오류→`cookie` 같은 다음 후보는 이 장치 위에 한 줄씩 더하면 된다. (라) **그리기**: Notice에 `help` prop을 더해(components.md §7 38) 동작 줄 뒤 자기 줄 `.notice-help`에 링크형 버튼(ghost sm `edge-start btn-inline`) "도움말 보기: 다른 채널의 영상 받기"를 둔다. 막힌 카드 Notice(`OwnershipNotice`)와 받기 실패 Notice(`ResolveCard`) 둘 다다. 라이브 영역·[받기]의 `aria-describedby` 숨은 span 밖이다. 누르면 `api.openWebPage('help', 'editors')`, 실패는 토스트 한 줄(개인정보 처리방침 링크와 같다, `lib/help.ts`). 문구는 content.md §15.1 `help.link.label`·`help.editors.title`. (마) 앱 번들 짧은 판·L3 "웹에서 보기"(D51)는 이번 범위가 아니다: L2가 곧바로 웹 판의 그 절을 연다.
85. **(기능 ④-4 채팅 셸, 2026-10-17, 브랜치 `feat/chat-shell`, 설계 `docs/design/features/chat.md` §4·core.md 67) 채팅 큐·작업 하위 상태·command 셋.** 번호는 머지 순서로 맞춘다(83·84가 먼저 머지돼 85로 다시 매겼다). 화면(카드 채팅 행·작업 행 조각·[⋯] 항목·D7·D2 변형·설정 두 행)은 ④-5이고 U2 결정 뒤다. 이 변경은 셸·DTO·bindings·command·가짜 백엔드와, 새 이벤트 때문에 깨지는 프런트 `jobs.apply.ts`까지만 한다. 커밋 타입은 `refactor`다(UI가 아직 `saveChat`을 보내지 않아 동작이 바뀌지 않는다).
    1. **상태.** 새 모듈 `crates/shell/src/chat.rs`: `ChatPhase`(waiting·running·paused·interrupted·completed·conflict·failed), `ChatState`(`JobRecord.chat`, `serde(default, skip_serializing_if)`·모르는 모양은 `None`으로 읽음), `ChatStateDto`(`JobDto.chat`, 늘 직렬화·없으면 null), `ChatQueue`(한 번에 하나), `SubtitleFormatTs` 미러. `JobStatus`·`JOBS_VERSION`(1)은 그대로다. 설계(§4.1)에 없던 저장 필드 셋을 더했다: `durationMs`(퍼센트·자막 꼬리 컷용 영상 길이), `subtitleFailed`(core.md 66-3의 결과를 화면까지 싣는다), `restart`("처음부터"를 시작 전 앱 종료에도 지킨다). `partialBytes`는 `serde(skip)`이고 reconcile·매니저가 `chat_partial_bytes`로 다시 센다.
    2. **영상 길이.** `EnqueueRequest`·`JobRecord`에는 길이가 없다(80-2와 같다). 채팅 태스크가 처음 돌 때 `Backend::resolve`로 한 번 묻고 `durationMs`에 적는다(다음 이어받기는 묻지 않는다). 실패하면 길이 없이 받는다(퍼센트 없이 메시지 수만, P-1). 계약 필드를 늘리지 않으려고 이 조회를 택했다. 비용은 채팅마다 한 번의 `resolve`(info, 일반 VOD는 MPD 하나 더)이고, 로그인 빌드의 `fetch_chat`은 소유 판정 캐시가 비었을 때 같은 컨텐츠를 한 번 더 조회할 수 있다. "처음부터"(`restart`)는 코어가 `.part`를 연 뒤 내는 첫 진행에서 내리고 저장한다(13 ②, 길이 조회 중·열기 전 실패에는 남는다). 진행 퍼센트는 `cursor/duration` 정수 내림·99 상한이고 뒤로 가지 않는다(P-4). 진행 틱은 `JobEvent::Chat`만 보내고 `jobs.json`은 단계가 바뀔 때만 쓴다.
    3. **실행.** `finish`의 완료 갈래에서 채팅이 `waiting`이면 줄 세우고, 건너뜀 갈래에서는 `waiting` 채팅을 지운다(§4.3). 태스크는 영상과 같은 모양이다(세대 `run`, 멈춘 이유 `ChatStop` Pause·Quit·Remove, 안쪽 태스크로 패닉 격리, 잠금 안에서 이벤트). 영상 슬롯·생방송 lane과 따로 세고, 종료 중(`scheduler_enabled = false`)에는 시작하지 않는다. 채팅 실패는 `chat.error`에만 남고 영상은 완료 그대로다. 로그에는 메시지 수·오류 종류만 남는다.
    4. **이벤트.** `JobEvent::Chat { id, chat }`(다섯째 변형). 앱의 알림(`sink.rs`)은 `Status`만 보므로 채팅으로 OS 알림이 뜨지 않는다. 잠자기 방지(`status.rs busy_count`)는 받는 중인 채팅도 세고, 창 닫기 확인(`running_count`)은 세지 않는다(§4.2).
    5. **재시작·자동 이어받기.** reconcile: `running` → `interrupted`, 영상 완료인데 `waiting` → `interrupted`, 영상 미완료 `waiting`은 그대로. `resume_interrupted_where(keep)`가 같은 거르기로 `interrupted` 채팅도 줄 세우므로 로그인 없는 빌드(열 때)와 로그인 빌드(`on_auth_status`) 둘 다 영상과 같은 자리다. ~~**맡은 채널 작업의 둘째 깃발(`resume_delegated_interrupted`, 79 (아))은 채팅을 줄 세우지 않는다**(작업마다 컨텐츠 재판정을 하는 길이라 fail closed로 둔다. 사용자가 [⋯] › "채팅 이어받기"로 받는다).~~ → 86-4에서 바꿨다(같은 재판정 뒤 줄 세운다). `quit`은 채팅 태스크를 같은 기한 안에서 멈춰 `interrupted`로 저장하고 `cancel_quit`이 되살린다.
    6. **정리(§4.3).** `Job::clearable`은 채팅이 대기·받는 중이거나 받다 만 채팅 파일(`partialBytes`)이 있는 완료 작업을 뺀다(완료 지우기·자동 정리 둘 다). `remove`는 그런 완료 작업의 채팅을 멈추고(잠금 밖에서 기다림) `discard_chat_partial`로 채팅 `.part`·sidecar·자막 임시 파일을 지운 뒤 레코드를 지운다. 영상과 완성 파일은 그대로이고, 지우지 못하면 오류와 함께 채팅을 `paused`로 남긴다. 영상 "처음부터"(`resume(restart)`)는 `run_download`의 지우기 갈래에서 받다 만 채팅도 지우고(실패해도 영상은 받는다) 채팅을 `restart`로 둔다. 프런트 `isClearable`·`removeRoute`의 같은 조건은 ④-5다.
    7. **enqueue 가드.** `saveChat: true`인데 컨텐츠가 영상(Video)이 아니거나(클립·생방송) 구간이 있으면 `invalidInput`(`DownloadManager::enqueue`, `validated_range` 옆). 구간 작업은 ②가 먼저 머지돼 있어 ④가 상호 규칙을 건다(chat.md §12.1): 셸은 거부하고, 카드 채팅 행 숨김은 ④-5다. 채팅의 자막 형식은 받기 시점의 설정(`JobDefaults.chat_subtitle`), 덮어쓰기는 요청의 `onExisting`이다.
    8. **`check_output`.** command에 선택 인자 `saveChat?`·`chatSubtitle?`(없으면 설정 값)을 더하고 `OutputCheck.conflictNames`(실제로 덮어쓸 이름: 채팅이면 자막 → 기록 → 영상, 아니면 영상)를 더했다. `exists`는 `conflictNames`가 비지 않음이다. 번호 이름은 영상·`.part`와 그 번호의 자막·기록·기록 `.part`가 모두 빈 첫 번호다. 다른 형식의 자막은 덮어쓰지 않으므로 충돌이 아니다.
    9. **command 셋**(`command_names.rs`·`commands.rs`·`generate_handler!`·`capabilities/default.json`, `gate.rs`는 그대로라 로그인 필요, `tests/ipc.rs` 거부 수 26 → 29). `check_chat_output(id, subtitle)` → `ChatOutputCheck { conflictNames }`(자막 → 기록, 완료된 영상 전체 받기가 아니면 `invalidInput`). `fetch_chat(id, restart, onExisting)`: `App::fetch_chat`이 `resume_job`과 같은 순서로 간다(로그인 없는 빌드는 판정 없음, 쓰면 `chat_content`로 대상 확인(완료·영상·구간 없음, 아니면 판정 전 `invalidInput`) → 잠금 밖 `OwnershipGate::admit_checked`(거부면 `note_channel`) → `start_chat`이 잠금 안에서 같은 컨텐츠인지 보고 채널을 고쳐 쓴다, worker.md 86 (가)). `start_chat`은 영상 파일이 없으면 `invalidInput`, 이미 대기·받는 중이면 멱등이다. 자막 형식은 받다 만 채팅을 이어받으면(`restart` 아님, `.part` 있음) 처음 고른 형식, 그 밖(처음·다시 받기·처음부터)은 지금 설정이다(형식을 바꾸려면 "다시 받기", chat.md §1.2). `restart`는 덮어쓰기 동의가 아니다. `check_chat_output`의 `subtitle`은 프런트가 같은 규칙으로 고른다. `pause_chat(id)`: 받는 중이면 멈춰 `paused`, 대기 중이면 줄에서 빼 `paused`, 채팅이 없으면 `invalidInput`.
    10. **설정.** `SettingsDto.saveChat`·`chatSubtitle`, `SettingsPatch`의 같은 두 키(core.md 67-1). 카드가 마지막 선택을 `update_settings`로 저장하는 것은 ④-5다.
    11. **프런트·가짜 백엔드.** `jobs.apply.ts`에 `chat` 갈래(그 작업의 `chat`만 바꾸고 영상 상태·진행률·퍼센트 지도는 그대로, 모르는 id는 버림). `api.ts`에 `checkChatOutput`·`fetchChat`·`pauseChat`과 `CheckOutputArgs.saveChat?`·`chatSubtitle?`. 가짜 백엔드는 설정 두 키, `conflictNames`(시나리오가 주지 않으면 겹친 영상 하나), `enqueue`의 `chat`(같은 가드), 세 command(채팅 수집·충돌은 흉내 내지 않는다)를 더했다.
    12. **알려진 한계.** ① 다운그레이드: `chat`을 모르는 옛 앱이 `jobs.json`을 다시 저장하면 채팅 상태가 사라진다(82-8 ②와 같다, 목록·파일은 그대로). 받다 만 채팅 파일은 남고 새 앱의 [⋯]에서 다시 받으면 처음부터다. ② ~~`cancel_quit` 뒤 기한을 넘긴 채팅 태스크가 늦게 끝나면 되살린 대기 상태를 `interrupted`로 덮을 수 있다~~ → 14 ③에서 고쳤다.
    13. **Codex PR #141 반영.** ① **채팅 중 출력 예약.** 영상은 완료(활성 아님)인데 채팅이 대기·받는 중이면 출력을 아무도 예약하지 않아, 같은 출력에 다른 영상을 덮어쓰며 받는 작업이 받아들여지고 바뀐 영상 옆에 원래 영상의 채팅·자막이 놓일 수 있었다. `Job::collects_chat`(완료 + 채팅 대기·받는 중)을 `uses_output`에 넣어 `enqueue`·다시 줄 세우기·`check_output`의 `duplicateJobId`·`remove`의 경로 판정이 같은 규칙을 본다. 완료가 아닌 작업의 대기 채팅은 영상 상태가 예약을 정하고, 멈춘·실패한 채팅은 예약하지 않는다(다른 영상이면 코어가 sidecar를 보고 처음부터 받는다). `start_chat`도 같은 출력을 다른 작업이 쓰고 있으면(`active_with_output`, 자기 제외) `duplicateOutput`으로 거부하고 상태는 그대로다. 끊긴(`interrupted`) 채팅도 예약하지 않으므로 그 사이 다른 영상이 들어올 수 있다. 자동 이어받기·`cancel_quit`은 영상을 먼저 줄 세운 뒤, 같은 출력을 다른 작업이 쓰고 있으면(`State::chat_output_taken`) 그 채팅을 되살리지 않고 `interrupted`로 둔다(영상의 `blocks_requeue`와 같은 미룸, [⋯]에서 다시 받으면 `start_chat`이 판정한다). ② **"처음부터" 의도.** 앞서 코어 호출 직전에 `restart`를 내려, 코어가 `.part`를 비우기 전에 실패하면(`FileLocked`·취소) `restart = false`가 저장되고 다음 이어받기가 옛 커서로 이어 갔다. 코어는 `ChatPart::open`(비우기 포함)이 성공한 뒤에만 시작 진행을 한 번 낸다(core.md 66.10, 그 앞의 실패는 진행이 없다: core.md 67.4). 그래서 셸은 그 첫 진행 콜백에서 `restart`를 내리고 곧바로 저장한다. 진행을 흉내 내지 않는 Backend를 위해 `Ok` 결과(완료·겹침)에서도 내린다. 코어 코드는 바꾸지 않았다(계약을 고정하는 코어 테스트만 더했다). `begin_collect`는 없앴다. ③ **함께 쥔 채팅 `.part`.** 멈춘 채팅은 출력을 예약하지 않으므로 같은 영상·출력의 두 기록이 받다 만 채팅 `.part`·sidecar 하나를 함께 가리킬 수 있다(둘째 기록의 채팅이 첫째의 `.part`를 이어받는다). `State::chat_part_shared`(같은 출력의 다른 기록, 지우는 중 제외, `ChatState::holds_files`)가 참이면 `remove`는 채팅 파일을 지우지 않고 레코드만 지운다. 영상 "처음부터"(`run_download`의 채팅 지우기)도 같은 판정으로 건너뛴다(채팅은 코어가 다음에 처음부터 비운다).
    14. **Codex PR #141 2차 반영.** ① **대체된 출력의 채팅 거부.** A 완료 → 다른 영상 B가 같은 출력을 덮어쓰며 받아 완료(채팅 없음)하면 B는 더는 출력을 쥐지 않아(활성 아님), A의 채팅만 받기가 `is_file()`·`active_with_output`을 통과해 B 영상 옆에 A의 채팅·자막을 썼다. 자동 이어받기·`cancel_quit`의 `chat_output_taken`도 같았다. 새 필드 없이 "같은 출력의 가장 최근 완료 기록"으로 판정하는 안을 먼저 보았지만, B는 채팅이 없어 완료 지우기·자동 정리(`clearable`)로 기록이 사라지면 A가 다시 주인처럼 보인다(A는 받다 만 채팅 파일이 있어 남는다). 그래서 `JobRecord.output_replaced: bool`(`serde(default, skip_serializing_if = Not::not)`, `JOBS_VERSION` 그대로, DTO에는 내지 않는다)을 더했다. `finish`의 완료 갈래가 자기 표시를 지우고 같은 출력(`output_key`)·다른 컨텐츠인 완료 기록에 표시를 단다. 표시가 있으면 `chat_target`이 `invalidInput`("영상 파일이 다른 영상으로 바뀌어 채팅을 받을 수 없습니다", `start_chat`·`check_chat_output`·`chat_content` 모두), `chat_output_taken`이 참(자동 이어받기·`cancel_quit`은 `interrupted`로 둔다), `chat_pump`는 시작하지 않는다. 사용자가 파일을 손으로 바꾼 것은 보지 않는다(코어 sidecar가 다른 영상 `.part`는 처음부터 받는다). ② **종료가 일시정지를 덮지 않는다.** `pause_chat`이 취소했지만 아직 끝나지 않은 실행에 `quit`이 `ChatStop::Quit`을 덮어써 `interrupted`가 되고 자동 재개됐다. `quit`은 사용자 이유(Pause·Remove)가 있으면 그대로 두고 `quit_stopped_chat`에도 넣지 않으며, 기한을 넘긴 경우의 저장도 그 이유면 `paused`다. ③ **끝나지 않은 옛 실행 뒤의 재개.** 기한을 넘긴 채팅 뒤 `cancel_quit`이 `waiting`으로 바꿔도 `ChatQueue::push`가 아직 도는 id라 무시했고, 옛 실행이 `Cancelled`로 끝나면 `interrupted`로 되돌려 재개가 사라졌다. `ChatRun.requeue`(재개 의도)를 두어 도는 id의 `push`는 의도만 남기고, `finish_chat`이 Quit + 의도면 `waiting`으로 두고 줄 세운다. `ChatQueue::remove`·`quit`은 의도를 지우고, 그 사이 `pause_chat`(대기 갈래)은 옛 실행의 이유를 Pause로 바꾼다. 옛 실행이 완료·실패로 끝나면 그 결과가 남는다. ④ **지우기 실패의 대기 채팅.** `remove`가 줄에서 먼저 빼고 받다 만 파일 삭제가 실패하면 `waiting`으로 남아 영영 돌지 않았다. 실패 갈래에서 `running`처럼 `waiting`도 `paused`로 둔다.
    15. **Codex PR #141 3차 반영.** ① **출력 예약·정리 보호는 살아 있는 실행에 묶는다.** 사용자가 일시정지한 채팅이 종료 기한을 넘기면 `paused`(사용자 이유 없으면 `interrupted`)로 표시되는데 `collects_chat`이 `waiting`·`running`만 보아 예약이 풀렸고, `cancel_quit` 뒤 같은 출력에 다른 영상을 덮어쓰며 받는 작업이 옛 실행이 아직 쓰는 MP4 옆을 가져갈 수 있었다. `Job.chat_alive`(저장하지 않음)를 `start_chat_task`가 켜고 `finish_chat`이 `ChatRun`을 꺼낼 때 끈다. `collects_chat`은 `chat_alive`이거나 (완료 ∧ 대기·받는 중)이고, `clearable`도 `chat_alive`면 빠진다. ② **기한을 넘긴 채팅 핸들을 되돌린다.** `quit`이 채팅 핸들을 지역 목록에서 버려(영상 핸들은 되돌렸다) `cancel_quit` 뒤 `remove`가 옛 실행을 기다리지 못하고 잠긴 `.part`를 바로 지우려다 `FileLocked`였다. 채팅 핸들은 세대와 함께 따로 쥐고, 기한 안에 끝나지 않았으면 같은 세대의 `ChatRun.handle`로 돌려준다. ③ **자동 이어받기도 영상 파일을 본다.** `resume_interrupted_where`의 채팅 거르기에 `output.is_file()`을 더했다(`start_chat`과 같다). 완료된 영상 파일이 지워졌으면 `interrupted`로 남고(출력 폴더를 다시 만들지 않는다) 파일이 돌아오면 다음 이어받기가 줄 세운다. `cancel_quit`의 채팅 되살리기에는 걸지 않았다(종료 직전까지 쓰던 파일이다). ④ **일시정지로 끝나도 재개 의도를 따른다.** 기한을 넘긴 실행 뒤 `cancel_quit` → `pause_chat`(대기 갈래가 멈춘 이유를 `Pause`로 바꾼다) → 다시 받기면 `requeue`가 켜지는데 `finish_chat`이 `Quit`일 때만 따라 새 실행이 사라졌다. `Pause | Quit`이고 `requeue`면 `waiting`으로 줄 세운다. `remove`는 의도를 지우므로(`ChatQueue::remove`) 지우기로 끝난 실행은 그대로 `paused`다. ⑤ **대체 정체성에 구간을 넣는다.** `output_replaced` 표시가 `ContentRef`만 비교해, 같은 영상의 구간 받기가 전체 영상 출력을 덮어도 전체 영상 기록에 표시가 붙지 않아 잘린 영상 옆에 전체 영상의 채팅·자막이 놓일 수 있었다. 완료 기록의 (컨텐츠, 구간)이 다르면 대체로 본다. 가짜 Backend의 `ChatScript::stubborn`은 기다리는 동안 받다 만 기록 `.part`를 코어처럼 잠근다(②의 `FileLocked`를 재현한다). 기존 자동 이어받기 테스트 넷(켬·끔, 채널 거르기, 다른 영상이 쥔 출력 미룸, 대체된 출력 건너뜀)은 ③ 때문에 영상 파일을 만들고 시작한다(뒤의 둘은 파일 판정과 따로 자기 판정이 막는지를 그대로 본다).
    - 테스트: `tests/manager_chat.rs`(42개: 패닉 격리·이유 없는 취소·끝난 채팅 일시정지, 영상 완료 뒤 실행·이벤트 순서·요청 값, 실패해도 영상 완료, 한 번에 하나, 길이 조회·퍼센트 단조·저장, 건너뜀·실패·생방송 행, 클립·생방송·구간 거부, 일시정지·자동 이어받기 제외, 종료 → `interrupted` → 자동 이어받기 켬·끔, 채널 거르기, 정리 규칙(첫 페이지 실패 0바이트 포함)·지우기·받는 중 지우기, 겹침 → 정리 뒤 덮어쓰기 이어받기, 영상 처음부터 → 채팅 처음부터, 길이 조회 중 멈춘 "처음부터"가 남음, `start_chat` 거부 표·멱등·설정 형식·`restart` ≠ 동의, 대기 채팅 일시정지, `check_output` 충돌·번호, `check_chat_output`, 13의 여섯: 받는 중 채팅이 다른 영상 추가·미리 보기를 막고 끝나면 풀림, 다른 기록의 채팅이 받는 중이면 `start_chat` 거부, `FileLocked` 뒤 이어받기도 처음부터, 첫 진행 뒤 멈추면 이어받기, 함께 쥔 `.part`는 첫 지우기에서 남고 마지막 지우기에서 지움, 영상 처음부터도 함께 쥔 `.part`를 남김, 자동 이어받기가 다른 영상이 쥔 출력의 끊긴 채팅을 미룸, 14의 다섯: 대체된 출력의 채팅만 받기 거부(대체한 기록을 지운 뒤·다시 연 뒤에도), 대체된 출력의 끊긴 채팅은 정리 뒤 자동 이어받기에서도 건너뜀, 일시정지한 채팅을 기한 안·밖 종료가 덮지 않음, 기한을 넘긴 실행 뒤 `cancel_quit` → 옛 실행이 늦게 끝난 뒤 새 실행, 대기 채팅 지우기 실패 → `paused` 뒤 다시 받기, 15의 다섯: 기한을 넘긴 일시정지 채팅이 `cancel_quit` 뒤에도 끝날 때까지 다른 영상 추가·완료 지우기를 막음, `cancel_quit` 뒤 지우기가 옛 실행을 기다린 뒤 지움, 영상 파일이 없으면 자동 이어받기가 건너뛰고 돌아오면 줄 세움, 늦은 실행을 일시정지한 뒤 다시 받기 → 새 실행, 같은 영상의 구간 받기가 덮은 전체 영상 기록의 채팅만 받기 거부), `app_ownership.rs`(`fetch_chat` 넷: 기록이 아닌 컨텐츠로 판정·`note_channel`, 본인 영상 허용·채널 고쳐 씀, 로그아웃·미완료는 조회 없음, 로그인 없는 빌드), `jobs.rs`(옛 레코드·왕복·`partialBytes` 저장 안 함·모르는 단계), `reconcile.rs`(채팅 표), `dto_json.rs`(미러·이벤트 모양·`saveChat` 선택), 앱 `status.rs`(`busy_count`), `ipc.rs`, 프런트 `jobs.apply.test.ts`·`api.test.ts`. 구현을 깨 보았다: `clearable`의 채팅 조건 제거(정리 테스트 셋 실패), enqueue 가드 제거(거부 테스트 실패), 이벤트 갈래 없음(vitest 실패), 13: `collects_chat` 끔(예약 둘 실패)·`start_chat` 거부 제거(하나 실패)·첫 진행의 `restart` 내리기 제거(하나 실패)·`remove`·처음부터의 공유 판정 끔(각각 하나 실패)·자동 이어받기의 미룸 제거(하나 실패). 13 ②의 회귀는 수정 전 코드에서 빨간 것을 확인했다. 14의 다섯은 수정 전 코드에서 모두 빨갛고, 고친 뒤 각각 되돌려 보았다: `chat_target`의 대체 검사 제거·`chat_output_taken`의 대체 검사 제거·표시 달기 끔(각각 해당 테스트 실패), `quit`의 사용자 이유 보존 끔·기한 넘김의 `paused` 갈래 제거(일시정지 테스트 실패), `finish_chat`의 재개 의도 무시(`cancel_quit` 테스트 실패), 지우기 실패의 `waiting` → `paused` 제거(지우기 테스트 실패). 15의 다섯도 수정 전 코드에서 모두 빨갛고(①은 `duplicateOutput` 대신 받아들임, ②는 `FileLocked`, ③은 되살림, ④는 새 실행 없음, ⑤는 채팅만 받기 수락), 고친 뒤 각각 되돌려 보았다: `collects_chat`의 `chat_alive` 제거·`clearable`의 `chat_alive` 제거(각각 예약 테스트 실패), `quit`의 핸들 되돌리기 제거(지우기 테스트 실패), 자동 이어받기의 `is_file` 제거(파일 테스트 실패), `finish_chat`의 `Pause` 재개 갈래 제거(다시 받기 테스트 실패), 대체 판정의 구간 비교 제거(구간 테스트 실패). `ChatQueue` 단위 테스트가 의도 남기기·지우기를 본다.

86. **(기능 ④-4 후속, 2026-10-17, 브랜치 `fix/chat-followups`, Codex PR #141 4차 지적 둘과 3차 남은 한계) 새 받기의 채팅 "처음부터"·맡은 채널 채팅 자동 이어받기·기다리던 채팅의 영상 파일 확인.** 번호는 머지 순서로 맞춘다. 코어 쪽 후속 둘은 core.md 68이다(번호 1·2는 그쪽이라 여기서는 3부터 쓴다).
    3. **`enqueue`의 `restart`를 채팅 상태에 싣는다(4차 medium).** 새 받기(`saveChat: true`, `restart: true`)가 `ChatState::waiting`으로 `restart = false`를 만들었다. 영상 "처음부터"는 `run_download`의 지우기 갈래에서 받다 만 채팅도 지우지만, 다른 기록이 그 `.part`를 함께 쥐었으면 건너뛰고(85-13 ③) 지우기가 실패해도(잠김 등) 경고만 남기므로, 그때 새 받기의 채팅이 옛 커서를 이어받았다. 이제 `ChatState.restart = req.restart`로 시작해 코어가 `.part`를 비운다(85-13 ②대로 첫 진행에서 내린다). `requeue(restart)`가 같은 일을 하던 것과 맞췄다.
    4. **맡은 채널의 끊긴 채팅도 자동 이어받는다(4차 medium, 85-5의 제외를 뒤집는다).** 둘째 깃발은 `interrupted_where`(영상만) → `resume_job`이라 영상은 완료되고 채팅만 끊긴 맡은 채널 작업이 재시작 뒤 빠졌다. `DownloadManager::interrupted_chats_where(keep)`가 `resume_interrupted_where`의 채팅 거르기(지우는 중 아님·영상 완료·채팅 `interrupted`·영상 파일 있음·`keep`)를 함수 하나(`auto_resume_chats`)로 같이 쓰며 (작업, 그 채팅의 `onExisting`, `restart`)를 돌려준다. `App::resume_delegated_interrupted`는 영상 뒤에 이 후보마다 `fetch_chat(id, restart, onExisting)`을 부른다: `resume_job`과 같은 순서로 **컨텐츠를 다시 판정**하고(`admit_checked`, 남의 영상이면 `note_channel`로 기록을 실제 채널로 고친다) 잠금 안에서 같은 컨텐츠인지·출력이 다른 작업에 쥐였는지(`duplicateOutput`)·대체됐는지(`output_replaced`)를 `start_chat`이 본다. 실패하면 `interrupted`로 남는다(fail closed). 돌려주는 수에 채팅도 센다(본인 채널 길과 같다). 저장된 `onExisting`·`restart`를 넘기므로 덮어쓰기 동의와 "처음부터" 의도가 지켜진다. 한 가지 다르다: 받다 만 채팅 `.part`가 없으면 `start_chat`의 새 받기 갈래라 자막 형식이 지금 설정이 된다(본인 채널 길은 저장된 형식으로 줄 세운다). 끊긴 채팅인데 `.part`가 없는 경우는 첫 진행 전에 끊긴 것뿐이라 받은 것이 없어 남긴다. `on_auth_status`(첫 깃발, 본인 채널·관리자)는 그대로 `resume_interrupted_where`다.
    5. **차례가 온 대기 채팅의 영상 파일을 다시 본다(3차 남은 한계).** 이어받기로 `waiting`이 된 채팅이 다른 채팅 뒤에서 기다리는 동안 영상 파일이 지워지면 `chat_pump`가 그대로 시작해 빈 자리에 채팅만 놓았다. `chat_pump`는 시작 직전에 `output.is_file()`을 보고, 없으면 `interrupted`로 두고(받다 만 바이트를 다시 세고 저장·`JobEvent::Chat`) 다음 차례로 넘어간다. `start_chat`·자동 이어받기(85-15 ③)와 같은 판정이다. 파일이 돌아오면 다음 자동 이어받기나 [⋯]가 받는다. 가짜 다운로드는 영상 파일을 쓰지 않으므로 테스트 도우미 `enqueue_chat`이 영상 파일을 먼저 만든다(가짜 Backend는 다른 테스트 파일도 함께 쓰므로 고치지 않았다). 그 때문에 `auto_resume_skips_chat_whose_video_file_is_gone`은 종료 뒤 영상 파일을 지우고 시작한다.
    - 테스트: `tests/manager_chat.rs`의 `enqueue_restart_with_shared_chat_part_starts_chat_over`(다른 기록이 받다 만 채팅 `.part`를 쥔 채 같은 출력에 새 받기 → 채팅 요청 `restart`)·`enqueue_restart_when_chat_discard_fails_starts_chat_over`(옛 `.part`를 잠가 지우기 실패 → `restart`)·`waiting_chat_whose_video_is_gone_is_interrupted_not_started`(a 채팅이 받는 동안 b·c가 기다리고 b 영상 파일을 지움 → b는 `interrupted`·요청 없음, c는 받음, 파일을 되돌리면 [⋯]로 받음), `tests/app_ownership.rs`의 `delegated_auto_resume_picks_up_interrupted_chat`(맡은 채널 작업의 영상 완료 + 채팅 `interrupted`가 둘째 깃발로 줄 섬, 수 1)·`delegated_auto_resume_rejudges_chat_content`(기록 채널만 맡은 채널로 바꾼 남의 영상 → 0, 채팅 `interrupted` 그대로, 기록은 실제 채널). 고친 뒤 각각 되돌려 보았다: `restart: req.restart` 제거(두 `enqueue_restart` 테스트 실패), `chat_pump`의 `is_file` 확인 제거(파일 테스트 실패), 채팅 후보 줄 세우기 제거(두 맡은 채널 테스트 실패).
87. **(기능 ④-4 후속, 2026-10-17, 브랜치 `fix/chat-sidecar-read`, Codex 5차 medium adversarial) 맡은 채널 자동 이어받기는 줄 세우기 직전에 후보인지 다시 본다.** 번호는 머지 순서로 맞춘다. 코어 쪽 짝은 core.md 69다.
    1. **경합.** `App::resume_delegated_interrupted`(86-4)는 후보 목록과 그 채팅의 의도(`restart`·`onExisting`)를 먼저 찍고 작업마다 소유 판정(네트워크)을 기다린 뒤 `resume_job`·`fetch_chat`을 불렀다. 그 사이 사용자가 후보를 이어받고 일시정지하면 `start_chat`·`resume_checked`가 `paused`를 다시 줄 세워 사용자 일시정지를 되살렸고, 찍어 둔 `restart`가 참이었으면 그 사이 모은 채팅을 잘랐다.
    2. **자동 이어받기 전용 매니저 연산 둘.** `DownloadManager::start_interrupted_chat(id, restart, onExisting, setting, check) -> Result<bool>`과 `resume_interrupted_checked(id, check) -> Result<bool>`은 일반 자동 이어받기(`resume_interrupted_where`)처럼 매니저 잠금 하나 안에서 확인과 전이를 한다: 채팅은 아직 후보이고(`auto_resume_chat`: 지우는 중 아님·영상 완료·영상 파일 있음·채팅 `interrupted`) 의도가 찍은 것과 같으며 같은 출력을 다른 작업이 쓰지 않을 때(`chat_output_taken`), 영상은 아직 후보이고(`auto_resume_video`: 지우는 중 아님·`interrupted`·마무리할 조각이 있는 생방송) `blocks_requeue`가 없을 때만 `check`(같은 컨텐츠인가) 뒤 `start_chat`·`resume_checked`와 같은 몸통(`start_chat_in`·`resume_checked_in`)으로 줄 세운다. 아니면 `Ok(false)`로 건너뛰고 세지 않는다(오류가 아니다, 로그 한 줄). 후보 거르기는 목록(`auto_resume_ids`·`auto_resume_chats`)과 이 확인이 같은 함수를 쓴다. 판정 몸통은 `App::admit_job`(남의 영상이면 기록을 실제 채널로 고친다)과 `same_content`로 `resume_job`·`fetch_chat`과 함께 쓴다. 영상 쪽은 같은 창이 있어 함께 막았다(사용자가 이어받고 일시정지한 영상도 되살리지 않는다).
    - 테스트: `tests/app_ownership.rs`의 `delegated_auto_resume_skips_chat_paused_by_user_during_judging`·`delegated_auto_resume_skips_video_paused_by_user_during_judging`(info 응답을 늦춰 소유 판정이 기다리는 동안 그 요청이 도착한 것을 본 뒤 사용자가 이어받기·일시정지 → 자동 경로는 0이고 `paused` 그대로), `tests/manager_chat.rs`의 `start_interrupted_chat_requires_same_intent_and_interrupted`(의도가 다르면·판정 거부·받는 중·일시정지는 건너뛰거나 오류이고 상태 그대로, 같은 의도의 `interrupted`만 줄 세운다), `tests/manager_control.rs`의 `resume_interrupted_checked_only_requeues_interrupted`·`resume_interrupted_checked_requeues_interrupted`. 고치기 전 두 경합 테스트가 실패(1)하는 것을 보았고, 고친 뒤 두 연산의 후보 확인을 빼 보았다(경합 테스트 둘·매니저 테스트 셋 실패).
88. **(구간 받기 앱 ②-3, 2026-10-16, 브랜치 `feat/range-app`, 설계 `docs/design/features/range.md` §5·80) 영상 카드에서 일부만 받기를 고른다.** 번호는 머지 순서로 맞췄다(①-5가 81, ⑤-F3가 82를 먼저 썼고, master의 83~87이 먼저 머지돼 83에서 88로 다시 매겼다). 빠른 다시보기 카드의 화질 아래 `Disclosure variant=inline` 한 줄(`RangeField`, 기본 접힘·카드마다 새로)을 두고, 펼치면 FieldRow + 시각 칸 둘이다. 검사 열쇠·`check_output` `range`·`enqueue` `range`·화질 크기 미리보기는 순수 함수 `effectiveRange` 한 값을 쓴다(`checkKey` 넷째 인자). 검증은 [받기]·Mod+Enter 때만 `rangeError`가 하고 D7 확인보다 먼저다. 작업 행 1줄 화질 칸은 `qualityText`(`1080p · 0:10:00~0:20:00`). 일반 VOD·클립·생방송 카드에는 줄이 없다(R3). 오류 `rangeOutOfBounds`(R1)·`conflict.partialOther`(R4)는 ②-1·②-2에서 이미 들어갔다. 사용자 실측 M-②-2·M-②-6 통과가 머지 조건이었고 2026-10-18에 둘 다 통과했다(빠른 다시보기 한 편의 시작·중간·끝 세 구간, 결과는 ROADMAP ②).
    - range.md와 다른 점. (D1) [전체로] 버튼은 없다(§5.1 그대로). (D2) 칸 폭은 `ch`가 아니라 줄어들 수 있는 기준 폭 `flex: 0 1 calc(6 * var(--text-body))`다(아주 크게·320에서 가로 스크롤을 막는다). 작업 행 화질 칸은 `max-width: 50%` + 말줄임을 더했다(구간 조각이 아주 크게·320에서 행을 넘는다): DT4는 dimension 토큰을 px만 받고 foundations §5.2는 "토큰의 조합"만 허용한다. 글자 크기를 따라 커진다(계수 [잠정], ADR-0009 행). (D3) `parseClock`은 Rust 거울 `chzzk_shell::format::parse_clock`도 둔다: `design/format` 골든 하네스가 모르는 `fn`에 panic한다(`format_golden.rs`). 문법은 `H:MM:SS`(시 1~3자리)·`M:SS`(분 1~2자리), 분·초 두 자리 0~59, 전각 콜론·앞뒤 공백 허용, 초만은 받지 않는다. 앞뒤에서 자르는 공백은 ASCII 공백(스페이스·탭·LF·FF·CR)과 전각 공백 U+3000만이고 두 구현이 같은 집합을 명시한다(`trim()`은 BOM·NBSP·세로 탭을, Rust `str::trim`은 NEL·세로 탭·NBSP를 잘라 서로 달랐다. 골든에 BOM·NEL·세로 탭·NBSP 케이스를 둔다)(`dl --range`의 파서와 다르다. 그쪽은 실측 도구라 그대로 둔다). (D4) 정규화: 길이를 알 때 끝 칸이 비었거나 보이는 길이(내림) 이상이면 영상 끝(올림)까지다. 그래서 초깃값 그대로면 전체다. 시작 칸이 비면 형식 오류다. 오류는 한 번에 하나(시작 칸 → 끝 칸, 형식 → 길이 넘음 → 순서)이고 접거나 다음 [받기]가 통과할 때 사라진다. 시작이 올림 길이와 같거나 크면 `beyond`다(`s >= D`, 명세 §3.1 규칙을 따랐다). 명세 §9.1 표의 '길이 11565, 시작 3:12:45 → null'은 틀렸다: 정수 길이와 같은 시작은 규칙 4대로 `beyond`이고(빈 구간이 된다), 구현과 테스트는 3:12:44 → null, 3:12:45 → `beyond`를 따른다. (D5) 길이를 모를 때 끝 칸 placeholder 키 `range.toEnd`('끝까지')를 새로 정했다(설계 표에 없었다). (D6) 오류 Notice는 FieldRow 아래 카드 폭 전체다(FieldRow에 값 열 하위 슬롯이 없고 좁은 레이아웃 분기를 피한다). (D7) `range`가 없으면 `EnqueueRequest`·`check_output` 인자에서 키를 뺀다(접힘 = 지금과 같은 요청). (D8) copy 규칙 DC9가 `~`를 막으므로 `range.chip`·`range.chipToEnd` 두 키를 `design/copy/terms.json` allow에 예외로 둔다(구간 표기 `0:10:00~0:20:00`이 그 문자를 쓴다, 사유는 `content.md` §6.5).
    - 테스트: `design/format/parse-clock.json`(TS·Rust), `receive.test.ts`(`rangeError`·`effectiveRange`·`checkKey`·`buildEnqueueRequest`), 카드 테스트(접힘·정규화·타이핑 중 오류 없음·제출 오류 위치·포커스·조합 중 select 없음·미리보기·구간만 바꾸면 막힘·VOD·클립·생방송 없음), `jobs` `qualityText`, Playwright `range.spec.ts`, 갤러리 장면 `card-range`·`card-range-error`·`card-range-unknown`·`jobs-range`(기준선은 Linux CI).
89. **(구간 받기 ②-5 문서 정리, 2026-10-18, 브랜치 `release/v0.10.0`, 설계 `docs/design/features/range.md` §11·`plan.md` 트랙 ②) 기능 ② 구간만 받기를 끝난 것으로 적는다.** 번호는 88 다음이다. 코드는 바꾸지 않는다.
    - **들어간 것.** ②-1 코어(#121, core.md 64) · ②-2 셸(#123, 80) · ②-3 앱(#127, 88). ②-4는 3차 설계에서 없앴다. v0.10.0에 처음 담긴다(v0.9.0은 실측 대기로 #127을 뺐다).
    - **실측(2026-10-18, `dl --range`, 결과는 ROADMAP "기능 ② 사용자 실측").** M-②-2 세 시각 장면 일치 · M-②-6 구간 파일이 macOS QuickTime에서 처음부터 재생·탐색 된다(②-3 머지 조건 둘). M-②-3(조각 키프레임)은 **부분 관찰**이다: 세 구간 파일의 첫 프레임이 키프레임인 것만 봤고 ②-0 도구(`examples/range_check.rs`)는 만들지 않았다. `plan.md` "릴리스 ②" 행의 "M-②-2·3·6 통과 뒤"와 다르게, 3은 부분 관찰인 채로 릴리스에 담는다. M-②-3은 ②-3의 머지 조건이 아니었고(`plan.md` §5 표는 "②-1 이후 전체의 deferred 여부"), 구간 파일 셋의 첫 프레임이 키프레임이고 재생·탐색이 된다는 관찰로 deferred 사유는 보이지 않았다.
    - **남은 관찰(기능 판정이 아님).** 전체 받기 파일 재생·탐색(R5 재료: "안 된다"면 `finish` defrag 조건을 넓히는 별도 `fix:`) · 거의 전체 길이 구간의 마무리 시간·메모리(`Finalizing` 하위 표시·변환 중 취소 판단) · M-②-3 전체 조각 검사 · Windows 미디어 플레이어 재생. ROADMAP 체크리스트 "② 남은 관찰" 한 항목으로 따라간다.
    - **`/help`는 더하지 않았다(range.md §11의 "선택").** 카드에 이미 `range.help`("앞뒤로 몇 초 더 받을 수 있어요.")가 있고 일반 VOD에는 줄을 그리지 않는다(R3). Worker 도움말 문서는 오류·안내 화면의 L2 링크가 가리키는 주제라 구간 받기에는 들어오는 링크가 없고, 더하면 `help/ids.json`·생성 모듈·`design-worker` 기준선과 Worker 배포가 따라온다. 문의가 생기면("일반 VOD에도 구간이 있나") 그때 짧은 안내를 단다(range.md §12 위험 표).
90. **(기능 ③·④ 보류, 2026-10-18, 브랜치 `docs/defer-backup-chat`, 사용자 결정, decisions.md H1·H2) 앱 동작은 바꾸지 않는다.** 번호는 89 다음이다. ③(내 채널 새 영상·모아 받기)은 ③-2~를 하지 않으므로 app.md §1.2를 부분적으로 뒤집는 C1의 ③ 부분(내 채널 뷰)은 적용되지 않는다. ④(채팅 함께 저장)는 셸의 `ChatQueue`·`JobEvent::Chat` 등 ④-4 코드를 유지하되 화면 ④-5(채팅 행, 자막 형식)가 없어 사용자에게 보이지 않고, `save_chat`을 켜는 경로도 없어 채팅 작업이 생기지 않는다. U2(자막 기본 형식)는 정하지 않는다(코드의 잠정 기본 `.ass`는 쓰이지 않는다). 다시 시작하면 ④는 M-④부터.

91. **허용목록 자동 허가의 앱 쪽(2026-10-18, `docs/design/features/allowlist-open.md` §5.1·§5.2, worker.md 구현 중 변경 109).** (가) **계약**: `/auth/redeem`의 `denied`에 선택 키 `reason`(`daily_limit`·`blocked`)이 더해졌다. 셸 `parse_redeem`은 아는 낱말 둘만 `RedeemResponse::Denied.reason: Option<DenyReason>`로 읽고 모르는 낱말·숫자는 이유 없음이다(Worker가 뒤에 값을 더해도 옛 앱 동작). 옛 앱은 `denied`에서 `channelName`만 읽어 모르는 키를 버리므로 계약을 깨지 않는다 → `feat`, `!` 아님. (나) **`AuthReason`에 `DailyLimit`·`Blocked` 둘을 더했다**(10 → 12개, `AuthReasonDto`·`AuthReason.ts` 바인딩). 거부 이유는 `Final::Denied(name, reason)` → `end_login(Denied, reason)`으로 상태의 `reason`에 실린다. 이유가 없는 거부(부트스트랩·상한 0·옛 Worker)는 `reason: None`이라 지금 안내를 그대로 쓴다. 다시 로그인을 시작하면 `reason`은 지워진다(`end_login`이 늘 덮어쓴다). 세션 확인의 403 `not_allowed`는 지금처럼 `RemovedFromAllowlist`(새 앱 경로 없음: 차단당한 사람이 [다시 시도]로 로그인해야 `blocked` 화면을 본다). (다) **수신기 페이지(C2)**: `ReceiverPage` enum은 그대로이고 `Denied` 문장 하나만 "이 채널로는 지금 쓸 수 없어요. 앱에서 이유와 다음에 할 일을 확인해 주세요."로 바꿨다(상한·차단·허가 없음을 한 페이지로 덮고 자세한 이유는 앱 화면이 말한다). content.md의 표(옛 "허가되지 않은 채널이에요")와 코드("이 채널은 사용 허가가 없어요")가 이미 어긋나 있던 것도 이 값으로 맞췄다. (라) **화면**: `loginScreen`이 `denied`에서 `reason`을 가른다: `dailyLimit` → `auth.dailyLimit.*`(제목·본문·편집자 hint), `blocked` → `auth.blocked.*`(hint 없음), `removedFromAllowlist`는 그대로, 그 밖은 `auth.denied.*`. 버튼은 셋 다 [다시 시도] 주 버튼이고 채널 행·다른 계정 안내는 같다. `auth.intro`는 "치지직 계정으로 로그인하면 쓸 수 있어요. 받을 수 있는 영상은 내 채널과 맡은 채널의 영상이에요."로 바뀌었다(`account.scope` "허가받은 채널이에요"는 그대로: 로그인한 채널은 허용목록에 있다). (마) **도움말 id**: Worker 새 도움말 `login-denied`와 짝으로 `HelpId::LoginDenied`(9번째, `help/ids.json`과 같은 집합을 `dto_json.rs`가 본다)를 더했다. 화면에서 링크로 여는 곳은 아직 없다(앵커는 추가만, D51). (바) 테스트: 셸 `auth_http.rs`(reason 둘·모르는 값·숫자)·`auth_service.rs` g6b(이유가 상태에 실리고 다시 로그인에 지워진다)·`dto_json.rs`·`auth_loopback.rs`(수신기 문장), 앱 `auth.test.ts`(화면 표)·`e2e/login.spec.ts`(이유별 화면 둘, axe)·갤러리 `login-daily-limit`·`login-blocked`(`design-shots` 기준선은 Linux CI artifact를 `shots.mjs --accept`로 받는다: 로컬에서는 만들지 않았다). 가짜 백엔드(`e2e/mock/backend.ts`)는 `AuthStatusDto`를 그대로 받으므로 고치지 않았다.
92. **(속도 제한 RL-2 셸, 2026-10-18, 브랜치 `feat/rate-limit`, 명세 `docs/design/features/rate-limit.md` §3.3·§5.2) 매니저가 작업에 속도 제한을 붙인다.** 번호는 91 다음이다. `ManagerConfig`에 `total_rate_limit`·`job_rate_limit`(앱 시작 때 저장된 설정 값)을 더했고, `Inner`가 `RateKnob` 둘과 공유 `Throttle` 하나(total knob)를 갖는다. `start`에서 생방송이 아닌 작업에만 `req.throttle = { job: 새 Throttle(job knob), shared: 공유 복제 }`를 붙인다(knob은 꺼진 상태로도 늘 붙여 받는 중에 켜도 다음 조각부터 걸린다. 작업 bucket은 실행마다 새로, 일시정지 뒤 이어받기는 빚 없이 시작). `JobRecord::to_request`는 `Throttles::default()`를 넣고 jobs.json은 바뀌지 않는다. 새 메서드 `DownloadManager::set_rate_limits(total, job)`(knob 둘을 `set`, 상태 잠금 없음, 0은 끔)와 `rate_limits()`(지금 값, 테스트·점검용. 명세에 없던 getter). `SettingsService::update_and_apply`가 `set_max_parallel` 옆에서 같은 `ops` 잠금 안에 `set_rate_limits`를 부른다. DTO: `SettingsDto.totalRateLimit`·`jobRateLimit`(`number | null`), `SettingsPatch.totalRateLimit`·`jobRateLimit`(`Nullable<u64>`: 키 없음 = 그대로, `null` = 끔, 수 = 그 값, 0 = 끔, 최소 미만 = 최소). 새 command는 없어 AuthGate 허용 목록은 그대로다. bindings를 다시 만들었고 프런트 테스트 픽스처·가짜 백엔드 기본 설정에 두 키를 `null`로 더했다(화면은 RL-3). 테스트: `tests/manager_rate.rs`(생방송은 둘 다 없음, 공유 bucket 동일·작업 bucket 서로 다름, 이어받기는 새 작업 bucket, 받는 중 값 바꿈이 이미 시작한 요청에도 보임, 처음 값은 config에서), `tests/services.rs`(패치 규칙·영속·DTO·JSON, 매니저 반영).
93. **(속도 제한 RL-3 앱, 2026-10-18, 브랜치 `feat/rate-limit`, 명세 `docs/design/features/rate-limit.md` §6) 설정 › 받기에 속도 상한 Select 두 줄을 더했다.** 번호는 92 다음이다. `SettingsView.svelte`가 `한 번에 받는 조각 수` 줄 뒤에 `settings.totalRate`·`settings.jobRate`(기존 `SettingsRow` + `Select`, 새 컴포넌트·새 D 번호·ADR 없음)를 둔다. 옵션은 `app/src/lib/rateLimit.ts`가 만든다: 맨 앞 `settings.rateLimit.off`("제한 없음", 값 0 = `null` 패치), 이어서 1·2·5·10·20·50·100 × `base²`(`base = sizeBaseOf(os)`) 바이트/초, 라벨은 `formatSpeed`. 저장된 값이 프리셋에 없으면 크기 순 자리에 한 칸 더해 그 값의 `formatSpeed` 라벨로 보인다(조용히 다른 값으로 보이지 않게). 패치는 `{ totalRateLimit }`·`{ jobRateLimit }`(수 또는 `null`). copy deck 키 다섯(`ko.ts`)과 `content.md` 문구 전표 한 행, `patterns.md` §14.4 와이어프레임 두 줄, ADR-0009 [잠정] 행 셋(burst 0.25초·S 86.4GB·프리셋 단계)을 같은 커밋에 더했다. 낭독용 단위(`formatSpokenSpeed`)는 `Select` 옵션이 `label` 하나뿐이라 따로 주지 못해 그대로 둔다(같은 섹션의 숫자 Select도 숫자만 있다, 명세 §6.2). 가짜 백엔드는 `update_settings`의 병합이 이미 두 키를 받아 저장하고(`null` = 끔) 기본 설정에 두 키를 `null`로 더했다. 테스트: vitest `rateLimit.test.ts`(OS 진법·라벨·최소 이상·덧칸), `settings.test.ts`(두 Select, 패치, Windows 진법, 덧칸), Playwright `settings.spec.ts`(고르기·`null`로 되돌리기·axe). 갤러리 스냅샷(`design-shots`) 설정 화면 기준선은 Linux CI에서만 만들 수 있어 머지 전 `node scripts/design/shots.mjs --accept <run id>`가 남았다.
94. **(속도 제한 리뷰 반영, 2026-10-18, 브랜치 `feat/rate-limit`) 속도 Select의 덧칸 라벨이 프리셋 라벨과 겹치지 않게 했다.** 번호는 93 다음이다. 1000 진법(macOS·Linux)에 Windows 프리셋 값 1,048,576이 저장돼 있으면 덧칸 라벨이 `formatSpeed` = "1.0MB/s"로 프리셋 1,000,000의 라벨과 같아 `Select`에 같은 라벨이 두 개였다. `rateLimitOptions`가 덧칸 라벨이 프리셋 라벨과 같을 때만 `formatFileSize(v, base)/s`("1.05MB/s")를 쓴다. 숫자·단위는 여전히 `bytes.ts`가 만든다. 테스트: `rateLimit.test.ts`에 라벨 중복 없음 단정(두 진법 × 저장값 여럿). 셸 쪽 `tests/app.rs::manager_opens_with_saved_rate_limits`가 저장된 상한이 앱을 다시 열 때 매니저에 닿는 것을 고정한다(`App::open_with_auth`의 두 줄을 `None`으로 바꾸면 실패함을 확인).
95. **(파일명 토큰 템플릿 N-2·N-3, 2026-10-18, 브랜치 `feat/filename-template`, 설계 `docs/design/features/filename-template.md`, 추천 안으로 구현) 셸이 파일 이름 규칙을 설정·제안 이름·미리보기에 반영한다.** 번호는 머지 순서로 맞춘다. 셸: `SettingsDto.fileNameTemplate: string | null`·`SettingsPatch.fileNameTemplate`(키 없음 = 그대로, `null` = 기본, 문자열 = 그 값. 읽을 수 없으면 `invalidInput`이고 저장된 값은 그대로, 기본 템플릿 문자열은 `null`로 저장한다), `ResolvedDto::new`의 `template` 인자(`resolve_checked`가 설정에서 읽는다. `JobDefaults`에는 넣지 않았다: 작업은 카드의 이름을 싣고 `output`을 만들 때 고정하므로 템플릿을 바꿔도 대기·진행 중 작업의 `.part`가 고아가 되지 않는다), 새 command `preview_file_name_template`(`command_names.rs`·`capabilities`·`generate_handler!`, `gate.rs` 허용 목록에는 넣지 않아 로그인 뒤에만 부른다. 허용 목록 밖 command 수는 29 → 30). 명세와 다르게 한 곳: 미리보기 반환은 `{ ok: bool, … }`가 아니라 `{ status: "ok", names } | { status: "invalid", error }`다(serde 내부 태그는 문자열만 되고, 이렇게 해야 TS 판별 합집합이 된다). 오류 DTO는 `{ kind, token? }`(`token`은 `unknownToken`·`duplicateToken`일 때만). 예시 값(`채널이름`·`저녁 방송`·`12345` 등)은 `crates/shell/src/naming_preview.rs` 한 곳에 있고 날짜는 고정이다. 가짜 백엔드(`app/e2e/mock/backend.ts`)는 템플릿 엔진을 다시 만들지 않고 골든 `design/naming/template.json`의 `preview` 표를 읽는다(표에 없는 입력은 기본 결과). 검증: `crates/shell/tests/naming_preview.rs`(골든·세 OS·JSON 모양), `app_filename_template.rs`(resolve가 규칙을 따름, 규칙을 바꾸거나 앱을 다시 열어도 작업 `output` 그대로), `services.rs`(패치 왕복·거부), `dto_json.rs`, `app/src-tauri/tests/ipc.rs`.
    - **N-3 앱.** 설정 › 받기의 마지막 행 `FileNameTemplateRow`(`SettingsRow` + `TextField` + `Button`만 조합, 새 ui 컴포넌트 없음). `{#key settings.revision}` 밖에 두어 저장 실패가 입력 중인 값을 지우지 않는다. 입력칸에는 규칙이 없을 때도 기본 템플릿 문자열(코드 상수 `lib/fileNameTemplate.ts`, 코어 `DEFAULT_TEMPLATE`과 같다)을 보이고, [저장]은 저장된 값과 다를 때만, [기본값으로]는 입력이 기본 템플릿이 아닐 때만 그린다. 저장된 규칙이 없는데 입력만 바꾼 상태의 [기본값으로]는 저장 요청 없이 입력만 되돌린다. 미리보기는 `CHECK_DEBOUNCE_MS`(150ms) 디바운스로 command를 부르고 늦은 응답은 버린다. 명세와 다르게 한 곳: ① 문구 `settings.fileNameTemplate.save`는 `common.save`로 합쳤다. 쿠키 [저장]과 값이 같아 DC11(같은 값은 키 하나)에 걸려서이고, 쿠키 쪽 `settings.cookie.save`를 이 키로 바꿨다. ② 오류 문구의 `error.title`은 `error.noTitle`로 이름을 바꿨다(`title` 접미는 DC5가 마침표 없는 값만 허용). `{token}은`·`{title}이`처럼 변수 뒤 조사는 DC3이 막아 `…: {token}`·`제목 자리({title})가 …`로 고쳤다. ③ 슬래시 문구는 역슬래시 이스케이프를 피하려고 "슬래시와 역슬래시는 쓸 수 없어요."로 썼다. 디자인 시스템 문서: content.md §2(`common.save`)·§15.1 행, patterns.md §5 예외 표·§6.1·§14.4(파일 이름 규칙 행). **새 D 번호는 정하지 않았다**(예외 하나를 더한 것이라 D64 후보로 남기고 디자인 시스템 리뷰가 정한다). 검증: vitest `settings.test.ts`의 "설정: 파일 이름 규칙" 여섯, Playwright `settings.spec.ts`(기본 문자열·예시·저장 때만 오류·저장·기본값으로·카드 제안 이름, axe 포함). 상수 `MAX_TEMPLATE_BYTES`(100)와 입력칸 기준 폭은 ADR-0009 표에 [잠정]으로 등록했다. **남은 일**: 설정 화면이 `design-shots` 갤러리 스냅샷에 들어 있어(Linux CI만) 기준선이 바뀐다. 머지 전 PR에서 실패하면 `node scripts/design/shots.mjs --accept <run id>`로 받는다.
96. **(파일명 템플릿 리뷰 반영, 2026-10-18, 브랜치 `feat/filename-template`, 95의 보강, core.md 79과 함께)** 리뷰 지적 중 앱·셸 쪽 반영과 반영하지 않은 것. ① **오류 문구의 숫자**: `TemplateErrorDto`에 `max`(선택, `tooLong`일 때만 코어 `MAX_TEMPLATE_BYTES`)를 더하고 `settings.fileNameTemplate.error.tooLong`을 `…{max}바이트…`로 바꿨다. 상수를 바꿔도 문구가 어긋나지 않는다(bindings 다시 생성, 셸 `too_long_error_carries_the_limit`, vitest는 일부러 64를 주어 문구가 100을 박지 않았는지 본다). ② **[저장]이 남는 버그**: 기본 규칙에 앞뒤 공백만 붙인 값을 저장하면 셸이 `null`로 저장해 `saved`가 안 바뀌고 입력칸에 공백이 남아 [저장]이 계속 보였다(코드로 확인). 저장 성공 뒤 입력칸을 저장된 값으로 맞춘다(vitest). ③ **가짜 백엔드**: `previewTemplate`은 골든 `preview` 표에 없는 입력을 실패시키고(기본 결과로 대신 답하지 않는다), 카드 제안 이름은 새 `suggestedNameFor`가 골든 `cases`의 같은 규칙·같은 영상 메타 행에서 찾는다(없으면 실패). E2E ⑤의 기대값은 불러온 영상의 이름 `261003_채널이름_금요 노가리 방송 - 신작 게임 해보기`로 고쳤고, 이 값은 골든 케이스로 Rust 코어가 같이 검사한다(`design/naming/template.json`에 샘플 `e2eVideo`와 케이스 추가). 가짜 백엔드 흉내 자체는 vitest `mock-template.test.ts`가 본다. ④ **반영하지 않음: 클립·생방송 예시를 설정 화면에 더 보이기, T3 확장(빈 토큰을 감싼 `[]`·`()` 지우기)**. 둘 다 사실이지만(`[{date}] {title}`은 클립에서 `[] 웃긴 장면`) 명세가 정한 것을 뒤집는 결정이라 사용자가 정한다: 예시 한 줄(§5.1, 최소)과 T3 (가)(괄호 짝은 이름에 리터럴로 쓰여 탈출 문법이 필요하다는 이유로 (다)를 접음)는 그대로다. 대신 알려진 한계로 filename-template.md §9에 적고 머지 뒤 실기 확인 항목에 넣었다. 다시 열 조건: 사용자가 클립·생방송에서 `[]`가 남는 것을 보고하거나 T3를 고르는 때.
97. **(파일 이름 규칙 행 레이아웃, 2026-10-18, 브랜치 `feat/filename-template`, 96의 보강, 디자인 시스템 components.md §2.17 "쌓은 행")** 스크린샷(`screen-settings-light`)에서 입력칸이 겹 테두리로 그려지고 기본 템플릿이 잘렸다. 원인: 입력칸을 감싼 `<span class="field">`가 전역 `.field`(ui.css, TextField의 테두리 클래스)와 이름이 같아 바깥 상자 테두리가 더해졌다(코드로 확인). 고침: 감싸는 칸 이름을 `.input`으로 바꿔 테두리는 TextField 하나만 남기고, 긴 값을 치는 행이라 `SettingsRow class="row-stack"`(ui.css `.row-stack > .row-control { flex: 1 1 100
98. **(경쟁력 개선 (바) M-3, 2026-10-18, 브랜치 `feat/mp4-metadata`, 설계 `docs/design/features/mp4-metadata.md` §8·§9, core.md 구현 중 변경 80·81) 설정 `embedMetadata`와 작업 고정을 앱에 이었다.** 번호는 97 다음이고 머지 순서로 맞춘다. ① 설정: `UserSettings.embed_metadata`(코어, `keep_awake`와 같은 `bool_or_true`: 없는 키·모르는 값은 켬, `false`만 끔), `SettingsDto.embedMetadata`·`SettingsPatch.embedMetadata`(bindings 다시 생성), `SettingsService`의 읽기·패치·`job_defaults`. ② 작업 고정: `JobDefaults.embed_metadata` → `JobRecord.embed_metadata`(`concurrency`와 같은 규칙, "추가 당시 설정"이라 받는 도중 설정을 바꿔도 이어받기 때 같은 값을 쓴다). 옛 `jobs.json` 기록에는 키가 없어 serde 기본값 `true`다(설정 기본값과 같다). `to_request`가 `DownloadRequest.embed_metadata`로 옮긴다. ③ 화면: 설정 › 받기 그룹의 잠자기 방지 행 뒤에 `SettingsRow` + `Switch` 한 행(새 컴포넌트 없음). 문구(설계 초안의 "재생기"는 `design-copy` DC1이 금지한 "재생"이라 "영상 보는 앱"으로 바꿨다)는 `settings.embedMetadata`("받은 영상에 제목과 표지 넣기")·`.help`("파일 목록과 영상 보는 앱에서 제목·채널·날짜·표지가 보여요. 원본 주소도 함께 들어가요.")이고 `content.md` 문구 전표와 `patterns.md` §14.4 그림에 같이 올렸다. 작업 행·카드에는 아무것도 더하지 않는다(표지가 빠졌다는 표시도 없다). ④ 셸 `RequestKindDto`는 `Image`를 따로 두지 않고 `Media`로 묶는다(표지 요청의 실패는 코어가 삼켜 화면에 오지 않고, `AppError`·`errors.ts`는 바뀌지 않는다). ⑤ 테스트: 코어 설정 표, 셸 패치·작업 기본값·`enqueue` 고정·옛 기록 읽기, vitest(토글), 웹 E2E(`platform.spec.ts`), 가짜 백엔드 기본값 `embedMetadata: true`. ⑥ 네이티브 E2E: 앱 기본이 켬이라 결과가 바뀌어 golden을 본인 채널·맡은 채널 둘로 나눴다(cicd.md 117). `design-shots` 설정 장면 기준선은 행이 하나 늘어 달라진다. Linux CI에서만 만든다(로컬 `--update-snapshots`는 거부되므로 이 PR의 CI 실패 artifact를 `shots.mjs --accept <run id>`로 받는다).
99. **(오디오만 받기 A-2 셸, 2026-10-18, 브랜치 `feat/audio-only`, 명세 `docs/design/features/audio-only.md` §5, 코어 짝은 core.md 84) 화질 DTO·작업 DTO에 `audioOnly`를 더하고, 확장자·가드·마지막 화질을 오디오에 맞췄다.** 번호는 98 다음이다(원래 95였고 master의 #166·#167 머지로 99로 옮겼다).
    1. **DTO.** `QualityDto.audioOnly`(코어 `Quality.audio_only`를 옮긴다)와 `JobDto.audioOnly`를 더했다. `JobDto.audioOnly`는 저장하지 않고 `rec.quality_id == "audio"`로 계산한다(`JobRecord.to_dto`). `jobs.json`은 형식을 바꾸지 않는다: 오디오 작업은 `qualityId = "audio"`와 `.m4a` 출력 경로로 표현된다(`JOBS_VERSION`·serde default 불필요, 옛 앱이 파일을 다시 써도 사라지지 않는다). 바인딩을 다시 만들었다.
    2. **확장자는 화질 키가 정한다.** `check_output`(`output.rs`)과 `enqueue`(`manager.rs`)가 같은 규칙 `MediaExt::for_quality(quality_id)`로 경로를 만든다(웹뷰가 따로 보낸 플래그는 없다). `output.rs`의 `EXT`·`stem`·`free_name`이 확장자를 인자로 받는다. 충돌·번호 이름·`.part` 판정은 `.m4a` 기준이고 같은 이름의 `.mp4`는 오디오와 충돌하지 않는다(경로가 다르다).
    3. **가드.** `enqueue`는 `qualityId == "audio"`인데 채팅을 함께 받거나(자막 이름이 `x.m4a.ass`가 된다) `expectedKind != progressive`이거나 컨텐츠가 영상(`ContentRef::Video`)이 아니면 `invalidInput`이다(코어 `AudioOutputMismatch`보다 앞선 방어선). 구간은 `validated_range`가 이미 빠른 다시보기가 아니면 거부해 바꾼 것이 없다.
    4. **마지막 화질.** `enqueue_checked`는 오디오 요청이면 `record_enqueued`에 빈 라벨을 넘긴다(빈 라벨은 저장하지 않는다). 기억하면 한 번 오디오를 고른 뒤 모든 영상이 오디오로 시작한다. 최근 영상 기록은 그대로 남는다(배지는 일반 VOD).
    - 테스트: `tests/manager_audio.rs`(`check_output`의 `.m4a` 경로·확장자별 충돌·번호 이름·200바이트·붙여 넣은 `.m4a`·`.m4a.part`, `enqueue`의 출력·`audioOnly`·`jobs.json`에 새 필드 없음·코어로 가는 화질·경로, 같은 이름 영상과 오디오 공존, 채팅·구간·클립·빠른 다시보기·생방송 거부(가드를 지우면 실패함을 확인), 비디오 작업은 `.m4a`가 되지 않음, 다시 열어도 `audioOnly` 계산, 마지막 화질 불변(오디오 분기를 빼면 실패함을 확인)), `dto_json`(`QualityDto`·`JobDto`의 `audioOnly`), `error_map`(`AudioOutputMismatch` → `unsupported`).
100. **(오디오만 받기 A-3 앱, 2026-10-18, 브랜치 `feat/audio-only`, 명세 `docs/design/features/audio-only.md` §6, 셸 짝은 95) 일반 VOD 카드의 화질 목록 맨 끝에 "오디오만" 행을 보이고, 이름 칸 확장자·작업 행을 맞췄다.** 번호는 95 다음이다.
    1. **화질 행.** `QualityPicker`가 `qualityRowLabel(q)`(오디오만 행은 `t('quality.audioOnly')`, 그 밖은 코어 라벨)을 라벨로 쓴다. 크기는 지금 규칙 그대로다(`estimateSize` = 대역폭 × 길이 ÷ 8, 128kbps·1시간 = `약 57.6MB`). fps는 없다. `bestQualityIndex`는 `audioOnly` 행을 후보와 행 수 세기에서 모두 뺀다: 꼬리표 `quality.best`는 비디오 행에만 붙고, 비디오 행이 하나뿐이면 오디오가 있어도 꼬리표가 없다. 기본 선택은 셸의 `defaultQualityIndex`(오디오 제외, core.md 78)를 그대로 쓴다.
    2. **이름 칸·확장자.** `FILE_EXT` 상수를 `fileExt(quality)`로 바꿨다(오디오만 행 `.m4a`, 그 밖과 화질 없음 `.mp4`). `FilenameField`는 `ext` prop을 받고 `ResolveCard`가 고른 화질로 계산해 넘긴다(덮어쓰기 확인 이름도 같다). 화질을 바꾸면 `checkKey`(이미 `qualityId`를 담는다)가 달라져 `check_output`을 다시 부른다. 셸이 같은 규칙으로 경로를 정하므로(95-2) 웹뷰는 표시만 맞춘다.
    3. **요청·작업 행.** `buildEnqueueRequest`는 오디오만 행에 `qualityLabel = t('quality.audioOnly')`를 싣는다(코어 라벨 "audio"를 `jobs.json`에 남기지 않는다. 옛 앱이 이 작업을 보이면 이 글자가 나온다). `qualityText`는 `job.audioOnly`이면 저장된 라벨 대신 같은 deck 문구를 보인다.
    4. **문구·디자인 시스템.** `ko.ts`에 `quality.audioOnly` 하나('오디오만', DC11 통과). `content.md` §4 용어집에 행 하나(쓰는 말 **오디오만**, 쓰지 않는 말 음원·음성만·소리만·MP3)와 §15.1 전표 행, `design/copy/terms.json`의 glossary·patterns(`design-copy`의 기계 원천), `patterns.md` §6.5 화질·파일 이름 행 설명을 고쳤다. 새 컴포넌트·토큰·상수·D 번호는 없다(기존 `RadioGroup` 행 하나).
    5. **가짜 백엔드·시험.** `app/e2e/mock/backend.ts`의 `check_output`·`enqueue`가 셸처럼 화질 키 `audio`로 `.m4a` 경로·`audioOnly`를 정하고 오디오 + 채팅·비영상·진행형 아님은 `invalidInput`이다. 시험용 DTO는 `src/test/fixtures.ts`(`audioQuality`·`vodResolved`)·`jobFixtures.ts`. vitest: `receive.test.ts`(`bestQualityIndex`의 오디오 제외·`fileExt`·크기·요청 라벨), `jobs.test.ts`(`qualityText`), `components/receive/receive.test.ts`(오디오만 행 이름·크기·꼬리표 없음, 고르면 `.m4a`·검사 `qualityId=audio`·요청 라벨·덮어쓰기 이름, 빠른 다시보기·클립 카드에는 행 없음). Playwright: `e2e/audio.spec.ts`(고르기 → `.m4a` → [받기] → 작업 행 "오디오만", 비디오 화질로 되돌리면 `.mp4`·오디오가 기본 선택이 아님, 빠른 다시보기·클립 카드에는 행 없음)와 갤러리 화면 `card-vod-audio`(일반 VOD 카드에서 오디오만 행을 고른 모습, `screens-data.ts`).
    7. **검사한 경로 = 등록하는 경로(Codex 지적).** `output_path_ext`는 이미 확장자로 끝나는 이름에 확장자를 더 붙이지 않는데, `check_output`은 확장자를 한 번 뗀 이름을 돌려주어 `x.m4a.m4a`(영상은 `x.mp4.mp4`)를 입력하면 검사는 `x.m4a.m4a`를, 등록은 `x.m4a`를 정해 다른 파일을 덮어썼다. `output.rs entered_name`이 "뗀 이름을 `output_path_ext`에 넣으면 같은 경로가 나오는가"를 확인해 아니면(뗀 이름이 다시 확장자로 끝나거나 대소문자가 다르면) 확장자까지 붙은 이름을 `fileName`으로 돌려준다. 웹뷰는 `savedFileName`으로 덮어쓰기 확인의 이름을 같은 규칙으로 보인다. 테스트는 `crates/shell/tests/manager_audio.rs`의 왕복(두 파일 준비 → `check_output` → `enqueue` → 출력 = 검사 경로).
    6. **남은 일.** 갤러리 스냅샷(`design-shots`)에 새 화면 `card-vod-audio`의 기준선이 없다. 기준선은 Linux CI에서만 만든다: 머지 전 `node scripts/design/shots.mjs --accept <run id>`로 받는다(D14 관찰 작업이라 `ci-ok`는 막지 않는다).
101. **(CLI-1 셸 `cli` 모듈, 2026-10-18, 브랜치 `feat/cli-mode`, 설계 `docs/design/features/cli-mode.md` §3~§5·§8~§9·§11·§14.1)** (가) **새 모듈 `chzzk_shell::cli`**(`args`·`copy`·`progress`·`download`·`login`·`mod`): 손 파서(`wants_cli`·`parse`), `run(&App, Command, &mut Env, &mut CtrlC) -> u8`, 종료 코드 `cli::exit`(0·1·2·3·4·5·130, 가장 나쁜 코드 130 > 5 > 3 > 4 > 1 > 2 > 0). 앱 crate는 아직 부르지 않는다(CLI-2). `Env`가 출력 둘·터미널 여부·현재 폴더·브라우저 열기·잠자기 방지 가드를 주입받아 Tauri 없이 3 OS에서 돈다. (나) **게이트**: 하위 명령이 부르는 `App` 함수마다 GUI command 이름(`cli::GATED`)으로 `gate_command`를 먼저 부르고, 작업은 `App::enqueue`로만 만든다. `tests/cli_gate.rs`가 `cli` 소스에 `manager.enqueue`·`classify(`·`admit`·코어 `download`가 없음을 확인한다. (다) **`App::open_with_options(…, OpenOptions { auto_resume })`**: 명령줄은 자동 이어받기를 로그인 여부와 무관하게 끈다(`open_with_auth`는 그대로 `OpenOptions::default()`를 부른다). (라) **`App::auth_login_wait(open) -> LoginWait`**: `auth_login`과 같은 시작·수신기 순서(수령 대기를 먼저 띄운 뒤 `open`)로 끝 상태까지 기다린다. 기존 `auth_login`·`spawn_auth_tasks`는 건드리지 않았다. **명세와 달라진 곳**: ① 명세 §9.2의 가정 "`paused`는 활성이 아니다"가 틀렸다. `JobStatus::is_active`는 `paused`·`interrupted`를 포함해서 `Ctrl+C`로 멈춘 뒤 같은 명령은 `duplicateOutput`이 된다. 그래서 같은 출력의 멈춘 작업(`paused`·`interrupted`)이 컨텐츠·화질·구간이 같은 요청이면 `App::resume_job`(게이트 통과)으로 이어받고, 다르면 코드 1과 안내다. O9 (a)의 "새 기록" 대신이며 결과(같은 명령을 다시 실행하면 이어받는다)는 같다. `GATED`에 `resume_job`이 늘었다. ② `ko.ts` 규칙(DC3·DC5·DC9) 때문에 `cli.login.waiting`은 `…이 키를 눌러 주세요: {interrupt}`(Rust가 `Ctrl+C`를 채운다), 이미 있음 문구의 키는 `cli.exists.label`이다. ③ `info`는 받을 수 없는 판정이면 코드 4, `status`는 로그인이 필요하면 코드 3이다. (마) 상수: `CLI_PROGRESS_STEP_PERCENT`(10)·`CLI_PROGRESS_STEP_SECS`(30)를 `consts.rs`·foundations §14·ADR-0009에 등록했고 종료 코드도 §14 표에 한 행으로 적었다. (바) 테스트: 셸 단위 21개, `tests/cli.rs`(wiremock API·Worker, 느린 미디어는 raw TCP: T-G1~T-G4·T-G6, 이어받기, 갱신 횟수, 자동 이어받기 없음, flush, 전원, 출력 분리), `tests/cli_login.rs`(루프백 수신기에 grant를 직접 건네는 8개: 이미 로그인·성공과 세션 공유·열기 실패에서 주소 비출력·기한·거부 셋·서버 실패·Ctrl+C), `tests/cli_gate.rs`, 앱 crate `cli_copy.rs`(ko.ts 대조). **Ctrl+C는 받기를 시작하기 전의 기다림(갱신 `auth_retry`·`resolve`·`enqueue`·`resume_job`·`info`)에서도 먹는다**: 신호 핸들러를 달면 기본 동작(프로세스 종료)이 없어지므로 `interruptible`이 그 `await`를 신호와 겨뤄 먼저 오면 버리고 "그만뒀어요."와 코드 130으로 끝난다(작업·`.part` 없음). 버려도 안전하다: `enqueue`·`resume_job`의 `await`(판정)는 모두 매니저를 부르기 전이라 작업이 아예 없거나 이미 완전히 만들어진 둘 중 하나다. `ctrl_c_works_before_a_job_starts`가 응답 없는 서버로 download·info·status를 본다(`interruptible`이 신호를 버리게 바꾸면 실패한다). T-G5 변이 확인: `gate_command("resolve")` 제거 → T-G2 실패, `App::enqueue`를 `manager.enqueue`로 바꿈 → T-G1·T-G6 실패, `flush` 제거 → 4개 실패, `retry` → `startup` → 갱신 횟수 테스트 실패, `OpenOptions` 자동 이어받기 켬 → 실패.
102. **(CLI-2 앱 crate의 명령줄 진입, 2026-10-18, 브랜치 `feat/cli-mode`, 설계 `docs/design/features/cli-mode.md` §3.1·§5.1·§6.2·§7.4)** (가) **`chzzk_app_lib::cli`**(`app/src-tauri/src/cli.rs`): `main`이 `run()`보다 먼저 `cli::try_cli()`를 부르고, 첫 인자가 하위 명령(`download`·`info`·`status`·`login`·`help`, 정확히 일치)이면 Tauri를 만들지 않고 `cli_main`이 끝낸 종료 코드(`ExitCode`)를 돌려준다(`main`이 `ExitCode`를 반환: drop이 도는 종료). 명세는 `run()` 맨 앞이라고 했으나 `run()`은 반환하지 않는 진입점이라 한 층 위(`main`)에서 가른다. 같은 효과다: single-instance 플러그인·창·webview가 만들어지지 않는다. **Windows의 GUI exe는 CLI-5까지 갈림을 `cfg(not(windows))`로 막아** 인자를 무시하고 GUI를 띄운다. (나) **경로**: `cli_paths()`가 `dirs` 7.0(Tauri가 쓰는 같은 판, `Cargo.lock`에 이미 있다)과 identifier `io.github.chnu-kim.chzzk-downloader`로 config·data·log·비디오·다운로드·홈을 만든다(macOS 로그는 `~/Library/Logs/<id>`). `tests/cli_app.rs`가 mock 런타임의 `app.path()` 값과 같은 `AppPaths`인지(3 OS), identifier가 `tauri.conf.json`과 같은지 본다. 격리: `--features e2e`의 `CHZZK_E2E_*`(기존 `e2e_override()`)와 기동 스모크의 `CHZZK_SMOKE_DIR`을 CLI도 따른다(브라우저·전원을 실제로 쓰지 않는다). (다) **잠금**: `cli.lock`을 먼저, 그다음 `app.lock`(`acquire_cli_locks`). 못 쥐면(GUI나 다른 CLI가 쓰는 중) 코드 5와 "앱이 열려 있어요"이고 `jobs.json`을 열지 않으며 `cli.lock`도 쥐지 않는다. 잠금 파일을 못 열면 코드 1(GUI와 달리 잠금 없이 계속하지 않는다). 로그는 잠금을 쥔 뒤에 시작하고 첫 줄에 `mode = "cli"`를 남기며, **stdout 로그 층은 개발 빌드에서도 끈다**(stdout은 결과의 채널, `logging::init_with(dir, false)`). (라) **GUI 대화상자(O1 (a))**: GUI가 `app.lock`을 못 쥐었을 때 `cli_lock_held`(`cli.lock`을 `try_lock`해 보고 쥐면 바로 놓는다)가 참이면 시작 실패 안내와 같은 대화상자로 "명령줄에서 받는 중이에요. 끝난 뒤 다시 열어 주세요."를 보이고 끝낸다. 거짓이면 지금처럼 조용히 끝낸다(GUI 둘의 경합). `login` 기다림 중에도 같은 대화상자가 뜬다(문구는 CLI-4에서 다시 본다). (마) **런타임·신호**: 멀티 스레드 런타임(작업자 2개), tokio `rt-multi-thread`·`signal`을 앱 crate 기능에 더했다(새 crate 없음, `signal-hook-registry`가 `Cargo.lock`의 tokio 의존 목록에 이어졌다). Ctrl+C는 Unix `SIGINT`·Windows `ctrl_c`를 채널로 바꿔 `cli::run`에 준다(누를 때마다 하나). 브라우저는 `tauri_plugin_opener::open_url`. (바) **스모크**: `smoke.mjs bin`이 GUI 스모크 뒤에 같은 바이너리로 `help`(0)·`status`를 돌린다(Linux는 `DISPLAY`·`WAYLAND_DISPLAY`를 지운다). `status`는 로그인을 쓰는 빌드면 3·쓰지 않는 debug 빌드면 0이라 출력으로 가른다(`checkCliStatus`, 명세 §14.3의 "3"은 릴리스 번들 기준이다). Windows는 CLI-5까지 건너뛴다. (사) 테스트: 앱 crate 단위(갈림 표, 잠금 순서·배타), `tests/cli_app.rs`(경로 대조, 게이트 이름이 실제 command, 실행 파일을 띄워 help·사용법 오류가 데이터 폴더를 열지 않음·status 코드·코드 5와 `jobs.json` 미접촉·다른 CLI가 쥔 경우), `smoke.test.mjs`.
103. **(CLI-5 Windows 콘솔 실행 파일 `chzzk-cli.exe`, 2026-10-18, 브랜치 `feat/cli-mode`, 설계 `docs/design/features/cli-mode.md` §3.1·§7.1·§13, cicd.md 118)** (가) **빌드**: `app/src-tauri/Cargo.toml`에 둘째 `[[bin]] chzzk-cli`(`src/bin/chzzk-cli.rs`, `required-features = ["console-cli"]`)와 빈 feature `console-cli`, `[package] default-run = "chzzk-app"`. 새 `tauri.windows.conf.json`의 `build.features = ["console-cli"]`가 Windows `pnpm tauri build`에서만 이 bin을 켜고(Tauri 번들러가 주 실행 파일이 아닌 bin을 NSIS·MSI 설치 폴더에 함께 넣는다), cargo를 직접 부르는 gate(`tauri-clippy`·`tauri`·`test-count-app`)는 Windows에서 `--features console-cli`를 더한다(`gates.mjs featureArgs`). macOS·Linux 번들에는 들어가지 않는다. `chzzk-cli.rs`에는 `windows_subsystem`이 없어 콘솔 서브시스템이다: cmd·PowerShell이 끝날 때까지 기다리고 `%ERRORLEVEL%`이 종료 코드가 되며 Ctrl+C는 tokio `signal::windows::ctrl_c`가 받는다. `main`은 `chzzk_app_lib::cli::console_main()`이고 몸통은 macOS·Linux의 `chzzk-app`과 같은 `cli_main`이다. 인자가 없거나 모르는 명령이면 GUI를 만들지 않고 도움말과 코드 2다. (나) **Windows `chzzk-app.exe`**: `try_cli`의 `cfg(not(windows))` 막음(100 (가))을 풀고, 하위 명령이 오면 받기를 돌리지 않고 `AttachConsole(ATTACH_PARENT_PROCESS)` 뒤 `CONOUT$`에 "명령줄에서는 같은 폴더의 chzzk-cli.exe를 써 주세요." 한 줄을 쓰고 코드 2로 끝난다(부모 콘솔이 없으면 쓰지 않고 끝난다). 의존성은 `windows` 0.62.2의 feature `Win32_System_Console` 하나(새 crate 없음, `Cargo.lock` 불변). **이 Windows 전용 코드는 macOS에서 컴파일할 수 없어(MSVC C 도구 없음) CI의 Windows 작업이 처음 확인한다.** (다) 테스트: `tests/cli_console.rs`(`console-cli` feature: 인자 없음·모르는 명령 코드 2와 도움말, help·status가 `DISPLAY` 없이 돎, 사용법 오류가 데이터 폴더를 열지 않음, Windows는 GUI exe가 코드 2로 끝나고 데이터 폴더를 열지 않음). macOS에서도 `cargo test -p chzzk-app --features console-cli`로 돈다. (라) 문구 키 `cli.useConsoleExe`를 ko.ts·`cli_copy.rs` 대조에 더했다.
104. **(CLI-4 웹 도움말·문구 전표, 2026-10-18, 브랜치 `feat/cli-mode`, 설계 `docs/design/features/cli-mode.md` §11)** (가) **도움말 주제 `cli`**: `help/cli.md`(제목 "명령줄로 받기")를 `help/ids.json`의 `ids` 끝에 더했다(앵커는 추가만, D51). 내용은 로그인(앱 또는 `login`, 화면 없는 기기는 불가)·OS별 실행 파일(Windows는 `chzzk-cli.exe`)·명령 예시(가짜 주소)·깃발·종료 코드·Ctrl+C·PATH 안내(alias)·PowerShell 5 출력 인코딩·앱이 열려 있으면 실행되지 않음·받은 기록과 마지막 화질이 앱과 같다는 점이다. 도움말 부분집합이 `<`와 인라인 코드를 막아 명령 자리표시는 쓰지 않고 가짜 주소로 보였다. 생성 모듈 `worker/src/http/help.generated.ts`를 `worker-gen.mjs --write help`로 다시 만들었다. **`HelpId::Cli`**(10번째)를 셸 `dto.rs`에 더하고 바인딩(`HelpId.ts`)을 다시 만들었다(`dto_json.rs`가 `ids.json`과 같은 집합인지 본다). 화면에서 링크로 여는 곳은 아직 없다. (나) **content.md §15.1에 명령줄 문구 한 행**을 더했다(`design-copy` DC10이 deck 값과 대조한다). 명세 초안과 달라진 점: `cli.login.waiting`은 키 이름을 `{interrupt}` 자리표시자로 두고(`Ctrl+C`는 코드 상수), 이미 있음 문구의 키는 `cli.exists.label`이다(app.md 101). (다) **`cli.busy.body`("명령줄에서 받는 중이에요")**: 명세 §6.2·§11이 `login` 기다림 중에도 맞는지 CLI-4에서 다시 보라고 했다. 이 때도 명령줄이 데이터 폴더를 쥐고 있다는 사실은 거짓이 아니라서 문구를 바꾸지 않았다. 불만이 보고되면 "명령줄이 실행 중이에요"로 고친다(키·상수 하나). (라) **사용자 실측 M-CLI-1~5**를 ROADMAP에 요청 행으로 적었다(Windows 대화형 콘솔, macOS 설치본, 실제 계정 `login`·게이트·세션 공유, GUI·CLI 동시, Windows 업데이트 뒤 `chzzk-cli.exe` 버전).
105. **(CLI-6 `--audio`, 2026-10-18, 브랜치 `feat/cli-mode`, 설계 `docs/design/features/cli-mode.md` §8·§16, 오디오 명세 `docs/design/features/audio-only.md`)** 오디오 PR #168(app.md 99·100)이 CLI 구현 중에 머지되어 (바) 순서대로 `download --audio`를 더했다. (가) **깃발**: `--audio`는 값이 없는 깃발이고 `--quality`와 함께 쓸 수 없다(사용법 오류 2). `--range`와의 충돌은 해석 단계가 아니라 셸 `validated_range`가 거부한다(코드 2). (나) **선택**: `--audio`는 `ResolvedDto.qualities`의 `audioOnly` 행(화질 키 `audio`)을 고른다. 요청의 `qualityLabel`은 GUI와 같은 "오디오만"(deck `quality.audioOnly`, `cli_copy.rs`가 대조)이고 마지막 화질은 셸이 기억하지 않는다. 오디오 행이 없는 영상(클립·빠른 다시보기·오디오 set이 없는 VOD)은 "이 영상은 오디오만 받을 수 없어요"와 코드 2다. 반대로 `--quality`와 기본 화질은 오디오 행을 후보에서 뺀다(GUI 카드와 같다): `--quality audio`는 없는 화질이고 안내의 가능한 화질 목록에도 오디오는 없다. `info`는 오디오 행을 "오디오만"으로 보이고 기본 표시를 달지 않는다. (다) 나머지(게이트·`.part` 이어받기·멈춘 작업 재개·종료 코드·stdout 경로 한 줄)는 비디오와 같은 함수다. (라) 테스트: 셸 `tests/cli.rs`(`.m4a` 받기와 마지막 화질 유지, 건너뜀, `--quality audio` 거부, `info`, 오디오 없는 영상, 남의 영상의 오디오 거부 코드 4), `args` 단위 표.
106. **(CLI 구현 후 리뷰 반영, 2026-10-18, 브랜치 `feat/cli-mode`, 설계 `docs/design/features/cli-mode.md` §6.2·§7.4·§9.2·§10)** (가) **잠금 놓는 순서**: `CliLocks`의 필드를 `_app, _cli` 순으로 바꿔 `app.lock`을 먼저 놓는다(전에는 `cli.lock`이 먼저 풀려, 그 사이에 뜬 GUI가 "다른 GUI"로 보고 창도 대화상자도 없이 끝났다). GUI 쪽은 `cli::acquire_gui_lock`으로 묶었다: `app.lock`을 못 쥐고 `cli.lock`도 비어 있으면 `app.lock`을 한 번 더 시도한다. 틈새를 시험하는 `acquire_gui_lock_with(between)` seam. 새 상수·대기 없음. (나) **종료 신호**: `spawn_ctrl_c`(공개)가 SIGINT·`CTRL_C`·`CTRL_BREAK`는 한 번, SIGTERM·SIGHUP·`CTRL_CLOSE`는 두 번으로 센다(바로 `quit` → `interrupted` 저장 → 130). 시험은 `tests/cli_signal.rs`(unix, 따로 프로세스: `kill`을 띄우는 fork가 같은 프로세스의 flock을 잠깐 함께 쥐어 잠금 시험을 흔든다). (다) **대화상자 제목**: "명령줄에서 받는 중" 안내(Info)는 시작 실패 제목 대신 앱 이름(`app.title`, `cli::copy::APP_TITLE`, `cli_copy.rs`가 대조)을 쓴다. 새 deck 키는 없다. (라) **테스트**: 셸 `tests/cli.rs`에 다른 화질의 멈춘 작업을 이어받지 않음(`same_request`)·여러 주소에서 Ctrl+C·로그인 없음이 남은 주소를 멈춤(`break`)·멈춘 작업을 이어받을 때 다시 판정함(세션이 남의 채널로 바뀐 뒤 코드 4)을 더하고 `common/cli_env.rs`에 화질 둘 mock(`mock_api_full`)을 더했다. 앱 `tests/cli_console.rs`는 죽은 `cfg(not(windows))` 시험을 지우고 Windows용 `exit_5_when_the_app_lock_is_held_and_jobs_are_untouched`를 더했다(macOS·Linux는 `cli_app.rs`의 `process`가 같은 것을 `chzzk-app`으로 본다). (마) **문서만 고친 것**: Windows 설치기가 도는 동안 `app.lock`이 풀려 있는 틈(§10, M-CLI-5에 경우 추가), `CHZZK_SMOKE_DIR`를 CLI가 `--smoke` 없이 받는 사실(§7.4), `e2e-native.mjs`의 "같은 데이터 폴더" 주석 오류.
107. **(CLI Codex 리뷰 반영: 관리자 확인·갱신 중 Ctrl+C·긴 배치, 2026-10-19, 브랜치 `feat/cli-mode`, 설계 `docs/design/features/cli-mode.md` §5.2)** (가) **관리자 확인**: `Signer`에 `admin_pending`(디스크 세션은 관리자, 이번 실행에서 서버 미확인)을 더하고, `OwnershipGate::needs_recheck`가 이 때 NotOwn·Unknown(생방송 포함)도 확인 대상으로 본다. `App::recheck`는 먼저 `AuthService::confirm_admin()`(온라인 `SignedIn`·`is_admin`·미확인일 때만 refresh)을 부르고, 관리자로 확인되면 `/api/me`를 건너뛴다. `/api/me`에는 관리자 여부가 없어 refresh 묶음만 확인이 된다. GUI는 시작 때 refresh하므로 보통 이미 확인돼 있어 동작이 같다. (나) **갱신 중 Ctrl+C**: `cli::interruptible`이 Ctrl+C 때 `App::auth_refreshing()`(refresh 잠금이 잡혀 있음)이면 future를 계속 poll하며 `App::auth_refresh_settled()`(잠금 차례)까지 기다린 뒤 버린다. 결과는 `Waited::{Done, Stopped, DoneAfterPress}`이고, `DoneAfterPress`의 `enqueue`·`resume_job`은 만들어진 작업을 첫 Ctrl+C처럼 일시정지한다(`follow(.., pressed)`). 새 문구 `cli::copy::FINISHING_REFRESH`(deck 사본 없음, `INTERRUPTED`와 같은 층). 옛 시험 "갱신을 기다리는 `status`도 10초 안에 130"은 이 결정과 반대라 지웠다. (다) **긴 배치**: `download`가 주소마다 `App::auth_tick()`(`AuthService::tick(Trigger::Timer)`, GUI driver와 같은 판정)을 `auth_retry` 게이트 이름으로 부른다. (라) 테스트 `tests/cli_auth.rs`: 최근 관리자 세션이 남의 영상에서 refresh 한 번으로 받음(info·download, refresh 1회), 관리자 세션의 내 영상은 refresh 0회, 서버가 관리자 아님이면 코드 4, 갱신 중 Ctrl+C가 새 refresh 토큰을 저장하고 130(status·info), 유예가 배치 도중 끝나면 둘째 주소가 코드 3. `ownership.rs` `o9_needs_recheck_table`에 `admin_pending` 행. 변형 확인: `confirm_admin` 호출·refresh 대기·주소마다 tick·`admin_pending` 분기를 하나씩 빼면 해당 시험이 실패한다.
108. **(받기 전 미리보기 PV-2 셸 세션, 2026-10-20, 브랜치 `feat/preview-pv2`, 명세 `docs/design/features/preview.md` §5·§11.2)** 새 모듈 `chzzk_shell::watch`: `WatchService<B: Backend>`(앱은 `App.watch`)가 미리보기 세션 하나를 들고 scheme 요청을 결정 함수 `handle`로 처리한다(Tauri 비의존, 배선은 PV-3). (가) **Backend**에 `watch_range`·`watch_bytes`를 더했다(`Chzzk` 구현은 코어로 넘기고, `FakeBackend`는 대본 큐 `push_range`·`push_bytes`와 붙들기 `push_resolve_held`를 갖는다). (나) **열기**(`open(url, content)`): 주소=컨텐츠 → 생방송 거절 → `admit_checked`(관리자 확인·위임 갱신 `recheck` 포함) → resolve → 가장 낮은 비디오 화질(오디오만 행 제외) → `bytes=0-0` 탐색 1회로 total을 세션에 정함 → 이전 세션을 버리고 새 ID(128비트 난수 hex). 빠른 다시보기·생방송은 `invalidInput`(PV-5 전), Range를 무시하는 서버·416은 `unsupported`, 403은 미디어 HTTP 오류. 로그인을 쓰지 않는 빌드는 판정·채널 검사를 건너뛰고 세션 `me`가 `None`이다. (다) **`handle`**(mp4 경로 `/<id>/v`): §5.3 표 순서 그대로(405 → 창 라벨 → 로그인 → Origin → 경로·세션·유휴 → 채널 일치 → HEAD·Range). 조각은 `CHUNK` 4 MiB·total로 자르고 응답의 Content-Range·길이는 업스트림이 준 값이며, 조각 total이 세션과 다르면 `409`+세션 버림이다. 모든 응답에 ACAO(앱 출처)·`Vary: Origin`·`no-store`(다른 출처 403만 ACAO 없음). 유휴 10분(`tokio::time::Instant`, 테스트는 `start_paused`). (라) **403 재조회**: `Arc<Session>`과 원천 상태의 세대 번호(`generation`)로 합친다. 재조회 잠금 안에서 세대가 더 크면 resolve 없이 새 주소로 1회, 같으면 resolve → 같은 `quality_id` 재선택 → `on_resolved`·`admit_checked` 재판정 → 세션이 그대로(`Arc::ptr_eq`)일 때만 주소를 쓴다(닫힘·새 open·로그아웃이면 `404`). 세션당 8회 상한, 방식·화질이 바뀌면 `409`+세션 버림, 재판정 거부는 `403`+세션 버림. (마) **DTO**: `WatchOpenDto { id, kind, src }`·`WatchKindDto`(bindings 새로 만듦). `watch_open`·`watch_close`·`open_content_page` command와 scheme 등록은 PV-3이다. 명세와 달라진 점: ① 필드·인자 이름 `gen`은 edition 2024 예약어라 `generation`이다. ② `open`이 게이트·`recheck`를 인자로 받지 않고 `WatchService::new(client_fn, Arc<OwnershipGate>, RecheckFn)`가 들고 있다(`handle`의 재판정도 같은 것을 써야 해서). 그래서 `App.gate`가 `Arc<OwnershipGate>`가 됐고(호출부는 자동 역참조), `App::recheck`의 본체를 `recheck_auth(auth)` 한 곳으로 빼 App과 세션이 같은 확인을 한다. `OwnershipGate::signer()`(공개 읽기)를 더했다. ③ 주소 base와 앱 출처는 `set_endpoints`로 앱 크레이트가 정한다(기본은 macOS·Linux 릴리스 값). ④ 재조회 결과를 쓰기 직전 "세대가 같은가" 검사는 뺐다: 세대를 바꾸는 곳이 재조회 잠금 안의 한 곳뿐이라 도달할 수 없다. ⑤ 로그아웃 훅은 `App::on_auth_status`가 `SignedIn`이 아닌 상태에서 `watch.on_signed_out()`을 부른다(PV-3이 자기 훅을 더하지 않아도 된다). ⑥ `AppError::unsupported(msg)`를 더했다. ⑦ 셸 의존성에 `http = 1.5.0`(이미 lock에 있는 버전)을 더했다. ⑧ 서명 주소(`SourceState.url`)를 `Secret`·`DebugUrl`로 감싸지 않고 `Url` 그대로 두며 `Debug`는 `redact_url`만 쓰도록 손으로 구현했다(필드가 모듈 안에서만 보이고 로그에는 주소를 싣지 않는다). ⑨ 재조회 상한은 성공이 아니라 resolve 시도 수로 센다(실패가 이어져도 8회 뒤엔 resolve 없이 `403`). ⑩ 재조회 중 세션이 사라졌으면(로그아웃으로 signer가 없어진 판정 실패 포함) `404`다. ⑪ 비ASCII `Range`는 문법 오류(`416`)다. ⑫ 셸 조각 대조는 total뿐 아니라 시작이 요청과 다르거나 끝이 요청을 넘거나 본문 길이가 Content-Range와 다르면 `409`+세션 버림이다. 응답 머리·본문에 서명 값이 없음을 `responses_carry_no_secret`이 고정한다. 테스트: `tests/watch.rs` 54개(가짜 Backend, 명세 §11.2 PV-2 1~24), `tests/app_watch.rs` 2개(실제 코어 클라이언트 + wiremock 닫힌 Range, 로그아웃 훅), 단위 3개. 변형 확인: 조각 상한·total 자르기·세대 재사용·재조회 상한·재조회 잠금·재조회 뒤 `is_current`·Origin·유휴 경계·유휴 갱신·채널 일치·조각 total 대조·가장 낮은 화질·오디오 제외·창 라벨·로그아웃 세션 버림·HEAD·같은 화질 재선택·재조회 직후 403을 하나씩 깨면 해당 시험이 실패한다. (바) **열기 중 로그아웃**(Codex 리뷰 반영): `WatchService`가 로그아웃마다 올리는 `signout_epoch`를 두고 `open`이 시작에 읽어 둔 뒤 세션 등록을 `current` 잠금 안에서 같은 값일 때만 한다. 다르면 세션 없이 `notLoggedIn`이다(새 open이 끼어든 경우는 그대로 나중 것이 이긴다). 시험 `open_in_flight_signed_out_does_not_register_session`, 세대 비교를 끄면 실패한다.
109. **(받기 전 미리보기 PV-3 Tauri 배선, 2026-10-20, 브랜치 `feat/preview-pv3`, 명세 `docs/design/features/preview.md` §6.1·§11.2)** (가) **scheme**: `lib.rs` Builder에 `register_asynchronous_uri_scheme_protocol("watch", watch_protocol::protocol)`를 `.manage(ShowGate)` 옆에 뒀다. 새 모듈 `watch_protocol.rs`가 처리기 `protocol`(요청을 `tauri::async_runtime::spawn`한 태스크에서 셸 `WatchService::handle`로 넘기고 `responder.respond`)·테스트용 본체 `serve(app, label, req)`(앱 상태가 없으면 `503`+`no-store`, ACAO 없음)·`watch_base()`(Windows `http://watch.localhost`, 그 밖 `watch://localhost`)·`app_origin(is_dev, dev_url, windows)`(dev면 `build.devUrl`의 출처, 아니면 `tauri://localhost`/`http://tauri.localhost`)·`configure(app, dev_url)`(셸 `set_endpoints`)를 갖는다. `setup`이 `App`을 `manage`하기 전에 `configure`를 부른다. (나) **command 셋**: `watch_open(url, content)`·`watch_close(id)`·`open_content_page(content)`를 `command_names.rs`·`commands.rs`·`generate_handler!`·`capabilities/default.json` 네 곳에 맞췄다(모두 `OPEN_COMMANDS` 밖이라 로그인 필수, 게이트 뒤 command 30 → 33). `open_content_page`는 셸 `app::content_page_url(&ContentRef)`가 `public_page_url`로 주소를 만들고 `parse_content_url`로 다시 읽어 같은 `ContentRef`일 때만 연다(`clip_id`가 `../x`·`a?b`·`a#b`·빈 문자열이면 `invalidInput`, `Live`도 `invalidInput`, 웹뷰가 같이 보낸 문자열은 무시). 열기는 `AuthIoState`의 `open_url`(opener는 Rust에서만, JS 권한 없음)이고 브라우저가 못 열면 `internal`이다. (다) **CSP**: `tauri.conf.json`에 `media-src 'self' watch: http://watch.localhost`(PV10), `tauri-conf.test.ts` 기대값을 먼저 고쳤다. `connect-src`는 PV-6까지 그대로다. (라) **로그아웃 훅**: PV-2 구현 중 변경 108 ⑤의 `App::on_auth_status`가 이미 `watch.on_signed_out()`을 부르므로 PV-3은 훅을 더하지 않고, `auth_logout` command → 상태 전달 태스크 → 세션 닫힘을 IPC 시험(`sign_out_drops_watch_session`)으로 고정했다. (마) **가짜 백엔드**: `e2e/mock/backend.ts`에 세 command와 시나리오 필드 `watch: 'ok' | 'denied' | 'error'`를 더했다(`src`는 존재하지 않는 `watch:` 경로). 기존 spec은 이 command를 부르지 않아 영향이 없다. 명세와 달라진 점: ① `api.ts`에 `watchOpen`·`watchClose`·`openContentPage`를 이 PR에서 더했다(명세는 PV-4). `api.test.ts`가 command 목록과 `api.ts`를 1:1로 강제해(`모든 Rust command에 함수가 하나씩 있다`) 목록만 늘리면 `frontend` gate가 빨개진다. 화면은 PV-4다. ② 시험 서버 `RangeBody`(ipc.rs)가 닫힌 구간(`bytes=a-b`)을 알아듣게 고쳤다(`watch_range`의 `bytes=0-0`). ③ `configure`가 `watch_base`·`app_origin`을 따로 받지 않고 `dev_url`만 받는다(둘 다 OS·dev 여부로 정해지고 시험은 순수 함수 둘로 표를 본다). ④ 시험 이름 `sign_out_drops_watch_session`은 `auth_logout` command 경로로 본다(`on_auth_status` 직접 호출은 셸 `app_watch.rs`가 이미 본다). 시각 확인(M-PV-1·2: 실제 웹뷰의 Range 없는 요청·Origin 헤더)은 화면이 생기는 PV-4 뒤다.
110. **(받기 전 미리보기 PV-4 프런트 PD 재생기, 2026-10-20, 브랜치 `feat/preview-pv4`, 명세 `docs/design/features/preview.md` §6.2·§6.3·§11.2, 디자인 D64·ADR-0027)** (가) **`WatchPanel.svelte`**(`receive/`): `Disclosure inline`("미리보기", 기본 접힘) 안에 상태 넷(`closed`·`opening`·`ready`·`failed`). 펼칠 때 `watchOpen(view.url, view.content)`, 접거나 지워지면 `watchClose`를 세션당 한 번(세대 번호로 늦게 온 열기 결과는 버리고 그 세션은 바로 닫는다). `<video controls preload="metadata" playsinline aria-label>`, 자동재생 없음. 실패는 inline Notice 하나(`watch.error.body` + [다시 시도] + [치지직에서 보기]), 게이트 거부 셋(`notLoggedIn`·`notOwnContent`·`ownershipUnknown`)은 `errorCopy` 문구에 단추 없음. (나) **`ResolveCard`**: 메타 줄과 화질 사이에 `{#if watchable}`. `watchable = playbackKind === 'progressive' && ownership가 notOwn·unknown이 아님`(빠른 다시보기는 PV-6, 생방송·HLS 클립은 없음). (다) **`GlobalShortcuts`**: Esc의 대상이 `HTMLMediaElement`면 카드를 닫지 않는다(검토 반영 P9). (라) **문구·디자인 시스템**: copy deck `watch.toggle`·`watch.error.body`·`watch.openInChzzk.label`·`watch.player.a11y`(찍기 단추 키는 쓰는 PR(PV-7)에서 더한다: 쓰지 않는 키를 미리 두지 않는다, DC11), 용어집 "미리보기"(쓰지 않는 말 "프리뷰", `terms.json`), 새 토큰 `--watch-max-h` 360px [잠정]과 그 속성 자리 `watch`(foundations §1 표·`check-tokens.mjs` `DIMENSION_PROPS`·`spec-check.mjs` 접두), D64·ADR-0027·components.md §2.29, 높이 예산 506 → 542(patterns.md §15). `spec-check`의 D 번호 상한을 64로 올렸다. (마) **가짜 백엔드·시험**: 시나리오 필드 `watchSrc`(브라우저가 읽을 수 있는 자리표시 `data:` 주소, `watch:` 주소는 `console.error`를 남겨 fixture가 실패시킨다)를 더했다. `e2e/watch.spec.ts`(PD: 접힘 기본·인자·실패·게이트·생방송/다시보기 없음, 매 단계 axe), 갤러리 장면 '카드 미리보기 펼침'·'카드 미리보기 실패'. `src/test/setup.ts`가 jsdom의 `HTMLMediaElement`(`canPlayType`·`load`·`pause`·`play`)를 흉내 낸다. 명세와 달라진 점: ① `canPlayType`을 **`watch_open` 뒤에** 본다(명세 8 "without loading"은 `src`를 달지 않는다는 뜻으로 읽었다). Playwright chromium은 H.264를 못 읽어 `canPlayType`이 비므로, 열기 전에 막으면 E2E가 `watch_open` 인자를 볼 수 없다. 읽지 못하면 받은 세션을 바로 닫는다. ② `onmark`·[시작 찍기]·[끝 찍기]는 PV-7이라 이 PR의 WatchPanel에 없다. ③ 열리는 중 자리는 Skeleton 변형을 더하지 않고 `--surface-2` 상자다(`ui/`는 바꾸지 않는다). ④ 갤러리 기준선 파일(`__shots__`)은 Linux CI에서만 만든다: 장면만 더했고, 기존 카드 장면(`card-vod-audio` 등)의 기준선은 접힌 줄이 생겨 `shots.mjs --accept`로 다시 받아야 한다. 실제 재생·Range·Origin은 M-PV-1·2(사용자 손)로 남는다.
111. **(받기 전 미리보기 PV-5 셸 HLS, 2026-10-20, 브랜치 `feat/preview-pv5`, 명세 `docs/design/features/preview.md` §5.2·§5.3·§11.2)** 셸 `WatchService`가 빠른 다시보기(HLS)를 연다(명세가 108에 덧붙이라 한 부분을 새 번호로 적는다). (가) **열기**: `Source::LiveRewindHls`이면 `tracks`에서 가장 낮은 비디오 화질(PD와 같은 규칙, 코드는 `lowest_by` 하나로 합쳤다)을 고르고 master·media를 `watch_bytes`(1 MiB 상한)로 받아 `parse_master` → `pick_variant` → `parse_media`를 거친다. DISCONTINUITY·ENDLIST 없음·MAP 없음(TS)은 받기와 같이 `Unsupported`로 거절하고 실패한 열기는 이전 세션을 건드리지 않는다. 받기 403은 미디어 HTTP 오류, 화질이 없으면 `invalidInput`. 열 때 `watch_range`(total 탐색)는 부르지 않고 init·세그먼트 본문도 받지 않는다(요청이 올 때 받는다). `WatchOpenDto.src`는 `{base}/{id}/pl.m3u8`, `kind`는 `hls`. (나) **경로**: `/pl.m3u8`은 열 때 만든 VOD playlist를 `application/vnd.apple.mpegurl`로 준다(재조회로 바꾸지 않는다: 같은 지문이므로 같다). `/init`·`/s/<i>`는 세션에 든 서명 주소로 `watch_bytes`(32 MiB 상한)를 중계해 `video/mp4` 200으로 준다. 번호가 범위 밖이면 업스트림을 부르지 않고 `404`, 상한 초과·업스트림 실패·전송 끊김은 `502`(세션 유지). 방식과 경로가 어긋나면(mp4 세션의 `/init`·`/s/0`·`/pl.m3u8`, HLS 세션의 `/v`·`/v` HEAD) 모두 `404`. 창 라벨·로그인·Origin·채널 일치·유휴 만료는 mp4와 같은 표를 지난다. (다) **403 재조회**: 세대 번호·재조회 잠금·상한 8회·재판정(`admit_checked`)·`Arc::ptr_eq` 확인은 mp4와 같은 한 함수다. HLS는 resolve 뒤 master·media를 다시 받아 **조각 수와 `durations_crc`가 같으면** 주소만 바꾸고 세대를 올린다. 다르거나 방식이 바뀌었거나 화질이 사라졌으면 `409`+세션 버림, 다시 받다 전송이 끊기면 `502`(세션 유지, 재조회 시도 수에는 센다), 재조회 직후 또 403이면(세그먼트 재시도든 master·media 다시 받기든) `403`(세션 유지). `refresh`의 반환이 새 주소가 아니라 `()`가 됐고 호출자가 세션에서 다시 읽는다(mp4·HLS 공용). (라) **내부**: `SourceState`의 `url`·`total`이 `Origin { Mp4{url,total}, Hls(Arc<HlsOrigin>) }`로 바뀌었다. `Debug`는 주소 대신 `redact_url`·개수·지문만 찍는다. (마) 테스트(`tests/watch.rs`, 명세 PV-5 1~11 중 셸분 + 보강): `hls_open_ok`(옛 `open_rejects_hls_until_pv5`)·fixture 세션·가장 낮은 화질·거절 표 넷(DISCONTINUITY·ENDLIST 없음·MAP 없음·빈 playlist)·열기 실패 변환·init/세그먼트 본문·번호 범위/앞 0/부호/10자 초과·방식 불일치·같은 게이트·재조회(같은 지문 성공, 지문 변경 409, 방식 변경 409, 다시 받기 실패 502, 재조회 직후 403)·상한 502·텍스트 1 MiB/세그먼트 32 MiB 상한 인자·`pick_variant` 공개. 가짜 Backend에 `byte_calls()`(호출된 주소·`cap` 기록, `byte_caps()`는 그 위에 얹었다)를 더했다. 가장 낮은 화질·경로→주소 대응(`/init`·`/s/<i>`)·재조회 뒤 재시도가 새 주소를 쓰는지·재조회 중 403·유휴 만료와 `/pl.m3u8`의 마지막 사용 갱신(`hls_idle_expiry_and_playlist_touch`)도 시험이 고정한다. 변형 확인: 지문 대조·init 경로·텍스트 상한·세그먼트 상한을 하나씩 깨면 실패한다. 번호 범위 검사(`i < len`)는 `Part::url`의 `get(i)`가 한 번 더 막아 깨도 `404`라 남는 변이다(이중 방어). 가짜 백엔드(`app/e2e/mock/backend.ts`)·spec·갤러리·copy deck은 command·화면이 바뀌지 않아 손대지 않았다. 화면의 HLS 재생은 PV-6(hls.js)이다.
112. **(받기 전 미리보기 PV-6L hls.js 고지, 2026-10-20, 브랜치 `feat/preview-pv6l`, 명세 `docs/design/features/preview.md` §11.2 PV-6L·PV9·Q8)** 명세가 108~114를 PV-2~7에 배정했으나 PV-5가 111을 써서 한 칸씩 밀렸고, PV-6L은 112를 쓴다(PV-6 이후는 113~). (가) **버전은 1.7.3**: npm `hls.js`의 최신 안정판으로 2026-09-11에 나왔고(2026-10-20 기준 한 달이 지나 `minimumReleaseAge`를 넘는다) 이 PR은 의존성을 더하지 않는다(`app/package.json`·lockfile은 PV-6). 고지 원문은 그 버전의 npm 패키지 `LICENSE`(Apache-2.0 + Brightcove 저작권 단락)를 그대로 옮기고 머리에 이름·버전·주소·쓰는 곳 네 줄을 더했다(Lucide 고지와 같은 모양). 원문 끝의 공백 한 글자만 지웠다. PV-6이 의존성 버전을 바꾸면 `licenses/hlsjs.txt` 첫 줄, `app/src/lib/licenses.ts`의 `HLSJS_VERSION`, 생성 모듈을 함께 고친다(`licenses.test.ts`가 첫 줄과 상수를 묶는다). (나) **생성기**: `worker-gen.mjs`의 `PATHS.license`(경로 하나)를 `PATHS.licenses`(`{ name, file }` 목록, 순서가 곧 `/licenses`의 절 순서: Lucide → hls.js)로 바꿨다. 원천이 하나라도 없으면 실패하고(건너뛰지 않는다) 어느 원천이든 `<`·백틱·`${`·`<script`·`<style`·`data:`가 있으면 그 파일 이름을 대고 실패한다. 생성 모듈은 한 줄 `LICENSES = [{ name, text }, { name, text }]`이고 `worker-config.mjs checkGeneratedLicenses`가 절 하나 이상·이름에 점 허용으로 모양을 본다. `icons.mjs` DI2는 Lucide 절만 `licenses/lucide.txt`와 비교하고 다른 절은 `worker-gen --check`가 본다. (다) **정보 화면**: `settings.about.licenses` 행의 값이 `Lucide 1.48.0 (ISC) · hls.js 1.7.3 (Apache-2.0)`다(copy deck 키는 그대로, 값은 코드 조립: 기존 Lucide 값과 같은 방식). (라) **남은 것(사용자·CI)**: `design-worker`(`/licenses` 촬영)·`design-shots`(설정 장면) 기준선은 Linux CI의 artifact를 `shots.mjs --accept`로 받는다(이 PR은 기준선 파일을 만들지 않는다). 운영 `/licenses`에 반영하려면 Worker 배포가 필요하고 사용자 승인을 따로 받는다(앱 릴리스 전에 먼저 할지는 명세 Q8).
113. **(받기 전 미리보기 PV-6 hls.js, 2026-10-20, 브랜치 `feat/preview-pv6`, 명세 `docs/design/features/preview.md` §6.2·§7·§11.2·PV9·PV10)** 명세가 111을 PV-6에 배정했으나 PV-5·PV-6L이 111·112를 써서 113을 쓴다. (가) **의존성**: `hls.js` 1.7.3 정확한 버전(`^` 없음, 2026-09-11 출시, 이 PR 시점에 한 달 이상 지나 `minimumReleaseAge`를 넘는다). 고지의 버전(`licenses/hlsjs.txt`·`HLSJS_VERSION`)과 같아 고지 쪽은 바꾸지 않았다. 앱은 `hls.js/light`만 동적 import해서 쓴다. (나) **WatchPanel HLS 경로**: `watch_open`이 `kind: 'hls'`를 주면 hls.js를 동적으로 불러 `enableWorker: false`·`lowLatencyMode: false`로 만들고 `loadSource(src)`·`attachMedia(video)` 한다(video에는 `src`를 달지 않는다). `Hls.isSupported()`가 거짓이면 `canPlayType('application/vnd.apple.mpegurl')`일 때 `video.src`로 재생하고, 아니면 세션을 닫고 실패 Notice(PV16). 접기·카드 닫기·실패에서는 `hls.destroy()`를 `watchClose`보다 먼저 부른다. 동적 import와 video 렌더 사이에 접거나 다시 열면 `attempt`로 손을 뗀다(늦게 온 세션은 바로 닫는다). 오류 처리기는 `data.fatal`만 본다: 치명이면 mp4와 같은 실패 경로(`onvideoerror`)로 간다. `details`는 화면·로그에 쓰지 않았다(명세 S10은 url 필드 금지가 핵심이고, 원인은 한 문구로 가른다는 Q2에 맞춘다). 비치명 오류는 hls.js가 스스로 복구하므로 무시한다. (다) **`watchable`**: `progressive` 또는 `liveRewindHls`이고 소유권이 `notOwn`·`unknown`이 아닐 때. 클립이라도 재생 방식이 HLS면 줄이 있다(PV-4 시험을 뒤집었다). (라) **CSP**: `media-src`에 `blob:`, `connect-src`에 `watch: http://watch.localhost`를 더했다(`worker-src` 없음). (마) **가짜 백엔드**: `watch_open`이 resolve 표의 `playbackKind`가 `liveRewindHls`이면 `kind: 'hls'`와 `/pl.m3u8` 주소를 준다. `watch.spec.ts`는 playlist 주소를 `page.route`로 쥐고 있다가 깨진 playlist로 놓아 펼침 → 치명 오류 → 실패 Notice를 본다(chromium은 실제 재생을 하지 않는다). 갤러리 장면 '카드 미리보기 펼침(빠른 다시보기)'을 더했고 기준선은 Linux CI에서 받는다. (바) **번들 크기**: 동적 import로 청크를 나눠도 `gzipTotal`은 `dist` 전체 합이라 `size.dist_gz`가 늘어난다. 이 PR은 `ci/ratchet.json`을 올리지 않았고(CI 측정값만 쓴다), 로컬 측정값은 PR 본문에 적는다. 사람이 CI 값으로 올리고 RATCHET_LOG에 줄을 더한다.
114. **(받기 전 미리보기 PV-7 구간 찍기, 2026-10-20, 브랜치 `feat/preview-pv7`, 명세 `docs/design/features/preview.md` §11.2 PV-7·PV17·Q9, M-PV-5 대기)** 명세가 112를 PV-7에 배정했으나 PV-6L·PV-6이 112·113을 써서 114를 쓴다. (가) **WatchPanel**: props `markable`·`disabled`·`onmark(field, secs)`를 더했다. `markable`이고 **hls.js로 붙었을 때만**(`usingHls`) 재생기 아래 [시작 찍기]·[끝 찍기](`watch.mark.start`·`.end`, `Button size=sm`)를 그린다. 네이티브 m3u8 대체 경로·mp4 경로에는 그리지 않는다(Q9 (a)). 버튼은 video의 `loadedmetadata` 전에는 비활성이고(`metaReady`, 접거나 다시 열면 내린다) 카드 `busy`일 때도 비활성이다. 누르는 순간의 `Math.floor(video.currentTime)`을 `onmark`로 넘길 뿐 아무것도 계산하지 않는다. (나) **ResolveCard**: `markable = (tone === 'rewind')`, `disabled = busy`. `onmark`는 `rangeOpen = true`로 구간 줄을 펼치고 `rangeStart`/`rangeEnd`에 `formatClock(secs)`를 넣는다. 새 DTO·command·`effectiveRange` 변경은 없다: 영상 끝(내림 길이 이상)을 찍으면 기존 규칙대로 끝까지 받기가 되고, 끝을 시작보다 앞에 찍으면 [받기] 때 순서 오류가 난다. 앞 [받기]가 남긴 `rangeErr`는 손으로 칠 때처럼 찍어도 지우지 않는다(접을 때만 지운다). 받을 때 조각 경계로 넓어진다는 안내는 기존 `range.help`다. (다) **시험**: `WatchPanel.test.ts` 9개(버튼 없음 둘·메타데이터 전 비활성·시작/끝 값 내림·찍는 순간 읽기·disabled·네이티브 경로·재오픈)와 `receive.test.ts` 8개(빠른 다시보기만·클립 없음·구간 줄 펼침·끝 칸·영상 끝은 전체·enqueue range·순서 오류·rangeErr 유지·busy), 웹 E2E 2개(`watch.spec.ts`). `receive.test.ts`는 `hls.js/light`를 흉내로 막는다. 변형 확인: `floor`→`round`, `usingHls` 조건 삭제, `metaReady` 조건 삭제, `rangeOpen = true` 삭제는 시험이 잡는다. `mark`의 `!metaReady` 방어선은 비활성 버튼이 이미 막아 깨도 남는 변이다(이중 방어). (라) **갤러리**: 장면 `card-watch-hls-marked`(`카드 미리보기 찍기(빠른 다시보기)`)를 더했다. 기존 `card-watch-hls`는 비활성 찍기 버튼 한 줄이 늘어 모습이 달라진다. `design-shots` 기준선은 Linux CI에서만 만들므로 이 PR에서 만들지 않았다(artifact를 `shots.mjs --accept <run id>`로 받는다). 높이 예산(patterns.md §6)은 찍기 줄이 펼친 미리보기 안에서만 늘어 접힌 카드 506·542는 그대로다. (마) **머지 조건**: 사용자 실측 M-PV-5(hls.js 경로에서 찍은 시작·중간·끝 세 시각이 받은 결과와 조각 경계 넓힘 안에서 맞는가, 받을 화질을 미리보기와 다르게 고른 경우 포함)를 통과해야 한다. 불통과면 PV-7을 보류한다(range.md R18과 같은 처리).
115. **(미리보기 구간 편집 PVU-1 순수 모델, 2026-10-20, 브랜치 `feat/preview-ux-range-model`, 명세 `docs/design/features/preview-ux.md` §5.1·§6.2·§6.3·§11.2 PVU-1, `feat`)** 화면·command·가짜 백엔드·갤러리·e2e는 바뀌지 않는다. (가) **`app/src/lib/rangeEdit.ts`(새)**: 구간 편집 상태 규칙을 순수 함수 한 파일에 모았다(`timelineLength`·`selection`·`handleBounds`·`fractionOf`·`secsAt`·`clampHandle`·`handleKey`·`seekKey`·`moveHandle`·`nudge`·`mark`·`seekTargetOf`·`playStep`·`consumeOwnSeek`·`reachesEnd`). DOM·Svelte·`t()` 의존이 없고 `formatClock`·`parseClock`만 쓴다. (나) **`formatClockLong`(`format/duration.ts`)**: 손잡이 `aria-valuetext`용 `1시간 2분 3초`(0인 단위는 뗀다). 골든 JSON은 Rust와 공유하는 표라 더하지 않았다(앱 전용, `format.test.ts`에 단독 시험). (다) **명세와 달라진 점**: ① `nudge`는 `len`이 있고 2초 미만이면 `null`(`moveHandle`·`clampHandle`과 같은 "고칠 수 없음"). 명세는 `len = null`만 다뤘다. ② `nudge`에서 끝 칸이 빈칸이고 `len = null`이면 끝은 값을 몰라 `null`이고 시작 상한은 없다. ③ `nudge`에서 끝 칸 글자는 `len`이 있을 때만 `endText`(video 길이면 맨 끝은 `''`)를 거치고, `len = null`이면 시각 그대로다. ④ `consumeOwnSeek`는 표시가 맞든 틀리든 `pending: null`을 돌려준다(한 번 쓰고 버림). ⑤ `selection`의 접힘은 길이가 0이면 `band = false`다. ⑥ `nudge`는 못 읽는 다른 칸을 `selection`처럼 본다(시작 0, 끝 길이, 길이를 모르면 ∞). 그래서 `moveHandle`·`handleBounds`와 ±1초 단추의 경계가 같다(리뷰 반영). (라) **시험**: `rangeEdit.test.ts`(표 테스트 `it.each`, §6.2 표 전부 + 엣지: 소수 초·길이 1/2초·`floor(len)` = 시작+1·뒤집힘·빈 끝·`receive.effectiveRange`와 묶음)와 `format.test.ts`의 `formatClockLong`. 변형 확인(하나씩 깨면 실패): 최소 간격 1초(시작 상한 `o−1`·끝 하한 `o+1`·`nudge`의 `ec−1`)·접힘 되돌림 제거·video 끝 `''` 분기 제거·`playStep` 끝 경계(`<` → `<=`)·`consumeOwnSeek` 허용 오차·`handleKey` 수식 키 거름·`seekTargetOf` 길이 자르기·`selection` band 판정.
116. **(미리보기 구간 편집 PVU-2 구간 막대 컴포넌트, 2026-10-20, 브랜치 `feat/preview-ux-range-timeline`, 명세 `docs/design/features/preview-ux.md` §5.2·§11.2 PVU-2, D65·ADR-0028(잠정), `feat`)** 화면·command·가짜 백엔드·갤러리·e2e는 바뀌지 않는다(컴포넌트를 아직 마운트하지 않는다, PVU-3). (가) **`app/src/lib/components/receive/RangeTimeline.svelte`(새, 기능 컴포넌트)**: 막대 안에 선택 띠(`--accent`)·시작 앞 가림(`--track`)·재생 위치(`--fg` 2px 선)·손잡이 둘(`role="slider"`, `rangeEdit.handleBounds`·`clampHandle`·`handleKey`·`formatClockLong`을 부르기만 한다). 끌기는 `pointerdown`(`preventDefault` 뒤 직접 포커스, `setPointerCapture`) → `pointermove` `'drag'` → `pointerup` `'commit'` 한 번, 막대(손잡이 밖) 누름은 `onseek`만. 위치는 `style:--p`만 쓴다. (나) **문서**: README D65·ADR 목록, `adr/0028-range-editor.md`(새), components.md §2.30·§3 표·§2.20의 `--p` 문장, foundations §2.4(`fg / accent` 상태 표시 행 둘, 참고 행 `accent-pressed / surface` 둘)·§2.7 forced-colors 행, governance DL7·DS2·DT2의 `--p` 예외 범위, `design/tokens/contrast.tokens.json`(`fg / accent` 3:1 쌍 둘, 라이트 3.29·다크 3.74)과 쌍 수를 세는 시험(`tokens.test.mjs` 47, `contrast.test.mjs` 94), `spec-check.mjs`의 D 번호 상한 65. copy deck `watch.editor.a11y`는 쓰는 PR(PVU-3)에서 더한다. (다) **명세와 달라진 점**: ① 막대 누름(`onseek`)은 `disabled`(카드 busy)에서도 동작한다. 칸을 바꾸지 않는 영상 탐색이라서다(손잡이 끌기·키만 무시). ② 손잡이 조작에 오른쪽 아닌 버튼(`button !== 0`)은 무시한다. ③ 키로 값이 그대로여도(경계에서 한 걸음 더) `onmove(…, 'commit')`을 보낸다(부모가 영상을 그 시각으로 다시 옮긴다). ④ 손잡이 턱(`::after`)은 테두리 안쪽 안에서 `top: 0; bottom: 0`으로 그린다: DL2·DL11이 `-1px` 보정을 막아 명세의 "위·아래 끝에서 나온다"보다 테두리 두께만큼 짧다(갤러리 실측에서 조인다). ⑤ 붙은 손잡이의 누름 영역(시험 11)은 jsdom에 배치가 없어 "각 손잡이가 자기 손잡이만 잡는다"와 `data-side` 속성까지만 시험하고, 바깥쪽으로 펴진 `::before` 영역의 실제 좌표는 PVU-3 e2e·M-PVU-2 몫이다. (라) **시험**: `RangeTimeline.test.ts` 33개(이름·값·`aria-valuetext`, 서로 제한 경계, 키 커밋·클램프·`preventDefault` 범위·수식 키·IME, 끌기 drag/commit, `pointercancel`, 막대 누름·손잡이 누름 분리·오른쪽 버튼, disabled, 띠 on/off와 `--p` 값, Tab 순서, 뒤집힘 경계·`valuenow`, 붙은 손잡이, 길이 0, 부모가 넘긴 범위 밖 값 자르기). 변형 확인(하나씩 깨면 실패): `other` 항상 null·`closest('[role=slider]')` 제거·키/누름의 `disabled` 무시 제거·`isImeKey` 제거·`pointercancel` 처리 제거·`band` 항상 참·`button` 검사 제거·`valuenow` 자르기 제거. 리뷰 반영(PVU-2): 끌기는 누른 지점과 앵커의 거리(grab offset)를 빼고, 움직이지 않은 누름·놓음은 commit하지 않으며, 끌던 중 `disabled`가 되면 조용히 끝낸다. 턱 `::after`는 `pointer-events: none`, 몸통은 `pointer-events: none`이고 누름은 바깥쪽 절반 `::before`(`pointer-events: auto`)만 받아 붙은 상대 손잡이를 가리지 않으며, 바깥 영역과 함께 턱·몸통 겹침도 PVU-3 e2e에서 `elementFromPoint`(앵커 −3px)로 실측한다. 눌림 채움은 `aria-disabled`가 아닐 때만, forced-colors에서는 Highlight. 변형 확인 추가: grab offset 제거·`focus()` 호출 제거.
117. **(미리보기 구간 편집 PVU-3 편집 배치·구간 보기, 2026-10-20, 브랜치 `feat/preview-ux-range-layout`, 명세 `docs/design/features/preview-ux.md` §5.3·§6.3·§11.2 PVU-3, `feat`)** command·DTO·가짜 백엔드 command는 바뀌지 않는다. (가) **`ResolveCard`**: 빠른 다시보기 카드의 순서를 메타 → `WatchPanel` → `RangeField` → `.fields`(화질·폴더·이름)로 바꿨다(`RangeField` 인스턴스는 하나라 미리보기를 접고 펴도 다시 마운트되지 않는다). 막대 길이 `barLen = timelineLength(meta, videoSecs)`의 주인은 카드이고 `WatchPanel`이 `onduration`으로 알린 영상 길이를 `videoSecs`에 둔다. 찍기는 `rangeEdit.mark`(접힌 채 찍으면 다른 칸이 전체 값으로 돌아간다, PVU8·PVU9)를 거치고 앞 [받기]의 `rangeErr`는 남긴다. 손잡이로 고친 칸은 `rangeErr`도 지운다(V14). (나) **`WatchPanel`**: `markable && usingHls`이면 영상·`RangeTimeline`(메타데이터를 읽었고 `len`이 있을 때)·조작 줄(`[시작 찍기] [끝 찍기] [구간 보기] [시작부터 보기]` · Switch 구간 반복하기)을 `role="group"` 편집 영역(`tabindex=-1`, `data-local-keys`)으로 묶는다. 구간 보기는 `rangeEdit.playStep`·`consumeOwnSeek`·`reachesEnd`를 부르기만 한다(`timeupdate`·`seeked`·`pause`·`ended`). `seek(secs)`(export)는 먼저 구간 보기를 끄고 `[0, video.duration]`으로 자른다. 끌기 중에는 칸만 바꾸고 놓을 때·키에서 탐색한다. (다) **`App.svelte`**: 카드가 열려 있는 동안 `.main.has-card`의 `scroll-padding-bottom`이 sticky 바닥 줄을 비켜 가고 토스트와는 더한다. (라) copy deck `watch.editor.a11y`·`watch.range.{play,fromStart,loop}.label`, 용어집 행·`루프` 금지 패턴, content.md §15 행, patterns.md 목업·높이 예산 행(빠른 다시보기 578 [잠정]), components.md WatchPanel 규칙 ⑦. 갤러리 장면 `card-watch-hls-edit`(새)·`card-watch-hls-marked`(끝 시각 9000으로 바꿈), `watch.spec.ts`에 마우스 끌기+키 흐름. (마) **명세와 달라진 점**: ① `onfields`의 cause는 `'handle'`만 쓴다. 찍기는 기존 `onmark(field, secs)` 그대로 두고 카드가 `rangeEdit.mark`로 처리한다(PV-7 시험이 그대로 통과). ② 구간 칸과 손잡이의 접근 이름이 둘 다 "시작 시각"·"끝 시각"이라 `getByLabelText`가 둘을 함께 잡는다. PV-7 시험 도우미와 `watch.spec.ts`는 `getByRole('textbox', { name })`으로 좁혔다(검사 내용은 같다). ③ `scroll-padding-bottom`의 `+ 1px`는 DL11이 막아 `+ var(--space-4)`(윗줄과 포커스 링 몫)로 잡았다. ④ 영상 요소는 hls.js가 붙은 뒤에 편집 영역으로 옮겨지면 안 되므로(요소가 새로 만들어진다) 감싸는 `.editor` 요소를 늘 두고 `role`·이름·`tabindex`·`data-local-keys`만 `markable && usingHls`에 붙인다. ⑤ `pausedByUs` 깃발은 명세대로 두었으나, 우리가 `pause()`를 부르는 곳은 구간 보기가 이미 `off`로 바뀌는 끝 판정뿐이라 관찰 가능한 동작은 없다. ⑥ `seek()`는 메타데이터 전에는 모드만 끄고 탐색하지 않는다. ⑦ 막대 손잡이(너비 4px)는 두 손잡이가 24px 안에 붙으면 axe `target-size`(WCAG 2.5.8 간격 예외)에 걸린다: 좁은 폭에서 선택이 짧은 상태가 그렇다. 갤러리 장면은 손잡이가 멀리 떨어지게 잡았고 이 한계는 M-PVU-2·후속에서 본다. ⑧ 빠른 다시보기 카드 높이 578은 계산값이다(갤러리 측정으로 조인다). (바) **시험**: `WatchPanel.test.ts`(편집 영역 조건·끌기/키/막대 누름·`seek` 자름·`onduration`·구간 보기 표 행 전부·시작부터 보기·접기 초기화), `receive.test.ts`(순서·비재마운트·`len` 우선순위·V14·PVU9·enqueue range), `app.test.ts`(`has-card`, 합산 규칙). 변형 확인(하나씩 깨면 실패): `seek()`의 모드 끄기·끌기 중 탐색·`video.duration` 자르기·`consumeOwnSeek` 결과(항상 참/항상 거짓)·`band` 비활성·접기 초기화·`ended` 재시작·손잡이의 `rangeErr` 지움·`meta` 길이 우선·`mark` 전체 값 되돌림·`has-card` 클래스·토스트 합산. 로컬 `dist` gzip 증가량: JS +3.06 kB(82.33 → 85.39), CSS +0.37 kB(7.95 → 8.32), hls.js 조각 그대로(114.23).
118. **(미리보기 구간 편집 PVU-4 키보드, 2026-10-20, 브랜치 `feat/preview-ux-range-keys`, 명세 `docs/design/features/preview-ux.md` §5.4·§11.2 PVU-4, `feat`)** command·DTO·가짜 백엔드는 바뀌지 않는다. (가) **`WatchPanel`**: 편집 영역(`data-local-keys`)에 `onkeydown`(IME 가드 → `defaultPrevented`·입력칸 거름 → Alt·Ctrl·Meta 조합은 처리하지 않음). `KeyI`·`KeyO`(`e.code`라 한글 자판에서도 동작, Shift 없음)는 영상·손잡이·편집 영역·찍기 단추(`aria-keyshortcuts`가 달린 단추)에서만 찍고 받는 중·메타데이터 전에는 무시한다. Space는 손잡이·편집 영역에서 `video.paused`로 재생 ↔ 일시정지(단추·스위치·영상 위는 건드리지 않음). ←/→는 손잡이 밖(편집 영역·단추·스위치)에서 `seekKey` ∓5초로 `seek()`를 부른다(구간 보기 끔). 손잡이 화살표는 `RangeTimeline`이 이미 처리(`defaultPrevented`)하므로 겹치지 않는다. Esc는 하지 않는다. `mark()`는 `disabled`도 거른다. (나) **`GlobalShortcuts`**: Esc 예외를 `<video>`에서 `[data-local-keys]` 안 어디든으로 넓혔고(구간 칸 등 영역 밖 Esc는 그대로 카드를 닫는다), `editable()`을 `ui/focus.ts`로 옮겼다. (다) patterns.md §8에 편집 영역 키 4행·규칙 5("재생" 대신 "영상 보기"). `help/`는 바꾸지 않는다. (라) 시험: `WatchPanel.test.ts` '키보드(PVU-4)' 19개, `shortcuts.test.ts` Esc 영역 1개, `receive.test.ts` 5c(구간 칸 Esc는 카드를 닫고 영역 안 [시작 찍기]는 닫지 않음), `watch.spec.ts` 막대 누름 → I → O → `enqueue` range. (마) **명세와 달라진 점**: 없음. 영상 위 I/O가 네이티브 컨트롤 때문에 버블되지 않을 가능성은 명세대로 M-PVU-7 실기 확인 몫이다. 갤러리 장면은 화면이 바뀌지 않아 바꾸지 않았다.
119. **(미리보기 구간 편집 PVU-5 양방향·미세 조정·길이, 2026-10-20, 브랜치 `feat/preview-ux-range-nudge`, 명세 `docs/design/features/preview-ux.md` §5.5·§11.2 PVU-5, `feat`)** command·DTO·가짜 백엔드는 바뀌지 않는다. (가) **`RangeField`**: props `onfocusfield`·`onblurfield(field, relatedTarget)`·`onnudge(field, ±1)`·`canNudge`·`lengthText`를 더했다. 칸 하나와 [1초 당기기]·[1초 미루기](`Button size=sm`, 접근 이름 "시작 시각 1초 당기기" 꼴) 둘을 `.group`으로 묶었다(바깥 `.fieldrow-value`는 `wrap`). 320 폭 보통 글자에서 묶음 하나가 한 줄에 들도록 칸을 `flex: 1 1 0`·`min-width` 5글자·`max-width` 6글자로 두었고, `~`는 시작 묶음의 [미루기]와 한 덩어리(`.tail`)라 혼자 접히지 않는다. 구간 길이 caption은 칸 줄 아래 한 줄이다(`aria-live` 없음). (나) **`ResolveCard`**: 칸 포커스 때 글자를 기억하고 blur에서 (1) 바뀌었고 (2) `relatedTarget`이 `[data-local-keys]` 요소·`role=slider`가 아니고 (3) `seekTargetOf`가 숫자일 때만 `watchPanel.seek`을 부른다(미리보기가 닫혀 있거나 메타데이터 전이면 `seek`이 무시한다). `nudge`는 `rangeEdit.nudge`를 거쳐 칸을 고치고 `rangeErr`를 지우며 영상도 그 시각으로 보낸다(`canNudge`가 `nudge`의 null로 비활성을 가린다). 길이 줄은 `rangeSecs(range, meta 길이)`로 구간이 읽히면 구간 길이, 아니면 영상 길이이고 끝을 모르면 줄이 없으며, 고른 화질의 `qualitySize`가 있으면 `range.lengthSize.label`, 없으면 `range.length.label`이다. (다) copy deck `range.nudge.*`·`range.length*`, 용어집 "당기기·미루기"(`terms.json`, content.md §4·§15). (라) 시험: `receive.test.ts` PVU-5 18개(blur 6, 단추 8, 길이 4), `watch.spec.ts` 칸 blur 탐색 + ±1초 + 길이 + `enqueue` range. 핵심 구현 5곳(변경 비교·relatedTarget 거름·rangeErr 지움·canNudge·크기 포함 문구)을 깨서 잡히는 것을 확인했다. (마) **명세와 달라진 점**: 묶음 안쪽은 명세의 `nowrap`이 아니라 `wrap`이다(아주 크게 320에서 `nowrap`은 가로 스크롤을 만들었다. 보통 글자 320은 한 줄에 든다). 칸이 줄어들며 axe 대상 크기(24px)에 걸리던 것은 `min-width`로 막았다. 갤러리 `card-range`·`card-range-unknown`·`card-watch-hls-marked`·`card-watch-hls-edit`는 칸·단추 줄이 둘이 되어 `settleWatchTop`(미리보기 줄을 입력줄 아래에 둔다)을 더했고, e2e `getByLabel(range.start/end)`는 단추 이름과 겹쳐 `getByRole('textbox')`로 바꿨다. 갤러리 320×231 장면은 기존 `card-watch-hls-edit`가 이미 구간 줄을 펼친 채라(찍기가 연다) 장면을 더하지 않고 같은 장면이 단추·길이 줄을 담는다(기준선은 Linux CI 몫). `blur ... shift+tab` 시험은 실제 Shift+Tab 대신 Switch를 `relatedTarget`으로 준 blur로 고정한다(DOM 순서상 칸 바로 앞은 Disclosure summary이고 결과는 같다).
120. **(미리보기·구간 개편 PS-1 구간 칸 ↑/↓, 2026-10-21, 브랜치 `feat/preview-ux2-arrow-keys`, 명세 `docs/design/features/preview-ux2.md` PS1~PS4·§4.1·§11.2 PS-1, `feat`)** command·DTO·가짜 백엔드는 바뀌지 않는다. (가) **`RangeField`**: ±1초 단추 네 개와 `nudges` 스니펫·`NUDGE_*`·props `onnudge`·`canNudge`를 지우고 props `onfieldkey(field, e)`·`onfieldkeyup`을 더했다. 두 칸에 `onkeydown`·`onkeyup`과 `aria-keyshortcuts="ArrowUp ArrowDown"`을 단다. `~`는 시작 칸 곁에 그대로다. (나) **`ResolveCard`**: `nudgeRange`·`canNudge`를 `fieldKey`로 바꿨다. (`RangeField`가 `isImeKey`로 조합 중 키를 먼저 거른다: DX6은 keydown 리스너가 있는 파일에 `isImeKey`를 요구한다) ↑/↓가 아니거나 수식 키가 있으면 끝(기본 편집 동작을 남긴다), 그 밖에는 늘 `preventDefault`, 받는 중이면 끝, `rangeEdit.nudge`가 `null`이면 값 그대로, 아니면 칸을 고치고 `rangeErr`를 지우며 `focusText`를 새 값으로 바꾼다(blur의 중복 탐색 방지, PS3). 영상은 첫 keydown에만 따라가고 `e.repeat`이면 `pendingSeek`만 세워 keyup 또는 keyup 없는 blur에서 마지막 값으로 한 번 탐색한다(PS2). (다) copy deck `range.nudge.*` 여섯 키, 용어집 "당기기·미루기"(`terms.json`, content.md §4·§15), patterns §8 표에 "구간 칸: ↑ / ↓" 행. (라) 시험: `receive.test.ts` 단추 시험 9개를 ↑/↓ 시험 16개로 바꿨고(PS-1 시험 1~13), `watch.spec.ts`는 단추 클릭을 칸 `press('ArrowUp')`·`press('ArrowDown')`로 바꿨다. 핵심 구현 6곳(IME 거름·수식 키 거름·`focusText` 갱신·`repeat` 탐색 거름·`null`일 때 `preventDefault`·blur 남은 탐색)을 깨서 잡히는 것을 확인했다. (마) 갤러리 기준선(`card-range`·`card-range-unknown`·`card-watch-hls-marked`·`card-watch-hls-edit`)은 단추가 없어져 바뀐다. 기준선 파일은 이 PR에서 만들지 않고 Linux CI 실행의 artifact로 받는다.
121. **(미리보기·구간 개편 PS-2 표지 자리·지연 세션, 2026-10-21, 브랜치 `feat/preview-ux2-lazy-session`, 명세 `docs/design/features/preview-ux2.md` PS5·PS6·PS16·PS17·§4.2·§11.2 PS-2, `feat`)** command·DTO·가짜 백엔드는 바뀌지 않는다. (가) **`WatchPanel`**: 단계에 `idle`을 더했다(`closed`·`idle`·`opening`·`ready`·`failed`). 펴면(`onchange(true)`) `idle`만 되고 `watch_open`을 부르지 않는다. `idle`·`opening`은 같은 `.stage`(이미지 없는 16:9 장식 상자, `aria-hidden` 뗌)를 그리고 가운데에 `Button icon="play"` [영상 보기](`watch.start.label`, 접근 이름 `watch.start.a11y`)를 둔다. `opening` 동안 단추는 `loading`이라 포커스를 잃지 않고 연타는 무시된다. 단추 클릭이 `openSession()`이다. 접으면 `attempt += 1`·`closeSession()` 뒤 `idle`(다시 펴도 자동으로 열지 않는다). `ready`가 되면(mp4·hls.js의 `attachMedia` 뒤·네이티브 m3u8) `afterReady`가 `tick()` 뒤 **포커스가 [영상 보기] 단추나 `body`에 있을 때만** `<video>`로 옮기고 `play()`를 한 번 시도한다(거절은 `startPlay`가 조용히 받는다). `<video>`에 `tabindex="0"`을 더했다(이미 탭 순서에 있는 요소의 명시이고 jsdom·일부 웹뷰에서 `focus()`가 먹게 한다). 열기 실패(`opening → failed`)는 `afterFailed`가 같은 조건에서만 `<summary>`로 포커스를 옮긴다(게이트 거부는 받기와 같은 제목). 알림은 같은 순간 그려지는 Notice(`role=alert`)가 맡고 `announcer`는 부르지 않는다(두 번 들리지 않게). 재생 중 오류(`ready → failed`: `<video>` 오류·hls fatal·세션 만료)는 포커스가 `<video>`에 있을 때만 `<summary>`로 옮긴다(칸 등 다른 곳은 그대로). (나) copy deck `watch.start.label`(영상 보기)·`watch.start.a11y`(‘{title}’ 영상 보기), content.md §15 두 행. (다) 디자인 시스템: README D66(적용 단계를 밝힘: PS-2 표지 자리·누를 때 세션 / PS-3 한 섹션·기본 펼침), D64 행 끝 "→ D66", ADR-0029 새로, ADR-0027 상태 `폐기(→ 0029)`, components §2.29, `scripts/design/spec-check.mjs` D 번호 상한 66. (라) 시험: `WatchPanel.test.ts`에 `표지 자리·지연 세션(PS-2)` 13개(펴기만으로 `watch_open` 0, 연타·`loading`·포커스 유지, 준비 뒤 포커스·`play()` 한 번, `play()` 거절 무음, hls는 `attachMedia` 뒤, 단계 중 포커스가 옮겨 가면 `ready`·`failed` 모두 그대로, 열리는 중 접기, 준비 중 접고 다시 펴기, 실패 포커스·알림·재시도, 게이트 거부 알림, 재생 중 오류는 포커스 그대로, 빠른 다시보기도 `idle`)와 기존 "펼치면 `watch_open`" 시험을 "펼침 → [영상 보기]"로 고친 것(`WatchPanel.test.ts`·`receive.test.ts` `startWatch`). 변이 확인: 펴기에서 `openSession` 부르기(펴기 시험), 포커스 이동 제거(`ready` 포커스 시험 둘), 포커스 조건 제거(`ready`·`failed` 포커스 유지 시험), 접을 때 `attempt` 올림 제거(열리는 중 접기 시험 넷)가 각각 잡는다. (마) E2E `watch.spec.ts`: 펴기만 하면 `watch_open` 0·표지 자리 axe, [영상 보기] 뒤 1회. 기존 흐름에 [영상 보기] 한 걸음. 갤러리 `screens-data.ts`: 새 장면 `card-watch-idle`, 기존 `card-watch`·`card-watch-hls`·`-marked`·`-edit`·`card-watch-failed`에 [영상 보기] 클릭(기준선은 Linux CI 몫).
122. **(미리보기·구간 개편 PS-3 한 섹션·기본 펼침·빈칸 = 전체, 2026-10-21, 브랜치 `feat/preview-ux2-section`, 명세 `docs/design/features/preview-ux2.md` PS7~PS15·§4.3·§5·§9.1·§11.2 PS-3, `feat`)** command·DTO·bindings·가짜 백엔드 command는 바뀌지 않는다. (가) **섹션 하나**: 미리보기 줄과 "일부만 받기" 줄을 `WatchPanel`의 `Disclosure inline` 하나로 합쳤다. 제목은 빠른 다시보기 `watch.toggle.range`("미리보기·구간"), 일반 VOD·클립 `watch.toggle`("미리보기"). 안에는 위에서부터 영상 자리(표지 자리·재생기·실패 Notice) → 편집 영역(막대, 결합되면 조작 줄) → `below` 스니펫(카드가 그리는 `RangeField`, 칸의 주인은 카드)이다. `<details>`는 접혀도 자식을 두므로 접고 펴도 칸이 다시 마운트되지 않는다. (나) **기본 펼침·기억**: `stores/ui.svelte.ts`의 `previewOpen = $state(true)`를 Disclosure가 `bind:open`으로 묶는다(앱 메모리, 완료 그룹 접힘 `jobs.finishedOpen`과 같은 선례, 설정 파일에 쓰지 않아 앱을 다시 켜면 펼침, 카드 종류와 무관하게 하나). 마운트 때 이미 펼쳐져 있으면 `idle`로 시작하고, 마운트 `toggle` 사건은 `Disclosure.handleToggle`의 같은 값 거름으로 쓰기·`onchange`가 없다. (다) **구간 적용**: `ResolveCard`의 `rangeOpen`을 없애고 `sectionOpen = ui.previewOpen && tone === 'rewind' && watchable`이 `rangeInput.open`이다. 접힌 채 받으면 전체이고 칸 값은 남는다. 섹션을 접으면 앞 [받기]의 `rangeErr`를 지운다(`$effect`). `watchable`을 구간 줄에도 쓰므로 `notOwn`·`unknown` 빠른 다시보기 카드에서는 칸 줄이 사라진다(PS15, 동작 변경). (라) **빈칸 = 전체**: 칸은 카드마다 `''`로 시작하고 `initialEnd`도 `''`다. `receive.ts`의 `rangeError`·`effectiveRange`가 빈 시작 칸(공백 포함)을 0초로 읽고, `rangeEdit.nudge`도 빈 시작 칸을 0초로 읽으며, `seekTargetOf(text, len, h = 'end')`는 `h === 'start'`일 때 빈칸을 0으로 돌려준다(끝 빈칸은 `null`). `RangeField`는 `Disclosure`를 떼고 `open`·`lengthUnknown`·`ontoggle` props를 지웠으며 시작 칸 placeholder `range.fromBegin`("처음부터"), 끝 칸 `range.toEnd`("끝까지")를 늘 쓴다. 길이 줄은 구간이 전체이면 `range.wholeLength*`("전체 길이: …", 모르면 `range.whole.label` "전체 구간"), 구간이면 지금처럼 `range.length*`이고 끝을 모르는 구간은 줄이 없다. (마) **재생 전 막대·결합**: `WatchPanel`의 `editing`을 `coupled = usingHls && metaReady`(조작 줄·재생 위치·찍기·`seek()`·편집 영역 키)와 `barShown = markable && len && sel`(막대는 meta 길이로 재생 전·실패·네이티브 경로에도), `region = markable && (barShown || coupled)`(편집 영역 `role=group`·`data-local-keys`·키 처리기, PS14)로 나눴다. `.editor` 감싸개는 늘 두고 표지 자리·실패 Notice는 그 밖(위)에 둔다(그래서 [영상 보기] 위의 Esc는 카드를 닫는다). 조작 줄은 `markable && coupled`일 때만 그린다(메타데이터 전 비활성 찍기 단추가 "그리지 않음"으로 바뀜). `RangeTimeline`의 `position`은 `number | null`이고 null이면 위치 선이 없다. 막대 누름·손잡이 commit의 영상 탐색은 `seek()`이 `coupled`가 아니면 무시한다. (바) copy deck: 새 키 `watch.toggle.range`·`range.fromBegin`·`range.wholeLength.label`·`range.wholeLengthSize.label`·`range.whole.label`, 지운 키 `range.toggle`, content.md §15. 디자인 시스템: D65 한 문장·D66 적용 단계, ADR-0029 결정 보충, components §2.29·§2.30, patterns §6.5 카드 행·목업·§15 높이 예산(일반 VOD·클립 약 910, 빠른 다시보기 약 1000 [잠정]). (사) 시험: `receive.test.ts`·`rangeEdit.test.ts`(빈 시작 0초 표), `WatchPanel.test.ts`(재생 전 막대 9개·결합), `receive.test.ts`의 새 describe 12개(기본 펼침·기억·빈칸·재생 전 막대·실패해도 막대·접고 `watch_close`·`notOwn`/`unknown`·Esc 등)와 기존 "일부만 받기" 시험을 섹션 기준으로 고친 것, `RangeTimeline.test.ts`(`position` null). 변이 확인: 섹션 열림을 `rangeInput.open`에서 빼기·`coupled`를 `metaReady`만으로·막대를 `coupled`로 되돌리기·`rangeErr` 지움 제거·`position` null 거름 제거·`Disclosure`의 같은 값 거름 제거가 각각 시험에 잡힌다. (아) E2E: `watch.spec.ts`(기본 펼침·재생 전 막대·720×520 [받기] 뷰포트 안), `range.spec.ts`(펼치기 단계 제거, 접고 받기), 갤러리 `screens-data.ts`(펼치는 클릭 제거, 새 장면 `card-rewind-default`·`card-section-collapsed`, 기준선은 Linux CI 몫). (자) 알려진 한계: 기본 펼침으로 구간 막대가 첫 화면에 늘 노출돼 붙은 손잡이의 `target-size` 한계(preview-ux.md:636)도 노출이 늘었다(ADR-0029). 갤러리 `card-range`·`card-range-error`는 손잡이를 띄운 값으로 재고, 작은 창은 섹션 머리를 입력줄 바로 아래에 두고 잰다(`settleFields`). 리뷰 반영: 틀린 칸이면 길이 줄을 숨긴다(content.md 정의).
123. **(구간 편집 화면 RE-2 세션 수명 추출, 2026-10-22, 브랜치 `refactor/watch-session`, 명세 `docs/design/features/range-editor.md` §14.2 RE-2, `refactor`)** 동작·command·DTO·가짜 백엔드·갤러리는 바뀌지 않는다. `WatchPanel`의 세션 수명(`openSession`·`openHls`·`closeSession`·`attempt`·`onvideoerror`·hls.js 붙이기·떼기)을 `receive/watchSession.svelte.ts`의 `WatchSession` 클래스로 옮겼다. 밖에 보이는 값은 `phase`·`src`(`watch:` 주소)·`gateError`·`usingHls`뿐이고 세션 ID·hls 인스턴스·`attempt`는 `#private`이다. 메서드는 `start`·`expand`·`collapse`·`videoFailed`·`destroy`. 포커스 판단은 부른 쪽이 콜백으로 준다: `onready`(화면이 그려진 뒤, hls.js는 `attachMedia` 뒤)·`onfailed(videoFocused, cause)`(`cause` `open`이면 포커스가 비어 있을 때, `video`이면 영상에 있었을 때만 줄 머리로, 판단은 `WatchPanel`)·`onclosed`(재생 상태·보고한 길이 되돌리기). 명세 시험 8의 "포커스가 영상에 있었나" 인자에 열기 실패와 구분하는 `cause`를 더했다(두 경우의 복귀 조건이 달라서). 명세 시험 10의 노출 값(`src`·`phase`)에 `gateError`(시험 9의 게이트 문구용)·`usingHls`(영상·구간 결합 조건용)를 더했다. 닫기 순서(`hls.destroy` → `watch_close`)와 늦게 온 결과 버리기는 그대로다. 시험: `watchSession.test.ts` 새 22개, 기존 `WatchPanel.test.ts`·`receive.test.ts`·`watch.spec.ts`는 무수정.
124. **(구간 편집 화면 RE-3 셸·상태·진입, 2026-10-22, 브랜치 `feat/range-editor-shell`, 명세 `docs/design/features/range-editor.md` §14.2 RE-3, `feat`)** command·DTO·bindings·가짜 백엔드 command는 바뀌지 않는다. 빠른 다시보기 카드의 "미리보기·구간" 섹션을 없애고 구간 줄 하나 + 창 전체 구간 편집 화면으로 바꿨다(D67·ADR-0030, ADR-0029 `폐기(→ 0030)`). (가) **공용 모달 층 `ui/modalLayer.ts`**: 열린 층의 스택을 갖고 층이 붙거나 떨어질 때마다 "맨 위 층 말고 body의 모든 자식은 inert"를 다시 계산한다(층이 붙기 전부터 있던 inert 값은 기억해 되돌린다). 정리 순서는 스택에서 빼기 → 요소 떼기 → inert 다시 계산 → 연 요소로 포커스 복귀(연 요소가 사라졌으면 `returnFocus`). `Dialog.svelte`가 이것을 쓰도록 옮겼고(기존 Dialog 시험 무수정 녹색), Dialog Esc는 `e.repeat`면 `preventDefault`·`stopPropagation`만 하고 닫지 않는다. (나) **`ui/Sheet.svelte`**(창 전체 시트 뿌리: `role="dialog" aria-modal tabindex=-1`, `modalLayer`, CSS `.fullsheet`는 `--z-dialog`의 유일한 사용처 `design/ui.css`). (다) **`receive/RangeEditor.svelte`**(새): 초안 `draft`(`draftOf(applied)`로 시작)·검증 `applyDraft`(실패하면 화면은 열린 채 그 칸 아래 오류·`aria-invalid`·포커스, IME 조합이 아니면 전체 선택)·[닫기]/Esc는 초안만 버림(확인 없음)·편집 화면 [구간 지우기]는 초안만·세션은 [영상 보기]를 눌렀을 때만(`WatchSession` 재사용, `initialOpen: true`)·`coupled` 전에는 조작 줄 모두 `disabled`(늘 그린다)·길이를 모르고 결합 전이면 타임라인 대신 `rangeEditor.noLength.body`·대체 경로 안내 `rangeEditor.uncoupled.body`·옛 `RangeTimeline`과 옛 글자 조작 줄은 그대로 옮겨 왔다(RE-4·RE-5가 바꾼다)·Esc 순서(`e.repeat` 거름 → 영상 전체 화면이면 전파만 막음 → 닫기, 포커스가 body에 떨어져도 Esc 사다리 맨 안쪽 처리기가 같은 규칙)·Mod+Enter는 성공·실패와 관계없이 `preventDefault`+`stopPropagation`·Tab 순환(`trapTab`, 제목에서 Shift+Tab은 마지막 요소로)·`monitorSize`(ResizeObserver) 적용. (라) **`receive/RangeSummary.svelte`**(새, 카드 구간 줄): "구간 · 전체" 또는 `rangeSummary` 값 + [구간 편집…] + 구간이 있을 때만 [구간 지우기](확정값을 곧바로 지우고 포커스를 [구간 편집…]으로, 알림 `range.cleared.body`). 받기 요청 중에는 두 단추를 막는다. (마) **`ResolveCard`**: 칸·`rangeErr`·`videoSecs`·`barLen`과 칸 처리기를 모두 없애고 `applied`·`editorOpen`·`editBtn`만 둔다. 검사 열쇠·`checkOutput`·`enqueue`·화질 크기·저장될 이름은 `range = rangeApplies ? applied : null`(`rangeApplies = tone === 'rewind' && watchable`) 하나를 읽는다. 적용 알림(`range.applied.body`·`range.appliedWhole.body`)은 레이어가 떨어진 뒤(`tick`) 바뀐 것이 있을 때만 announcer로 한다. [받기]는 더 이상 구간을 검증하지 않는다. 창 Mod+Enter는 `defaultPrevented`이거나 `ui.rangeEditorOpen`이면 받지 않는다. (바) **`WatchPanel`은 일반 VOD·클립 전용**이 됐다(`markable`·`fields`·`len`·`below` 등 props와 구간 편집부 삭제, 기본 펼침·`ui.previewOpen`은 이 섹션에만). `RangeField.svelte` 삭제. `rangeEdit.ts`의 `Fields.open`·`begin`(접힘 되돌림)·`initialEnd` 인자를 지웠다. (사) **창 수준 거름(RE15·RE16)**: `ui.rangeEditorOpen`(레이어가 붙을 때 true, 떨어질 때 false)을 `GlobalShortcuts`(Mod+L·Mod+,·입력칸 밖 붙여넣기)·`InputPanel`(드롭)·`App`(macOS 메뉴 "설정…"·"…에 관하여")이 보고 무시한다. `GlobalShortcuts`의 Esc는 `e.repeat`를 무시하고 `[data-local-keys]` 예외는 지웠다. (아) copy deck: 새 키 `range.edit.label`·`range.clear.label`·`range.summary.label`·`range.summaryWhole.label`·`range.applied.body`·`range.appliedWhole.body`·`range.cleared.body`·`rangeEditor.title`·`.context.label`·`.apply.label`·`.timeline.title`·`.uncoupled.body`·`.noLength.body`, 지운 키 `watch.toggle.range`·`watch.editor.a11y`. `terms.json` `opensWindow`에 "구간 편집", 용어집 "타임라인"·"구간 편집". (자) 디자인 시스템: D67·ADR-0030·README 열린 항목 18, D66 행 끝 "→ D67", ADR-0029 상태, components §2.29(일반 VOD·클립 전용)·§2.31~§2.33·Dialog 모달 층 문단, patterns §6.5·§8(구간 편집 화면 키·길게 누른 Esc 규칙 6)·§9 F-10·§15(빠른 다시보기 약 546), content.md §4·§5.1·§5.2·§15, foundations §14 `VIDEO_MIN_H`, `spec-check` D 번호 상한 67(+시험). **명세와 달라진 점(가장 작은 타당한 선택)**: ① 새 CSS 토큰을 더하지 않았다. 토큰 gate가 컴포넌트 전용 치수의 속성 자리 어휘(DT7)·coarse 블록(DT11)을 고정하고 계산식 토큰이 모델에 없어서, 영상 최소 높이는 코드 상수 `VIDEO_MIN_H`(90), 조작 줄 최소 폭은 `controlsMinW(--control-h)` = 7×`--control-h` + 184(28 → 380, coarse 40 → 464)로 `rangeView.ts`에 뒀다. ② 좁은 레이아웃 신호는 커스텀 프로퍼티 `--layout-narrow`(DL7 위반) 대신 `layout.css`가 `block`으로 바꾸는 보이지 않는 표지 `.fullsheet-probe`를 `getComputedStyle`로 읽는다. ③ 레이어 뿌리를 `ui/Sheet.svelte`로 뽑았다(`role="dialog"`는 `ui/` 밖 금지 DS1, `--z-dialog`는 한 파일만 DT13). ④ 머리 줄은 sticky가 아니라 시트 안 세로 flex의 고정 줄이고 몸통(`.body`)만 스크롤된다(`--z-sticky`는 한 파일만 DT13). 그래서 `scroll-padding-top`도 필요 없다. ⑤ 영상 상자·조작 줄·모니터 바닥 높이는 `style:` 디렉티브(DS2 위반) 대신 계산값을 DOM에 직접 쓴다. ⑥ 모니터 `section`의 이름("영상")은 RE-4 문구 키(`rangeEditor.track.video.label`)와 함께 오므로 RE-3에서는 이름 없는 `section`이다. ⑦ 조작 줄 `role="group"`·이름(`rangeEditor.controls.label`)도 RE-5 키와 함께 온다. ⑧ 손잡이 누름 영역(`::before`)이 막대 가장자리 밖으로 반쯤 나와 몸통이 가로로 스크롤되어, 타임라인에 `padding-inline: var(--space-8)`를 줬다(RE-4의 새 손잡이가 바꾼다). 갤러리 기준선은 Linux CI에서 받는다(새 장면 `editor-idle`·`editor-coupled`·`editor-error`·`editor-native`·`editor-failed`·`editor-no-length`, `card-rewind-default`·`card-range`·`card-range-unknown` 다시 씀, `card-section-collapsed`는 일반 VOD 기준, 지운 장면 `card-watch-hls*`·`card-range-error`). 시험: `modalLayer.test.ts` 10개·`RangeEditor.test.ts` 124개(WatchPanel/receive의 구간 시험을 옮겼다)·`receive.test.ts` 다시 씀·`feedback.test.ts`·`shortcuts.test.ts`·`app.test.ts`·`rangeView.test.ts`·`spec-check.test.mjs`·E2E `range.spec.ts`(고쳐 씀)·`range-editor.spec.ts`(새)·`watch.spec.ts`(일반 VOD만). 변이 확인(각각 시험이 잡는다): 열림 조건 남기기·닫기에서 `applied` 쓰기·오류 때 닫기·inert 복원 빼기·저장값 복원 방식·창 처리기/Dialog의 repeat Esc 거름 제거·사다리 처리기가 전체 화면에서 false·뿌리 Mod+Enter `preventDefault` 빼기(vitest + Playwright)·정리에서 깃발 내리기 제거·카드 Mod+Enter의 `defaultPrevented` 거름 제거·메뉴/드롭/Mod+,/붙여넣기 거름 제거·카드 [구간 지우기] 포커스 이동 제거·적용 알림을 `tick` 없이·결합 전 조작 줄 활성·열 때 세션 열기. PR 본문에 로컬 `dist` gzip 증가량을 적는다. **리뷰 반영**: 반복(`e.repeat`) Mod+Enter는 뿌리가 막기만 하고 적용하지 않으며 카드 창 처리기도 받지 않는다(RE16 확장). [다시 시도] 뒤 포커스는 새 [영상 보기]로, 길이 없는 영상에서 세션이 닫히면 타임라인 안 포커스는 제목으로 옮긴다. 부제는 전역 클래스 `.fullsheet-context`(ui.css)로 옮겨 좁은 레이아웃(layout.css 두 블록)에서 두 줄까지 보인다. `noLength` 줄은 본문 크기 `--fg`. 포커스 복귀 시험 둘과 e2e Tab 도달 시험을 실제 행동을 고정하도록 고쳤다.
125. **(구간 편집 화면 RE-4 타임라인, 2026-10-22, 브랜치 `feat/range-editor-timeline`, 명세 `docs/design/features/range-editor.md` §14.2 RE-4, `feat`)** command·DTO·bindings·가짜 백엔드 command는 바뀌지 않는다. 카드 안 구간 막대 `RangeTimeline`(D65·ADR-0028)을 지우고 편집 화면의 타임라인 패널을 새 `receive/EditorTimeline.svelte`로 바꿨다(ADR-0028 `폐기(→ 0030)`, D65 행에 "→ D67로 바뀜"). 시간 영역 group 하나가 이름 칸(영상·소리, `aria-hidden`)과 트랙 칸(`.track`, 좌표의 유일한 기준 rect)의 두 칸 격자다: (확대했을 때만) 범위 막대 → 눈금 → 영상 트랙 → 소리 트랙, 구간 밖 흐림(`--range-dim`)·띠·지금 위치선·손잡이 둘. 손잡이는 보이는 12·누름 24, 화면 밖이면 DOM에서 빼지 않고 가장자리 32×64 꼴(같은 쪽 둘이면 32×32, 시작이 위)로 붙으며 누르면 값은 그대로 두고 `reveal`만 한다. 보이는 범위 `tview`·따라가기 `following`은 `RangeEditor`가 갖고(`rangeView` 순수 함수 `zoomAt`·`panBy`·`reveal`·`follow`·`ticks`·`wheelIntent`·`scrollThumb`·`dragViewEdge`), 휠은 `addEventListener('wheel', h, { passive: false })`로 직접 달며 처리한 이벤트에만 `preventDefault`한다. `+`·`-`·`0` 키(결합 전에도, 끌기 중·입력칸·수식 키는 제외), 눈금 두 번 누르기 ×2, 범위 막대(`role="scrollbar"`, 엄지 최소 폭 `--hit-min`, 몸통 끌기·가장자리 끌기·키), [전체 보기](`IconButton` `scan`, 툴팁 "전체 보기(0)"), 끌기 중 Esc 취소(손잡이가 먼저 받고 `ui.onEscape` 사다리도 같은 규칙), 길이가 바뀔 때 `retargetView`, `play` 이벤트에서 따라가기 켜기(반복 규칙은 RE-5). 앞당긴 것: `IconButton` `hint`, `shortcut.hint.label`, `platform` `zoomMod`·`EDITOR_KEYS`, 허용 목록 `scan`(Worker 아이콘 생성물은 앱에만 있는 아이콘이라 그대로), 안내 줄 세 문장(`range.help`는 시각 칸 FieldRow 도움말에서 안내 줄로 옮겨 한 곳에만 있고 칸은 안내 줄을 `aria-describedby`로 가리킨다). 새 토큰 `--range-dim`(`--ref-white-a60`·`--ref-black-a45`)·`--timeline-label-w`·`--timeline-lane-h`·`--timeline-lane-sm-h`·`--timeline-handle-w`·`--timeline-band-w`, 대비 쌍 5(라이트·다크 각 47 → 52). **명세와 달라진 점(가장 작은 타당한 선택)**: ① 대비 쌍 `fg / accent-ink`(명세 §7.8)는 라이트 2.79·다크 1.89라 3:1을 못 넘어 넣지 않았다. 지금 위치선은 손잡이보다 아래(겹치지 않음)이고 띠 줄(2px)을 가로지를 뿐이며 식별은 트랙·흐림 위 쌍(`fg / surface-pressed(+range-dim)`)과 머리 모양이 맡는다(foundations §2.4 주석). ② 흐림 위 트랙 쌍은 `design-tokens`가 합성 바탕을 모르므로 쌍의 바탕 이름을 `a+b`(b를 a 위에 합성한 불투명 색)로 쓸 수 있게 `tokens.mjs`(`resolveColor`·쌍 로더)와 시험을 넓혔다. ③ 대비 증가에서 띠 3px는 `contrast` 블록이 dimension 토큰을 못 받고(DT11) 리터럴 3px는 DL2·DL14가 막아, 컴포넌트가 `calc(var(--timeline-band-w) * 1.5)`로 키운다. ④ 토큰 속성 자리 어휘(DT7)에 `range`(색)·`timeline`(치수)을 더했다(foundations §1 표와 `check-tokens.mjs`). ⑤ 휠 리스너는 DX4가 `guards.ts`에만 허용하던 것을 `EditorTimeline.svelte` 하나로 넓혔다(`lint.mjs`·시험·governance DX4). ⑥ 요소마다 커스텀 프로퍼티가 `--p` 하나뿐이라(DL7·DS2) 띠·범위 막대 구간 위치는 "시작에서 시작하는 바깥 상자 + 안쪽 폭 상자" 두 겹으로 그리고, 엄지 폭·위치는 계산값이라 DOM에 직접 쓴다. ⑦ 좁은 레이아웃의 이름 칸 접기는 `layout.css` 두 블록 대신 RE-3의 표지 신호(`.fullsheet-probe`)를 `RangeEditor`가 읽어 `narrow` prop으로 준다(별도 경로를 만들지 않았다). ⑧ 손잡이 지금 위치선 머리는 12×8(명세 12×10, 간격 어휘에 10이 없다), 범위 막대 엄지 테두리는 2px(1.5px 금지 DL14). ⑨ 흐림 위 손잡이 쌍 중 `accent-ink / surface-2+range-dim`은 명세의 소리 트랙 쌍이다. `RangeTimeline.test.ts` 시험은 `EditorTimeline.test.ts`로 옮겨(새 손잡이·좌표) 늘렸고, `fractionOf`·`secsAt`(rangeEdit)은 쓰는 곳이 없어져 시험과 함께 지웠다(명세 §3.1). 갤러리 기준선은 Linux CI에서 받는다(새 장면 `editor-zoomed`·`editor-offscreen-end`·`editor-offscreen-both`, 확대 환경은 환경 행렬이 겹친다). 시험(`it(` 줄 수 기준): `EditorTimeline.test.ts` 새 69(옛 `RangeTimeline.test.ts` 39를 옮겨 늘렸다)·`RangeEditor.test.ts` 124 → 147(확대 키·안내 줄·따라가기·끌기 취소·화면 밖 손잡이·길이 변화·영역 이름)·`rangeView.test.ts` 57 → 69(`retargetView`·`zoomKey`·`zoomAnchor`·`visibleTicks`)·`platform.test.ts`·`actions.test.ts`(hint)·`tokens.test.mjs`(합성 바탕·ref 수·대비 쌍 수)·`lint.test.mjs`(DX4)·`contrast.test.mjs`·E2E `range-editor.spec.ts` +6(확대·눈금 두 번 누르기·범위 막대·화면 밖 손잡이·720/320 가로 스크롤). **구현 중에 더 달라진 것**: ⑩ 눈금 글자가 트랙 오른쪽 밖으로 넘치는 눈금은 그리지 않는다(`visibleTicks`, `TICK_LABEL_PX` 56: 320 폭에서 마지막 눈금 글자가 몸통을 가로로 넘쳤다. 명세 §7.6 `ticks`는 그대로고 그리는 쪽만 거른다). ⑪ 모니터 `section`의 이름은 `rangeEditor.track.video.label`(영상)이다(RE-3이 RE-4로 미룬 것). ⑫ 반복 Switch는 아직 조작 줄에 있고 패널 머리로 옮기는 일은 RE-5가 한다. ⑬ 토큰 생성으로 `worker/src/http/site-css.generated.ts`가 바뀐다(DT1이 앱·Worker 생성물의 공통 절을 바이트까지 같게 요구한다). 손으로 고친 Worker 코드는 없지만 이 경로가 `worker` 영역으로 잡혀 CI의 `worker` 작업이 돈다. ⑭ 쌓임 순서(위치선 → 손잡이)는 DOM 순서가 정하므로 시험이 `compareDocumentPosition`으로 고정한다. 변이 확인(각각 시험이 잡는다): `{passive:false}` 빼기·휠 축 합산·끌기에서 보이는 범위 자르기 제거·화면 밖 손잡이를 `{#if}`로 빼기·`reveal` 대신 값 이동·`+`/`-`의 따라가기 끄기 제거·엄지 최소 폭 제거·group rect로 x 재기·길이 변화 때 `clampView` 빼기. **리뷰 반영**: ⑮ 범위 막대 가장자리 끌기는 엄지 위치가 아니라 누른 점에서의 이동량(px)을 막대 비율(길이/폭)로 시간에 옮긴다(엄지가 최소 폭이면 엄지 식과 시간 식이 달라 1px에 보이는 범위가 크게 튀었다). 반대 끝은 누를 때의 보이는 범위에서 고정한다. ⑯ 범위 막대·[전체 보기]가 전체 보기로 사라질 때 포커스가 그 안에 있었으면 시간 영역 group으로 옮긴다(body로 떨어지면 뿌리 키가 먹지 않는다). ⑰ 낡은 `sbDrag`(가장자리 끌기로 막대가 끌기 도중 사라져 놓음을 못 받은 경우)는 막대가 사라질 때와 다른 포인터·누르지 않은 마우스 움직임에서 지운다. ⑱ 손잡이 끌기 값은 보이는 범위 안 정수로(하한 올림·상한 내림) 자른다(휠 확대 뒤 `view.start`가 실수일 때 내림이 범위 밖으로 나가던 것). ⑲ 끌기 중에는 Esc·Mod+Enter 말고 뿌리 처리기와 손잡이 키가 아무것도 하지 않는다(RE13), 끌기 중 타임라인이 사라지면 `ondrag(false)`를 알린다. ⑳ `range.help`는 타임라인이 없거나 대체 경로여도 안내 줄에 남고, 시각 칸은 안내 줄 전체가 아니라 그 문장(`id`)만 가리킨다. ㉑ 손잡이 slider의 `aria-controls`는 같은 쪽 구간 칸 id다(명세 §7.4). ㉒ `fit()`의 `following = true`는 확대 경로(키·휠·눈금·막대)가 모두 따라가기를 끄므로 관찰 가능한 시험이 없다(명세 §7.7을 지키는 방어 코드로 남긴다).
126. **(구간 편집 화면 RE-5 조작 줄·반복 토글·키 우선순위, 2026-10-22, 브랜치 `feat/range-editor-controls`, 명세 `docs/design/features/range-editor.md` §8·§9·§14.2 RE-5)** 조작 줄을 아이콘 단추 일곱의 3칸 격자로 바꾸고 [구간 보기]·[시작부터 보기]를 지웠다. ① **조작 줄**: `role="group"`(이름 `rangeEditor.controls.label`) 안에 왼쪽 지금 시각(결합 뒤에만, `--accent-ink`) · 가운데 `IconButton` md 일곱([시작 찍기] `flag-triangle-left`, [구간 처음으로 가기] `skip-back`, [5초 뒤로 가기] `rewind`, [영상 보기 ↔ 일시정지] `play`↔`pause`, [5초 앞으로 가기] `fast-forward`, [구간 끝으로 가기] `skip-forward`, [끝 찍기] `flag-triangle-right`) · 오른쪽 전체 길이. 보이는 시각은 `aria-hidden`, 숨은 글자(`rangeEditor.now.label`·`range.wholeLength.label`)가 짝이다. 키가 있는 단추는 툴팁 `{이름}({키})`(`shortcut.hint.label`, RE-4의 `hint`)와 `aria-keyshortcuts`(`EDITOR_ARIA_KEYS`)를 단다. 보기 단추는 한 요소에서 아이콘·이름·툴팁이 상태(`playing`: play/pause/ended 이벤트)에 따라 바뀐다(요소를 바꾸면 포커스가 body로 떨어져 뿌리 키가 먹지 않는다). 격자·좁은 레이아웃(첫 줄 시각 둘, 둘째 줄 단추)은 `ui.css` `.editor-controls`와 `layout.css` 두 블록(DL13)이다. ② **반복 규칙은 `<video>`의 `play` 이벤트 한 곳(`onplay`)이 판단한다**(§8.2): 조작 줄 단추·Space·네이티브 controls·[영상 보기] 뒤 `play()` 모두 같다. `rangeEdit.playStep`은 `PlayMode`를 `off|loop`로 좁히고(`'range'`·`'pause'` 동작 삭제, 타입 시험 `@ts-expect-error`가 지킨다) 사건에 `play`(반복 토글 값을 함께 받는다)·`toggle`(보는 중 토글)을 더했다. `SEEK_STEP_SECS = 5`는 `rangeEdit.ts`로 옮겼다. ③ **반복 토글**: 패널 머리 오른쪽의 `Button` ghost sm(아이콘 `repeat`, 글자 `watch.range.loop.label`)에 `aria-pressed`. 켜짐 모양은 `ui.css`의 `.btn[aria-pressed="true"]` 하나(면 `--surface-2`, 글자 `--fg`, 1px `--border-strong` 테두리, forced는 `Highlight` 면 + `HighlightText`). `playByUs` 표식은 두지 않았다(규칙이 경로에 따라 달라지지 않아 기록·시험용뿐이다). ④ **키(§9.1)**: I/O가 어느 단추 위에서도 찍는다(옛 `aria-keyshortcuts` 거름 삭제), Space·←/→·확대 키는 표대로(단추 위 ←/→는 5초, 칸은 캐럿, 범위 막대는 자기 몫). ←/→ 5초 탐색과 [N초 뒤로·앞으로]는 `stepBy` 하나다(따라가기를 켜고 확대했으면 `reveal`을 한 번). ⑤ **아이콘**: lucide-static 1.48.0의 `skip-back`·`skip-forward`·`rewind`·`fast-forward`·`flag-triangle-left`·`flag-triangle-right`·`repeat`을 `icons.ts`에 벤더링했다(도형은 모두 path라 d 문자열 그대로). 허용 목록(`ICON_BUTTON_ICONS`)은 11 → 19개(`play`·`pause`도 아이콘 단추로 허용), `repeat`은 글자가 있는 Button의 아이콘이라 목록 밖. foundations §9 표·§9.1 은유 표에 행을 더했다. Worker `icons.generated.ts`는 앱 아이콘의 부분집합이라 바뀌지 않는다(`design-icons` DI1·DI4·DI7 통과). ⑥ **문구**: `rangeEditor.controls/toStart/toEnd/back/forward/now.label` 여섯을 더하고 `watch.range.play.label`·`watch.range.fromStart.label`을 지웠다. 용어집 "구간 반복하기(토글 단추)" 하나로(content.md·`terms.json` 함께, DC10). 명세와 달라진 점: ⓐ **토글은 ghost 변형**이다. `Button` secondary는 늘 `--border-strong` 테두리가 있어 "켜짐에만 1px 테두리"라는 둘째 단서가 성립하지 않는다(명세 RE20의 "꺼짐은 테두리 없음"을 지키려면 ghost). ⓑ **토글은 결합 전에도 켤 수 있다**(조작 줄 밖이고 영상이 필요 없는 UI 상태라 `disabled`로 막지 않는다. 다음 보기 시작에서 모드를 건다). ⓒ **순서가 뒤집힌 구간(시작 ≥ 끝)에서는 반복이 걸리지 않는다**(`stepSel`이 `sel.band`가 거짓이면 null: 끝이 늘 시작 앞이라 무한 restart가 된다. 옛 [구간 보기] 단추는 비활성으로 막던 것). ⓓ `ownSeek`가 `video.duration`으로 자르고 `position`을 바로 갱신한다(조작 줄 시각이 한 박자 늦지 않게). ⓔ 조작 줄 오른쪽 칸의 숨은 "전체 길이: …"가 구간 줄의 길이 줄과 같은 글자라 시험은 `.range-length`로 범위를 좁힌다. ⓖ 조작 줄을 `EditorControls.svelte`로 뽑지 않고 `RangeEditor` 안에 두었다(명세 §14.2는 새 파일 권장): `videoEl`·`playMode`·`pausedByUs`·`following`·`coupled`를 단추와 `<video>` 처리기가 함께 읽고 써서, 뽑으면 상태 여럿을 props·콜백으로 넘기는 얕은 컴포넌트가 되기 때문이다. 시험도 `RangeEditor.test.ts`에 있다. ⓗ 리뷰 반영: 결합 전(mp4·네이티브 m3u8)에는 `<video>` 처리기(`onplay`·`ontimeupdate`·`onseeked`·`onpause`·`onended`)가 반복 규칙을 돌리지 않고 `playMode`를 끈다(토글은 켜 둘 수 있어도 영상을 옮기지 않는다, RE8·§5.5). ⓕ e2e: 조작 줄의 보기 단추 이름("영상 보기")이 표지 자리 단추("‘제목’ 영상 보기")의 부분 문자열이라, [영상 보기] 클릭은 `.stage` 안으로 좁혔다(`receive.test.ts`도 `/^‘.+’ 영상 보기$/`). coarse(40px)는 Chromium 컨텍스트가 `any-pointer: coarse`를 켜지 않아 `--control-h`·`--control-h-sm`·`--hit-min`을 직접 걸어 흉내 낸다(토큰 블록 값은 DT가 본다). 테스트: `rangeEdit.test.ts` playStep 표(31행 + 보강 2)·`RangeEditor.test.ts`(구간 반복 19·조작 줄 14·키 우선순위 9, 옛 구간 보기 시험은 반복 시험으로 옮겨 수를 줄이지 않았다)·`platform.test.ts`·e2e 조작 줄 넷(툴팁·키 흐름·반복 되돌림·720×520 확대 380/464)·갤러리 `editor-loop-on`·`editor-controls-coarse`(기준선은 Linux CI에서 받는다). 변이 확인(각각 시험이 잡는다): `PlayMode`에 `'range'` 되살리기(`pnpm check`), `onplay`에서 반복 규칙 빼기(네이티브 play 행), 단추 위 ←/→ 거름 되살리기, Shift 확대 거름, 결합 전 거름 제거, 보기 단추 `hint` 제거, `toEnd`의 모드 끄기 제거, `stepSel`의 `band` 거름 제거, I/O의 `aria-keyshortcuts` 거름 되살리기.
127. **(생방송 일시정지 제거·녹화 마치기 확인 D8·방송 종료 뒤 이어받기, 2026-11-01, 브랜치 `fix/live-pause-resume`, `fix`·`feat`)** command·DTO·bindings·`jobs.json` 형식은 바뀌지 않는다. (가) **게이트 수정(막다른 길의 뿌리)**: `App::admit_job`은 컨텐츠가 `ContentRef::Live { channel_id }`이면 `admit_checked`의 `fetch`를 조회 없이 `Ok(Some(channel_id))`로 준다. 코어가 같은 채널로 live-detail을 부르므로(`client.rs`) 응답의 채널 = 요청한 채널이라 조회해서 얻을 것이 없다. 로그인 확인·`classify`·`needs_recheck`·거부 시 `note_channel`은 그대로 지난다. 그래서 방송이 끝난 뒤 `resume_job`이 `NotLive`로 거부되던 것이 코어의 조회 없는 마무리 길(`finish`)까지 가서 받은 부분까지 저장하고 완료된다. `.part`가 없으면 코어가 조회해 `Failed(NotLive)` 카드로 끝난다. **app.md 77의 "게이트는 live-detail의 채널 ID로 판정"과 ADR-0025 "게이트는 그대로다"는 생방송에 한해 이 항목이 개정한다**(`jobs.json` 변조 걱정: 생방송의 컨텐츠는 채널 그 자체라 `content.channel_id`를 바꾼 변조는 본인 채널 녹화를 요청한 것과 같고, 마무리 경로는 네트워크를 쓰지 않으며 sidecar의 `recording_id`·content가 기록과 같아야 `.part`를 받는다). `enqueue`·`resolve`는 바꾸지 않는다. (나) **생방송은 어느 경로에서도 `Paused`가 되지 않는다**: `DownloadManager::pause`는 생방송이면 상태와 무관하게 `invalidInput`(옛 `Finish` 우회 삭제), 대기 중 생방송의 `stop_job`은 상태를 그대로 둔 채 `Ok`, `End::Cancelled`+`Finish`는 생방송이면 `Interrupted`. `quit`·reconcile·자동 이어받기·CLI는 그대로(CLI는 생방송 주소를 받지 않는다). 옛 `Paused` 생방송 기록은 읽기만 받는다. (다) **어휘**: 생방송의 paused·interrupted는 상태 줄 "녹화 끊김"/"녹화 끊김 · {bytes} 받음"(`job.live.interrupted*`), `notLive`는 job 자리에서 [다시 녹화](`ActionId` `recordAgain`, 주소를 다시 불러와 카드의 [받기])를 주고 resolve 자리는 그대로, D1·D5 본문은 받는 중이 전부 생방송이면 `dialog.closeLive.allBody`·`dialog.updateLive.allBody`(D5는 섞임 `dialog.updateLive.body`, 없음 기존). (라) **D8**(D68·ADR-0031): `needsStopConfirm(job, p)`(`receivedBytes > 0`)이면 `JobsStore.act("stop")`이 `stopConfirm`만 세우고 `JobList`의 `ConfirmDialog`가 연다. 왼쪽 [녹화 마치기](`action.stopRecording` 재사용, tone 없음), 오른쪽 [계속 받기](`dialog.cancel.keepRunning`), `confirmStop()`·`cancelStopConfirm()`·`stopConfirmSize`. 0바이트면 바로 `stopJob`. 갤러리 장면 `dialog-d8`(기준선은 Linux CI). **명세와 달라진 점**: ① 본문을 `{size}까지 받았어요. 받은 만큼 저장하고 녹화를 끝내요. 되돌릴 수 없어요.`로 했다(명세의 `{size}를`은 DC3 위반). ② `dialog.stopLive.confirm` 키는 만들지 않았다(`action.stopRecording`과 값이 같아 DC11이 막는다). ③ `notLive` job 자리 동작은 오류 표에서는 `[recordAgain]` 하나이고 조각이 있으면 `jobs.ts`가 [이어받기]를 앞에 붙인다. ④ 전부 생방송 판정은 D1·D5 모두 `liveCount >= 셸이 센 수`다(프런트 상태가 늦게 와도 "나머지는 일시정지돼요"를 말하지 않는다). ⑤ `spec-check`의 결정 번호 상한을 68로 올렸다. ⑥ (리뷰 반영) 영상 조각이 없는(`partialBytes` 없음) 생방송의 paused·interrupted는 [이어받기] 대신 [다시 녹화][취소]이고 B1 모두 이어받기(`resumableInterrupted`)에서도 뺀다. 명세 B 표는 [이어받기]를 두었지만, 방송이 다시 켜져 있으면 게이트가 조회 없이 통과시키고 코어가 init `.part`를 지운 뒤 지금 방송을 옛 제목·시각의 파일로 녹화한다(셸 자동 이어받기 `auto_resume_video`가 같은 이유로 뺀다). 셸 `resume_job`은 그대로 받는다(실패의 [다시 시도] 뜻을 바꾸지 않는다). ⑦ (리뷰 반영) `needsStopConfirm`은 받는 중이면 녹화 길이(`liveRecordedSecs`)도 0보다 커야 한다: 코어는 구멍만 셌을 때도 init 길이를 bytes로 알리고 그때 결과는 `NothingRecorded`다. ⑧ (리뷰 반영) D8이 열린 사이 그 녹화가 받는 중이 아니게 되거나 사라지면 `JobsStore`가 닫는다(본문 크기는 연 시점 값이다). 시험: Rust `manager_live.rs`(`pause_rejects_live`·`pause_rejects_queued_live`·`stop_queued_live_is_noop`·`finish_then_cancelled_live_is_interrupted_not_paused`, 마지막은 분기를 꺼서 실패하는 것을 확인), `app_ownership.rs`(방송 종료 뒤 이어받기 완료·조회 0건 등 5개), vitest(`jobs.test.ts`·`errors.test.ts`·`stores/jobs.test.ts`·`closeguard.test.ts`·`update.test.ts`·`components/jobs/jobs.test.ts`), e2e `live.spec.ts`. 남은 것: 실기(방송 종료 뒤 이어받기, D8), D62 과업.
128. **(업데이트 바뀐 점 D69·ADR-0032, 2026-11-01, 브랜치 `feat/release-notes`, 명세 이 문서, 타입 `feat`라 다음은 0.14.0, DTO·command·bindings 변경 없음)** (가) `release/notes/<버전>.md` → xtask `manifest --notes` → `latest.json` `notes`(cicd.md 구현 중 변경 122). (나) 셸 `update::clean_notes`가 `info_of`에서 줄로 먼저 나눈 뒤 줄마다 `clean_display_text`·표시(`- `·`* `·`• `) 하나 떼기·자소 80개 자르기, 앞 5줄만 남긴다(`consts.rs` `UPDATE_NOTES_*`). (다) 프런트: `Notice`의 `details` 슬롯(동작 줄 뒤·`help` 앞, 라이브 영역 밖), `app/UpdateNotes.svelte`(`Disclosure inline` "이번 버전에서 바뀐 점", 기본 접힘, `li > bdi`, `{@html}` 없음), `display.ts` `updateNoteLines`(셸과 같은 표의 이중 방어, mock·e2e는 셸을 거치지 않는다), `UpdateBanner`의 `notes` prop은 `status === null`이고 정리 뒤 줄이 있을 때만 슬롯을 넘긴다. Worker는 고치지 않는다(worker.md 구현 중 변경 111). **명세와 달라진 점**: ① 과제의 "업데이트 대화상자" 대신 배너 B4다(D5는 받는 중인 작업이 있을 때만 떠서 대부분의 사람이 못 본다, ADR-0032 (나)·(다) 기각). ② 항목은 최소 1개다(과제는 3줄이었다. 수정만 있는 패치 릴리스를 위해 느슨하게 정했다). ③ `versions` gate에는 노트 존재 검사를 넣지 않았다(cicd.md 122 (라)). ④ foundations §14 상수 행은 셸 상수 커밋에(DT15가 같은 커밋에서 요구), `design/copy/terms.json`·content.md 용어집·§15.1·README D69 행·ADR-0032·spec-check 상한(D69·V11)은 화면 커밋에(`design-copy`·`spec-check`가 같은 커밋에서 요구) 함께 들어갔고, 나머지 문서(components·patterns·governance·cicd·worker·versioning·PR 템플릿·ROADMAP)가 문서 커밋이다. 시험: Rust `xtask`(공유 벡터·`check_manifest` 음성·`--notes` 파일), `shell/tests/update.rs`(`clean_notes` 줄 분리·5줄·80자소·BIDI·꺾쇠), vitest(`display.test.ts` `updateNoteLines`, `feedback.test.ts` details 위치, `update.test.ts` 배너 notes), e2e `update.spec.ts`와 갤러리 장면 `update-notes`, `release.test.mjs`·selftest (n1)~(n4), Worker `updater.test.ts`. 남은 것: 실기에서 배너 펼침 확인, D62 과업(V11), `design-shots` 기준선(Linux CI artifact), versions gate의 PR 단계 노트 검사.
129. **(포커스 낙하 세 경로 복구·업데이트 실패 배너 두 문장, 2026-11-02, 브랜치 `fix/ux-focus-recovery`, UX 감사 §1.1·§1.8, `fix`)** command·DTO·bindings·가짜 백엔드·갤러리는 바뀌지 않는다. patterns.md F-4("`body`로 떨어지지 않는다")의 구현 공백을 막는다. 새 D·ADR 없음. (가) **작업 행이 그룹을 옮기거나 누른 버튼이 사라질 때**: 그룹마다 keyed `{#each}`가 따로라 상태가 바뀌면(받는 중 → 멈춤, 실패·멈춤 → 대기, 받는 중 → 완료) article이 새로 생기고, 같은 그룹 안에서도 상태별 버튼(`{#each buttons.primary as a (a)}`)이 사라져 포커스가 body로 떨어졌다. `JobList`가 행 안에서 마지막으로 포커스를 받은 요소를 기억하고, 그 요소가 DOM에서 빠졌고 포커스가 body이며 그 작업이 목록에 남아 있으면 그 행 **article**로 되돌린다(상태 이벤트·그 작업의 진행 이벤트마다, `tick` 뒤, 모달이 열려 있으면 하지 않는다). 엔진마다 노드 제거 때 `focusout`을 내는지가 달라 이벤트에 기대지 않는다. `relatedTarget` 없는 `focusout` 뒤 그 요소가 연결된 채 포커스가 body로 갔으면(포인터로 빈 곳을 누름) "떠남"으로 적고 되돌리지 않는다. **동작 변경**: 이 "떠남"은 기존의 "행이 지워지면 이웃으로" 복구에도 적용해, 빈 곳을 누른 뒤 그 행이 지워져도 포커스를 빼앗지 않는다(roving 기억 `focusedId`는 남긴다). 같은 그룹 안에서 노드가 옮겨지기만 하는 경우는 덮지 않는다(지금 그룹 안 정렬은 상태로 바뀌지 않는다). (나) **업데이트 실패 ↔ 진행을 같은 노드로**(worker.md 77 (가)의 보장을 실패 경로까지 넓힌다): 실패(`failed`, 다시 받을 새 버전이 있음)도 `UpdateBanner`가 그린다(tone warning·제목 `update.failed`·본문 `common.keepUsing`·버튼 [다시 시도]는 [지금 업데이트]와 같은 동작 id라 같은 노드·[×]는 실패만 닫음·바뀐 점 접는 줄 없음). `AppBanners`는 `pickBanner`의 `updateBusy`에 `update.pending`을 더해, [다시 시도] 직후 첫 진행 이벤트·결과 전에도 B4 진행 자리를 지킨다(B1·엔진 배너로 갈아타 누른 버튼을 잃지 않게). phase를 미리 바꾸지 않으므로 77 (라)는 그대로이고, `pickBanner` 표는 바뀌지 않는다(입력 값만). 서명 확인 실패(`untrusted`, danger·`role=alert`·버튼 없음)와 다시 받을 새 버전이 없는 실패는 따로 그린다(살아 있는 노드에서 alert↔status를 바꾸지 않는다). (다) **D8 자동 닫힘 뒤 포커스**(127 ⑧은 그대로): `Dialog`·`ConfirmDialog`에 `returnFocus` prop(공용 `modalLayer`의 그것)을 더했고, `JobList`는 D8이 열려 있는 동안 작업 id와 자리를 잡아 두었다가 연 [녹화 마치기]가 사라졌으면 그 행 → 다음 행 → 이전 행 → 목록 제목으로 옮긴다. 완료 낭독은 이미 있어(jobs store 완료 줄) 새 문장은 없다. (라) **§1.8 업데이트 실패 배너 두 문장**: patterns.md §12·§2.3과 content.md §15.1이 정한 "`update.failed` + `common.keepUsing`"을 이제 지킨다(`update.failed`가 뒷문장을 뺀 새 값으로 바뀐 뒤 keepUsing이 빠져 있었다). 새 copy 키 없음. (마) **하지 않은 것**: D2·D7·D5(업데이트 확인)에 `returnFocus`를 달지 않았다(D5는 B1·엔진 배너가 함께 있으면 needsConfirm 뒤 업데이트 배너가 내려가 [나중에] 뒤 포커스가 body로 남는다. 업데이트 배너 우선순위를 확인 단계까지 넓히는 일은 patterns.md §1.4 결정이라 따로 다룬다). 그룹을 한 `{#each}`로 합치지 않았다. **명세와 달라진 점**: 테스트 2는 받은 부분(`partialBytes`)이 있는 실패 행의 첫 동작이 [이어받기]라(`jobButtons`, D8) 그 버튼으로 전제를 확인한다(호출은 같은 `resume_job`). 테스트 8은 대화상자 포커스가 `focusout`으로 `focusedId`를 비우는 경로가 먼저 막아, `modalLayerDepth`·`activeElement` 검사는 겹친 안전장치다(둘을 함께 지워도 이 테스트는 그대로 녹색). 테스트: `jobs.test.ts`(Space·Enter·이어받기·안쪽 버튼·떠남 둘·모달·D8 자동 닫힘 셋), `feedback.test.ts`(`returnFocus`), `update.test.ts`(두 문장·같은 버튼 셋·버튼 없는 실패), e2e `flow.spec.ts`·`live.spec.ts`·`update.spec.ts`. 실기 확인(VoiceOver·NVDA에서 Space 뒤 포커스·스크롤이 튀지 않는지)은 감사 보고서 §5 표 그대로 남는다. **리뷰 반영**: (바) [다시 시도]로 시작한 요청이 첫 진행 이벤트·결과 전(`pending`, phase `idle`)인 동안 `AppBanners`가 `retrying`을 `UpdateBanner`에 넘겨 실패 모양(tone warning·제목 `update.failed`·본문 `common.keepUsing`)을 유지하고 [×]·바뀐 점 접는 줄을 감춘다. 버튼 이름은 [다시 시도] 그대로 `loading`만 켠다(진행 문구가 오면 그때 [지금 업데이트]·진행 글로 바뀐다). 라이브 영역에 새 버전 문장이 한 번 더 읽히지 않는다. (사) `modalLayer`는 opener가 `document.body`이고 `returnFocus`가 있으면 '연 요소 없음'으로 보고 `returnFocus`를 부른다(WKWebView는 마우스로 누른 `<button>`이 포커스를 받지 않아 D8을 마우스로 열면 opener가 body다). `returnFocus`가 없는 층은 그대로 body로 돌린다. (아) 진행 이벤트만으로 버튼이 사라지는 경우(finalizing)는 테스트를 더했다. 다만 `JobList`의 `jobs.state.progress.get(id)` 줄을 지워도 `jobs.state`가 이벤트마다 통째로 바뀌어 `groups`·`order`가 다시 계산돼 그 effect가 돌므로 그 줄은 의존을 글로 남기는 중복이다(그 줄만 지워도 녹색인 것은 리뷰의 전제와 달리 `groups`가 진행 이벤트에도 바뀌기 때문이다).
130. **(저장한 네이버 로그인 정보가 꺼져 있을 때 안내, 2026-11-02, 브랜치 `feat/ux-cookie-saved-off`, 명세 UX 감사 §1.3 추천 C, 타입 `feat`, 새 D·ADR 없음)** **34의 "`set_naver_cookies`는 사용 여부를 바꾸지 않는다"를 처음 저장할 때만 부분 개정한다.** (가) 저장된 쿠키가 없던 상태(깨진 `credentials.json` 포함, `dto()`·36(가)와 같은 판정)에서 `set_naver_cookies`가 성공하면 `use_naver_cookies`도 켜고 새 쿠키 클라이언트로 바꾼다. 이미 저장된 값이 있으면 34대로 사용 여부를 지킨다(일부러 끈 사용자). [값 지우기] 뒤 저장은 다시 "처음"이다. 처음 저장인데 설정 저장이 실패하면 쿠키는 저장된 채 꺼져 있고 `settings` 코드 오류를 올린다(값 없는 고정 문구, 경고 로그도 남긴다). 프런트 `setCookies`는 이 코드면 B2 배너에 올리고(`[다시 시도]`는 `{ useNaverCookies: true }` 패치), 설정을 다시 읽고, CookieSection은 입력칸을 비운다(저장은 됐다). 오류 문구는 쿠키 섹션에 또 보이지 않는다. (나) 옛 설정 가져오기 매핑(`legacy.rs:180`, core.md 결정)과 36의 적용 규칙은 바꾸지 않는다. 그래서 옛 "성인 컨텐츠"가 꺼져 있던 사용자는 여전히 "저장됨·꺼짐"으로 들어온다. 이 경우를 문구로 덮는다. `ErrorContext.naverCookiesSaved`를 더하고 `authRequired`(받기 단계 밖)·`noPlayback` adult에서 `!cookiesEnabled && naverCookiesSaved`이면 본문 "…저장한 네이버 로그인 정보를 켜면 받을 수 있어요." + 동작 `enableCookies`([네이버 로그인 정보 켜기…])를 쓴다. 우선순위는 켜짐 > 저장됨·꺼짐 > 없음이다. (다) `enableCookies`는 바로 켜지 않고 `ui.goSettings({ cookies: 'switch' })`로 고급 절을 펼쳐 사용 스위치에 포커스한다(스위치가 비활성이면 첫 입력칸). 바로 켜기는 R·D·T마다 "켠 뒤 다시 시도할지"를 따로 정해야 해 고르지 않았다. 사용 스위치에 `aria-describedby`(저장 상태 글)를 단다. (라) D3: `LegacyCandidate.cookiesOff`(읽기 전용 = 가져오기가 옛 쿠키를 실제로 가져옴 && 옛 매핑 결과 꺼짐)를 더하고, 참이면 목록 아래 `dialog.legacy.cookiesOff.help`를 보인다. DTO가 바뀌어 bindings를 다시 만들었다. command는 그대로다. `hasCookies`·`cookiesOff`는 `legacy_candidate()`가 부를 때마다 `import_legacy`와 같은 조건(지금 저장된 쿠키가 없고 헤더로 쓸 수 있는 값)으로 다시 계산하므로, 이미 저장된 쿠키가 있으면 둘 다 거짓이다. (마) 오류 문구의 쿠키 갈래는 지금 설정이 아니라 **실패한 그때** 쿠키를 보냈는지(`ErrorContext.cookiesAtFailure`)로 정한다. 작업은 `JobsStore.cookiesAtFailure`(실패 이벤트를 받을 때 적고, 실패에서 벗어나거나 지우면 잊는다), 불러오기는 `ResolveState` error의 `cookiesAtFailure`, 카드 오류는 오류가 생긴 때의 값을 쓴다. 보낸 채 실패했으면 지금 꺼져도 "만료됐어요"이고, 안 보냈는데 지금 켜져 있으면(켜고 돌아옴) 같은 제목에 "네이버 로그인 정보를 켰어요. 다시 시도해 주세요." + [다시 시도·다시 불러오기]다. 이 실행에서 실패를 보지 못한 작업(앱을 다시 켠 뒤 복원된 실패 항목)은 기록이 없어 지금 설정을 쓴다. 시험: Rust `services.rs`(처음 저장 켜짐·다시 저장 꺼짐 유지·지운 뒤 처음·깨진 파일·설정 저장 실패·`cookie_toggle_swaps_client` 재구성·후보 `cookies_off`), `dto_json.rs`, vitest(`errors.test.ts` 골든·반복 차원·라벨, `jobs.test.ts`, `ui.test.ts`, `settings.test.ts` 포커스·설명·D3, `receive.test.ts`, `components/jobs/jobs.test.ts`), e2e `settings.spec.ts`. 남은 것: 실기에서 [켜기…] 뒤 스위치 포커스·낭독(VoiceOver·NVDA). 리뷰 반영(Codex): (마)의 "실패한 그때"를 **요청을 보낸 때**로 고친다. 실패가 도착한 때의 설정을 적으면, 꺼진 채 보낸 요청이 도는 동안 켠 사용자가 "만료됐어요" + [다시 넣기]만 본다. 셸은 불러오기에서 요청을 받은 그때 클라이언트를 잡고(`services.rs` `resolve_checked`의 `self.client()`), 작업은 `queued → running`(`manager.rs` `start`의 `(self.client)()`, 같은 잠금에서 `Status(running)`을 낸다)에서 잡아 그 실행 내내 쓴다. 그래서 `ResolveStore.load`는 `await` 전에 값을 잡고, 카드의 `check_output`·`enqueue` 오류도 같다. `JobsStore`는 running으로 바뀐 것을 처음 본 때의 설정을 작업 id별로 적어 실패 기록에 쓴다(없으면 지금 설정, `queued`로 돌아가면 잊는다). 프런트가 부르는 enqueue·resume·retry 때가 아니라 이 이벤트에 맞춘 것은, 대기열에서 기다리다 시작하거나 셸이 스스로 시작하는 실행(pump·B1 이어받기)도 모두 이 전이를 거치기 때문이다. 구독 전에 이미 돌던 실행은 스냅샷 때의 설정이다. 남은 한계: 설정 패치는 셸이 클라이언트를 바꾼 뒤 응답이 와야 프런트 `settings`가 바뀌므로, 그 짧은 틈에 시작한 실행은 앞 값으로 적힌다(DTO에 보낸 여부를 싣지 않기로 했다). 시험: `resolve.test.ts`·`jobs.test.ts`의 지연 요청(꺼진 채 시작 → 도는 동안 켬 → `authRequired` → 다시 시도 길), 구현을 되돌리면 빨갛다.
131. **(UX 감사 피드백 공백 셋, 2026-11-02, 브랜치 `fix/ux-feedback-gaps`, `fix`, command·DTO·bindings 변경 없음)** (가) **[받기] 막힘 사유(patterns.md §6.4).** `BlockReason`에 `emptyName`·`noFreeName`을 더했다. `downloadBlock`은 객체 인자 `{ ownership, fileName, check, choices }`이고 우선순위는 ownership → emptyName → duplicate → noFreeName이다. `canDownload`는 사유 검사를 이 함수 하나로 하고, 사유 없는 일시 비활성(디바운스·검사 전·busy·화질 없음)은 그대로다. 번호 이름이 없는 두 경우(같은 이름 파일 + 번호 붙이기, 받다 만 녹화)는 원인(`MAX_NUMBERED` 초과)과 할 일이 같고 화면에 함께 나오지 않아 사유 하나·문장 하나로 합쳤다(감사 초안의 `noNumberName`·`noLiveName` 둘보다 작은 선택). 빈 이름의 사유 문장은 이름 칸 help caption이다(danger·`aria-invalid` 없음, §6.1). FieldRow help id가 uid라 [받기]는 OwnershipNotice와 같은 숨긴 고정 id 요소를 가리키고, FieldRow API는 바꾸지 않았다. (나) **오류 L1 "자세히"(D51).** 인라인 Notice 여섯 곳(불러오기 실패·카드·설정 넷)의 `detail`을 `components/app/ErrorDetails.svelte`(Disclosure inline 조합, UpdateNotes와 같은 부류라 `ui/` 새 컴포넌트·ADR이 아니다)로 Notice `details` 슬롯(D69)에 넣었다. L1은 본문 바로 아래가 아니라 동작 줄 뒤·도움말 링크 앞의 자기 줄이고 라이브 영역 밖이라 오류 알림 낭독에 원문이 섞이지 않는다(patterns §10.1의 "본문 아래"는 이 자리로 읽는다). 작업 행은 [⋯] 메뉴 `showDetail`(`common.details`, 실패이고 detail이 있을 때만, 처음부터 다시 받기 뒤·보고 복사 앞) → 행 아래 펼침이다. components.md §2.14 `ErrorAlert`는 여전히 만들지 않았다(components.md 구현 중 변경 14·38). (다) **[브라우저 다시 열기] 실패.** `auth.reopen()`이 열지 못했고 응답 때도 같은 pending(같은 `pending.expiresAt`)이면 danger 토스트 `toast.browserOpenFailed`를 하나만 띄우고(떠 있으면 더하지 않으며 pending을 벗어나면 닫는다) true를 돌려준다. LoginView는 포커스가 [브라우저 다시 열기]에 있을 때만 [로그인 주소 복사]로 옮기되, 실패 alert가 낭독될 틈(1.5초)을 둔 뒤에 옮기고 토스트가 대기열에 밀려 보이지 않으면(`auth.reopenFailureShown()`이 거짓) 옮기지 않는다(포커스 이동 낭독이 alert를 끊고, 알림 없는 포커스 이동은 이유를 알 수 없다). 같은 맥락으로 `ConflictNotice`의 번호 이름 없음 문장은 Notice `details` 줄(라이브 영역 밖)에 두어 라디오를 바꿀 때 알림 전체가 다시 낭독되지 않게 했고, `JobItem`의 `detailOpen`은 실패를 벗어나면 접는다. `auth_reopen`의 false는 "티켓 없음"도 뜻해서 상태가 바뀌었으면 알리지 않는다. 첫 `auth_login`의 열기 실패(셸 warn만, worker.md 구현 중 변경 54 (라))는 알리려면 `AuthStatusDto`나 이벤트를 바꿔야 해서 범위 밖으로 남긴다. **명세와 달라진 점**: `content.md` §15.1의 신설 행을 키 묶음마다(커밋마다 `design-copy`가 통과해야 해서) 셋으로(§1.5 둘·§1.6·§1.7) 나눴다. 시험: `receive.test.ts`(순수·카드), `jobs.test.ts`(표·행), `settings.test.ts`, `errorDetails.test.ts`(원천 검사 포함), `auth.test.ts`, `app_auth.rs` 한 줄, e2e `errors.spec.ts`·`login.spec.ts`·`flow.spec.ts`.
132. **(작업 행 접근 이름·25% 낭독·알림 상주 낭독·되돌리기 접근, D70·ADR-0033, 2026-11-02, 브랜치 `feat/ux-jobs-announce`, UX 감사 §1.2·§1.4, `feat`)** command·DTO·bindings·가짜 백엔드 command는 바뀌지 않는다. 화면 픽셀도 바뀌지 않는다. (가) **행 접근 이름**: 45의 "`article`(`aria-label` = 제목)"을 바꾼다. 이름은 `‘제목’: 상태`, 진행을 알면 `‘제목’: 상태, N퍼센트`(`a11y.jobProgress`)다. 상태는 상태 줄 전체가 아니라 `statusWord`(실패는 보이는 오류 제목, 파일 없음은 `job.completedMissing`)이고, 퍼센트는 막대 값의 25% 단위 **내림**(25 미만 생략, 최대 75)이다. 속도·남은 시간·상대 시각을 넣지 않아 포커스 둔 행의 이름이 매초 바뀌지 않는다. (나) **25% 낭독 틱**: 45의 "진행률 틱은 읽지 않는다"에 P-9의 25% 단위를 더한다. `downloading`일 때 단위를 처음 넘으면 polite 한 번, 문장은 행 이름과 같다. 기준은 스냅샷·`running` 진입 때 지금 바닥으로 둔다. (다) **알림 낭독**: 45의 "완료는 토스트가 `role=status`"를 바꾼다. Notice `toast`·`banner`에는 role이 없고, 토스트 store(보이게 될 때 한 번)와 AppBanners(배너가 바뀌거나 업데이트 진행 문구가 바뀔 때)가 상주 LiveAnnouncer에 넣는다. 오류 토스트·오류 배너는 새 assertive 영역(`aria-live="assertive"`, `role="alert"`는 DS1 때문에 쓰지 않는다). 동작이 하나면 이름을 함께 읽는다(`a11y.noticeAction`), 되돌리기 토스트는 Windows·Linux에서 `Ctrl+Z`를 말한다(`a11y.noticeUndo`, macOS는 M27 전까지 버튼 이름만). (라) **키보드 지우기 sticky**: 마지막 입력이 키보드이거나 `detail === 0` 클릭이면(`inputModality.ts`) 작업 목록 지우기(작업 지우기·[완료 항목 지우기])의 되돌리기 토스트를 닫을 때까지 둔다(편집자 빼기는 (차)에서 뺐다). 대기열 규칙은 그대로지만 sticky 토스트 뒤에 온 토스트는 보이기 전에 바로 읽는다. (마) **Mod+Z**(§10 단축키 표에 행을 더했다): 입력칸 밖·모달 층 없음·구간 편집 화면 닫힘일 때 가장 최근에 올린 되돌리기 토스트를 실행하고 `a11y.undone`을 읽는다. 되돌릴 것이 없으면 기본 동작을 막지 않는다. (바) K7: 작업 목록은 roving이지만 포커스 모드 role이 없는 예외로 남긴다(platform.md §12.2, M26 뒤 ADR). (사) 한계: `announcer.say`는 프레임마다 마지막 문장만 남아 틱과 토스트가 같은 프레임이면 하나가 빠진다("되돌렸어요"는 `announcer.lead`로 앞에 붙인다). 받는 중이 없으면 셸 `guard_close`가 닫기를 허용해 창 닫기·메뉴 종료·Cmd+Q·Dock 종료(와 Windows 업데이트 설치의 `process::exit`)가 프런트에 알리지 않고 끝난다. 프런트가 그 닫힘을 받을 길이 없고 셸이 프런트 응답을 기다리게 하는 것은 최소 변경이 아니어서(새 이벤트·기한, 프런트가 멈추면 안 닫힘) 두지 않았다. 그 길과 웹뷰 새로고침에서는 남은 지연 삭제가 확정되지 않는다: 숨긴 작업은 `jobs.json`에 남아 다음 실행 때 다시 보이고(데이터 손실 아님), 편집자 빼기는 sticky가 아니라 무기한 밀리지 않지만 `TOAST_MS` 안에 닫으면 보내지지 않는다(sticky 이전부터 있던 한계). macOS ⌘Z가 기본 메뉴 "실행 취소"에 먼저 잡히면 Mod+Z가 macOS에서 동작하지 않는다(M27). (자) **리뷰 반영**: 상주 영역은 body 직속 `data-live-announcer`로 두어 `modalLayer`의 inert에서 뺀다. sticky 뒤 토스트는 바로 읽는다. 이어받기(`queued` 거침)에서 25% 기준을 낮추지 않고 완료·건너뜀에서만 버린다. 포커스 둔 행은 틱을 읽지 않는다. D1 [닫기]는 토스트를 비우고 quit한다. (차) **Codex 리뷰 반영**: ① 편집자 빼기를 sticky에서 뺀다(`editors.svelte.ts`). 입력 방식과 무관하게 시간 제한 되돌리기다: 권한 회수가 토스트를 닫을 때까지 밀리면 화면과 서버의 권한 상태가 어긋나고, 받는 중이 없는 종료는 D1을 거치지 않아 회수가 사라진다. ② `toasts.clear()`가 각 `onclose`의 Promise를 `allSettled`로 모아 돌려주고(작업은 `remove_job`들, 편집자는 `#send`), D1 [닫기]는 그것을 `QUIT_FLUSH_MS`(5초, foundations §14) 상한으로 기다린 뒤 `quit`한다(실패해도 종료). Rust·DTO는 그대로. ③ 25% 틱 억제는 `document.activeElement`가 그 행 `article` 자체일 때만이다. 행 안 버튼에 포커스가 있으면 조상 이름의 변화는 알리지 않으므로 읽는다. 억제한 단위도 읽은 것으로 올린다(행 이름이 알렸다). (아) **e2e 조회**: 상주 영역이 같은 글을 한 번 더 가지므로 토스트·배너 글을 `getByText`로 찾는 e2e는 `.notice-toast`·`.notice-banner`로 범위를 좁힌다. 테스트: `jobs.test.ts`·`stores/jobs.test.ts`·`toast.test.ts`·`announce.test.ts`·`inputModality.test.ts`·`feedback.test.ts`·`update.test.ts`·`shortcuts.test.ts`·`e2e/announce.spec.ts`, 행 이름 조회는 `src/test/jobRow.ts` `jobRowName`.
133. **(Windows 설치·제거 화면, 2026-12-16, 브랜치 `feat/win-installer-ui`, `feat`)** 사용자 피드백 "설치기·제거기가 너무 오래된 프로그램 같다"에서 시작했다. 범위는 setup.exe 설치 창과 제거 창이고, 앱 안 업데이트 창(`/P /UPDATE`)과 조용한 설치(`/S`)는 그대로 둔다(사용자 결정). 시안 셋(A Windows 11 대화상자형·B 원클릭형·C 브랜드 스킨형) 중 사용자가 C를 골랐다. command·DTO·bindings·앱 화면은 바뀌지 않는다. (가) **구성**: `tauri.conf.json` `bundle.windows.nsis`에 `template`(`windows/installer.nsi` = tauri-cli 2.12.4 기본 템플릿 사본, 바꾼 줄마다 `(installer-ui.nsh)` 주석)·`installerHooks`(`windows/installer-ui.nsh`, 화면 코드 전부)·설치기·제거기 아이콘·`languages: ["Korean"]`. tauri-cli를 올리면 새 기본 템플릿과 비교해 주석 붙은 줄을 다시 옮긴다. NSIS 기본 플러그인(System·nsDialogs)만 쓴다(스킨 플러그인은 라이선스 없음·Qt 의존으로 못 씀). (나) **흐름**: 첫 화면(위 어두운 면에 앱 아이콘·이름·`버전 X · 비공식 도구`, 아래 [설치] 하나와 처음 설치에만 [설치 위치 바꾸기]) → 진행(같은 면 + `설치하는 중…` + 납작한 막대) → 창을 닫고 앱을 열며 바탕 화면 바로 가기를 만든다(예전 완료 화면의 기본값 둘). 이미 깔려 있으면 단추가 [다시 설치](같은 버전)·[업데이트](낮은 버전)가 되고, 기본 템플릿의 "먼저 제거" 선택 페이지 대신 업데이터처럼 그 자리에 덮어 설치한다. 그래서 위치 바꾸기는 처음 설치에만 둔다(다른 곳에 깔면 옛 사본이 남는다). 폴더 고르기는 `IFileOpenDialog`(`FOS_PICKFOLDERS`, 탐색기와 같은 창)이고 만들지 못하면 옛 트리 창으로 간다. 실패는 진행 페이지 leave + `IfAbort`로 감지해 `설치하지 못했어요` + NSIS가 남긴 이유 한 줄 + [닫기]. 제거는 `정말 제거할까요?` + `설정과 로그인 정보도 지우기`(기본 템플릿의 `$DeleteAppDataCheckboxState`를 그대로 채운다) + 왼쪽 [제거](빨간 글자)·오른쪽 [취소](채움, Enter, 디자인 시스템 P3). (다) **Windows 10·11**: 제목 표시줄은 DWM 다크 모드 속성 20(10 20H1+·11), 실패하면 19(10 1809~1909)로 어둡게 하고, 11은 캡션 색(35)까지 면 색 `#1F1F1F`에 맞춘다. 좌표는 96dpi 기준이고 창 DPI(`GetDpiForWindow`)로 늘린다. (라) **문구**: 새 문구 15개는 `installer-ui.nsh`의 `LangString`(`cui*`)에 있고 사용자가 그대로 확인했다(2026-12-16). copy deck(`ko.ts`) 밖이다. 앱 실행 중 경고 등 tauri 기본 한국어 문구(`Korean.nsh`)는 바꾸지 않았다. (마) **알려진 한계**: 큰 단추는 `SS_NOTIFY` 정적 컨트롤이라 올림·눌림 표시와 Tab 포커스가 없고 화면 읽기 프로그램이 글자로 읽는다(Enter는 숨긴 기본 단추로 동작). 확인은 이 PC(Windows 11, 100%)에서 시험용 이름 빌드로 했다: 처음 설치·위치 바꿔 설치·다시 설치·앱 실행 중 실패와 [닫기]·데이터까지 제거·`/S` 설치와 제거·`/P /UPDATE`. **미확인**: Windows 10 실기기, 125·150% 배율, 키보드·화면 읽기. (바) 공개 누출 검사 `hex-id`가 템플릿의 공개 Windows GUID 넷(WebView2 앱 GUID, `CLSID_FileOpenDialog`·`IID_IFileOpenDialog`·`IID_IShellItem`)을 잡아 `public-scan.mjs` `PUBLIC_UUID_ALLOWLIST`에 두었다(한 글자만 달라도 걸리는 테스트 포함).
134. **(Windows 설치기 키보드 접근·여유 공간 검사, 2026-12-16, 브랜치 `fix/installer-keyboard-space`, 이슈 #279, 133을 고친다)** (가) **제거 확인의 [제거]·[취소]를 Windows 기본 단추로 바꾼다**(사용자 결정: 모양보다 키보드 접근). Tab이 체크박스 → [제거] → [취소]로 돌고, 처음 포커스와 기본 단추(Enter)는 [취소]다(보인 뒤 타이머로 포커스를 준다: NSIS가 페이지를 보인 다음 포커스를 다시 옮긴다). 기본 단추는 글자색을 바꿀 수 없어 133의 [제거] 빨간 글자는 없어졌다. (나) **첫 화면의 큰 [설치]는 정적 컨트롤 그대로**이고, 처음 포커스와 Enter를 받는 숨긴 [다음](1)의 글자를 큰 단추 글자(설치·다시 설치·업데이트)와 맞춰 화면 읽기 프로그램이 그 이름으로 읽게 한다. 올림·눌림 표시는 여전히 없다. (다) **여유 공간**: 건너뛰는 기본 폴더 페이지가 하던 검사를 첫 화면이 한다. 선택된 섹션 크기 합(기본 폴더 페이지와 같은 기준)을 `$INSTDIR`에서 가장 가까운 이미 있는 폴더의 남은 공간(`GetDiskFreeSpaceExW`, 바이트 64비트 비교, 폴더에 마운트한 볼륨도 맞게 본다)과 비교해, 모자라면 링크 아래 줄에 `이 드라이브에 공간이 모자라요. 다른 위치를 고르세요`(빨간 글자)를 보이고 [설치]·Enter(leave `CUI.WelcomeLeave`)에서 남는다. 폴더를 고른 직후에도 같은 줄로 알린다. 남은 공간을 알 수 없으면(조회 실패) 막지 않는다. 제거 확인의 포커스 타이머는 그 전에 사용자가 페이지 안으로 옮긴 포커스를 빼앗지 않는다. 위치를 고를 수 없는 다시 설치·업데이트는 검사하지 않는다. 확인(이 PC, 시험용 이름 빌드): Enter로 설치, 제거 확인에서 Enter → 취소, Tab으로 [제거] → Space → 제거, 필요 크기를 임시로 부풀린 빌드에서 [설치]·Enter 모두 막히고 안내 표시, 위치 바꿔 설치·`/P /UPDATE`·`/S` 제거 회귀. (라) **배율(2026-12-16, 이 PC 배율을 125%·150%로 바꿔 직접 확인)**: 125%에서 색 조각의 위치·크기를 따로 내림해 이름과 버전 사이·오른쪽 끝에 1px 흰 틈이 났다 → `CUI_STATIC`이 끝 모서리를 따로 반올림해 크기를 뺀다. 고친 뒤 125%·150% 첫 화면·진행·실패·제거 확인 모두 정상. 창이 떠 있는 동안 배율이 바뀌면(배율이 다른 모니터로 옮기기) Windows가 창과 일부 컨트롤만 다시 키워 배치가 섞였다 → `SetDialogDpiChangeBehavior`(전부 끔)로 내용은 처음 배율 그대로 유지한다. 바깥 창은 여전히 커져 오른쪽·아래에 흰 여백이 남는다(알려진 한계, #279).

# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

네이버 치지직(Chzzk) VOD·클립 다운로더다. **Rust 코어(`crates/core`) + Tauri GUI** 데스크톱 앱과 Cloudflare Worker(로그인·홈페이지·업데이트 배포)로 이뤄지고, 릴리스로 운영 중이다(지금 버전은 `Cargo.toml` `[workspace.package] version`). 옛 Go CLI는 삭제됐다. 진행 기록과 결정은 `docs/ROADMAP.md`, 코어 설계의 기준은 `docs/design/core.md`, 앱(셸·GUI) 설계의 기준은 `docs/design/app.md`, Phase 3 Worker(인증·랜딩·배포 게이트)와 앱 로그인 설계의 기준은 `docs/design/worker.md`다. core·app·worker 세 설계 문서 모두 끝의 "구현 중 변경"이 본문보다 우선한다(app.md는 그 절 머리의 "읽는 법" 표부터 본다). Phase 5 차별 기능 다섯(편집자 위임·구간 받기·채널 백업·채팅·생방송 사후 점검 fix)의 설계와 확정 결정은 `docs/design/features/`(`README.md`부터 읽고, 결정은 `decisions.md`, 실행 순서는 `plan.md`)다. **앱과 Worker의 시각·문구·컴포넌트·패턴 규칙은 디자인 시스템 `docs/design/system/`이 단일 원천이다**(`README.md` 결정 표 D1~D72 > `foundations.md` 토큰 > 나머지. app.md §8·§9·§10의 시각·문구 규칙과 옛 `ui-visual.md`를 대체한다, app.md 구현 중 변경 67). 근거는 `docs/research/design-system.md`의 ID로 인용한다. 옛 Go 동작 기록은 `docs/spec/core-behavior.md`다. 버전 규칙(SemVer, 올림 자리는 커밋 타입으로, 다음 최소 버전은 `node scripts/ci/release.mjs next-version`)은 `docs/versioning.md`다.

## 레이아웃

| 경로 | 내용 |
|---|---|
| `Cargo.toml` | Rust workspace(`resolver = "3"`, edition 2024, MSRV 1.90). 멤버는 `crates/core`·`crates/shell`·`app/src-tauri`·`xtask`. 버전은 `[workspace.package] version` 하나이고 `tauri.conf.json`·`app/package.json`과 같아야 한다(`versions` gate) |
| `crates/core/` | **`chzzk-core`**(lib `chzzk_core`). Tauri 비의존 코어: URL 해석, info/MPD/HLS 파서, `resolve`, 다운로드 엔진(`.part` 이어받기), 파일명, 설정·자격증명·레거시 가져오기 |
| `crates/core/tests/` | wiremock·raw TCP 통합 테스트(오프라인). `live.rs`는 실서버 `#[ignore]` 스모크, `support/mp4.rs`는 MP4 상자 검사기 |
| `crates/core/examples/dl.rs` | 실서버 수동 스모크 CLI |
| `testdata/{hls,vod,clip,synthetic}/` | 합성 fixture(`testdata/README.md`, 생성기 `scripts/fixtures/gen-fixtures.mjs`). 바이트 그대로 체크아웃한다(`.gitattributes`의 `-text`) |
| `scripts/ci/` | CI 스크립트(아래 `run.mjs`)와 공개 누출 검사기 `public-scan.mjs`(+`public-denylist.txt` blob 해시 목록, `public-scan.test.mjs`). `--all-history`로 이력 전체, `--staged`로 인덱스, `--rev-range`로 push 범위, `--message-file`로 커밋 메시지를 검사한다. 비공개 이력 가드 `push-guard.mjs`와 비공개 커밋 지문 `private-commits.txt`(CI `scan-history`도 본다). 훅의 조건부 gate는 `snapshot.mjs`로 커밋·push될 내용에서 돈다. 비공개 denylist는 `--denylist`로 넘긴다. `worker-deploy.mjs`(release.mjs와 worker-config가 함께 쓰는 jsonc 해석·배포 설정). 릴리스는 `release.mjs`(publish·verify·rollback·`prune`·`worker-bundle`·`worker`), selftest용 가짜 S3 `s3-fake.mjs`·가짜 Worker `worker-stub.mjs`(배포 뒤 검사 계약은 `worker/test/deploy-contract.mjs` 한 표를 Worker vitest와 `release.test.mjs`가 함께 읽는다) |
| `crates/shell/` | **`chzzk-shell`**(Tauri 비의존 앱 셸). `auth/`(AuthService·driver)·`gate.rs`(command 허용 목록). DTO·오류 DTO(ts-rs bindings), `Backend` trait, `DownloadManager`(큐·상태 머신·`jobs.json`), `SettingsService`, `App`(command 몸통)·`update`(업데이트 판단, updater seam). 앱 로그인 `auth/`(`SessionStore`·`classify_verify`·`WorkerApi`/`HttpWorkerApi`·`AuthService`, Phase 3b A1). 테스트는 `tests/`(가짜 Backend `tests/common/fake.rs`) |
| `app/` | Vite + Svelte 5 + TS 프런트(`pnpm`, `packageManager`로 버전 고정). `src/lib/api.ts`(command 래퍼), `src/lib/bindings/`(생성물, 손대지 않는다), `src/lib/copy/`(copy deck), `src/lib/components/`·`views/`, vitest는 `*.test.ts` |
| `app/src-tauri/` | **`chzzk-app`**(lib `chzzk_app_lib`, bin `chzzk-app`). Tauri Builder·플러그인·command 배선·`ChannelSink`·로그·창 닫기 가드, `build.rs`가 `build_rules.rs`로 Worker 주소(`CHZZK_WORKER_BASE`)를 검사한다(릴리스는 없으면 컴파일 실패), `src/auth_io.rs`(로그인 주소 열기·복사 seam), invoke 처리기가 AuthGate(`chzzk_shell::gate`)를 먼저 거친다, `capabilities/default.json`, `tests/ipc.rs`(mock 런타임 IPC) |
| `scripts/ci/run.mjs` | **훅과 CI의 단일 진입점** `node scripts/ci/run.mjs <gate>`. gate 표는 `gates.mjs`, 도구 버전은 `tools.json`, 설계는 `docs/design/cicd.md`(끝의 "구현 중 변경"이 본문보다 우선) |
| `.github/workflows/ci.yml` | 경로 필터 없는 단일 CI: `changes`(영역 `app`·`frontend`(작업 `frontend`만)·`worker`: 그 영역이 안 바뀐 PR에서 그 작업을 건너뜀, 표는 `gates.mjs AREA_SKIP`·`CODE_GATED_JOBS`, 공유·모르는 경로는 둘 다. 영역 `installer`는 반대로 설치기 경로(`AREA_ONLY`)가 바뀐 PR에서만 `bundle (windows-latest)`를 켠다. push·dispatch는 전부) · `lint` · `scripts (windows)` · `supply` · `rust`(3 OS) · `frontend` · `worker`(Worker, Linux) · `tauri-clippy`(3 OS) · `tauri`(3 OS, test → `test-count-app` → debug 빌드 → `smoke-bin`) · `coverage`(커버리지·테스트 수 ratchet) · `e2e-web`(Playwright) · `e2e-native (linux)`·`e2e-native (windows)`·`worker-e2e`(wrangler dev E2E, e2e-native는 app·worker-e2e는 worker 영역 PR·push·dispatch) · `design-shots`(app 갤러리 스냅샷, Linux)·`design-worker`(worker 정적 HTML axe·스냅샷, Linux). 이 여섯 작업은 D14 관찰 중이라 `ci-ok` 밖 · `bundle (linux)`(ubuntu 22.04 컨테이너)·`smoke-install (linux)`·`bundle (macOS)`(master만)·`bundle (windows-latest)`(installer 영역 PR·master) · 집계 `ci-ok`(필수 체크는 이것 하나) · `report`(master 실패 이슈 열기·닫기, 예약 워크플로 keep-alive). 모든 `uses:`는 커밋 SHA 고정(`scripts/ci/pin-actions.mjs`) |
| `.github/workflows/nightly.yml` | 예약 고리. 매일: 네이티브 E2E Linux, 실서버 `drift`(환경 `drift`의 본인 영상 secret, kind만 출력, 2회 연속 실패에 이슈, `no_target`은 3회), `advisories`, `pins`(핀 SHA·zizmor 온라인), `ruleset-drift`(환경 `audit`의 `RULESET_READ_TOKEN`), `private-scan`(환경 `audit`의 비공개 denylist `PRIVATE_DENYLIST`로 트리·공개 이력 전체, 위치만 출력), `fuzz`(4 target, 고정 nightly). 매주: Windows 네이티브 E2E(러너 이미지 drift용. PR에서는 ci.yml `e2e-native (windows)`가 돌고 이 워크플로는 `pull_request` 트리거가 없다, 캐시 키 공유), `toolchain`, `mutants`(shard 8개, 테스트 메모리 상한 → `mutants_missed` ratchet). 작업마다 `ci-loop:<작업 id>` 이슈(`run.mjs report-loop`, 건너뛴 작업도 마지막 성공이 오래되면 연다), `drift-log` 작업이 drift 작업 로그를 `drift-log-check`로 다시 본다(`ci-loop:drift-log`), 앞 실행의 report 자신의 실패는 `ci-loop:nightly-report`. dispatch 입력 `only`·`weekly`·`simulate`(drift 합성 출력)·`loop_test`. master가 아닌 브랜치의 dispatch는 `ci-loop-test:`에만 쓴다. PR 경로 필터는 `paths-ignore` = `gates.mjs NON_CODE_GLOBS`뿐(parity `pr-paths`) |
| `xtask/` | **릴리스 도구**(`cargo xtask release <명령>`, `.cargo/config.toml` alias, `--locked`). `collect`(OS별 bundles.json → 표·해시 확인)·`sign`(minisign, Tauri 키 형식)·`verify-sig`(updater와 같은 `minisign-verify` + 1바이트·comment 변조 음성 검사)·`sums`·`manifest`(`release/latest.schema.json` 검증)·`put`(R2 S3 API, SigV4 직접 서명, `If-None-Match: *`)·`promote`(`releases/latest.json` CAS, 마지막)·`verify`·`rollback`·`list-keys`·`delete-version`(보존 상한 prune: latest 이하 최신 5개 + latest의 previous를 남긴다). 골든 `xtask/testdata/tauri-cli/`(tauri-cli가 만든 공개 키·서명). semver 벡터는 `xtask/testdata/semver-vectors.json`(worker `core/semver.ts` 테스트와 공유, 한쪽만 고치지 않는다) |
| `release/` | `expected-artifacts.json`(OS별 번들·updater 산출물 표, 플랫폼 키), `latest.schema.json`(updater 매니페스트), `tauri.release.json`(`createUpdaterArtifacts`, 릴리스 빌드만), `updater.pub`(공개 키 = `tauri.conf.json` `plugins.updater.pubkey`, `pubkey` gate). 개인 키는 저장소에 두지 않는다(누출 규칙 `signing-key`). 배포 주소는 저장소 secret `DIST_BASE_URL`(경로 없는 https 출처), 버킷 이름은 저장소 변수 `R2_BUCKET` |
| `.github/workflows/release.yml`, `rollback.yml` | CD. 태그 `v*`: `gate`(버전 = 태그, 단조 증가, master 조상, 그 커밋의 master `ci-ok`·`e2e-native (linux)`·`e2e-native (windows)` 녹색, cicd.md 107) → `xtask`(한 번 빌드, sha256 출력) → `build`(3 OS, 임시 키, 태그만 Worker 주소 `secrets.DIST_BASE_URL`) → `smoke` → `stage`(받은 3 OS 산출물로 publish·verify를 가짜 S3에, 시크릿 없음) → `sign-publish`(태그만, 환경 `release`, 컴파일 없음, R2 업로드, `latest.json`은 마지막) → `verify`(늘 돈다, 결정표대로 확인, 판정 실패면 prev로 되돌림, 5xx 재시도 뒤에는 되돌리지 않고 exit 2) → `prune`(태그만, verify 녹색일 때, latest가 이번 버전일 때만 지운다) · `deploy-worker`(`vars.WORKER_DEPLOY_ENABLED`, `worker-bundle` 묶음 sha256 확인 → superseded 가드(S3의 latest.json) → wrangler deploy → 배포 뒤 검사) → `report`(`ci-loop:release`). `worker-bundle`(시크릿 없음, 태그·리허설 모두)은 `dist/`+`worker/deploy/`(배포용 wrangler만, OS·arch 전용 묶음)를 만들고 자격 없이 `deploy --dry-run`까지 돈다. dispatch·매주 schedule은 리허설: `stage`·`worker-bundle`에서 녹색으로 끝난다(업로드 경계, `ci-loop:release-rehearsal`). `rollback.yml`(dispatch, 입력 `version`)은 `latest.json`을 그 버전으로 바꾼다(되돌리기·잘못 되돌린 뒤 다시 올리기). 바이너리는 GitHub Release에 올리지 않는다 |
| `.github/workflows/site.yml` | **홈페이지·로그인 서버만 배포**(dispatch, master만. 앱 버전·`latest.json`은 그대로): `gate`(`site-gate`: 나간 앱 태그 뒤 앱 소스 변경 없음, master `lint`·`worker`·`worker-e2e`·`design-worker` 녹색) → `xtask`·`worker-bundle`·`compat`(`site-compat`: 앱의 진짜 로그인·업데이트 확인 코드 `crates/shell/tests/worker_compat.rs`를 새 서버에) → `deploy`(release.yml `deploy-worker`와 같은 코드, 운영에 더 새 빌드가 있으면 거부). 앱도 바뀌었으면 앱 태그로 함께 내보낸다. 실행 `gh workflow run site.yml --ref master`(cicd.md 구현 중 변경 133) |
| `fuzz/` | cargo-fuzz 대상(`url`·`info`·`mpd`·`hls`). 루트와 따로인 워크스페이스(자기 `Cargo.lock`, 루트 `exclude`), 고정 nightly(`tools.json` `rust-nightly`)로만 빌드. seed는 실행 때 `testdata/`에서 복사(`scripts/ci/fuzz.mjs`) |
| `worker/` | Cloudflare Worker(Phase 3, 설계 `docs/design/worker.md`, W9 첫 배포 뒤 운영 중). TypeScript, `pnpm` 독립 루트(app과 따로인 lockfile·`pnpm-workspace.yaml` `allowBuilds`), 런타임 의존성 0. `wrangler.jsonc`(account_id 없음, DO `exports` `AuthStore`/`AUTH`, R2 `DIST`, vars는 운영 치지직 주소 둘), `deploy/`(배포용 wrangler 하나만 담는 따로인 package.json·lock, 버전 = `tools.json`), `src/`(`config.ts` 설정 가드·`routes.ts` 경로 표·`http/`·`core/`(순수 모듈 `token`·`cookies`·`range`·`keys`·`semver`·`chzzk`·`updater`·`html`·`log`(console.은 여기만) 등, 목록은 `src/core/`. `cloudflare:`·`../` import·전역 fetch·`Date.now` 없음, `raw`는 `RAW_ALLOWLIST` 수만, worker.md 구현 중 변경 15)·`store/`), `test/`(vitest, Workers 런타임, core 단위 테스트는 `test/unit/`), `vitest.config.ts`(`environment: "example"` + `.dev.vars.example` 바인딩: 실제 비밀값 파일을 열지 않는다, 구현 중 변경 5), `.dev.vars.example`(자리표시, 커밋하는 유일한 dev 설정). E2E는 `scripts/e2e-dev.mjs`(`pnpm e2e`, wrangler dev + 임시 로컬 R2 씨앗 + 가짜 치지직 `scripts/fake-chzzk-server.mjs`, 순수 함수는 `test/e2e-lib.mjs`). 불변식은 `scripts/ci/worker-config.mjs`. G-ID 도구 `scripts/channel-id-check.mjs`(OAuth `users/me`와 VOD·클립 채널 ID가 같은지 "같다/다르다"만 출력), code 묶임 실측 `scripts/code-binding-check.mjs`(W9 실측 완료, 다시 잴 때용, 판정은 `test/code-binding-lib.mjs`). `.dev.vars`는 아래 주의사항. 디자인 시스템 (e): 경로 `/notice`(R2 `service/notice.json`)·`/help`·`/privacy`·`/licenses`·`/assets/:file`, 손 CSS 대신 생성물 `http/site-css.generated.ts`(+`site.css`), 생성 모듈 넷 `http/{icons,assets,licenses,help}.generated.ts`(생성·검사기 `scripts/design/worker-gen.mjs`, 에셋 원천 `worker/assets/`는 `worker/scripts/render-assets.mjs`가 만들어 체크인), `design-worker` 촬영 `e2e/`(설정은 `worker/playwright.config.ts`, 기준선 `e2e/__shots__`는 Linux CI에서만 만든다) |
| `docs/design/features/` | Phase 5 차별 기능 다섯의 설계·결정·실행 순서(`README.md`부터). 기준 문서(core·app·worker)를 대체하지 않는다 |
| `docs/runbook/w9-first-deploy.md` | W9 런북: Worker 수동 첫 배포·첫 실제 릴리스 `v0.1.0`·GitHub 전환·무료 한도 확인을 사용자가 따라 하는 절차(worker.md 구현 중 변경 42) |
| `ci/ratchet.json`, `ci/RATCHET_LOG.md`, `release/expected-artifacts.json` | 커버리지·테스트 수·크기·살아남은 mutant ratchet 기준(나빠지면 CI 실패, 느슨하게 하면 로그에 키와 이유), OS별 번들 기대 집합 |
| `scripts/ci/repo-settings.json`, `.github/rulesets/` | 저장소 설정·ruleset 선언(Actions 허용 목록·SHA 핀 강제·fork 승인, 환경 `release`·`audit`·`drift`의 배포 정책·protection_rules, ruleset `master`(필수 `ci-ok`·최신화·force push·삭제 금지)·`tags`(`v*`는 관리자만)). nightly `ruleset-drift`가 실제 값과 비교하고 `repo-settings.mjs --apply`가 적용한다 |
| `rust-toolchain.toml`, `deny.toml`, `_typos.toml`, `zizmor.yml`, `.github/dependabot.yml` | 툴체인 고정(1.99.1, MSRV는 `rust-version` 1.90), cargo-deny, typos, zizmor, Dependabot 설정 |
| `docs/design/system/` | **디자인 시스템 「무색」**(앱·Worker 공통 시각·문구 규칙의 단일 원천). `README.md`(원칙·결정 표 D1~D72·열린 항목·ADR 규칙) · `foundations.md`(토큰·대비·forced-colors·척도·상수 표, §13 생성물 기대 모양) · `components.md` · `patterns.md` · `content.md`(copy deck 규칙·용어집·문구 전표) · `platform.md`(셸·OS 분기) · `web.md`(Worker 페이지) · `governance.md`(gate `design-*` 명세·리뷰 체크리스트·ADR 운영·적용 계획 (a)~(f)) · `adr/`. 근거 문서는 `docs/research/design-system.md`(ID `E-*`·`X-*`·`A-*`·`G-*`·`J-*`·`Q*`). 적용은 governance §10의 stacked PR (a)~(f)로 한다 |

`crates/core/src` 모듈: `url`(parse_content_url) · `info`(`classify`: **inKey 분기는 이 한 곳**, `encryptionType` → `inKey` → `liveRewindPlaybackJson` 순) · `mpd` · `hls` · `http`(요청 종류별 헤더, `Secret`, `redact_url`) · `client`(`Chzzk::resolve`) · `download/`(`part`·`retry`·`progressive`·`segmented`) · `progress`(`Meter`) · `naming` · `fsutil` · `settings` · `credentials` · `legacy` · `ownership` · `error`.

## 명령

```bash
cargo fmt --all                                         # 포맷 적용

# 검증 게이트: CI(ci.yml)와 같은 명령이다. 커밋 전에 건드린 쪽을 통과시킨다
node scripts/ci/run.mjs list                 # gate 목록
node scripts/ci/run.mjs fmt                  # cargo fmt --all --check
node scripts/ci/run.mjs rust                 # chzzk-core·chzzk-shell·xtask clippy -D warnings + test
node scripts/ci/run.mjs tauri-clippy         # chzzk-app clippy(보통·--features e2e) -D warnings(app/ pnpm install 포함)
node scripts/ci/run.mjs tauri                # chzzk-app test(보통 + --features e2e의 e2e::)
node scripts/ci/run.mjs tauri-build          # chzzk-app debug 빌드(번들 없음). 셋을 합치면 예전 tauri gate다
node scripts/ci/run.mjs frontend             # app/: pnpm install --frozen-lockfile, check, test, build
node scripts/ci/run.mjs worker               # worker/: worker-config(불변식) → pnpm install, wrangler types+tsc, vitest → tests.worker, deploy --dry-run, --dist
                                             #   (CI만: --sentinel로 .dev.vars 자리에 LEAK_SENTINEL 씨앗을 심어 새지 않았는지 본다)
node scripts/ci/run.mjs worker-e2e           # wrangler dev + 가짜 치지직 E2E(Linux·macOS). 포트 8787·8788을 쓰므로 다른 wrangler dev·channel-id-check를 끄고.
                                             #   수동은 터미널 둘: `pnpm dev` + `node scripts/fake-chzzk-server.mjs [--account b2]`(worker/에서)
node scripts/ci/run.mjs scan                 # 공개 누출 검사(추적 파일)
node scripts/ci/run.mjs scripts-test         # scripts/**/*.test.mjs
node scripts/ci/run.mjs design-tokens        # 디자인 시스템 gate: design-tokens(토큰 원천 → 생성물 바이트 동일)·design-lint·design-copy(문구 규칙)·design-icons(아이콘 + Worker 생성 모듈 --check)
node scripts/ci/run.mjs design-shots         # 갤러리 스냅샷(Linux만, 기준선 app/e2e/__shots__). design-worker는 Worker 정적 HTML 촬영(기준선 worker/e2e/__shots__)
node scripts/design/shots.mjs --accept <run id> [--target worker]   # 기준선 받기: 실패한 CI 실행의 artifact(design-shots-actual·design-worker-actual)를 옮긴다. 로컬 --update-snapshots는 거부
node scripts/ci/run.mjs workflows            # .github/를 바꿨을 때: pin-check + actionlint + zizmor
node scripts/ci/run.mjs versions             # 버전 원천 일치(Cargo 멤버·tauri.conf.json·app/package.json)
node scripts/ci/run.mjs pubkey               # release/updater.pub == tauri.conf.json plugins.updater.pubkey
node scripts/ci/run.mjs release-selftest     # release.mjs publish·verify·rollback 진입점을 가짜 S3(scripts/ci/s3-fake.mjs, 장애 주입)에 합성 산출물로: 업로드·CAS·변조→rollback·멱등·preflight·경계·5xx
                                             #   + prune(가짜 ListObjectsV2), worker --check-only(가짜 Worker worker-stub.mjs), 배포 가드(dry)
node scripts/ci/run.mjs smoke-bin            # tauri-build gate의 debug 빌드를 --smoke로 띄워 마커 확인(창이 잠깐 뜬다)
node scripts/ci/run.mjs coverage             # llvm-cov + vitest 커버리지 → ci/ratchet.json 비교(test-count는 테스트 수)
node scripts/ci/run.mjs e2e-web              # app/: build → Playwright chromium 설치(처음 한 번) → 웹 E2E(mockIPC·axe) → 통과 수 ratchet
                                             #   하나만: (app/에서) pnpm exec playwright test flow --headed. 실패 trace는 target/e2e-web/results/
node scripts/ci/run.mjs e2e-native           # Linux·Windows만(macOS는 건너뜀): --features e2e 앱 + tauri-driver로 받기 흐름 하나.
                                             #   먼저 run.mjs install-tool tauri-driver, Linux는 apt webkit2gtk-driver xvfb
node scripts/ci/ratchet.mjs write --from-run <run id>   # CI 측정값으로 ratchet 기준을 조인다(올리기만, ci.yml·nightly.yml 실행)

# 예약(nightly.yml) gate. 로컬에서도 돈다(네트워크·도구 필요)
node scripts/ci/run.mjs advisories           # cargo deny check advisories + pnpm audit --audit-level high(app/·worker/)
node scripts/ci/run.mjs pins                 # 핀 SHA가 태그와 같은지(gh) + zizmor 온라인(GH_TOKEN)
node scripts/ci/run.mjs toolchain            # rust-toolchain.toml이 최신 stable인지(낮으면 1)
node scripts/ci/run.mjs ruleset-drift        # 저장소 설정·ruleset ↔ repo-settings.json·.github/rulesets/(소유자 gh 로그인 필요)
PRIVATE_DENYLIST="$(cat <목록>)" CI=true node scripts/ci/run.mjs private-scan   # 비공개 denylist로 트리·--all-history(CI 전용: 로컬 클론은 비공개 ref 때문에 이력이 늘 걸린다)
node scripts/ci/repo-settings.mjs --apply   # 선언을 저장소에 적용할 계획만 찍는다. --apply --yes면 쓰고 --check로 끝난다(소유자 gh 로그인, 사람이 실행)
FUZZ_SECONDS=20 node scripts/ci/run.mjs fuzz # cargo-fuzz 4 target(먼저 run.mjs install-tool cargo-fuzz, nightly는 gate가 깐다)
node scripts/ci/run.mjs fuzz-lock            # (PR lint) fuzz/Cargo.lock 최신·루트와 같은 버전 + fuzz target cargo check. lock 고치기: cp Cargo.lock fuzz/Cargo.lock && (cd fuzz && cargo metadata --format-version 1 >/dev/null)
DRIFT_SIMULATE=target_gone node scripts/ci/run.mjs drift   # drift 경로를 합성 출력으로. 실서버는 CHZZK_LIVE_HLS·_DASH·_CLIP(본인 영상)
gh workflow run nightly.yml --ref <브랜치> -f only=drift -f simulate=target_gone -f loop_test=true   # 고리 확인(ci-loop-test:)

# 릴리스(release.yml). 태그 push가 진짜 릴리스, dispatch는 리허설(3 OS 빌드·설치 스모크 → stage: 가짜 S3 publish·verify, 녹색)
gh workflow run release.yml --ref <브랜치>                 # 리허설. -f tag=v9.9.9면 버전 불일치로 gate가 빨개진다(음성 확인)
gh workflow run rollback.yml -f version=<X.Y.Z|none>      # latest.json 되돌리기(환경 release, master)
cargo xtask release verify --version <v> --pubkey release/updater.pub --base-url <DIST_BASE_URL>   # R2_* env로 다시 받아 확인
CI_VERIFY_TOKEN=<CI 토큰> node scripts/ci/release.mjs worker --check-only --base <출처> --version <semver> [--build <id>]   # 배포 뒤 검사만(배포 없음).
                                             #   --base는 경로 없는 https 출처 또는 루프백 http. 배포(인자 없음)·worker-bundle은 release.yml 작업이 부른다
node scripts/ci/release.mjs next-version   # HEAD 기준 다음 릴리스의 최소 버전(docs/versioning.md)
node scripts/ci/run.mjs doctor               # 로컬 도구 유무·버전(tools.json). 없는 도구의 gate는 로컬에서 건너뛰고 CI가 본다
node scripts/ci/run.mjs install-hooks        # 훅 켜기(core.hooksPath=.githooks). 클론마다 한 번. pre-commit·commit-msg·pre-push가
                                             #   run.mjs hook <이름>으로 gates.mjs HOOKS를 돈다(pre-push의 push-guard·scan-range는 끌 수 없다.
                                             #   CHZZK_HOOK_FAST=1이면 빌드·테스트만 건너뛴다)

UPDATE_BINDINGS=1 cargo test -p chzzk-shell --test bindings   # DTO를 바꾼 뒤 app/src/lib/bindings 다시 만들기

# 앱 실행·빌드 (app/에서)
pnpm tauri dev                                   # 개발 실행(Vite devUrl)
CHZZK_WORKER_BASE=http://localhost:8787 pnpm tauri dev   # 로컬 Worker(wrangler dev)로 로그인까지 켜서 실행(debug는 루프백 http 허용). 없으면 로그인 꺼짐
CHZZK_WORKER_BASE=https://worker.example.invalid pnpm tauri build   # 로컬 릴리스(번들) 빌드는 주소가 있어야 한다(없으면 컴파일 실패, 태그만 실제 주소)
pnpm tauri build --debug --no-bundle             # dist를 넣은 debug 바이너리 → target/debug/chzzk-app
CHZZK_SMOKE_OUT=/tmp/m.json ../target/debug/chzzk-app --smoke   # 기동 스모크: 임시 데이터 폴더, 프런트 신호 뒤 exit 0(60초 넘으면 2)
pnpm tauri build --debug --no-bundle --features e2e   # E2E 빌드: CHZZK_E2E_API_BASE(루프백 http)·CHZZK_E2E_DIR(절대 경로) 둘 다 있으면
                                                       #   node ../scripts/ci/e2e-fixture-server.mjs가 띄운 testdata 서버에 붙는다. 릴리스엔 없다

cargo test -p chzzk-core --test segmented <이름>      # 통합 테스트 하나
cargo test -p chzzk-core --lib naming::                # 단위 테스트 모듈 하나

# 실서버 스모크(네트워크 사용). 대상은 https://api.chzzk.naver.com/service/v1/videos?sortType=LATEST 에서 고른다
cargo run -p chzzk-core --example dl -- https://chzzk.naver.com/video/<no> --list
cargo run -p chzzk-core --example dl -- <주소> --lowest --limit-mb 5 --out <임시 폴더>
CHZZK_LIVE_HLS=<빠른 다시보기 no> CHZZK_LIVE_DASH=<일반 VOD no> CHZZK_LIVE_CLIP=<clipId> \
  cargo test -p chzzk-core --test live -- --ignored --nocapture

# Worker(worker/에서). 운영 배포는 release.yml·site.yml로만 하고, 손으로 하는 배포·실제 로그인·Cloudflare 리소스 변경은 사용자와 함께만 한다. 포트 8787·콜백 /auth/callback은 등록된 리디렉션이라 고정
pnpm dev                                         # wrangler dev --config wrangler.jsonc --port 8787 --env-file .dev.vars.example(자리표시, 실제 비밀값을 읽지 않는다)
pnpm dev:real                                    # 실제 치지직 로그인: --env-file .dev.vars(1Password FIFO, 사용자가 직접) + --var PUBLIC_ORIGIN:http://localhost:8787 → 부트스트랩 모드
                                                 #   둘 다 http://localhost:8787로만 연다(127.0.0.1:8787은 PUBLIC_ORIGIN과 출처가 달라 config_error)
pnpm check                                       # wrangler types worker-env.d.ts(기본 이름 worker-configuration.d.ts는 쓰지 않는다: 있으면 wrangler dev가 .dev.vars를 연다) + tsc
pnpm exec vitest run test/config.test.ts         # 테스트 파일 하나(environment "example"이라 .dev.vars를 열지 않는다)

# G-ID 재확인(2026-10-06 일치 확인 끝, 사용자가 직접, 본인 계정·본인 영상. 포트 8787을 쓰므로 wrangler dev를 먼저 끈다). 출력은 같다/다르다뿐이고 결과만 ROADMAP에 적는다
node worker/scripts/channel-id-check.mjs <본인 VOD 주소> <본인 클립 주소>
# code 묶임 재실측(W9에서 확인 끝, 사용자가 직접, 로컬 테스트 앱, 포트 8787). 출력은 ① 거부/수락 ② 성공/실패 ③ 거부/수락뿐(런북 §3.1)
node worker/scripts/code-binding-check.mjs
```

- `chzzk-app`(app/src-tauri)은 `app/dist` 없이도 `cargo` 직접 실행으로 컴파일된다(app.md 구현 중 변경 6). Linux에서는 webkit2gtk 4.1 등 개발 패키지가 필요하다(목록은 `ci.yml`의 `tauri` 작업). 그래서 `rust` gate는 `-p chzzk-core -p chzzk-shell -p xtask`만 돌고(같은 작업이 `release-selftest`도 돈다), `chzzk-app`은 apt를 설치하는 `tauri` 작업이 본다. `pnpm tauri build`는 `beforeBuildCommand`로 `dist`를 먼저 만든다.
- CI 워크플로의 `run:`은 setup(autocrlf·rustup·apt)을 빼면 `node scripts/ci/run.mjs …`만 부른다(`parity` gate가 강제). 검사를 더하거나 바꿀 때는 `gates.mjs`를 고치고, 새 도구는 `tools.json`에 버전을 적는다. 워크플로에 `uses:`를 더하면 `node scripts/ci/pin-actions.mjs --write`로 SHA를 고정한다.
- 앱의 macOS 설정·데이터는 `~/Library/Application Support/io.github.chnu-kim.chzzk-downloader`, 로그는 `~/Library/Logs/io.github.chnu-kim.chzzk-downloader`다.
- 일반 테스트는 모두 오프라인이다(127.0.0.1 mock). 실서버는 `#[ignore]` 테스트와 `examples/dl.rs`로만 접속한다.
- E2E는 두 층이다(cicd.md §6, 구현 중 변경 36~): `app/e2e/`의 Playwright(PR, 가짜 백엔드 `app/e2e/mock/backend.ts`)와 네이티브(`scripts/ci/e2e-native.mjs`, 코드 PR·master·nightly Linux, 코드 PR·master·weekly Windows). `--features e2e`의 clippy·`e2e::` 테스트는 `tauri` gate(3 OS)가 돌리고 테스트 수는 `tests.app_e2e.<os>` ratchet(0개면 실패). 예약 실패는 작업마다 `ci-loop:e2e-native-<os>` 이슈. command·DTO·화면 문구를 바꾸면 가짜 백엔드와 spec도 같이 고친다. 여섯 작업(`e2e-web`·`e2e-native`·`e2e-native-windows`·`worker-e2e`·`design-shots`·`design-worker`)은 D14 관찰 중이라 `ci-ok`에 없고(`gates.mjs` `OBSERVED_JOBS`) master 실패는 `master-failure` 이슈로 온다. `--features e2e` 코드는 `app/src-tauri/src/e2e.rs`에만 둔다(`release-hygiene`·`hygiene-seed`가 확인한다).
- `live_hls_partial`은 최저 화질로 4 MiB 넘게 받을 수 있는 빠른 다시보기를 골라야 한다(그 전에 끝나면 실패). `live_dash_partial`은 짧은 VOD면 끝까지 받고 완성 파일을 검사한다.

## 작업 규칙

- 브랜치에서 설계 단계마다 커밋한다(코어는 core.md §10, 앱은 app.md §15). 메시지는 Conventional Commit `type: 한국어 요약`. 타입이 다음 버전의 올림 자리를 정하므로(`docs/versioning.md`) 사용자에게 보이는 기능은 `feat`, 사용자 데이터·앱 ↔ Worker 계약·업데이트 경로를 깨면 `type!:`로 적는다. 단계별 stacked PR이고, PR을 만든 뒤 Codex CLI로 적대적 리뷰를 받는다(호출 방법은 작업자 개인 설정, 저장소 밖).
- **동시 세션**: Claude 세션 여러 개가 같은 작업 트리를 쓰면 다른 세션이 브랜치를 바꿔 커밋이 엉뚱한 브랜치에 들어간다. 커밋·push 전에 `git status -sb`로 브랜치를 확인하고, 다른 세션이 돌고 있으면 `git worktree add`로 따로 작업한다.
- **단계(체크박스)를 끝낼 때마다 `docs/ROADMAP.md`의 "현재 위치"와 체크리스트를 갱신한다**(세션이 요약돼도 이 파일이 남는다).
- 옛 Go 코드는 삭제됐다(§10-16). 행동 기록은 `docs/spec/core-behavior.md`다.
- 코드 주석은 한국어, 식별자는 영어(설계 문서의 이름을 따른다).
- 설계가 틀렸거나 모호하면 가장 작은 타당한 선택을 하고 해당 설계 문서(`core.md` 또는 `app.md`)의 "구현 중 변경"에 번호를 붙여 적는다.
- UI 문구는 한국어이고 copy deck(`app/src/lib/copy/ko.ts`)과 디자인 시스템 `docs/design/system/content.md` 규칙을 따른다. DTO를 바꾸면 `UPDATE_BINDINGS=1`로 bindings를 다시 만든다.
- 행동을 바꾸면 해당 테스트를 함께 추가한다. 파서·선택 규칙은 `testdata/`의 합성 fixture로 고정한다. fixture는 `scripts/fixtures/gen-fixtures.mjs`를 고쳐 다시 만든다(`--check`로 확인).
- **공개 저장소 규칙**: 실제 채널 이름·ID, 영상 번호·클립 ID, 서명 토큰·inKey, 비공개 내부 동작 조사 내용을 코드·테스트·문서·커밋 메시지에 넣지 않는다. 시각·길이 같은 준식별자도 실제 값을 옮기지 않는다. 커밋 전에 `node scripts/ci/run.mjs scan`(CI `ci.yml`의 `lint`, 이력 전체는 `scan-history`)이 통과해야 한다. 커밋 이메일은 `chanuuuu@naver.com`을 쓴다(공개하기로 한 작성자 이메일, `public-scan` identity 허용 목록에 있다. noreply 주소도 허용된다). **비공개 저장소(`private` 원격)에는 push하지 않는다**(보관용). 로컬의 `refs/remotes/private/*`는 지우지 않는다: pre-push 가드(`push-guard.mjs`)가 이것으로 비공개에만 있는 커밋이 공개 push 범위에 섞였는지 본다. 자세한 규칙은 `docs/public-release.md` "이후 규칙".

## 주의사항

- **비밀값**: 네이버 쿠키(`NID_AUT`/`NID_SES`)와 서명 토큰(`hdnts`, `hdntl`, PD 쿼리)은 `Debug`·`Display`·오류·로그 어디에도 나오면 안 된다. URL은 `http::redact_url`, 쿠키는 `Secret`을 거친다. 서명 값을 품는 새 타입은 `Debug`를 손으로 구현한다.
- **쿠키는 API·MPD 요청에만**, 사용자가 켰을 때만(`ClientConfig.cookies`) 보낸다. 미디어 CDN에는 보내지 않는다(성인 HLS·PD도 필요 없다고 2026-10-18 실측, core.md 구현 중 변경 73·74. `cookies_on_media` 스위치는 되돌릴 길로 남긴다).
- **OS별 분기**: 파일명 규칙은 `naming::Platform` 인자로 받아 한 호스트에서 세 OS를 테스트한다. Windows는 rename 일시 잠금 재시도, 디스크 부족 코드(112·39), 예약어가 다르다. macOS/Linux에서 개발해도 Windows 동작을 깨지 않게 양쪽을 고려한다.
- 설정·자격증명 위치는 셸이 주입한다(`SettingsStore::open(config_dir)`, `CredentialStore::new(config_dir)`). 코어는 실행 파일 폴더를 쓰지 않는다.
- 루트 `settings.json`과 `dependent/`는 **실제 사용자 데이터**(옛 Go 런타임 파일, 평문 쿠키 포함)다. 읽거나 고치지 않는다. 테스트용 Go 형식 JSON은 테스트 안에서 만든다.
- `worker/.dev.vars`는 1Password Environment `chzzk-local-dev`(여러 서비스가 함께 쓰는 **로컬 테스트용** 치지직 앱, 리디렉션 `http://localhost:8787/auth/callback`)의 **FIFO 마운트**(client id·secret, 그리고 비밀이 아닌 `CHZZK_REDIRECT_URI`)다. 이 Environment에는 이 세 키만 둔다(다른 키가 섞이면 W4부터 dev 설정 검사가 멈춘다). 운영 자격증명은 마운트하지 않는 `chzzk-downloader-worker-prod`에만 있다(W9 `wrangler secret put`용, worker.md 구현 중 변경 12). `cat`·Read·cp로 열지 않는다(읽는 동안 막히고 값이 출력된다). 값을 대화·로그·저장소에 내지 않고, 고칠 수도 없다. 커밋하는 dev 설정은 `.dev.vars.example`뿐이다. wrangler `dev`·`types`는 늘 `--config wrangler.jsonc`와 `--env-file`을 준다(없으면 이 파일을 연다, worker.md 구현 중 변경 4·9), 이 파일을 쓰는 스크립트는 `pnpm dev:real`과 `DEV_VARS_READERS`의 두 도구(`channel-id-check.mjs`·`code-binding-check.mjs`, 사용자가 직접 실행)뿐이고 vitest는 `environment: "example"`로 열지 않는다(구현 중 변경 5). `worker/worker-configuration.d.ts`를 만들지 않는다: 있으면 `wrangler dev`가 `--env-file`을 주어도 이 파일을 연다(구현 중 변경 9, 타입은 `worker-env.d.ts`). 맨 `wrangler types`·`wrangler dev`를 손으로 치지 않는다(모두 `worker-config.mjs`가 package.json에서 검사). wrangler·`@cloudflare/vitest-plugin`을 올리면 구현 중 변경 5의 FIFO 확인(임시 사본, `timeout -s KILL`)을 다시 한다.
- `compose.yml`과 `win10/`은 `dockurr/windows`로 Windows 환경을 띄워 Windows 빌드·테스트를 하기 위한 것이다. 코드와 무관하며 건드리지 않는다.
- 암호화(AES) VOD는 지원하지 않으며 명확한 오류로 거부한다(`Error::EncryptedVod`, 설계 §11).
- 의존성 판올림은 버전이 서로 묶여 있다: wrangler(`worker/`·`worker/deploy/`·`tools.json`), `@playwright/test`(`app/`·`worker/`·`tools.json`), `@tauri-apps/api`·`cli`의 major.minor = Rust `tauri` 크레이트(MSRV 확인), Cargo 판올림은 `fuzz/Cargo.lock` 재생성. Dependabot PR은 영역별 한 브랜치로 모아 로컬 gate를 돈 뒤 올린다.

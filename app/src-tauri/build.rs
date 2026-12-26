const COMMANDS: &[&str] = include!("src/command_names.rs");

include!("build_rules.rs");

fn main() {
    println!("cargo:rerun-if-changed=src/command_names.rs");
    println!("cargo:rerun-if-changed=build_rules.rs");
    // 번들 아이콘(icon.ico·icns·png)이 바뀌면 다시 빌드한다. 없으면 증분 빌드가 옛 아이콘을 리소스에 남긴다(이슈 #323)
    println!("cargo:rerun-if-changed=icons");
    println!("cargo:rerun-if-env-changed={WORKER_BASE_ENV}");
    worker_base();
    println!(
        "cargo:rustc-env=CHZZK_BUILD_IDENTIFIER={}",
        build_identifier()
    );
    // 앱 command를 명시적 허가제로 둔다. capabilities에 `allow-<command>`를 적어야 프런트가 부를 수 있다.
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(COMMANDS)),
    )
    .expect("tauri-build 실패");
}

/// 이 빌드의 identifier. CLI는 Tauri를 만들지 않으므로 `generate_context!`와 같은 값을 여기서 얻는다:
/// `tauri build --config`가 주는 `TAURI_CONFIG`가 먼저, 없으면 `tauri.conf.json`이다(시험 빌드가 실제 데이터 폴더를 쓰지 않게).
fn build_identifier() -> String {
    println!("cargo:rerun-if-env-changed=TAURI_CONFIG");
    println!("cargo:rerun-if-changed=tauri.conf.json");
    let identifier = |json: &str| {
        let v: serde_json::Value = serde_json::from_str(json).expect("Tauri 설정 JSON");
        v["identifier"].as_str().map(str::to_string)
    };
    std::env::var("TAURI_CONFIG")
        .ok()
        .and_then(|j| identifier(&j))
        .or_else(|| {
            identifier(&std::fs::read_to_string("tauri.conf.json").expect("tauri.conf.json"))
        })
        .expect("tauri.conf.json identifier")
}

// Windows(MSVC) 통합 테스트 exe의 Common Controls v6 매니페스트는 tauri-build 2.8부터 tauri-build가 넣는다
// (`compile_for_everything`). 전에는 여기서 `/MANIFESTINPUT`으로 따로 넣었고, 둘이면 CVT1100(리소스 중복)으로 링크가 깨진다.

/// Worker 주소 규칙(worker.md §11.1). 릴리스에서 없거나 틀리면 빌드를 멈춘다. 값은 찍지 않는다
fn worker_base() {
    let profile = std::env::var("PROFILE").unwrap_or_default();
    let value = std::env::var(WORKER_BASE_ENV).ok();
    match worker_base_rule(&profile, value.as_deref()) {
        Ok(WorkerBaseRule::On(v)) => println!("cargo:rustc-env={WORKER_BASE_RUSTC_ENV}={v}"),
        Ok(WorkerBaseRule::Off) => println!("cargo:rustc-env={WORKER_BASE_RUSTC_ENV}="),
        Err(m) => panic!("{m}"),
    }
}

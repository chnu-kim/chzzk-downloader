//! 앱의 진짜 로그인·갱신·업데이트 확인 코드를 실제로 떠 있는 Worker(wrangler dev)에 붙인다(cicd.md 구현 중 변경 133).
//! 홈페이지·서버만 배포할 때(site.yml) 이미 나간 앱이 새 서버에서도 되는지 보는 시험이다. 브라우저 몫(확인 페이지·치지직·동의 화면)은
//! `worker/scripts/e2e-dev.mjs`의 E19b가 한다: 이 시험이 찍은 `LOGIN_URL` 줄을 열어 루프백 주소까지 따라간다.
//! 값은 모두 합성이고 주소는 루프백만 받는다. 평소 `cargo test`에서는 돌지 않는다(`#[ignore]`).

use chzzk_shell::auth::{
    AuthPhase, AuthService, BeginLogin, DelegationCheck, HttpWorkerApi, SessionStore, SystemClock,
    WorkerBase, client_label,
};
use chzzk_shell::update::{bearer_value, update_endpoint};

fn var(name: &str) -> String {
    std::env::var(name).unwrap_or_else(|_| panic!("{name}이 필요하다"))
}

async fn update_status(base: &WorkerBase, version: &str, bearer: &str) -> (u16, String) {
    // 플러그인이 채우는 자리표시 둘(맥의 {{target}}은 darwin이다)
    let os = match std::env::consts::OS {
        "macos" => "darwin",
        other => other,
    };
    let url = update_endpoint(base)
        .replace("{{current_version}}", version)
        .replace("{{target}}", os);
    let r = reqwest::Client::new()
        .get(url)
        .header("Authorization", bearer)
        .send()
        .await
        .expect("업데이트 확인 요청");
    (r.status().as_u16(), r.text().await.unwrap_or_default())
}

#[tokio::test(flavor = "multi_thread")]
#[ignore = "떠 있는 Worker가 필요하다(worker-e2e E19b가 부른다)"]
async fn released_app_code_signs_in_and_checks_updates() {
    let base = WorkerBase::parse(&var("CHZZK_COMPAT_BASE")).expect("Worker 주소");
    assert!(
        base.origin().starts_with("http://localhost:"),
        "루프백 Worker에만 붙인다"
    );
    let (old, latest) = (var("CHZZK_COMPAT_OLD"), var("CHZZK_COMPAT_LATEST"));
    let dir = tempfile::tempdir().expect("임시 폴더");
    let open = || {
        AuthService::open(
            HttpWorkerApi::new(base.clone()).expect("HTTP"),
            SystemClock,
            SessionStore::new(dir.path().to_path_buf(), &base),
            client_label(&old),
        )
    };

    // 로그인: 진짜 루프백 수신기로 grant를 받아 수령한다
    let auth = open();
    let BeginLogin::Started(ticket) = auth.begin_login().await else {
        panic!("로그인을 시작하지 못했다");
    };
    println!("LOGIN_URL {}", ticket.login_url.expose());
    let st = auth.run_login_wait().await;
    assert_eq!(st.phase, AuthPhase::SignedIn, "로그인 뒤 상태");
    println!("STEP login");

    // 앱을 다시 켠 것처럼 저장한 세션으로 열어 갱신(회전)과 /api/me를 확인한다
    drop(auth);
    let auth = open();
    let st = auth.refresh().await;
    assert_eq!(st.phase, AuthPhase::SignedIn, "세션 갱신 뒤 상태");
    assert!(st.offline.is_none(), "세션 갱신이 서버에 닿지 않았다");
    assert!(
        matches!(
            auth.check_delegations(true).await,
            DelegationCheck::Fresh(_)
        ),
        "/api/me 확인"
    );
    println!("STEP refresh");

    // 업데이트 확인: 옛 버전은 새 버전을 안내받고, 최신은 없음(204)
    let access = auth.ensure_fresh_access().await.expect("access 토큰");
    let bearer = bearer_value(&access);
    let (code, body) = update_status(&base, &old, bearer.expose()).await;
    assert_eq!(code, 200, "옛 버전의 업데이트 확인");
    let v: serde_json::Value = serde_json::from_str(&body).expect("매니페스트");
    assert_eq!(v["version"], latest.as_str());
    let (code, _) = update_status(&base, &latest, bearer.expose()).await;
    assert_eq!(code, 204, "최신 버전의 업데이트 확인");
    println!("STEP update");

    let st = auth.logout().await.expect("세션 파일 지우기");
    assert_eq!(st.phase, AuthPhase::SignedOut, "로그아웃 뒤 상태");
    println!("COMPAT_OK");
}

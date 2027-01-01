//! 썸네일의 사용자 정의 주소(`thumb:`) 배선(channel-library.md §5.5, app.md 구현 중 변경 983). `watch_protocol`과 같은 얇은 층이고
//! 판정과 그림은 셸 `ThumbService::handle`이 준다. 원본 주소는 이 모듈에 오지 않는다.

use chzzk_shell::App;
use chzzk_shell::watch::ReqCtx;
use tauri::http::{Request, Response};
use tauri::{AppHandle, Manager, Runtime, UriSchemeContext, UriSchemeResponder, Url};

use crate::watch_protocol::{app_origin, unavailable};

/// 사용자 정의 scheme 이름
pub const THUMB_SCHEME: &str = "thumb";

/// `thumb:` 주소의 base. Windows(WebView2)는 `http://<scheme>.localhost`다
pub fn thumb_base_for(windows: bool) -> String {
    if windows {
        format!("http://{THUMB_SCHEME}.localhost")
    } else {
        format!("{THUMB_SCHEME}://localhost")
    }
}

/// 처리기를 Builder에 등록한다
pub fn register<R: Runtime>(builder: tauri::Builder<R>) -> tauri::Builder<R> {
    builder.register_asynchronous_uri_scheme_protocol(THUMB_SCHEME, protocol)
}

/// 셸에 주소 base와 앱 출처를 알려 준다(setup에서 `App`을 `manage`하기 전에 한 번)
pub fn configure(app: &App, dev_url: Option<&Url>) {
    app.thumbs.set_endpoints(
        &thumb_base_for(cfg!(windows)),
        &app_origin(tauri::is_dev(), dev_url, cfg!(windows)),
    );
    #[cfg(windows)]
    app.thumbs
        .set_frame(std::sync::Arc::new(crate::file_frame::frame));
}

/// 요청 한 건을 셸에 넘긴다. 앱 상태가 없으면 503
pub async fn serve<R: Runtime>(
    app: &AppHandle<R>,
    webview_label: &str,
    req: &Request<Vec<u8>>,
) -> Response<Vec<u8>> {
    let Some(state) = app.try_state::<App>() else {
        return unavailable();
    };
    state.thumbs.handle(req, ReqCtx { webview_label }).await
}

fn protocol<R: Runtime>(
    ctx: UriSchemeContext<'_, R>,
    req: Request<Vec<u8>>,
    responder: UriSchemeResponder,
) {
    let app = ctx.app_handle().clone();
    let label = ctx.webview_label().to_string();
    tauri::async_runtime::spawn(async move {
        responder.respond(serve(&app, &label, &req).await);
    });
}

//! 웹 화면의 [VOD 클립 다운로더로 열기](ADR-1001): `vod-clip-downloader://channel/<채널 ID>`.
//!
//! 어떤 웹사이트나 프로그램도 아무 값으로나 이 주소를 부를 수 있고 누가 불렀는지 알 수 없다. 그래서 하는 일은 창을 앞으로
//! 가져오고 채널 ID 하나를 프런트에 넘기는 것뿐이다. 프런트는 그 채널이 내 채널 목록에 있을 때만 바꾼다. 다운로드·로그인·
//! 설정은 이 주소로 시킬 수 없다. 주소 원문은 로그에 남기지 않는다.

use std::sync::Mutex;

use chzzk_shell::auth::token::is_channel_id;
use tauri::{AppHandle, Emitter, Manager, Runtime, Url};

/// `tauri.conf.json` `plugins.deep-link.desktop.schemes`, `worker/src/core/app-link.ts`와 같다(아래 시험이 대조한다)
pub const SCHEME: &str = "vod-clip-downloader";

/// 열 채널이 생겼다(본문 없음). 프런트는 `take_open_channel`로 가져간다
pub const OPEN_CHANNEL: &str = "open-channel";

/// 아직 프런트가 가져가지 않은 채널. 로그인 전이면 로그인할 때까지 남는다
#[derive(Debug, Default)]
pub struct PendingChannel(Mutex<Option<String>>);

impl PendingChannel {
    fn put(&self, id: String) {
        *self.0.lock().unwrap_or_else(|e| e.into_inner()) = Some(id);
    }

    pub fn take(&self) -> Option<String> {
        self.0.lock().unwrap_or_else(|e| e.into_inner()).take()
    }
}

/// 정확히 `스킴://channel/<소문자 hex 32자>`일 때만 채널 ID. 쿼리·조각·포트·사용자 정보가 있으면 버린다
pub fn channel_of(u: &Url) -> Option<String> {
    let id = u.path().strip_prefix('/')?;
    let exact = u.as_str() == format!("{SCHEME}://channel/{id}");
    (exact && is_channel_id(id)).then(|| id.to_owned())
}

/// 받은 주소들 가운데 첫 채널을 넘기고 창을 앞으로 가져온다. 모르는 주소여도 창은 나온다(앱을 켠 것과 같다)
pub fn open<R: Runtime>(app: &AppHandle<R>, urls: &[Url]) {
    let id = urls.iter().find_map(channel_of);
    tracing::info!(known = id.is_some(), "앱 여는 주소를 받음");
    if let Some(id) = id {
        app.state::<PendingChannel>().put(id);
        if let Err(e) = app.emit_to("main", OPEN_CHANNEL, ()) {
            tracing::warn!(error = %e, "open-channel을 보내지 못함");
        }
    }
    crate::focus_main(app);
}

/// AppImage가 물려준 라이브러리 경로 때문에 `xdg-mime`이 뜨지 못하는 배포판이 있다. 플러그인이 쓴 `.desktop`을 그 경로 없이 다시 등록한다
#[cfg(target_os = "linux")]
fn set_default_handler<R: Runtime>(app: &AppHandle<R>) -> Result<(), Box<dyn std::error::Error>> {
    let exe = tauri::utils::platform::current_exe()?;
    let name = exe.file_name().unwrap_or_default().to_string_lossy();
    let run = |cmd: &str, args: &[&std::ffi::OsStr]| {
        std::process::Command::new(cmd)
            .args(args)
            .env_remove("LD_LIBRARY_PATH")
            .env_remove("LD_PRELOAD")
            .status()
    };
    // 목록 갱신은 없어도 되는 도구다
    let apps = app.path().data_dir()?.join("applications");
    let _ = run("update-desktop-database", &[apps.as_os_str()]);
    let s = run(
        "xdg-mime",
        &[
            "default".as_ref(),
            format!("{name}-handler.desktop").as_ref(),
            format!("x-scheme-handler/{SCHEME}").as_ref(),
        ],
    )?;
    if s.success() {
        Ok(())
    } else {
        Err(s.to_string().into())
    }
}

/// 이 주소로 켜졌으면 그 주소를 담아 두고, 켜져 있는 동안 오는 주소를 듣는다. 격리 실행은 플러그인이 없어 부르지 않는다.
pub fn listen<R: Runtime>(app: &AppHandle<R>) {
    use tauri_plugin_deep_link::DeepLinkExt;
    let links = app.deep_link();
    // AppImage는 설치 과정이 없어 켤 때 등록한다. 못 해도 앱은 그대로 쓴다
    #[cfg(target_os = "linux")]
    if app.env().appimage.is_some()
        && links.register_all().is_err()
        && let Err(e) = set_default_handler(app)
    {
        tracing::warn!(error = %e, "앱 여는 주소를 등록하지 못함");
    }
    if let Ok(Some(urls)) = links.get_current()
        && let Some(id) = urls.iter().find_map(channel_of)
    {
        app.state::<PendingChannel>().put(id);
    }
    let handle = app.clone();
    links.on_open_url(move |e| open(&handle, &e.urls()));
}

#[cfg(test)]
mod tests {
    use super::*;

    const ID: &str = "000000000000000000000000000000b2";

    fn of(s: &str) -> Option<String> {
        channel_of(&Url::parse(s).unwrap())
    }

    #[test]
    fn only_the_exact_channel_address_is_accepted() {
        assert_eq!(of(&format!("{SCHEME}://channel/{ID}")).as_deref(), Some(ID));
        for bad in [
            format!("https://channel/{ID}"),
            format!("{SCHEME}://video/{ID}"),
            format!("{SCHEME}:channel/{ID}"),
            format!("{SCHEME}://channel/{ID}/"),
            format!("{SCHEME}://channel/{ID}?download=1"),
            format!("{SCHEME}://channel/{ID}#x"),
            format!("{SCHEME}://user@channel/{ID}"),
            format!("{SCHEME}://channel:1/{ID}"),
            format!("{SCHEME}://channel/{}", &ID[1..]),
            format!("{SCHEME}://channel/{}", ID.to_uppercase()),
            format!("{SCHEME}://channel/..%2F{}", &ID[5..]),
            format!("{SCHEME}://channel/--output"),
            format!("{SCHEME}://channel"),
        ] {
            assert_eq!(of(&bad), None, "{bad}");
        }
    }

    #[test]
    fn pending_channel_is_taken_once_and_the_last_wins() {
        let p = PendingChannel::default();
        assert_eq!(p.take(), None);
        p.put("a".into());
        p.put("b".into());
        assert_eq!(p.take().as_deref(), Some("b"));
        assert_eq!(p.take(), None);
    }

    /// 스킴 이름은 세 곳에 있다: 여기, 설치기가 읽는 설정, 웹 단추
    #[test]
    fn scheme_is_the_same_in_config_and_web() {
        let conf: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        assert_eq!(
            conf["plugins"]["deep-link"]["desktop"]["schemes"],
            serde_json::json!([SCHEME])
        );
        let web = include_str!("../../../worker/src/core/app-link.ts");
        assert!(web.contains(&format!("APP_SCHEME = \"{SCHEME}\"")));
        assert!(web.contains("://channel/"));
    }

    /// 이 주소로 켜진 실행은 명령줄 모드로 가지 않는다
    #[test]
    fn address_argument_is_not_a_cli_command() {
        assert!(!crate::cli::wants_cli(&[format!(
            "{SCHEME}://channel/{ID}"
        )
        .into()]));
    }
}

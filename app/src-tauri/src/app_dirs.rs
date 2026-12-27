//! 앱 폴더 배선(app.md 구현 중 변경 973). 어디를 쓸지와 옛 폴더 이전은 `chzzk_shell::data_dir`이 정하고, 여기는 GUI와
//! CLI가 **같은 판단**을 쓰게 잇는다.
//!
//! - GUI는 `tauri::Builder::build` 전에 [`prepare_gui`]로 Context 설정에 절대 경로를 넣는다. window-state 플러그인과
//!   WebView가 `setup`보다 먼저 경로를 쓰기 때문이다. CLI는 잠금·로그·상태를 열기 전에 [`settle`]을 부른다.
//! - 새 배치와 이전은 Windows의 실제 identifier에서만이다. 그 밖(macOS·Linux, 시험용 identifier)은 Tauri 기본 경로다.
//! - 개발 빌드(debug)는 옮기지 않는다: 같은 identifier라 이 PC에 설치된 앱의 데이터를 가져가 버린다. 이미 이전된
//!   PC면 새 배치, 아니면 옛 배치를 그대로 쓴다([`Bases::migrate`]).
//! - 옛 배치로 정했으면 그 자리에서 옛 잠금을 쥐고 완료 표식을 다시 본다. 창을 만들기 전이라 다시 실행할 필요가 없다.

use std::path::{Path, PathBuf};

use chzzk_shell::data_dir::{
    CACHE_SUBDIR, Candidates, Chosen, Layout, Resolution, migration_completed, resolve,
    resolve_without_migration, windows_candidates,
};
use chzzk_shell::services::AppPaths;
use tauri::utils::config::{AppDirectoriesOverride, AppDirectoryOverrides, Config};

use crate::cli::{GuiLock, IDENTIFIER, acquire_gui_lock};

/// 이 빌드의 실제 identifier(`build.rs`: `TAURI_CONFIG` 덮어쓰기까지 본다). 보통은 [`IDENTIFIER`]와 같고, 시험용 빌드만 다르다.
pub const BUILD_IDENTIFIER: &str = env!("CHZZK_BUILD_IDENTIFIER");

/// `%APPDATA%`·`%LOCALAPPDATA%`와, 거기서 옛 데이터를 옮겨도 되는지
#[derive(Clone, Debug)]
pub struct Bases {
    pub roaming: PathBuf,
    pub local: PathBuf,
    /// 거짓이면 두 폴더에 이전을 위한 읽기 말고는 아무것도 하지 않는다
    pub migrate: bool,
}

/// 이 OS의 [`Bases`]. Windows가 아니면 `None`이라 새 배치도 이전도 없다. 옮기는 것은 배포용(release) 빌드뿐이다.
pub fn os_bases() -> Option<Bases> {
    if !cfg!(windows) {
        return None;
    }
    Some(Bases {
        roaming: dirs::data_dir()?,
        local: dirs::data_local_dir()?,
        migrate: !cfg!(debug_assertions),
    })
}

/// 고를 두 배치. 시험용 identifier면 `None`이다: 실제 사용자 데이터를 건드리지 않고 Tauri 기본 경로를 쓴다.
pub fn candidates(identifier: &str, bases: Option<Bases>) -> Option<Candidates> {
    let b = bases?;
    (identifier == IDENTIFIER).then(|| windows_candidates(&b.roaming, &b.local, identifier))
}

/// Tauri 기본 배치(`tauri` 2.12 `path/desktop.rs`와 같은 규칙: `dirs` 7.0 + identifier). 홈 폴더가 없으면 `None`.
pub fn default_layout(identifier: &str) -> Option<Layout> {
    let local_data = dirs::data_local_dir()?.join(identifier);
    #[cfg(target_os = "macos")]
    let log = dirs::home_dir()?.join("Library/Logs").join(identifier);
    #[cfg(not(target_os = "macos"))]
    let log = local_data.join("logs");
    Some(Layout {
        config: dirs::config_dir()?.join(identifier),
        data: dirs::data_dir()?.join(identifier),
        cache: dirs::cache_dir()?.join(identifier),
        local_data,
        log,
    })
}

/// 격리 실행(스모크·E2E)의 배치. WebView 데이터까지 `root` 아래다.
pub fn isolated_layout(root: &Path) -> Layout {
    Layout {
        config: root.join("config"),
        data: root.join("data"),
        local_data: root.join("webview"),
        cache: root.join("cache"),
        log: root.join("logs"),
    }
}

/// 앱이 쓰는 캐시 폴더. 옛 배치는 캐시 폴더가 로그·WebView 폴더의 부모라 그 아래 전용 폴더만 쓴다.
pub fn cache_dir(cache: &Path) -> PathBuf {
    cache.join(CACHE_SUBDIR)
}

/// 보통 실행의 앱 경로. 받는 폴더 후보는 Tauri의 `video_dir()`·`download_dir()`·`home_dir()`와 같은 값이다.
pub fn app_paths(l: &Layout) -> AppPaths {
    AppPaths::new(
        l.config.clone(),
        l.data.clone(),
        l.log.clone(),
        dirs::video_dir(),
        dirs::download_dir(),
        dirs::home_dir(),
    )
    .with_cache(cache_dir(&l.cache))
}

/// 격리 실행의 앱 경로. OS 폴더를 주지 않아 기본 받는 폴더도 데이터 폴더 아래다.
pub fn isolated_paths(l: &Layout) -> AppPaths {
    AppPaths::new(
        l.config.clone(),
        l.data.clone(),
        l.log.clone(),
        None,
        None,
        None,
    )
    .with_cache(cache_dir(&l.cache))
}

/// [`settle`]의 결과.
#[derive(Debug)]
pub struct Settled<L> {
    pub resolution: Resolution,
    /// 옛 배치면 이미 시도한 옛 폴더의 잠금(쥐지 못한 결과 포함). 새 배치면 `None`이고 부르는 쪽이 평소대로 쥔다.
    pub lock: Option<L>,
    new_data: PathBuf,
}

impl<L> Settled<L> {
    /// 옛 배치를 쓰기로 했는데 그 뒤 다른 프로세스가 이전을 끝냈다. 옛 폴더로 계속하면 안 된다.
    pub fn superseded(&self) -> bool {
        self.resolution.chosen == Chosen::Old && migration_completed(&self.new_data)
    }

    /// 로그를 시작한 뒤 결과를 남긴다(파일 이름·내용은 보고에 없다).
    pub fn log(&self) {
        let r = &self.resolution;
        match r.chosen {
            Chosen::New => tracing::info!(report = %r.report, "앱 폴더: 새 배치"),
            Chosen::Old => tracing::warn!(report = %r.report, "앱 폴더: 옛 배치를 계속 씀"),
        }
    }
}

/// 배치를 정한다. 옛 배치면 `lock`으로 옛 data 폴더를 바로 잠그고, 정한 뒤 잠그기 전에 다른 프로세스가 이전을 끝냈는지
/// 다시 본다. 끝났으면 잠금을 놓고 다시 정한다(완료 표식이 있으면 늘 새 배치라 되풀이되지 않는다).
/// `migrate`가 거짓이면 옮기지 않고 고르기만 한다([`Bases::migrate`]).
pub fn settle<L>(c: &Candidates, migrate: bool, mut lock: impl FnMut(&Path) -> L) -> Settled<L> {
    loop {
        let resolution = if migrate {
            resolve(c)
        } else {
            resolve_without_migration(c)
        };
        let mut s = Settled {
            resolution,
            lock: None,
            new_data: c.new.data.clone(),
        };
        if s.resolution.chosen == Chosen::Old {
            s.lock = Some(lock(&s.resolution.layout.data));
            if s.superseded() {
                continue;
            }
        }
        return s;
    }
}

/// GUI: 창·플러그인을 만들기 전에 배치를 정해 Tauri 설정에 넣는다. `isolated`가 있으면 그 배치를 그대로 쓰고 이전하지
/// 않는다. `None`을 돌려주면 정할 것이 없었던 것이다(격리 실행, macOS·Linux, 시험용 identifier).
pub fn prepare_gui(
    config: &mut Config,
    isolated: Option<&Layout>,
    bases: Option<Bases>,
) -> Option<Settled<GuiLock>> {
    if let Some(l) = isolated {
        override_dirs(config, l);
        return None;
    }
    let migrate = bases.as_ref().is_some_and(|b| b.migrate);
    let c = candidates(&config.identifier, bases)?;
    let s = settle(&c, migrate, acquire_gui_lock);
    override_dirs(config, &s.resolution.layout);
    Some(s)
}

/// Tauri `app_*_dir()`가 이 배치를 돌려주게 한다. 상대 경로는 Tauri가 실행 파일 폴더 기준으로 풀므로 절대 경로로 바꾼다.
fn override_dirs(config: &mut Config, l: &Layout) {
    let abs = |p: &Path| Some(std::path::absolute(p).unwrap_or_else(|_| p.to_path_buf()));
    config.app.app_directories_override =
        Some(AppDirectoriesOverride::Directories(AppDirectoryOverrides {
            config: abs(&l.config),
            data: abs(&l.data),
            local_data: abs(&l.local_data),
            cache: abs(&l.cache),
            log: abs(&l.log),
        }));
}

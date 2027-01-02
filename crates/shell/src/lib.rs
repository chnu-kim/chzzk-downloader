//! VOD 클립 다운로더 앱 셸 로직. Tauri에 의존하지 않아 webkit 없이 `cargo test -p chzzk-shell`로 검사한다.
//!
//! 설계 기준은 `docs/design/app.md`다. 프런트로 가는 타입은 `dto`·`error`에 있고, TS 정의는
//! `bindings::export`가 `app/src/lib/bindings`에 만든다(`tests/bindings.rs`가 최신인지 검사한다).
//! 앱 로그인(Worker 세션)은 `auth`에 있다(docs/design/worker.md §11).

pub mod after_action;
pub mod app;
pub mod auth;
pub mod backend;
pub mod bindings;
pub mod channels;
pub mod chat;
pub mod cli;
pub mod consts;
pub mod crash;
pub mod crash_send;
pub mod data_dir;
pub mod dock;
pub mod dto;
pub mod error;
pub mod events;
pub mod format;
pub mod gate;
pub mod jobs;
pub mod library;
pub mod library_files;
pub mod manager;
pub mod naming_preview;
pub mod output;
pub mod ownership;
pub mod pasteboard;
pub mod power;
pub mod power_action;
mod probe;
pub mod services;
pub mod system_info;
pub mod thumbs;
pub mod update;
pub mod volume;
pub mod watch;
mod writer;

pub use app::{AUTH_CLIENT_FAILED, App, AppAuth, AuthSetup, LoginWait, OpenOptions};
pub use auth::{AuthService, HttpWorkerApi, SessionStore, SystemClock, WorkerBase};
pub use backend::Backend;
pub use dto::JobId;
pub use error::{AppError, ErrorCode, ErrorPayload, RequestKindDto, Stage};
pub use events::EventSink;
pub use jobs::{JobRecord, JobStore, JobsFile, reconcile};
pub use manager::{DownloadManager, JobDefaults, ManagerConfig};
pub use ownership::{OwnershipGate, SignedInChannel, Signer};
pub use services::{AppPaths, SettingsService};
pub use watch::WatchService;
pub mod notify;

//! 치지직 VOD·클립 다운로드 코어.
//!
//! Tauri에 의존하지 않는다. 진행률은 콜백, 취소는 `CancellationToken`으로 셸과 연결한다.
//! 설계 기준은 `docs/design/core.md`다.

/// 코어 crate 버전(앱 정보 화면에 "코어 {버전}"으로 보인다).
pub const VERSION: &str = env!("CARGO_PKG_VERSION");

pub mod channel;
pub mod chat;
pub mod client;
pub mod credentials;
pub mod download;
pub mod error;
pub mod fsutil;
pub mod hls;
pub mod http;
pub mod info;
pub mod legacy;
pub mod model;
pub(crate) mod mp4meta;
pub mod mpd;
pub mod naming;
pub mod ownership;
pub mod progress;
pub mod settings;
pub mod url;
pub mod watch;

#[cfg(test)]
mod testutil;

pub use channel::{ChannelClip, ChannelVideo, ChannelVideos, ClipPager, LiveNow, Thumbnail};
pub use client::{Chzzk, ClientConfig, DEFAULT_MEDIA_PIECE, Endpoints};
pub use credentials::CredentialStore;
pub use download::{
    Discarded, DownloadOutcome, DownloadRequest, DuplicatePolicy, LiveEnd, LiveEndReason,
    PartOwner, RateKnob, RetryPolicy, Throttle, Throttles, discard_partial,
};
pub use error::{Error, ErrorKind, Unsupported};
pub use http::{NaverCookies, RequestKind, Secret};
pub use info::Playback;
pub use legacy::{LegacyImport, import_legacy};
pub use model::{
    ContentKind, ContentMeta, ContentRef, PdRep, PlaybackKind, Quality, Resolved, Source, TimeRange,
};
pub use mp4meta::{ReadTags, is_scattered, read_duration, read_tags, still};
pub use naming::Platform;
pub use ownership::{is_own_channel, is_own_content};
pub use progress::{LiveProgress, Meter, Phase, Progress};
pub use settings::{
    CRASH_CONSENT_REV, Guide, RateWindow, RecentKind, RecentVod, SettingsStore, TextScale, Theme,
    UserSettings,
};
pub use tokio_util::sync::CancellationToken;
pub use url::parse_content_url;
pub use watch::{RangeChunk, WatchFail};

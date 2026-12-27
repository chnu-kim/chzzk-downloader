//! 코어의 공개 오류 타입.
//!
//! - `Error`는 사람이 읽는 한국어 메시지(`Display`)를 가진다.
//! - `ErrorKind`는 UI가 분기할 수 있도록 직렬화되는 오류 종류다(Tauri가 그대로 넘긴다).
//! - `Display`와 `Debug` 어디에도 쿠키 값이나 서명 토큰이 들어가서는 안 된다.
//!
//! - `Network`는 `Error::network`로만 만든다. reqwest 오류에 든 URL(서명 토큰 포함)을 지운다.

use std::path::PathBuf;

use serde::Serialize;

use crate::http::RequestKind;
use crate::model::PlaybackKind;

/// 코어의 모든 공개 오류.
#[derive(Debug, thiserror::Error)]
#[non_exhaustive]
pub enum Error {
    #[error("치지직 VOD 또는 클립 주소가 아닙니다")]
    InvalidUrl,
    #[error("API 오류 {code}: {message:?}")]
    Api { code: i64, message: Option<String> },
    #[error("HTTP {status}")]
    HttpStatus { status: u16, kind: RequestKind },
    #[error("로그인/성인 인증이 필요합니다 (HTTP {status})")]
    AuthRequired { status: u16 },
    #[error("재생 정보가 없습니다")]
    NoPlayback { adult: bool },
    /// 생방송 주소인데 지금 방송 중이 아니다(`status != OPEN`).
    #[error("지금 방송 중이 아닙니다")]
    NotLive,
    /// 생방송을 받기 시작했지만 세그먼트를 하나도 받기 전에 멈췄다(저장할 내용이 없다).
    #[error("녹화된 내용이 없습니다")]
    NothingRecorded,
    #[error("암호화된 VOD({method})는 지원하지 않습니다")]
    EncryptedVod { method: String },
    #[error("다운로드 가능한 화질이 없습니다")]
    NoQualities,
    #[error("선택한 화질({requested})을 찾을 수 없습니다")]
    QualityNotFound {
        requested: String,
        available: Vec<String>,
    },
    #[error("재생 방식이 바뀌었습니다. 화질을 다시 고르세요")]
    PlaybackChanged {
        was: PlaybackKind,
        now: PlaybackKind,
    },
    #[error("원본이 바뀌어 이어받을 수 없습니다: {detail}")]
    SourceChanged { detail: String },
    /// 고른 구간이 playlist 밖이거나 비었다(기능 ②, R1)
    #[error("고른 구간을 이 영상에서 찾지 못했습니다: {detail}")]
    RangeOutOfBounds { detail: String },
    #[error("토큰 갱신 한도를 넘었습니다")]
    RefreshExhausted,
    #[error("지원하지 않는 스트림: {0:?}")]
    Unsupported(Unsupported),
    #[error("응답 형식 오류({what}): {detail}")]
    Parse { what: &'static str, detail: String },
    #[error("길이 불일치: 예상 {expected}, 실제 {actual}")]
    LengthMismatch { expected: u64, actual: u64 },
    /// `Error::network`로 만든다(URL 제거).
    #[error("네트워크 오류: {0}")]
    Network(#[source] reqwest::Error),
    #[error("디스크 공간이 부족합니다: {path}")]
    DiskFull { path: PathBuf },
    #[error("파일이 저장 장치의 파일 크기 한도를 넘었습니다: {path}")]
    FileTooLarge { path: PathBuf },
    #[error("다른 프로그램이 파일을 사용 중입니다: {path}")]
    FileLocked { path: PathBuf },
    #[error("다른 녹화가 받다 만 파일이 있어 건드리지 않았습니다: {path}")]
    PartialRecording { path: PathBuf },
    #[error("파일 오류({op}) {path}: {source}")]
    Io {
        op: &'static str,
        path: PathBuf,
        #[source]
        source: std::io::Error,
    },
    #[error("설정 파일 오류: {0}")]
    Settings(String),
    #[error("취소됨")]
    Cancelled,
}

/// 코어가 받지 않는 스트림 형태.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Unsupported {
    Discontinuity,
    SecondMap,
    /// `EXT-X-KEY`의 METHOD 값(NONE 제외)
    Encrypted(String),
    ByteRange,
    MissingMap,
    NotEnded,
    NoHlsMedia,
    /// `EXT-X-GAP`: 표시된 세그먼트가 없다
    Gap,
    /// `EXT-X-SKIP`: delta playlist라 세그먼트가 빠져 있다
    Skip,
    /// 구간을 받을 수 없는 요청이다(클립·생방송·오디오만 받기에 구간). 이름은 빠른 다시보기만 되던 때의 것이다
    RangeNotHls,
    /// 일반 영상의 구간을 자를 수 없는 파일이나 서버다(모르는 mp4 구조, 손상된 색인, Range를 모르는 서버, core.md
    /// 구현 중 변경 91). 값은 까닭이다. 전체 받기는 된다
    RangeSource(String),
    /// 오디오만 받기의 화질(`"audio"`)과 출력 확장자(`.m4a`)가 맞지 않거나, 일반 VOD(progressive)가 아닌 요청이다
    /// (audio-only.md A5). 정상 UI 흐름에서는 나오지 않는 방어선이다.
    AudioOutputMismatch,
}

/// UI 분기용 오류 종류. `Error::kind()`로 얻는다.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum ErrorKind {
    InvalidUrl,
    Api,
    Http,
    AuthRequired,
    NoPlayback,
    NotLive,
    NothingRecorded,
    Encrypted,
    NoQualities,
    QualityNotFound,
    PlaybackChanged,
    SourceChanged,
    RangeOutOfBounds,
    RefreshExhausted,
    Unsupported,
    Parse,
    LengthMismatch,
    Network,
    DiskFull,
    FileTooLarge,
    FileLocked,
    PartialRecording,
    Io,
    Settings,
    Cancelled,
}

impl Error {
    /// reqwest 오류를 URL 없이 감싼다. `Network`는 반드시 이 함수로 만든다.
    pub(crate) fn network(e: reqwest::Error) -> Self {
        Error::Network(e.without_url())
    }

    /// 직렬화 가능한 오류 종류.
    pub fn kind(&self) -> ErrorKind {
        match self {
            Error::InvalidUrl => ErrorKind::InvalidUrl,
            Error::Api { .. } => ErrorKind::Api,
            Error::HttpStatus { .. } => ErrorKind::Http,
            Error::AuthRequired { .. } => ErrorKind::AuthRequired,
            Error::NoPlayback { .. } => ErrorKind::NoPlayback,
            Error::NotLive => ErrorKind::NotLive,
            Error::NothingRecorded => ErrorKind::NothingRecorded,
            Error::EncryptedVod { .. } => ErrorKind::Encrypted,
            Error::NoQualities => ErrorKind::NoQualities,
            Error::QualityNotFound { .. } => ErrorKind::QualityNotFound,
            Error::PlaybackChanged { .. } => ErrorKind::PlaybackChanged,
            Error::SourceChanged { .. } => ErrorKind::SourceChanged,
            Error::RangeOutOfBounds { .. } => ErrorKind::RangeOutOfBounds,
            Error::RefreshExhausted => ErrorKind::RefreshExhausted,
            Error::Unsupported(_) => ErrorKind::Unsupported,
            Error::Parse { .. } => ErrorKind::Parse,
            Error::LengthMismatch { .. } => ErrorKind::LengthMismatch,
            Error::Network(_) => ErrorKind::Network,
            Error::DiskFull { .. } => ErrorKind::DiskFull,
            Error::FileTooLarge { .. } => ErrorKind::FileTooLarge,
            Error::FileLocked { .. } => ErrorKind::FileLocked,
            Error::PartialRecording { .. } => ErrorKind::PartialRecording,
            Error::Io { .. } => ErrorKind::Io,
            Error::Settings(_) => ErrorKind::Settings,
            Error::Cancelled => ErrorKind::Cancelled,
        }
    }

    /// `.part`가 남아 있어 같은 요청으로 이어받을 수 있는가.
    ///
    /// false인 오류로 끝나면 코어가 `.part`와 sidecar를 지운다. 지우기는 되돌릴 수 없으므로
    /// 받은 바이트가 틀렸거나 같은 요청이 끝내 완료될 수 없음을 증명하는 오류만 false다.
    /// 나머지는 `.part`를 남긴다(재개 시 sidecar 동일성·지문 검증이 낡은 `.part`를 거른다).
    /// 새 변형이 분류 없이 들어오지 않도록 `_` arm을 두지 않는다.
    pub fn is_resumable(&self) -> bool {
        match self {
            Error::LengthMismatch { .. }
            | Error::SourceChanged { .. }
            | Error::RangeOutOfBounds { .. }
            | Error::PlaybackChanged { .. }
            | Error::AuthRequired { .. }
            | Error::EncryptedVod { .. }
            | Error::Unsupported(_) => false,
            // 4xx는 같은 요청이 끝내 실패한다. 408(timeout)·429(rate limit)는 일시적이다.
            Error::HttpStatus { status, .. } => {
                !(400..500).contains(status) || matches!(status, 408 | 429)
            }
            Error::RefreshExhausted
            | Error::Network(_)
            | Error::Cancelled
            | Error::DiskFull { .. }
            | Error::FileTooLarge { .. }
            | Error::FileLocked { .. }
            // 지우면 안 된다(이 요청의 .part는 없다)
            | Error::PartialRecording { .. }
            | Error::Io { .. }
            | Error::Parse { .. }
            | Error::Api { .. }
            | Error::NoPlayback { .. }
            | Error::NotLive
            | Error::NothingRecorded
            | Error::InvalidUrl
            | Error::NoQualities
            | Error::QualityNotFound { .. }
            | Error::Settings(_) => true,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn kind_mapping() {
        assert_eq!(Error::InvalidUrl.kind(), ErrorKind::InvalidUrl);
        assert_eq!(
            Error::EncryptedVod {
                method: "AES".into()
            }
            .kind(),
            ErrorKind::Encrypted
        );
        assert_eq!(
            Error::Unsupported(Unsupported::Discontinuity).kind(),
            ErrorKind::Unsupported
        );
        assert_eq!(Error::Cancelled.kind(), ErrorKind::Cancelled);
        assert_eq!(
            Error::RangeOutOfBounds { detail: "x".into() }.kind(),
            ErrorKind::RangeOutOfBounds
        );
        assert_eq!(
            Error::Unsupported(Unsupported::RangeNotHls).kind(),
            ErrorKind::Unsupported
        );
        assert_eq!(
            Error::Unsupported(Unsupported::AudioOutputMismatch).kind(),
            ErrorKind::Unsupported
        );
        assert!(!Error::Unsupported(Unsupported::AudioOutputMismatch).is_resumable());
    }

    #[test]
    fn error_kind_serializes_camel_case() {
        let s = serde_json::to_string(&ErrorKind::AuthRequired).unwrap();
        assert_eq!(s, "\"authRequired\"");
        let s = serde_json::to_string(&ErrorKind::InvalidUrl).unwrap();
        assert_eq!(s, "\"invalidUrl\"");
    }

    #[test]
    fn resumable_classification() {
        assert!(Error::Cancelled.is_resumable());
        assert!(Error::RefreshExhausted.is_resumable());
        assert!(
            Error::DiskFull {
                path: PathBuf::from("a")
            }
            .is_resumable()
        );
        assert!(
            Error::FileLocked {
                path: PathBuf::from("a")
            }
            .is_resumable()
        );
        assert!(
            Error::FileTooLarge {
                path: PathBuf::from("a")
            }
            .is_resumable()
        );
        assert!(
            Error::PartialRecording {
                path: PathBuf::from("a")
            }
            .is_resumable()
        );
        assert!(!Error::AuthRequired { status: 403 }.is_resumable());
        assert!(
            !Error::LengthMismatch {
                expected: 2,
                actual: 1
            }
            .is_resumable()
        );
        assert!(!Error::SourceChanged { detail: "x".into() }.is_resumable());
        assert!(!Error::RangeOutOfBounds { detail: "x".into() }.is_resumable());
        let changed = Error::PlaybackChanged {
            was: PlaybackKind::LiveRewindHls,
            now: PlaybackKind::Progressive,
        };
        assert!(!changed.is_resumable());
        assert_eq!(changed.kind(), ErrorKind::PlaybackChanged);
        assert!(
            !Error::EncryptedVod {
                method: "AES-128".into()
            }
            .is_resumable()
        );
        assert!(!Error::Unsupported(Unsupported::Discontinuity).is_resumable());
    }

    #[test]
    fn http_status_resumable() {
        let st = |status| Error::HttpStatus {
            status,
            kind: RequestKind::Media,
        };
        assert_eq!(st(404).kind(), ErrorKind::Http);
        assert!(!st(404).is_resumable());
        assert!(!st(410).is_resumable());
        assert!(st(408).is_resumable());
        assert!(st(429).is_resumable());
        assert!(st(500).is_resumable());
        assert!(st(503).is_resumable());
    }

    /// 일시적일 수 있는 오류는 `.part`를 지우지 않는다(리뷰 회귀).
    #[test]
    fn transient_errors_keep_part() {
        assert!(
            Error::Io {
                op: "write",
                path: PathBuf::from("a.part"),
                source: std::io::Error::other("EIO"),
            }
            .is_resumable()
        );
        assert!(
            Error::Parse {
                what: "video info",
                detail: "html body".into()
            }
            .is_resumable()
        );
        assert!(
            Error::Api {
                code: 500,
                message: None
            }
            .is_resumable()
        );
        assert!(Error::NoPlayback { adult: false }.is_resumable());
        assert!(Error::Settings("x".into()).is_resumable());
    }

    #[test]
    fn display_messages() {
        assert_eq!(
            Error::InvalidUrl.to_string(),
            "치지직 VOD 또는 클립 주소가 아닙니다"
        );
        assert_eq!(
            Error::EncryptedVod {
                method: "AES".into()
            }
            .to_string(),
            "암호화된 VOD(AES)는 지원하지 않습니다"
        );
    }
}

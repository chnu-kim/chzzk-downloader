//! 채널의 영상·클립 목록과 방송 상태(docs/design/features/channel-library.md §5.4, core.md 구현 중 변경 90).
//!
//! - 영상은 쪽 번호로 끝까지 모으고(`list_channel_videos`), 클립은 커서로 한 쪽씩 준다(`list_channel_clips`).
//! - 응답 해석과 모으기(`parse_*`·`VideoCollector`·`ClipPager`)는 네트워크 없는 순수 코드다.
//! - 순서는 믿지 않고 게시일로 다시 정렬한다. 채널이 다르거나 모르는 항목은 버린다.
//! - 목록·방송 상태 요청에는 사용자가 켰어도 **쿠키를 붙이지 않는다**(로그인 없이 되는 요청이다).
//! - 썸네일 주소의 쿼리는 서명일 수 있어 `Debug`가 가린다. 예고편 주소(`trailerUrl`)는 읽지 않는다.

use std::cmp::Reverse;
use std::collections::{HashMap, HashSet};
use std::fmt;

use ::url::{Host, Url};
use bytes::Bytes;
use serde::Deserialize;
use serde::de::DeserializeOwned;
use serde_json::Value;

use crate::client::{Chzzk, api_url, image_url_allowed, read_capped};
use crate::error::Error;
use crate::http::{self, DebugUrl, RequestKind};
use crate::info::{ChannelRef, open_envelope};
use crate::mp4meta::{Cover, CoverKind, MAX_COVER_BYTES};
use crate::url::{is_channel_id, is_clip_id};

/// 한 쪽에 부르는 항목 수.
pub const PAGE_SIZE: u32 = 50;
/// 영상 목록의 쪽 상한(5,000개) **[잠정]**. 넘으면 `truncated`다.
pub const MAX_VIDEO_PAGES: u32 = 100;
/// 클립 목록의 쪽 상한(10,000개) **[잠정]**. 넘으면 `truncated`다.
pub const MAX_CLIP_PAGES: usize = 200;
/// 방송 그림의 크기(`liveImageUrl`의 `{type}` 자리). 854×480이면 가장 넓은 카드의 2배 화면까지 충분하다.
const LIVE_IMAGE_TYPE: &str = "480";
/// 채널 사진의 크기(`type` 쿼리). 가장 크게 그리는 자리(60)의 4배까지 충분하고 원본(수 MB일 수 있다)을 받지 않는다.
const CHANNEL_IMAGE_TYPE: &str = "f240_240_na";
/// 썸네일 하나의 상한(바이트). 표지와 같다.
pub const MAX_THUMBNAIL_BYTES: usize = MAX_COVER_BYTES;

/// 채널 영상 목록의 항목 하나.
#[derive(Clone, PartialEq)]
pub struct ChannelVideo {
    pub video_no: u64,
    pub title: String,
    /// 빠른 다시보기에서 온 영상(`videoType == "REPLAY"`). 거짓이면 올린 영상이다.
    pub replay: bool,
    /// 게시 시각(unix ms). 정렬 기준이다.
    pub published_ms: Option<u64>,
    /// 게시 시각, 받은 문자열 그대로(`library.json`의 값과 같은 모양)
    pub publish_date: Option<String>,
    pub duration_secs: Option<f64>,
    pub adult: bool,
    pub thumbnail_url: Option<Url>,
}

impl fmt::Debug for ChannelVideo {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("ChannelVideo")
            .field("video_no", &self.video_no)
            .field("replay", &self.replay)
            .field("published_ms", &self.published_ms)
            .field("duration_secs", &self.duration_secs)
            .field("adult", &self.adult)
            .field("thumbnail_url", &self.thumbnail_url.as_ref().map(DebugUrl))
            .finish_non_exhaustive()
    }
}

/// 채널 클립 목록의 항목 하나.
#[derive(Clone, PartialEq)]
pub struct ChannelClip {
    pub clip_id: String,
    pub title: String,
    /// 만든 시각, 받은 문자열 그대로(`YYYY-MM-DD HH:MM:SS`). 정렬 기준이다.
    pub created_date: Option<String>,
    pub duration_secs: Option<f64>,
    pub adult: bool,
    pub thumbnail_url: Option<Url>,
}

impl fmt::Debug for ChannelClip {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("ChannelClip")
            .field("clip_id", &self.clip_id)
            .field("created_date", &self.created_date)
            .field("duration_secs", &self.duration_secs)
            .field("adult", &self.adult)
            .field("thumbnail_url", &self.thumbnail_url.as_ref().map(DebugUrl))
            .finish_non_exhaustive()
    }
}

/// 채널의 영상 전부(게시일 내림차순).
#[derive(Clone, Debug, Default, PartialEq)]
pub struct ChannelVideos {
    pub videos: Vec<ChannelVideo>,
    /// 끝까지 받지 못했다(상한, 되풀이되는 쪽, 읽지 못한 항목). 개수를 채널 전체로 보이면 안 된다.
    pub truncated: bool,
}

/// 영상 목록 응답 한 쪽.
#[derive(Clone, Debug, PartialEq)]
pub struct VideoPage {
    pub videos: Vec<ChannelVideo>,
    /// 서버가 보낸 항목 수(버린 것 포함). 0이면 끝이다.
    pub received: usize,
    pub total_pages: Option<u32>,
    /// 읽지 못해 건너뛴 항목이 있다
    pub skipped: bool,
}

/// 클립 목록 응답 한 쪽.
#[derive(Clone, Debug, PartialEq)]
pub struct ClipPage {
    pub clips: Vec<ChannelClip>,
    /// 다음 쪽의 커서. 없으면 끝이다.
    pub next: Option<String>,
    pub skipped: bool,
}

/// 지금 하는 방송.
#[derive(Clone, PartialEq)]
pub struct LiveNow {
    /// 방송 번호
    pub live_id: u64,
    pub title: String,
    /// 방송 시작 시각, 받은 문자열 그대로
    pub open_date: Option<String>,
    pub adult: bool,
    /// 방송 그림. **방송이 끝나면 사라진다.**
    pub image_url: Option<Url>,
}

impl fmt::Debug for LiveNow {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("LiveNow")
            .field("live_id", &self.live_id)
            .field("open_date", &self.open_date)
            .field("adult", &self.adult)
            .field("image_url", &self.image_url.as_ref().map(DebugUrl))
            .finish_non_exhaustive()
    }
}

/// 받은 썸네일. 형식은 앞 바이트로 정한다.
#[derive(Clone, PartialEq, Eq)]
pub struct Thumbnail {
    pub data: Vec<u8>,
    /// `image/jpeg` 또는 `image/png`
    pub mime: &'static str,
}

impl fmt::Debug for Thumbnail {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("Thumbnail")
            .field("mime", &self.mime)
            .field("bytes", &self.data.len())
            .finish()
    }
}

impl Thumbnail {
    /// 앞 바이트가 JPEG·PNG이고 상한 안일 때만 `Some`.
    pub fn sniff(data: Vec<u8>) -> Option<Self> {
        let c = Cover::sniff(data)?;
        Some(Thumbnail {
            mime: match c.kind {
                CoverKind::Jpeg => "image/jpeg",
                CoverKind::Png => "image/png",
            },
            data: c.data,
        })
    }
}

/// 채널 ID 모양(32자리 hex)이면 소문자로 바꿔 준다.
pub fn normalize_channel_id(s: &str) -> Option<String> {
    is_channel_id(s).then(|| s.to_ascii_lowercase())
}

/// 썸네일을 받아도 되는 주소인가: 치지직이 그림을 두는 서버의 `https`(기본 포트)만이다.
/// `allow_loopback_http`(시험·E2E)이면 `http://127.0.0.1`·`[::1]`도 받는다.
pub(crate) fn thumbnail_url_allowed(u: &Url, allow_loopback_http: bool) -> bool {
    if !image_url_allowed(u, allow_loopback_http) {
        return false;
    }
    // http는 위에서 허용한 루프백뿐이다
    if u.scheme() == "http" {
        return true;
    }
    let Some(Host::Domain(host)) = u.host() else {
        return false;
    };
    u.port().is_none()
        && (host == "livecloud-thumb.akamaized.net"
            || host
                .strip_suffix("-phinf.pstatic.net")
                .is_some_and(|label| !label.is_empty() && !label.contains('.')))
}

fn parse_error(what: &'static str, detail: impl Into<String>) -> Error {
    Error::Parse {
        what,
        detail: detail.into(),
    }
}

fn text(s: Option<String>) -> Option<String> {
    s.filter(|s| !s.is_empty())
}

fn title(s: Option<String>) -> String {
    s.unwrap_or_default().trim().to_string()
}

fn url_of(s: Option<String>) -> Option<Url> {
    Url::parse(&text(s)?).ok()
}

/// 음수·NaN은 모르는 길이로 본다.
fn duration(d: Option<f64>) -> Option<f64> {
    d.filter(|d| d.is_finite() && *d >= 0.0)
}

/// 항목을 읽어 이 채널의 것만 남긴다. `None`을 준 항목(채널·번호를 모름)과 형식이 다른 항목은 건너뛰고 그 사실을 알린다.
/// 한 쪽을 통째로 읽지 못하면 형식이 바뀐 것이므로 '영상이 없음'으로 보이지 않게 오류다.
fn items<R: DeserializeOwned, T>(
    what: &'static str,
    data: Vec<Value>,
    channel_id: &str,
    read: impl Fn(R) -> Option<(String, T)>,
) -> Result<(Vec<T>, bool), Error> {
    let received = data.len();
    let mut unread = 0;
    let mut out = Vec::new();
    for v in data {
        match serde_json::from_value::<R>(v).ok().and_then(&read) {
            Some((owner, t)) if owner.eq_ignore_ascii_case(channel_id) => out.push(t),
            Some(_) => tracing::warn!(what, "다른 채널의 항목을 버린다"),
            None => unread += 1,
        }
    }
    if received > 0 && unread == received {
        return Err(parse_error(what, "읽을 수 있는 항목이 없습니다"));
    }
    if unread > 0 {
        tracing::warn!(what, unread, "읽지 못한 항목을 건너뛴다");
    }
    Ok((out, unread > 0))
}

/// 채널 영상 목록 응답 한 쪽을 읽는다(`/service/v1/channels/{id}/videos`).
pub fn parse_video_page(body: &[u8], channel_id: &str) -> Result<VideoPage, Error> {
    const WHAT: &str = "channel videos";
    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Page {
        data: Vec<Value>,
        total_pages: Option<u32>,
    }
    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Item {
        video_no: u64,
        video_title: Option<String>,
        video_type: Option<String>,
        publish_date: Option<String>,
        publish_date_at: Option<u64>,
        duration: Option<f64>,
        adult: Option<bool>,
        thumbnail_image_url: Option<String>,
        channel: Option<ChannelRef>,
    }
    let p: Page = serde_json::from_value(open_envelope(body, WHAT)?)
        .map_err(|e| parse_error(WHAT, e.to_string()))?;
    let received = p.data.len();
    let (videos, skipped) = items(WHAT, p.data, channel_id, |i: Item| {
        let owner = i.channel?.channel_id?;
        Some((
            owner,
            ChannelVideo {
                video_no: i.video_no,
                title: title(i.video_title),
                replay: i.video_type.as_deref() == Some("REPLAY"),
                published_ms: i.publish_date_at,
                publish_date: text(i.publish_date),
                duration_secs: duration(i.duration),
                adult: i.adult.unwrap_or(false),
                thumbnail_url: url_of(i.thumbnail_image_url),
            },
        ))
    })?;
    Ok(VideoPage {
        videos,
        received,
        total_pages: p.total_pages,
        skipped,
    })
}

/// 채널 클립 목록 응답 한 쪽을 읽는다(`/service/v1/channels/{id}/clips`). 클립은 만든 순서의 내림차순으로 정렬한다.
pub fn parse_clip_page(body: &[u8], channel_id: &str) -> Result<ClipPage, Error> {
    const WHAT: &str = "channel clips";
    #[derive(Deserialize)]
    struct Page {
        data: Vec<Value>,
        page: Option<Cursors>,
    }
    #[derive(Deserialize)]
    struct Cursors {
        next: Option<Next>,
    }
    #[derive(Deserialize)]
    struct Next {
        #[serde(rename = "clipUID")]
        clip_uid: Option<String>,
    }
    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Item {
        #[serde(rename = "clipUID")]
        clip_uid: String,
        clip_title: Option<String>,
        owner_channel_id: Option<String>,
        created_date: Option<String>,
        duration: Option<f64>,
        adult: Option<bool>,
        thumbnail_image_url: Option<String>,
    }
    let p: Page = serde_json::from_value(open_envelope(body, WHAT)?)
        .map_err(|e| parse_error(WHAT, e.to_string()))?;
    let (mut clips, skipped) = items(WHAT, p.data, channel_id, |i: Item| {
        let owner = i.owner_channel_id?;
        is_clip_id(&i.clip_uid).then(|| {
            (
                owner,
                ChannelClip {
                    clip_id: i.clip_uid,
                    title: title(i.clip_title),
                    created_date: text(i.created_date),
                    duration_secs: duration(i.duration),
                    adult: i.adult.unwrap_or(false),
                    thumbnail_url: url_of(i.thumbnail_image_url),
                },
            )
        })
    })?;
    // 날짜는 앞자리가 0으로 채워진 모양이라 글자 순서가 시간 순서다. 날짜가 없으면 뒤로 간다
    clips.sort_by(|a, b| b.created_date.cmp(&a.created_date));
    Ok(ClipPage {
        clips,
        next: text(p.page.and_then(|p| p.next).and_then(|n| n.clip_uid)),
        skipped,
    })
}

/// 방송 상태를 읽는다. 방송 중이 아니거나 방송한 적이 없는 채널(`content: null`)은 `None`이다.
/// 재생 정보는 보지 않으므로 성인 방송도 읽는다.
pub fn parse_live_status(body: &[u8], channel_id: &str) -> Result<Option<LiveNow>, Error> {
    const WHAT: &str = "live status";
    #[derive(Deserialize)]
    struct Probe {
        code: Option<i64>,
        #[serde(default)]
        content: Value,
    }
    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Content {
        live_id: Option<u64>,
        live_title: Option<String>,
        status: Option<String>,
        open_date: Option<String>,
        adult: Option<bool>,
        live_image_url: Option<String>,
        channel: Option<ChannelRef>,
    }
    if serde_json::from_slice::<Probe>(body)
        .is_ok_and(|p| p.code == Some(200) && p.content.is_null())
    {
        return Ok(None);
    }
    let c: Content = serde_json::from_value(open_envelope(body, WHAT)?)
        .map_err(|e| parse_error(WHAT, e.to_string()))?;
    if c.status.as_deref() != Some("OPEN") {
        return Ok(None);
    }
    let owner = c.channel.and_then(|c| c.channel_id);
    if !owner.is_some_and(|o| o.eq_ignore_ascii_case(channel_id)) {
        return Err(parse_error(WHAT, "다른 채널의 방송 상태입니다"));
    }
    Ok(Some(LiveNow {
        live_id: c
            .live_id
            .ok_or_else(|| parse_error(WHAT, "liveId가 없습니다"))?,
        title: title(c.live_title),
        open_date: text(c.open_date),
        adult: c.adult.unwrap_or(false),
        image_url: url_of(
            c.live_image_url
                .map(|u| u.replace("{type}", LIVE_IMAGE_TYPE)),
        ),
    }))
}

/// 채널 정보에서 프로필 사진의 주소를 읽는다. 사진을 올리지 않았거나 없는 채널이면 `None`이다.
pub fn parse_channel_image(body: &[u8], channel_id: &str) -> Result<Option<Url>, Error> {
    const WHAT: &str = "channel";
    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Content {
        channel_id: Option<String>,
        channel_image_url: Option<String>,
    }
    let c: Content = serde_json::from_value(open_envelope(body, WHAT)?)
        .map_err(|e| parse_error(WHAT, e.to_string()))?;
    let Some(owner) = c.channel_id else {
        return Ok(None);
    };
    if !owner.eq_ignore_ascii_case(channel_id) {
        return Err(parse_error(WHAT, "다른 채널의 정보입니다"));
    }
    Ok(url_of(c.channel_image_url).map(|mut u| {
        if u.query().is_none() {
            u.query_pairs_mut().append_pair("type", CHANNEL_IMAGE_TYPE);
        }
        u
    }))
}

/// 영상 목록의 쪽들을 모은다.
#[derive(Default)]
pub struct VideoCollector {
    seen: HashSet<u64>,
    out: ChannelVideos,
    pages: u32,
}

impl VideoCollector {
    /// 한 쪽을 더한다. 다음 쪽을 불러야 하면 참이다.
    pub fn add(&mut self, page: VideoPage) -> bool {
        self.pages += 1;
        self.out.truncated |= page.skipped;
        let kept = page.videos.len();
        let before = self.seen.len();
        for v in page.videos {
            // 불러오는 사이 새 영상이 올라오면 앞 쪽의 항목이 밀려 다시 나온다
            if self.seen.insert(v.video_no) {
                self.out.videos.push(v);
            }
        }
        let more = page.received > 0 && page.total_pages.is_none_or(|t| self.pages < t);
        if !more {
            return false;
        }
        // 서버가 쪽 번호를 무시하고 같은 쪽을 되풀이하거나 상한에 닿았다
        if (kept > 0 && self.seen.len() == before) || self.pages >= MAX_VIDEO_PAGES {
            self.out.truncated = true;
            return false;
        }
        true
    }

    /// 게시일 내림차순(같으면 번호 내림차순, 날짜를 모르면 뒤)으로 정렬해 돌려준다.
    pub fn finish(mut self) -> ChannelVideos {
        self.out
            .videos
            .sort_by_key(|v| Reverse((v.published_ms, v.video_no)));
        self.out
    }
}

/// 클립 커서를 따라간 길. 이미 준 커서가 다시 오면 멈춘다(A → B → A처럼 돌아도 잡는다).
#[derive(Clone, Debug, Default)]
pub struct ClipPager {
    /// 받은 커서 → 그것을 준 쪽의 커서(첫 쪽은 `None`)
    issued: HashMap<String, Option<String>>,
}

impl ClipPager {
    /// `cursor`로 부른 쪽의 다음 커서를 적는다. 더 부를 수 없으면 `(None, true)`(끊김), 끝이면 `(None, false)`다.
    /// 같은 쪽을 다시 부른 것(재시도)은 되풀이로 보지 않는다.
    pub fn advance(
        &mut self,
        cursor: Option<&str>,
        next: Option<String>,
    ) -> (Option<String>, bool) {
        let Some(next) = next else {
            return (None, false);
        };
        let from = cursor.map(str::to_string);
        let repeated = cursor == Some(next.as_str())
            || self.issued.get(&next).is_some_and(|prev| *prev != from);
        // 첫 쪽까지 더해 상한만큼만 부르게 한다
        let full = !self.issued.contains_key(&next) && self.issued.len() + 1 >= MAX_CLIP_PAGES;
        if repeated || full {
            tracing::warn!(repeated, "클립 목록을 끝까지 부르지 못했다");
            return (None, true);
        }
        self.issued.insert(next.clone(), from);
        (Some(next), false)
    }

    /// 이 커서를 우리가 준 적이 있는가. 첫 쪽(`None`)은 늘 부를 수 있다.
    pub fn knows(&self, cursor: Option<&str>) -> bool {
        cursor.is_none_or(|c| self.issued.contains_key(c))
    }
}

impl Chzzk {
    /// 채널의 영상을 끝까지 모은다. 한 쪽이라도 실패하면 오류다(일부를 전체로 보이지 않는다).
    pub async fn list_channel_videos(&self, channel_id: &str) -> Result<ChannelVideos, Error> {
        let id = normalize_channel_id(channel_id).ok_or(Error::InvalidUrl)?;
        let mut c = VideoCollector::default();
        for page in 0.. {
            let mut url = api_url(
                &self.config().endpoints.chzzk_api,
                &["service", "v1", "channels", &id, "videos"],
            );
            url.query_pairs_mut()
                .append_pair("sortType", "LATEST")
                .append_pair("pagingType", "PAGE")
                .append_pair("page", &page.to_string())
                .append_pair("size", &PAGE_SIZE.to_string());
            if !c.add(parse_video_page(&self.fetch_public(url).await?, &id)?) {
                break;
            }
        }
        Ok(c.finish())
    }

    /// 채널의 클립을 한 쪽 받는다. `cursor`는 앞 쪽의 `next`다. 되풀이되는 커서는 `ClipPager`가 멈춘다.
    pub async fn list_channel_clips(
        &self,
        channel_id: &str,
        cursor: Option<&str>,
    ) -> Result<ClipPage, Error> {
        let id = normalize_channel_id(channel_id).ok_or(Error::InvalidUrl)?;
        let mut url = api_url(
            &self.config().endpoints.chzzk_api,
            &["service", "v1", "channels", &id, "clips"],
        );
        {
            let mut q = url.query_pairs_mut();
            q.append_pair("orderType", "RECENT")
                .append_pair("size", &PAGE_SIZE.to_string());
            if let Some(c) = cursor {
                q.append_pair("clipUID", c);
            }
        }
        parse_clip_page(&self.fetch_public(url).await?, &id)
    }

    /// 지금 방송 중인지 본다. 방송 중이 아니면 `None`이고 오류가 아니다.
    pub async fn channel_live_status(&self, channel_id: &str) -> Result<Option<LiveNow>, Error> {
        let id = normalize_channel_id(channel_id).ok_or(Error::InvalidUrl)?;
        let url = api_url(
            &self.config().endpoints.chzzk_api,
            &["service", "v3", "channels", &id, "live-detail"],
        );
        parse_live_status(&self.fetch_public(url).await?, &id)
    }

    /// 채널 프로필 사진의 주소(작은 크기). 사진이 없으면 `None`이다.
    pub async fn channel_image(&self, channel_id: &str) -> Result<Option<Url>, Error> {
        let id = normalize_channel_id(channel_id).ok_or(Error::InvalidUrl)?;
        let url = api_url(
            &self.config().endpoints.chzzk_api,
            &["service", "v1", "channels", &id],
        );
        parse_channel_image(&self.fetch_public(url).await?, &id)
    }

    /// 이 썸네일을 받아도 되는가(허용한 서버의 `https`).
    pub fn thumbnail_allowed(&self, url: &Url) -> bool {
        thumbnail_url_allowed(url, self.config().allow_loopback_http_images)
    }

    /// 썸네일을 받는다. 허용한 서버만이고(이동도 요청 전에 같은 조건으로 거른다), 쿠키는 늘 보내지 않으며,
    /// `MAX_THUMBNAIL_BYTES`를 넘거나 JPEG·PNG가 아니면 오류다. 전체 시간은 `image_timeout`, 재시도는 없다.
    pub async fn fetch_thumbnail(&self, url: &Url) -> Result<Thumbnail, Error> {
        const WHAT: &str = "thumbnail";
        if !self.thumbnail_allowed(url) {
            tracing::warn!(url = %http::redact_url(url), "허용하지 않은 서버의 썸네일은 받지 않는다");
            return Err(parse_error(WHAT, "허용하지 않은 주소입니다"));
        }
        let get = async {
            let resp = self
                .thumb_http()
                .get(url.clone())
                .headers(http::headers(RequestKind::Image, None, false))
                .send()
                .await
                .map_err(Error::network)?;
            if !resp.status().is_success() {
                return Err(Error::HttpStatus {
                    status: resp.status().as_u16(),
                    kind: RequestKind::Image,
                });
            }
            read_capped(resp, MAX_THUMBNAIL_BYTES).await
        };
        let bytes: Bytes = tokio::time::timeout(self.config().image_timeout, get)
            .await
            .map_err(|_| parse_error(WHAT, "받기 시간 초과"))??;
        Thumbnail::sniff(bytes.to_vec()).ok_or_else(|| parse_error(WHAT, "JPEG·PNG가 아닙니다"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testutil::fixture;

    const B2: &str = "000000000000000000000000000000b2";
    const C3: &str = "000000000000000000000000000000c3";
    const E5: &str = "000000000000000000000000000000e5";

    #[test]
    fn channel_image_is_small_and_optional() {
        let upper = B2.to_uppercase();
        let read =
            |f: &str, id| parse_channel_image(&fixture(&format!("testdata/channel/{f}")), id);
        let u = read("info.json", &upper).unwrap().unwrap();
        assert!(u.path().ends_with("/profile.png"));
        assert_eq!(u.query(), Some("type=f240_240_na"));
        assert_eq!(read("info_no_image.json", B2).unwrap(), None);
        assert_eq!(read("info_unknown.json", B2).unwrap(), None);
        assert!(read("info.json", C3).is_err());
        // 이미 쿼리가 있는 주소는 바꾸지 않는다
        let b = edit("testdata/channel/info.json", |c| {
            c["channelImageUrl"] = "https://img.example.invalid/p.png?a=1".into();
        });
        let u = parse_channel_image(&b, B2).unwrap().unwrap();
        assert_eq!(u.query(), Some("a=1"));
    }

    fn video(no: u64, ms: Option<u64>) -> ChannelVideo {
        ChannelVideo {
            video_no: no,
            title: String::new(),
            replay: true,
            published_ms: ms,
            publish_date: None,
            duration_secs: None,
            adult: false,
            thumbnail_url: None,
        }
    }

    fn page(nos: impl IntoIterator<Item = u64>, total_pages: Option<u32>) -> VideoPage {
        let videos: Vec<_> = nos.into_iter().map(|n| video(n, Some(n))).collect();
        VideoPage {
            received: videos.len(),
            videos,
            total_pages,
            skipped: false,
        }
    }

    fn edit(rel: &str, f: impl FnOnce(&mut Value)) -> Vec<u8> {
        let mut v: Value = serde_json::from_slice(&fixture(rel)).unwrap();
        f(&mut v["content"]);
        serde_json::to_vec(&v).unwrap()
    }

    #[test]
    fn video_page_drops_other_channels() {
        let p = parse_video_page(&fixture("testdata/channel/videos_page0.json"), B2).unwrap();
        assert_eq!((p.received, p.total_pages, p.skipped), (3, Some(2), false));
        let nos: Vec<u64> = p.videos.iter().map(|v| v.video_no).collect();
        assert_eq!(nos, [9000102, 9000103], "다른 채널(9000199)은 버린다");
        let v = &p.videos[0];
        assert_eq!(v.title, "가상 영상 9000102", "앞뒤 공백을 지운다");
        assert!(v.adult && v.replay && v.thumbnail_url.is_none());
        assert_eq!(v.publish_date.as_deref(), Some("2026-01-02 00:00:00"));
        assert_eq!(v.duration_secs, Some(3600.0));
        // 채널 ID의 대소문자는 가리지 않는다
        let upper = B2.to_uppercase();
        let p = parse_video_page(&fixture("testdata/channel/videos_page0.json"), &upper).unwrap();
        assert_eq!(p.videos.len(), 2);
        // Debug에 제목·썸네일 쿼리가 없다
        let mut v = p.videos[1].clone();
        v.thumbnail_url = Some(Url::parse("https://a-phinf.pstatic.net/x.jpg?sig=SECRET").unwrap());
        let s = format!("{v:?}");
        assert!(!s.contains("SECRET") && !s.contains("가상"), "{s}");
    }

    /// 읽지 못한 항목이 섞이면 끊긴 것으로, 전부면 오류로 본다('영상이 없음'으로 보이지 않게).
    #[test]
    fn unreadable_items_are_not_silent() {
        const F: &str = "testdata/channel/videos_page1.json";
        let one = edit(F, |c| {
            c["data"][0]["channel"] = Value::Null;
        });
        let p = parse_video_page(&one, B2).unwrap();
        assert_eq!((p.videos.len(), p.skipped), (1, true));
        let all = edit(F, |c| {
            for i in 0..2 {
                c["data"][i]["videoNo"] = Value::Null;
            }
        });
        assert!(matches!(
            parse_video_page(&all, B2),
            Err(Error::Parse { .. })
        ));
        // 모두 다른 채널의 것은 읽은 것이다(빈 목록)
        let p = parse_video_page(&fixture(F), E5).unwrap();
        assert!(p.videos.is_empty() && !p.skipped);
        // 없는 채널은 빈 목록으로 온다
        let p = parse_video_page(&fixture("testdata/channel/videos_empty.json"), B2).unwrap();
        assert_eq!((p.videos.len(), p.received), (0, 0));
        assert!(matches!(
            parse_video_page(br#"{"code":500,"message":"x"}"#, B2),
            Err(Error::Api { code: 500, .. })
        ));
    }

    #[test]
    fn videos_are_deduped_and_sorted() {
        let mut c = VideoCollector::default();
        for (i, more) in [(0, true), (1, false)] {
            let body = fixture(&format!("testdata/channel/videos_page{i}.json"));
            assert_eq!(c.add(parse_video_page(&body, B2).unwrap()), more, "{i}");
        }
        let got = c.finish();
        let nos: Vec<u64> = got.videos.iter().map(|v| v.video_no).collect();
        assert_eq!(nos, [9000103, 9000102, 9000101]);
        assert!(!got.truncated);
        assert!(!got.videos[2].replay, "올린 영상");

        // 날짜를 모르면 뒤, 같은 날짜면 번호가 큰 것이 앞
        let mut c = VideoCollector::default();
        let mut p = page([], None);
        p.videos = vec![video(1, None), video(2, Some(5)), video(3, Some(5))];
        p.received = 3;
        c.add(p);
        let nos: Vec<u64> = c.finish().videos.iter().map(|v| v.video_no).collect();
        assert_eq!(nos, [3, 2, 1]);
    }

    /// 상한과 되풀이되는 쪽에서 멈추고 끊겼다고 알린다. 딱 상한만큼인 채널은 끊긴 것이 아니다.
    #[test]
    fn video_paging_stops() {
        let run = |total: Option<u32>| {
            let mut c = VideoCollector::default();
            let mut n = 0u32;
            while c.add(page([u64::from(n)], total)) {
                n += 1;
                assert!(n < 1000, "멈추지 않는다");
            }
            (n + 1, c.finish().truncated)
        };
        assert_eq!(run(Some(MAX_VIDEO_PAGES)), (MAX_VIDEO_PAGES, false));
        assert_eq!(run(Some(MAX_VIDEO_PAGES + 1)), (MAX_VIDEO_PAGES, true));
        assert_eq!(run(None), (MAX_VIDEO_PAGES, true));

        let mut c = VideoCollector::default();
        assert!(c.add(page([1, 2], Some(9))));
        assert!(!c.add(page([1, 2], Some(9))), "같은 쪽이 되풀이된다");
        assert!(c.finish().truncated);

        // 전체 쪽 수를 모르면 빈 쪽이 끝이다. 한 쪽이 모두 다른 채널이어도 계속 부른다
        let mut c = VideoCollector::default();
        assert!(c.add(page([1], None)));
        let mut other = page([], None);
        other.received = 50;
        assert!(c.add(other));
        assert!(!c.add(page([], None)));
        assert!(!c.finish().truncated);
    }

    #[test]
    fn clip_page_rules() {
        let p = parse_clip_page(&fixture("testdata/channel/clips_page0.json"), C3).unwrap();
        let ids: Vec<&str> = p.clips.iter().map(|c| c.clip_id.as_str()).collect();
        assert_eq!(ids, ["ListClip03", "ListClip02"]);
        assert_eq!(p.clips[0].title, "가상 클립 ListClip03");
        assert_eq!(p.next.as_deref(), Some("ListClip02"));
        let p = parse_clip_page(&fixture("testdata/channel/clips_page1.json"), C3).unwrap();
        assert_eq!((p.clips.len(), p.next), (1, None));
        // 빈 목록은 `page`가 null이다
        let p = parse_clip_page(&fixture("testdata/channel/clips_empty.json"), C3).unwrap();
        assert_eq!((p.clips.len(), p.next, p.skipped), (0, None, false));
        // 주소에 들어갈 ID라 모양이 다르면 읽지 않는다. 소유 채널을 모르는 것도 같다
        for (key, bad) in [
            ("clipUID", Value::from("../x")),
            ("ownerChannelId", Value::Null),
        ] {
            let b = edit("testdata/channel/clips_page1.json", |c| {
                c["data"][0][key] = bad;
            });
            assert!(parse_clip_page(&b, C3).is_err(), "{key}");
        }
    }

    /// 되풀이되는 커서에서 멈춘다: 바로 되풀이, 돌아서 되풀이, 상한. 같은 쪽 재시도는 되풀이가 아니다.
    #[test]
    fn clip_cursor_cycles_stop() {
        let s = |v: &str| Some(v.to_string());
        let mut p = ClipPager::default();
        assert!(p.knows(None) && !p.knows(Some("A")));
        assert_eq!(p.advance(None, s("A")), (s("A"), false));
        assert_eq!(p.advance(None, s("A")), (s("A"), false), "재시도");
        assert_eq!(p.advance(Some("A"), s("A")), (None, true), "바로 되풀이");
        assert_eq!(p.advance(Some("A"), s("B")), (s("B"), false));
        assert_eq!(p.advance(Some("B"), s("A")), (None, true), "돌아서 되풀이");
        assert_eq!(p.advance(Some("B"), None), (None, false), "끝");
        assert!(p.knows(Some("B")));

        let mut p = ClipPager::default();
        let (mut cur, mut calls, mut cut) = (None, 0, false);
        loop {
            calls += 1;
            let (next, c) = p.advance(cur.as_deref(), Some(format!("c{calls}")));
            cut |= c;
            cur = next;
            if cur.is_none() {
                break;
            }
        }
        assert_eq!((calls, cut), (MAX_CLIP_PAGES, true));
    }

    #[test]
    fn live_status_rules() {
        let live = |f: &str| parse_live_status(&fixture(&format!("testdata/live/{f}.json")), E5);
        let l = live("live_detail").unwrap().unwrap();
        assert_eq!((l.live_id, l.title.as_str()), (9000003, "테스트 생방송"));
        assert_eq!(l.open_date.as_deref(), Some("2026-01-02 12:00:00"));
        assert_eq!(
            l.image_url.unwrap().as_str(),
            "https://img.example.invalid/live/480.jpg"
        );
        assert_eq!(live("live_detail_closed").unwrap(), None);
        // 재생 정보가 막힌 성인 방송도 방송 중이다
        assert!(live("live_detail_adult_blocked").unwrap().unwrap().adult);
        assert_eq!(
            parse_live_status(br#"{"code":200,"content":null}"#, E5).unwrap(),
            None
        );
        assert!(parse_live_status(br#"{"code":500,"content":null}"#, E5).is_err());
        // 다른 채널의 응답은 쓰지 않는다
        assert!(parse_live_status(&fixture("testdata/live/live_detail.json"), B2).is_err());
    }

    /// 그림 주소의 쿼리는 서명일 수 있다. 로그에 찍혀도 쿼리와 제목이 나오지 않는다.
    #[test]
    fn debug_hides_signatures_and_titles() {
        let signed = Some(Url::parse("https://img.example.invalid/a.jpg?token=SIGNED").unwrap());
        let mut v = video(1, None);
        v.title = "비밀 제목".into();
        v.thumbnail_url = signed.clone();
        let clip = ChannelClip {
            clip_id: "Ab1".into(),
            title: v.title.clone(),
            created_date: None,
            duration_secs: None,
            adult: false,
            thumbnail_url: signed.clone(),
        };
        let live = LiveNow {
            live_id: 7,
            title: v.title.clone(),
            open_date: None,
            adult: false,
            image_url: signed,
        };
        let thumb = Thumbnail {
            data: b"SIGNED".to_vec(),
            mime: "image/png",
        };
        let raw = format!("{:?}", thumb.data);
        for s in [
            format!("{v:?}"),
            format!("{clip:?}"),
            format!("{live:?}"),
            format!("{thumb:?}"),
        ] {
            for secret in ["SIGNED", "비밀 제목", &raw] {
                assert!(!s.contains(secret), "{s}");
            }
        }
        assert!(format!("{clip:?}").contains("img.example.invalid"));
        // 가리는 것만큼 남기는 것도 정해 둔다: 무엇의 로그인지 알 수 있어야 한다
        let s = format!("{v:?}");
        assert!(
            s.contains("video_no: 1") && s.contains("img.example.invalid"),
            "{s}"
        );
        let s = format!("{live:?}");
        assert!(
            s.contains("live_id: 7") && s.contains("img.example.invalid"),
            "{s}"
        );
        assert_eq!(
            format!("{thumb:?}"),
            r#"Thumbnail { mime: "image/png", bytes: 6 }"#
        );
    }

    /// 음수와 수가 아닌 길이는 모르는 길이다. 0초는 아는 길이다.
    #[test]
    fn duration_keeps_only_real_lengths() {
        for bad in [-1.0, f64::NAN, f64::INFINITY, f64::NEG_INFINITY] {
            assert_eq!(duration(Some(bad)), None, "{bad}");
        }
        assert_eq!(duration(Some(0.0)), Some(0.0));
        assert_eq!(duration(Some(1.5)), Some(1.5));
        assert_eq!(duration(None), None);
    }

    /// 읽지 못한 항목이 있던 쪽이 하나라도 있으면 전체가 끊긴 것이다. 뒤 쪽이 멀쩡해도 지워지지 않는다.
    #[test]
    fn a_skipped_item_marks_the_whole_list_truncated() {
        for bad in 0..2 {
            let mut c = VideoCollector::default();
            for i in 0..2 {
                let mut p = page([i], Some(2));
                p.skipped = i == bad;
                c.add(p);
            }
            let got = c.finish();
            assert_eq!((got.videos.len(), got.truncated), (2, true), "{bad}");
        }
    }

    /// 응답의 모양이 바뀌면 빈 목록이나 '방송 안 함'으로 보이지 않고 오류다.
    #[test]
    fn a_changed_shape_is_an_error_not_an_empty_list() {
        let body = |content: &str| format!(r#"{{"code":200,"content":{content}}}"#).into_bytes();
        let odd = body(r#"{"data":"x"}"#);
        assert!(matches!(
            parse_video_page(&odd, B2),
            Err(Error::Parse { .. })
        ));
        assert!(matches!(
            parse_clip_page(&odd, C3),
            Err(Error::Parse { .. })
        ));
        for odd in [
            r#"{"status":1}"#.to_string(),
            format!(r#"{{"status":"OPEN","channel":{{"channelId":"{E5}"}}}}"#),
        ] {
            let got = parse_live_status(&body(&odd), E5);
            assert!(matches!(got, Err(Error::Parse { .. })), "{odd}");
        }
    }

    #[test]
    fn thumbnail_hosts() {
        let ok = |s: &str, loopback| thumbnail_url_allowed(&Url::parse(s).unwrap(), loopback);
        for good in [
            "https://livecloud-thumb.akamaized.net/a/480.jpg",
            "https://video-phinf.pstatic.net/a.jpg?type=x",
            "https://nng-phinf.pstatic.net/a.png",
        ] {
            assert!(ok(good, false), "{good}");
        }
        for bad in [
            "http://video-phinf.pstatic.net/a.jpg",
            "https://video-phinf.pstatic.net:8443/a.jpg",
            "https://user@video-phinf.pstatic.net/a.jpg",
            "https://video-phinf.pstatic.net/{type}.jpg",
            "https://pstatic.net/a.jpg",
            "https://-phinf.pstatic.net/a.jpg",
            "https://evil.video-phinf.pstatic.net/a.jpg",
            "https://evilpstatic.net/a.jpg",
            "https://video-phinf.pstatic.net.example.invalid/a.jpg",
            "https://other.akamaized.net/a.jpg",
            "https://127.0.0.1/a.jpg",
            "https://localhost/a.jpg",
            "file:///C:/a.jpg",
            "http://127.0.0.1/a.jpg",
        ] {
            assert!(!ok(bad, false), "{bad}");
        }
        assert!(ok("http://127.0.0.1:80/a.jpg", true));
        assert!(!ok("http://localhost/a.jpg", true));
        assert!(!ok("https://img.example.invalid/a.jpg", true));
    }
}

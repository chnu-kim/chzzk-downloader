//! 채널 목록 command의 본체(docs/design/features/channel-library.md §5.4, app.md 구현 중 변경 983).
//!
//! - **볼 수 있는 채널은 셸이 정한다**: 로그인한 채널과 맡은 채널뿐이고 관리자도 예외가 없다(§1.2). 화면이 보낸 채널은
//!   요청 전과 응답 뒤에 두 번 견준다(받는 사이 로그아웃·계정 전환).
//! - **마지막 목록을 저장한다**: 못 불러오면 저장해 둔 것과 언제 것인지, 왜 못 불러왔는지를 함께 준다. 다시 받을 수 있는 값이라
//!   캐시 폴더에 두고, 깨졌거나 다른 형식 버전이면 없는 것으로 본다.
//! - 응답마다 `channelId`를 담아 화면이 채널을 바꾼 뒤 늦게 온 응답을 버리게 한다. 같은 채널의 늦은 응답은 새 목록을
//!   덮어쓰지 않는다.

mod link;

use std::collections::{HashMap, HashSet};
use std::fmt;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

use chzzk_core::channel::normalize_channel_id;
use chzzk_core::fsutil::atomic_write;
use chzzk_core::http::RequestKind;
use chzzk_core::{ChannelClip, ChannelVideo, Chzzk, ClipPager, Error, is_own_channel};
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use url::Url;

use crate::dto::{
    ChannelClipDto, ChannelClipsDto, ChannelLiveDto, ChannelLiveStatusDto, ChannelVideoDto,
    ChannelVideosDto,
};
use crate::error::AppError;
use crate::jobs::now_secs;
use crate::manager::ClientFn;
use crate::ownership::OwnershipGate;
use crate::thumbs::{ThumbKey, ThumbService};

/// 저장한 목록의 형식 버전. 다르면 버리고 다시 받는다.
const LIST_VERSION: u32 = 1;
/// 저장하는 클립 수. 클립은 내려가며 불러와 끝없이 늘 수 있어 최근 것만 둔다 **[잠정]**
const MAX_SAVED_CLIPS: usize = 500;
/// 저장해 두는 목록 파일 수(채널마다 둘). 넘으면 오래된 것부터 지운다 **[잠정]**
const MAX_LIST_FILES: usize = 100;
/// 치지직이 "요청이 너무 많다"(429)고 답한 뒤 목록을 부르지 않는 동안(app.md 구현 중 변경 1006) **[잠정]**
const HOLD: Duration = Duration::from_secs(30);

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
enum ListKind {
    Videos,
    Clips,
}

impl ListKind {
    fn file(self, channel: &str) -> String {
        match self {
            ListKind::Videos => format!("{channel}.videos.json"),
            ListKind::Clips => format!("{channel}.clips.json"),
        }
    }
}

/// 디스크의 목록 하나. 썸네일 주소의 쿼리는 서명일 수 있어 `Debug`를 만들지 않는다.
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Saved<T> {
    v: u32,
    fetched_at: u64,
    truncated: bool,
    items: Vec<T>,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SavedVideo {
    video_no: u64,
    title: String,
    replay: bool,
    published_ms: Option<u64>,
    publish_date: Option<String>,
    duration_secs: Option<f64>,
    adult: bool,
    thumbnail: Option<String>,
}

impl From<ChannelVideo> for SavedVideo {
    fn from(v: ChannelVideo) -> Self {
        SavedVideo {
            video_no: v.video_no,
            title: v.title,
            replay: v.replay,
            published_ms: v.published_ms,
            publish_date: v.publish_date,
            duration_secs: v.duration_secs,
            adult: v.adult,
            thumbnail: v.thumbnail_url.map(String::from),
        }
    }
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SavedClip {
    clip_id: String,
    title: String,
    created_date: Option<String>,
    duration_secs: Option<f64>,
    adult: bool,
    thumbnail: Option<String>,
}

impl From<ChannelClip> for SavedClip {
    fn from(c: ChannelClip) -> Self {
        SavedClip {
            clip_id: c.clip_id,
            title: c.title,
            created_date: c.created_date,
            duration_secs: c.duration_secs,
            adult: c.adult,
            thumbnail: c.thumbnail_url.map(String::from),
        }
    }
}

/// 한 채널의 클립을 내려가며 불러온 상태. 첫 쪽을 다시 부르면 새로 시작한다.
#[derive(Default)]
struct ClipRun {
    /// 첫 쪽을 부른 차례
    started: u64,
    pager: ClipPager,
    items: Vec<SavedClip>,
    skipped: bool,
}

struct Inner {
    client: ClientFn<Chzzk>,
    gate: Arc<OwnershipGate>,
    thumbs: ThumbService,
    dir: PathBuf,
    /// 요청 차례. 늦게 온 앞 응답이 새 목록을 덮지 않게 견준다
    turn: AtomicU64,
    /// 이때까지 치지직에 목록을 묻지 않는다
    held_until: Mutex<Option<Instant>>,
    clips: Mutex<HashMap<String, ClipRun>>,
    /// 목록마다 마지막으로 저장한 차례
    saved: Mutex<HashMap<(String, ListKind), u64>>,
    /// 잇기에서 물어본 것([`link`])
    lookups: tokio::sync::Mutex<link::Lookups>,
}

/// 채널 목록 서비스. 복제하면 같은 것을 가리킨다.
#[derive(Clone)]
pub struct ChannelService {
    inner: Arc<Inner>,
}

impl fmt::Debug for ChannelService {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("ChannelService").finish_non_exhaustive()
    }
}

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(PoisonError::into_inner)
}

impl ChannelService {
    /// `dir`은 목록을 저장할 폴더(비워도 된다). 처음 쓸 때 만든다.
    pub fn new(
        client: ClientFn<Chzzk>,
        gate: Arc<OwnershipGate>,
        thumbs: ThumbService,
        dir: PathBuf,
    ) -> Self {
        ChannelService {
            inner: Arc::new(Inner {
                client,
                gate,
                thumbs,
                dir,
                turn: AtomicU64::new(0),
                held_until: Mutex::default(),
                clips: Mutex::default(),
                saved: Mutex::default(),
                lookups: tokio::sync::Mutex::default(),
            }),
        }
    }

    /// 이 채널의 목록을 볼 수 있으면 소문자로 바꾼 ID. 본인도 맡은 채널도 아니면 거부한다. **관리자도 예외가 없다**(§1.2).
    /// 로그인을 쓰지 않는 빌드는 볼 채널을 정할 수 없어 거부한다.
    fn admit(&self, channel_id: &str) -> Result<String, AppError> {
        let id = normalize_channel_id(channel_id)
            .ok_or_else(|| AppError::invalid_input("채널 ID 모양이 아닙니다"))?;
        let me = self
            .inner
            .gate
            .signer()
            .ok_or_else(AppError::not_logged_in)?;
        if is_own_channel(Some(&id), &me.channel_id) == Some(true) || me.delegates(&id) {
            Ok(id)
        } else {
            Err(AppError::not_own_content())
        }
    }

    /// 치지직에 묻는다. 앞서 429를 받았으면 [`HOLD`]가 지날 때까지 묻지 않고 같은 오류를 준다.
    async fn ask<T>(&self, call: impl Future<Output = Result<T, Error>>) -> Result<T, Error> {
        if lock(&self.inner.held_until).is_some_and(|t| Instant::now() < t) {
            return Err(Error::HttpStatus {
                status: 429,
                kind: RequestKind::Api,
            });
        }
        let got = call.await;
        if matches!(got, Err(Error::HttpStatus { status: 429, .. })) {
            *lock(&self.inner.held_until) = Some(Instant::now() + HOLD);
        }
        got
    }

    fn turn(&self) -> u64 {
        self.inner.turn.fetch_add(1, Ordering::SeqCst) + 1
    }

    /// `list_channel_videos`: 채널의 영상 전부. 못 불러오면 저장해 둔 목록에 그 오류를 붙여 준다.
    pub async fn videos(&self, channel_id: &str) -> Result<ChannelVideosDto, AppError> {
        let id = self.admit(channel_id)?;
        let turn = self.turn();
        let client = (self.inner.client)();
        let got = self.ask(client.list_channel_videos(&id)).await;
        self.admit(&id)?;
        let (list, error) = match got {
            Ok(l) => {
                let s = Saved {
                    v: LIST_VERSION,
                    fetched_at: now_secs(),
                    truncated: l.truncated,
                    items: l.videos.into_iter().map(SavedVideo::from).collect(),
                };
                self.save(&id, ListKind::Videos, turn, s.clone()).await;
                (s, None)
            }
            Err(e) => {
                let e = AppError::from(&e);
                match self.load::<SavedVideo>(&id, ListKind::Videos).await {
                    Some(s) => (s, Some(e)),
                    None => return Err(e),
                }
            }
        };
        self.admit(&id)?;
        Ok(ChannelVideosDto {
            channel_id: id,
            videos: list.items.iter().map(|v| self.video_dto(v)).collect(),
            truncated: list.truncated,
            fetched_at: list.fetched_at,
            error,
        })
    }

    /// `list_channel_clips`: 클립 한 쪽. `cursor`는 앞 응답의 `nextCursor`이고 우리가 준 적이 없으면 거부한다.
    /// 첫 쪽을 못 불러오면 저장해 둔 목록에 그 오류를 붙여 준다(더 불러올 수는 없다).
    pub async fn clips(
        &self,
        channel_id: &str,
        cursor: Option<&str>,
    ) -> Result<ChannelClipsDto, AppError> {
        let id = self.admit(channel_id)?;
        let turn = self.turn();
        // 이 쪽이 이어지는 묶음의 차례. 첫 쪽이면 새 묶음이다
        let started = match cursor {
            None => turn,
            Some(_) => lock(&self.inner.clips)
                .get(&id)
                .filter(|r| r.pager.knows(cursor))
                .map(|r| r.started)
                .ok_or_else(|| AppError::invalid_input("모르는 클립 목록 위치입니다"))?,
        };
        let client = (self.inner.client)();
        let got = self.ask(client.list_channel_clips(&id, cursor)).await;
        self.admit(&id)?;
        let page = match got {
            Ok(p) => p,
            Err(e) => {
                let e = AppError::from(&e);
                let saved = match cursor {
                    None => self.load::<SavedClip>(&id, ListKind::Clips).await,
                    Some(_) => None,
                };
                self.admit(&id)?;
                return match saved {
                    Some(s) => Ok(ChannelClipsDto {
                        channel_id: id,
                        clips: s.items.iter().map(|c| self.clip_dto(c)).collect(),
                        next_cursor: None,
                        truncated: s.truncated,
                        fetched_at: s.fetched_at,
                        error: Some(e),
                    }),
                    None => Err(e),
                };
            }
        };
        let clips: Vec<SavedClip> = page.clips.into_iter().map(SavedClip::from).collect();
        let now = now_secs();
        let (next, truncated, save) = {
            let mut runs = lock(&self.inner.clips);
            let run = runs.entry(id.clone()).or_default();
            if cursor.is_none() && run.started < started {
                *run = ClipRun {
                    started,
                    ..ClipRun::default()
                };
            }
            if run.started == started {
                run.skipped |= page.skipped;
                let (next, cut) = run.pager.advance(cursor, page.next);
                let mut seen: HashSet<String> =
                    run.items.iter().map(|c| c.clip_id.clone()).collect();
                let mut dropped = false;
                for c in &clips {
                    if seen.contains(&c.clip_id) {
                        continue;
                    }
                    if run.items.len() >= MAX_SAVED_CLIPS {
                        dropped = true;
                        break;
                    }
                    seen.insert(c.clip_id.clone());
                    run.items.push(c.clone());
                }
                let truncated = cut || run.skipped;
                let save = Saved {
                    v: LIST_VERSION,
                    fetched_at: now,
                    truncated: truncated || dropped || next.is_some(),
                    items: run.items.clone(),
                };
                (next, truncated, Some(save))
            } else {
                // 그 사이 첫 쪽부터 다시 불렀다. 이 응답은 옛 묶음의 것이라 이어 붙이지도 저장하지도 않는다
                (None, true, None)
            }
        };
        if let Some(s) = save {
            self.save(&id, ListKind::Clips, turn, s).await;
        }
        Ok(ChannelClipsDto {
            channel_id: id,
            clips: clips.iter().map(|c| self.clip_dto(c)).collect(),
            next_cursor: next,
            truncated,
            fetched_at: now,
            error: None,
        })
    }

    /// `channel_live_status`: 지금 방송 중인지. 옛 상태는 뜻이 없어 저장하지 않는다.
    pub async fn live_status(&self, channel_id: &str) -> Result<ChannelLiveStatusDto, AppError> {
        let id = self.admit(channel_id)?;
        let client = (self.inner.client)();
        let got = self.ask(client.channel_live_status(&id)).await;
        self.admit(&id)?;
        let live = got.map_err(|e| AppError::from(&e))?;
        Ok(ChannelLiveStatusDto {
            channel_id: id,
            live: live.map(|l| ChannelLiveDto {
                thumbnail: self.inner.thumbs.learn_live(&l, now_secs()),
                live_id: l.live_id,
                title: l.title,
                open_date: l.open_date,
                adult: l.adult,
            }),
        })
    }

    /// 로그아웃·세션 만료: 불러오던 클립 위치를 잊는다.
    pub fn on_signed_out(&self) {
        lock(&self.inner.clips).clear();
    }

    /// 저장 파일은 사용자가 고칠 수 있으므로 저장해 둔 그림 주소도 `learn`이 허용한 서버인지 다시 본다.
    fn address(&self, key: ThumbKey, url: Option<&str>) -> Option<String> {
        let url = url.and_then(|u| Url::parse(u).ok());
        self.inner.thumbs.learn(key, url.as_ref())
    }

    fn video_dto(&self, v: &SavedVideo) -> ChannelVideoDto {
        let key = ThumbKey::Video(v.video_no);
        ChannelVideoDto {
            video_no: v.video_no,
            title: v.title.clone(),
            replay: v.replay,
            published_ms: v.published_ms,
            publish_date: v.publish_date.clone(),
            duration_secs: v.duration_secs,
            adult: v.adult,
            thumbnail: self.address(key, v.thumbnail.as_deref()),
        }
    }

    fn clip_dto(&self, c: &SavedClip) -> ChannelClipDto {
        let key = ThumbKey::Clip(c.clip_id.clone());
        ChannelClipDto {
            clip_id: c.clip_id.clone(),
            title: c.title.clone(),
            created_date: c.created_date.clone(),
            duration_secs: c.duration_secs,
            adult: c.adult,
            thumbnail: self.address(key, c.thumbnail.as_deref()),
        }
    }

    /// 목록을 저장한다. 더 늦은 요청이 이미 저장했으면 버린다. 실패는 로그만 남긴다.
    async fn save<T: Serialize + Send + 'static>(
        &self,
        channel: &str,
        kind: ListKind,
        turn: u64,
        list: Saved<T>,
    ) {
        let (i, channel) = (self.inner.clone(), channel.to_string());
        let done = tokio::task::spawn_blocking(move || {
            // 쓰는 동안 쥐어 같은 파일의 쓰기 순서를 지킨다
            let mut saved = lock(&i.saved);
            let last = saved.entry((channel.clone(), kind)).or_default();
            if *last > turn {
                return Ok(());
            }
            *last = turn;
            let bytes = serde_json::to_vec(&list).map_err(|e| e.to_string())?;
            std::fs::create_dir_all(&i.dir).map_err(|e| e.to_string())?;
            atomic_write(&i.dir.join(kind.file(&channel)), &bytes).map_err(|e| e.to_string())?;
            prune(&i.dir, MAX_LIST_FILES);
            Ok::<_, String>(())
        })
        .await;
        match done {
            Ok(Ok(())) => {}
            Ok(Err(e)) => tracing::warn!(error = %e, "채널 목록을 저장하지 못했다"),
            Err(_) => tracing::warn!("채널 목록 저장이 멈췄다"),
        }
    }

    async fn load<T: DeserializeOwned + Send + 'static>(
        &self,
        channel: &str,
        kind: ListKind,
    ) -> Option<Saved<T>> {
        let path = self.inner.dir.join(kind.file(channel));
        tokio::task::spawn_blocking(move || {
            let list: Saved<T> = serde_json::from_slice(&std::fs::read(path).ok()?).ok()?;
            (list.v == LIST_VERSION).then_some(list)
        })
        .await
        .ok()?
    }
}

/// 파일을 최근 `keep`개만 남긴다.
fn prune(dir: &Path, keep: usize) {
    let Ok(rd) = std::fs::read_dir(dir) else {
        return;
    };
    let mut files: Vec<_> = rd
        .flatten()
        .filter_map(|e| {
            let m = std::fs::symlink_metadata(e.path()).ok()?;
            m.is_file().then(|| (m.modified().ok(), e.path()))
        })
        .collect();
    if files.len() <= keep {
        return;
    }
    files.sort();
    for (_, p) in &files[..files.len() - keep] {
        let _ = std::fs::remove_file(p);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn prune_keeps_the_newest() {
        let dir = tempfile::tempdir().unwrap();
        for i in 0..4u64 {
            let p = dir.path().join(format!("{i}.json"));
            std::fs::write(&p, "{}").unwrap();
            let at = std::time::SystemTime::now() - std::time::Duration::from_secs(100 - i);
            std::fs::File::options()
                .write(true)
                .open(&p)
                .unwrap()
                .set_modified(at)
                .unwrap();
        }
        prune(dir.path(), 2);
        let left: Vec<bool> = (0..4)
            .map(|i| dir.path().join(format!("{i}.json")).exists())
            .collect();
        assert_eq!(left, [false, false, true, true]);
    }
}

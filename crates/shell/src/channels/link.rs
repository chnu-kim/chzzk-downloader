//! 번호가 바뀐 영상과 녹화를 채널의 영상에 잇는다(app.md 구현 중 변경 987).
//!
//! - 저장해 둔 목록을 읽는다. 끝까지 받은 목록이 아니면 아무것도 하지 않는다: 목록에 없다는 것이 영상이 없다는 뜻이 아니다.
//! - 방송 시작 시각은 목록에 없어 후보마다 영상 정보를 한 번 묻는다. **기간 안의 후보를 모두 알 때만** 잇는다: 시작 시각이
//!   같은 영상이 둘일 수 있다.
//! - 카드 조회의 길(`SettingsService`·`OwnershipGate`·썸네일)을 지나지 않는다. 보던 카드의 정보를 밀어내지 않게.

use std::collections::{HashMap, HashSet};

use chzzk_core::{ContentRef, Error, is_own_channel};
use time::OffsetDateTime;
use time::format_description::well_known::Rfc3339;

use super::{ChannelService, ListKind, SavedVideo};
use crate::error::AppError;
use crate::library::{Health, Library, LibraryRecord};

/// 한 번에 묻는 영상 수.
const MAX_LOOKUPS: usize = 20;
const HOUR: i64 = 3600;
const DAY: i64 = 24 * HOUR;

/// 앱이 켜진 동안 기억하는 것.
#[derive(Default)]
pub(super) struct Lookups {
    /// 영상 번호 → 방송 시작 시각(unix 초). 방송이 아닌 영상은 `None`
    starts: HashMap<u64, Option<i64>>,
    /// 영상 번호 → 묻지 못한 횟수. 많이 실패한 것을 뒤로 미뤄 다른 번호가 밀리지 않게 한다
    failed: HashMap<u64, u32>,
}

/// 이을 기록 하나.
struct Target {
    record: u64,
    start: i64,
    /// 받은 영상이면 그 길이. 녹화는 방송의 일부일 수 있어 견주지 않는다
    duration: Option<f64>,
    candidates: Vec<u64>,
}

impl ChannelService {
    /// `link_channel_library`: 번호가 바뀐 영상과 녹화를 이 채널의 영상에 잇고 새로 이은 수를 준다. 기록을 고칠 수 없거나
    /// 끝까지 받은 목록이 없으면 0이다. 다 묻지 못한 것은 다음 부름이 이어서 한다.
    pub async fn link_library(&self, library: &Library, channel_id: &str) -> Result<u32, AppError> {
        let id = self.admit(channel_id)?;
        if library.health() != Health::Ok {
            return Ok(0);
        }
        let Some(list) = self.load::<SavedVideo>(&id, ListKind::Videos).await else {
            return Ok(0);
        };
        if list.truncated {
            return Ok(0);
        }
        self.admit(&id)?;
        let videos: HashMap<u64, &SavedVideo> =
            list.items.iter().map(|v| (v.video_no, v)).collect();
        // 폴더에서 찾은 파일은 채널을 모른다. 이 채널의 목록에 있으면 이 채널의 것이다
        library.revise(|r| {
            let listed =
                matches!(r.content, ContentRef::Video { video_no } if videos.contains_key(&video_no));
            (listed && r.channel_id.is_none()).then(|| LibraryRecord {
                channel_id: Some(id.clone()),
                ..r.clone()
            })
        });

        let targets: Vec<Target> = library
            .records()
            .iter()
            .filter_map(|r| target(r, &id, &videos))
            .filter(|t| !t.candidates.is_empty())
            .collect();
        // 겹쳐 불려도 같은 영상을 두 번 묻지 않는다
        let mut known = self.inner.lookups.lock().await;
        let known = &mut *known;
        self.look_up(&id, &targets, known).await?;

        let links: HashMap<u64, u64> = targets
            .iter()
            .filter_map(|t| Some((t.record, matched(t, &known.starts, &videos)?)))
            .collect();
        self.admit(&id)?;
        Ok(library.revise(|r| {
            let video = *links.get(&r.id)?;
            r.linked_video.is_none().then(|| LibraryRecord {
                linked_video: Some(video),
                ..r.clone()
            })
        }))
    }

    /// 아직 모르는 후보의 방송 시작 시각을 [`MAX_LOOKUPS`]개까지 묻는다.
    async fn look_up(
        &self,
        id: &str,
        targets: &[Target],
        known: &mut Lookups,
    ) -> Result<(), AppError> {
        let mut seen = HashSet::new();
        let mut ask: Vec<u64> = targets
            .iter()
            .flat_map(|t| &t.candidates)
            .copied()
            .filter(|no| !known.starts.contains_key(no) && seen.insert(*no))
            .collect();
        ask.sort_by_key(|no| known.failed.get(no).copied().unwrap_or(0));
        ask.truncate(MAX_LOOKUPS);
        let client = (self.inner.client)();
        for no in ask {
            self.admit(id)?;
            match client.video_meta(no).await {
                Ok(m) => {
                    known.failed.remove(&no);
                    let start = m.live_open_date.as_deref().and_then(kst_secs);
                    known.starts.insert(no, start);
                }
                Err(e) => {
                    tracing::info!(kind = ?e.kind(), "영상의 방송 시작 시각을 묻지 못했다");
                    *known.failed.entry(no).or_default() += 1;
                    if matches!(e, Error::Network(_)) {
                        break;
                    }
                }
            }
        }
        Ok(())
    }
}

/// 이을 수 있는 기록이면 견줄 값과 후보. 후보는 올라온 때가 맞거나 언제 올라왔는지 모르는 영상이다.
fn target(r: &LibraryRecord, channel: &str, videos: &HashMap<u64, &SavedVideo>) -> Option<Target> {
    let ours = |c: Option<&str>| is_own_channel(c, channel) == Some(true);
    if r.linked_video.is_some() {
        return None;
    }
    let start = r.broadcast_at.as_deref().and_then(kst_secs)?;
    let (from, to, duration) = match &r.content {
        ContentRef::Video { video_no }
            if !videos.contains_key(video_no) && ours(r.channel_id.as_deref()) =>
        {
            let at = r.published_at.as_deref().and_then(kst_secs)?;
            (at - 3 * DAY, at + 3 * DAY, Some(r.duration_secs?))
        }
        ContentRef::Live { channel_id } if ours(Some(channel_id)) => {
            (start - HOUR, start + 3 * DAY, None)
        }
        _ => return None,
    };
    let mut candidates: Vec<u64> = videos
        .values()
        .filter(|v| published(v).is_none_or(|p| (from..=to).contains(&p)))
        .map(|v| v.video_no)
        .collect();
    candidates.sort_unstable();
    Some(Target {
        record: r.id,
        start,
        duration,
        candidates,
    })
}

/// 후보를 모두 알고, 시작 시각이 같은 것이 하나이고, 길이도 맞으면 그 영상.
fn matched(
    t: &Target,
    starts: &HashMap<u64, Option<i64>>,
    videos: &HashMap<u64, &SavedVideo>,
) -> Option<u64> {
    let mut same = None;
    for no in &t.candidates {
        if *starts.get(no)? == Some(t.start) && same.replace(*no).is_some() {
            return None;
        }
    }
    let same = same?;
    if let Some(mine) = t.duration {
        let theirs = videos.get(&same)?.duration_secs?;
        if (mine - theirs).abs() > (mine * 0.05).max(60.0) {
            return None;
        }
    }
    Some(same)
}

fn published(v: &SavedVideo) -> Option<i64> {
    match v.published_ms {
        Some(ms) if ms > 0 => i64::try_from(ms / 1000).ok(),
        _ => v.publish_date.as_deref().and_then(kst_secs),
    }
}

/// `YYYY-MM-DD HH:MM:SS`(KST)를 unix 초로. 날짜만 있거나 초가 없으면 `None`이다: 같은 방송인지 견줄 수 없다.
fn kst_secs(s: &str) -> Option<i64> {
    let (date, time) = s.trim().split_once(' ')?;
    if time.len() != 8 {
        return None;
    }
    OffsetDateTime::parse(&format!("{date}T{time}+09:00"), &Rfc3339)
        .ok()
        .map(OffsetDateTime::unix_timestamp)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn kst_secs_needs_seconds() {
        assert_eq!(kst_secs("1970-01-01 09:00:01"), Some(1));
        assert_eq!(kst_secs("2026-01-02 00:00:00"), Some(1_767_279_600));
        for s in [
            "",
            "2026-01-02",
            "2026-01-02 12:00",
            "2026-13-02 12:00:00",
            "2026-01-02 25:00:00",
            "2026-01-02 12:00:00.5",
        ] {
            assert_eq!(kst_secs(s), None, "{s}");
        }
    }
}

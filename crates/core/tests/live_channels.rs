//! 채널 목록의 실서버 스모크. 손으로만 돌린다: 매일 도는 drift(`tests/live.rs`)에는 넣지 않는다(대상 채널을 늘 정해 둘 수 없다).
//!
//! ```text
//! CHZZK_LIVE_CHANNELS=<채널 ID,…> cargo test -p chzzk-core --test live_channels -- --ignored --nocapture
//! ```

use chzzk_core::{Chzzk, ClientConfig};

/// 채널 목록·방송 상태·썸네일(core.md 구현 중 변경 90). 로그인 없이 읽기만 한다. 채널·영상은 찍지 않고 개수 범주와 그림 서버만 찍는다.
#[tokio::test]
#[ignore = "실서버. CHZZK_LIVE_CHANNELS=<채널 ID,…>"]
async fn live_channel_lists() {
    let c = Chzzk::new(ClientConfig::default()).unwrap();
    let mut refused = std::collections::BTreeSet::new();
    let mut fetched = 0;
    for (n, id) in std::env::var("CHZZK_LIVE_CHANNELS")
        .expect("CHZZK_LIVE_CHANNELS 환경 변수로 대상을 주세요")
        .split(',')
        .enumerate()
    {
        let v = c.list_channel_videos(id).await.expect("영상 목록");
        let p = c.list_channel_clips(id, None).await.expect("클립 목록");
        let live = c.channel_live_status(id).await.expect("방송 상태");
        assert!(!v.truncated, "{n}번째 채널의 영상 목록이 끊겼다");
        assert!(!p.skipped, "{n}번째 채널의 클립을 읽지 못했다");
        assert!(
            v.videos
                .windows(2)
                .all(|w| w[0].published_ms >= w[1].published_ms),
            "게시일 순서가 아니다"
        );
        // 둘째 쪽도 이어지고 첫 쪽과 겹치지 않는다
        if let Some(next) = &p.next {
            let q = c
                .list_channel_clips(id, Some(next))
                .await
                .expect("클립 둘째 쪽");
            assert!(
                q.clips
                    .iter()
                    .all(|a| p.clips.iter().all(|b| a.clip_id != b.clip_id))
            );
        }
        let images: Vec<_> = (v.videos.iter().filter_map(|v| v.thumbnail_url.as_ref()))
            .chain(p.clips.iter().filter_map(|c| c.thumbnail_url.as_ref()))
            .chain(live.iter().filter_map(|l| l.image_url.as_ref()))
            .collect();
        for u in &images {
            if !c.thumbnail_allowed(u) {
                refused.insert(u.host_str().unwrap_or("?").to_string());
            }
        }
        let first = v.videos.iter().find_map(|v| v.thumbnail_url.as_ref());
        let clip = p.clips.iter().find_map(|c| c.thumbnail_url.as_ref());
        let now = live.as_ref().and_then(|l| l.image_url.as_ref());
        for u in [first, clip, now].into_iter().flatten() {
            if c.thumbnail_allowed(u) {
                c.fetch_thumbnail(u).await.expect("썸네일");
                fetched += 1;
            }
        }
        println!(
            "{n}: 영상 {} · 클립 {} · 다음 쪽 {} · 방송 {}",
            if v.videos.is_empty() {
                "없음"
            } else {
                "있음"
            },
            if p.clips.is_empty() {
                "없음"
            } else {
                "있음"
            },
            p.next.is_some(),
            live.is_some()
        );
    }
    println!("받은 그림 {fetched}장, 거부한 그림 서버 {refused:?}");
    assert!(refused.is_empty(), "허용 목록에 없는 그림 서버가 있다");
}

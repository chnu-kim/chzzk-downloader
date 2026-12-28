//! DTO JSON 모양(app.md §5, §13): 코어 직렬화와 TS 미러가 같은지, camelCase, `u64` → 숫자, 이벤트 스냅샷.

use chzzk_core::{
    ContentKind, ContentMeta, ContentRef, DuplicatePolicy, LegacyImport, NaverCookies, PdRep,
    Phase, Platform, PlaybackKind, Progress, Quality, RecentKind, RecentVod, Resolved, Source,
    TextScale, Theme, UserSettings,
};
use chzzk_shell::auth::{AuthPhase, AuthReason, AuthStatus, Cause, OfflineInfo, PendingInfo};
use chzzk_shell::dto::HelpId;
use chzzk_shell::dto::{AppInfo, Features, OsDto};
use chzzk_shell::dto::{
    AuthReasonDto, AuthStatusDto, ContentKindDto, ContentMetaDto, ContentRefTs, EnqueueRequest,
    GuideAnswer, GuideState, JobDto, JobEvent, JobStatus, LegacyImportDto, LibraryFileDto,
    LibraryFileState, LibraryLiveDto, LibraryOriginDto, LibraryRecordDto, LibraryRemoveStage,
    LiveEndDto, LiveEndReason, Nullable, OnExisting, Ownership, PhaseTs, PlaybackKindTs,
    ProgressDto, QualityDto, RecentVodDto, RelinkResultDto, ResolvedDto, ScanResultDto,
    SettingsPatch, WebPage, WindowFocusPayload,
};
use chzzk_shell::{AppError, JobId, Stage};
use serde_json::{Value, json};
use time::OffsetDateTime;

fn to_json<T: serde::Serialize>(v: &T) -> Value {
    serde_json::to_value(v).unwrap()
}

// ---------------------------------------------------------------------------
// 코어 타입과 TS 미러
// ---------------------------------------------------------------------------

// 미러는 `_` arm 없는 `From<코어>`로 만든다. 코어에 변형이 늘면 셸 컴파일이 깨지고, 아래 검사는
// 그 변환을 거친 미러가 코어와 같은 JSON인지 본다.

/// 기대 JSON. `_` arm이 없어 코어에 컨텐츠 종류가 늘면 테스트도 컴파일이 깨진다.
fn content_ref_json(c: &ContentRef) -> Value {
    match c {
        ContentRef::Video { video_no } => json!({"kind": "video", "videoNo": video_no}),
        ContentRef::Clip { clip_id } => json!({"kind": "clip", "clipId": clip_id}),
        ContentRef::Live { channel_id } => json!({"kind": "live", "channelId": channel_id}),
    }
}

#[test]
fn content_ref_mirror_matches_core() {
    for (core, s) in [
        (
            ContentRef::Video { video_no: 123 },
            json!({"kind": "video", "videoNo": 123}),
        ),
        (
            ContentRef::Clip {
                clip_id: "abc".into(),
            },
            json!({"kind": "clip", "clipId": "abc"}),
        ),
        (
            ContentRef::Live {
                channel_id: "000000000000000000000000000000e5".into(),
            },
            json!({"kind": "live", "channelId": "000000000000000000000000000000e5"}),
        ),
    ] {
        assert_eq!(to_json(&core), to_json(&ContentRefTs::from(&core)));
        assert_eq!(to_json(&core), s);
        assert_eq!(content_ref_json(&core), s);
    }
}

/// 기대 JSON. `_` arm이 없어 코어에 방식이 늘면 테스트도 컴파일이 깨진다.
fn playback_kind_json(k: PlaybackKind) -> &'static str {
    match k {
        PlaybackKind::Progressive => "progressive",
        PlaybackKind::LiveRewindHls => "liveRewindHls",
        PlaybackKind::Live => "live",
    }
}

#[test]
fn playback_kind_mirror_matches_core() {
    for core in [
        PlaybackKind::Progressive,
        PlaybackKind::LiveRewindHls,
        PlaybackKind::Live,
    ] {
        assert_eq!(to_json(&core), to_json(&PlaybackKindTs::from(core)));
        assert_eq!(to_json(&core), json!(playback_kind_json(core)));
    }
}

/// 기대 JSON. `_` arm이 없어 코어에 단계가 늘면 테스트도 컴파일이 깨진다.
fn phase_json(p: Phase) -> &'static str {
    match p {
        Phase::Resolving => "resolving",
        Phase::Downloading => "downloading",
        Phase::Reresolving => "reresolving",
        Phase::WaitingNetwork => "waitingNetwork",
        Phase::Finalizing => "finalizing",
    }
}

#[test]
fn phase_mirror_matches_core() {
    for core in [
        Phase::Resolving,
        Phase::Downloading,
        Phase::Reresolving,
        Phase::WaitingNetwork,
        Phase::Finalizing,
    ] {
        assert_eq!(to_json(&core), to_json(&PhaseTs::from(core)));
        assert_eq!(to_json(&core), json!(phase_json(core)));
    }
}

/// 코어 `ContentKind`는 `"Video"`로 나가므로 셸이 §5대로 `"video"`로 옮긴다.
#[test]
fn content_kind_is_lower_camel() {
    assert_eq!(to_json(&ContentKind::Video), json!("Video"));
    assert_eq!(
        to_json(&ContentKindDto::from(ContentKind::Video)),
        json!("video")
    );
    assert_eq!(
        to_json(&ContentKindDto::from(ContentKind::Clip)),
        json!("clip")
    );
    let back: ContentKindDto = serde_json::from_value(json!("clip")).unwrap();
    assert_eq!(back, ContentKindDto::Clip);
}

// ---------------------------------------------------------------------------
// 진행률·작업·이벤트
// ---------------------------------------------------------------------------

fn hls_progress() -> Progress {
    Progress {
        phase: Phase::Downloading,
        bytes: 5_000_000_000,
        total_bytes: None,
        total_bytes_estimate: Some(9_007_199_254_740_000),
        segments: Some((12, 345)),
        media_secs: Some((24.0, 690.5)),
        speed_bps: Some(1_048_576),
        eta_secs: Some(138),
        resumed_from: 1_000,
        refreshes: 1,
        live: None,
    }
}

#[test]
fn progress_tuples_are_flattened() {
    let p = ProgressDto::from(&hls_progress());
    assert_eq!(
        to_json(&p),
        json!({
            "phase": "downloading",
            "bytes": 5_000_000_000u64,
            "totalBytes": null,
            "totalBytesEstimate": 9_007_199_254_740_000u64,
            "segmentsDone": 12,
            "segmentsTotal": 345,
            "mediaSecsDone": 24.0,
            "mediaSecsTotal": 690.5,
            "speedBps": 1_048_576,
            "etaSecs": 138,
            "resumedFrom": 1_000,
            "refreshes": 1,
            "liveRecordedSecs": null,
            "liveGaps": null
        })
    );
    let progressive = Progress {
        phase: Phase::Finalizing,
        bytes: 10,
        total_bytes: Some(10),
        total_bytes_estimate: None,
        segments: None,
        media_secs: None,
        speed_bps: None,
        eta_secs: None,
        resumed_from: 0,
        refreshes: 0,
        live: None,
    };
    let v = to_json(&ProgressDto::from(&progressive));
    assert_eq!(v["segmentsDone"], Value::Null);
    assert_eq!(v["mediaSecsTotal"], Value::Null);
    assert_eq!(v["totalBytes"], json!(10));
}

fn job(status: JobStatus) -> JobDto {
    JobDto {
        content: chzzk_core::ContentRef::Video { video_no: 123 },
        live_id: None,
        thumb: None,
        broadcast_at: None,
        recording_started_at: None,
        scheduled_at: None,
        id: JobId(41),
        url: "https://chzzk.naver.com/video/123".into(),
        title: "제목".into(),
        channel_name: "채널".into(),
        channel_id: None,
        kind: ContentKindDto::Video,
        playback_kind: PlaybackKind::Progressive,
        quality_label: "720p".into(),
        audio_only: false,
        output: "/v/[251005] 채널 - 제목.mp4".into(),
        status,
        progress: None,
        error: None,
        partial_bytes: None,
        partial_total_bytes: None,
        final_bytes: None,
        missing: false,
        created_at: 1_759_650_000,
        finished_at: None,
        stopped_at: None,
        range: None,
        live_end: None,
        chat: None,
    }
}

/// `JobDto.audioOnly`는 늘 직렬화된다(오디오만 받기 작업만 true).
#[test]
fn job_dto_carries_audio_only() {
    let mut j = job(JobStatus::Queued);
    assert_eq!(to_json(&j)["audioOnly"], json!(false));
    j.audio_only = true;
    assert_eq!(to_json(&j)["audioOnly"], json!(true));
}

#[test]
fn job_dto_carries_channel_id() {
    let mut j = job(JobStatus::Interrupted);
    assert_eq!(to_json(&j)["channelId"], Value::Null);
    j.channel_id = Some("000000000000000000000000000000a1".into());
    assert_eq!(
        to_json(&j)["channelId"],
        json!("000000000000000000000000000000a1")
    );
}

#[test]
fn job_event_status_snapshot() {
    let mut j = job(JobStatus::Failed);
    j.error =
        Some(AppError::from(chzzk_core::Error::NoPlayback { adult: false }).at(Stage::Resolve));
    j.partial_bytes = Some(1_234_567);
    // 재시작 뒤 막대용 총량(UI 개편 M8b): camelCase 키 `partialTotalBytes`
    j.partial_total_bytes = Some(4_938_268);
    j.finished_at = Some(1_759_650_100);
    assert_eq!(
        to_json(&JobEvent::Status { job: j }),
        json!({
            "type": "status",
            "job": {
                "id": 41,
                "url": "https://chzzk.naver.com/video/123",
                "title": "제목",
                "channelName": "채널",
                "channelId": null,
                "kind": "video",
                "playbackKind": "progressive",
                "qualityLabel": "720p",
                "audioOnly": false,
                "output": "/v/[251005] 채널 - 제목.mp4",
                "status": "failed",
                "progress": null,
                "error": {
                    "code": "noPlayback",
                    "message": "재생 정보가 없습니다",
                    "stage": "resolve",
                    "resumable": true,
                    "payload": {"type": "noPlayback", "adult": false}
                },
                "partialBytes": 1_234_567,
                "partialTotalBytes": 4_938_268,
                "finalBytes": null,
                "missing": false,
                "createdAt": 1_759_650_000u64,
                "finishedAt": 1_759_650_100u64,
                "stoppedAt": null,
                "range": null,
                "liveEnd": null,
                "content": {"kind": "video", "videoNo": 123},
                "liveId": null,
                "thumb": null,
                "broadcastAt": null,
                "recordingStartedAt": null,
                "chat": null,
                // 예약 받기(f7 DC-F7.5): 예약이 없으면 null
                "scheduledAt": null
            }
        })
    );
}

/// 예약 시각은 UTC 초 숫자로 `scheduledAt`에 실린다(f7 DC-F7.5).
#[test]
fn job_dto_carries_scheduled_at() {
    let mut j = job(JobStatus::Queued);
    j.scheduled_at = Some(1_759_700_000);
    assert_eq!(to_json(&j)["scheduledAt"], json!(1_759_700_000u64));
}

/// 끝난 생방송 녹화의 이유 모양(`gaps`는 모르면 null).
#[test]
fn job_dto_live_end_shape() {
    let mut j = job(JobStatus::Completed);
    j.live_end = Some(LiveEndDto {
        reason: LiveEndReason::Restarted,
        gaps: Some(3),
    });
    assert_eq!(
        to_json(&j)["liveEnd"],
        json!({"reason": "restarted", "gaps": 3})
    );
    j.live_end = Some(LiveEndDto {
        reason: LiveEndReason::Other,
        gaps: None,
    });
    assert_eq!(
        to_json(&j)["liveEnd"],
        json!({"reason": "other", "gaps": null})
    );
}

#[test]
fn job_event_other_variants() {
    let added = to_json(&JobEvent::Added {
        job: job(JobStatus::Queued),
    });
    assert_eq!(added["type"], json!("added"));
    assert_eq!(added["job"]["status"], json!("queued"));

    let progress = to_json(&JobEvent::Progress {
        id: JobId(41),
        progress: ProgressDto::from(&hls_progress()),
    });
    assert_eq!(progress["type"], json!("progress"));
    assert_eq!(progress["id"], json!(41));
    assert_eq!(progress["progress"]["segmentsTotal"], json!(345));

    assert_eq!(
        to_json(&JobEvent::Removed { id: JobId(41) }),
        json!({"type": "removed", "id": 41})
    );
}

#[test]
fn job_status_names_and_active() {
    let all = [
        (JobStatus::Queued, "queued", true),
        (JobStatus::Running, "running", true),
        (JobStatus::Pausing, "pausing", true),
        (JobStatus::Paused, "paused", true),
        (JobStatus::Interrupted, "interrupted", true),
        (JobStatus::Completed, "completed", false),
        (JobStatus::Skipped, "skipped", false),
        (JobStatus::Failed, "failed", false),
    ];
    for (s, name, active) in all {
        assert_eq!(to_json(&s), json!(name));
        assert_eq!(s.is_active(), active, "{name}");
        let back: JobStatus = serde_json::from_value(json!(name)).unwrap();
        assert_eq!(back, s);
    }
}

/// `u64`는 JSON 숫자(문자열·bigint 아님)이고 `JobId`는 감싸지 않은 숫자다.
#[test]
fn large_ints_are_plain_numbers() {
    let mut j = job(JobStatus::Completed);
    j.final_bytes = Some(9_007_199_254_740_991);
    let v = to_json(&j);
    assert!(v["finalBytes"].is_u64());
    assert!(v["id"].is_u64());
    let id: JobId = serde_json::from_value(json!(7)).unwrap();
    assert_eq!(id, JobId(7));
}

// ---------------------------------------------------------------------------
// resolve
// ---------------------------------------------------------------------------

fn quality(id: &str, res: u32) -> Quality {
    Quality {
        id: id.into(),
        label: format!("{res}p"),
        resolution: Some(res),
        width: Some(res * 16 / 9),
        height: Some(res),
        bandwidth: Some(2_048_000),
        frame_rate: Some("30".into()),
        audio_only: false,
    }
}

fn resolved() -> Resolved {
    let rep = |id: &str, res: u32| PdRep {
        quality: quality(id, res),
        url: url::Url::parse(&format!(
            "https://cdn.example/{id}.mp4?_lsu_sa_=SIGNEDTOKEN"
        ))
        .unwrap(),
    };
    Resolved {
        thumbnail_url: None,
        content: ContentRef::Video { video_no: 123 },
        meta: ContentMeta {
            kind: ContentKind::Video,
            title: "제목".into(),
            channel_name: "채널".into(),
            channel_id: Some("75cb".into()),
            live_open_date: Some("2025-10-05 12:00:00".into()),
            publish_date: None,
            adult: false,
            duration_secs: Some(3600.5),
        },
        source: Source::Progressive {
            reps: vec![
                rep("PD_480P_854_1024_96", 480),
                rep("PD_720P_1280_2048_192", 720),
            ],
        },
    }
}

#[test]
fn resolved_dto_snapshot_without_signed_urls() {
    let dto = ResolvedDto::new(
        "https://chzzk.naver.com/video/123".into(),
        &resolved(),
        None,
        Platform::Linux,
        None,
        Ownership::Unchecked,
    );
    let v = to_json(&dto);
    let s = v.to_string();
    assert!(!s.contains("SIGNEDTOKEN"), "{s}");
    assert!(!s.contains("cdn.example"), "{s}");
    assert_eq!(v["content"], json!({"kind": "video", "videoNo": 123}));
    assert_eq!(v["playbackKind"], json!("progressive"));
    assert_eq!(v["ownership"], json!("unchecked"));
    assert_eq!(v["thumb"], Value::Null);
    // 해상도 최대(720p, index 1)
    assert_eq!(v["defaultQualityIndex"], json!(1));
    assert_eq!(v["suggestedFileName"], json!("[251005] 채널 - 제목"));
    assert_eq!(
        v["meta"],
        json!({
            "kind": "video",
            "title": "제목",
            "channelName": "채널",
            "channelId": "75cb",
            "liveOpenDate": "2025-10-05 12:00:00",
            "publishDate": null,
            "adult": false,
            "durationSecs": 3600.5
        })
    );
    assert_eq!(
        v["qualities"][1],
        json!({
            "id": "PD_720P_1280_2048_192",
            "label": "720p",
            "resolution": 720,
            "width": 1280,
            "height": 720,
            "bandwidth": 2_048_000,
            "frameRate": "30",
            "audioOnly": false
        })
    );

    // 마지막 화질 라벨이 있으면 그것
    let dto = ResolvedDto::new(
        String::new(),
        &resolved(),
        Some("480p"),
        Platform::Linux,
        None,
        Ownership::Unchecked,
    );
    assert_eq!(dto.default_quality_index, 0);
}

/// 그림 주소는 화면에만 가고 `Debug`에는 없다.
#[test]
fn resolved_dto_debug_hides_thumb() {
    let mut dto = ResolvedDto::new(
        String::new(),
        &resolved(),
        None,
        Platform::Linux,
        None,
        Ownership::Unchecked,
    );
    dto.thumb = Some("thumb://localhost/v/123?v=abcd".into());
    assert_eq!(
        to_json(&dto)["thumb"],
        json!("thumb://localhost/v/123?v=abcd")
    );
    assert!(!format!("{dto:?}").contains("thumb://"), "{dto:?}");
}

/// 파일 이름 규칙이 있으면 제안 이름이 그 결과다(`.mp4` 없음). 없으면 위 스냅샷의 기본 이름 그대로다.
#[test]
fn resolved_dto_suggested_name_uses_template() {
    let name = |tpl: Option<&str>| {
        let t = tpl.map(|t| chzzk_core::naming::parse_template(t).unwrap());
        ResolvedDto::new(
            String::new(),
            &resolved(),
            None,
            Platform::Linux,
            t.as_ref(),
            Ownership::Unchecked,
        )
        .suggested_file_name
    };
    assert_eq!(name(None), "[251005] 채널 - 제목");
    // 기본 템플릿 문자열도 같은 결과다
    assert_eq!(
        name(Some(chzzk_core::naming::DEFAULT_TEMPLATE)),
        "[251005] 채널 - 제목"
    );
    assert_eq!(name(Some("{date}_{title}")), "251005_제목");
    assert_eq!(name(Some("{no}-{title}")), "123-제목");
}

#[test]
fn ownership_names() {
    for (o, s) in [
        (Ownership::Unchecked, "unchecked"),
        (Ownership::Own, "own"),
        (Ownership::Delegated, "delegated"),
        (Ownership::NotOwn, "notOwn"),
        (Ownership::Unknown, "unknown"),
        (Ownership::AdminOverride, "adminOverride"),
    ] {
        assert_eq!(to_json(&o), json!(s));
    }
}

// ---------------------------------------------------------------------------
// 프런트가 보내는 값
// ---------------------------------------------------------------------------

#[test]
fn enqueue_request_from_camel_case() {
    let req: EnqueueRequest = serde_json::from_value(json!({
        "url": "https://chzzk.naver.com/clips/abc",
        "content": {"kind": "clip", "clipId": "abc"},
        "title": "제목",
        "channelName": "채널",
        "channelId": null,
        "qualityId": "720p",
        "qualityLabel": "720p",
        "expectedKind": "liveRewindHls",
        "folder": null,
        "fileName": "[클립] 채널 - 제목",
        "onExisting": "overwrite",
        "restart": true
    }))
    .unwrap();
    assert_eq!(
        req.content,
        ContentRef::Clip {
            clip_id: "abc".into()
        }
    );
    assert_eq!(req.expected_kind, PlaybackKind::LiveRewindHls);
    assert_eq!(req.on_existing, OnExisting::Overwrite);
    assert!(req.restart);
    assert_eq!(req.folder, None);
    assert_eq!(
        DuplicatePolicy::from(OnExisting::Overwrite),
        DuplicatePolicy::Overwrite
    );
    assert_eq!(
        DuplicatePolicy::from(OnExisting::Skip),
        DuplicatePolicy::Skip
    );
}

/// 키 없음·`null`·값을 구분한다.
#[test]
fn settings_patch_distinguishes_absent_null_value() {
    let p: SettingsPatch = serde_json::from_value(json!({})).unwrap();
    assert_eq!(p, SettingsPatch::default());
    assert_eq!(p.download_folder, Nullable::Keep);

    let p: SettingsPatch = serde_json::from_value(json!({"downloadFolder": null})).unwrap();
    assert_eq!(p.download_folder, Nullable::Clear);

    let p: SettingsPatch = serde_json::from_value(json!({
        "downloadFolder": "/v",
        "useNaverCookies": true,
        "segmentConcurrency": 6,
        "maxParallelDownloads": 3,
        "autoResumeInterrupted": true
    }))
    .unwrap();
    assert_eq!(p.download_folder, Nullable::Set("/v".to_string()));
    assert_eq!(p.use_naver_cookies, Some(true));
    assert_eq!(p.segment_concurrency, Some(6));
    assert_eq!(p.max_parallel_downloads, Some(3));
    assert_eq!(p.auto_resume_interrupted, Some(true));

    // 다른 필드의 null은 "바꾸지 않음"
    let p: SettingsPatch = serde_json::from_value(json!({"useNaverCookies": null})).unwrap();
    assert_eq!(p.use_naver_cookies, None);

    // 파일 이름 규칙: 키 없음 = 그대로, null = 기본으로, 문자열 = 그 값
    let p: SettingsPatch = serde_json::from_value(json!({})).unwrap();
    assert_eq!(p.file_name_template, Nullable::Keep);
    let p: SettingsPatch = serde_json::from_value(json!({"fileNameTemplate": null})).unwrap();
    assert_eq!(p.file_name_template, Nullable::Clear);
    let p: SettingsPatch = serde_json::from_value(json!({"fileNameTemplate": "{title}"})).unwrap();
    assert_eq!(p.file_name_template, Nullable::Set("{title}".to_string()));
}

/// 처음 안내의 답은 한 방향이다: 되돌리는 값은 받지 않는다.
#[test]
fn settings_patch_takes_only_guide_answers() {
    let p: SettingsPatch =
        serde_json::from_value(json!({"guide": "done", "guideTipSeen": true})).unwrap();
    assert_eq!(p.guide, Some(GuideAnswer::Done));
    assert_eq!(p.guide_tip_seen, Some(true));
    for bad in ["installed", "updated", ""] {
        assert!(
            serde_json::from_value::<SettingsPatch>(json!({ "guide": bad })).is_err(),
            "{bad}"
        );
    }
    for (g, s) in [
        (GuideState::Installed, "installed"),
        (GuideState::Updated, "updated"),
        (GuideState::Done, "done"),
    ] {
        assert_eq!(to_json(&g), json!(s));
    }
}

// ---------------------------------------------------------------------------
// 받은 기록
// ---------------------------------------------------------------------------

fn library_record() -> LibraryRecordDto {
    LibraryRecordDto {
        id: 7,
        job_id: Some(41),
        content: ContentRef::Video { video_no: 123 },
        channel_id: Some("000000000000000000000000000000a1".into()),
        channel_name: "비밀채널".into(),
        title: "비밀제목".into(),
        origin: LibraryOriginDto::Recorded,
        playback_kind: PlaybackKind::Live,
        quality_label: "1080p".into(),
        audio_only: false,
        range: None,
        range_unknown: false,
        output: "/v/비밀경로.mp4".into(),
        drive: None,
        bytes: Some(10),
        finished_at: 1_759_650_100,
        broadcast_at: Some("2026-01-02 21:00:00".into()),
        published_at: None,
        duration_secs: Some(1.5),
        live: Some(LibraryLiveDto {
            live_id: Some(5),
            started_at: Some(1_759_650_000),
            end: None,
        }),
        replaced: false,
        thumb: None,
        linked_video: None,
    }
}

#[test]
fn library_record_snapshot() {
    assert_eq!(
        to_json(&library_record()),
        json!({
            "id": 7,
            "jobId": 41,
            "content": {"kind": "video", "videoNo": 123},
            "channelId": "000000000000000000000000000000a1",
            "channelName": "비밀채널",
            "title": "비밀제목",
            "origin": "recorded",
            "playbackKind": "live",
            "qualityLabel": "1080p",
            "audioOnly": false,
            "range": null,
            "rangeUnknown": false,
            "output": "/v/비밀경로.mp4",
            "drive": null,
            "bytes": 10,
            "finishedAt": 1_759_650_100u64,
            "broadcastAt": "2026-01-02 21:00:00",
            "publishedAt": null,
            "durationSecs": 1.5,
            "live": {"liveId": 5, "startedAt": 1_759_650_000u64, "end": null},
            "replaced": false,
            "thumb": null,
            "linkedVideo": null
        })
    );
}

/// 제목·채널·경로는 로그에 나오지 않는다.
#[test]
fn library_record_debug_hides_title_and_path() {
    let s = format!("{:?}", library_record());
    assert!(!s.contains("비밀"), "{s}");
    assert!(s.contains("Recorded") && s.contains("1759650100"), "{s}");
}

#[test]
fn library_results_are_lower_camel() {
    for (o, s) in [
        (LibraryOriginDto::Downloaded, "downloaded"),
        (LibraryOriginDto::Recorded, "recorded"),
        (LibraryOriginDto::Linked, "linked"),
    ] {
        assert_eq!(to_json(&o), json!(s));
    }
    for (state, s) in [
        (LibraryFileState::Present, "present"),
        (LibraryFileState::DriveMissing, "driveMissing"),
        (LibraryFileState::Missing, "missing"),
        (LibraryFileState::Different, "different"),
        (LibraryFileState::Unknown, "unknown"),
    ] {
        assert_eq!(
            to_json(&LibraryFileDto { id: 1, state }),
            json!({"id": 1, "state": s})
        );
    }
    assert_eq!(
        to_json(&RelinkResultDto::Linked { others: 2 }),
        json!({"kind": "linked", "others": 2})
    );
    assert_eq!(
        to_json(&RelinkResultDto::OtherVideo),
        json!({"kind": "otherVideo"})
    );
    assert_eq!(to_json(&RelinkResultDto::Taken), json!({"kind": "taken"}));
    assert_eq!(
        to_json(&ScanResultDto {
            linked: 1,
            already: 2,
            no_address: 3,
            truncated: true
        }),
        json!({"linked": 1, "already": 2, "noAddress": 3, "truncated": true})
    );
    for (s, want) in [
        ("hold", LibraryRemoveStage::Hold),
        ("undo", LibraryRemoveStage::Undo),
        ("commit", LibraryRemoveStage::Commit),
    ] {
        let got: LibraryRemoveStage = serde_json::from_value(json!(s)).unwrap();
        assert_eq!(got, want);
    }
}

// ---------------------------------------------------------------------------
// 그 밖
// ---------------------------------------------------------------------------

#[test]
fn legacy_import_dto_has_no_cookie_values() {
    let l = LegacyImport {
        settings: UserSettings {
            recent_vods: vec![
                RecentVod {
                    url: "https://chzzk.naver.com/video/1".into(),
                    title: "a".into(),
                    ..RecentVod::default()
                },
                RecentVod {
                    url: "https://chzzk.naver.com/video/2".into(),
                    title: "b".into(),
                    ..RecentVod::default()
                },
            ],
            ..UserSettings::default()
        },
        cookies: Some(NaverCookies::new("NIDSECRET_AUT", "NIDSECRET_SES")),
        warnings: vec!["평문 쿠키".into()],
    };
    let v = to_json(&LegacyImportDto::from(&l));
    assert_eq!(
        v,
        json!({"recentCount": 0, "hasCookies": true, "warnings": ["평문 쿠키"]}),
        "최근 영상은 옮기지 않는다"
    );
    assert!(!v.to_string().contains("NIDSECRET"));
}

/// 기준 시각 2030-01-01T00:00:00Z
const T0: i64 = 1_893_456_000;

fn at(secs: i64) -> OffsetDateTime {
    OffsetDateTime::from_unix_timestamp(secs).unwrap()
}

fn status(phase: AuthPhase) -> AuthStatus {
    AuthStatus {
        phase,
        reason: None,
        channel_id: None,
        channel_name: None,
        is_admin: false,
        pending: None,
        offline: None,
        verified_at: None,
        has_session: false,
        delegated_channels: vec![],
        delegations_verified: false,
        delegations_checked_at: None,
    }
}

#[test]
fn auth_status_dto_json_shapes() {
    let nulls = |state: &str| {
        json!({"state": state, "channelId": null, "channelName": null, "reason": null,
               "pending": null, "offline": null, "verifiedAt": null, "canReconnect": false,
               "isAdmin": false, "delegatedChannels": [], "delegationsCheckedAt": null})
    };
    assert_eq!(to_json(&AuthStatusDto::disabled()), nulls("disabled"));
    assert_eq!(
        to_json(&AuthStatusDto::from_status(&status(AuthPhase::SignedOut))),
        nulls("signedOut")
    );
    assert_eq!(
        to_json(&AuthStatusDto::from_status(&status(AuthPhase::Checking))),
        nulls("checking")
    );

    let mut pending = status(AuthPhase::Pending);
    pending.pending = Some(PendingInfo {
        expires_at: at(T0 + 600),
    });
    let mut want = nulls("pending");
    want["pending"] = json!({"expiresAt": 1893456600});
    assert_eq!(to_json(&AuthStatusDto::from_status(&pending)), want);

    let ch = "000000000000000000000000000000a1";
    let mut signed_in = status(AuthPhase::SignedIn);
    signed_in.reason = Some(AuthReason::Network);
    signed_in.channel_id = Some(ch.into());
    signed_in.channel_name = Some("채널".into());
    signed_in.is_admin = true;
    signed_in.offline = Some(OfflineInfo {
        since: at(T0),
        grace_until: at(T0 + 259_200),
        cause: Cause::Network,
    });
    signed_in.verified_at = Some(at(T0 - 3600));
    signed_in.has_session = true;
    let v = to_json(&AuthStatusDto::from_status(&signed_in));
    assert_eq!(
        v,
        json!({"state": "signedIn", "channelId": ch, "channelName": "채널", "reason": "network",
               "pending": null, "offline": {"since": 1893456000, "graceUntil": 1893715200},
               "verifiedAt": 1893452400, "canReconnect": true, "isAdmin": true,
               "delegatedChannels": [], "delegationsCheckedAt": null})
    );

    // 맡은 채널과 마지막 확인 시각. 서버 확인 여부(delegations_verified)는 웹뷰에 보내지 않는다
    let mut editor = status(AuthPhase::SignedIn);
    editor.delegated_channels = vec![chzzk_shell::auth::DelegatedChannel {
        channel_id: "000000000000000000000000000000d4".into(),
        channel_name: "맡은채널".into(),
    }];
    editor.delegations_verified = true;
    editor.delegations_checked_at = Some(at(T0 - 60));
    let v = to_json(&AuthStatusDto::from_status(&editor));
    assert_eq!(
        v["delegatedChannels"],
        json!([{"channelId": "000000000000000000000000000000d4", "channelName": "맡은채널"}])
    );
    assert_eq!(v["delegationsCheckedAt"], json!(T0 - 60));
    assert!(v.get("delegationsVerified").is_none());

    let mut denied = status(AuthPhase::Denied);
    denied.channel_name = Some("채널".into());
    let mut want = nulls("denied");
    want["channelName"] = json!("채널");
    assert_eq!(to_json(&AuthStatusDto::from_status(&denied)), want);

    let mut expired = status(AuthPhase::Expired);
    expired.reason = Some(AuthReason::SessionExpired);
    let mut want = nulls("expired");
    want["reason"] = json!("sessionExpired");
    assert_eq!(to_json(&AuthStatusDto::from_status(&expired)), want);
}

#[test]
fn auth_reason_dto_names() {
    let all = [
        (AuthReason::LoginTimeout, "loginTimeout"),
        (AuthReason::SessionExpired, "sessionExpired"),
        (AuthReason::Revoked, "revoked"),
        (AuthReason::RemovedFromAllowlist, "removedFromAllowlist"),
        (AuthReason::ReuseDetected, "reuseDetected"),
        (AuthReason::GraceExpired, "graceExpired"),
        (AuthReason::Network, "network"),
        (AuthReason::Server, "server"),
        (AuthReason::LoginLost, "loginLost"),
        (AuthReason::Receiver, "receiver"),
        (AuthReason::DailyLimit, "dailyLimit"),
        (AuthReason::Blocked, "blocked"),
    ];
    for (r, name) in all {
        assert_eq!(to_json(&AuthReasonDto::from(r)), json!(name));
    }
}

// ---------------------------------------------------------------------------
// 코어 구조체 → DTO가 필드를 흘리지 않는다
// ---------------------------------------------------------------------------

/// `ContentMeta`의 모든 필드가 DTO에 같은 이름·값으로 간다(`kind`만 소문자로 옮긴다).
#[test]
fn content_meta_dto_keeps_every_core_field() {
    let m = ContentMeta {
        kind: ContentKind::Clip,
        title: "제목".into(),
        channel_name: "채널".into(),
        channel_id: Some("abc".into()),
        live_open_date: Some("2026-01-02 03:04:05".into()),
        publish_date: Some("2026-01-03 00:00:00".into()),
        adult: true,
        duration_secs: Some(12.5),
    };
    let mut core = to_json(&m);
    core["kind"] = json!("clip");
    assert_eq!(to_json(&ContentMetaDto::from(&m)), core);
}

/// `Quality`의 모든 필드가 DTO에 같은 이름·값으로 간다.
#[test]
fn quality_dto_keeps_every_core_field() {
    let q = Quality {
        id: "PD_720P".into(),
        label: "720p".into(),
        resolution: Some(720),
        width: Some(1280),
        height: Some(720),
        bandwidth: Some(2_048_000),
        frame_rate: Some("60.0".into()),
        audio_only: false,
    };
    assert_eq!(to_json(&QualityDto::from(&q)), to_json(&q));
    // 오디오만 행도 같은 이름(`audioOnly`)으로 간다
    let audio = Quality {
        id: "audio".into(),
        label: "audio".into(),
        resolution: None,
        width: None,
        height: None,
        bandwidth: Some(128_000),
        frame_rate: None,
        audio_only: true,
    };
    let dto = to_json(&QualityDto::from(&audio));
    assert_eq!(dto["audioOnly"], json!(true));
    assert_eq!(dto, to_json(&audio));
}

/// `Progress`의 모든 필드가 DTO에 간다. 튜플 두 개만 `*Done`·`*Total`로 펼친다.
#[test]
fn progress_dto_keeps_every_core_field() {
    let p = hls_progress();
    let mut core = to_json(&p);
    let obj = core.as_object_mut().unwrap();
    for (tuple, done, total) in [
        ("segments", "segmentsDone", "segmentsTotal"),
        ("mediaSecs", "mediaSecsDone", "mediaSecsTotal"),
    ] {
        let v = obj.remove(tuple).unwrap();
        obj.insert(done.into(), v[0].clone());
        obj.insert(total.into(), v[1].clone());
    }
    // 생방송 진행도 펼친다(없으면 둘 다 null)
    let live = obj.remove("live").unwrap();
    assert_eq!(live, Value::Null);
    obj.insert("liveRecordedSecs".into(), Value::Null);
    obj.insert("liveGaps".into(), Value::Null);
    assert_eq!(to_json(&ProgressDto::from(&p)), core);
}

#[test]
fn live_progress_is_flattened() {
    let mut p = hls_progress();
    p.live = Some(chzzk_core::LiveProgress {
        recorded_secs: 3725.5,
        gaps: 2,
    });
    let v = to_json(&ProgressDto::from(&p));
    assert_eq!(v["liveRecordedSecs"], json!(3725.5));
    assert_eq!(v["liveGaps"], json!(2));
}

#[test]
fn update_dtos_json() {
    use chzzk_shell::dto::{UpdateCheckDto, UpdateInfoDto, UpdateInstallDto, UpdateProgressEvent};
    let info = UpdateInfoDto {
        version: "9.9.9".into(),
        current: "0.1.0".into(),
        notes: None,
        pub_date: None,
    };
    assert_eq!(
        to_json(&UpdateCheckDto::Available { info }),
        json!({"result":"available","info":{"version":"9.9.9","current":"0.1.0","notes":null,"pubDate":null}})
    );
    assert_eq!(
        to_json(&UpdateCheckDto::UpToDate),
        json!({"result":"upToDate"})
    );
    assert_eq!(
        to_json(&UpdateInstallDto::NeedsConfirm { running: 1 }),
        json!({"result":"needsConfirm","running":1})
    );
    assert_eq!(
        to_json(&UpdateProgressEvent::Chunk {
            received: 5,
            total: None
        }),
        json!({"type":"chunk","received":5,"total":null})
    );
    assert_eq!(
        to_json(&UpdateProgressEvent::Started { total: Some(9) }),
        json!({"type":"started","total":9})
    );
}

// ---------------------------------------------------------------------------
// 디자인 시스템 (c): 글자 크기·모양·OS·최근 영상 종류
// ---------------------------------------------------------------------------

#[test]
fn app_info_json_carries_platform_and_appearance() {
    let info = |platform, text_scale, theme| AppInfo {
        version: "1.0.0".into(),
        core_version: "1".into(),
        config_dir: "c".into(),
        data_dir: "d".into(),
        log_dir: "l".into(),
        default_download_folder: "f".into(),
        features: Features {
            auth: true,
            crash_report: false,
        },
        platform,
        os_version: Some("10.0.26100".into()),
        arch: "x86_64".into(),
        webview_version: None,
        text_scale,
        theme,
        legacy_candidate: None,
        crash_report_auto: true,
        crash_notice: None,
        auto_resume_settling: true,
    };
    let v = to_json(&info(OsDto::Macos, TextScale::XLarge, Theme::Dark));
    assert_eq!(v["platform"], "macos");
    // 진단 정보 필드(DC-F3.5): camelCase, 모르면 null
    assert_eq!(v["osVersion"], "10.0.26100");
    assert_eq!(v["arch"], "x86_64");
    assert_eq!(v["webviewVersion"], serde_json::Value::Null);
    assert_eq!(v["textScale"], "x-large");
    assert_eq!(v["theme"], "dark");
    // 크래시 보고 자동 보내기 유효값(f2 DC-F2.5)
    assert_eq!(v["crashReportAuto"], true);
    // 기능 플래그는 camelCase(app.md 구현 중 변경 654)
    assert_eq!(v["features"]["crashReport"], false);
    // 자동 이어받기 시도 중 표지(UI 개편 DC-33 ⑥ T33.4): camelCase 불리언
    assert_eq!(v["autoResumeSettling"], true);
    let v = to_json(&info(OsDto::Windows, TextScale::Large, Theme::Light));
    assert_eq!(
        (
            v["platform"].clone(),
            v["textScale"].clone(),
            v["theme"].clone()
        ),
        (json!("windows"), json!("large"), json!("light"))
    );
    let v = to_json(&info(OsDto::Linux, TextScale::Default, Theme::System));
    assert_eq!(
        (
            v["platform"].clone(),
            v["textScale"].clone(),
            v["theme"].clone()
        ),
        (json!("linux"), json!("default"), json!("system"))
    );
}

#[test]
fn recent_vod_dto_json_has_kind_and_date_or_null() {
    let with = RecentVodDto::from(&RecentVod {
        url: "u".into(),
        title: "t".into(),
        kind: Some(RecentKind::Rewind),
        date: Some("2026-01-02".into()),
    });
    assert_eq!(
        to_json(&with),
        json!({"url":"u","title":"t","kind":"rewind","date":"2026-01-02"})
    );
    for (k, name) in [(RecentKind::Vod, "vod"), (RecentKind::Clip, "clip")] {
        let v = to_json(&RecentVodDto::from(&RecentVod {
            kind: Some(k),
            ..RecentVod::default()
        }));
        assert_eq!(v["kind"], name);
    }
    // 옛 항목은 null(키는 남는다)
    let old = RecentVodDto::from(&RecentVod {
        url: "u".into(),
        title: "t".into(),
        ..RecentVod::default()
    });
    assert_eq!(
        to_json(&old),
        json!({"url":"u","title":"t","kind":null,"date":null})
    );
}

#[test]
fn settings_patch_and_enqueue_accept_new_fields() {
    let p: SettingsPatch =
        serde_json::from_value(json!({"textScale":"x-large","theme":"dark"})).unwrap();
    assert_eq!(p.text_scale, Some(TextScale::XLarge));
    assert_eq!(p.theme, Some(Theme::Dark));

    let base = json!({
        "url": "https://chzzk.naver.com/video/1", "content": {"kind":"video","videoNo":1},
        "title": "t", "channelName": "c", "channelId": null, "qualityId": "q", "qualityLabel": "q",
        "expectedKind": "progressive", "folder": null, "fileName": "f", "onExisting": "skip",
        "restart": false
    });
    // contentDate는 없어도(옛 프런트), null이어도, 문자열이어도 된다
    let req: EnqueueRequest = serde_json::from_value(base.clone()).unwrap();
    assert_eq!(req.content_date, None);
    let mut with = base.clone();
    with["contentDate"] = json!("2026-01-02");
    let req: EnqueueRequest = serde_json::from_value(with).unwrap();
    assert_eq!(req.content_date.as_deref(), Some("2026-01-02"));
    let mut null = base;
    null["contentDate"] = Value::Null;
    assert_eq!(
        serde_json::from_value::<EnqueueRequest>(null)
            .unwrap()
            .content_date,
        None
    );
}

#[test]
fn web_page_and_window_focus_json() {
    assert_eq!(
        serde_json::from_value::<WebPage>(json!("privacy")).unwrap(),
        WebPage::Privacy
    );
    assert_eq!(
        serde_json::from_value::<WebPage>(json!("licenses")).unwrap(),
        WebPage::Licenses
    );
    assert!(serde_json::from_value::<WebPage>(json!("terms")).is_err());
    assert_eq!(
        to_json(&WindowFocusPayload { focused: false }),
        json!({"focused": false})
    );
    assert_eq!(
        to_json(&WindowFocusPayload { focused: true }),
        json!({"focused": true})
    );
}

// ---------------------------------------------------------------------------
// 화면 설정·최근 종류·OS의 TS 미러 변환(모든 변형)
// ---------------------------------------------------------------------------

#[test]
fn appearance_enum_conversions_cover_every_variant() {
    use chzzk_shell::dto::{RecentKindTs, TextScaleTs, ThemeTs};

    assert_eq!(TextScaleTs::from(TextScale::Default), TextScaleTs::Default);
    assert_eq!(TextScaleTs::from(TextScale::Large), TextScaleTs::Large);
    assert_eq!(TextScaleTs::from(TextScale::XLarge), TextScaleTs::XLarge);
    assert_eq!(ThemeTs::from(Theme::System), ThemeTs::System);
    assert_eq!(ThemeTs::from(Theme::Light), ThemeTs::Light);
    assert_eq!(ThemeTs::from(Theme::Dark), ThemeTs::Dark);
    assert_eq!(RecentKindTs::from(RecentKind::Vod), RecentKindTs::Vod);
    assert_eq!(RecentKindTs::from(RecentKind::Rewind), RecentKindTs::Rewind);
    assert_eq!(RecentKindTs::from(RecentKind::Clip), RecentKindTs::Clip);
    assert_eq!(OsDto::from(Platform::MacOs), OsDto::Macos);
    assert_eq!(OsDto::from(Platform::Windows), OsDto::Windows);
    assert_eq!(OsDto::from(Platform::Linux), OsDto::Linux);
}

/// 구간 DTO의 JSON 모양: camelCase, 끝 없음은 null이고 `endMs`를 빼고 보내도 끝 없음이다.
#[test]
fn time_range_dto_json_shape() {
    use chzzk_shell::dto::TimeRangeDto;
    let r = TimeRangeDto {
        start_ms: 600_000,
        end_ms: None,
    };
    assert_eq!(
        serde_json::to_value(r).unwrap(),
        serde_json::json!({"startMs": 600000, "endMs": null})
    );
    let back: TimeRangeDto = serde_json::from_value(serde_json::json!({"startMs": 5})).unwrap();
    assert_eq!(back.end_ms, None);
    let back: TimeRangeDto =
        serde_json::from_value(serde_json::json!({"startMs": 5, "endMs": 9})).unwrap();
    assert_eq!(back.end_ms, Some(9));
}

// ---------------------------------------------------------------------------
// 편집자 위임(①-4): EditorsDto·InviteDto
// ---------------------------------------------------------------------------

#[test]
fn editors_dto_json_shape() {
    use chzzk_shell::auth::{
        DelegatedChannel, DelegatedSince, EditorEntry, EditorStatus, MeResponse,
    };
    use chzzk_shell::dto::EditorsDto;
    let ch = |id: &str| DelegatedChannel {
        channel_id: id.into(),
        channel_name: "이름".into(),
    };
    let me = MeResponse {
        channel_id: "000000000000000000000000000000a1".into(),
        channel_name: "채널".into(),
        delegated: vec![
            DelegatedSince {
                channel: ch("000000000000000000000000000000d4"),
                since: Some(at(T0)),
            },
            DelegatedSince {
                channel: ch("000000000000000000000000000000e5"),
                since: None,
            },
        ],
        editors: vec![EditorEntry {
            channel_id: "000000000000000000000000000000c3".into(),
            channel_name: "편집자".into(),
            since: at(T0 + 5),
            status: EditorStatus::Pending,
        }],
        pending_invite_until: Some(at(T0 + 100)),
        editors_max: 10,
        delegations_max: 20,
    };
    assert_eq!(
        to_json(&EditorsDto::from(&me)),
        json!({
            "editors": [{"channelId": "000000000000000000000000000000c3", "channelName": "편집자",
                         "since": T0 + 5, "status": "pending"}],
            "delegatedChannels": [
                {"channelId": "000000000000000000000000000000d4", "channelName": "이름", "since": T0},
                {"channelId": "000000000000000000000000000000e5", "channelName": "이름", "since": null},
            ],
            "pendingInviteUntil": T0 + 100,
            "editorsMax": 10,
            "delegationsMax": 20,
        })
    );
}

#[test]
fn invite_dto_json_shape_and_debug() {
    use chzzk_shell::dto::InviteDto;
    let dto = InviteDto {
        url: "https://worker.example.invalid/invite/cdi_SECRET".into(),
        expires_at: T0 + 7,
    };
    // 웹뷰는 주소를 보여 줘야 하므로 직렬화는 그대로, Debug는 가린다
    assert_eq!(
        to_json(&dto),
        json!({"url": "https://worker.example.invalid/invite/cdi_SECRET", "expiresAt": T0 + 7})
    );
    assert!(!format!("{dto:?}").contains("SECRET"));
}

// ---------------------------------------------------------------------------
// 채팅(④-4)
// ---------------------------------------------------------------------------

/// 코어 `SubtitleFormat` 직렬화와 셸 미러(`SubtitleFormatTs`)가 같다.
#[test]
fn subtitle_format_mirror_matches_core() {
    use chzzk_core::chat::SubtitleFormat;
    use chzzk_shell::chat::SubtitleFormatTs;
    for s in [
        SubtitleFormat::None,
        SubtitleFormat::Ass,
        SubtitleFormat::Srt,
    ] {
        assert_eq!(to_json(&s), to_json(&SubtitleFormatTs::from(s)));
    }
    assert_eq!(to_json(&SubtitleFormat::Ass), json!("ass"));
}

/// `JobDto.chat`은 늘 직렬화되고(없으면 null), `Chat` 이벤트는 id와 채팅 상태만 싣는다.
#[test]
fn chat_event_and_job_dto_shape() {
    use chzzk_core::chat::SubtitleFormat;
    use chzzk_shell::chat::{ChatPhase, ChatState};
    let j = job(JobStatus::Completed);
    assert_eq!(to_json(&j)["chat"], Value::Null);
    let mut c = ChatState::waiting(SubtitleFormat::Srt, OnExisting::Skip);
    c.phase = ChatPhase::Running;
    c.messages = 12_345;
    c.percent = Some(38);
    c.partial_bytes = Some(10);
    let v = to_json(&JobEvent::Chat {
        id: JobId(41),
        chat: c.to_dto(),
    });
    assert_eq!(
        v,
        json!({
            "type": "chat",
            "id": 41,
            "chat": {
                "phase": "running",
                "subtitle": "srt",
                "onExisting": "skip",
                "messages": 12345,
                "percent": 38,
                "error": null,
                "subtitleFailed": false,
                "partialBytes": 10
            }
        })
    );
}

/// `EnqueueRequest.saveChat`은 없어도 된다(옛 호출은 채팅 없이 받는다).
#[test]
fn enqueue_request_save_chat_is_optional() {
    let base = json!({
        "url": "https://chzzk.naver.com/video/1",
        "content": {"kind": "video", "videoNo": 1},
        "title": "t", "channelName": "c", "channelId": null,
        "qualityId": "720p", "qualityLabel": "720p", "expectedKind": "progressive",
        "folder": null, "fileName": "a", "onExisting": "skip", "restart": false
    });
    let r: EnqueueRequest = serde_json::from_value(base.clone()).unwrap();
    assert!(!r.save_chat);
    let mut with = base;
    with["saveChat"] = json!(true);
    let r: EnqueueRequest = serde_json::from_value(with).unwrap();
    assert!(r.save_chat);
}

/// 도움말 앵커(`open_web_page`의 `anchor`): kebab-case 왕복, 닫힌 집합 밖은 거부.
#[test]
fn help_id_json_round_trips_and_rejects_unknown() {
    for id in HelpId::ALL {
        let v = to_json(&id);
        assert_eq!(v, json!(id.as_str()));
        assert_eq!(serde_json::from_value::<HelpId>(v).unwrap(), id);
    }
    assert_eq!(to_json(&HelpId::DiskFull), json!("disk-full"));
    assert_eq!(to_json(&HelpId::WindowsOldApp), json!("windows-old-app"));
    for bad in [
        "",
        "Editors",
        "editors ",
        "terms",
        "disk_full",
        "../privacy",
        "editors#x",
    ] {
        assert!(
            serde_json::from_value::<HelpId>(json!(bad)).is_err(),
            "{bad:?}"
        );
    }
}

/// Rust 집합 = `help/ids.json`의 `ids`(Worker `/help`가 h2 id로 다는 집합). 한쪽만 고치면 깨진다.
#[test]
fn help_id_set_matches_help_ids_json() {
    let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../help/ids.json");
    let raw: Value = serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
    let mut want: Vec<String> = raw["ids"]
        .as_array()
        .unwrap()
        .iter()
        .map(|v| v.as_str().unwrap().to_owned())
        .collect();
    let mut got: Vec<String> = HelpId::ALL.iter().map(|i| i.as_str().to_owned()).collect();
    want.sort();
    got.sort();
    assert_eq!(got, want);
}

/// 옛 설정 후보 JSON은 `cookiesOff`를 싣는다(app.md 구현 중 변경 130).
#[test]
fn legacy_candidate_json_carries_cookies_off() {
    let v = to_json(&chzzk_shell::dto::LegacyCandidate {
        dir: "d".into(),
        recent_count: 2,
        has_cookies: true,
        cookies_off: true,
    });
    assert_eq!(
        v,
        json!({"dir":"d","recentCount":2,"hasCookies":true,"cookiesOff":true})
    );
}

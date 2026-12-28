//! 시작 때 reconcile(app.md §7.1 표, §15-6). sidecar는 코어 `Sidecar::new` + `atomic_write`로 만든다.

use std::path::{Path, PathBuf};

use chzzk_core::download::part::{Sidecar, part_path, sidecar_path};
use chzzk_core::fsutil::atomic_write;
use chzzk_core::{ContentRef, PlaybackKind};
use chzzk_shell::JobId;
use chzzk_shell::dto::{ContentKindDto, JobStatus, OnExisting};
use chzzk_shell::jobs::{JobRecord, JobsFile, partial_bytes, reconcile};

fn record(id: u64, status: JobStatus, output: PathBuf) -> JobRecord {
    JobRecord {
        facts: Default::default(),
        recording_started_at: None,
        scheduled_at: None,
        embed_metadata: true,
        id: JobId(id),
        url: "u".into(),
        content: ContentRef::Video { video_no: 1 },
        title: "t".into(),
        channel_name: "c".into(),
        channel_id: None,
        kind: ContentKindDto::Video,
        quality_id: "720p".into(),
        quality_label: "720p".into(),
        expected_kind: PlaybackKind::LiveRewindHls,
        recording_id: None,
        output,
        on_existing: OnExisting::Overwrite,
        concurrency: 4,
        status,
        created_at: 1,
        finished_at: None,
        stopped_at: None,
        range: None,
        final_bytes: None,
        last_error: None,
        discard_on_start: false,
        output_replaced: false,
        partial_bytes: Some(999), // reconcile이 다시 채우는지 보려고 엉뚱한 값
        partial_total_bytes: None,
        missing: false,
        live_end: None,
        chat: None,
    }
}

/// `.part`(길이 `part_len`)와 sidecar(`committed_len`)를 만든다.
fn write_partial(output: &Path, sc: Option<Sidecar>, part_len: usize) {
    std::fs::write(part_path(output), vec![0u8; part_len]).unwrap();
    if let Some(sc) = sc {
        atomic_write(&sidecar_path(output), &serde_json::to_vec(&sc).unwrap()).unwrap();
    }
}

fn same_sidecar(committed: u64) -> Sidecar {
    let mut sc = Sidecar::new(
        ContentRef::Video { video_no: 1 },
        "720p",
        PlaybackKind::LiveRewindHls,
    );
    sc.committed_len = committed;
    sc
}

fn run(jobs: Vec<JobRecord>) -> Vec<JobRecord> {
    let mut f = JobsFile {
        v: 1,
        next_id: 100,
        jobs,
        ..JobsFile::default()
    };
    reconcile(&mut f);
    assert_eq!(f.next_id, 100);
    f.jobs
}

/// 1행: 앱이 꺼질 때 돌던·멈추던·기다리던 작업은 `interrupted`. 자동 재개하지 않는다.
#[test]
fn live_states_become_interrupted() {
    let dir = tempfile::tempdir().unwrap();
    let out = |n: &str| dir.path().join(n);
    write_partial(&out("a.mp4"), Some(same_sidecar(4096)), 5000);
    let got = run(vec![
        record(1, JobStatus::Running, out("a.mp4")),
        record(2, JobStatus::Pausing, out("b.mp4")),
        record(3, JobStatus::Queued, out("c.mp4")),
    ]);
    assert!(got.iter().all(|j| j.status == JobStatus::Interrupted));
    // 크래시 불변식: committed_len까지만 이어받는다(.part가 더 길어도)
    assert_eq!(got[0].partial_bytes, Some(4096));
    assert_eq!(got[1].partial_bytes, None);
    assert_eq!(got[2].partial_bytes, None);
}

/// 2행: 같은 작업의 `.part`·sidecar → 상태 유지, `committed_len`.
#[test]
fn stopped_with_same_job_partial_keeps_bytes() {
    let dir = tempfile::tempdir().unwrap();
    let mut jobs = Vec::new();
    for (i, st) in [JobStatus::Paused, JobStatus::Interrupted, JobStatus::Failed]
        .into_iter()
        .enumerate()
    {
        let o = dir.path().join(format!("{i}.mp4"));
        write_partial(&o, Some(same_sidecar(1234 + i as u64)), 2000);
        jobs.push(record(i as u64, st, o));
    }
    let got = run(jobs);
    assert_eq!(
        got.iter().map(|j| j.status).collect::<Vec<_>>(),
        [JobStatus::Paused, JobStatus::Interrupted, JobStatus::Failed]
    );
    assert_eq!(
        got.iter().map(|j| j.partial_bytes).collect::<Vec<_>>(),
        [Some(1234), Some(1235), Some(1236)]
    );
}

/// 3행: `.part`는 있는데 sidecar가 없거나·깨졌거나·다른 작업이면 `None`.
#[test]
fn partial_without_matching_sidecar_is_none() {
    let dir = tempfile::tempdir().unwrap();
    let o1 = dir.path().join("nosc.mp4");
    write_partial(&o1, None, 100);

    let o2 = dir.path().join("other.mp4");
    let mut other = same_sidecar(50);
    other.quality_id = "1080p".into();
    write_partial(&o2, Some(other), 100);

    let o3 = dir.path().join("kind.mp4");
    let mut kind = same_sidecar(50);
    kind.kind = PlaybackKind::Progressive;
    write_partial(&o3, Some(kind), 100);

    let o4 = dir.path().join("broken.mp4");
    write_partial(&o4, None, 100);
    std::fs::write(sidecar_path(&o4), b"{broken").unwrap();

    let got = run(vec![
        record(1, JobStatus::Paused, o1),
        record(2, JobStatus::Failed, o2),
        record(3, JobStatus::Interrupted, o3),
        record(4, JobStatus::Paused, o4),
    ]);
    assert!(got.iter().all(|j| j.partial_bytes.is_none()), "{got:?}");
}

/// 4행: `.part`가 없으면 `None`(sidecar만 남아 있어도).
#[test]
fn no_partial_is_none() {
    let dir = tempfile::tempdir().unwrap();
    let o = dir.path().join("a.mp4");
    atomic_write(
        &sidecar_path(&o),
        &serde_json::to_vec(&same_sidecar(10)).unwrap(),
    )
    .unwrap();
    let got = run(vec![
        record(1, JobStatus::Failed, o),
        record(2, JobStatus::Paused, dir.path().join("b.mp4")),
    ]);
    assert!(got.iter().all(|j| j.partial_bytes.is_none()));
}

/// 5행: 완료 작업의 파일은 여기서 보지 않는다(멈춘 드라이브가 앱을 뜨지 못하게 하지 않도록 연 뒤에 본다,
/// `library_files::LibraryFiles::check_completed_jobs`).
#[test]
fn completed_file_is_not_looked_at() {
    let dir = tempfile::tempdir().unwrap();
    let present = dir.path().join("p.mp4");
    std::fs::write(&present, b"x").unwrap();
    let mut gone = record(2, JobStatus::Completed, dir.path().join("gone.mp4"));
    gone.final_bytes = Some(10);
    let got = run(vec![record(1, JobStatus::Completed, present), gone]);
    assert!(got.iter().all(|j| !j.missing));
    assert_eq!(got[1].status, JobStatus::Completed);
    assert_eq!(got[1].final_bytes, Some(10));
    // 완료·건너뜀은 partial을 보지 않는다
    assert!(got.iter().all(|j| j.partial_bytes.is_none()));
}

#[test]
fn skipped_is_untouched() {
    let dir = tempfile::tempdir().unwrap();
    let got = run(vec![record(
        1,
        JobStatus::Skipped,
        dir.path().join("s.mp4"),
    )]);
    assert_eq!(got[0].status, JobStatus::Skipped);
    assert!(!got[0].missing);
    assert_eq!(got[0].partial_bytes, None);
}

/// "처음부터"로 표시된 작업은 옛 `.part`가 있어도 이어받을 것이 없다(다음 시작 때 지운다).
#[test]
fn discard_on_start_hides_partial() {
    let dir = tempfile::tempdir().unwrap();
    let o = dir.path().join("a.mp4");
    write_partial(&o, Some(same_sidecar(64)), 64);
    let mut r = record(1, JobStatus::Queued, o);
    r.discard_on_start = true;
    let got = run(vec![r]);
    assert_eq!(got[0].status, JobStatus::Interrupted);
    assert_eq!(got[0].partial_bytes, None);
    assert!(got[0].discard_on_start);
}

#[test]
fn partial_bytes_helper_matches_table() {
    let dir = tempfile::tempdir().unwrap();
    let o = dir.path().join("a.mp4");
    let r = record(1, JobStatus::Paused, o.clone());
    assert_eq!(partial_bytes(&r), None);
    write_partial(&o, Some(same_sidecar(7)), 7);
    assert_eq!(partial_bytes(&r), Some(7));
}

/// sidecar `committed_len`보다 짧은 `.part`는 그 sidecar의 파일이 아니다(코어 `resume`이 둘 다 지운다). 받은 부분으로 세지 않는다.
/// 완료 뒤 sidecar 삭제에 실패해 남은 녹화 sidecar 옆에 빈 `.part`가 새로 생겨도, 끝난 옛 기록이 [이어받기]로 되살아나 경로를
/// 잡지 않는다(Codex PR #113 확인).
#[test]
fn part_shorter_than_committed_is_not_partial() {
    let dir = tempfile::tempdir().unwrap();
    let out = dir.path().join("a.mp4");
    write_partial(&out, Some(same_sidecar(4096)), 0);
    let got = run(vec![record(1, JobStatus::Failed, out.clone())]);
    assert_eq!(got[0].partial_bytes, None);
    // 대조: 같은 길이면 받은 부분이다
    write_partial(&out, Some(same_sidecar(4096)), 4096);
    let got = run(vec![record(1, JobStatus::Failed, out)]);
    assert_eq!(got[0].partial_bytes, Some(4096));
}

/// sidecar를 읽지 못하면(없음·깨짐이 아닌 읽기 오류) 받은 부분이 없는 것이 아니라 모르는 것이다. 불러올 때도 `.part` 길이를
/// 받은 부분으로 두어, 실패한 녹화가 경로를 잡고 [처음부터]가 막힌다(Codex PR #113 2회차 ④). 없음·깨짐은 그대로 `None`이다.
#[test]
fn unreadable_sidecar_is_unknown_not_none() {
    let dir = tempfile::tempdir().unwrap();
    let out = dir.path().join("a.mp4");
    write_partial(&out, None, 48);
    // 같은 자리에 폴더: 읽기 오류(세 OS 공통)
    std::fs::create_dir(sidecar_path(&out)).unwrap();
    let got = run(vec![record(1, JobStatus::Failed, out.clone())]);
    assert_eq!(got[0].partial_bytes, Some(48));
    // 대조: 없음·깨짐은 받은 부분이 없다
    std::fs::remove_dir(sidecar_path(&out)).unwrap();
    let got = run(vec![record(1, JobStatus::Failed, out.clone())]);
    assert_eq!(got[0].partial_bytes, None);
    std::fs::write(sidecar_path(&out), b"{not json").unwrap();
    let got = run(vec![record(1, JobStatus::Failed, out)]);
    assert_eq!(got[0].partial_bytes, None);
}

// ---------------------------------------------------------------------------
// 채팅(④-4, chat.md §4.2 "앱을 다시 열 때")
// ---------------------------------------------------------------------------

fn with_chat(mut r: JobRecord, phase: chzzk_shell::chat::ChatPhase) -> JobRecord {
    let mut c = chzzk_shell::chat::ChatState::waiting(
        chzzk_core::chat::SubtitleFormat::Ass,
        OnExisting::Skip,
    );
    c.phase = phase;
    c.partial_bytes = Some(999);
    r.chat = Some(c);
    r
}

#[test]
fn chat_reconcile_table() {
    use chzzk_shell::chat::ChatPhase as P;
    let dir = tempfile::tempdir().unwrap();
    let out = |n: &str| dir.path().join(format!("{n}.mp4"));
    let mut file = JobsFile {
        v: 1,
        next_id: 10,
        jobs: vec![
            with_chat(record(1, JobStatus::Completed, out("a")), P::Running),
            with_chat(record(2, JobStatus::Completed, out("b")), P::Waiting),
            with_chat(record(3, JobStatus::Paused, out("c")), P::Waiting),
            with_chat(record(4, JobStatus::Completed, out("d")), P::Paused),
            with_chat(record(5, JobStatus::Completed, out("e")), P::Completed),
        ],
        ..JobsFile::default()
    };
    // d에만 받다 만 채팅 파일이 있다(sidecar 없음 → .part 길이)
    let rec_d = chzzk_core::naming::sibling_path(&out("d"), ".chat.jsonl");
    std::fs::write(part_path(&rec_d), b"{}\n{}\n").unwrap();
    reconcile(&mut file);
    let got: Vec<(P, Option<u64>)> = file
        .jobs
        .iter()
        .map(|j| {
            let c = j.chat.as_ref().unwrap();
            (c.phase, c.partial_bytes)
        })
        .collect();
    assert_eq!(
        got,
        vec![
            (P::Interrupted, None),
            (P::Interrupted, None),
            (P::Waiting, None),
            (P::Paused, Some(6)),
            (P::Completed, None),
        ]
    );
}

/// UI 개편 M8b(DC-55 (2) 재시작 경우): reconcile이 받은 부분과 함께 그 `.part`의 총량을 채운다. 저장하지 않는 값이라 재시작
/// 뒤 진행률이 없는 멈춘·실패 행이 받은 만큼 막대를 남긴다.
/// progressive = sidecar `totalLen`, 빠른 다시보기 = 받은 바이트 × 전체 조각 / 받은 조각(구간이면 구간 기준), 생방송·모름 = None
#[test]
fn reconcile_fills_partial_total_bytes() {
    use chzzk_core::download::part::{HlsRange, HlsState, PdRange, ProgressiveState};
    use chzzk_shell::jobs::partial_total_bytes;
    let dir = tempfile::tempdir().unwrap();
    let out = |n: &str| dir.path().join(n);

    // progressive: 서버가 준 전체 길이
    let mut prog = Sidecar::new(
        ContentRef::Video { video_no: 1 },
        "720p",
        PlaybackKind::Progressive,
    );
    prog.committed_len = 2500;
    prog.progressive = Some(ProgressiveState {
        total_len: Some(10_000),
    });
    write_partial(&out("p.mp4"), Some(prog.clone()), 2500);
    let mut p = record(1, JobStatus::Paused, out("p.mp4"));
    p.expected_kind = PlaybackKind::Progressive;
    // 서버가 길이를 주지 않은 progressive: 모름
    prog.progressive = Some(ProgressiveState { total_len: None });
    write_partial(&out("prog-unknown.mp4"), Some(prog), 2500);
    let mut prog_unknown = record(2, JobStatus::Failed, out("prog-unknown.mp4"));
    prog_unknown.expected_kind = PlaybackKind::Progressive;

    // 일반 영상의 구간: 원본(9 MB)이 아니라 결과 파일의 크기
    let mut cut = Sidecar::new(
        ContentRef::Video { video_no: 1 },
        "720p",
        PlaybackKind::Progressive,
    );
    cut.v = 2;
    cut.committed_len = 700;
    cut.progressive = Some(ProgressiveState {
        total_len: Some(3_000),
    });
    cut.pd_range = Some(PdRange {
        start_ms: 1000,
        end_ms: Some(2000),
        src_len: 9_000_000,
        index_len: 500,
        index_crc: 1,
        data_start: 4_000_000,
        data_end: 4_002_500,
        head_len: 500,
        head_crc: 2,
    });
    write_partial(&out("cut.mp4"), Some(cut), 700);
    let mut cut = record(7, JobStatus::Paused, out("cut.mp4"));
    cut.expected_kind = PlaybackKind::Progressive;
    cut.range = Some(chzzk_core::TimeRange {
        start_ms: 1000,
        end_ms: Some(2000),
    });

    // HLS 전체: 40조각 중 10조각 = 1000바이트 → 4000
    let mut hls = same_sidecar(1000);
    hls.hls = Some(HlsState {
        next_index: 10,
        segment_count: 40,
        ..Default::default()
    });
    write_partial(&out("h.mp4"), Some(hls), 1000);
    // HLS 구간: 조각 20..30 중 5조각 받음(next 25) = 600바이트 → 1200
    let mut ranged = same_sidecar(600);
    ranged.v = 2;
    ranged.hls = Some(HlsState {
        next_index: 25,
        segment_count: 40,
        range: Some(HlsRange {
            first: 20,
            last_excl: 30,
            start_ms: 1000,
            end_ms: Some(2000),
        }),
        ..Default::default()
    });
    write_partial(&out("r.mp4"), Some(ranged), 600);
    let mut r = record(3, JobStatus::Interrupted, out("r.mp4"));
    r.range = Some(chzzk_core::TimeRange {
        start_ms: 1000,
        end_ms: Some(2000),
    });
    // HLS에서 아직 받은 조각이 없다(init만): 모름
    let mut zero = same_sidecar(300);
    zero.hls = Some(HlsState {
        next_index: 0,
        segment_count: 40,
        ..Default::default()
    });
    write_partial(&out("z.mp4"), Some(zero), 300);

    let got = run(vec![
        p,
        prog_unknown,
        record(4, JobStatus::Failed, out("h.mp4")),
        r,
        record(5, JobStatus::Paused, out("z.mp4")),
        // `.part`가 없다: 받은 양도 총량도 없다
        record(6, JobStatus::Paused, out("none.mp4")),
        cut,
    ]);
    let pairs: Vec<_> = got
        .iter()
        .map(|j| (j.partial_bytes, j.partial_total_bytes))
        .collect();
    assert_eq!(
        pairs,
        vec![
            (Some(2500), Some(10_000)),
            (Some(2500), None),
            (Some(1000), Some(4000)),
            (Some(600), Some(1200)),
            (Some(300), None),
            (None, None),
            (Some(700), Some(3_000)),
        ]
    );
    // DTO에 그대로 실린다
    assert_eq!(got[0].to_dto(None).partial_total_bytes, Some(10_000));
    assert_eq!(got[5].to_dto(None).partial_total_bytes, None);
    // 받기를 다시 시작하면(clear_partial) 둘 다 비운다
    let mut j = got[0].clone();
    j.clear_partial();
    assert_eq!((j.partial_bytes, j.partial_total_bytes), (None, None));
    j.refresh_partial();
    assert_eq!(partial_total_bytes(&j), Some(10_000));
    assert_eq!(j.partial_total_bytes, Some(10_000));
}

/// 생방송 `.part`는 총량이 없다(막대 없음, ADR-0025)
#[test]
fn live_partial_has_no_total() {
    use chzzk_core::download::part::HlsState;
    let dir = tempfile::tempdir().unwrap();
    let o = dir.path().join("l.ts");
    let mut sc = Sidecar::new(
        ContentRef::Video { video_no: 1 },
        "720p",
        PlaybackKind::Live,
    );
    sc.committed_len = 5000;
    sc.recording_id = Some("rec".into());
    sc.hls = Some(HlsState {
        next_index: 3,
        segment_count: 3,
        init_len: 100,
        ..Default::default()
    });
    write_partial(&o, Some(sc), 5000);
    let mut r = record(1, JobStatus::Failed, o);
    r.expected_kind = PlaybackKind::Live;
    r.recording_id = Some("rec".into());
    let got = run(vec![r]);
    assert_eq!(got[0].partial_bytes, Some(5000));
    assert_eq!(got[0].partial_total_bytes, None);
}

/// AC-F7-03(f7 DC-F7.6·F7.7): 예약의 reconcile 표(합성 시각). 시각 전 → queued + 예약 그대로, 유예 안 → queued + 예약
/// 그대로(첫 틱이 푼다), 유예 넘음 → paused + 예약 유지, 예약 없는 queued → 현행 interrupted. 놓친 예약(paused + 예약)은
/// 그대로이고, 그 밖 상태에 남은 예약(손으로 고친 파일)은 지운다.
#[test]
fn scheduled_rows() {
    use chzzk_shell::jobs::{ScheduleVerdict, reconcile_at, schedule_verdict};
    let dir = tempfile::tempdir().unwrap();
    let now: u64 = 1_800_000_000;
    let min = 60;
    let row = |id, status, at: Option<u64>| {
        let mut r = record(id, status, dir.path().join(format!("{id}.mp4")));
        r.scheduled_at = at;
        r
    };
    let mut f = JobsFile {
        v: 1,
        next_id: 100,
        jobs: vec![
            row(1, JobStatus::Queued, Some(now + 1)),
            row(2, JobStatus::Queued, Some(now)),
            row(3, JobStatus::Queued, Some(now - 13 * min)),
            row(4, JobStatus::Queued, Some(now - 15 * min)),
            row(5, JobStatus::Queued, Some(now - 16 * min)),
            row(6, JobStatus::Queued, None),
            row(7, JobStatus::Paused, Some(now - 3 * 3600)),
            row(8, JobStatus::Failed, Some(now - 3 * 3600)),
            row(9, JobStatus::Running, Some(now + 60)),
        ],
        ..JobsFile::default()
    };
    reconcile_at(&mut f, now);
    let got: Vec<(JobStatus, Option<u64>, Option<u64>)> = f
        .jobs
        .iter()
        .map(|j| (j.status, j.scheduled_at, j.stopped_at))
        .collect();
    assert_eq!(
        got,
        vec![
            (JobStatus::Queued, Some(now + 1), None),
            (JobStatus::Queued, Some(now), None),
            (JobStatus::Queued, Some(now - 13 * min), None),
            (JobStatus::Queued, Some(now - 15 * min), None),
            (JobStatus::Paused, Some(now - 16 * min), Some(now)),
            (JobStatus::Interrupted, None, Some(now)),
            (JobStatus::Paused, Some(now - 3 * 3600), None),
            (JobStatus::Failed, None, None),
            (JobStatus::Interrupted, None, Some(now)),
        ]
    );
    // 틱과 reconcile이 같은 함수로 가른다: 경계 표
    for (at, want) in [
        (now + 1, ScheduleVerdict::Wait),
        (now, ScheduleVerdict::Release),
        (now - 13 * min, ScheduleVerdict::Release),
        (now - 15 * min, ScheduleVerdict::Release),
        (now - 15 * min - 1, ScheduleVerdict::Missed),
        (now - 16 * min, ScheduleVerdict::Missed),
    ] {
        assert_eq!(schedule_verdict(at, now), want, "{at}");
    }
    // 아주 먼 과거(0)에서도 넘치지 않는다
    assert_eq!(schedule_verdict(0, u64::MAX), ScheduleVerdict::Missed);
}

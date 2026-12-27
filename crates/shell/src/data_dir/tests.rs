//! 모두 임시 폴더에서 돈다. 중단은 틈새(`Hook`)에서 패닉해 흉내 낸다(잠금은 풀리고 파일은 그대로 남는다).

use super::*;
use std::collections::BTreeMap;
use std::panic::{AssertUnwindSafe, catch_unwind};

const ID: &str = "io.example.app";
const SHORT: Duration = Duration::from_millis(120);

struct Env {
    _tmp: tempfile::TempDir,
    c: Candidates,
}

impl Env {
    fn new() -> Self {
        let tmp = tempfile::tempdir().unwrap();
        let c = windows_candidates(&tmp.path().join("Roaming"), &tmp.path().join("Local"), ID);
        Env { _tmp: tmp, c }
    }

    /// 옛 버전을 쓰던 사용자
    fn existing_user() -> Self {
        let e = Env::new();
        for (n, b) in user_files() {
            e.put_old(n, b);
        }
        e.put_old("cli.lock", "");
        e.put_old("app.lock", "");
        put(&e.c.old.local_data.join("EBWebView/Default/x"), "web");
        put(&e.c.old.log.join("chzzk-downloader.a.log"), "log a");
        e
    }

    fn put_old(&self, name: &str, body: &str) {
        put(&self.c.old.data.join(name), body);
    }
    fn put_new(&self, name: &str, body: &str) {
        put(&self.c.new.data.join(name), body);
    }
    fn old(&self, name: &str) -> Option<String> {
        std::fs::read_to_string(self.c.old.data.join(name)).ok()
    }
    fn new_(&self, name: &str) -> Option<String> {
        std::fs::read_to_string(self.c.new.data.join(name)).ok()
    }
    fn run(&self) -> Resolution {
        self.run_with(&mut |_| Ok(()))
    }
    fn run_with(&self, hook: Hook<'_>) -> Resolution {
        let r = resolve_using(&self.c, SHORT, hook);
        let want = match r.chosen {
            Chosen::New => &self.c.new,
            Chosen::Old => &self.c.old,
        };
        assert_eq!(&r.layout, want);
        r
    }
    /// `at`에서 죽는다. 그 자리에 닿지 않으면 실패한다.
    fn die_at(&self, at: &Step) {
        let r = catch_unwind(AssertUnwindSafe(|| {
            self.run_with(&mut |s| {
                if s == *at {
                    std::panic::resume_unwind(Box::new("죽음"));
                }
                Ok(())
            })
        }));
        assert!(r.is_err(), "{at:?}에 닿지 않았다");
    }
    fn assert_new_has_user_files(&self) {
        for (n, b) in user_files() {
            assert_eq!(self.new_(n).as_deref(), Some(b), "{n}");
        }
    }
    fn assert_old_gone(&self) {
        assert!(!self.c.old.data.exists(), "옛 data가 남았다");
        assert!(!self.c.old.local_data.exists(), "옛 Local이 남았다");
    }
}

fn user_files() -> [(&'static str, &'static str); 7] {
    [
        (".window-state.json", "{\"w\":1}"),
        ("credentials.json", "cookie-secret"),
        ("jobs.json", "[1,2]"),
        ("library.json", "{\"v\":1,\"records\":[]}"),
        ("memo.txt", "모르는 파일"),
        ("session.json", "token-secret"),
        ("settings.json", "{\"v\":2}"),
    ]
}

fn put(p: &Path, body: &str) {
    std::fs::create_dir_all(p.parent().unwrap()).unwrap();
    std::fs::write(p, body).unwrap();
}

fn tree(root: &Path) -> BTreeMap<PathBuf, Vec<u8>> {
    let mut out = BTreeMap::new();
    let Ok(d) = std::fs::read_dir(root) else {
        return out;
    };
    for e in d {
        let p = e.unwrap().path();
        if p.is_dir() {
            out.extend(tree(&p));
        } else {
            let b = std::fs::read(&p).unwrap();
            out.insert(p, b);
        }
    }
    out
}

fn hold(e: &Env, name: &str) -> FileLock {
    std::fs::create_dir_all(&e.c.old.data).unwrap();
    FileLock::try_acquire(&e.c.old.data.join(name))
        .unwrap()
        .unwrap()
}

#[test]
fn windows_layout() {
    let c = windows_candidates(Path::new("R"), Path::new("L"), ID);
    let (r, l) = (Path::new("R"), Path::new("L"));
    assert_eq!(c.old.config, r.join(ID));
    assert_eq!(c.old.data, r.join(ID));
    assert_eq!(c.old.local_data, l.join(ID));
    assert_eq!(c.old.log, l.join(ID).join("logs"));
    let name = "VOD Clip Downloader";
    assert_eq!(c.new.config, r.join(name));
    assert_eq!(c.new.data, r.join(name));
    assert_eq!(c.new.local_data, l.join(name).join("User Data"));
    assert_eq!(c.new.log, l.join(name).join("logs"));
    assert_eq!(c.new.cache, l.join(name).join("cache"));
}

/// 받은 기록은 사용자 상태 파일이다: 커도 옮기고, 쓰다 만 임시 파일은 옮기지 않는다
#[test]
fn library_is_a_user_state_file() {
    let e = Env::existing_user();
    let f = std::fs::File::create(e.c.old.data.join("library.json")).unwrap();
    f.set_len(UNKNOWN_FILE_MAX + 1).unwrap();
    drop(f);
    e.put_old("library.json.Ab12Cd.tmp", "half");
    let r = e.run();
    assert_eq!(r.report.reason, Reason::Migrated);
    let new = std::fs::metadata(e.c.new.data.join("library.json")).unwrap();
    assert_eq!(new.len(), UNKNOWN_FILE_MAX + 1);
    assert!(e.new_("library.json.Ab12Cd.tmp").is_none());
    e.assert_old_gone();
}

/// 제거기의 앱 데이터 지우기는 이름을 하나씩 적는다. 새 파일을 빠뜨리면 지우기를 골라도 남는다
#[test]
fn uninstaller_removes_every_app_file() {
    let nsi = include_str!("../../../../app/src-tauri/windows/installer.nsi");
    for name in ESSENTIAL_FILES.iter().chain(&OTHER_APP_FILES) {
        assert!(
            nsi.contains(&format!("CUI_DEL_DATA \"${{dir}}\" \"{name}\""))
                || nsi.contains(&format!("\\${{DATADIRNAME}}\" \"{name}\"")),
            "제거기 목록에 {name}이 없다"
        );
    }
}

#[test]
fn fresh_user_uses_new_and_never_creates_old() {
    let e = Env::new();
    assert!(!migration_completed(&e.c.new.data));
    let r = e.run();
    assert_eq!((r.chosen, r.report.reason), (Chosen::New, Reason::Fresh));
    assert!(migration_completed(&e.c.new.data));
    assert!(!e.c.old.data.exists());
    let r = e.run();
    assert_eq!(r.report.reason, Reason::AlreadyDone);
    assert!(!r.report.cleanup_deferred);
    assert!(!e.c.old.data.exists());
}

#[test]
fn migrates_and_removes_old() {
    let e = Env::existing_user();
    e.put_old("session.json.Ab12Cd.tmp", "token-secret-old");
    let mut order = Vec::new();
    let r = e.run_with(&mut |s| {
        if let Step::BeforeRemove(n) = s {
            order.push(n);
        }
        Ok(())
    });
    assert_eq!((r.chosen, r.report.reason), (Chosen::New, Reason::Migrated));
    assert_eq!(r.report.copied, 7);
    assert_eq!(r.report.logs_moved, 1);
    assert!(!r.report.secrets_left && !r.report.cleanup_deferred);
    assert_eq!(
        order[..3],
        [
            "session.json",
            "session.json.Ab12Cd.tmp",
            "credentials.json"
        ]
    );
    e.assert_new_has_user_files();
    e.assert_old_gone();
    assert!(e.new_("app.lock").is_none() && e.new_("cli.lock").is_none());
    assert!(e.new_("session.json.Ab12Cd.tmp").is_none());
    assert_eq!(
        std::fs::read_to_string(e.c.new.log.join("chzzk-downloader.a.log")).unwrap(),
        "log a"
    );
    // 보고에 내용·이름·해시가 없다
    let text = format!("{} {:?}", r.report, r.report);
    for w in ["-secret", "session.json", "credentials", ID] {
        assert!(!text.contains(w), "{text}");
    }
}

/// 어느 단계에서 죽어도 다음 실행이 같은 결과에 닿는다. 표식 전에는 옛 원본이 그대로다.
#[test]
fn restart_after_death_at_every_step() {
    let mut steps = Vec::new();
    Env::existing_user().run_with(&mut |s| {
        steps.push(s);
        Ok(())
    });
    assert!(steps.len() > 20, "{steps:?}");
    let done = steps.iter().position(|s| *s == Step::Done).unwrap();
    for (i, s) in steps.iter().enumerate() {
        let e = Env::existing_user();
        let before = tree(&e.c.old.data);
        e.die_at(s);
        assert_eq!(migration_completed(&e.c.new.data), i >= done, "{s:?}");
        if i < done {
            assert_eq!(tree(&e.c.old.data), before, "{s:?}");
        }
        let r = e.run();
        assert_eq!(r.chosen, Chosen::New, "{s:?}");
        let want = if i < done {
            Reason::Migrated
        } else {
            Reason::AlreadyDone
        };
        assert_eq!(r.report.reason, want, "{s:?}");
        e.assert_new_has_user_files();
        e.assert_old_gone();
    }
}

/// 중단된 뒤 옛 데이터가 바뀌면 찌꺼기가 아니라 옛 원본이 이긴다. 두 번 중단돼도 같다.
#[test]
fn leftovers_of_interrupted_copy_lose_to_changed_old() {
    let e = Env::existing_user();
    e.die_at(&Step::BeforeDone);
    e.put_old("jobs.json", "[3]");
    e.die_at(&Step::CopyingMarked);
    e.put_old("jobs.json", "[4]");
    // 그 사이 로그아웃했다
    std::fs::remove_file(e.c.old.data.join("session.json")).unwrap();
    // 쓰다 죽은 임시 파일
    e.put_new("settings.json.Zz9xY0.tmp", "half");
    let r = e.run();
    assert_eq!(r.report.reason, Reason::Migrated);
    assert_eq!(e.new_("jobs.json").as_deref(), Some("[4]"));
    assert!(e.new_("session.json").is_none(), "로그아웃이 되살아났다");
    assert!(e.new_("settings.json.Zz9xY0.tmp").is_none());
    e.assert_old_gone();
}

#[test]
fn copy_failure_keeps_old_untouched() {
    for at in [
        Step::CopyingMarked,
        Step::BeforeCopy("jobs.json".into()),
        Step::Copied("session.json".into()),
        Step::BeforeDone,
    ] {
        let e = Env::existing_user();
        let before = (tree(&e.c.old.data), tree(&e.c.old.local_data));
        let r = e.run_with(&mut |s| {
            if s == at {
                return Err(ErrorKind::StorageFull.into());
            }
            Ok(())
        });
        assert_eq!(
            (r.chosen, r.report.reason),
            (Chosen::Old, Reason::CopyFailed)
        );
        assert_eq!(r.report.error.unwrap().1, ErrorKind::StorageFull);
        assert_eq!((tree(&e.c.old.data), tree(&e.c.old.local_data)), before);
        assert!(!migration_completed(&e.c.new.data));
        // 새 폴더에 로그인 비밀을 비롯한 사본을 두고 가지 않는다
        assert!(!r.report.cleanup_deferred);
        for (n, _) in user_files() {
            assert!(e.new_(n).is_none(), "{at:?}: {n}");
        }
        // 옛 폴더로 계속 쓴 뒤 다음 실행이 새 내용으로 옮긴다
        e.put_old("jobs.json", "[9]");
        assert_eq!(e.run().report.reason, Reason::Migrated);
        assert_eq!(e.new_("jobs.json").as_deref(), Some("[9]"));
    }
}

/// 실제 쓰기 실패: 대상 이름이 폴더로 막혀 있다.
#[test]
fn real_write_failure_keeps_old() {
    let e = Env::existing_user();
    std::fs::create_dir_all(e.c.new.data.join(".window-state.json")).unwrap();
    let r = e.run();
    assert_eq!(
        (r.chosen, r.report.reason),
        (Chosen::Old, Reason::CopyFailed)
    );
    assert_eq!(e.old("session.json").as_deref(), Some("token-secret"));
    assert!(e.new_("credentials.json").is_none() && e.new_("session.json").is_none());
}

/// 앞서 죽은 이전이 남긴 사본도 다음 이전이 실패하면 지운다. 우리가 놓지 않은 내용은 두고 간다.
#[test]
fn failure_after_death_discards_earlier_copies() {
    let e = Env::existing_user();
    e.die_at(&Step::BeforeDone);
    assert!(e.new_("session.json").is_some());
    e.put_new("memo.txt", "다른 내용");
    let r = e.run_with(&mut |s| match s {
        Step::CopyingMarked => Err(ErrorKind::StorageFull.into()),
        _ => Ok(()),
    });
    assert_eq!(r.report.reason, Reason::CopyFailed);
    assert!(e.new_("session.json").is_none() && e.new_("credentials.json").is_none());
    assert_eq!(e.new_("memo.txt").as_deref(), Some("다른 내용"));
    // 옛 폴더에서 로그아웃하면 다음 이전 뒤에도 로그아웃이다
    std::fs::remove_file(e.c.old.data.join("session.json")).unwrap();
    assert_eq!(e.run().report.reason, Reason::Migrated);
    assert!(e.new_("session.json").is_none());
}

#[test]
fn unusable_folders_choose_old_without_marker() {
    // 새 폴더 자리에 파일이 있다
    let e = Env::existing_user();
    put(&e.c.new.data, "file");
    assert_eq!(e.run().report.reason, Reason::NewUnavailable);
    assert!(e.old("jobs.json").is_some());
    // 옛 폴더 자리가 폴더가 아니라 읽을 수 없다: 새 사용자로 보지 않는다
    let e = Env::new();
    put(&e.c.old.data, "file");
    let r = e.run();
    assert_eq!(
        (r.chosen, r.report.reason),
        (Chosen::Old, Reason::OldUnreadable)
    );
    assert!(!migration_completed(&e.c.new.data));
}

/// 옛 GUI(`app.lock`)·CLI(`cli.lock`)가 실행 중이면 옛 배치 전체를 쓴다.
#[test]
fn old_version_running_keeps_old() {
    for name in ["app.lock", "cli.lock"] {
        let e = Env::existing_user();
        let held = hold(&e, name);
        let r = e.run();
        assert_eq!((r.chosen, r.report.reason), (Chosen::Old, Reason::OldInUse));
        assert!(!migration_completed(&e.c.new.data));
        assert!(e.old("jobs.json").is_some() && e.c.old.log.exists());
        drop(held);
        assert_eq!(e.run().report.reason, Reason::Migrated);
        e.assert_old_gone();
    }
}

/// 옛 GUI가 첫 실행 중이라 잠금 파일만 있을 때 새 사용자로 확정하지 않는다.
#[test]
fn old_first_run_in_progress_is_not_fresh() {
    let e = Env::new();
    let held = hold(&e, "app.lock");
    assert_eq!(e.run().report.reason, Reason::OldInUse);
    e.put_old("settings.json", "{}");
    drop(held);
    assert_eq!(e.run().report.reason, Reason::Migrated);
    assert_eq!(e.new_("settings.json").as_deref(), Some("{}"));
    // 잠금 파일만 남은 폴더는 새 사용자이고 폴더도 치운다
    let e = Env::new();
    drop(hold(&e, "app.lock"));
    assert_eq!(e.run().report.reason, Reason::Fresh);
    assert!(!e.c.old.data.exists());
}

/// 정리하는 동안 옛 잠금을 쥐고 있다(옛 버전이 그 틈에 세션을 읽지 못한다).
#[test]
fn removal_happens_under_old_locks() {
    let e = Env::existing_user();
    let mut seen = 0;
    e.run_with(&mut |s| {
        if matches!(s, Step::BeforeRemove(_) | Step::BeforeLocal) {
            seen += 1;
            for n in OLD_LOCK_FILES {
                assert!(
                    FileLock::try_acquire(&e.c.old.data.join(n))
                        .unwrap()
                        .is_none()
                );
            }
        }
        Ok(())
    });
    assert!(seen > 1);
}

#[test]
fn two_new_versions_start_together() {
    let e = Env::existing_user();
    let results: Vec<Resolution> = std::thread::scope(|s| {
        let hs: Vec<_> = (0..4)
            .map(|_| {
                s.spawn(|| {
                    resolve_using(&e.c, Duration::from_secs(20), &mut |s| {
                        if matches!(s, Step::BeforeCopy(_)) {
                            std::thread::sleep(Duration::from_millis(20));
                        }
                        Ok(())
                    })
                })
            })
            .collect();
        hs.into_iter().map(|h| h.join().unwrap()).collect()
    });
    assert!(
        results.iter().all(|r| r.chosen == Chosen::New),
        "{results:?}"
    );
    let migrated = results
        .iter()
        .filter(|r| r.report.reason == Reason::Migrated)
        .count();
    assert_eq!(migrated, 1);
    e.assert_new_has_user_files();
    e.assert_old_gone();
}

/// 기다림 상한을 넘기면 옛 배치이고, 정리만 하는 중이면 기다리지 않는다.
#[test]
fn waiting_for_other_new_version() {
    let e = Env::existing_user();
    std::fs::create_dir_all(&e.c.new.data).unwrap();
    let held = FileLock::try_acquire(&e.c.new.data.join(MIGRATE_LOCK_FILE))
        .unwrap()
        .unwrap();
    let r = e.run();
    assert_eq!(
        (r.chosen, r.report.reason),
        (Chosen::Old, Reason::WaitTimedOut)
    );
    assert!(!migration_completed(&e.c.new.data));
    write_marker(&e.c.new.data, State::Done, &[]).unwrap();
    // 옛 app.lock을 쥔 뒤의 재확인이 이것을 본다
    assert!(migration_completed(&e.c.new.data));
    let r = e.run();
    assert_eq!(
        (r.chosen, r.report.reason),
        (Chosen::New, Reason::AlreadyDone)
    );
    assert!(r.report.cleanup_deferred);
    assert!(e.old("jobs.json").is_some());
    drop(held);
}

/// 표식 뒤 지우기 실패: 시작은 되고, 새 세션이 갱신된 뒤에도 다음 실행이 낡은 옛 세션을 지운다.
#[test]
fn failed_removal_is_retried_after_session_changed() {
    let e = Env::existing_user();
    let r = e.run_with(&mut |s| match s {
        Step::BeforeRemove(_) => Err(ErrorKind::PermissionDenied.into()),
        _ => Ok(()),
    });
    assert_eq!((r.chosen, r.report.reason), (Chosen::New, Reason::Migrated));
    assert!(r.report.cleanup_deferred && r.report.secrets_left);
    assert_eq!(r.report.left, 7);
    e.put_new("session.json", "token-refreshed");
    // 옛 버전이 떠 있는 동안에는 건드리지 않는다
    let held = hold(&e, "app.lock");
    let r = e.run();
    assert_eq!(r.chosen, Chosen::New);
    assert!(r.report.cleanup_deferred);
    assert!(e.old("session.json").is_some());
    drop(held);
    let r = e.run();
    assert_eq!(r.report.removed, 7);
    assert_eq!(e.new_("session.json").as_deref(), Some("token-refreshed"));
    e.assert_old_gone();
}

/// 정리가 미뤄진 사이 새 폴더의 파일이 사라졌으면 옛것이 마지막 사본이다. 로그인 비밀만 지운다.
#[test]
fn last_copy_is_never_removed() {
    let e = Env::existing_user();
    e.run_with(&mut |s| match s {
        Step::BeforeRemove(_) => Err(ErrorKind::PermissionDenied.into()),
        _ => Ok(()),
    });
    for n in ["jobs.json", "settings.json", "session.json"] {
        std::fs::remove_file(e.c.new.data.join(n)).unwrap();
    }
    // 같은 이름의 폴더는 사본이 아니다
    std::fs::create_dir(e.c.new.data.join("jobs.json")).unwrap();
    let r = e.run();
    assert_eq!((r.chosen, r.report.removed), (Chosen::New, 5));
    assert_eq!(e.old("jobs.json").as_deref(), Some("[1,2]"));
    assert_eq!(e.old("settings.json").as_deref(), Some("{\"v\":2}"));
    assert_eq!(e.old("session.json"), None);
    assert_eq!(e.old("credentials.json"), None);
}

/// 쓰기 확인은 이미 있는 파일을 건드리지 않고, 실제로 써 보지 못했으면 성공으로 치지 않는다.
#[test]
fn write_probe_needs_a_real_write() {
    let tmp = tempfile::tempdir().unwrap();
    let name = |n: u32| {
        tmp.path()
            .join(format!(".write-test-{}-{n}", std::process::id()))
    };
    put(&name(0), "사용자 것");
    ensure_writable(tmp.path()).unwrap();
    assert_eq!(tree(tmp.path()).len(), 1);
    for n in 1..8 {
        put(&name(n), "사용자 것");
    }
    assert!(ensure_writable(tmp.path()).is_err());
    assert_eq!(tree(tmp.path()).len(), 8);
}

/// 이전 뒤 옛 버전을 다시 쓴 데이터는 합치지도 지우지도 않는다.
#[test]
fn data_recreated_by_old_version_is_left_alone() {
    let e = Env::existing_user();
    e.run();
    e.put_old("jobs.json", "[\"old again\"]");
    e.put_old("session.json", "another-login");
    let r = e.run();
    assert_eq!(
        (r.chosen, r.report.reason),
        (Chosen::New, Reason::AlreadyDone)
    );
    assert_eq!((r.report.removed, r.report.left), (0, 2));
    assert!(r.report.secrets_left);
    assert_eq!(e.old("jobs.json").as_deref(), Some("[\"old again\"]"));
    assert_eq!(e.old("session.json").as_deref(), Some("another-login"));
    assert!(
        e.old("app.lock").is_none(),
        "지울 것이 없으면 잠그지 않는다"
    );
    e.assert_new_has_user_files();
}

#[test]
fn subfolders_and_foreign_entries_survive() {
    let e = Env::existing_user();
    e.put_old("downloads/video.mp4", "video");
    put(&e.c.old.local_data.join("other/keep.txt"), "keep");
    let r = e.run();
    assert_eq!(r.report.reason, Reason::Migrated);
    assert_eq!(r.report.left, 1);
    assert_eq!(e.old("downloads/video.mp4").as_deref(), Some("video"));
    assert!(e.new_("downloads/video.mp4").is_none());
    // 루트의 모르는 파일은 내용 그대로 새 폴더로 간다
    assert_eq!(e.new_("memo.txt").as_deref(), Some("모르는 파일"));
    assert!(e.c.old.local_data.join("other/keep.txt").exists());
    assert!(!e.c.old.local_data.join("EBWebView").exists());
}

#[test]
fn huge_unknown_file_stays() {
    let e = Env::existing_user();
    let big = e.c.old.data.join("big.bin");
    File::create(&big)
        .unwrap()
        .set_len(UNKNOWN_FILE_MAX + 1)
        .unwrap();
    assert_eq!(e.run().report.reason, Reason::Migrated);
    assert!(big.exists());
    assert!(!e.c.new.data.join("big.bin").exists());
}

/// 다른 PC에서 먼저 이전돼 Roaming에는 새 폴더만 있다: 이 PC의 옛 Local은 치운다.
#[test]
fn roaming_migrated_elsewhere_cleans_local() {
    let e = Env::existing_user();
    e.run();
    put(&e.c.old.local_data.join("EBWebView/x"), "web");
    put(&e.c.old.log.join("chzzk-downloader.a.log"), "이름이 겹침");
    put(&e.c.old.log.join("chzzk-downloader.b.log"), "log b");
    let r = e.run();
    assert_eq!(
        (r.chosen, r.report.reason),
        (Chosen::New, Reason::AlreadyDone)
    );
    assert_eq!(r.report.logs_moved, 2);
    let log = |n: &str| std::fs::read_to_string(e.c.new.log.join(n)).unwrap();
    assert_eq!(log("chzzk-downloader.a.log"), "log a");
    assert_eq!(log("chzzk-downloader.a.old.log"), "이름이 겹침");
    assert_eq!(log("chzzk-downloader.b.log"), "log b");
    e.assert_old_gone();
    // 또 겹쳐도 덮지 않는다
    put(&e.c.old.log.join("chzzk-downloader.a.log"), "세 번째");
    e.run();
    assert_eq!(log("chzzk-downloader.a.old.log"), "이름이 겹침");
    assert_eq!(log("chzzk-downloader.a.old2.log"), "세 번째");
}

/// 로그를 옮기지 못하면 옛 로그 폴더를 지우지 않고 보고한다. 다음 실행이 마저 옮긴다.
#[test]
fn unmoved_logs_are_kept() {
    let e = Env::existing_user();
    put(&e.c.new.log, "로그 폴더 자리를 막은 파일");
    let r = e.run();
    assert_eq!((r.chosen, r.report.reason), (Chosen::New, Reason::Migrated));
    assert_eq!(r.report.logs_moved, 0);
    assert!(r.report.cleanup_deferred);
    assert_eq!(r.report.error.unwrap().0, "move_logs");
    assert!(e.c.old.log.join("chzzk-downloader.a.log").is_file());
    assert!(!e.c.old.local_data.join("EBWebView").exists());
    std::fs::remove_file(&e.c.new.log).unwrap();
    let r = e.run();
    assert_eq!(r.report.logs_moved, 1);
    assert!(!r.report.cleanup_deferred);
    e.assert_old_gone();
}

/// 표식이 사라지거나 깨져도 쓰던 새 데이터를 옛 내용으로 덮지 않는다.
#[test]
fn lost_or_broken_marker_never_overwrites_new_data() {
    for broken in [None, Some(""), Some("{\"version\":1"), Some("\0\0\0\0")] {
        let e = Env::existing_user();
        e.run();
        e.put_new("jobs.json", "[\"new\"]");
        e.put_old("jobs.json", "[\"old again\"]");
        e.put_old("settings.json", "{\"v\":0}");
        let marker = e.c.new.data.join(MARKER_FILE);
        match broken {
            None => std::fs::remove_file(&marker).unwrap(),
            Some(b) => std::fs::write(&marker, b).unwrap(),
        }
        assert!(!migration_completed(&e.c.new.data));
        let r = e.run();
        assert_eq!(
            (r.chosen, r.report.reason),
            (Chosen::New, Reason::ExistingNewData)
        );
        assert_eq!(e.new_("jobs.json").as_deref(), Some("[\"new\"]"));
        assert_eq!(e.new_("settings.json").as_deref(), Some("{\"v\":2}"));
        assert_eq!(e.old("jobs.json").as_deref(), Some("[\"old again\"]"));
        assert!(migration_completed(&e.c.new.data));
    }
}

/// 표식이 깨졌는데 새 폴더에 사용자 데이터가 없으면 옛 데이터를 옮긴다.
#[test]
fn broken_marker_without_new_data_migrates() {
    let e = Env::existing_user();
    e.put_new(MARKER_FILE, "???");
    assert_eq!(e.run().report.reason, Reason::Migrated);
    e.assert_new_has_user_files();
    e.assert_old_gone();
}

/// 복사하다 죽고 표식까지 깨졌다: 복사하다 만 새 폴더를 확정하지 않고 옛 원본에서 다시 옮긴다.
#[test]
fn broken_marker_after_interrupted_copy_migrates_again() {
    for at in [
        Step::Copied("credentials.json".into()),
        Step::Copied("jobs.json".into()),
        Step::BeforeDone,
    ] {
        let e = Env::existing_user();
        e.die_at(&at);
        e.put_new(MARKER_FILE, "\0\0\0");
        let r = e.run();
        assert_eq!(
            (r.chosen, r.report.reason),
            (Chosen::New, Reason::Migrated),
            "{at:?}"
        );
        e.assert_new_has_user_files();
        e.assert_old_gone();
    }
}

/// 표식을 읽을 수 없게 한다(표식 자리에 폴더: 모든 OS에서 `NotFound`가 아닌 IO 오류다). 원래 표식을 돌려준다.
fn block_marker(e: &Env) -> Vec<u8> {
    let p = e.c.new.data.join(MARKER_FILE);
    let b = std::fs::read(&p).unwrap();
    std::fs::remove_file(&p).unwrap();
    std::fs::create_dir(&p).unwrap();
    b
}

fn unblock_marker(e: &Env, bytes: &[u8]) {
    let p = e.c.new.data.join(MARKER_FILE);
    std::fs::remove_dir(&p).unwrap();
    std::fs::write(&p, bytes).unwrap();
}

/// 표식을 읽지 못하는 동안에는 아무것도 쓰거나 지우지 않고, 읽히면 원래 상태대로 이어 간다.
#[test]
fn unreadable_marker_changes_nothing() {
    // 복사하다 죽은 뒤: 옛 배치
    let e = Env::existing_user();
    e.die_at(&Step::Copied("credentials.json".into()));
    let marker = block_marker(&e);
    let before = (tree(&e.c.old.data), tree(&e.c.new.data));
    let r = e.run();
    assert_eq!(
        (r.chosen, r.report.reason),
        (Chosen::Old, Reason::MarkerUnreadable)
    );
    assert_eq!(r.report.error.unwrap().0, "read_marker");
    assert_eq!((tree(&e.c.old.data), tree(&e.c.new.data)), before);
    unblock_marker(&e, &marker);
    assert_eq!(e.run().report.reason, Reason::Migrated);
    e.assert_new_has_user_files();
    e.assert_old_gone();

    // 이전이 끝난 뒤: 옛 폴더가 없어도, 옛 버전이 다시 만들었어도 새 배치
    let e = Env::existing_user();
    e.run();
    let marker = block_marker(&e);
    for recreated in [false, true] {
        if recreated {
            e.put_old("jobs.json", "[\"old again\"]");
        }
        let r = e.run();
        assert_eq!(
            (r.chosen, r.report.reason),
            (Chosen::New, Reason::MarkerUnreadable)
        );
        e.assert_new_has_user_files();
        assert_eq!(e.old("jobs.json").is_some(), recreated);
    }
    unblock_marker(&e, &marker);
    assert_eq!(e.run().report.reason, Reason::AlreadyDone);
}

/// 잠깐 잡힌 표식은 풀릴 때까지 기다려 원래 상태대로 본다.
#[test]
fn briefly_unreadable_marker_is_waited_for() {
    let e = Env::existing_user();
    e.die_at(&Step::BeforeDone);
    let marker = block_marker(&e);
    std::thread::scope(|s| {
        s.spawn(|| {
            std::thread::sleep(Duration::from_millis(400));
            unblock_marker(&e, &marker);
        });
        let r = resolve_using(&e.c, Duration::from_secs(10), &mut |_| Ok(()));
        assert_eq!(r.report.reason, Reason::Migrated);
    });
    e.assert_new_has_user_files();
}

/// 옮기지 않는 실행: 어느 폴더에도 쓰지 않는다. 이미 이전한 PC에서만 새 배치다.
#[test]
fn without_migration_touches_nothing() {
    let e = Env::existing_user();
    let root = e.c.old.data.parent().unwrap().parent().unwrap().to_owned();
    let before = tree(&root);
    let r = resolve_without_migration(&e.c);
    assert_eq!(
        (r.chosen, r.report.reason, r.layout),
        (Chosen::Old, Reason::MigrationDisabled, e.c.old.clone())
    );
    assert_eq!(tree(&root), before);
    assert!(!e.c.new.data.exists());
    e.run();
    e.put_old("session.json", "token-secret");
    let before = tree(&root);
    let r = resolve_without_migration(&e.c);
    assert_eq!((r.chosen, r.layout), (Chosen::New, e.c.new.clone()));
    assert_eq!(tree(&root), before);
}

#[cfg(unix)]
fn link_dir(target: &Path, link: &Path) {
    std::os::unix::fs::symlink(target, link).unwrap();
}
/// 정션은 권한 없이 만들 수 있다.
#[cfg(windows)]
fn link_dir(target: &Path, link: &Path) {
    let ok = std::process::Command::new("cmd")
        .args(["/c", "mklink", "/J"])
        .arg(link)
        .arg(target)
        .output()
        .unwrap()
        .status
        .success();
    assert!(ok, "정션을 만들지 못했다");
}

/// 두 폴더가 링크로 같은 곳이면 유일한 사본을 지우지 않는다.
#[test]
fn linked_folders_are_never_cleaned() {
    let e = Env::existing_user();
    link_dir(&e.c.old.data, &e.c.new.data);
    for _ in 0..2 {
        let r = e.run();
        assert_eq!((r.chosen, r.report.removed), (Chosen::New, 0));
        e.assert_new_has_user_files();
    }
}

/// 링크된 하위 폴더 너머는 건드리지 않고, 링크된 옛 루트의 링크도 지우지 않는다.
#[test]
fn links_are_not_followed() {
    let e = Env::existing_user();
    let real = e.c.old.data.with_file_name("moved");
    std::fs::rename(&e.c.old.data, &real).unwrap();
    link_dir(&real, &e.c.old.data);
    let outside = e.c.old.local_data.with_file_name("outside");
    put(&outside.join("keep.txt"), "keep");
    std::fs::remove_dir_all(e.c.old.local_data.join("EBWebView")).unwrap();
    link_dir(&outside, &e.c.old.local_data.join("EBWebView"));
    link_dir(&outside, &e.c.old.data.join("linked"));
    let r = e.run();
    assert_eq!(r.report.reason, Reason::Migrated);
    e.assert_new_has_user_files();
    assert!(outside.join("keep.txt").exists());
    assert!(e.c.old.data.join("linked").exists());
    assert!(!e.c.new.data.join("linked").exists());
    // 링크만 남기고 비운 경우에도 옛 루트 링크 자체는 둔다
    std::fs::remove_dir(real.join("linked"))
        .or_else(|_| std::fs::remove_file(real.join("linked")))
        .unwrap();
    e.run();
    assert!(std::fs::symlink_metadata(&e.c.old.data).is_ok());
}

#[test]
fn temp_names() {
    assert!(is_app_temp("session.json.Ab12Cd.tmp"));
    for n in [
        "session.json",
        "memo.txt.Ab12Cd.tmp",
        "session.json.toolong1.tmp",
        "session.json.Ab12Cd.bak",
    ] {
        assert!(!is_app_temp(n), "{n}");
    }
}

/// 새 폴더에 이미 있던 사용자 파일은 이전이 성공해도 실패해도 그대로다. 옛 폴더의 것도 남는다.
#[test]
fn users_file_in_new_folder_is_never_replaced() {
    for fail in [false, true] {
        let e = Env::existing_user();
        e.put_new("memo.txt", "새 폴더의 메모");
        let r = e.run_with(&mut |s| match s {
            Step::BeforeDone if fail => Err(ErrorKind::StorageFull.into()),
            _ => Ok(()),
        });
        assert_eq!(r.chosen, if fail { Chosen::Old } else { Chosen::New });
        assert_eq!(e.new_("memo.txt").as_deref(), Some("새 폴더의 메모"));
        assert_eq!(e.old("memo.txt").as_deref(), Some("모르는 파일"));
        assert_eq!(e.new_("session.json").is_some(), !fail);
    }
}

/// 중단된 이전 뒤 원본이 지워졌으면(제거기의 데이터 지우기) 로그인 사본이 되살아나지 않는다.
#[test]
fn interrupted_copies_do_not_outlive_deleted_originals() {
    for keep_dir in [false, true] {
        let e = Env::existing_user();
        e.die_at(&Step::BeforeDone);
        assert!(e.new_("session.json").is_some());
        std::fs::remove_dir_all(&e.c.old.data).unwrap();
        if keep_dir {
            std::fs::create_dir_all(&e.c.old.data).unwrap();
        }
        let r = e.run();
        assert_eq!((r.chosen, r.report.reason), (Chosen::New, Reason::Fresh));
        for (n, _) in user_files() {
            assert!(e.new_(n).is_none(), "{n}");
        }
    }
}

/// 새 WebView 폴더를 만들 수 없으면 확정하지 않고, 풀리면 옮긴다.
#[test]
fn unusable_webview_folder_keeps_old() {
    let e = Env::existing_user();
    put(&e.c.new.local_data, "자리를 막은 파일");
    let before = tree(&e.c.old.data);
    let r = e.run();
    assert_eq!(
        (r.chosen, r.report.reason),
        (Chosen::Old, Reason::NewUnavailable)
    );
    assert_eq!(tree(&e.c.old.data), before);
    std::fs::remove_file(&e.c.new.local_data).unwrap();
    assert_eq!(e.run().report.reason, Reason::Migrated);
}

#[test]
fn subfolders_of_old_logs_survive() {
    let e = Env::existing_user();
    put(&e.c.old.log.join("archive/a.txt"), "보관");
    assert_eq!(e.run().report.logs_moved, 1);
    assert!(e.c.old.log.join("archive/a.txt").is_file());
    assert!(!e.c.old.local_data.join("EBWebView").exists());
}

/// 표식을 읽지 못해도 새 폴더를 쓰는 실행이 있으면 옛 폴더로 갈라지지 않는다.
#[test]
fn unreadable_marker_follows_the_running_app() {
    let e = Env::existing_user();
    e.die_at(&Step::BeforeRemove("session.json".into()));
    block_marker(&e);
    let lock = FileLock::try_acquire(&e.c.new.data.join("app.lock"))
        .unwrap()
        .unwrap();
    assert_eq!(e.run().chosen, Chosen::New);
    drop(lock);
    assert_eq!(e.run().chosen, Chosen::Old);
}

/// 새 폴더의 설정 백업도 사용자 데이터다: 덮지 않는다.
#[test]
fn settings_backup_in_new_folder_is_kept() {
    let e = Env::existing_user();
    e.put_old("settings.json.v1", "옛 백업");
    e.put_new("settings.json.v1", "새 백업");
    assert_eq!(e.run().report.reason, Reason::Migrated);
    assert_eq!(e.new_("settings.json.v1").as_deref(), Some("새 백업"));
    assert_eq!(e.old("settings.json.v1").as_deref(), Some("옛 백업"));
}

/// 로그인 사본을 읽을 수 없으면(다른 프로그램이 잡음) 확정하지 않고, 풀리면 지운다.
#[cfg(windows)]
#[test]
fn locked_copy_postpones_the_decision() {
    use std::os::windows::fs::OpenOptionsExt;
    let e = Env::existing_user();
    e.die_at(&Step::BeforeDone);
    std::fs::remove_dir_all(&e.c.old.data).unwrap();
    let held = OpenOptions::new()
        .read(true)
        .share_mode(0)
        .open(e.c.new.data.join("session.json"))
        .unwrap();
    let r = e.run();
    assert_eq!(
        (r.chosen, r.report.reason),
        (Chosen::Old, Reason::CopyFailed)
    );
    assert!(!migration_completed(&e.c.new.data));
    drop(held);
    assert_eq!(e.run().report.reason, Reason::Fresh);
    assert!(e.new_("session.json").is_none());
}

/// 옛 배치로 돌던 앱이 남긴 그림: 받은 기록·녹화의 것은 새 폴더로 옮기고, 다시 받을 수 있는 캐시는 지운다. 옮기지 못하면
/// 두고 다음 실행이 마저 한다.
#[test]
fn kept_thumbnails_move_and_the_cache_is_dropped() {
    let e = Env::existing_user();
    e.put_old("thumbs/a.img", "방송 그림");
    e.put_old("thumbs/b.img", "겹침");
    e.put_new("thumbs/b.img", "겹침");
    put(
        &e.c.old.cache.join(CACHE_SUBDIR).join("thumbs/x.img"),
        "캐시",
    );
    let r = e.run();
    assert_eq!((r.chosen, r.report.reason), (Chosen::New, Reason::Migrated));
    assert!(!r.report.cleanup_deferred);
    assert_eq!(e.new_("thumbs/a.img").as_deref(), Some("방송 그림"));
    assert_eq!(e.new_("thumbs/b.img").as_deref(), Some("겹침"));
    e.assert_old_gone();

    // 막힌 폴더: 이전은 끝나고 그림만 옛 폴더에 남았다가 다음에 옮겨진다
    let e = Env::existing_user();
    e.put_old("thumbs/a.img", "방송 그림");
    e.put_new("thumbs", "자리를 막은 파일");
    std::fs::rename(e.c.new.data.join("thumbs"), e.c.new.data.join("막음")).unwrap();
    let block = e.c.new.data.join("thumbs");
    let r = e.run_with(&mut |s| {
        if s == Step::BeforeRemove("session.json".into()) {
            std::fs::write(&block, "막음").unwrap();
        }
        Ok(())
    });
    assert_eq!(r.report.error.unwrap().0, "move_thumbs");
    assert!(r.report.cleanup_deferred);
    assert_eq!(e.old("thumbs/a.img").as_deref(), Some("방송 그림"));
    std::fs::remove_file(e.c.new.data.join("thumbs")).unwrap();
    assert!(!e.run().report.cleanup_deferred);
    assert_eq!(e.new_("thumbs/a.img").as_deref(), Some("방송 그림"));
    assert!(!e.c.old.data.exists());
}

/// 하위 폴더도 제거기가 지운다: 데이터 폴더의 남긴 그림(앱이 만든 `.img`만, 폴더는 비었을 때만)과 옛 배치의 캐시. 새 배치의 캐시는 `cache`째 지운다
#[test]
fn uninstaller_removes_thumbnail_folders() {
    let nsi = include_str!("../../../../app/src-tauri/windows/installer.nsi");
    for line in [
        format!("CUI_DEL_DATA \"${{dir}}\\{KEPT_DIR}\" \"*.img\""),
        format!("  RMDir \"${{dir}}\\{KEPT_DIR}\""),
        format!("CUI_DEL_TREE \"$LOCALAPPDATA\\${{BUNDLEID}}\\{CACHE_SUBDIR}\""),
        "CUI_DEL_TREE \"$LOCALAPPDATA\\${DATADIRNAME}\\cache\"".to_string(),
    ] {
        assert!(nsi.contains(&line), "제거기에 {line}이 없다");
    }
}

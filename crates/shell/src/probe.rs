//! 디스크에 묻되 오래 기다리지 않는다.
//!
//! 잠든 외장 디스크나 끊긴 네트워크 드라이브는 파일이 있는지 묻는 것만으로 수십 초를 붙든다. 작업 목록의 잠금을 쥔 채 물으면
//! 그동안 목록·창 닫기·다른 다운로드가 모두 멈춘다. 여기서는 정한 시간만 기다리고, 답이 없으면 "모름"으로 돌려준다.

use std::collections::HashSet;
use std::path::{Component, Path, PathBuf};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::sync::{LazyLock, Mutex, MutexGuard};
use std::time::Duration;

/// 한 번 묻고 기다리는 시간. 깨어 있는 디스크는 밀리초 안에 답한다
const LIMIT: Duration = Duration::from_secs(1);

/// 앞서 물은 답이 아직 오지 않은 곳. 답이 올 때까지 다시 묻지 않는다: 작업이 여럿이어도 한 번만 기다린다
static STUCK: LazyLock<Mutex<HashSet<PathBuf>>> = LazyLock::new(Default::default);

fn stuck() -> MutexGuard<'static, HashSet<PathBuf>> {
    STUCK.lock().unwrap_or_else(|e| e.into_inner())
}

/// 함께 멈추는 단위: Windows는 드라이브나 공유 폴더, 그 밖은 파일이 든 폴더
fn place(path: &Path) -> PathBuf {
    match path.components().next() {
        Some(Component::Prefix(p)) => PathBuf::from(p.as_os_str()),
        _ => path.parent().unwrap_or(path).to_path_buf(),
    }
}

/// `path`가 있는 디스크에 `ask`를 묻는다. 제때 답하지 않으면 `None`이다.
pub(crate) fn ask<T: Send + 'static>(
    path: &Path,
    ask: impl FnOnce() -> T + Send + 'static,
) -> Option<T> {
    ask_within(path, LIMIT, ask)
}

fn ask_within<T: Send + 'static>(
    path: &Path,
    limit: Duration,
    ask: impl FnOnce() -> T + Send + 'static,
) -> Option<T> {
    let at = place(path);
    if stuck().contains(&at) {
        return None;
    }
    let (tx, rx) = mpsc::channel();
    let key = at.clone();
    std::thread::Builder::new()
        .name("disk-probe".into())
        .spawn(move || {
            let answer = ask();
            // 보내기와 풀기를 한 잠금 안에서 한다: 기다리던 쪽이 막 온 답을 놓치고 멈춘 곳으로 적지 않는다
            let mut stuck = stuck();
            let _ = tx.send(answer);
            stuck.remove(&key);
        })
        .ok()?;
    match rx.recv_timeout(limit) {
        Ok(v) => Some(v),
        Err(RecvTimeoutError::Disconnected) => None,
        Err(RecvTimeoutError::Timeout) => {
            let mut stuck = stuck();
            match rx.try_recv() {
                Ok(v) => Some(v),
                Err(mpsc::TryRecvError::Disconnected) => None,
                Err(mpsc::TryRecvError::Empty) => {
                    tracing::warn!("디스크가 제때 답하지 않아 기다리지 않는다");
                    stuck.insert(at);
                    None
                }
            }
        }
    }
}

/// 파일이 있는가. 모르면 `None`
pub(crate) fn is_file(path: &Path) -> Option<bool> {
    let p = path.to_path_buf();
    ask(path, move || p.is_file())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Instant;

    #[test]
    fn answers_when_the_disk_is_awake() {
        let dir = tempfile::tempdir().unwrap();
        let f = dir.path().join("a.mp4");
        assert_eq!(is_file(&f), Some(false));
        std::fs::write(&f, b"x").unwrap();
        assert_eq!(is_file(&f), Some(true));
    }

    /// 답하지 않는 곳은 한 번만 기다리고, 늦은 답이 오면 다시 묻는다. 다른 곳은 그대로 답한다
    #[test]
    fn a_stuck_place_is_asked_once_until_it_answers() {
        let (at, other) = if cfg!(windows) {
            (r"\\stuck\share\a.mp4", r"\\awake\share\a.mp4")
        } else {
            ("/stuck/a.mp4", "/awake/a.mp4")
        };
        let (release, held) = mpsc::channel::<()>();
        let short = Duration::from_millis(50);
        assert_eq!(
            ask_within(Path::new(at), short, move || held.recv().is_ok()),
            None
        );
        let begun = Instant::now();
        assert_eq!(ask_within(Path::new(at), LIMIT, || true), None);
        assert!(begun.elapsed() < LIMIT);
        assert_eq!(ask_within(Path::new(other), LIMIT, || true), Some(true));
        release.send(()).unwrap();
        let until = Instant::now() + Duration::from_secs(10);
        while ask_within(Path::new(at), LIMIT, || true).is_none() {
            assert!(Instant::now() < until, "늦은 답이 온 뒤에도 묻지 않는다");
            std::thread::sleep(Duration::from_millis(5));
        }
    }
}

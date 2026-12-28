//! 제한 시간이 있는 파일 일. 멈춘 드라이브의 호출은 끊을 수 없으므로 스레드를 버려 두고 돌아온다. 그 드라이브에 표시를
//! 남겨 스레드가 돌아올 때까지 새 스레드를 만들지 않는다: 확인을 되풀이해도 멈춘 스레드가 쌓이지 않는다.
//!
//! 런타임의 블로킹 풀을 쓰지 않는다. 멈춘 스레드가 풀을 채우면 다른 command까지 멈춘다.

use std::collections::HashMap;
use std::sync::mpsc::{Receiver, RecvTimeoutError, Sender, channel};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(PoisonError::into_inner)
}

/// 드라이브마다 버려 둔 스레드 수. 열쇠는 드라이브 뿌리다.
#[derive(Clone, Default)]
pub(super) struct Lanes(Arc<Mutex<HashMap<String, usize>>>);

#[derive(Default)]
struct RunState {
    done: bool,
    abandoned: bool,
}

/// 스레드 하나의 표시.
pub(super) struct Run {
    lanes: Lanes,
    key: String,
    state: Mutex<RunState>,
}

impl Run {
    /// 부른 쪽이 더 기다리지 않는다. 스레드는 다음 파일로 가지 않고 끝낸다.
    pub(super) fn abandoned(&self) -> bool {
        lock(&self.state).abandoned
    }

    /// 제한 시간을 넘겼다. 이미 끝난 스레드면 표시하지 않는다.
    pub(super) fn abandon(&self) {
        let mut s = lock(&self.state);
        if !s.done && !s.abandoned {
            s.abandoned = true;
            *lock(&self.lanes.0).entry(self.key.clone()).or_default() += 1;
            tracing::warn!("파일 확인이 제한 시간을 넘겨 기다리지 않는다");
        }
    }

    fn finish(&self) {
        let mut s = lock(&self.state);
        s.done = true;
        if s.abandoned {
            let mut lanes = lock(&self.lanes.0);
            if let Some(n) = lanes.get_mut(&self.key) {
                *n -= 1;
                if *n == 0 {
                    lanes.remove(&self.key);
                }
            }
        }
    }
}

/// 스레드가 패닉해도 표시를 지운다.
struct Finish(Arc<Run>);

impl Drop for Finish {
    fn drop(&mut self) {
        self.0.finish();
    }
}

impl Lanes {
    /// `key` 드라이브의 일을 새 스레드에서 한다. 멈춘 드라이브이거나 스레드를 띄우지 못하면 `None`이다.
    pub(super) fn start(
        &self,
        key: &str,
        work: impl FnOnce(&Run) + Send + 'static,
    ) -> Option<Arc<Run>> {
        if lock(&self.0).contains_key(key) {
            return None;
        }
        let run = Arc::new(Run {
            lanes: self.clone(),
            key: key.to_string(),
            state: Mutex::default(),
        });
        let finish = Finish(Arc::clone(&run));
        std::thread::Builder::new()
            .name("library-files".into())
            .spawn(move || work(&finish.0))
            .map_err(|e| tracing::warn!(error = %e, "파일을 확인할 스레드를 띄우지 못했다"))
            .ok()?;
        Some(run)
    }

    /// 값 하나를 `limit`까지 기다린다. 넘으면 `None`이다.
    pub(super) fn one<T: Send + 'static>(
        &self,
        key: &str,
        limit: Duration,
        work: impl FnOnce() -> T + Send + 'static,
    ) -> Option<T> {
        let (tx, rx) = channel();
        let run = self.start(key, move |_| {
            let _ = tx.send(work());
        })?;
        let got = rx.recv_timeout(limit).ok();
        if got.is_none() {
            run.abandon();
        }
        got
    }

    /// 값을 여럿 내는 일을 `limit`까지 기다리고 그때까지 온 것을 준다. 두 번째 값은 끝까지 했는가다. 멈춘 드라이브면 `None`.
    pub(super) fn many<T: Send + 'static>(
        &self,
        key: &str,
        limit: Duration,
        work: impl FnOnce(&Run, &Sender<T>) + Send + 'static,
    ) -> Option<(Vec<T>, bool)> {
        let deadline = Instant::now() + limit;
        let (tx, rx): (_, Receiver<T>) = channel();
        let run = self.start(key, move |run| work(run, &tx))?;
        let mut out = Vec::new();
        loop {
            let left = deadline.saturating_duration_since(Instant::now());
            match rx.recv_timeout(left) {
                Ok(v) => out.push(v),
                Err(RecvTimeoutError::Disconnected) => return Some((out, true)),
                Err(RecvTimeoutError::Timeout) => {
                    run.abandon();
                    return Some((out, false));
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SHORT: Duration = Duration::from_millis(30);
    const LONG: Duration = Duration::from_secs(20);

    fn until(mut f: impl FnMut() -> bool) {
        let start = Instant::now();
        while !f() {
            assert!(start.elapsed() < LONG, "기다리던 조건이 오지 않음");
            std::thread::sleep(Duration::from_millis(2));
        }
    }

    /// 멈춘 일이 돌아오면 그 드라이브를 다시 쓴다. 그동안 다른 드라이브는 그대로 돈다.
    #[test]
    fn a_stuck_lane_refuses_until_its_thread_returns() {
        let lanes = Lanes::default();
        let (release, wait) = channel::<()>();
        assert_eq!(lanes.one("a", SHORT, move || wait.recv()), None);
        assert_eq!(lanes.one("a", LONG, || 1), None);
        assert_eq!(lanes.one("b", LONG, || 1), Some(1));
        drop(release);
        until(|| lanes.one("a", LONG, || 1) == Some(1));
    }

    #[test]
    fn many_keeps_what_arrived_before_the_limit() {
        let lanes = Lanes::default();
        let (release, wait) = channel::<()>();
        let got = lanes.many("a", Duration::from_millis(200), move |_, tx| {
            tx.send(1).unwrap();
            let _ = wait.recv();
        });
        assert_eq!(got, Some((vec![1], false)));
        drop(release);
        until(|| lanes.many("a", LONG, |_, tx| tx.send(2).unwrap()) == Some((vec![2], true)));
    }

    #[test]
    fn a_panicking_thread_does_not_hold_the_lane() {
        let lanes = Lanes::default();
        assert_eq!(lanes.one("a", LONG, || -> u8 { panic!("시험") }), None);
        until(|| lanes.one("a", LONG, || 1) == Some(1));
    }
}

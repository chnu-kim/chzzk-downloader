//! cui.dll: VOD 클립 다운로더 설치기 화면 플러그인(NSIS x86 유니코드).
//!
//! 흐름(모드 판정·섹션·종료 코드 전달)은 installer-ui.nsh가 맡고, 이 플러그인은 그리기·배치·DPI·테마·움직임·
//! 진행·받기·서명 확인·앱 닫기·되돌리기·클립보드·접근성 주석을 맡는다. 모든 함수는 패닉을 잡아 "error:panic"을
//! 남긴다(설치기가 멈추지 않게).

#![allow(clippy::missing_safety_doc)]
// windows-sys의 핸들 형식(HWND·HDC·HKEY 등)은 raw 포인터 별칭이다. 이 크레이트의 함수는 핸들을 OS에 넘기기만 하고
// 역참조하지 않으므로 이 경고는 모든 곳에서 오탐이다
#![allow(clippy::not_unsafe_ptr_arg_deref)]

pub mod fmt;
pub mod gfx;
pub mod nsis;
pub mod progress;
pub mod sys;
pub mod theme;
pub mod ui;

use nsis::{Call, ExtraParameters, StackT};
use std::collections::HashMap;
use std::sync::Mutex;
use windows_sys::Win32::Foundation::HWND;

static PENDING_STR: Mutex<Option<HashMap<String, String>>> = Mutex::new(None);
static PENDING_VAL: Mutex<Option<HashMap<String, String>>> = Mutex::new(None);

macro_rules! export {
    ($name:ident, $body:expr) => {
        #[unsafe(no_mangle)]
        pub unsafe extern "C" fn $name(
            hwnd: HWND,
            size: i32,
            vars: *mut u16,
            stack: *mut *mut StackT,
            extra: *mut ExtraParameters,
        ) {
            let mut c = unsafe { Call::new(hwnd, size, vars, stack, extra) };
            c.keep_loaded(ui::this_module());
            let f: fn(&mut Call) = $body;
            let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| f(&mut c)));
            if r.is_err() {
                c.push("error:panic");
            }
        }
    };
}

fn pending_val(k: &str) -> String {
    PENDING_VAL
        .lock()
        .unwrap()
        .as_ref()
        .and_then(|m| m.get(k).cloned())
        .unwrap_or_default()
}

fn split_paths(s: &str) -> Vec<String> {
    s.split('|')
        .filter(|p| !p.is_empty())
        .map(|p| p.to_string())
        .collect()
}

/// 폴더 + "a.exe|b.exe" → 전체 경로들
fn join_names(dir: &str, names: &str) -> Vec<String> {
    split_paths(names)
        .into_iter()
        .map(|n| format!("{}\\{}", dir.trim_end_matches('\\'), n))
        .collect()
}

// 문구: cui::Str 키 값
export!(Str, |c| {
    let k = c.pop();
    let v = c.pop();
    if ui::with(|u| {
        u.s.insert(k.clone(), v.clone());
    })
    .is_none()
    {
        PENDING_STR
            .lock()
            .unwrap()
            .get_or_insert_with(HashMap::new)
            .insert(k, v);
    }
});

// 사실 값: cui::Set 키 값
export!(Set, |c| {
    let k = c.pop();
    let v = c.pop();
    PENDING_VAL
        .lock()
        .unwrap()
        .get_or_insert_with(HashMap::new)
        .insert(k.clone(), v.clone());
    ui::with(|u| {
        if k == "instdir" {
            u.instdir = v.clone();
        }
        if k == "shortcut" {
            u.shortcut = v == "1";
        }
        if k == "launch" {
            u.launch = v == "1";
        }
        if k == "data" {
            u.data = v == "1";
        }
        u.v.insert(k, v);
    });
});

// cui::Init install|uninstall|passive → ok | error:…
export!(Init, |c| {
    let kind = match c.pop().as_str() {
        "uninstall" => ui::Kind::Uninstall,
        "passive" => ui::Kind::Passive,
        _ => ui::Kind::Install,
    };
    let strings = PENDING_STR.lock().unwrap().take().unwrap_or_default();
    match ui::init(c.hwnd, kind, strings) {
        Ok(()) => {
            let vals = PENDING_VAL.lock().unwrap().clone().unwrap_or_default();
            ui::with(|u| {
                // Init 전에 Set한 값도 Set과 같은 규칙으로 상태에 옮긴다(앱 열기·바로 가기 끔이 사라지던 결함)
                for (k, v) in vals {
                    match k.as_str() {
                        "instdir" => u.instdir = v.clone(),
                        "shortcut" => u.shortcut = v == "1",
                        "launch" => u.launch = v == "1",
                        "data" => u.data = v == "1",
                        _ => {}
                    }
                    u.v.insert(k, v);
                }
            });
            c.push("ok");
        }
        Err(e) => c.push(&format!("error:{e}")),
    }
});

// cui::Show first|progress|done|launchfail|failed|declined|unconfirm|undone
export!(Show, |c| {
    let s = match c.pop().as_str() {
        "first" => ui::Screen::First,
        "progress" => ui::Screen::Progress,
        "done" => ui::Screen::Done,
        "launchfail" => ui::Screen::LaunchFailed,
        "failed" => ui::Screen::Failed,
        "declined" => ui::Screen::Declined,
        "unconfirm" => ui::Screen::UnConfirm,
        "undone" => ui::Screen::UnDone,
        _ => ui::Screen::None,
    };
    let r = ui::with(|u| u.show(s));
    if r.is_none() {
        c.push("error:noui");
    } else {
        c.push("ok");
    }
});

// cui::Get 키 → 값(action·instdir·shortcut·launch·data·exit·code)
export!(Get, |c| {
    let k = c.pop();
    let v = ui::with(|u| match k.as_str() {
        "action" => u.action.clone(),
        "instdir" => u.instdir.clone(),
        "shortcut" => (u.shortcut as u8).to_string(),
        "launch" => (u.launch as u8).to_string(),
        "data" => (u.data as u8).to_string(),
        "exit" => u.failure().exit.to_string(),
        "code" => u.failure().code,
        "reopen" => (u.failure().reopen as u8).to_string(),
        other => u.v.get(other).cloned().unwrap_or_default(),
    })
    .unwrap_or_else(|| pending_val(&k));
    c.push(&v);
});

// cui::Plan "close-app:2|copy:40|…"
export!(Plan, |c| {
    let p = c.pop();
    let plan: Vec<(String, f64)> = p
        .split('|')
        .filter_map(|x| {
            let (a, b) = x.split_once(':')?;
            Some((a.to_string(), b.parse().ok()?))
        })
        .collect();
    let mut sh = ui::SHARED.lock().unwrap();
    sh.plan = plan;
    sh.complete = false;
    sh.dirty = true;
    drop(sh);
    ui::post_progress();
});

// cui::Stage id (설치 스레드에서 불러도 된다)
export!(Stage, |c| {
    let id = c.pop();
    // 단계 시각(CUI_LOG가 있을 때만): 복사 단계 시간 실측(결정 35)에 쓴다
    ui::dbg(&format!("stage {id} t={}ms", ui::log_ms()));
    let mut sh = ui::SHARED.lock().unwrap();
    sh.stage = id;
    // 새 단계는 [취소]·[중지]를 다시 받는다(앞 단계에서 늦게 누른 값이 남지 않게)
    sh.cancel = false;
    sh.cancel_closed = false;
    sys::CANCEL.store(false, std::sync::atomic::Ordering::SeqCst);
    sh.frac = 0.0;
    sh.done_bytes = 0;
    sh.total_bytes = None;
    sh.dirty = true;
    drop(sh);
    ui::post_progress();
});

// cui::CancelPoint → cancel | ""(설치 스레드). 복사 단계의 되돌림 끝 지점(결정 35): 그 전에 [취소]를 받았으면
// cancel(섹션이 cui::Restore로 되돌린다), 아니면 이 단계의 [취소]를 닫아 단추를 치운다
export!(CancelPoint, |c| {
    let cancel = ui::cancel_point();
    ui::dbg(&format!("cancelpoint -> {cancel} t={}ms", ui::log_ms()));
    c.push(if cancel { "cancel" } else { "" });
});

// cui::StageProgress 끝낸양 전체
export!(StageProgress, |c| {
    let done = c.pop_int().max(0) as f64;
    let total = c.pop_int().max(0) as f64;
    let mut sh = ui::SHARED.lock().unwrap();
    sh.frac = if total > 0.0 {
        (done / total).min(1.0)
    } else {
        0.0
    };
    drop(sh);
    ui::post_progress();
});

// cui::Complete: 진행 100
export!(Complete, |_c| {
    ui::dbg(&format!("complete t={}ms", ui::log_ms()));
    let mut sh = ui::SHARED.lock().unwrap();
    sh.complete = true;
    sh.frac = 1.0;
    drop(sh);
    ui::post_progress();
});

// cui::Download url 파일 → ok | cancel | error:…
export!(Download, |c| {
    let url = c.pop();
    let file = c.pop();
    sys::CANCEL.store(false, std::sync::atomic::Ordering::SeqCst);
    let mut last = std::time::Instant::now();
    let r = sys::download(&url, &file, &mut |done, total| {
        let mut sh = ui::SHARED.lock().unwrap();
        sh.done_bytes = done;
        sh.total_bytes = total;
        sh.frac = match total {
            Some(t) if t > 0 => done as f64 / t as f64,
            _ => 0.0,
        };
        drop(sh);
        if last.elapsed().as_millis() >= 50 {
            last = std::time::Instant::now();
            ui::post_progress();
        }
    });
    ui::post_progress();
    ui::dbg(&format!("download -> {r}"));
    c.push(&r);
});

// cui::RunWait 명령줄 제한ms → 종료 코드 | stop | timeout | error:…
// 진행 화면의 [중지](CANCEL)를 보며 기다린다(결정 35, WebView2 설치 단계)
export!(RunWait, |c| {
    let cmd = c.pop();
    let ms = c.pop_int().max(0) as u64;
    let r = sys::run_wait(&cmd, ms);
    ui::dbg(&format!("runwait -> {r}"));
    c.push(&r);
});

// cui::VerifyMs 파일 → ok | error:…
export!(VerifyMs, |c| {
    let f = c.pop();
    match sys::verify_ms(&f) {
        Ok(()) => c.push("ok"),
        Err(e) => c.push(&format!("error:{e}")),
    }
});

// cui::AppState 폴더 "a.exe|b.exe" → none | running | elevated
export!(AppState, |c| {
    let dir = c.pop();
    let p = join_names(&dir, &c.pop());
    c.push(match sys::app_state(&p) {
        sys::AppState::None => "none",
        sys::AppState::Running => "running",
        sys::AppState::Elevated => "elevated",
    });
});

// cui::CloseApp 폴더 "a.exe|b.exe" 제한ms → ok | failed | elevated
export!(CloseApp, |c| {
    let dir = c.pop();
    let p = join_names(&dir, &c.pop());
    let ms = c.pop_int().clamp(0, 60000) as u32;
    let r = sys::close_app(&p, ms);
    c.push(r);
});

// cui::FreeSpace 경로 → 바이트(모르면 "")
export!(FreeSpace, |c| {
    let p = c.pop();
    let sim = pending_val("sim.free");
    if !sim.is_empty() {
        c.push(&sim);
        return;
    }
    match sys::free_space(&p) {
        Some(v) => c.push(&v.to_string()),
        None => c.push(""),
    }
});

// cui::SpaceOk 경로 필요바이트 → 1 | 0 | ""(모름). NSIS 정수는 32비트라 비교를 여기서 한다
export!(SpaceOk, |c| {
    let p = c.pop();
    let need = c.pop_int().max(0) as u64;
    let sim = pending_val("sim.free");
    let free = if sim.is_empty() {
        sys::free_space(&p)
    } else {
        sim.parse().ok()
    };
    c.push(match free {
        Some(f) if f >= need => "1",
        Some(_) => "0",
        None => "",
    });
});

// cui::CanWrite 경로 → 1 | 0
export!(CanWrite, |c| {
    let p = c.pop();
    if pending_val("sim.nowrite") == "1" {
        c.push("0");
        return;
    }
    c.push(if sys::can_write(&p) { "1" } else { "0" });
});

// cui::Size 바이트 → "48.6MB"
export!(Size, |c| {
    let n = c.pop_int().max(0) as u64;
    c.push(&fmt::file_size(n, 1024));
});

// 파일 교체·되돌리기(spec §15.4)
export!(PrepareDir, |c| {
    let d = c.pop();
    c.push(if sys::prepare_dir(&d) { "ok" } else { "error" });
});
export!(Replace, |c| {
    let t = c.pop();
    let r = sys::replace(&t);
    c.push(&r);
});
export!(Restore, |c| {
    c.push(sys::restore());
});
export!(Commit, |_c| {
    sys::commit();
});

// cui::Report → 문제 보고 글
export!(Report, |c| {
    let r = ui::with(|u| u.report()).unwrap_or_default();
    c.push(&r);
});

// cui::Fail 코드 kind fixed rollback → 종료 코드(조용한 설치용)
export!(FailExit, |c| {
    let code = c.pop();
    let kind = match c.pop().as_str() {
        "uninstall" => ui::Kind::Uninstall,
        "passive" => ui::Kind::Passive,
        _ => ui::Kind::Install,
    };
    let fixed = c.pop() == "1";
    let rb = c.pop();
    let f = ui::failure_for(&ui::FailInput {
        code,
        kind,
        fixed,
        update: fixed,
        rollback: rb,
        win11: theme::build() >= 22000,
        // 종료 코드·오류 코드만 쓰므로 지금 상태 문장은 상관없다
        wv2_done: false,
        // 다시 열기(창 닫기)는 화면에서만 쓴다
        restart: false,
    });
    c.push(&f.exit.to_string());
    c.push(&f.code);
});

// cui::Console 한 줄(조용한 설치 실패)
export!(Console, |c| {
    let l = c.pop();
    sys::console(&l);
});

// cui::Copy 글자 → 1 | 0
export!(Copy, |c| {
    let t = c.pop();
    let ok = sys::copy_text(c.hwnd, &t);
    c.push(if ok { "1" } else { "0" });
});

// cui::Close: 닫히는 순간 검은 프레임이 없게 투명하게 한 뒤 후크를 푼다
export!(Close, |_c| {
    ui::with(|u| u.close_fade());
    ui::unhook();
});

static WATCH_STOP: Mutex<Option<std::sync::Arc<std::sync::atomic::AtomicBool>>> = Mutex::new(None);

// cui::Watch "a|b" 전체바이트: 풀리는 파일 크기로 copy 단계 진행을 잰다("" 0이면 멈춤).
// NSIS는 큰 파일 하나를 푸는 동안 진행 위치를 움직이지 않아(R7) 파일 크기를 직접 본다
export!(Watch, |c| {
    let paths = split_paths(&c.pop());
    let total = c.pop_int().max(0) as u64;
    if let Some(old) = WATCH_STOP.lock().unwrap().take() {
        old.store(true, std::sync::atomic::Ordering::SeqCst);
    }
    if paths.is_empty() || total == 0 {
        return;
    }
    let stop = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
    *WATCH_STOP.lock().unwrap() = Some(stop.clone());
    std::thread::spawn(move || {
        let mut last = 0u64;
        while !stop.load(std::sync::atomic::Ordering::SeqCst) {
            let sum: u64 = paths
                .iter()
                .filter_map(|p| std::fs::metadata(p).ok())
                .map(|m| m.len())
                .sum();
            if sum != last {
                last = sum;
                let mut sh = ui::SHARED.lock().unwrap();
                if sh.stage == "copy" {
                    sh.frac = (sum as f64 / total as f64).min(1.0);
                    drop(sh);
                    ui::post_progress();
                }
            }
            std::thread::sleep(std::time::Duration::from_millis(40));
        }
    });
});

// cui::Opt "a:1,b,c:x" 키 → 값("b"는 "1", 없으면 "")
export!(Opt, |c| {
    let list = c.pop();
    let key = c.pop();
    c.push(&opt(&list, &key));
});

pub fn opt(list: &str, key: &str) -> String {
    for part in list.split(',') {
        let (k, v) = part.split_once(':').unwrap_or((part, "1"));
        if k.trim() == key {
            // 명령 줄 GetOptions가 값의 "/"에서 끊으므로 시험 주소는 "/" 대신 "~"로 적는다(wv2url:http:~~127.0.0.1:8080~x)
            return v.trim().replace('~', "/");
        }
    }
    String::new()
}

#[cfg(test)]
mod tests {
    #[test]
    fn opt_parses() {
        assert_eq!(
            super::opt("fail:file-locked,slow,space:100", "fail"),
            "file-locked"
        );
        assert_eq!(super::opt("fail:file-locked,slow", "slow"), "1");
        assert_eq!(super::opt("slow", "fail"), "");
        assert_eq!(
            super::opt("wv2url:http:~~127.0.0.1:9~x", "wv2url"),
            "http://127.0.0.1:9/x"
        );
    }
}

// cui::ConsoleFail "…{code}" 코드: 조용한 설치 실패 한 줄
export!(ConsoleFail, |c| {
    let t = c.pop();
    let code = c.pop();
    sys::console(&fmt::fill(&t, &[("code", &code)]));
});

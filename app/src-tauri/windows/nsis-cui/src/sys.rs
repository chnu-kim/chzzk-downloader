//! 화면과 무관한 시스템 작업: 공간·쓰기 확인, 앱 실행 확인·닫기(Restart Manager), 받기(WinHTTP),
//! 서명 확인, 클립보드, 폴더 고르기, 파일 교체·되돌리기, 콘솔

use crate::nsis::{from_wide, wide};
use core::ffi::c_void;
use core::ptr::{null, null_mut};
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};
use windows_sys::Win32::Foundation::*;
use windows_sys::Win32::Networking::WinHttp::*;
use windows_sys::Win32::Security::Cryptography::{
    CERT_NAME_SIMPLE_DISPLAY_TYPE, CertGetNameStringW,
};
use windows_sys::Win32::Security::WinTrust::*;
use windows_sys::Win32::Security::{
    GetTokenInformation, TOKEN_ELEVATION, TOKEN_QUERY, TokenElevation,
};
use windows_sys::Win32::Storage::FileSystem::*;
use windows_sys::Win32::System::Com::{
    CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED, CoCreateInstance, CoInitializeEx,
    CoTaskMemFree, CoUninitialize,
};
use windows_sys::Win32::System::Console::{
    AttachConsole, GetStdHandle, STD_OUTPUT_HANDLE, WriteConsoleW,
};
use windows_sys::Win32::System::DataExchange::{
    CloseClipboard, EmptyClipboard, OpenClipboard, SetClipboardData,
};
use windows_sys::Win32::System::Memory::{GMEM_MOVEABLE, GlobalAlloc, GlobalLock, GlobalUnlock};
use windows_sys::Win32::System::RestartManager::*;
use windows_sys::Win32::System::Threading::{
    OpenProcess, OpenProcessToken, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION,
    QueryFullProcessImageNameW,
};
use windows_sys::core::GUID;

// ---------------------------------------------------------------- 공간·쓰기

/// 경로에서 가장 가까운 이미 있는 폴더
pub fn existing_ancestor(path: &str) -> Option<String> {
    let mut p = path.trim_end_matches('\\').to_string();
    loop {
        if p.is_empty() {
            return None;
        }
        let w = wide(&p);
        let a = unsafe { GetFileAttributesW(w.as_ptr()) };
        if a != INVALID_FILE_ATTRIBUTES && (a & FILE_ATTRIBUTE_DIRECTORY) != 0 {
            return Some(p);
        }
        match p.rfind('\\') {
            Some(i) if i > 0 => {
                // "C:\" 처럼 드라이브 루트는 끝의 \를 남긴다
                if i == 2 && p.as_bytes()[1] == b':' {
                    let root = p[..3].to_string();
                    if p.len() == 3 {
                        return None;
                    }
                    p = root;
                } else {
                    p.truncate(i);
                }
            }
            _ => return None,
        }
    }
}

/// 남은 공간(바이트). 모르면 None
pub fn free_space(path: &str) -> Option<u64> {
    let dir = existing_ancestor(path)?;
    let mut d = dir.clone();
    if !d.ends_with('\\') {
        d.push('\\');
    }
    let w = wide(&d);
    let mut avail: u64 = 0;
    let ok = unsafe { GetDiskFreeSpaceExW(w.as_ptr(), &mut avail, null_mut(), null_mut()) };
    if ok != 0 { Some(avail) } else { None }
}

/// 쓰기 시험 파일 이름. 프로세스 ID와 차례 번호로 사용자 파일과 겹치지 않게 한다
fn probe_name(dir: &str, n: u32) -> String {
    format!("{dir}\\.cui-write-test-{}-{n}", std::process::id())
}

/// 폴더 안에 새 파일을 만들 수 있는지. 이미 있는 파일은 열지도 덮지도 않는다(CREATE_NEW):
/// 같은 이름이 있으면 다음 번호로 몇 번 더 시도한다. DELETE_ON_CLOSE는 우리가 새로 만든 파일에만 붙는다
fn probe_file(dir: &str) -> bool {
    for n in 0..8 {
        let f = wide(&probe_name(dir, n));
        let h = unsafe {
            CreateFileW(
                f.as_ptr(),
                GENERIC_WRITE,
                0,
                null(),
                CREATE_NEW,
                FILE_ATTRIBUTE_TEMPORARY | FILE_FLAG_DELETE_ON_CLOSE,
                null_mut(),
            )
        };
        if h != INVALID_HANDLE_VALUE {
            unsafe { CloseHandle(h) };
            return true;
        }
        if unsafe { GetLastError() } != ERROR_FILE_EXISTS {
            return false;
        }
    }
    false
}

/// 폴더를 만들 수 있고 그 안에 파일을 쓸 수 있는지. 만든 폴더·시험 파일은 지운다
pub fn can_write(path: &str) -> bool {
    let target = path.trim_end_matches('\\').to_string();
    let Some(base) = existing_ancestor(&target) else {
        return false;
    };
    // 만들어야 할 폴더들(얕은 것부터)
    let mut made: Vec<String> = Vec::new();
    let rest = target[base.len().min(target.len())..]
        .trim_start_matches('\\')
        .to_string();
    let mut cur = base.trim_end_matches('\\').to_string();
    let mut ok = true;
    if !rest.is_empty() {
        for part in rest.split('\\') {
            cur = format!("{cur}\\{part}");
            let w = wide(&cur);
            if unsafe { CreateDirectoryW(w.as_ptr(), null()) } == 0 {
                let e = unsafe { GetLastError() };
                if e != ERROR_ALREADY_EXISTS {
                    ok = false;
                    break;
                }
            } else {
                made.push(cur.clone());
            }
        }
    }
    if ok {
        ok = probe_file(&target);
    }
    for d in made.iter().rev() {
        let w = wide(d);
        unsafe { RemoveDirectoryW(w.as_ptr()) };
    }
    ok
}

// ---------------------------------------------------------------- 앱 실행 확인·닫기

#[derive(Debug, PartialEq, Eq, Clone, Copy)]
pub enum AppState {
    None,
    Running,
    Elevated,
}

struct Session(u32);
impl Drop for Session {
    fn drop(&mut self) {
        unsafe { RmEndSession(self.0) };
    }
}

fn session(paths: &[String]) -> Option<Session> {
    let mut h: u32 = 0;
    let mut key = [0u16; 64];
    if unsafe { RmStartSession(&mut h, 0, key.as_mut_ptr()) } != 0 {
        return None;
    }
    let s = Session(h);
    let ws: Vec<Vec<u16>> = paths
        .iter()
        .filter(|p| !p.is_empty())
        .map(|p| wide(p))
        .collect();
    let ptrs: Vec<*const u16> = ws.iter().map(|w| w.as_ptr()).collect();
    if unsafe { RmRegisterResources(h, ptrs.len() as u32, ptrs.as_ptr(), 0, null(), 0, null()) }
        != 0
    {
        return None;
    }
    Some(s)
}

fn list(s: &Session) -> Vec<RM_PROCESS_INFO> {
    let mut needed: u32 = 0;
    let mut count: u32 = 0;
    let mut reasons: u32 = 0;
    let mut v: Vec<RM_PROCESS_INFO> = Vec::new();
    for _ in 0..4 {
        v.resize(count.max(needed) as usize, unsafe { core::mem::zeroed() });
        count = v.len() as u32;
        let r = unsafe { RmGetList(s.0, &mut needed, &mut count, v.as_mut_ptr(), &mut reasons) };
        if r == 0 {
            v.truncate(count as usize);
            return v;
        }
        if r != ERROR_MORE_DATA {
            return Vec::new();
        }
    }
    Vec::new()
}

/// RmGetList는 RmShutdown 뒤에도 이미 끝난 프로세스를 목록에 남긴다(이 PC 실측: passive 업데이트가 앱이 닫혔는데도
/// app-close-failed로 멈췄다). 아직 살아 있는 것만 남긴다. 열 수 없으면(권한) 살아 있다고 본다
fn live(s: &Session) -> Vec<RM_PROCESS_INFO> {
    list(s)
        .into_iter()
        .filter(|p| unsafe {
            let h = OpenProcess(
                PROCESS_QUERY_LIMITED_INFORMATION
                    | windows_sys::Win32::System::Threading::PROCESS_SYNCHRONIZE,
                0,
                p.Process.dwProcessId,
            );
            if h.is_null() {
                return GetLastError() == ERROR_ACCESS_DENIED;
            }
            let r = windows_sys::Win32::System::Threading::WaitForSingleObject(h, 0);
            CloseHandle(h);
            r == windows_sys::Win32::Foundation::WAIT_TIMEOUT
        })
        .collect()
}

/// 프로세스 실행 파일 이름(경로 끝). 열 수 없으면 None
fn image_name(pid: u32) -> Option<String> {
    unsafe {
        let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if h.is_null() {
            return None;
        }
        let mut buf = [0u16; 1024];
        let mut len = buf.len() as u32;
        let ok = QueryFullProcessImageNameW(h, PROCESS_NAME_WIN32, buf.as_mut_ptr(), &mut len);
        CloseHandle(h);
        if ok == 0 {
            return None;
        }
        let full = String::from_utf16_lossy(&buf[..len as usize]);
        Some(file_name(&full))
    }
}

fn file_name(p: &str) -> String {
    p.rsplit(['\\', '/']).next().unwrap_or(p).to_lowercase()
}

/// RM 목록에서 우리 실행 파일로 도는 프로세스만 남긴다. RmGetList는 파일을 연 프로세스를 모두 돌려준다:
/// 탐색기(바로 가기 아이콘 읽기)·백신 검사처럼 파일만 잠깐 연 프로세스를 앱으로 세면 앱이 꺼져 있는데도
/// '앱이 열려 있어요'로 [제거]·[설치]를 막았다(v4 리뷰 26@125·25@150, CUI_LOG "act unconfirm was=false now=true").
/// 실행 파일 이름을 못 읽으면(권한) 서비스·탐색기·시스템 핵심 프로세스만 빼고 남긴다(관리자 권한 앱은 남는다)
fn ours(paths: &[String], l: Vec<RM_PROCESS_INFO>) -> Vec<RM_PROCESS_INFO> {
    let names: Vec<String> = paths
        .iter()
        .filter(|p| !p.is_empty())
        .map(|p| file_name(p))
        .collect();
    l.into_iter()
        .filter(|p| {
            let img = image_name(p.Process.dwProcessId);
            let keep = match &img {
                Some(n) => names.iter().any(|x| x == n),
                None => ![RmService, RmExplorer, RmCritical].contains(&p.ApplicationType),
            };
            crate::ui::dbg(&format!(
                "rm pid={} type={} image={} keep={keep}",
                p.Process.dwProcessId,
                p.ApplicationType,
                img.as_deref().unwrap_or("?")
            ));
            keep
        })
        .collect()
}

/// 프로세스만 등록한 RM 세션(우리 앱 프로세스만 닫으려고. 파일로 등록하면 그 파일을 연 탐색기도 닫는다)
fn session_procs(procs: &[RM_UNIQUE_PROCESS]) -> Option<Session> {
    let mut h: u32 = 0;
    let mut key = [0u16; 64];
    if unsafe { RmStartSession(&mut h, 0, key.as_mut_ptr()) } != 0 {
        return None;
    }
    let s = Session(h);
    if unsafe { RmRegisterResources(h, 0, null(), procs.len() as u32, procs.as_ptr(), 0, null()) }
        != 0
    {
        return None;
    }
    Some(s)
}

fn elevated(pid: u32) -> bool {
    unsafe {
        let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if h.is_null() {
            return GetLastError() == ERROR_ACCESS_DENIED;
        }
        let mut tok: HANDLE = null_mut();
        let ok = OpenProcessToken(h, TOKEN_QUERY, &mut tok);
        let e = GetLastError();
        CloseHandle(h);
        if ok == 0 {
            return e == ERROR_ACCESS_DENIED;
        }
        let mut el = TOKEN_ELEVATION { TokenIsElevated: 0 };
        let mut len = 0u32;
        let r = GetTokenInformation(
            tok,
            TokenElevation,
            &mut el as *mut _ as *mut c_void,
            4,
            &mut len,
        );
        CloseHandle(tok);
        r != 0 && el.TokenIsElevated != 0 && !self_elevated()
    }
}

fn self_elevated() -> bool {
    unsafe {
        let mut tok: HANDLE = null_mut();
        if OpenProcessToken(
            windows_sys::Win32::System::Threading::GetCurrentProcess(),
            TOKEN_QUERY,
            &mut tok,
        ) == 0
        {
            return false;
        }
        let mut el = TOKEN_ELEVATION { TokenIsElevated: 0 };
        let mut len = 0u32;
        let r = GetTokenInformation(
            tok,
            TokenElevation,
            &mut el as *mut _ as *mut c_void,
            4,
            &mut len,
        );
        CloseHandle(tok);
        r != 0 && el.TokenIsElevated != 0
    }
}

pub fn app_state(paths: &[String]) -> AppState {
    let Some(s) = session(paths) else {
        return AppState::None;
    };
    let l = ours(paths, live(&s));
    if l.is_empty() {
        return AppState::None;
    }
    if l.iter().any(|p| elevated(p.Process.dwProcessId)) {
        AppState::Elevated
    } else {
        AppState::Running
    }
}

static RM_CANCEL_SESSION: Mutex<u32> = Mutex::new(0);

/// 앱 닫기: ① 강제 없이(앱이 WM_QUERYENDSESSION을 받아 정리할 기회, 최대 limit_ms) ② 남으면 강제.
/// 결과 "ok" | "failed" | "elevated"
pub fn close_app(paths: &[String], limit_ms: u32) -> &'static str {
    let Some(files) = session(paths) else {
        return "ok";
    };
    let l = ours(paths, list(&files));
    drop(files);
    if l.is_empty() {
        return "ok";
    }
    if l.iter().any(|p| elevated(p.Process.dwProcessId)) {
        return "elevated";
    }
    // 우리 앱 프로세스만 등록한 세션으로 닫는다(같은 파일을 연 탐색기 등은 건드리지 않는다)
    let procs: Vec<RM_UNIQUE_PROCESS> = l.iter().map(|p| p.Process).collect();
    let Some(s) = session_procs(&procs) else {
        return "failed";
    };
    let h = s.0;
    *RM_CANCEL_SESSION.lock().unwrap() = h;
    let t = std::thread::spawn(move || unsafe { RmShutdown(h, 0, None) });
    let start = std::time::Instant::now();
    while !t.is_finished() && start.elapsed().as_millis() < limit_ms as u128 {
        std::thread::sleep(std::time::Duration::from_millis(50));
    }
    if !t.is_finished() {
        unsafe { RmCancelCurrentTask(h) };
    }
    let _ = t.join();
    if !live(&s).is_empty() {
        unsafe { RmShutdown(h, RmForceShutdown as u32, None) };
    }
    // 끝나기를 잠깐 기다린다
    for _ in 0..40 {
        let rest = live(&s);
        if rest.is_empty() {
            return "ok";
        }
        std::thread::sleep(std::time::Duration::from_millis(100));
    }
    let rest = live(&s);
    if rest.iter().any(|p| elevated(p.Process.dwProcessId)) {
        "elevated"
    } else {
        "failed"
    }
}

// ---------------------------------------------------------------- 받기(WinHTTP)

pub static CANCEL: AtomicBool = AtomicBool::new(false);

struct Inet(*mut c_void);
impl Drop for Inet {
    fn drop(&mut self) {
        if !self.0.is_null() {
            unsafe { WinHttpCloseHandle(self.0) };
        }
    }
}

/// 결과 "ok" | "cancel" | "error:<http|timeout|net|file>:<세부>"
pub fn download(url: &str, file: &str, progress: &mut dyn FnMut(u64, Option<u64>)) -> String {
    unsafe {
        let wurl = wide(url);
        let mut host = vec![0u16; 256];
        let mut pathbuf = vec![0u16; 2048];
        let mut uc: URL_COMPONENTS = core::mem::zeroed();
        uc.dwStructSize = core::mem::size_of::<URL_COMPONENTS>() as u32;
        uc.lpszHostName = host.as_mut_ptr();
        uc.dwHostNameLength = host.len() as u32;
        uc.lpszUrlPath = pathbuf.as_mut_ptr();
        uc.dwUrlPathLength = pathbuf.len() as u32;
        if WinHttpCrackUrl(wurl.as_ptr(), 0, 0, &mut uc) == 0 {
            return format!("error:net:crack {}", GetLastError());
        }
        let agent = wide("VOD-Setup");
        let ses = Inet(WinHttpOpen(
            agent.as_ptr(),
            WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY,
            null(),
            null(),
            0,
        ));
        let ses = if ses.0.is_null() {
            Inet(WinHttpOpen(
                agent.as_ptr(),
                WINHTTP_ACCESS_TYPE_DEFAULT_PROXY,
                null(),
                null(),
                0,
            ))
        } else {
            ses
        };
        if ses.0.is_null() {
            return format!("error:net:open {}", GetLastError());
        }
        WinHttpSetTimeouts(ses.0, 30000, 30000, 30000, 30000);
        let con = Inet(WinHttpConnect(ses.0, host.as_ptr(), uc.nPort, 0));
        if con.0.is_null() {
            return format!("error:net:connect {}", GetLastError());
        }
        let secure = uc.nScheme == WINHTTP_INTERNET_SCHEME_HTTPS;
        let verb = wide("GET");
        let req = Inet(WinHttpOpenRequest(
            con.0,
            verb.as_ptr(),
            pathbuf.as_ptr(),
            null(),
            null(),
            null(),
            if secure { WINHTTP_FLAG_SECURE } else { 0 },
        ));
        if req.0.is_null() {
            return format!("error:net:request {}", GetLastError());
        }
        if WinHttpSendRequest(req.0, null(), 0, null(), 0, 0, 0) == 0
            || WinHttpReceiveResponse(req.0, null_mut()) == 0
        {
            let e = GetLastError();
            return if e == ERROR_WINHTTP_TIMEOUT {
                format!("error:timeout:{e}")
            } else {
                format!("error:net:{e}")
            };
        }
        let mut status: u32 = 0;
        let mut len: u32 = 4;
        WinHttpQueryHeaders(
            req.0,
            WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
            null(),
            &mut status as *mut _ as *mut c_void,
            &mut len,
            null_mut(),
        );
        if !(200..300).contains(&status) {
            return format!("error:http:{status}");
        }
        let mut total: u64 = 0;
        let mut tl: u32 = 8;
        let has_total = WinHttpQueryHeaders(
            req.0,
            WINHTTP_QUERY_CONTENT_LENGTH | WINHTTP_QUERY_FLAG_NUMBER64,
            null(),
            &mut total as *mut _ as *mut c_void,
            &mut tl,
            null_mut(),
        ) != 0;
        let total = if has_total && total > 0 {
            Some(total)
        } else {
            None
        };
        let wf = wide(file);
        let h = CreateFileW(
            wf.as_ptr(),
            GENERIC_WRITE,
            0,
            null(),
            CREATE_ALWAYS,
            FILE_ATTRIBUTE_NORMAL,
            null_mut(),
        );
        if h == INVALID_HANDLE_VALUE {
            return format!("error:file:{}", GetLastError());
        }
        let mut done: u64 = 0;
        progress(0, total);
        let mut buf = vec![0u8; 64 * 1024];
        let result = loop {
            if CANCEL.load(Ordering::SeqCst) {
                break "cancel".to_string();
            }
            let mut got: u32 = 0;
            if WinHttpReadData(
                req.0,
                buf.as_mut_ptr() as *mut c_void,
                buf.len() as u32,
                &mut got,
            ) == 0
            {
                let e = GetLastError();
                break if e == ERROR_WINHTTP_TIMEOUT {
                    format!("error:timeout:{e}")
                } else {
                    format!("error:net:{e}")
                };
            }
            if got == 0 {
                break if total.is_some_and(|t| done < t) {
                    "error:net:short".to_string()
                } else {
                    "ok".to_string()
                };
            }
            let mut wr: u32 = 0;
            if WriteFile(h, buf.as_ptr(), got, &mut wr, null_mut()) == 0 || wr != got {
                break format!("error:file:{}", GetLastError());
            }
            done += got as u64;
            progress(done, total);
        };
        CloseHandle(h);
        if result != "ok" {
            DeleteFileW(wf.as_ptr());
        }
        result
    }
}

// ---------------------------------------------------------------- 환경

/// Windows 자체의 아키텍처(설치 파일이 x86·x64여도 ARM64 PC면 arm64). 문제 보고 글용
pub fn os_arch() -> &'static str {
    use windows_sys::Win32::System::SystemInformation::{
        GetNativeSystemInfo, PROCESSOR_ARCHITECTURE_AMD64, PROCESSOR_ARCHITECTURE_ARM64,
        PROCESSOR_ARCHITECTURE_INTEL, SYSTEM_INFO,
    };
    unsafe {
        let mut si: SYSTEM_INFO = core::mem::zeroed();
        GetNativeSystemInfo(&mut si);
        match si.Anonymous.Anonymous.wProcessorArchitecture {
            PROCESSOR_ARCHITECTURE_AMD64 => "x64",
            PROCESSOR_ARCHITECTURE_ARM64 => "arm64",
            PROCESSOR_ARCHITECTURE_INTEL => "x86",
            _ => "?",
        }
    }
}

// ---------------------------------------------------------------- 외부 설치 프로그램 기다리기

/// `cmd`(명령줄 전체)를 실행하고 끝나기를 기다린다(결정 35: 끝나지 않을 수 있는 단계의 [중지]와 시간 상한).
/// 결과: 종료 코드(10진) | "stop"(CANCEL, 사용자가 [중지]) | "timeout"(`limit_ms`를 넘김, 0이면 상한 없음) | "error:<세부>".
/// 프로세스를 작업 개체(job)에 넣어, 중지·시간 초과면 부트스트래퍼가 띄운 자식까지 함께 끝낸다.
/// 작업 개체에 넣지 못하면(바깥 job이 막는 등) 그 프로세스만 끝낸다
pub fn run_wait(cmd: &str, limit_ms: u64) -> String {
    use windows_sys::Win32::System::JobObjects::{
        AssignProcessToJobObject, CreateJobObjectW, TerminateJobObject,
    };
    use windows_sys::Win32::System::Threading::{
        CREATE_NO_WINDOW, CREATE_SUSPENDED, CreateProcessW, GetExitCodeProcess,
        PROCESS_INFORMATION, ResumeThread, STARTUPINFOW, TerminateProcess, WaitForSingleObject,
    };
    // CANCEL은 단계를 바꿀 때(cui::Stage) 비운다. 여기서 비우면 단계 시작과 이 호출 사이의 [중지]를 잃는다
    unsafe {
        let job = CreateJobObjectW(null(), null());
        let mut si: STARTUPINFOW = core::mem::zeroed();
        si.cb = core::mem::size_of::<STARTUPINFOW>() as u32;
        let mut pi: PROCESS_INFORMATION = core::mem::zeroed();
        let mut line = wide(cmd);
        // 콘솔 프로그램이면 창을 띄우지 않는다(창 프로그램인 부트스트래퍼에는 영향 없음)
        let ok = CreateProcessW(
            null(),
            line.as_mut_ptr(),
            null(),
            null(),
            0,
            CREATE_SUSPENDED | CREATE_NO_WINDOW,
            null(),
            null(),
            &si,
            &mut pi,
        );
        if ok == 0 {
            let e = GetLastError();
            if !job.is_null() {
                CloseHandle(job);
            }
            return format!("error:create:{e}");
        }
        let in_job = !job.is_null() && AssignProcessToJobObject(job, pi.hProcess) != 0;
        ResumeThread(pi.hThread);
        CloseHandle(pi.hThread);
        let start = std::time::Instant::now();
        let r = loop {
            let w = WaitForSingleObject(pi.hProcess, 100);
            if w == WAIT_OBJECT_0 {
                let mut code = 0u32;
                if GetExitCodeProcess(pi.hProcess, &mut code) == 0 {
                    break format!("error:exitcode:{}", GetLastError());
                }
                break (code as i32).to_string();
            }
            if w == WAIT_FAILED {
                break format!("error:wait:{}", GetLastError());
            }
            let stop = CANCEL.load(Ordering::SeqCst);
            let late = limit_ms > 0 && start.elapsed().as_millis() as u64 >= limit_ms;
            if stop || late {
                if in_job {
                    TerminateJobObject(job, 1);
                } else {
                    TerminateProcess(pi.hProcess, 1);
                }
                // 끝날 때까지 기다린다(설치 파일을 지우기 전에 잠금이 풀리게). 상한 5초
                let _ = WaitForSingleObject(pi.hProcess, 5000);
                break if stop {
                    "stop".into()
                } else {
                    "timeout".into()
                };
            }
        };
        CloseHandle(pi.hProcess);
        if !job.is_null() {
            CloseHandle(job);
        }
        r
    }
}

// ---------------------------------------------------------------- 서명 확인

/// Authenticode 서명이 올바르고 서명자가 Microsoft Corporation인지
pub fn verify_ms(file: &str) -> Result<(), String> {
    unsafe {
        let wf = wide(file);
        let mut fi: WINTRUST_FILE_INFO = core::mem::zeroed();
        fi.cbStruct = core::mem::size_of::<WINTRUST_FILE_INFO>() as u32;
        fi.pcwszFilePath = wf.as_ptr();
        let mut wd: WINTRUST_DATA = core::mem::zeroed();
        wd.cbStruct = core::mem::size_of::<WINTRUST_DATA>() as u32;
        wd.dwUIChoice = WTD_UI_NONE;
        wd.fdwRevocationChecks = WTD_REVOKE_NONE;
        wd.dwUnionChoice = WTD_CHOICE_FILE;
        wd.Anonymous.pFile = &mut fi;
        wd.dwStateAction = WTD_STATEACTION_VERIFY;
        wd.dwProvFlags = WTD_CACHE_ONLY_URL_RETRIEVAL;
        let mut action: GUID = WINTRUST_ACTION_GENERIC_VERIFY_V2;
        let r = WinVerifyTrust(
            INVALID_HANDLE_VALUE as HWND,
            &mut action,
            &mut wd as *mut _ as *mut c_void,
        );
        let mut subject = String::new();
        if r == 0 {
            let pd = WTHelperProvDataFromStateData(wd.hWVTStateData);
            if !pd.is_null() {
                let sg = WTHelperGetProvSignerFromChain(pd, 0, 0, 0);
                if !sg.is_null() && !(*sg).pasCertChain.is_null() && (*sg).csCertChain > 0 {
                    let cert = (*(*sg).pasCertChain).pCert;
                    let mut buf = [0u16; 256];
                    let n = CertGetNameStringW(
                        cert,
                        CERT_NAME_SIMPLE_DISPLAY_TYPE,
                        0,
                        null(),
                        buf.as_mut_ptr(),
                        256,
                    );
                    if n > 1 {
                        subject = String::from_utf16_lossy(&buf[..(n - 1) as usize]);
                    }
                }
            }
        }
        wd.dwStateAction = WTD_STATEACTION_CLOSE;
        WinVerifyTrust(
            INVALID_HANDLE_VALUE as HWND,
            &mut action,
            &mut wd as *mut _ as *mut c_void,
        );
        if r != 0 {
            return Err(format!("WinVerifyTrust 0x{:08X}", r as u32));
        }
        if subject_is_microsoft(&subject) {
            Ok(())
        } else {
            Err(format!("signer {subject}"))
        }
    }
}

pub fn subject_is_microsoft(subject: &str) -> bool {
    subject.trim() == "Microsoft Corporation"
}

// ---------------------------------------------------------------- 클립보드

/// 문자열(끝 NUL 포함)을 담은 움직일 수 있는 전역 메모리. 할당·잠금에 실패하면 None(만든 것은 푼다)
fn global_wide(w: &[u16]) -> Option<HGLOBAL> {
    unsafe {
        let mem = GlobalAlloc(GMEM_MOVEABLE, w.len() * 2);
        if mem.is_null() {
            return None;
        }
        let p = GlobalLock(mem) as *mut u16;
        if p.is_null() {
            GlobalFree(mem);
            return None;
        }
        core::ptr::copy_nonoverlapping(w.as_ptr(), p, w.len());
        GlobalUnlock(mem);
        Some(mem)
    }
}

pub fn copy_text(hwnd: HWND, s: &str) -> bool {
    // 할당·잠금·복사를 클립보드를 열기 전에 끝낸다: 실패해도 기존 클립보드 내용을 비우지 않는다
    let Some(mem) = global_wide(&wide(s)) else {
        return false;
    };
    unsafe {
        if OpenClipboard(hwnd) == 0 {
            GlobalFree(mem);
            return false;
        }
        EmptyClipboard();
        // CF_UNICODETEXT = 13. 성공하면 메모리는 시스템 것이 되고, 실패하면 우리가 푼다
        let ok = !SetClipboardData(13, mem as HANDLE).is_null();
        CloseClipboard();
        if !ok {
            GlobalFree(mem);
        }
        ok
    }
}

// ---------------------------------------------------------------- 폴더 고르기(IFileOpenDialog)

// 공개 Windows 인터페이스 ID(SDK 헤더 값). windows-sys는 인터페이스 IID를 싣지 않는다
const IID_IFILEOPENDIALOG: GUID = GUID::from_u128(0xd57c7288_d4ad_4768_be02_9d969532d960);
const IID_ISHELLITEM: GUID = GUID::from_u128(0x43826d1e_e718_42ee_bc55_a1e261c37bfe);

type Vtbl = *const *const c_void;

unsafe fn vfn<F: Copy>(obj: *mut c_void, idx: usize) -> F {
    unsafe {
        let vt = *(obj as *const Vtbl);
        let f = *vt.add(idx);
        core::mem::transmute_copy::<*const c_void, F>(&f)
    }
}

unsafe fn release(obj: *mut c_void) {
    if !obj.is_null() {
        unsafe {
            let f: unsafe extern "system" fn(*mut c_void) -> u32 = vfn(obj, 2);
            f(obj);
        }
    }
}

/// CoInitializeEx 짝 맞추기. 성공(S_OK·S_FALSE)한 호출만 Drop에서 CoUninitialize한다.
/// 다른 아파트로 이미 초기화돼 RPC_E_CHANGED_MODE 등 실패면 짝을 맞출 것이 없다
pub(crate) struct ComGuard {
    owned: bool,
}

impl ComGuard {
    pub(crate) fn sta() -> Self {
        let hr = unsafe { CoInitializeEx(null(), COINIT_APARTMENTTHREADED as u32) };
        Self {
            owned: com_init_needs_uninit(hr),
        }
    }
}

impl Drop for ComGuard {
    fn drop(&mut self) {
        if self.owned {
            unsafe { CoUninitialize() };
        }
    }
}

/// CoInitializeEx 반환값 중 CoUninitialize 짝이 필요한 것: S_OK(0)·S_FALSE(1)
pub(crate) fn com_init_needs_uninit(hr: i32) -> bool {
    hr == 0 || hr == 1
}

/// 폴더를 고르게 한다. 고르지 않으면 None
pub fn pick_folder(owner: HWND, title: &str, start: &str) -> Option<String> {
    let _com = ComGuard::sta();
    unsafe {
        let mut dlg: *mut c_void = null_mut();
        let clsid = windows_sys::Win32::UI::Shell::FileOpenDialog;
        if CoCreateInstance(
            &clsid,
            null_mut(),
            CLSCTX_INPROC_SERVER,
            &IID_IFILEOPENDIALOG,
            &mut dlg,
        ) != 0
            || dlg.is_null()
        {
            return None;
        }
        // GetOptions(10) / SetOptions(9): FOS_PICKFOLDERS 0x20 | FOS_FORCEFILESYSTEM 0x40
        let get_opts: unsafe extern "system" fn(*mut c_void, *mut u32) -> i32 = vfn(dlg, 10);
        let set_opts: unsafe extern "system" fn(*mut c_void, u32) -> i32 = vfn(dlg, 9);
        let mut o = 0u32;
        get_opts(dlg, &mut o);
        set_opts(dlg, o | 0x60);
        let set_title: unsafe extern "system" fn(*mut c_void, *const u16) -> i32 = vfn(dlg, 17);
        let wt = wide(title);
        set_title(dlg, wt.as_ptr());
        if !start.is_empty() {
            let ws = wide(start);
            let mut item: *mut c_void = null_mut();
            if windows_sys::Win32::UI::Shell::SHCreateItemFromParsingName(
                ws.as_ptr(),
                null_mut(),
                &IID_ISHELLITEM,
                &mut item,
            ) == 0
            {
                let set_folder: unsafe extern "system" fn(*mut c_void, *mut c_void) -> i32 =
                    vfn(dlg, 12);
                set_folder(dlg, item);
                release(item);
            }
        }
        let show: unsafe extern "system" fn(*mut c_void, HWND) -> i32 = vfn(dlg, 3);
        let mut out = None;
        if show(dlg, owner) == 0 {
            let get_result: unsafe extern "system" fn(*mut c_void, *mut *mut c_void) -> i32 =
                vfn(dlg, 20);
            let mut item: *mut c_void = null_mut();
            if get_result(dlg, &mut item) == 0 && !item.is_null() {
                let name: unsafe extern "system" fn(*mut c_void, i32, *mut *mut u16) -> i32 =
                    vfn(item, 5);
                let mut p: *mut u16 = null_mut();
                // SIGDN_FILESYSPATH
                if name(item, 0x80058000u32 as i32, &mut p) == 0 && !p.is_null() {
                    out = Some(from_wide(p));
                    CoTaskMemFree(p as *const c_void);
                }
                release(item);
            }
        }
        release(dlg);
        out
    }
}

// ---------------------------------------------------------------- 파일 교체·되돌리기(spec §15.4)

#[derive(Default)]
struct Journal {
    /// (대상, 옛 파일을 옮긴 이름이 있는지)
    files: Vec<(String, bool)>,
    /// 이번에 만든 폴더(얕은 것부터)
    dirs: Vec<String>,
}

static JOURNAL: Mutex<Option<Journal>> = Mutex::new(None);

fn old_name(t: &str) -> String {
    format!("{t}.cui-old")
}

/// 설치 폴더를 만들며 새로 만든 폴더를 기록한다
pub fn prepare_dir(dir: &str) -> bool {
    let target = dir.trim_end_matches('\\').to_string();
    let base = existing_ancestor(&target).unwrap_or_default();
    let rest = target[base.len().min(target.len())..]
        .trim_start_matches('\\')
        .to_string();
    let mut cur = base.trim_end_matches('\\').to_string();
    let mut j = JOURNAL.lock().unwrap();
    let jr = j.get_or_insert_with(Journal::default);
    if !rest.is_empty() {
        for part in rest.split('\\') {
            cur = format!("{cur}\\{part}");
            let w = wide(&cur);
            if unsafe { CreateDirectoryW(w.as_ptr(), null()) } != 0 {
                jr.dirs.push(cur.clone());
            } else if unsafe { GetLastError() } != ERROR_ALREADY_EXISTS {
                return false;
            }
        }
    }
    true
}

/// 대상 파일을 쓰기 전에 옛 파일을 옆 이름으로 옮긴다. 결과 "ok" | "locked:<코드>"
pub fn replace(target: &str) -> String {
    let w = wide(target);
    let exists = unsafe { GetFileAttributesW(w.as_ptr()) } != INVALID_FILE_ATTRIBUTES;
    let mut j = JOURNAL.lock().unwrap();
    let jr = j.get_or_insert_with(Journal::default);
    if !exists {
        jr.files.push((target.to_string(), false));
        return "ok".into();
    }
    let o = wide(&old_name(target));
    // 남아 있던 옛 사본(지난 설치의 잔여)을 먼저 치운다
    unsafe { DeleteFileW(o.as_ptr()) };
    if unsafe { MoveFileExW(w.as_ptr(), o.as_ptr(), MOVEFILE_REPLACE_EXISTING) } == 0 {
        return format!("locked:{}", unsafe { GetLastError() });
    }
    jr.files.push((target.to_string(), true));
    "ok".into()
}

/// 실패: 이번에 쓴 파일만 지우고 옛 파일을 되돌린다. 결과 "ok"(전부 되돌림) | "partial"
pub fn restore() -> &'static str {
    let mut j = JOURNAL.lock().unwrap();
    let Some(jr) = j.take() else { return "ok" };
    let mut ok = true;
    for (t, had_old) in jr.files.iter().rev() {
        let w = wide(t);
        unsafe { DeleteFileW(w.as_ptr()) };
        if *had_old {
            let o = wide(&old_name(t));
            if unsafe { MoveFileExW(o.as_ptr(), w.as_ptr(), MOVEFILE_REPLACE_EXISTING) } == 0 {
                ok = false;
            }
        } else if unsafe { GetFileAttributesW(w.as_ptr()) } != INVALID_FILE_ATTRIBUTES {
            ok = false;
        }
    }
    // 우리가 만든 폴더는 비어 있을 때만 지운다
    for d in jr.dirs.iter().rev() {
        let w = wide(d);
        unsafe { RemoveDirectoryW(w.as_ptr()) };
    }
    if ok { "ok" } else { "partial" }
}

/// 성공: 옛 사본을 지운다(못 지우면 남겨 두고 다음 설치·제거가 지운다)
pub fn commit() {
    let mut j = JOURNAL.lock().unwrap();
    if let Some(jr) = j.take() {
        for (t, had_old) in jr.files {
            if had_old {
                let o = wide(&old_name(&t));
                unsafe { DeleteFileW(o.as_ptr()) };
            }
        }
    }
}

// ---------------------------------------------------------------- 콘솔

pub fn console(line: &str) {
    unsafe {
        if AttachConsole(u32::MAX) == 0 {
            return;
        }
        let h = GetStdHandle(STD_OUTPUT_HANDLE);
        let w: Vec<u16> = format!("{line}\r\n").encode_utf16().collect();
        let mut n = 0u32;
        WriteConsoleW(h, w.as_ptr(), w.len() as u32, &mut n, null());
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn file_name_is_last_part_lowercase() {
        // RM 목록을 우리 실행 파일로 거를 때 경로 형식(대소문자·구분자)이 달라도 이름으로 맞춘다
        assert_eq!(
            file_name("C:\\Users\\a\\VOD 앱\\Chzzk-App.EXE"),
            "chzzk-app.exe"
        );
        assert_eq!(file_name("D:/x/chzzk-app.exe"), "chzzk-app.exe");
        assert_eq!(file_name("explorer.exe"), "explorer.exe");
    }

    #[test]
    fn signer_compare_is_exact() {
        assert!(subject_is_microsoft("Microsoft Corporation"));
        assert!(!subject_is_microsoft("Microsoft Corporation Fake"));
        assert!(!subject_is_microsoft("Contoso"));
    }

    #[test]
    fn replace_and_restore_roundtrip() {
        let dir = std::env::temp_dir().join(format!("cui-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let d = dir.to_string_lossy().to_string();
        assert!(prepare_dir(&format!("{d}\\a\\b")));
        let f = format!("{d}\\a\\b\\x.exe");
        std::fs::write(&f, b"old").unwrap();
        assert_eq!(replace(&f), "ok");
        assert!(!std::path::Path::new(&f).exists());
        std::fs::write(&f, b"new").unwrap();
        let g = format!("{d}\\a\\b\\new.exe");
        assert_eq!(replace(&g), "ok");
        std::fs::write(&g, b"n").unwrap();
        assert_eq!(restore(), "ok");
        assert_eq!(std::fs::read(&f).unwrap(), b"old");
        assert!(!std::path::Path::new(&g).exists());
        // 이미 있던 폴더 안에 사용자 파일이 있어도 폴더를 통째로 지우지 않는다
        assert!(std::path::Path::new(&format!("{d}\\a\\b")).exists());
        // 성공 경로: 옛 사본 지움
        assert_eq!(replace(&f), "ok");
        std::fs::write(&f, b"new2").unwrap();
        commit();
        assert!(!std::path::Path::new(&format!("{f}.cui-old")).exists());
        assert_eq!(std::fs::read(&f).unwrap(), b"new2");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn write_check_cleans_up() {
        let dir = std::env::temp_dir().join(format!("cui-w-{}", std::process::id()));
        let d = dir.to_string_lossy().to_string();
        assert!(can_write(&format!("{d}\\x\\y")));
        assert!(!dir.exists());
        assert!(free_space(&format!("{d}\\x")).is_some());
    }

    /// 쓰기 검사가 같은 이름의 기존 파일(옛 이름·새 이름 형식, 숨김 포함)을 비우거나 지우지 않는다
    #[test]
    fn write_check_keeps_existing_files() {
        let dir = std::env::temp_dir().join(format!("cui-wk-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let d = dir.to_string_lossy().to_string();
        let old = format!("{d}\\.cui-write-test");
        let n0 = probe_name(&d, 0);
        let n1 = probe_name(&d, 1);
        std::fs::write(&old, b"user-old").unwrap();
        std::fs::write(&n0, b"user-n0").unwrap();
        std::fs::write(&n1, b"user-n1").unwrap();
        // n1은 숨김 속성으로
        let w1 = wide(&n1);
        assert_ne!(
            unsafe { SetFileAttributesW(w1.as_ptr(), FILE_ATTRIBUTE_HIDDEN) },
            0
        );
        assert!(can_write(&d));
        assert_eq!(std::fs::read(&old).unwrap(), b"user-old");
        assert_eq!(std::fs::read(&n0).unwrap(), b"user-n0");
        assert_eq!(std::fs::read(&n1).unwrap(), b"user-n1");
        // 우리가 만든 시험 파일(다음 번호)은 남지 않는다
        assert!(!std::path::Path::new(&probe_name(&d, 2)).exists());
        let left: Vec<_> = std::fs::read_dir(&dir).unwrap().collect();
        assert_eq!(left.len(), 3);
        unsafe { SetFileAttributesW(w1.as_ptr(), FILE_ATTRIBUTE_NORMAL) };
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// 시험 이름이 모두 차 있으면 아무것도 덮지 않고 false
    #[test]
    fn write_probe_gives_up_without_overwriting() {
        let dir = std::env::temp_dir().join(format!("cui-wf-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let d = dir.to_string_lossy().to_string();
        for n in 0..8 {
            std::fs::write(probe_name(&d, n), format!("u{n}")).unwrap();
        }
        assert!(!probe_file(&d));
        for n in 0..8 {
            assert_eq!(
                std::fs::read_to_string(probe_name(&d, n)).unwrap(),
                format!("u{n}")
            );
        }
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn global_wide_copies_text_with_nul() {
        let w = wide("복사 abc");
        let mem = global_wide(&w).expect("alloc");
        unsafe {
            let p = GlobalLock(mem) as *const u16;
            assert!(!p.is_null());
            let got = std::slice::from_raw_parts(p, w.len());
            assert_eq!(got, &w[..]);
            assert_eq!(*got.last().unwrap(), 0);
            GlobalUnlock(mem);
            assert!(GlobalFree(mem).is_null());
        }
    }

    #[test]
    fn com_guard_balances_init() {
        assert!(com_init_needs_uninit(0));
        assert!(com_init_needs_uninit(1));
        // RPC_E_CHANGED_MODE
        assert!(!com_init_needs_uninit(0x8001_0106u32 as i32));
        std::thread::spawn(|| {
            {
                let a = ComGuard::sta();
                assert!(a.owned);
                // 이미 STA인 스레드(설치기 GUI 스레드와 같다)에서도 S_FALSE라 짝을 맞춘다
                let b = ComGuard::sta();
                assert!(b.owned);
            }
            // 짝이 모두 풀렸으면 다른 아파트(MTA)로 새로 초기화할 수 있다
            let hr = unsafe {
                CoInitializeEx(
                    null(),
                    windows_sys::Win32::System::Com::COINIT_MULTITHREADED as u32,
                )
            };
            assert_eq!(hr, 0);
            unsafe { CoUninitialize() };
        })
        .join()
        .unwrap();
    }
}

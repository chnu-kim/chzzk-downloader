//! 받은 파일을 기본 프로그램으로 연다(app.md 구현 중 변경 997).
//!
//! opener 플러그인은 Windows에서 숨은 PowerShell을 띄워 연다. 뜨는 데 0.4초쯤 더 걸리고, 그 안에서 실패해도 앱에는 성공으로
//! 돌아와 "눌렀는데 아무 일도 없다"가 된다. Windows에서는 셸 API로 바로 열어 실패를 받는다. macOS·Linux는 플러그인 그대로다.

use std::io;
use std::path::Path;

#[cfg(not(windows))]
pub fn open(path: &Path) -> io::Result<()> {
    tauri_plugin_opener::open_path(path, None::<&str>).map_err(io::Error::other)
}

/// 끝날 때까지 막는다(보통 수십 ms, 연결 프로그램을 고르는 창이 뜨면 고를 때까지). blocking 스레드에서 부른다.
#[cfg(windows)]
pub fn open(path: &Path) -> io::Result<()> {
    // 셸은 STA를 바라므로 COM 상태를 아는 새 스레드에서 연다
    let path = path.to_path_buf();
    std::thread::spawn(move || win::open(&path))
        .join()
        .unwrap_or_else(|_| Err(io::Error::other("파일 열기 스레드가 끝났다")))
}

#[cfg(windows)]
mod win {
    use std::io;
    use std::path::Path;

    use windows::Win32::Foundation::ERROR_NO_ASSOCIATION;
    use windows::Win32::System::Com::{
        COINIT_APARTMENTTHREADED, COINIT_DISABLE_OLE1DDE, CoInitializeEx, CoUninitialize,
    };
    use windows::Win32::UI::Shell::{
        SEE_MASK_FLAG_NO_UI, SEE_MASK_NOASYNC, SHELLEXECUTEINFOW, ShellExecuteExW,
    };
    use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
    use windows::core::{HSTRING, PCWSTR};

    pub(super) fn open(path: &Path) -> io::Result<()> {
        // SAFETY: 이 스레드에서만 쓰고, 성공했을 때만 짝을 맞춰 푼다
        let com =
            unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE) };
        // 오류는 앱이 보이므로 Windows의 오류 창은 끈다
        let mut r = run(path, SEE_MASK_NOASYNC | SEE_MASK_FLAG_NO_UI);
        // 연결된 프로그램이 없으면 Windows가 고르는 창을 띄우게 한다
        if r.as_ref()
            .is_err_and(|e| e.code() == ERROR_NO_ASSOCIATION.to_hresult())
        {
            r = run(path, SEE_MASK_NOASYNC);
        }
        if com.is_ok() {
            // SAFETY: 위 CoInitializeEx가 성공했다
            unsafe { CoUninitialize() };
        }
        r.map_err(io::Error::from)
    }

    fn run(path: &Path, mask: u32) -> windows::core::Result<()> {
        let file = HSTRING::from(path);
        let mut info = SHELLEXECUTEINFOW {
            cbSize: size_of::<SHELLEXECUTEINFOW>() as u32,
            fMask: mask,
            lpFile: PCWSTR(file.as_ptr()),
            nShow: SW_SHOWNORMAL.0,
            ..Default::default()
        };
        // SAFETY: `file`은 호출이 끝날 때까지 살아 있고, NOASYNC라 돌아온 뒤에는 쓰이지 않는다
        unsafe { ShellExecuteExW(&mut info) }
    }
}

#[cfg(all(test, windows))]
mod tests {
    use super::open;

    /// 열지 못한 것을 성공으로 돌려주지 않는다.
    #[test]
    fn a_file_that_cannot_be_opened_is_an_error() {
        let dir = tempfile::tempdir().unwrap();
        assert!(open(&dir.path().join("없는 파일.mp4")).is_err());
    }

    /// 손으로 돌린다(콘솔 창이 잠깐 뜬다): 대괄호·한글·물결표가 든 이름도 연다.
    #[test]
    #[ignore = "콘솔 창이 뜬다"]
    fn opens_names_with_brackets_and_hangul() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("[12월] 시험 ~ (1).cmd");
        std::fs::write(&file, "@echo ok> \"%~dp0opened.txt\"\r\n").unwrap();
        open(&file).unwrap();
        let mark = dir.path().join("opened.txt");
        for _ in 0..50 {
            if mark.exists() {
                return;
            }
            std::thread::sleep(std::time::Duration::from_millis(100));
        }
        panic!("열리지 않았다");
    }
}

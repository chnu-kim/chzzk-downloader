//! 받은 파일을 휴지통으로 보낸다(app.md 구현 중 변경 1013). 휴지통에 넣을 수 없는 파일은 지우지 않고 까닭을 돌려준다.
//!
//! Windows의 `IFileOperation::DeleteItem`은 휴지통이 없는 네트워크 드라이브에서 묻지 않고 영구히 지운다. 그래서 휴지통에 넣기만
//! 하는 `ITransferSource::RecycleItem`을 쓴다(trash-rs 5.4.1과 같은 까닭).

use std::path::Path;

use chzzk_shell::dto::TrashFailure;

/// 막는 호출이다. 멈춘 드라이브에서는 돌아오지 않을 수 있다
pub fn send(path: &Path) -> Result<(), TrashFailure> {
    imp(path)
}

#[cfg(windows)]
fn imp(path: &Path) -> Result<(), TrashFailure> {
    // 셸은 STA를 바라므로 COM 상태를 아는 새 스레드에서 한다
    let path = path.to_path_buf();
    std::thread::spawn(move || win::send(&path))
        .join()
        .unwrap_or(Err(TrashFailure::Failed))
}

#[cfg(target_os = "macos")]
fn imp(path: &Path) -> Result<(), TrashFailure> {
    use objc2_foundation::{NSFileManager, NSString, NSURL};

    /// NSFeatureUnsupportedError: 휴지통이 없는 볼륨
    const UNSUPPORTED: isize = 3328;
    let path = path.to_str().ok_or(TrashFailure::Failed)?;
    let url = NSURL::fileURLWithPath(&NSString::from_str(path));
    NSFileManager::defaultManager()
        .trashItemAtURL_resultingItemURL_error(&url, None)
        .map_err(|e| {
            tracing::warn!(code = e.code(), "휴지통으로 보내지 못했다");
            match e.code() {
                UNSUPPORTED => TrashFailure::NoTrash,
                _ => TrashFailure::Failed,
            }
        })
}

#[cfg(target_os = "linux")]
fn imp(path: &Path) -> Result<(), TrashFailure> {
    use gio::prelude::FileExt;

    gio::File::for_path(path)
        .trash(gio::Cancellable::NONE)
        .map_err(|e| match e.kind::<gio::IOErrorEnum>() {
            Some(gio::IOErrorEnum::NotSupported) => TrashFailure::NoTrash,
            kind => {
                // 문장에는 경로가 든다
                tracing::warn!(?kind, "휴지통으로 보내지 못했다");
                TrashFailure::Failed
            }
        })
}

#[cfg(windows)]
mod win {
    use std::path::Path;

    use chzzk_core::fsutil::native_separators;
    use chzzk_shell::dto::TrashFailure;
    use windows::Win32::Foundation::ERROR_SHARING_VIOLATION;
    use windows::Win32::System::Com::{
        COINIT_APARTMENTTHREADED, COINIT_DISABLE_OLE1DDE, CoInitializeEx, CoUninitialize,
    };
    use windows::Win32::UI::Shell::{
        BHID_Transfer, COPYENGINE_E_RECYCLE_BIN_NOT_FOUND, COPYENGINE_E_RECYCLE_FORCE_NUKE,
        COPYENGINE_E_RECYCLE_PATH_TOO_LONG, COPYENGINE_E_RECYCLE_SIZE_TOO_BIG,
        COPYENGINE_E_SHARING_VIOLATION_SRC, FOLDERID_RecycleBinFolder, IShellItem, ITransferSource,
        KF_FLAG_DEFAULT, SHCreateItemFromParsingName, SHGetKnownFolderItem, TSF_NORMAL,
    };
    use windows::core::{HSTRING, Result};

    pub(super) fn send(path: &Path) -> std::result::Result<(), TrashFailure> {
        // SAFETY: 이 스레드에서만 쓰고, 성공했을 때만 짝을 맞춰 푼다
        let com =
            unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE) };
        let r = recycle(path);
        if com.is_ok() {
            // SAFETY: 위 CoInitializeEx가 성공했다
            unsafe { CoUninitialize() };
        }
        r.map_err(|e| {
            let code = e.code();
            tracing::warn!(code = code.0, "휴지통으로 보내지 못했다");
            if [
                COPYENGINE_E_RECYCLE_BIN_NOT_FOUND,
                COPYENGINE_E_RECYCLE_FORCE_NUKE,
                COPYENGINE_E_RECYCLE_PATH_TOO_LONG,
                COPYENGINE_E_RECYCLE_SIZE_TOO_BIG,
            ]
            .contains(&code)
            {
                TrashFailure::NoTrash
            } else if code == COPYENGINE_E_SHARING_VIOLATION_SRC
                || code == ERROR_SHARING_VIOLATION.to_hresult()
            {
                TrashFailure::Busy
            } else {
                TrashFailure::Failed
            }
        })
    }

    fn recycle(path: &Path) -> Result<()> {
        let path = native_separators(path.to_path_buf());
        // SAFETY: 넘긴 문자열은 호출 동안 살아 있고, 돌려받은 것은 참조를 세는 COM 객체다
        unsafe {
            let item: IShellItem = SHCreateItemFromParsingName(&HSTRING::from(&*path), None)?;
            let bin: IShellItem =
                SHGetKnownFolderItem(&FOLDERID_RecycleBinFolder, KF_FLAG_DEFAULT, None)?;
            let source: ITransferSource = item.GetParent()?.BindToHandler(None, &BHID_Transfer)?;
            source
                .RecycleItem(&item, &bin, TSF_NORMAL.0 as u32)
                .map(|_| ())
        }
    }
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;

    #[test]
    fn a_missing_file_is_an_error() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(
            send(&dir.path().join("없는 파일.mp4")),
            Err(TrashFailure::Failed)
        );
    }

    #[test]
    fn a_file_in_use_stays() {
        use std::os::windows::fs::OpenOptionsExt;
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("쓰는 중.mp4");
        std::fs::write(&file, b"x").unwrap();
        let held = std::fs::File::options()
            .read(true)
            .share_mode(0)
            .open(&file)
            .unwrap();
        assert_eq!(send(&file), Err(TrashFailure::Busy));
        drop(held);
        assert!(file.is_file());
    }

    /// 진짜 휴지통에 넣으므로 손으로 돌린다. `CHZZK_TRASH_DIR`이 있으면 그 폴더(네트워크 주소 등)에서 하고, 휴지통에 못
    /// 넣는 곳이면 파일이 그대로인지 본다.
    #[test]
    #[ignore = "휴지통에 시험 파일이 남는다"]
    fn goes_to_the_trash_or_stays() {
        let base = std::env::var_os("CHZZK_TRASH_DIR").map_or_else(std::env::temp_dir, Into::into);
        let file = base.join("chzzk-휴지통 시험.mp4");
        std::fs::write(&file, b"x").unwrap();
        let r = send(&file);
        println!("{r:?}, 파일이 남았는가: {}", file.exists());
        assert_eq!(r.is_err(), file.exists());
    }
}

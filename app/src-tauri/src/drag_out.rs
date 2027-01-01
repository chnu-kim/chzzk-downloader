//! 받은 파일을 창 밖(탐색기·편집 프로그램)으로 끌어 놓는다(app.md 구현 중 변경 1009).
//!
//! 웹뷰의 끌기는 글만 내보낼 수 있어, 화면이 끌기를 시작하면 그것을 멈추고 셸의 파일 끌기로 바꾼다. 늘 복사다: 놓은 쪽이 원본을
//! 옮기거나 지우지 못한다. 실제 기기에서 확인한 Windows만 한다. 다른 OS의 화면은 줄을 끌 수 없게 둔다.

use std::path::PathBuf;

use chzzk_shell::error::AppError;
use tauri::{AppHandle, Runtime};

#[cfg(not(windows))]
pub async fn start<R: Runtime>(_app: AppHandle<R>, _path: PathBuf) -> Result<(), AppError> {
    Err(AppError::unsupported(
        "이 OS에서는 파일을 끌어낼 수 없습니다",
    ))
}

/// 놓거나 그만둘 때까지 기다린다. 그동안 창의 메시지는 OS의 끌기 고리가 돌린다
#[cfg(windows)]
pub async fn start<R: Runtime>(app: AppHandle<R>, path: PathBuf) -> Result<(), AppError> {
    use tauri::Manager;
    let fail = |e: &dyn std::fmt::Display| AppError::internal(format!("파일 끌기: {e}"));
    let (tx, rx) = tokio::sync::oneshot::channel();
    let handle = app.clone();
    app.run_on_main_thread(move || {
        let r = handle
            .get_webview_window("main")
            .and_then(|w| w.hwnd().ok())
            .ok_or_else(windows::core::Error::empty)
            .and_then(|h| win::drag(windows::Win32::Foundation::HWND(h.0), &path));
        let _ = tx.send(r);
    })
    .map_err(|e| fail(&e))?;
    rx.await.map_err(|e| fail(&e))?.map_err(|e| fail(&e))
}

#[cfg(windows)]
mod win {
    use std::path::Path;

    use windows::Win32::Foundation::HWND;
    use windows::Win32::System::Com::IDataObject;
    use windows::Win32::System::Ole::{DROPEFFECT_COPY, OleInitialize, OleUninitialize};
    use windows::Win32::UI::Shell::{
        BHID_DataObject, IShellItem, SHCreateItemFromParsingName, SHDoDragDrop,
    };
    use windows::core::{HSTRING, Result};

    /// 셸이 만든 데이터 묶음: 탐색기에서 끌 때와 같아 받는 프로그램을 가리지 않는다
    pub(super) fn data_of(path: &Path) -> Result<IDataObject> {
        // SAFETY: 이 스레드의 COM은 부르는 쪽이 열어 두었고, 문자열은 호출이 끝날 때까지 산다
        unsafe {
            let item: IShellItem = SHCreateItemFromParsingName(&HSTRING::from(path), None)?;
            item.BindToHandler(None, &BHID_DataObject)
        }
    }

    pub(super) fn drag(window: HWND, path: &Path) -> Result<()> {
        // SAFETY: 창의 스레드에서 부른다. 성공했을 때만 짝을 맞춰 푼다
        unsafe { OleInitialize(None)? };
        // 끄는 그림과 커서는 셸의 기본값이다(끌기 원본을 주지 않는다)
        let r = data_of(path)
            .and_then(|data| unsafe { SHDoDragDrop(Some(window), &data, None, DROPEFFECT_COPY) });
        // SAFETY: 위 OleInitialize가 성공했다
        unsafe { OleUninitialize() };
        r.map(|_| ())
    }
}

#[cfg(all(test, windows))]
mod tests {
    use windows::Win32::System::Com::{DVASPECT_CONTENT, FORMATETC, TYMED_HGLOBAL};
    use windows::Win32::System::Ole::{CF_HDROP, OleInitialize, ReleaseStgMedium};
    use windows::Win32::UI::Shell::{DragQueryFileW, HDROP};

    /// 받는 프로그램이 읽는 파일 목록에 그 경로 하나가 그대로 있다(한글·대괄호)
    #[test]
    fn data_carries_the_file_path() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("[12월] 시험 방송 ~ (1).mp4");
        std::fs::write(&file, b"x").unwrap();
        unsafe {
            OleInitialize(None).unwrap();
            let data = super::win::data_of(&file).unwrap();
            let mut medium = data
                .GetData(&FORMATETC {
                    cfFormat: CF_HDROP.0,
                    dwAspect: DVASPECT_CONTENT.0,
                    lindex: -1,
                    tymed: TYMED_HGLOBAL.0 as u32,
                    ..Default::default()
                })
                .unwrap();
            let drop = HDROP(medium.u.hGlobal.0);
            assert_eq!(DragQueryFileW(drop, u32::MAX, None), 1);
            let mut buf = [0u16; 1024];
            let n = DragQueryFileW(drop, 0, Some(&mut buf)) as usize;
            let got = String::from_utf16_lossy(&buf[..n]);
            assert!(got.ends_with("[12월] 시험 방송 ~ (1).mp4"), "{got}");
            ReleaseStgMedium(&mut medium);
        }
        assert!(super::win::data_of(&dir.path().join("없음.mp4")).is_err());
    }
}

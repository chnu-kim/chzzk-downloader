//! 받은 파일을 창 밖(탐색기·편집 프로그램)으로 끌어 놓는다(app.md 구현 중 변경 1009·1010, ADR-1002).
//!
//! 웹뷰의 끌기는 파일 경로를 넘기지 못한다. 셸이 탐색기와 같은 자료(`BHID_DataObject`)로 OLE 끌기를 시작한다. 복사만 허락한다:
//! 받는 쪽이 옮기면 내 파일이 파일을 잃는다. 실제 기기에서 확인한 Windows만 한다. 다른 OS의 화면은 줄을 끌 수 없게 둔다.

use std::collections::HashSet;
use std::io;
use std::path::PathBuf;
use std::time::{Duration, Instant};

use base64::Engine as _;
use chzzk_shell::error::AppError;
use serde::Deserialize;
use tauri::{AppHandle, Runtime};

/// 끌기를 시작하기까지 이보다 오래 걸렸으면 하지 않는다: 그새 다른 것을 누르고 있을 수 있다
const START_LIMIT: Duration = Duration::from_secs(2);

/// 놓거나 그만둘 때까지 기다린다. 그동안 창의 메시지는 OS의 끌기 고리가 돌린다
pub async fn start<R: Runtime>(
    app: AppHandle<R>,
    mut paths: Vec<PathBuf>,
    picture: Option<DragPicture>,
) -> Result<(), AppError> {
    // 같은 파일을 두 번 받은 기록을 함께 골랐을 수 있다
    let mut seen = HashSet::new();
    paths.retain(|p| seen.insert(p.clone()));
    let asked = Instant::now();
    let (tx, rx) = tokio::sync::oneshot::channel();
    // 메인 스레드가 멈춘 드라이브를 기다리지 않게 다른 스레드에서 먼저 만져 본다. 그 호출은 돌아오지 않을 수 있어 런타임의
    // 스레드를 쓰지 않는다
    std::thread::Builder::new()
        .name("file-drag".into())
        .spawn(move || {
            if let Some(gone) = paths.iter().find(|p| std::fs::metadata(p).is_err()) {
                let _ = tx.send(Err(AppError::file_missing(gone)));
                return;
            }
            let picture = picture.and_then(|p| p.decode());
            // 메인 스레드에 넘기지 못하면 `tx`가 버려져 아래에서 오류가 된다
            let _ = app.run_on_main_thread(move || {
                let r = if asked.elapsed() < START_LIMIT {
                    run(&paths, picture.as_ref())
                } else {
                    Ok(())
                };
                let _ = tx.send(r.map_err(|e| failed(&paths, &e)));
            });
        })
        .map_err(|e| AppError::internal(format!("파일 끌기: {e}")))?;
    rx.await
        .map_err(|e| AppError::internal(format!("파일 끌기: {e}")))?
}

/// 그새 파일이 없어진 것이면 그렇게 말한다. 그 밖의 까닭은 로그에 남긴다(경로는 적지 않는다)
fn failed(paths: &[PathBuf], e: &io::Error) -> AppError {
    if let Some(gone) = paths.iter().find(|p| matches!(p.try_exists(), Ok(false))) {
        return AppError::file_missing(gone);
    }
    tracing::warn!(error = %e, "파일 끌기를 시작하지 못했다");
    AppError::internal(format!("파일 끌기: {e}"))
}

/// 화면이 그려 보낸, 커서를 따라다닐 그림. 커서는 그림의 왼쪽 위에 놓인다
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DragPicture {
    width: u32,
    height: u32,
    /// RGBA 8비트(곱하지 않은 알파)를 base64로 적은 것
    rgba: String,
}

/// 그림 한 변의 상한(px)
const MAX_SIDE: u32 = 2048;

/// 그릴 수 있게 푼 그림: 알파를 곱한 BGRA
#[derive(Debug, PartialEq, Eq)]
#[cfg_attr(not(windows), allow(dead_code))]
pub struct Bitmap {
    width: i32,
    height: i32,
    bgra: Vec<u8>,
}

impl DragPicture {
    /// 크기와 바이트 수가 맞지 않으면 `None`이다. 그림이 없어도 끌기는 된다
    pub fn decode(&self) -> Option<Bitmap> {
        let side = 1..=MAX_SIDE;
        if !side.contains(&self.width) || !side.contains(&self.height) {
            return None;
        }
        let mut px = base64::engine::general_purpose::STANDARD
            .decode(&self.rgba)
            .ok()?;
        if px.len() != self.width as usize * self.height as usize * 4 {
            return None;
        }
        for p in px.as_chunks_mut::<4>().0 {
            let a = u16::from(p[3]);
            let mul = |c: u8| ((u16::from(c) * a + 127) / 255) as u8;
            (p[0], p[1], p[2]) = (mul(p[2]), mul(p[1]), mul(p[0]));
        }
        Some(Bitmap {
            width: self.width as i32,
            height: self.height as i32,
            bgra: px,
        })
    }
}

#[cfg(not(windows))]
fn run(_: &[PathBuf], _: Option<&Bitmap>) -> io::Result<()> {
    Err(io::ErrorKind::Unsupported.into())
}

/// 끌기가 끝날 때까지 막는다. 창이 있는 메인 스레드에서 부른다. 그새 단추를 뗐으면 아무 일도 하지 않는다.
#[cfg(windows)]
fn run(paths: &[PathBuf], picture: Option<&Bitmap>) -> io::Result<()> {
    win::run(paths, picture).map_err(io::Error::from)
}

#[cfg(windows)]
mod win {
    use std::path::PathBuf;
    use std::sync::mpsc::{RecvTimeoutError, Sender, channel};
    use std::time::{Duration, Instant};

    use chzzk_core::fsutil::native_separators;
    use windows::Win32::Foundation::{COLORREF, HWND, LPARAM, POINT, SIZE, WPARAM};
    use windows::Win32::Graphics::Gdi::{
        BI_RGB, BITMAPINFO, BITMAPINFOHEADER, CreateDIBSection, DIB_RGB_COLORS, DeleteObject,
    };
    use windows::Win32::System::Com::{CLSCTX_INPROC_SERVER, CoCreateInstance, IDataObject};
    use windows::Win32::System::Ole::{
        DROPEFFECT_COPY, IDropSource, OleInitialize, OleUninitialize,
    };
    use windows::Win32::System::Threading::GetCurrentThreadId;
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        GetAsyncKeyState, VK_ESCAPE, VK_LBUTTON, VK_RBUTTON,
    };
    use windows::Win32::UI::Shell::Common::ITEMIDLIST;
    use windows::Win32::UI::Shell::{
        BHID_DataObject, CLSID_DragDropHelper, IDragSourceHelper, ILFree, IShellItem,
        SHCreateItemFromParsingName, SHCreateShellItemArrayFromIDLists, SHDRAGIMAGE, SHDoDragDrop,
        SHGetIDListFromObject,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        GUITHREADINFO, GetClassNameW, GetGUIThreadInfo, GetSystemMetrics, PostMessageW,
        SM_SWAPBUTTON, WM_KEYDOWN, WM_KEYUP,
    };
    use windows::core::{HSTRING, Result};

    use super::Bitmap;

    /// 단추를 뗐는데도 끌기가 이만큼 끝나지 않으면 취소한다. 받는 쪽이 파일을 읽는 동안도 단추는 떼어져 있어 짧게 잡지 않는다
    const STUCK_AFTER: Duration = Duration::from_secs(5);
    const WATCH_EVERY: Duration = Duration::from_millis(250);
    /// OLE 끌기가 마우스를 쥐는 창
    const OLE_DRAG_WINDOW: &str = "CLIPBRDWNDCLASS";

    pub(super) fn run(paths: &[PathBuf], picture: Option<&Bitmap>) -> Result<()> {
        if !main_button_down() {
            return Ok(());
        }
        // SAFETY: 이 스레드에서만 쓰고, 성공했을 때만 짝을 맞춰 푼다. 메인 스레드는 STA다
        unsafe { OleInitialize(None)? };
        let r = drag(paths, picture);
        // SAFETY: 위 OleInitialize가 성공했다
        unsafe { OleUninitialize() };
        r
    }

    fn drag(paths: &[PathBuf], picture: Option<&Bitmap>) -> Result<()> {
        let data = data_object(paths)?;
        // 그림을 못 붙이면 Windows가 기본 그림을 보인다
        if let Some(Err(e)) = picture.map(|p| attach(p, &data)) {
            tracing::warn!(error = %e, "끌기 그림을 붙이지 못했다");
        }
        let watch = Watch::start();
        // SAFETY: `data`는 호출이 끝날 때까지 살아 있다. 보내는 쪽(None)은 셸이 만들어 준다
        let r = unsafe { SHDoDragDrop(None, &data, None::<&IDropSource>, DROPEFFECT_COPY) };
        drop(watch);
        r.map(|_| ())
    }

    /// 셸이 만든 항목 번호 목록. 버리면 푼다
    struct Pidl(*mut ITEMIDLIST);

    impl Drop for Pidl {
        fn drop(&mut self) {
            // SAFETY: 셸이 준 것을 한 번만 푼다
            unsafe { ILFree(Some(self.0)) };
        }
    }

    /// 파일들의 폴더가 서로 달라도 된다. 순서는 넘긴 그대로다
    pub(super) fn data_object(paths: &[PathBuf]) -> Result<IDataObject> {
        let mut pidls = Vec::with_capacity(paths.len());
        for path in paths {
            // 셸은 `/`가 섞인 경로를 거부한다(E_INVALIDARG)
            let path = native_separators(path.clone());
            // SAFETY: 넘긴 문자열은 호출 동안 살아 있고, 받은 목록은 `Pidl`이 푼다
            unsafe {
                let item: IShellItem = SHCreateItemFromParsingName(&HSTRING::from(&*path), None)?;
                pidls.push(Pidl(SHGetIDListFromObject(&item)?));
            }
        }
        let list: Vec<*const ITEMIDLIST> = pidls.iter().map(|p| p.0.cast_const()).collect();
        // SAFETY: `pidls`가 호출이 끝날 때까지 살아 있다. 돌려받은 것은 참조를 세는 COM 객체다
        unsafe { SHCreateShellItemArrayFromIDLists(&list)?.BindToHandler(None, &BHID_DataObject) }
    }

    pub(super) fn attach(p: &Bitmap, data: &IDataObject) -> Result<()> {
        let info = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: p.width,
                // 음수면 위에서 아래로 적힌 그림이다
                biHeight: -p.height,
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB.0,
                ..Default::default()
            },
            ..Default::default()
        };
        let mut bits = std::ptr::null_mut();
        // SAFETY: 만든 그림의 크기는 `bgra`의 길이와 같다(`decode`가 확인했다). 넘기지 못한 그림은 여기서 지운다
        unsafe {
            let bitmap = CreateDIBSection(None, &info, DIB_RGB_COLORS, &mut bits, None, 0)?;
            std::ptr::copy_nonoverlapping(p.bgra.as_ptr(), bits.cast::<u8>(), p.bgra.len());
            let image = SHDRAGIMAGE {
                sizeDragImage: SIZE {
                    cx: p.width,
                    cy: p.height,
                },
                ptOffset: POINT { x: 0, y: 0 },
                hbmpDragImage: bitmap,
                // 투명한 색을 따로 두지 않는다(CLR_NONE)
                crColorKey: COLORREF(u32::MAX),
            };
            let r = CoCreateInstance::<_, IDragSourceHelper>(
                &CLSID_DragDropHelper,
                None,
                CLSCTX_INPROC_SERVER,
            )
            .and_then(|h| h.InitializeFromBitmap(&image, data));
            if r.is_err() {
                let _ = DeleteObject(bitmap.into());
            }
            r
        }
    }

    fn down(vk: u16) -> bool {
        // SAFETY: 인자만 읽는다
        unsafe { GetAsyncKeyState(i32::from(vk)) < 0 }
    }

    /// 주 단추(왼손 설정이면 오른쪽)를 누르고 있는가
    fn main_button_down() -> bool {
        // SAFETY: 인자만 읽는다
        let swapped = unsafe { GetSystemMetrics(SM_SWAPBUTTON) } != 0;
        down(if swapped { VK_RBUTTON.0 } else { VK_LBUTTON.0 })
    }

    /// 드물게 단추를 뗀 것을 놓쳐 `DoDragDrop`이 돌아오지 않고 앱이 통째로 멈춘다(drag-rs 이슈 94). 끌기가 쥔 창에 Esc를 보내면
    /// 보통 길로 취소된다. 버리면 멈춘다
    struct Watch {
        _stop: Sender<()>,
    }

    impl Watch {
        fn start() -> Self {
            // SAFETY: 인자가 없다
            let thread = unsafe { GetCurrentThreadId() };
            let (tx, rx) = channel::<()>();
            let _ = std::thread::Builder::new()
                .name("file-drag-watch".into())
                .spawn(move || {
                    let mut since: Option<Instant> = None;
                    while rx.recv_timeout(WATCH_EVERY) == Err(RecvTimeoutError::Timeout) {
                        let window = (!down(VK_LBUTTON.0) && !down(VK_RBUTTON.0))
                            .then(|| drag_window(thread))
                            .flatten();
                        let Some(window) = window else {
                            since = None;
                            continue;
                        };
                        if since.get_or_insert_with(Instant::now).elapsed() >= STUCK_AFTER {
                            tracing::warn!("끝나지 않는 끌기를 취소한다");
                            cancel(window);
                            since = None;
                        }
                    }
                });
            Self { _stop: tx }
        }
    }

    /// 그 스레드에서 마우스를 쥔 창이 OLE 끌기의 창이면 준다
    fn drag_window(thread: u32) -> Option<HWND> {
        let mut info = GUITHREADINFO {
            cbSize: size_of::<GUITHREADINFO>() as u32,
            ..Default::default()
        };
        let mut name = [0u16; 32];
        // SAFETY: 두 버퍼 모두 호출 동안 살아 있고 크기를 함께 넘긴다
        let len = unsafe {
            GetGUIThreadInfo(thread, &mut info).ok()?;
            if info.hwndCapture.is_invalid() {
                return None;
            }
            GetClassNameW(info.hwndCapture, &mut name)
        };
        let name = String::from_utf16_lossy(&name[..usize::try_from(len).ok()?]);
        (name == OLE_DRAG_WINDOW).then_some(info.hwndCapture)
    }

    fn cancel(window: HWND) {
        for msg in [WM_KEYDOWN, WM_KEYUP] {
            // SAFETY: 메시지를 줄에 넣기만 한다. 창이 그새 없어졌으면 실패로 끝난다
            let _ = unsafe {
                PostMessageW(
                    Some(window),
                    msg,
                    WPARAM(usize::from(VK_ESCAPE.0)),
                    LPARAM(0),
                )
            };
        }
    }
}

#[cfg(test)]
mod tests {
    use chzzk_shell::error::ErrorCode;

    use super::*;

    #[test]
    fn a_file_that_vanished_is_missing_not_broken() {
        let dir = tempfile::tempdir().unwrap();
        let e = io::Error::from(io::ErrorKind::InvalidInput);
        let here = dir.path().to_path_buf();
        let gone = dir.path().join("a.mp4");
        let code = |p: &[PathBuf]| failed(p, &e).code;
        assert_eq!(code(std::slice::from_ref(&here)), ErrorCode::Internal);
        assert_eq!(code(&[here, gone]), ErrorCode::FileMissing);
    }

    fn picture(width: u32, height: u32, rgba: &[u8]) -> DragPicture {
        DragPicture {
            width,
            height,
            rgba: base64::engine::general_purpose::STANDARD.encode(rgba),
        }
    }

    #[test]
    fn a_picture_becomes_premultiplied_bgra() {
        let b = picture(2, 1, &[255, 0, 0, 255, 200, 100, 50, 0])
            .decode()
            .unwrap();
        assert_eq!((b.width, b.height), (2, 1));
        assert_eq!(b.bgra, [0, 0, 255, 255, 0, 0, 0, 0]);
        let half = picture(1, 1, &[200, 100, 50, 128]).decode().unwrap();
        assert_eq!(half.bgra, [25, 50, 100, 128]);
    }

    #[test]
    fn a_picture_that_does_not_fit_its_size_is_ignored() {
        assert_eq!(picture(2, 1, &[0; 4]).decode(), None);
        assert_eq!(picture(0, 1, &[]).decode(), None);
        assert_eq!(picture(MAX_SIDE + 1, 1, &[0; 4]).decode(), None);
        let broken = DragPicture {
            width: 1,
            height: 1,
            rgba: "?".into(),
        };
        assert_eq!(broken.decode(), None);
    }

    /// 끌어 줄 자료에 파일 경로가 든다(탐색기가 주는 것과 같은 `CF_HDROP`). 그림도 붙는다.
    #[cfg(windows)]
    #[test]
    fn the_data_names_every_file_and_takes_a_picture() {
        use windows::Win32::System::Com::{DVASPECT_CONTENT, FORMATETC, TYMED_HGLOBAL};
        use windows::Win32::System::Ole::{CF_HDROP, OleInitialize, ReleaseStgMedium};
        use windows::Win32::UI::Shell::{DragQueryFileW, HDROP};

        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("[12월] 시험 ~ (1).mp4");
        std::fs::write(&file, b"x").unwrap();
        // 채널마다 폴더가 다른 파일도 한 번에 나간다
        let other = dir.path().join("다른 채널").join("녹화.mp4");
        std::fs::create_dir(other.parent().unwrap()).unwrap();
        std::fs::write(&other, b"x").unwrap();
        let files = [file.clone(), other];
        // SAFETY: 이 시험 스레드에서만 쓴다. 받은 자료는 읽은 뒤 푼다
        unsafe {
            OleInitialize(None).unwrap();
            let data = win::data_object(&files).unwrap();
            win::attach(&picture(1, 1, &[1, 2, 3, 255]).decode().unwrap(), &data).unwrap();
            let mut medium = data
                .GetData(&FORMATETC {
                    cfFormat: CF_HDROP.0,
                    ptd: std::ptr::null_mut(),
                    dwAspect: DVASPECT_CONTENT.0,
                    lindex: -1,
                    tymed: TYMED_HGLOBAL.0 as u32,
                })
                .unwrap();
            let drop = HDROP(medium.u.hGlobal.0);
            let got: Vec<PathBuf> = (0..DragQueryFileW(drop, u32::MAX, None))
                .map(|i| {
                    let mut name = [0u16; 1024];
                    let n = DragQueryFileW(drop, i, Some(&mut name)) as usize;
                    PathBuf::from(String::from_utf16_lossy(&name[..n]))
                })
                .collect();
            ReleaseStgMedium(&mut medium);
            let names = |l: &[PathBuf]| -> Vec<_> {
                l.iter()
                    .map(|p| p.file_name().unwrap().to_owned())
                    .collect()
            };
            assert_eq!(names(&got), names(&files));
        }
        assert!(win::data_object(&[file.clone(), dir.path().join("없는 파일.mp4")]).is_err());
        // 명령줄에 `D:/영상`처럼 적은 폴더로 받은 파일
        let mixed = file.to_str().unwrap().replace('\\', "/");
        win::data_object(&[PathBuf::from(mixed)]).unwrap();
    }
}

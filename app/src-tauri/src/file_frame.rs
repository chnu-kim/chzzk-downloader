//! 받은 영상 파일의 장면 그림(app.md 구현 중 변경 1010, Windows). 탐색기가 보이는 것과 같은 그림을 셸에서 받아 JPEG로 바꾼다.

use std::path::Path;

use chzzk_core::fsutil::native_separators;
use windows::Win32::Foundation::{E_FAIL, HGLOBAL, SIZE};
use windows::Win32::Graphics::Gdi::{DeleteObject, HPALETTE};
use windows::Win32::Graphics::Imaging::{
    CLSID_WICImagingFactory, GUID_ContainerFormatJpeg, IWICImagingFactory, WICBitmapEncoderNoCache,
    WICBitmapIgnoreAlpha,
};
use windows::Win32::System::Com::StructuredStorage::CreateStreamOnHGlobal;
use windows::Win32::System::Com::{
    CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED, COINIT_DISABLE_OLE1DDE, CoCreateInstance,
    CoInitializeEx, CoUninitialize, IStream, STREAM_SEEK_END, STREAM_SEEK_SET,
};
use windows::Win32::UI::Shell::{
    IShellItemImageFactory, SHCreateItemFromParsingName, SIIGBF_THUMBNAILONLY,
};
use windows::core::{HSTRING, Result};

/// 그림을 담을 네모. 줄의 그림보다 넉넉해 높은 배율에서도 흐리지 않다
const BOX: SIZE = SIZE { cx: 480, cy: 480 };

/// 장면을 얻지 못하면(다른 형식, 읽을 수 없는 파일) `None`이다. 막는 호출이고, 다른 일을 하지 않는 스레드에서 부른다.
pub fn frame(path: &Path) -> Option<Vec<u8>> {
    // SAFETY: 이 스레드에서만 쓰고, 성공했을 때만 짝을 맞춰 푼다
    let com = unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE) };
    let r = scene(path);
    if com.is_ok() {
        // SAFETY: 위 CoInitializeEx가 성공했다
        unsafe { CoUninitialize() };
    }
    r.inspect_err(|e| tracing::debug!(error = %e, "파일의 장면을 얻지 못했다"))
        .ok()
}

/// 상자가 흩어진 긴 녹화는 셸이 몇 초 만에 포기하고, 그동안 다른 파일의 그림까지 막는다(app.md 구현 중 변경 1014). 그런
/// 파일은 장면 하나만 담은 작은 mp4를 대신 준다. 그 밖의 파일은 그대로 주고, 안 되면 작은 mp4로 한 번 더 한다.
fn scene(path: &Path) -> Result<Vec<u8>> {
    if !chzzk_core::is_scattered(path).unwrap_or(false) {
        let whole = jpeg(path);
        if whole.is_ok() {
            return whole;
        }
    }
    let io = |e: std::io::Error| windows::core::Error::new(E_FAIL, e.to_string());
    let small = chzzk_core::still(path).map_err(io)?;
    // 셸은 경로로만 받는다. 이 값이 사라질 때 파일도 지운다
    let mut file = tempfile::Builder::new()
        .prefix("chzzk-frame-")
        .suffix(".mp4")
        .tempfile()
        .map_err(io)?;
    std::io::Write::write_all(&mut file, &small).map_err(io)?;
    jpeg(&file.into_temp_path())
}

fn jpeg(path: &Path) -> Result<Vec<u8>> {
    let path = HSTRING::from(&*native_separators(path.to_path_buf()));
    // SAFETY: 넘긴 문자열과 버퍼는 호출 동안 살아 있다. 받은 비트맵은 옮겨 담은 뒤 여기서 지운다
    unsafe {
        let item: IShellItemImageFactory = SHCreateItemFromParsingName(&path, None)?;
        // 아이콘으로 대신하지 않는다: 그러면 화면의 아이콘이 낫다
        let bitmap = item.GetImage(BOX, SIIGBF_THUMBNAILONLY)?;
        let wic = CoCreateInstance::<_, IWICImagingFactory>(
            &CLSID_WICImagingFactory,
            None,
            CLSCTX_INPROC_SERVER,
        );
        let source = wic.and_then(|w| {
            w.CreateBitmapFromHBITMAP(bitmap, HPALETTE::default(), WICBitmapIgnoreAlpha)
                .map(|b| (w, b))
        });
        let _ = DeleteObject(bitmap.into());
        let (wic, source) = source?;

        let stream = CreateStreamOnHGlobal(HGLOBAL::default(), true)?;
        let encoder = wic.CreateEncoder(&GUID_ContainerFormatJpeg, std::ptr::null())?;
        encoder.Initialize(&stream, WICBitmapEncoderNoCache)?;
        let mut page = None;
        encoder.CreateNewFrame(&mut page, std::ptr::null_mut())?;
        let page = page.ok_or_else(windows::core::Error::empty)?;
        page.Initialize(None)?;
        page.WriteSource(&source, std::ptr::null())?;
        page.Commit()?;
        encoder.Commit()?;
        read_all(&stream)
    }
}

fn read_all(stream: &IStream) -> Result<Vec<u8>> {
    let (mut len, mut got) = (0u64, 0u32);
    // SAFETY: 읽는 크기는 `out`의 길이다
    unsafe {
        stream.Seek(0, STREAM_SEEK_END, Some(&mut len))?;
        stream.Seek(0, STREAM_SEEK_SET, None)?;
        let mut out = vec![0u8; len as usize];
        stream
            .Read(out.as_mut_ptr().cast(), out.len() as u32, Some(&mut got))
            .ok()?;
        out.truncate(got as usize);
        Ok(out)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 그림 파일도 같은 길로 나온다(시험에 쓸 진짜 영상이 저장소에 없다). `/`가 섞인 경로도 된다.
    #[test]
    fn a_file_with_a_picture_gives_a_jpeg() {
        let icon = Path::new(env!("CARGO_MANIFEST_DIR")).join("icons/icon.png");
        let mixed = icon.to_str().unwrap().replace('\\', "/");
        let data = frame(Path::new(&mixed)).unwrap();
        assert!(data.starts_with(&[0xff, 0xd8, 0xff]), "{:?}", &data[..4]);
    }

    #[test]
    fn a_file_without_a_picture_gives_none() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("a.mp4");
        std::fs::write(&file, b"x").unwrap();
        assert_eq!(frame(&file), None);
        assert_eq!(frame(&dir.path().join("없음.mp4")), None);
    }

    /// 손으로 돌린다: 진짜 영상에서 얻은 그림을 본다.
    #[test]
    #[ignore = "CHZZK_FRAME_IN(영상)과 CHZZK_FRAME_OUT(그림)이 있어야 한다"]
    fn frame_of_a_real_video() {
        let at = |k| std::path::PathBuf::from(std::env::var_os(k).unwrap());
        std::fs::write(at("CHZZK_FRAME_OUT"), frame(&at("CHZZK_FRAME_IN")).unwrap()).unwrap();
    }
}

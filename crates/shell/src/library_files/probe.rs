//! 파일에 닿는 자리. 멈춘 드라이브·권한 오류를 시험이 흉내 낼 수 있게 한곳에 모은다.

use std::io;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use chzzk_core::ReadTags;

/// 파일이나 폴더의 상태(링크를 따라간다).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct FileStat {
    pub is_file: bool,
    pub is_dir: bool,
    pub len: u64,
    /// 수정 시각(unix 초)
    pub modified: Option<u64>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum EntryKind {
    File,
    Dir,
    /// 링크·정션, 숨김, 그 밖. 들어가지도 읽지도 않는다
    Skip,
}

/// 폴더 안의 항목 하나.
#[derive(Clone)]
pub struct Entry {
    pub path: PathBuf,
    pub kind: EntryKind,
}

pub type Entries = Box<dyn Iterator<Item = io::Result<Entry>>>;

/// 파일 접근. 모두 막는 호출이고 멈춘 드라이브에서는 돌아오지 않을 수 있다.
pub trait FileProbe: Send + Sync + 'static {
    fn stat(&self, path: &Path) -> io::Result<FileStat>;
    fn read_tags(&self, path: &Path) -> io::Result<Option<ReadTags>>;
    fn read_dir(&self, path: &Path) -> io::Result<Entries>;
}

/// 실제 디스크.
#[derive(Clone, Copy, Debug, Default)]
pub struct Disk;

impl FileProbe for Disk {
    fn stat(&self, path: &Path) -> io::Result<FileStat> {
        let m = std::fs::metadata(path)?;
        Ok(FileStat {
            is_file: m.is_file(),
            is_dir: m.is_dir(),
            len: m.len(),
            modified: m
                .modified()
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_secs()),
        })
    }

    fn read_tags(&self, path: &Path) -> io::Result<Option<ReadTags>> {
        chzzk_core::read_tags(path)
    }

    fn read_dir(&self, path: &Path) -> io::Result<Entries> {
        Ok(Box::new(std::fs::read_dir(path)?.map(|e| {
            let e = e?;
            Ok(Entry {
                kind: kind_of(&e)?,
                path: e.path(),
            })
        })))
    }
}

fn kind_of(e: &std::fs::DirEntry) -> io::Result<EntryKind> {
    // 링크와 정션(Windows의 이름 대체 지점)은 둘 다 `is_symlink`다
    let t = e.file_type()?;
    Ok(if t.is_symlink() || hidden(e) {
        EntryKind::Skip
    } else if t.is_dir() {
        EntryKind::Dir
    } else if t.is_file() {
        EntryKind::File
    } else {
        EntryKind::Skip
    })
}

fn hidden(e: &std::fs::DirEntry) -> bool {
    if e.file_name().as_encoded_bytes().starts_with(b".") {
        return true;
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        const FILE_ATTRIBUTE_HIDDEN: u32 = 0x2;
        // 폴더 목록에 든 값이라 디스크를 다시 읽지 않는다
        e.metadata()
            .is_ok_and(|m| m.file_attributes() & FILE_ATTRIBUTE_HIDDEN != 0)
    }
    #[cfg(not(windows))]
    false
}

/// 그 이름이 없다는 답인가(위 폴더가 없거나 폴더 자리에 파일이 있는 것 포함).
pub(super) fn absent(e: &io::Error) -> bool {
    matches!(
        e.kind(),
        io::ErrorKind::NotFound | io::ErrorKind::NotADirectory
    )
}

/// 드라이브가 연결되어 있지 않다는 답인가(이름이 없다는 답 제외).
pub(super) fn device_gone(e: &io::Error) -> bool {
    #[cfg(windows)]
    /// INVALID_DRIVE, NOT_READY, REM_NOT_LIST, BAD_NETPATH, DEV_NOT_EXIST, NETNAME_DELETED, BAD_NET_NAME,
    /// NO_MEDIA_IN_DRIVE, DEVICE_NOT_CONNECTED, NO_NET_OR_BAD_PATH, NETWORK_UNREACHABLE, HOST_UNREACHABLE
    const CODES: &[i32] = &[15, 21, 51, 53, 55, 64, 67, 1112, 1167, 1203, 1231, 1232];
    #[cfg(target_os = "linux")]
    const CODES: &[i32] = &[
        libc::ENODEV,
        libc::ENXIO,
        libc::ENOTCONN,
        libc::ESTALE,
        libc::ENOMEDIUM,
    ];
    #[cfg(all(unix, not(target_os = "linux")))]
    const CODES: &[i32] = &[libc::ENODEV, libc::ENXIO, libc::ENOTCONN, libc::ESTALE];
    e.raw_os_error().is_some_and(|c| CODES.contains(&c))
}

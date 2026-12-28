//! 경로가 놓인 드라이브. 글자만 보므로 세 OS의 규칙을 한 호스트에서 시험한다.

use std::fmt;
use std::path::{Path, PathBuf};

use chzzk_core::Platform;

/// 드라이브 하나. `Debug`는 이름을 찍지 않는다(외장 볼륨·공유 이름은 사용자가 지은 것이다).
#[derive(Clone, PartialEq, Eq)]
pub struct Drive {
    /// 화면에 보일 이름: `D:`, `\\서버\공유`, 외장 볼륨 이름
    pub label: String,
    /// 이것이 없으면 드라이브가 연결되어 있지 않은 것이다
    pub root: PathBuf,
    /// 드라이브를 빼도 빈 폴더가 남을 수 있는 자리(Linux의 마운트 폴더)
    pub mount_dir: bool,
}

impl fmt::Debug for Drive {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("Drive")
            .field("mount_dir", &self.mount_dir)
            .finish_non_exhaustive()
    }
}

/// `path`(파일)가 놓인 드라이브. 내장 디스크거나 알 수 없는 모양이면 `None`이다. Windows의 드라이브 문자는 내장이어도 준다.
pub fn drive_of(path: &Path, platform: Platform) -> Option<Drive> {
    let s = path.to_str()?;
    match platform {
        Platform::Windows => windows(s),
        Platform::MacOs => mounted(s, "/Volumes/", 1, false),
        Platform::Linux => mounted(s, "/run/media/", 2, true)
            .or_else(|| mounted(s, "/media/", 2, true))
            .or_else(|| mounted(s, "/mnt/", 1, true)),
    }
}

/// 폴더 `dir`이 놓인 드라이브. [`drive_of`]에 외장 드라이브의 맨 위 폴더를 그대로 주면 그 이름을 파일로 보아 내장 디스크가 된다.
pub fn drive_of_dir(dir: &Path, platform: Platform) -> Option<Drive> {
    let dir = dir.to_str()?;
    drive_of(Path::new(&format!("{dir}/_")), platform)
}

fn windows(path: &str) -> Option<Drive> {
    let s = path.replace('/', "\\");
    let (s, verbatim) = match s.strip_prefix(r"\\?\") {
        Some(rest) => (rest, true),
        None => (s.as_str(), false),
    };
    let unc = if verbatim {
        s.strip_prefix(r"UNC\")
    } else {
        s.strip_prefix(r"\\")
    };
    if let Some(rest) = unc {
        let mut parts = rest.split('\\').filter(|p| !p.is_empty());
        let (server, share) = (parts.next()?, parts.next()?);
        if matches!(server, "." | "?") {
            return None;
        }
        let label = format!(r"\\{server}\{share}");
        return Some(Drive {
            root: PathBuf::from(&label),
            label,
            mount_dir: false,
        });
    }
    let mut chars = s.chars();
    let letter = chars.next().filter(char::is_ascii_alphabetic)?;
    if chars.next() != Some(':') || chars.next() != Some('\\') {
        return None;
    }
    let label = format!("{}:", letter.to_ascii_uppercase());
    Some(Drive {
        root: PathBuf::from(format!("{label}\\")),
        label,
        mount_dir: false,
    })
}

/// `base` 아래 `depth`번째 폴더가 드라이브인 모양. 파일 바로 위까지만 드라이브로 본다(`/media/이름/파일`).
fn mounted(path: &str, base: &str, depth: usize, mount_dir: bool) -> Option<Drive> {
    let parts: Vec<&str> = path
        .strip_prefix(base)?
        .split('/')
        .filter(|p| !p.is_empty())
        .collect();
    let take = depth.min(parts.len().checked_sub(1)?);
    let label = parts[..take].last()?.to_string();
    Some(Drive {
        root: PathBuf::from(format!("{base}{}", parts[..take].join("/"))),
        label,
        mount_dir,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn of(path: &str, p: Platform) -> Option<(String, String)> {
        drive_of(Path::new(path), p).map(|d| (d.label, d.root.to_str().unwrap().to_string()))
    }

    fn some(label: &str, root: &str) -> Option<(String, String)> {
        Some((label.into(), root.into()))
    }

    #[test]
    fn windows_drives() {
        let of = |p| of(p, Platform::Windows);
        assert_eq!(of(r"D:\영상\a.mp4"), some("D:", r"D:\"));
        assert_eq!(of(r"d:/영상/a.mp4"), some("D:", r"D:\"));
        assert_eq!(of(r"\\?\D:\영상\a.mp4"), some("D:", r"D:\"));
        let share = some(r"\\서버\공유", r"\\서버\공유");
        assert_eq!(of(r"\\서버\공유\a.mp4"), share);
        assert_eq!(of(r"\\?\UNC\서버\공유\폴더\a.mp4"), share);
        for p in [
            "",
            "a.mp4",
            r"D:a.mp4",
            r"\\서버",
            r"\\.\장치\a",
            r"\\?\Volume{0}\a",
            "/x",
        ] {
            assert_eq!(of(p), None, "{p}");
        }
    }

    #[test]
    fn macos_volumes() {
        let of = |p| of(p, Platform::MacOs);
        assert_eq!(
            of("/Volumes/외장/영상/a.mp4"),
            some("외장", "/Volumes/외장")
        );
        assert_eq!(of("/Volumes/외장/a.mp4"), some("외장", "/Volumes/외장"));
        for p in [
            "/Users/me/a.mp4",
            "/Volumes/a.mp4",
            "/Volumes",
            "/media/me/usb/a.mp4",
        ] {
            assert_eq!(of(p), None, "{p}");
        }
    }

    #[test]
    fn linux_mounts() {
        let of = |p| of(p, Platform::Linux);
        assert_eq!(of("/media/me/usb/a.mp4"), some("usb", "/media/me/usb"));
        assert_eq!(
            of("/run/media/me/usb/x/a.mp4"),
            some("usb", "/run/media/me/usb")
        );
        assert_eq!(of("/mnt/disk/a.mp4"), some("disk", "/mnt/disk"));
        assert_eq!(of("/media/usb/a.mp4"), some("usb", "/media/usb"));
        for p in [
            "/home/me/a.mp4",
            "/mnt/a.mp4",
            "/",
            "/Volumes/x/a.mp4",
            "/mntx/a/b",
        ] {
            assert_eq!(of(p), None, "{p}");
        }
    }

    #[test]
    fn the_top_folder_of_a_drive_is_on_that_drive() {
        let of = |dir: &str, p| {
            drive_of_dir(Path::new(dir), p).map(|d| d.root.to_str().unwrap().to_string())
        };
        let same = |s: &str| Some(s.to_string());
        for (dir, p) in [
            (r"D:\", Platform::Windows),
            (r"\\서버\공유", Platform::Windows),
            ("/Volumes/외장", Platform::MacOs),
            ("/mnt/disk", Platform::Linux),
            ("/media/me/usb", Platform::Linux),
            ("/run/media/me/usb", Platform::Linux),
        ] {
            assert_eq!(of(dir, p), same(dir));
        }
        assert_eq!(
            of("/Volumes/외장/영상", Platform::MacOs),
            same("/Volumes/외장")
        );
        assert_eq!(of("/Users/me/영상", Platform::MacOs), None);
        assert_eq!(of("/home/me", Platform::Linux), None);
    }

    #[test]
    fn debug_hides_the_name() {
        let d = drive_of(Path::new("/mnt/비밀/a.mp4"), Platform::Linux).unwrap();
        assert!(!format!("{d:?}").contains("비밀"));
    }
}

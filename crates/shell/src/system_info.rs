//! 진단 정보용 OS 버전·CPU 구조·웹뷰 버전(UI 개편 F3-M2, 결정 DC-F3.5).
//!
//! 새 crate 없이 얻는다: CPU 구조는 `std::env::consts::ARCH`, OS 버전은 macOS `NSProcessInfo`·Windows
//! `RtlGetVersion`(lock의 `windows` 0.62.2)·Linux `/etc/os-release`. 웹뷰 버전은 Tauri가 아는 값이라 앱 셸이
//! 시작 때 한 번 `App::set_webview_version`으로 넣는다. 모든 값은 `sanitize`(ASCII 인쇄 문자·64자)를 거친다.

/// 정제한 값의 최대 길이(문자 수 = 바이트 수, ASCII만 남기므로).
pub const MAX_LEN: usize = 64;

/// ASCII 인쇄 문자(0x20~0x7E)만 남기고 앞뒤 공백을 걷은 뒤 64자로 자른다. 남는 게 없으면 `None`.
pub fn sanitize(raw: &str) -> Option<String> {
    let kept: String = raw.chars().filter(|c| matches!(c, ' '..='~')).collect();
    let cut: String = kept.trim().chars().take(MAX_LEN).collect();
    let cut = cut.trim_end();
    (!cut.is_empty()).then(|| cut.to_string())
}

/// CPU 구조(`x86_64`·`aarch64` 등).
pub fn arch() -> String {
    sanitize(std::env::consts::ARCH).unwrap_or_else(|| "unknown".to_string())
}

/// `os-release` 본문에서 `ID`와 `VERSION_ID`를 꺼내 `"<ID> <VERSION_ID>"`(없으면 `ID`만)로 만든다.
///
/// `PRETTY_NAME`·`NAME`은 `Debian GNU/Linux`처럼 `/`를 품을 수 있어 쓰지 않는다(진단 본문 R4, app.md 구현 중 변경 137).
/// 값의 따옴표(`"`·`'`)는 벗긴다. `ID`가 없으면 `None`.
pub fn parse_os_release(text: &str) -> Option<String> {
    let mut id = None;
    let mut version = None;
    for line in text.lines() {
        let line = line.trim();
        if line.starts_with('#') {
            continue;
        }
        let Some((key, value)) = line.split_once('=') else {
            continue;
        };
        let value = unquote(value.trim());
        match key.trim() {
            "ID" => id = sanitize(value),
            "VERSION_ID" => version = sanitize(value),
            _ => {}
        }
    }
    let id = id?;
    match version {
        Some(v) => sanitize(&format!("{id} {v}")),
        None => Some(id),
    }
}

fn unquote(v: &str) -> &str {
    for q in ['"', '\''] {
        if let Some(inner) = v.strip_prefix(q).and_then(|s| s.strip_suffix(q)) {
            return inner;
        }
    }
    v
}

/// 이 프로세스가 도는 OS의 버전. 얻지 못하면 `None`(보고에서는 `unknown`).
/// 프로세스에서 한 번만 읽는다(`app_info`가 여러 번 불려도 OS를 다시 묻지 않는다).
pub fn os_version() -> Option<String> {
    static CACHE: std::sync::OnceLock<Option<String>> = std::sync::OnceLock::new();
    CACHE.get_or_init(read_os_version).clone()
}

#[cfg(target_os = "linux")]
fn read_os_version() -> Option<String> {
    // os-release 규약의 대체 위치(/usr/lib)도 본다(app.md 구현 중 변경 137)
    ["/etc/os-release", "/usr/lib/os-release"]
        .iter()
        .find_map(|p| std::fs::read_to_string(p).ok())
        .and_then(|t| parse_os_release(&t))
}

#[cfg(target_os = "macos")]
fn read_os_version() -> Option<String> {
    use objc2_foundation::NSProcessInfo;
    let v = NSProcessInfo::processInfo().operatingSystemVersion();
    sanitize(&format!(
        "{}.{}.{}",
        v.majorVersion, v.minorVersion, v.patchVersion
    ))
}

#[cfg(windows)]
fn read_os_version() -> Option<String> {
    use windows::Wdk::System::SystemServices::RtlGetVersion;
    use windows::Win32::System::SystemInformation::OSVERSIONINFOW;
    let mut info = OSVERSIONINFOW {
        dwOSVersionInfoSize: std::mem::size_of::<OSVERSIONINFOW>() as u32,
        ..Default::default()
    };
    // SAFETY: 크기를 채운 OSVERSIONINFOW를 넘긴다. RtlGetVersion은 이 구조체만 쓰고 늘 성공한다(NTSTATUS로 확인한다).
    let status = unsafe { RtlGetVersion(&mut info) };
    if status.is_err() {
        return None;
    }
    sanitize(&format!(
        "{}.{}.{}",
        info.dwMajorVersion, info.dwMinorVersion, info.dwBuildNumber
    ))
}

#[cfg(not(any(target_os = "linux", target_os = "macos", windows)))]
fn read_os_version() -> Option<String> {
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitize_keeps_ascii_printable_and_trims() {
        assert_eq!(sanitize("  10.0.26100 \n").as_deref(), Some("10.0.26100"));
        assert_eq!(sanitize("a\tb\u{7f}c").as_deref(), Some("abc"));
    }

    #[test]
    fn sanitize_drops_non_ascii() {
        assert_eq!(sanitize("우분투 22.04").as_deref(), Some("22.04"));
        assert_eq!(sanitize("é").as_deref(), None);
        assert_eq!(sanitize("").as_deref(), None);
        assert_eq!(sanitize(" \u{0} ").as_deref(), None);
    }

    #[test]
    fn sanitize_cuts_at_64() {
        let s = "a".repeat(65);
        assert_eq!(sanitize(&s).unwrap().len(), MAX_LEN);
        let s = "b".repeat(64);
        assert_eq!(sanitize(&s).as_deref(), Some(s.as_str()));
        // 비 ASCII를 걸러낸 뒤에 센다
        let s = format!("{}{}", "가".repeat(10), "c".repeat(70));
        assert_eq!(sanitize(&s).unwrap(), "c".repeat(64));
        // 자른 끝의 공백은 남기지 않는다
        let s = format!("{} x", "d".repeat(63));
        assert_eq!(sanitize(&s).unwrap(), "d".repeat(63));
    }

    #[test]
    fn os_release_id_and_version() {
        let ubuntu = "PRETTY_NAME=\"Ubuntu 22.04.4 LTS\"\nNAME=\"Ubuntu\"\nVERSION_ID=\"22.04\"\nID=ubuntu\nID_LIKE=debian\n";
        assert_eq!(parse_os_release(ubuntu).as_deref(), Some("ubuntu 22.04"));
        let debian = "PRETTY_NAME=\"Debian GNU/Linux 12 (bookworm)\"\nNAME=\"Debian GNU/Linux\"\nVERSION_ID='12'\nID=debian\n";
        let v = parse_os_release(debian).unwrap();
        assert_eq!(v, "debian 12");
        assert!(!v.contains('/'));
    }

    #[test]
    fn os_release_without_version_or_id() {
        // 롤링 배포판은 VERSION_ID가 없다
        let arch = "NAME=\"Arch Linux\"\nID=arch\nBUILD_ID=rolling\n";
        assert_eq!(parse_os_release(arch).as_deref(), Some("arch"));
        assert_eq!(parse_os_release("NAME=x\nVERSION_ID=1\n"), None);
        assert_eq!(parse_os_release(""), None);
    }

    #[test]
    fn os_release_ignores_comments_junk_and_sanitizes() {
        let text = "# ID=wrong\n\ngarbage line\nID=\"하나linux\"\nVERSION_ID=\"1\u{7}.0\"\n";
        assert_eq!(parse_os_release(text).as_deref(), Some("linux 1.0"));
        let long = format!("ID={}\nVERSION_ID={}\n", "i".repeat(40), "9".repeat(40));
        assert_eq!(parse_os_release(&long).unwrap().len(), MAX_LEN);
    }

    #[test]
    fn arch_is_std_const() {
        assert_eq!(arch(), std::env::consts::ARCH);
    }

    #[test]
    fn os_version_on_this_host_is_clean() {
        // CI 세 OS 모두에서 값이 있고(얻는 길이 있는 OS) 정제 규칙을 지킨다
        let v = os_version();
        #[cfg(any(target_os = "linux", target_os = "macos", windows))]
        assert!(v.is_some(), "OS 버전을 얻지 못함");
        if let Some(v) = v {
            assert!(v.len() <= MAX_LEN);
            assert!(v.chars().all(|c| matches!(c, ' '..='~')), "{v:?}");
            assert_eq!(sanitize(&v).as_deref(), Some(v.as_str()));
        }
    }
}

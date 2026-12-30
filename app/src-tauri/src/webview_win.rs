//! Windows WebView2 보강(system/platform.md §4.4·§4.6, D28).
//!
//! 릴리스 빌드에서만 WebView2 설정 두 가지를 바꾼다.
//! - `ICoreWebView2Settings3::SetAreBrowserAcceleratorKeysEnabled(false)`: F5·Ctrl+R·Ctrl+F·Ctrl+P·F12 같은 브라우저
//!   단축키를 끈다(프런트 `guards.ts`가 막지 못하는 WebView2 자체 처리까지).
//! - `ICoreWebView2Settings4::SetIsGeneralAutofillEnabled(false)`: 입력칸 자동완성 제안을 끈다.
//!
//! 창이 최소화된 동안에는 `ICoreWebView2_19::SetMemoryUsageTargetLevel(LOW)`로 메모리를 줄인다(app.md 구현 중 변경 1007, 모든 빌드).
//!
//! 컨텍스트 메뉴 설정은 건드리지 않는다: 입력칸의 붙여넣기 메뉴를 살리고 나머지는 프런트가 막는다.
//!
//! 모듈은 어느 OS에서나 컴파일되고(판단 함수·테스트), 실제 COM 호출(`harden`)은 Windows에서만 있다. Windows의 debug
//! 빌드(PR CI의 `tauri-clippy`·`tauri`)도 이 코드를 컴파일하므로 깨지면 PR에서 잡힌다. 효과만 런타임에
//! `!cfg!(debug_assertions)`로 릴리스에서 켠다(개발 중에는 F12 개발자 도구를 쓸 수 있게).

/// 효과를 켤까: 릴리스(`debug_assertions` 꺼짐)에서만.
pub fn should_apply(debug_assertions: bool) -> bool {
    !debug_assertions
}

/// main 창의 WebView2 설정을 바꾼다. debug 빌드에서는 아무것도 하지 않는다. 실패는 로그만 남긴다(앱은 계속 쓸 수 있다).
#[cfg(windows)]
pub fn harden<R: tauri::Runtime>(window: &tauri::WebviewWindow<R>) {
    if !should_apply(cfg!(debug_assertions)) {
        return;
    }
    let queued = window.with_webview(|webview| {
        if let Err(e) = apply(&webview.controller()) {
            tracing::warn!(error = %e, "WebView2 설정을 바꾸지 못함");
        }
    });
    if let Err(e) = queued {
        tracing::warn!(error = %e, "WebView2 설정 작업을 맡기지 못함");
    }
}

#[cfg(windows)]
fn apply(
    controller: &webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Controller,
) -> windows::core::Result<()> {
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2Settings3, ICoreWebView2Settings4,
    };
    use windows::core::Interface;
    // COM 호출은 unsafe다. 컨트롤러는 UI 스레드에서 받았고 이 클로저도 그 스레드에서 돈다.
    unsafe {
        let settings = controller.CoreWebView2()?.Settings()?;
        // 오래된 런타임에는 인터페이스가 없을 수 있다: 그때는 건너뛴다
        if let Ok(s3) = settings.cast::<ICoreWebView2Settings3>() {
            s3.SetAreBrowserAcceleratorKeysEnabled(false)?;
        }
        if let Ok(s4) = settings.cast::<ICoreWebView2Settings4>() {
            s4.SetIsGeneralAutofillEnabled(false)?;
        }
    }
    Ok(())
}

/// 창이 최소화된 동안 WebView2에 메모리를 줄여 달라고 하고, 되돌아오면 평소대로 돌린다.
/// 화면 스크립트는 멈추지 않는다(`TrySuspend`와 다르다): 받기 진행과 알림이 그대로 돈다.
/// 상태가 바뀔 때만 부른다. 실패는 로그만 남긴다.
#[cfg(windows)]
pub fn follow_minimized<R: tauri::Runtime>(window: &tauri::WebviewWindow<R>) {
    use std::sync::atomic::{AtomicBool, Ordering};
    static LOW: AtomicBool = AtomicBool::new(false);
    let low = window.is_minimized().unwrap_or(false);
    if LOW.swap(low, Ordering::Relaxed) == low {
        return;
    }
    let queued = window.with_webview(move |webview| {
        if let Err(e) = set_memory_target(&webview.controller(), low) {
            tracing::warn!(error = %e, "WebView2 메모리 목표를 바꾸지 못함");
        }
    });
    if let Err(e) = queued {
        tracing::warn!(error = %e, "WebView2 메모리 목표 작업을 맡기지 못함");
    }
}

#[cfg(windows)]
fn set_memory_target(
    controller: &webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Controller,
    low: bool,
) -> windows::core::Result<()> {
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
        ICoreWebView2_19,
    };
    use windows::core::Interface;
    let level = if low {
        COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW
    } else {
        COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL
    };
    // COM 호출은 unsafe다. 컨트롤러는 UI 스레드에서 받았고 이 클로저도 그 스레드에서 돈다.
    unsafe {
        // 오래된 런타임에는 인터페이스가 없을 수 있다: 그때는 건너뛴다
        if let Ok(w) = controller.CoreWebView2()?.cast::<ICoreWebView2_19>() {
            w.SetMemoryUsageTargetLevel(level)?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn effect_is_release_only() {
        assert!(should_apply(false));
        assert!(!should_apply(true));
    }

    // Windows가 아닌 호스트에서도 코드가 있고 빠지지 않았음을 글자로 확인한다(3 OS)
    #[test]
    fn source_sets_both_webview2_switches_and_leaves_context_menus() {
        let src = include_str!("webview_win.rs");
        assert!(src.contains("SetAreBrowserAcceleratorKeysEnabled(false)"));
        assert!(src.contains("SetIsGeneralAutofillEnabled(false)"));
        assert!(
            src.contains("!cfg!(debug_assertions)")
                || src.contains("should_apply(cfg!(debug_assertions))")
        );
        // 최소화 때 메모리: 목표만 낮추고 화면을 재우지 않는다(받기 진행이 멈추지 않게)
        assert!(src.contains("SetMemoryUsageTargetLevel(level)"));
        let suspend = ["Try", "Suspend("].concat();
        assert!(!src.contains(&suspend));
        // 컨텍스트 메뉴 설정은 부르지 않는다(입력칸 붙여넣기 메뉴를 살린다)
        let menus = ["SetAreDefault", "ContextMenusEnabled("].concat();
        assert!(!src.contains(&menus));
    }
}

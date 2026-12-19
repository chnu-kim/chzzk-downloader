//! NSIS 플러그인 호출 규약(x86 유니코드). 헤더(pluginapi.h)를 옮기지 않고 필요한 모양만 다시 선언한다.

use core::ffi::c_void;
use core::ptr::null_mut;
use std::cell::Cell;
use windows_sys::Win32::Foundation::{GlobalFree, HMODULE, HWND};
use windows_sys::Win32::System::Memory::{GMEM_FIXED, GMEM_ZEROINIT, GlobalAlloc};

#[repr(C)]
pub struct StackT {
    pub next: *mut StackT,
    pub text: [u16; 1],
}

#[repr(C)]
pub struct ExecFlags {
    pub autoclose: i32,
    pub all_user_var: i32,
    pub exec_error: i32,
    pub abort: i32,
    pub exec_reboot: i32,
    pub reboot_called: i32,
    pub cur_insttype: i32,
    pub plugin_api_version: i32,
    pub silent: i32,
    pub instdir_error: i32,
    pub rtl: i32,
    pub errlvl: i32,
    pub alter_reg_view: i32,
    pub status_update: i32,
}

pub type PluginCallback = unsafe extern "C" fn(u32) -> usize;

#[repr(C)]
pub struct ExtraParameters {
    pub exec_flags: *mut ExecFlags,
    pub execute_code_segment: unsafe extern "system" fn(i32, HWND) -> i32,
    pub validate_filename: unsafe extern "system" fn(*mut u16),
    pub register_plugin_callback: unsafe extern "system" fn(HMODULE, PluginCallback) -> i32,
}

/// 한 번의 플러그인 호출 문맥
pub struct Call {
    pub hwnd: HWND,
    size: usize,
    stack: *mut *mut StackT,
    pub extra: *mut ExtraParameters,
}

thread_local! {
    static SIZE: Cell<usize> = const { Cell::new(1024) };
}

impl Call {
    /// # Safety
    /// NSIS가 넘긴 인자 그대로여야 한다.
    pub unsafe fn new(
        hwnd: HWND,
        size: i32,
        _vars: *mut u16,
        stack: *mut *mut StackT,
        extra: *mut ExtraParameters,
    ) -> Self {
        let size = if size > 0 { size as usize } else { 1024 };
        SIZE.with(|s| s.set(size));
        Self {
            hwnd,
            size,
            stack,
            extra,
        }
    }

    /// 스택 맨 위 문자열을 꺼낸다(없으면 빈 문자열)
    pub fn pop(&mut self) -> String {
        unsafe {
            if self.stack.is_null() || (*self.stack).is_null() {
                return String::new();
            }
            let top = *self.stack;
            let p = (*top).text.as_ptr();
            let mut n = 0usize;
            while n < self.size && *p.add(n) != 0 {
                n += 1;
            }
            let s = String::from_utf16_lossy(core::slice::from_raw_parts(p, n));
            *self.stack = (*top).next;
            GlobalFree(top as *mut c_void);
            s
        }
    }

    pub fn pop_int(&mut self) -> i64 {
        parse_int(&self.pop())
    }

    pub fn push(&mut self, s: &str) {
        unsafe {
            if self.stack.is_null() {
                return;
            }
            let bytes = core::mem::size_of::<StackT>() + self.size * 2;
            let item = GlobalAlloc(GMEM_FIXED | GMEM_ZEROINIT, bytes) as *mut StackT;
            if item.is_null() {
                return;
            }
            let p = (*item).text.as_mut_ptr();
            let mut i = 0usize;
            for u in s.encode_utf16() {
                if i + 1 >= self.size {
                    break;
                }
                *p.add(i) = u;
                i += 1;
            }
            *p.add(i) = 0;
            (*item).next = *self.stack;
            *self.stack = item;
        }
    }

    pub fn silent(&self) -> bool {
        unsafe {
            !self.extra.is_null()
                && !(*self.extra).exec_flags.is_null()
                && (*(*self.extra).exec_flags).silent != 0
        }
    }

    /// 플러그인이 내려가지 않게 한다(창 프로시저·후크가 이 DLL 안에 있다)
    pub fn keep_loaded(&self, module: HMODULE) {
        unsafe {
            if !self.extra.is_null() {
                ((*self.extra).register_plugin_callback)(module, noop_callback);
            }
        }
    }
}

unsafe extern "C" fn noop_callback(_msg: u32) -> usize {
    0
}

pub fn parse_int(s: &str) -> i64 {
    let t = s.trim();
    if let Some(h) = t.strip_prefix("0x").or_else(|| t.strip_prefix("0X")) {
        return i64::from_str_radix(h, 16).unwrap_or(0);
    }
    t.parse::<i64>().unwrap_or(0)
}

pub fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(core::iter::once(0)).collect()
}

pub fn from_wide(p: *const u16) -> String {
    if p.is_null() {
        return String::new();
    }
    unsafe {
        let mut n = 0;
        while *p.add(n) != 0 {
            n += 1;
        }
        String::from_utf16_lossy(core::slice::from_raw_parts(p, n))
    }
}

pub fn null_hwnd() -> HWND {
    null_mut()
}

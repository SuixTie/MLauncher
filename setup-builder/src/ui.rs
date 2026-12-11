use std::sync::mpsc;
use std::sync::{Arc, Mutex};
use windows::core::*;
use windows::Win32::Foundation::*;
use windows::Win32::Graphics::Gdi::*;
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::UI::Controls::*;
use windows::Win32::UI::Shell::*;
use windows::Win32::UI::WindowsAndMessaging::*;
use windows::Win32::System::Com::*;

use crate::installer::{self, InstallMessage};

// Control IDs
const ID_BTN_BROWSE: i32 = 101;
const ID_BTN_INSTALL: i32 = 102;
const ID_BTN_CLOSE: i32 = 103;
const ID_EDIT_PATH: i32 = 104;
const ID_PROGRESS: i32 = 105;
const ID_LABEL_STATUS: i32 = 106;
const ID_LABEL_TITLE: i32 = 107;
const ID_LABEL_DESC: i32 = 108;
const ID_LABEL_PATH: i32 = 109;

// Custom message for progress updates
const WM_INSTALL_PROGRESS: u32 = WM_USER + 1;
const WM_INSTALL_DONE: u32 = WM_USER + 2;
const WM_INSTALL_ERROR: u32 = WM_USER + 3;

struct AppState {
    install_path: String,
    hwnd: HWND,
}

static mut APP_STATE: Option<Arc<Mutex<AppState>>> = None;
static mut STATUS_MSG: Option<Arc<Mutex<String>>> = None;
static mut DONE_PATH: Option<Arc<Mutex<String>>> = None;
static mut ERROR_MSG: Option<Arc<Mutex<String>>> = None;

pub fn run() {
    unsafe {
        // Init COM for folder browser
        let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);

        let default_path = format!(
            "{}\\MLauncher",
            std::env::var("LOCALAPPDATA").unwrap_or_else(|_| "C:\\Users\\User\\AppData\\Local".into())
        );

        let state = Arc::new(Mutex::new(AppState {
            install_path: default_path,
            hwnd: HWND(std::ptr::null_mut()),
        }));
        APP_STATE = Some(state);
        STATUS_MSG = Some(Arc::new(Mutex::new(String::new())));
        DONE_PATH = Some(Arc::new(Mutex::new(String::new())));
        ERROR_MSG = Some(Arc::new(Mutex::new(String::new())));

        let hinstance = GetModuleHandleW(None).unwrap();

        let class_name = w!("MLauncherSetup");

        let wc = WNDCLASSEXW {
            cbSize: std::mem::size_of::<WNDCLASSEXW>() as u32,
            style: CS_HREDRAW | CS_VREDRAW,
            lpfnWndProc: Some(wnd_proc),
            hInstance: hinstance.into(),
            hCursor: LoadCursorW(None, IDC_ARROW).unwrap(),
            hbrBackground: HBRUSH((COLOR_WINDOW.0 + 1) as *mut _),
            lpszClassName: class_name,
            ..Default::default()
        };

        RegisterClassExW(&wc);

        let hwnd = CreateWindowExW(
            WINDOW_EX_STYLE::default(),
            class_name,
            w!("MLauncher — Установка"),
            WS_OVERLAPPED | WS_CAPTION | WS_SYSMENU | WS_MINIMIZEBOX,
            CW_USEDEFAULT, CW_USEDEFAULT,
            620, 420,
            None, None,
            hinstance,
            None,
        ).unwrap();

        if let Some(state) = &APP_STATE {
            state.lock().unwrap().hwnd = hwnd;
        }

        ShowWindow(hwnd, SW_SHOW);
        UpdateWindow(hwnd);

        let mut msg = MSG::default();
        while GetMessageW(&mut msg, None, 0, 0).as_bool() {
            TranslateMessage(&msg);
            DispatchMessageW(&msg);
        }

        CoUninitialize();
    }
}

unsafe extern "system" fn wnd_proc(hwnd: HWND, msg: u32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    match msg {
        WM_CREATE => {
            create_controls(hwnd);
            LRESULT(0)
        }

        WM_COMMAND => {
            let id = (wparam.0 & 0xFFFF) as i32;
            match id {
                ID_BTN_BROWSE => {
                    browse_folder(hwnd);
                }
                ID_BTN_INSTALL => {
                    start_install(hwnd);
                }
                ID_BTN_CLOSE => {
                    PostQuitMessage(0);
                }
                _ => {}
            }
            LRESULT(0)
        }

        WM_INSTALL_PROGRESS => {
            let percent = wparam.0 as u32;
            let status_text = if let Some(s) = &STATUS_MSG {
                s.lock().unwrap().clone()
            } else {
                String::new()
            };

            // Update progress bar
            let hwnd_progress = GetDlgItem(hwnd, ID_PROGRESS).unwrap_or_default();
            SendMessageW(hwnd_progress, PBM_SETPOS, WPARAM(percent as usize), LPARAM(0));

            // Update status label
            let hwnd_status = GetDlgItem(hwnd, ID_LABEL_STATUS).unwrap_or_default();
            let wide: Vec<u16> = status_text.encode_utf16().chain(std::iter::once(0)).collect();
            SetWindowTextW(hwnd_status, PCWSTR(wide.as_ptr())).ok();

            LRESULT(0)
        }

        WM_INSTALL_DONE => {
            let done_path = if let Some(s) = &DONE_PATH {
                s.lock().unwrap().clone()
            } else {
                String::new()
            };

            // Hide install button, show close
            let hwnd_install = GetDlgItem(hwnd, ID_BTN_INSTALL).unwrap_or_default();
            let hwnd_close = GetDlgItem(hwnd, ID_BTN_CLOSE).unwrap_or_default();
            ShowWindow(hwnd_install, SW_HIDE);
            ShowWindow(hwnd_close, SW_SHOW);

            let msg = format!(
                "MLauncher успешно установлен!\n\nПуть: {}\n\nЯрлык создан на рабочем столе.",
                done_path
            );
            let wide_msg: Vec<u16> = msg.encode_utf16().chain(std::iter::once(0)).collect();
            MessageBoxW(hwnd, PCWSTR(wide_msg.as_ptr()), w!("Установка завершена"), MB_OK | MB_ICONINFORMATION);

            LRESULT(0)
        }

        WM_INSTALL_ERROR => {
            let err = if let Some(s) = &ERROR_MSG {
                s.lock().unwrap().clone()
            } else {
                "Неизвестная ошибка".into()
            };

            // Re-enable install button
            let hwnd_install = GetDlgItem(hwnd, ID_BTN_INSTALL).unwrap_or_default();
            EnableWindow(hwnd_install, true);

            let wide: Vec<u16> = err.encode_utf16().chain(std::iter::once(0)).collect();
            MessageBoxW(hwnd, PCWSTR(wide.as_ptr()), w!("Ошибка установки"), MB_OK | MB_ICONERROR);

            LRESULT(0)
        }

        WM_CTLCOLORSTATIC => {
            let hdc = HDC(wparam.0 as *mut _);
            SetBkMode(hdc, TRANSPARENT);
            SetTextColor(hdc, COLORREF(0x00_20_20_20));
            let hbrush = GetSysColorBrush(SYS_COLOR_INDEX(COLOR_WINDOW.0));
            LRESULT(hbrush.0 as isize)
        }

        WM_DESTROY => {
            PostQuitMessage(0);
            LRESULT(0)
        }

        _ => DefWindowProcW(hwnd, msg, wparam, lparam),
    }
}

unsafe fn create_controls(hwnd: HWND) {
    let hinstance = GetModuleHandleW(None).unwrap();
    let hi: HINSTANCE = hinstance.into();

    // Title
    CreateWindowExW(
        WINDOW_EX_STYLE::default(), w!("STATIC"),
        w!("MLauncher"),
        WS_CHILD | WS_VISIBLE,
        30, 20, 400, 36,
        hwnd, HMENU(ID_LABEL_TITLE as *mut _), hi, None,
    ).ok();

    // Description
    CreateWindowExW(
        WINDOW_EX_STYLE::default(), w!("STATIC"),
        w!("Выберите папку для установки и нажмите «Установить»."),
        WS_CHILD | WS_VISIBLE,
        30, 58, 540, 20,
        hwnd, HMENU(ID_LABEL_DESC as *mut _), hi, None,
    ).ok();

    // Separator line (static with SS_ETCHEDHORZ)
    CreateWindowExW(
        WINDOW_EX_STYLE::default(), w!("STATIC"),
        w!(""),
        WS_CHILD | WS_VISIBLE | WINDOW_STYLE(SS_ETCHEDHORZ as u32),
        20, 88, 560, 2,
        hwnd, HMENU(0 as *mut _), hi, None,
    ).ok();

    // Path label
    CreateWindowExW(
        WINDOW_EX_STYLE::default(), w!("STATIC"),
        w!("Папка установки:"),
        WS_CHILD | WS_VISIBLE,
        30, 108, 150, 20,
        hwnd, HMENU(ID_LABEL_PATH as *mut _), hi, None,
    ).ok();

    // Path edit box
    let default_path = if let Some(state) = &APP_STATE {
        let s = state.lock().unwrap();
        s.install_path.clone()
    } else {
        String::new()
    };
    let wide_path: Vec<u16> = default_path.encode_utf16().chain(std::iter::once(0)).collect();

    CreateWindowExW(
        WS_EX_CLIENTEDGE, w!("EDIT"),
        PCWSTR(wide_path.as_ptr()),
        WS_CHILD | WS_VISIBLE | WS_TABSTOP,
        30, 132, 440, 26,
        hwnd, HMENU(ID_EDIT_PATH as *mut _), hi, None,
    ).ok();

    // Browse button
    CreateWindowExW(
        WINDOW_EX_STYLE::default(), w!("BUTTON"),
        w!("Обзор..."),
        WS_CHILD | WS_VISIBLE | WS_TABSTOP | WINDOW_STYLE(BS_PUSHBUTTON as u32),
        480, 132, 90, 26,
        hwnd, HMENU(ID_BTN_BROWSE as *mut _), hi, None,
    ).ok();

    // Requirements info
    let req_text = build_requirements_text();
    let wide_req: Vec<u16> = req_text.encode_utf16().chain(std::iter::once(0)).collect();
    CreateWindowExW(
        WINDOW_EX_STYLE::default(), w!("STATIC"),
        PCWSTR(wide_req.as_ptr()),
        WS_CHILD | WS_VISIBLE,
        30, 175, 540, 60,
        hwnd, HMENU(0 as *mut _), hi, None,
    ).ok();

    // Progress bar
    CreateWindowExW(
        WINDOW_EX_STYLE::default(),
        w!("msctls_progress32"),
        w!(""),
        WS_CHILD | WS_VISIBLE,
        30, 255, 540, 22,
        hwnd, HMENU(ID_PROGRESS as *mut _), hi, None,
    ).ok();

    // Status label
    CreateWindowExW(
        WINDOW_EX_STYLE::default(), w!("STATIC"),
        w!("Готов к установке"),
        WS_CHILD | WS_VISIBLE,
        30, 283, 540, 20,
        hwnd, HMENU(ID_LABEL_STATUS as *mut _), hi, None,
    ).ok();

    // Separator
    CreateWindowExW(
        WINDOW_EX_STYLE::default(), w!("STATIC"),
        w!(""),
        WS_CHILD | WS_VISIBLE | WINDOW_STYLE(SS_ETCHEDHORZ as u32),
        20, 315, 560, 2,
        hwnd, HMENU(0 as *mut _), hi, None,
    ).ok();

    // Install button
    CreateWindowExW(
        WINDOW_EX_STYLE::default(), w!("BUTTON"),
        w!("Установить"),
        WS_CHILD | WS_VISIBLE | WS_TABSTOP | WINDOW_STYLE(BS_DEFPUSHBUTTON as u32),
        390, 335, 170, 34,
        hwnd, HMENU(ID_BTN_INSTALL as *mut _), hi, None,
    ).ok();

    // Cancel button
    CreateWindowExW(
        WINDOW_EX_STYLE::default(), w!("BUTTON"),
        w!("Отмена"),
        WS_CHILD | WS_VISIBLE | WS_TABSTOP | WINDOW_STYLE(BS_PUSHBUTTON as u32),
        210, 335, 170, 34,
        hwnd, HMENU(ID_BTN_CLOSE as *mut _), hi, None,
    ).ok();

    // Close button (hidden, shown after install)
    let hwnd_close = CreateWindowExW(
        WINDOW_EX_STYLE::default(), w!("BUTTON"),
        w!("Закрыть"),
        WS_CHILD | WS_TABSTOP | WINDOW_STYLE(BS_DEFPUSHBUTTON as u32),
        390, 335, 170, 34,
        hwnd, HMENU(ID_BTN_CLOSE as *mut _), hi, None,
    ).unwrap_or_default();
    ShowWindow(hwnd_close, SW_HIDE);

    // Set title font (larger)
    let hwnd_title = GetDlgItem(hwnd, ID_LABEL_TITLE).unwrap_or_default();
    let hfont = CreateFontW(
        28, 0, 0, 0,
        FW_BOLD.0 as i32, 0, 0, 0,
        DEFAULT_CHARSET.0 as u32, OUT_DEFAULT_PRECIS.0 as u32,
        CLIP_DEFAULT_PRECIS.0 as u32, DEFAULT_QUALITY.0 as u32,
        (DEFAULT_PITCH.0 | FF_DONTCARE.0) as u32,
        w!("Segoe UI"),
    );
    SendMessageW(hwnd_title, WM_SETFONT, WPARAM(hfont.0 as usize), LPARAM(1));

    // Set normal font for other controls
    let hfont_normal = CreateFontW(
        16, 0, 0, 0,
        FW_NORMAL.0 as i32, 0, 0, 0,
        DEFAULT_CHARSET.0 as u32, OUT_DEFAULT_PRECIS.0 as u32,
        CLIP_DEFAULT_PRECIS.0 as u32, DEFAULT_QUALITY.0 as u32,
        (DEFAULT_PITCH.0 | FF_DONTCARE.0) as u32,
        w!("Segoe UI"),
    );
    for id in [ID_LABEL_DESC, ID_LABEL_PATH, ID_EDIT_PATH, ID_BTN_BROWSE,
               ID_BTN_INSTALL, ID_BTN_CLOSE, ID_LABEL_STATUS] {
        if let Ok(h) = GetDlgItem(hwnd, id) {
            SendMessageW(h, WM_SETFONT, WPARAM(hfont_normal.0 as usize), LPARAM(1));
        }
    }
}

fn build_requirements_text() -> String {
    let node = installer::get_tool_version("node")
        .map(|v| format!("✓ Node.js {}", v))
        .unwrap_or_else(|| "✗ Node.js — будет установлен автоматически".into());

    let rust = installer::get_tool_version("rustc")
        .map(|v| format!("✓ {}", v))
        .unwrap_or_else(|| "✗ Rust — будет установлен автоматически".into());

    format!("Требования:\r\n  {}  |  {}", node, rust)
}

unsafe fn browse_folder(hwnd: HWND) {
    // Use IFileOpenDialog for modern folder picker
    let dialog: IFileOpenDialog = CoCreateInstance(
        &FileOpenDialog,
        None,
        CLSCTX_INPROC_SERVER,
    ).unwrap_or_else(|_| return_default_dialog());

    let options = dialog.GetOptions().unwrap_or_default();
    dialog.SetOptions(options | FOS_PICKFOLDERS | FOS_PATHMUSTEXIST).ok();
    dialog.SetTitle(w!("Выберите папку для установки")).ok();

    if dialog.Show(hwnd).is_ok() {
        if let Ok(item) = dialog.GetResult() {
            if let Ok(path) = item.GetDisplayName(SIGDN_FILESYSPATH) {
                let path_str = path.to_string().unwrap_or_default();
                let full_path = format!("{}\\MLauncher", path_str);

                // Update edit box
                if let Ok(hwnd_edit) = GetDlgItem(hwnd, ID_EDIT_PATH) {
                    let wide: Vec<u16> = full_path.encode_utf16().chain(std::iter::once(0)).collect();
                    SetWindowTextW(hwnd_edit, PCWSTR(wide.as_ptr())).ok();
                }

                // Update state
                if let Some(state) = &APP_STATE {
                    state.lock().unwrap().install_path = full_path;
                }
            }
        }
    }
}

unsafe fn return_default_dialog() -> IFileOpenDialog {
    panic!("Cannot create file dialog");
}

unsafe fn start_install(hwnd: HWND) {
    // Read current path from edit box
    let install_path = if let Ok(hwnd_edit) = GetDlgItem(hwnd, ID_EDIT_PATH) {
        let mut buf = [0u16; 512];
        let len = GetWindowTextW(hwnd_edit, &mut buf);
        String::from_utf16_lossy(&buf[..len as usize])
    } else {
        return;
    };

    if install_path.is_empty() {
        MessageBoxW(hwnd, w!("Выберите папку для установки"), w!("Ошибка"), MB_OK | MB_ICONWARNING);
        return;
    }

    // Disable install button
    if let Ok(hwnd_install) = GetDlgItem(hwnd, ID_BTN_INSTALL) {
        EnableWindow(hwnd_install, false);
    }

    // Reset progress
    if let Ok(hwnd_progress) = GetDlgItem(hwnd, ID_PROGRESS) {
        SendMessageW(hwnd_progress, PBM_SETPOS, WPARAM(0), LPARAM(0));
    }

    let (tx, rx) = mpsc::channel::<InstallMessage>();
    let hwnd_clone = hwnd;

    // Spawn receiver thread that posts messages to UI
    std::thread::spawn(move || {
        loop {
            match rx.recv() {
                Ok(InstallMessage::Progress(pct, msg)) => {
                    if let Some(s) = unsafe { &STATUS_MSG } {
                        *s.lock().unwrap() = msg;
                    }
                    unsafe {
                        PostMessageW(hwnd_clone, WM_INSTALL_PROGRESS, WPARAM(pct as usize), LPARAM(0)).ok();
                    }
                }
                Ok(InstallMessage::Done(path)) => {
                    if let Some(s) = unsafe { &DONE_PATH } {
                        *s.lock().unwrap() = path.to_string_lossy().to_string();
                    }
                    unsafe {
                        PostMessageW(hwnd_clone, WM_INSTALL_DONE, WPARAM(0), LPARAM(0)).ok();
                    }
                    break;
                }
                Ok(InstallMessage::Error(err)) => {
                    if let Some(s) = unsafe { &ERROR_MSG } {
                        *s.lock().unwrap() = err;
                    }
                    unsafe {
                        PostMessageW(hwnd_clone, WM_INSTALL_ERROR, WPARAM(0), LPARAM(0)).ok();
                    }
                    break;
                }
                Err(_) => break,
            }
        }
    });

    installer::run_build(std::path::PathBuf::from(install_path), tx);
}

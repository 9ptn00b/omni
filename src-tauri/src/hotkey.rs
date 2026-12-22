use std::cell::{Cell, OnceCell, RefCell};
use tauri::{ipc::Channel, Manager};
use windows_sys::Win32::{
    Foundation::{HWND, LPARAM, LRESULT, POINT, RECT, WPARAM},
    Graphics::Gdi::{GetMonitorInfoW, MonitorFromPoint, MONITORINFO, MONITOR_DEFAULTTONEAREST},
    UI::{
        Input::KeyboardAndMouse::{RegisterHotKey, UnregisterHotKey, MOD_NOREPEAT},
        Shell::{DefSubclassProc, SetWindowSubclass},
        WindowsAndMessaging::{
            GetCursorPos, GetWindowRect, IsIconic, IsWindowVisible, IsZoomed, SetWindowPos,
            SWP_NOACTIVATE, SWP_NOZORDER, WM_HOTKEY,
        },
    },
};

#[derive(Clone, Copy, PartialEq, serde::Deserialize)]
pub struct Binding {
    pub modifiers: u32,
    pub key: u32,
}

// Registration and WM_HOTKEY delivery both belong to the window's UI thread.
thread_local! {
    static MAIN: OnceCell<tauri::Window> = const { OnceCell::new() };
    static ACTIVE: Cell<Option<(i32, Binding)>> = const { Cell::new(None) };
    static TASK: Cell<Option<(i32, Binding)>> = const { Cell::new(None) };
    static SPEECH: Cell<Option<(i32, Binding)>> = const { Cell::new(None) };
    static SNIPPETS: Cell<Option<(i32, Binding)>> = const { Cell::new(None) };
    static EDITOR: RefCell<Option<Channel<String>>> = const { RefCell::new(None) };
    static PICKER: RefCell<Option<Channel<String>>> = const { RefCell::new(None) };
    static AT_CURSOR: Cell<bool> = const { Cell::new(false) };
}

fn place_at_cursor(hwnd: HWND) -> std::io::Result<()> {
    let mut cursor = POINT::default();
    let mut monitor = MONITORINFO {
        cbSize: size_of::<MONITORINFO>() as u32,
        ..Default::default()
    };
    unsafe {
        if GetCursorPos(&mut cursor) == 0 {
            return Err(std::io::Error::last_os_error());
        }
        let display = MonitorFromPoint(cursor, MONITOR_DEFAULTTONEAREST);
        if GetMonitorInfoW(display, &mut monitor) == 0 {
            return Err(std::io::Error::last_os_error());
        }
        let area = monitor.rcWork;
        // Moving between monitors can change the window's DPI and physical size.
        for _ in 0..2 {
            let mut rect = RECT::default();
            if GetWindowRect(hwnd, &mut rect) == 0 {
                return Err(std::io::Error::last_os_error());
            }
            let width = (rect.right - rect.left).min(area.right - area.left);
            let height = (rect.bottom - rect.top).min(area.bottom - area.top);
            let x = (cursor.x - width / 2).clamp(area.left, area.right - width);
            let y = (cursor.y - height / 2).clamp(area.top, area.bottom - height);
            if (rect.left, rect.top, rect.right, rect.bottom) == (x, y, x + width, y + height) {
                break;
            }
            if SetWindowPos(
                hwnd,
                std::ptr::null_mut(),
                x,
                y,
                width,
                height,
                SWP_NOACTIVATE | SWP_NOZORDER,
            ) == 0
            {
                return Err(std::io::Error::last_os_error());
            }
        }
    }
    Ok(())
}

unsafe extern "system" fn on_message(
    hwnd: HWND,
    message: u32,
    wparam: WPARAM,
    lparam: LPARAM,
    _id: usize,
    _data: usize,
) -> LRESULT {
    if message == WM_HOTKEY {
        if let Some((_, binding)) = SPEECH.get().filter(|(id, _)| *id as usize == wparam) {
            MAIN.with(|main| {
                if let Some(window) = main.get() {
                    window.state::<crate::speech::Speech>().press(binding);
                }
            });
            return 0;
        }
    }
    let task = message == WM_HOTKEY && TASK.get().is_some_and(|(id, _)| id as usize == wparam);
    let snippets =
        message == WM_HOTKEY && SNIPPETS.get().is_some_and(|(id, _)| id as usize == wparam);
    if task
        || snippets
        || (message == WM_HOTKEY && ACTIVE.get().is_some_and(|(id, _)| id as usize == wparam))
    {
        let minimized = IsIconic(hwnd) != 0;
        let hidden = IsWindowVisible(hwnd) == 0;
        let restore = minimized || hidden;
        // Direct ShowWindow calls leave Tauri's cached visibility out of sync.
        MAIN.with(|main| {
            let Some(window) = main.get() else {
                eprintln!("Hotkey received before window registration");
                return;
            };
            if !task && !snippets && !restore {
                if let Err(err) = window.hide() {
                    eprintln!("Cannot hide Omni: {err}");
                }
                return;
            }
            crate::show_main(window.app_handle());
            if restore && AT_CURSOR.get() && IsZoomed(hwnd) == 0 {
                if let Err(error) = place_at_cursor(hwnd) {
                    eprintln!("Cannot position Omni at cursor: {error}");
                }
            }
            if task || snippets {
                let origin = if hidden {
                    "tray"
                } else if minimized {
                    "minimized"
                } else {
                    "visible"
                };
                let receiver = if task { &EDITOR } else { &PICKER };
                receiver.with_borrow(|channel| {
                    if let Some(channel) = channel {
                        if let Err(err) = channel.send(origin.to_owned()) {
                            eprintln!("Could not open hotkey view: {err}");
                        }
                    }
                });
            }
        });
        return 0;
    }
    DefSubclassProc(hwnd, message, wparam, lparam)
}

#[derive(Clone, Copy)]
enum Action {
    Toggle(bool),
    Task,
    Snippets,
    Speech,
}

fn update(hwnd: HWND, binding: Option<Binding>, action: Action) -> Result<(), String> {
    let (slot, first) = match action {
        Action::Toggle(_) => (&ACTIVE, 101),
        Action::Task => (&TASK, 103),
        Action::Speech => (&SPEECH, 105),
        Action::Snippets => (&SNIPPETS, 107),
    };
    let previous = slot.get();
    if previous.map(|(_, b)| b) == binding {
        return Ok(());
    }
    // Alternate IDs so a conflict never releases the working shortcut.
    let id = if previous.is_some_and(|(id, _)| id == first) {
        first + 1
    } else {
        first
    };
    unsafe {
        if let Some(b) = binding {
            let standalone = b.modifiers == 0 && (0x7c..=0x87).contains(&b.key); // F13–F24
            if (!standalone && !(1..=14).contains(&b.modifiers))
                || !matches!(b.key, 8..=9 | 12..=13 | 19..=20 | 27 | 32..=46 | 48..=57 |
                    65..=90 | 93 | 96..=135 | 144..=145 | 186..=192 | 219..=223 | 226)
            {
                return Err("Invalid hotkey.".into());
            }
            if SetWindowSubclass(hwnd, Some(on_message), 1, 0) == 0 {
                return Err("Cannot enable hotkeys.".into());
            }
            if RegisterHotKey(hwnd, id, b.modifiers | MOD_NOREPEAT, b.key) == 0 {
                return Err("Hotkey unavailable.".into());
            }
        }
        if let Some((old, _)) = previous {
            if UnregisterHotKey(hwnd, old) == 0 {
                if binding.is_some() && UnregisterHotKey(hwnd, id) == 0 {
                    eprintln!("Could not release replacement hotkey");
                }
                return Err("Cannot release hotkey.".into());
            }
        }
    }
    slot.set(binding.map(|b| (id, b)));
    Ok(())
}

#[tauri::command]
pub async fn set_toggle_hotkey(
    window: tauri::Window,
    binding: Option<Binding>,
    at_cursor: bool,
) -> Result<(), String> {
    register(window, binding, Action::Toggle(at_cursor), None).await
}

#[tauri::command]
pub async fn set_task_hotkey(
    window: tauri::Window,
    binding: Option<Binding>,
    stream: Channel<String>,
) -> Result<(), String> {
    register(window, binding, Action::Task, Some(stream)).await
}

#[tauri::command]
pub async fn set_snippets_hotkey(
    window: tauri::Window,
    binding: Option<Binding>,
    stream: Channel<String>,
) -> Result<(), String> {
    register(window, binding, Action::Snippets, Some(stream)).await
}

#[tauri::command]
pub async fn set_speech_hotkey(
    window: tauri::Window,
    binding: Option<Binding>,
) -> Result<(), String> {
    if binding.is_some_and(|b| b.key == 27) {
        return Err("Esc cancels dictation.".into());
    }
    register(window, binding, Action::Speech, None).await
}

async fn register(
    window: tauri::Window,
    binding: Option<Binding>,
    action: Action,
    stream: Option<Channel<String>>,
) -> Result<(), String> {
    let (tx, rx) = tokio::sync::oneshot::channel();

    window
        .clone()
        .run_on_main_thread(move || {
            let handle = match window.hwnd() {
                Ok(hwnd) => hwnd.0,
                Err(err) => {
                    let _ = tx.send(Err(err.to_string()));
                    return;
                }
            };
            MAIN.with(|main| {
                main.get_or_init(|| window);
            });
            let result = update(handle, binding, action);
            if result.is_ok() {
                if let Action::Toggle(value) = action {
                    AT_CURSOR.set(value);
                }
                if let Some(channel) = stream {
                    if matches!(action, Action::Snippets) {
                        PICKER.set(Some(channel));
                    } else {
                        EDITOR.set(Some(channel));
                    }
                }
            }
            let _ = tx.send(result);
        })
        .map_err(|e| e.to_string())?;
    rx.await.map_err(|e| e.to_string())?
}

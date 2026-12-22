#![windows_subsystem = "windows"]

mod clips;
mod hotkey;
mod model_library;
mod shortcuts;
mod speech;
mod vikunja;

use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Manager, WindowEvent,
};

fn show_main(app: &tauri::AppHandle) {
    let Some(window) = app.get_webview_window("main") else {
        eprintln!("Omni's main window is not ready yet");
        return;
    };
    if let Err(error) = window.show().and_then(|_| {
        if window.is_minimized()? {
            window.unminimize()?;
        }
        window.set_focus()
    }) {
        eprintln!("Cannot restore Omni: {error}");
    }
}

fn main() -> tauri::Result<()> {
    tauri::Builder::default()
        .manage(model_library::download::Downloads::default())
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            show_main(app);
        }))
        .plugin(tauri_plugin_autostart::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            clips::watch_clips,
            clips::set_clip_limit,
            clips::copy_clip,
            clips::copy_snippet,
            hotkey::set_toggle_hotkey,
            hotkey::set_task_hotkey,
            hotkey::set_snippets_hotkey,
            hotkey::set_speech_hotkey,
            speech::microphones,
            speech::configure_speech,
            speech::delete_speech_model,
            model_library::speech_models,
            model_library::pick_speech_model,
            model_library::open_speech_models,
            model_library::download::download_speech_model,
            model_library::download::cancel_speech_download,
            speech::set_indicator_theme,
            vikunja::task_settings,
            vikunja::save_task_settings,
            vikunja::send_task,
            shortcuts::launch
        ])
        .setup(|app| {
            app.manage(speech::Speech::start(app.handle().clone())?);
            app.manage(vikunja::Settings::load());
            clips::start(app)?;
            let open = MenuItem::with_id(app, "open", "Open", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&open, &quit])?;
            TrayIconBuilder::new()
                .icon(
                    app.default_window_icon()
                        .ok_or("missing Omni icon")?
                        .clone(),
                )
                .tooltip("Omni")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "open" => show_main(app),
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_main(tray.app_handle());
                    }
                })
                .build(app)?;
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                if let Err(error) = window.hide() {
                    eprintln!("Cannot hide Omni: {error}");
                }
            }
        })
        .run(tauri::generate_context!())
}

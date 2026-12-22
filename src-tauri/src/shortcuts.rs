use std::{path::Path, ptr};
use windows_sys::Win32::{
    System::SystemInformation::GetSystemDirectoryW, UI::Shell::ShellExecuteW,
    UI::WindowsAndMessaging::SW_SHOWNORMAL,
};

#[derive(serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Link,
    Exe,
    Script,
    Powershell,
    Cmd,
}

fn system_tool(name: &str) -> Result<String, String> {
    let mut dir = [0u16; 260];
    // Windows returns the length excluding the terminator on success.
    let n = unsafe { GetSystemDirectoryW(dir.as_mut_ptr(), dir.len() as u32) } as usize;
    if n == 0 || n >= dir.len() {
        return Err("Windows directory unavailable".into());
    }
    Ok(format!(r"{}\{}", String::from_utf16_lossy(&dir[..n]), name))
}

fn prepare(kind: Kind, target: &str, admin: bool) -> Result<(String, String), String> {
    let target = target.trim();
    if target.is_empty() || target.contains('\0') {
        return Err("Invalid target".into());
    }
    let powershell = r"WindowsPowerShell\v1.0\powershell.exe";
    match kind {
        Kind::Link => {
            let url = tauri::Url::parse(target).map_err(|_| "Invalid URL")?;
            if admin || !matches!(url.scheme(), "http" | "https") || !url.has_host() {
                return Err("Expected an HTTP or HTTPS link".into());
            }
            Ok((url.to_string(), String::new()))
        }
        Kind::Exe | Kind::Script => {
            let path = Path::new(target);
            let ext = if matches!(kind, Kind::Exe) {
                "exe"
            } else {
                "ps1"
            };
            if !path.is_absolute()
                || target.contains('"')
                || !path
                    .extension()
                    .is_some_and(|e| e.eq_ignore_ascii_case(ext))
                || !path.is_file()
            {
                return Err(format!("Select an existing .{ext} file"));
            }
            if matches!(kind, Kind::Exe) {
                Ok((target.into(), String::new()))
            } else {
                Ok((
                    system_tool(powershell)?,
                    format!(r#"-NoProfile -File "{target}""#),
                ))
            }
        }
        Kind::Cmd => Ok((system_tool("cmd.exe")?, format!(r#"/D /S /K "{target}""#))),
        Kind::Powershell => Ok((
            system_tool(powershell)?,
            format!("-NoProfile -NoExit -Command {target}"),
        )),
    }
}

#[tauri::command]
pub async fn launch(
    window: tauri::Window,
    kind: Kind,
    target: String,
    admin: bool,
) -> Result<(), String> {
    let (program, args) = prepare(kind, &target, admin)?;
    let wide = |s: &str| s.encode_utf16().chain([0]).collect::<Vec<_>>();
    let verb = wide(if admin { "runas" } else { "open" });
    let file = wide(&program);
    let params = wide(&args);
    let owner = window.hwnd().map_err(|e| e.to_string())?;
    // Keep all UTF-16 strings alive across ShellExecuteW, including the UAC prompt.
    let result = unsafe {
        ShellExecuteW(
            owner.0,
            verb.as_ptr(),
            file.as_ptr(),
            if args.is_empty() {
                ptr::null()
            } else {
                params.as_ptr()
            },
            ptr::null(),
            SW_SHOWNORMAL,
        )
    } as isize;
    if result <= 32 {
        return Err(format!("Windows declined launch ({result})"));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn links_never_use_elevation_or_non_web_protocols() {
        assert!(prepare(Kind::Link, "https://example.org", false).is_ok());
        assert!(prepare(Kind::Link, "https://example.org", true).is_err());
        assert!(prepare(Kind::Link, "file:///C:/demo.exe", false).is_err());
    }

    #[test]
    fn executables_are_not_shell_commands() {
        let exe = std::env::current_exe().unwrap();
        let path = exe.to_str().unwrap();
        assert_eq!(
            prepare(Kind::Exe, path, false).unwrap(),
            (path.into(), String::new())
        );
        assert!(prepare(Kind::Script, path, false).is_err());
        assert!(prepare(Kind::Exe, &format!("{path} & echo test"), false).is_err());
    }
}

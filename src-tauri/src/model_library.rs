use serde::Serialize;
use std::{
    fs,
    os::windows::{ffi::OsStrExt, fs::MetadataExt},
    path::{Path, PathBuf},
};
use windows_sys::Win32::{
    Storage::FileSystem::FILE_ATTRIBUTE_REPARSE_POINT,
    UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL},
};

pub mod download;

const FILES: [&str; 4] = [
    "encoder.int8.onnx",
    "decoder.int8.onnx",
    "joiner.int8.onnx",
    "tokens.txt",
];

// Older Parakeet exports embed these weights in the encoder itself.
const WEIGHTS: &str = "encoder.int8.weights";

pub fn root() -> Result<PathBuf, String> {
    let mut root = std::env::current_exe().map_err(io_error)?;
    root.pop();
    if (root.ends_with(r"target\debug") || root.ends_with(r"target\release"))
        && !root.join("runtime").exists()
    {
        root.pop();
        root.pop();
    }
    Ok(root)
}

fn io_error(err: std::io::Error) -> String {
    format!("Model files: {err}")
}

fn regular_dir(path: &Path) -> Result<(), String> {
    let meta = fs::symlink_metadata(path).map_err(io_error)?;
    if !meta.is_dir() || meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0 {
        return Err("Use a regular folder for model downloads and deletion.".into());
    }
    Ok(())
}

fn library() -> Result<PathBuf, String> {
    let path = root()?.join("models");
    fs::create_dir_all(&path).map_err(io_error)?;
    regular_dir(&path)?;
    Ok(path)
}

fn model_size(path: &Path) -> Option<u64> {
    let weights = path.join(WEIGHTS).try_exists().ok()?.then_some(WEIGHTS);
    FILES
        .into_iter()
        .chain(weights)
        .try_fold(0u64, |total, name| {
            let file = path.join(name).metadata().ok()?;
            if !file.is_file() || file.len() == 0 {
                return None;
            }
            total.checked_add(file.len())
        })
}

#[derive(Serialize)]
pub struct Installed {
    folder: String,
    bytes: u64,
    selected: bool,
}

#[derive(Serialize)]
pub struct Library {
    installed: Vec<Installed>,
    catalog: &'static [download::Package],
}

#[tauri::command]
pub async fn speech_models(extra: Vec<String>, selected: String) -> Result<Library, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let base = root()?;
        let mut paths = Vec::new();
        match fs::read_dir(base.join("models")) {
            Ok(items) => {
                for entry in items.flatten() {
                    let name = entry.file_name();
                    if !name.to_string_lossy().starts_with(".omni-") {
                        paths.push(Path::new("models").join(name));
                    }
                }
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(e) => return Err(io_error(e)),
        }
        paths.sort();
        let current = base.join(&selected).canonicalize().ok();
        paths.extend(
            extra
                .into_iter()
                .chain([selected])
                .filter(|s| !s.is_empty())
                .map(PathBuf::from),
        );
        let mut seen = std::collections::HashSet::new();
        let mut result = Vec::new();
        for path in paths {
            let full = base.join(&path);
            if let Some(bytes) = model_size(&full) {
                let actual = full.canonicalize().unwrap_or(full);
                let selected = current.as_ref() == Some(&actual);
                if seen.insert(actual) {
                    result.push(Installed {
                        folder: path.to_string_lossy().into_owned(),
                        bytes,
                        selected,
                    });
                }
            }
        }
        Ok(Library {
            installed: result,
            catalog: download::CATALOG,
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn pick_speech_model(window: tauri::Window) -> Result<Option<String>, String> {
    let Some(choice) = rfd::AsyncFileDialog::new()
        .set_parent(&window)
        .set_title("Select an extracted Parakeet INT8 folder")
        .pick_folder()
        .await
    else {
        return Ok(None);
    };
    let path = choice.path();
    if model_size(path).is_none() {
        return Err(
            "Select a folder containing the INT8 encoder, decoder, joiner and tokens.txt.".into(),
        );
    }
    Ok(Some(
        path.strip_prefix(root()?)
            .unwrap_or(path)
            .to_string_lossy()
            .into_owned(),
    ))
}

#[tauri::command]
pub fn open_speech_models() -> Result<(), String> {
    let path: Vec<u16> = library()?.as_os_str().encode_wide().chain([0]).collect();
    let result = unsafe {
        ShellExecuteW(
            std::ptr::null_mut(),
            windows_sys::core::w!("open"),
            path.as_ptr(),
            std::ptr::null(),
            std::ptr::null(),
            SW_SHOWNORMAL,
        )
    };
    if result as isize <= 32 {
        return Err("Could not open the models folder.".into());
    }
    Ok(())
}

pub fn remove(id: &str, selected: &str, running: Option<&str>) -> Result<(), String> {
    if !download::CATALOG.iter().any(|p| p.id == id) {
        return Err("Unknown model.".into());
    }
    let base = root()?;
    let dir = library()?;
    let path = dir.join(format!("parakeet-{id}-int8"));
    regular_dir(&path)?;
    let actual = path.canonicalize().map_err(io_error)?;
    for folder in running.into_iter().chain([selected]) {
        if base.join(folder).canonicalize().is_ok_and(|p| p == actual) {
            return Err("Select a different model first.".into());
        }
    }
    if model_size(&path).is_none() {
        return Err("This folder cannot be removed by Omni.".into());
    }
    // Only operate on the fixed catalog directories with known contents.
    for entry in fs::read_dir(&path).map_err(io_error)? {
        let entry = entry.map_err(io_error)?;
        let name = entry.file_name();
        if !entry.file_type().map_err(io_error)?.is_file()
            || !(name == "README.md"
                || name == WEIGHTS
                || FILES.contains(&name.to_string_lossy().as_ref()))
        {
            return Err("Folder contains extra files. Manage it in Explorer.".into());
        }
    }
    let staging = tempfile::Builder::new()
        .prefix(".omni-remove-")
        .tempdir_in(dir)
        .map_err(io_error)?;
    fs::rename(path, staging.path().join("model")).map_err(io_error)?;
    staging.close().map_err(io_error)
}

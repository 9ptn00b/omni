use super::{io_error, library, model_size, FILES};
use bzip2::read::BzDecoder;
use sha2::{Digest, Sha256};
use std::{
    fs::{self, File},
    io::{BufReader, Read, Write},
    os::windows::ffi::OsStrExt,
    path::Path,
    sync::Mutex,
    time::Duration,
};
use tauri::ipc::Channel;
use tokio::{io::AsyncWriteExt, sync::watch};
use windows_sys::Win32::Storage::FileSystem::GetDiskFreeSpaceExW;

#[derive(serde::Serialize)]
pub struct Package {
    pub id: &'static str,
    name: &'static str,
    language: &'static str,
    size: u64,
    #[serde(skip)]
    sha: &'static str,
}

pub const CATALOG: &[Package] = &[
    Package {
        id: "v3",
        name: "Parakeet V3",
        language: "25 languages · Recommended",
        size: 488251891,
        sha: "a2bc508667e1016024d4a335627c1f3d866a0b9e70a2279fed299b18e756e3d1",
    },
    Package {
        id: "v2",
        name: "Parakeet V2",
        language: "English",
        size: 482440461,
        sha: "6fc4426b54aa549a0019b8a75b8dea59164e71790a37ac56a045ad57f915f714",
    },
];

#[derive(Default)]
pub struct Downloads(Mutex<Option<watch::Sender<bool>>>);

#[tauri::command]
pub fn cancel_speech_download(state: tauri::State<'_, Downloads>) -> Result<(), String> {
    if let Some(tx) = state
        .0
        .lock()
        .map_err(|_| "Download unavailable.")?
        .as_ref()
    {
        tx.send_replace(true);
    }
    Ok(())
}

#[tauri::command]
pub async fn download_speech_model(
    id: String,
    progress: Channel<u64>,
    state: tauri::State<'_, Downloads>,
) -> Result<(), String> {
    let (tx, rx) = watch::channel(false);
    {
        let mut slot = state.0.lock().map_err(|_| "Download unavailable.")?;
        if slot.is_some() {
            return Err("Another model is downloading.".into());
        }
        *slot = Some(tx);
    }
    let result = download(&id, progress, rx).await;
    *state.0.lock().map_err(|_| "Download unavailable.")? = None;
    result
}

async fn download(
    id: &str,
    progress: Channel<u64>,
    mut cancel: watch::Receiver<bool>,
) -> Result<(), String> {
    let package = CATALOG
        .iter()
        .find(|p| p.id == id)
        .ok_or("Unknown model.")?;
    let (bytes, sha) = (package.size, package.sha);
    let dir = library()?;
    let dest = dir.join(format!("parakeet-{id}-int8"));
    if dest.try_exists().map_err(io_error)? {
        return Err("Model folder already exists. Check it in Explorer.".into());
    }
    let wide: Vec<u16> = dir.as_os_str().encode_wide().chain([0]).collect();
    let mut available = 0;
    if unsafe {
        GetDiskFreeSpaceExW(
            wide.as_ptr(),
            &mut available,
            std::ptr::null_mut(),
            std::ptr::null_mut(),
        )
    } == 0
    {
        return Err("Cannot check available disk space.".into());
    }
    if available < bytes + 800_000_000 {
        return Err("Free at least 1.3 GB to install this model.".into());
    }
    let tmp = tempfile::Builder::new()
        .prefix(".omni-download-")
        .tempdir_in(&dir)
        .map_err(io_error)?;
    let archive = tmp.path().join("model.tar.bz2");
    let url = format!("https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-nemo-parakeet-tdt-0.6b-{id}-int8.tar.bz2");
    tokio::select! {
        result = fetch(url, &archive, bytes, sha, progress) => result?,
        _ = cancel.changed() => return Err("Download canceled.".into()),
    }
    tauri::async_runtime::spawn_blocking(move || {
        let model = tmp.path().join("model");
        fs::create_dir(&model).map_err(io_error)?;
        extract(&archive, &model, &cancel)?;
        if *cancel.borrow() {
            return Err("Download canceled.".into());
        }
        fs::rename(model, dest).map_err(io_error)
    })
    .await
    .map_err(|e| e.to_string())?
}

async fn fetch(
    url: String,
    archive: &Path,
    bytes: u64,
    sha: &str,
    progress: Channel<u64>,
) -> Result<(), String> {
    let client = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(20))
        .read_timeout(Duration::from_secs(60))
        .redirect(reqwest::redirect::Policy::custom(|attempt| {
            let url = attempt.url();
            if attempt.previous().len() <= 4
                && url.scheme() == "https"
                && matches!(
                    url.host_str(),
                    Some(
                        "github.com"
                            | "release-assets.githubusercontent.com"
                            | "objects.githubusercontent.com"
                    )
                )
            {
                attempt.follow()
            } else {
                attempt.stop()
            }
        }))
        .build()
        .map_err(|_| "Could not initialize downloads.")?;
    let mut res = client
        .get(url)
        .send()
        .await
        .map_err(|_| "Cannot reach GitHub.")?;
    if res.status() != reqwest::StatusCode::OK || res.content_length().is_some_and(|n| n != bytes) {
        return Err("Unexpected model response. Check your connection or update Omni.".into());
    }
    let mut file = tokio::io::BufWriter::with_capacity(
        256 * 1024,
        tokio::fs::File::create(archive).await.map_err(io_error)?,
    );
    let mut hash = Sha256::new();
    let mut received = 0;
    let mut reported = 0;
    while let Some(chunk) = res.chunk().await.map_err(|_| "Download interrupted.")? {
        received += chunk.len() as u64;
        if received > bytes {
            return Err("Unexpected model size.".into());
        }
        hash.update(&chunk);
        file.write_all(&chunk).await.map_err(io_error)?;
        if received - reported >= 500_000 && received < bytes {
            progress
                .send(received)
                .map_err(|_| "Download window closed.")?;
            reported = received;
        }
    }
    file.flush().await.map_err(io_error)?;
    let digest: String = hash.finalize().iter().map(|b| format!("{b:02x}")).collect();
    if received != bytes || digest != sha {
        return Err("Model verification failed. Nothing installed.".into());
    }
    progress
        .send(bytes)
        .map_err(|_| "Download window closed.".into())
}

fn extract(archive: &Path, model: &Path, cancel: &watch::Receiver<bool>) -> Result<(), String> {
    let input = BufReader::new(File::open(archive).map_err(io_error)?);
    let mut tar = tar::Archive::new(BzDecoder::new(input).take(800_000_000));
    let mut buf = vec![0; 128 * 1024];
    for entry in tar.entries().map_err(io_error)? {
        let mut entry = entry.map_err(io_error)?;
        if !entry.header().entry_type().is_file() {
            continue;
        }
        let path = entry.path().map_err(io_error)?;
        // Never apply archive paths, links or permission bits to the destination.
        let Some(name) = FILES
            .into_iter()
            .chain(["README.md"])
            .find(|n| path.file_name() == Some(n.as_ref()))
        else {
            continue;
        };
        let mut out = File::create_new(model.join(name)).map_err(io_error)?;
        loop {
            if *cancel.borrow() {
                return Err("Download canceled.".into());
            }
            let n = entry.read(&mut buf).map_err(io_error)?;
            if n == 0 {
                break;
            }
            out.write_all(&buf[..n]).map_err(io_error)?;
        }
    }
    if model_size(model).is_none() {
        return Err("Incomplete model package.".into());
    }
    Ok(())
}

use arboard::{Clipboard, ImageData};
use base64::{engine::general_purpose::STANDARD, Engine};
use image::{ImageFormat, RgbaImage};
use std::{collections::VecDeque, io::Cursor, sync::mpsc, thread, time::Duration};
use tauri::{ipc::Channel, Manager, State};
use windows_sys::Win32::System::DataExchange::GetClipboardSequenceNumber;

fn sequence() -> u32 {
    // This read-only Win32 call takes no pointers or handles.
    unsafe { GetClipboardSequenceNumber() }
}

#[derive(serde::Serialize)]
pub struct Clip {
    id: u32,
    text: Option<String>,
    thumbnail: Option<String>,
}

struct Entry {
    id: u32,
    image: Option<RgbaImage>,
}

struct History {
    seen: u32,
    limit: usize,
    rows: VecDeque<Entry>,
    stream: Option<Channel<Clip>>,
}

enum Command {
    Limit(usize),
    Watch(Channel<Clip>),
    Snippet(String),
    Copy(u32, Option<String>),
}

type Reply = tokio::sync::oneshot::Sender<Result<(), String>>;
pub struct Clips(mpsc::Sender<(Command, Reply)>);

impl Clips {
    async fn request(&self, command: Command) -> Result<(), String> {
        let (tx, rx) = tokio::sync::oneshot::channel();
        self.0
            .send((command, tx))
            .map_err(|_| "Clipboard unavailable")?;
        rx.await.map_err(|_| "Clipboard unavailable")?
    }
}

pub fn start(app: &tauri::App) -> std::io::Result<()> {
    let (tx, rx) = mpsc::channel();
    app.manage(Clips(tx));
    let mut history = History {
        seen: sequence(),
        limit: 10,
        rows: VecDeque::new(),
        stream: None,
    };
    // One owner keeps clipboard writes, capture and promotion in order without locking the UI.
    thread::Builder::new()
        .name("clipboard".into())
        .spawn(move || loop {
            match rx.recv_timeout(Duration::from_millis(100)) {
                Ok((cmd, reply)) => {
                    let result = match cmd {
                        Command::Limit(limit) => {
                            history.limit = limit;
                            history.rows.truncate(limit);
                            Ok(())
                        }
                        Command::Watch(stream) => {
                            history.rows.clear();
                            history.stream = Some(stream);
                            Ok(())
                        }
                        Command::Snippet(text) => Clipboard::new()
                            .and_then(|mut clipboard| clipboard.set_text(text))
                            .map_err(|err| err.to_string()),
                        Command::Copy(id, text) => copy(&mut history, id, text),
                    };
                    let _ = reply.send(result);
                }
                Err(mpsc::RecvTimeoutError::Timeout) => capture(&mut history),
                Err(mpsc::RecvTimeoutError::Disconnected) => break,
            }
        })?;
    Ok(())
}

fn capture(history: &mut History) {
    let id = sequence();
    if history.stream.is_none() || history.seen == id {
        return;
    }
    match read(id) {
        Err(arboard::Error::ClipboardOccupied) => return,
        Err(arboard::Error::ContentNotAvailable) => {}
        Err(error) => eprintln!("Clipboard capture failed: {error}"),
        Ok((clip, entry)) => {
            if sequence() != id {
                return;
            }
            if let Some(stream) = &history.stream {
                if let Err(error) = stream.send(clip) {
                    eprintln!("Clipboard delivery failed: {error}");
                    history.stream = None;
                    return;
                }
            }
            history.rows.push_front(entry);
            let limit = history.limit;
            history.rows.truncate(limit);
        }
    }
    history.seen = id;
}

fn read(id: u32) -> Result<(Clip, Entry), arboard::Error> {
    let mut clipboard = Clipboard::new()?;
    match clipboard.get_text() {
        Ok(text) if !text.is_empty() => {
            return Ok((
                Clip {
                    id,
                    text: Some(text),
                    thumbnail: None,
                },
                Entry { id, image: None },
            ));
        }
        Ok(_) | Err(arboard::Error::ContentNotAvailable) => {}
        Err(error) => return Err(error),
    }
    let data = clipboard.get_image()?;
    let image = RgbaImage::from_raw(
        data.width as u32,
        data.height as u32,
        data.bytes.into_owned(),
    )
    .ok_or(arboard::Error::ConversionFailure)?;
    let mut png = Cursor::new(Vec::new());
    image::DynamicImage::ImageRgba8(image::imageops::thumbnail(&image, 100, 40))
        .write_to(&mut png, ImageFormat::Png)
        .map_err(|_| arboard::Error::ConversionFailure)?;
    let thumbnail = STANDARD.encode(png.into_inner());
    Ok((
        Clip {
            id,
            text: None,
            thumbnail: Some(thumbnail),
        },
        Entry {
            id,
            image: Some(image),
        },
    ))
}

#[tauri::command]
pub async fn set_clip_limit(state: State<'_, Clips>, limit: usize) -> Result<(), String> {
    if !matches!(limit, 10 | 15 | 20) {
        return Err("Expected 10, 15 or 20 rows".into());
    }
    state.request(Command::Limit(limit)).await
}

#[tauri::command]
pub async fn watch_clips(state: State<'_, Clips>, stream: Channel<Clip>) -> Result<(), String> {
    state.request(Command::Watch(stream)).await
}

#[tauri::command]
pub async fn copy_snippet(state: State<'_, Clips>, text: String) -> Result<(), String> {
    state.request(Command::Snippet(text)).await
}

#[tauri::command]
pub async fn copy_clip(
    state: State<'_, Clips>,
    id: u32,
    text: Option<String>,
) -> Result<(), String> {
    state.request(Command::Copy(id, text)).await
}

fn copy(history: &mut History, id: u32, text: Option<String>) -> Result<(), String> {
    let index = history
        .rows
        .iter()
        .position(|entry| entry.id == id)
        .ok_or("Clip expired")?;
    let mut clipboard = Clipboard::new().map_err(|err| err.to_string())?;
    match (&history.rows[index].image, text) {
        (Some(image), None) => clipboard.set_image(ImageData {
            width: image.width() as usize,
            height: image.height() as usize,
            bytes: image.as_raw().as_slice().into(),
        }),
        (None, Some(value)) => clipboard.set_text(value),
        _ => return Err("Clip type mismatch".into()),
    }
    .map_err(|err| err.to_string())?;
    // Consume our own write before allowing the monitor to read again.
    history.seen = sequence();
    history.rows.make_contiguous()[..=index].rotate_right(1);
    Ok(())
}

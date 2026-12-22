use crate::hotkey::Binding;
use cpal::{
    traits::{DeviceTrait, HostTrait, StreamTrait},
    SampleFormat, Stream,
};
use std::{
    ffi::{c_char, c_void, CStr, CString},
    os::windows::ffi::OsStrExt,
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc, Arc, Mutex,
    },
    thread,
    time::{Duration, Instant},
};
use windows_sys::Win32::UI::{
    Input::KeyboardAndMouse::{
        GetAsyncKeyState, SendInput, INPUT, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP,
        KEYEVENTF_UNICODE,
    },
    WindowsAndMessaging::{GetForegroundWindow, GetGUIThreadInfo, GUITHREADINFO},
};

unsafe extern "C" {
    fn omni_load(path: *const u16) -> bool;
    fn omni_create(
        encoder: *const c_char,
        decoder: *const c_char,
        joiner: *const c_char,
        tokens: *const c_char,
    ) -> *const c_void;
    fn omni_destroy(model: *const c_void);
    fn omni_decode(
        model: *const c_void,
        rate: i32,
        samples: *const f32,
        count: i32,
        text: *mut c_char,
        capacity: usize,
    ) -> bool;
    fn omni_indicator(text: *const u16) -> bool;
    fn omni_indicator_theme(base: u32, ink: u32, accent: u32);
}

#[tauri::command]
pub fn set_indicator_theme(app: tauri::AppHandle, colors: [u32; 3]) -> Result<(), String> {
    let [base, ink, accent] = colors;
    app.run_on_main_thread(move || unsafe { omni_indicator_theme(base, ink, accent) })
        .map_err(|err| err.to_string())
}

#[derive(serde::Deserialize)]
pub struct Config {
    folder: String,
    microphone: String,
    keep_mic: bool,
    keep_model: bool,
}

struct Model(*const c_void);
impl Drop for Model {
    fn drop(&mut self) {
        unsafe { omni_destroy(self.0) }
    }
}

impl Model {
    fn load(folder: &str) -> Result<Self, String> {
        let root = crate::model_library::root()?;
        let model_dir = root.join(folder);
        let path = |name: &str| {
            let file = model_dir.join(name);
            if !file.is_absolute() || !file.is_file() {
                return Err(format!(
                    "Missing {name}. Check Manage models in Settings → Speech."
                ));
            }
            CString::new(file.to_string_lossy().as_bytes())
                .map_err(|_| "Invalid model path.".to_string())
        };
        let encoder = path("encoder.int8.onnx")?;
        let decoder = path("decoder.int8.onnx")?;
        let joiner = path("joiner.int8.onnx")?;
        let tokens = path("tokens.txt")?;
        let dll = root.join(r"runtime\sherpa-onnx-c-api.dll");
        let dll: Vec<_> = dll.as_os_str().encode_wide().chain([0]).collect();
        if !unsafe { omni_load(dll.as_ptr()) } {
            return Err("Cannot load speech DLLs. Check the runtime folder beside Omni.".into());
        }
        let model = unsafe {
            omni_create(
                encoder.as_ptr(),
                decoder.as_ptr(),
                joiner.as_ptr(),
                tokens.as_ptr(),
            )
        };
        if model.is_null() {
            return Err("Cannot load Parakeet.".into());
        }
        Ok(Self(model))
    }

    fn decode(&self, audio: &[f32], rate: i32) -> Result<String, String> {
        let mut output = vec![0u8; 65536];
        if !unsafe {
            omni_decode(
                self.0,
                rate,
                audio.as_ptr(),
                audio.len() as i32,
                output.as_mut_ptr().cast(),
                output.len(),
            )
        } {
            return Err("Transcription failed.".into());
        }
        let text = CStr::from_bytes_until_nul(&output)
            .map_err(|_| "Invalid result.")?
            .to_str()
            .map_err(|_| "Invalid text.")?
            .trim();
        if text.is_empty() {
            return Err("No speech detected.".into());
        }
        Ok(text.to_string())
    }
}

#[tauri::command]
pub async fn microphones() -> Result<Vec<String>, String> {
    cpal::default_host()
        .input_devices()
        .map_err(|e| e.to_string())?
        .map(|device| device.name().map_err(|e| e.to_string()))
        .collect()
}

struct Mic {
    _stream: Stream,
    rate: i32,
    buffer: Arc<Mutex<Option<Vec<f32>>>>,
    failed: Arc<AtomicBool>,
}

impl Mic {
    fn open(name: &str) -> Result<Self, String> {
        let host = cpal::default_host();
        let device = if name.is_empty() {
            host.default_input_device()
        } else {
            host.input_devices()
                .map_err(|e| e.to_string())?
                .find(|d| d.name().is_ok_and(|n| n == name))
        }
        .ok_or("Microphone unavailable.")?;
        let format = device.default_input_config().map_err(|e| e.to_string())?;
        let config = format.config();
        let rate = config.sample_rate.0 as i32;
        let channels = config.channels as usize;
        let buffer = Arc::new(Mutex::new(None::<Vec<f32>>));
        let target = buffer.clone();
        let failed = Arc::new(AtomicBool::new(false));
        let flag = failed.clone();
        let on_error = move |err| {
            eprintln!("Speech input: {err}");
            flag.store(true, Ordering::Release);
        };
        macro_rules! input {
            ($ty:ty) => {
                device.build_input_stream(
                    &config,
                    move |data: &[$ty], _| {
                        use cpal::Sample;
                        if let Ok(mut guard) = target.lock() {
                            if let Some(samples) = guard.as_mut() {
                                for frame in data
                                    .chunks_exact(channels)
                                    .take(samples.capacity() - samples.len())
                                {
                                    samples.push(
                                        frame.iter().map(|v| v.to_sample::<f32>()).sum::<f32>()
                                            / channels as f32,
                                    );
                                }
                            }
                        }
                    },
                    on_error,
                    None,
                )
            };
        }
        let stream = match format.sample_format() {
            SampleFormat::F32 => input!(f32),
            SampleFormat::I16 => input!(i16),
            SampleFormat::I32 => input!(i32),
            _ => return Err("Unsupported microphone format.".into()),
        }
        .map_err(|e| e.to_string())?;
        stream.play().map_err(|e| e.to_string())?;
        Ok(Self {
            _stream: stream,
            rate,
            buffer,
            failed,
        })
    }

    fn record(
        &self,
        app: &tauri::AppHandle,
        key: Binding,
        target: Focus,
    ) -> Result<Vec<f32>, String> {
        if !held(key) {
            return Err("Hold to speak.".into());
        }
        *self.buffer.lock().map_err(|_| "Microphone error.")? =
            Some(Vec::with_capacity(self.rate as usize * 60));
        indicator(app, "Recording");
        let start = Instant::now();
        let outcome = loop {
            if down(27) {
                break Err("Cancelled");
            }
            if focus() != Some(target) {
                break Err("Focus changed.");
            }
            if self.failed.load(Ordering::Acquire) {
                break Err("Microphone disconnected.");
            }
            if !held(key) {
                break Ok(());
            }
            if start.elapsed() >= Duration::from_secs(60) {
                break Err("60 s limit reached.");
            }
            thread::sleep(Duration::from_millis(8));
        };
        let data = self
            .buffer
            .lock()
            .map_err(|_| "Microphone error.")?
            .take()
            .ok_or("No audio.")?;
        outcome?;
        if data.len() < self.rate as usize / 8 {
            return Err("No audio.".into());
        }
        Ok(data)
    }
}

fn down(key: i32) -> bool {
    unsafe { GetAsyncKeyState(key) < 0 }
}

fn modifiers() -> u32 {
    u32::from(down(18))
        | (u32::from(down(17)) << 1)
        | (u32::from(down(16)) << 2)
        | (u32::from(down(91) || down(92)) << 3)
}

fn held(binding: Binding) -> bool {
    down(binding.key as i32) && modifiers() & binding.modifiers == binding.modifiers
}

#[derive(Clone, Copy, PartialEq)]
struct Focus(usize, usize);
fn focus() -> Option<Focus> {
    let mut gui = GUITHREADINFO {
        cbSize: size_of::<GUITHREADINFO>() as u32,
        ..Default::default()
    };
    unsafe {
        let window = GetForegroundWindow();
        if window.is_null()
            || GetGUIThreadInfo(0, &mut gui) == 0
            || gui.hwndFocus.is_null()
            || gui.hwndActive != window
        {
            return None;
        }
        Some(Focus(window as usize, gui.hwndFocus as usize))
    }
}

fn insert(target: Focus, text: &str) -> Result<(), String> {
    let start = Instant::now();
    while modifiers() != 0 {
        if start.elapsed() > Duration::from_secs(3) {
            return Err("Release modifiers.".into());
        }
        thread::sleep(Duration::from_millis(10));
    }
    let mut keys = Vec::new();
    for unit in text.encode_utf16().filter(|&unit| unit >= 32) {
        for flag in [0, KEYEVENTF_KEYUP] {
            let mut key = INPUT {
                r#type: INPUT_KEYBOARD,
                ..Default::default()
            };
            key.Anonymous.ki = KEYBDINPUT {
                wScan: unit,
                dwFlags: KEYEVENTF_UNICODE | flag,
                ..Default::default()
            };
            keys.push(key);
        }
    }
    if focus() != Some(target) {
        return Err("Focus changed.".into());
    }
    let count = keys.len() as u32;
    if count == 0 || unsafe { SendInput(count, keys.as_ptr(), size_of::<INPUT>() as i32) } != count
    {
        return Err("Text input blocked.".into());
    }
    Ok(())
}

fn indicator(app: &tauri::AppHandle, text: &str) {
    let wide: Vec<_> = text.encode_utf16().chain([0]).collect();
    if let Err(err) = app.run_on_main_thread(move || {
        if !unsafe { omni_indicator(wide.as_ptr()) } {
            eprintln!("Cannot display speech indicator.");
        }
    }) {
        eprintln!("Speech indicator: {err}");
    }
}

struct Engine {
    config: Config,
    model: Option<Model>,
    mic: Option<Mic>,
}

impl Engine {
    fn configure(current: &mut Option<Self>, config: Option<Config>) -> Result<(), String> {
        let Some(config) = config else {
            *current = None;
            return Ok(());
        };
        // Finish fallible changes before moving any resources out of the working engine.
        let same_folder = current
            .as_ref()
            .is_some_and(|e| e.config.folder == config.folder);
        let load = !same_folder
            || (config.keep_model && current.as_ref().is_none_or(|e| e.model.is_none()));
        let model = if load {
            Some(Model::load(&config.folder)?)
        } else {
            None
        };
        let reuse_mic = config.keep_mic
            && current.as_ref().is_some_and(|e| {
                e.config.microphone == config.microphone
                    && e.mic
                        .as_ref()
                        .is_some_and(|mic| !mic.failed.load(Ordering::Acquire))
            });
        let mic = if reuse_mic {
            current.as_mut().and_then(|e| e.mic.take())
        } else if config.keep_mic {
            Some(Mic::open(&config.microphone)?)
        } else {
            None
        };
        let model = if config.keep_model {
            model.or_else(|| current.as_mut().and_then(|e| e.model.take()))
        } else {
            None
        };
        *current = Some(Self { config, model, mic });
        Ok(())
    }

    fn dictate(
        &mut self,
        app: &tauri::AppHandle,
        key: Binding,
        target: Focus,
    ) -> Result<(), String> {
        if self
            .mic
            .as_ref()
            .is_none_or(|mic| mic.failed.load(Ordering::Acquire))
        {
            indicator(app, "Opening mic");
            self.mic = Some(Mic::open(&self.config.microphone)?);
        }
        let mic = self.mic.as_ref().ok_or("No microphone.")?;
        let rate = mic.rate;
        let audio = mic.record(app, key, target);
        if !self.config.keep_mic {
            self.mic = None;
        }
        let audio = audio?;
        indicator(app, "Transcribing");
        let temporary;
        let model = match &self.model {
            Some(model) => model,
            None => {
                temporary = Model::load(&self.config.folder)?;
                &temporary
            }
        };
        let text = model.decode(&audio, rate)?;
        insert(target, &text)
    }
}

type Reply = tokio::sync::oneshot::Sender<Result<(), String>>;

enum Command {
    Remove(String, String, Reply),
    Configure(Option<Config>, Reply),
    Start(Binding, Option<Focus>),
}
pub struct Speech {
    tx: mpsc::Sender<Command>,
    busy: Arc<AtomicBool>,
}
impl Speech {
    pub fn start(app: tauri::AppHandle) -> std::io::Result<Self> {
        let (tx, rx) = mpsc::channel();
        let busy = Arc::new(AtomicBool::new(false));
        let flag = busy.clone();
        thread::Builder::new()
            .name("dictation".into())
            .spawn(move || {
                let mut engine = None;
                for cmd in rx {
                    match cmd {
                        Command::Remove(id, selected, reply) => {
                            let running =
                                engine.as_ref().map(|e: &Engine| e.config.folder.as_str());
                            let _ =
                                reply.send(crate::model_library::remove(&id, &selected, running));
                        }
                        Command::Configure(config, reply) => {
                            let result = Engine::configure(&mut engine, config);
                            if reply.send(result).is_err() {
                                eprintln!("Speech settings caller disconnected.");
                            }
                        }
                        Command::Start(key, target) => {
                            let result = match (&mut engine, target) {
                                (Some(worker), Some(target)) => worker.dictate(&app, key, target),
                                (None, _) => Err("Speech disabled.".into()),
                                (_, None) => Err("No focused window.".into()),
                            };
                            if let Err(err) = result {
                                indicator(&app, &err);
                                thread::sleep(Duration::from_millis(1200));
                            }
                            indicator(&app, "");
                            flag.store(false, Ordering::Release);
                        }
                    }
                }
            })?;
        Ok(Self { tx, busy })
    }

    pub fn press(&self, binding: Binding) {
        if self.busy.swap(true, Ordering::AcqRel) {
            return;
        }
        if self.tx.send(Command::Start(binding, focus())).is_err() {
            self.busy.store(false, Ordering::Release);
            eprintln!("Speech worker unavailable.");
        }
    }
}

#[tauri::command]
pub async fn configure_speech(
    state: tauri::State<'_, Speech>,
    config: Option<Config>,
) -> Result<(), String> {
    request(&state, |tx| Command::Configure(config, tx)).await
}

#[tauri::command]
pub async fn delete_speech_model(
    state: tauri::State<'_, Speech>,
    id: String,
    selected: String,
) -> Result<(), String> {
    request(&state, |tx| Command::Remove(id, selected, tx)).await
}

async fn request(state: &Speech, make: impl FnOnce(Reply) -> Command) -> Result<(), String> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    state
        .tx
        .send(make(tx))
        .map_err(|_| "Speech worker unavailable.")?;
    rx.await.map_err(|_| "Speech worker stopped.")?
}

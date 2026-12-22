use base64::{engine::general_purpose::STANDARD, Engine};
use reqwest::{
    header::{HeaderMap, HeaderValue, AUTHORIZATION},
    multipart, Client, Response, Url,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{net::IpAddr, sync::Mutex, time::Duration};

#[derive(Clone, Serialize, Deserialize)]
pub struct Config {
    server: String,
    project: u64,
    token: String,
    client_id: String,
    secret: String,
}

fn vault() -> Result<keyring::Entry, String> {
    keyring::Entry::new("dev.omni.desktop", "Vikunja")
        .map_err(|_| "Credential Manager unavailable.".into())
}

pub struct Settings(Mutex<Result<Option<Config>, String>>);

impl Settings {
    pub fn load() -> Self {
        let saved = vault().and_then(|entry| match entry.get_secret() {
            Ok(bytes) => serde_json::from_slice::<Config>(&bytes)
                .map_err(|_| "Invalid Vikunja settings.".to_string())?
                .validate()
                .map(Some),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(_) => Err("Cannot read Credential Manager.".into()),
        });
        Self(Mutex::new(saved))
    }

    fn get(&self) -> Result<Option<Config>, String> {
        self.0.lock().map_err(|_| "Settings unavailable.")?.clone()
    }
}

impl Config {
    fn validate(mut self) -> Result<Self, String> {
        let url = Url::parse(self.server.trim()).map_err(|_| "Invalid server URL.")?;
        let host = url.host_str().ok_or("Missing server.")?;
        let local = host == "localhost"
            || host
                .trim_matches(['[', ']'])
                .parse::<IpAddr>()
                .is_ok_and(|ip| ip.is_loopback());
        if !url.username().is_empty()
            || url.password().is_some()
            || url.query().is_some()
            || url.fragment().is_some()
        {
            return Err("Use the server URL only.".into());
        }
        if url.scheme() != "https"
            && !(url.scheme() == "http" && local && self.client_id.is_empty())
        {
            return Err("Use HTTPS.".into());
        }
        self.server = url
            .as_str()
            .trim_end_matches('/')
            .trim_end_matches("/api/v1")
            .trim_end_matches("/api/v2")
            .to_string();
        if self.project == 0 || self.token.trim().is_empty() {
            return Err("Project ID and token required.".into());
        }
        if self.client_id.is_empty() != self.secret.is_empty() {
            return Err("Enter both Cloudflare fields.".into());
        }
        self.headers()?;
        Ok(self)
    }

    fn headers(&self) -> Result<HeaderMap, String> {
        fn sensitive(s: &str) -> Result<HeaderValue, String> {
            let mut h = HeaderValue::from_str(s).map_err(|_| "Invalid credentials.")?;
            h.set_sensitive(true);
            Ok(h)
        }
        let mut headers = HeaderMap::new();
        headers.insert(AUTHORIZATION, sensitive(&format!("Bearer {}", self.token))?);
        if !self.client_id.is_empty() {
            headers.insert("cf-access-client-id", sensitive(&self.client_id)?);
            headers.insert("cf-access-client-secret", sensitive(&self.secret)?);
        }
        Ok(headers)
    }

    fn public(&self) -> Value {
        json!({"server":self.server,"project":self.project,"client_id":self.client_id})
    }
}

#[tauri::command]
pub fn task_settings(state: tauri::State<Settings>) -> Result<Option<Value>, String> {
    Ok(state.get()?.map(|c| c.public()))
}

#[tauri::command]
pub fn save_task_settings(
    state: tauri::State<Settings>,
    mut config: Config,
) -> Result<Value, String> {
    let mut saved = state.0.lock().map_err(|_| "Settings unavailable.")?;
    // Never forward stored secrets to a changed destination.
    if let Ok(Some(old)) = &*saved {
        if old.server == config.server {
            if config.token.is_empty() {
                config.token.clone_from(&old.token);
            }
            if !config.client_id.is_empty()
                && config.client_id == old.client_id
                && config.secret.is_empty()
            {
                config.secret.clone_from(&old.secret);
            }
        }
    }
    let config = config.validate()?;
    let bytes = serde_json::to_vec(&config).map_err(|_| "Invalid settings.")?;
    vault()?
        .set_secret(&bytes)
        .map_err(|_| "Cannot save to Credential Manager.")?;
    let result = config.public();
    *saved = Ok(Some(config));
    Ok(result)
}

#[derive(Deserialize)]
pub struct Paste {
    id: u32,
    data: String,
}

struct Image {
    name: String,
    reference: String,
    bytes: bytes::Bytes,
}

struct Draft {
    title: String,
    body: String,
    labels: Vec<String>,
    images: Vec<Image>,
}

fn escape(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

impl Draft {
    fn parse(text: &str, pasted: Vec<Paste>) -> Result<Self, String> {
        if text.to_ascii_lowercase().contains("file://") {
            return Err("Remove local file links.".into());
        }
        let (line, body) = text.split_once('\n').unwrap_or((text, ""));
        let mut line = line.to_string();
        let mut leading = String::new();
        let mut images = Vec::new();
        let mut total = 0;
        for paste in pasted {
            let name = format!("image-{}.png", paste.id);
            let reference = format!("![Screenshot]({name})");
            if !text.contains(&reference) {
                continue;
            }
            let bytes = STANDARD
                .decode(paste.data)
                .map_err(|_| "Invalid screenshot.")?;
            total += bytes.len();
            if total > 32 * 1024 * 1024 {
                return Err("Images exceed 32 MiB.".into());
            }
            if !bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
                return Err("Expected a PNG.".into());
            }
            if line.contains(&reference) {
                line = line.replace(&reference, "");
                leading.push_str(&reference);
                leading.push('\n');
            }
            images.push(Image {
                name,
                reference,
                bytes: bytes.into(),
            });
        }
        let mut title = line.trim();
        let mut labels = Vec::<String>::new();
        while let Some(word) = title.split_whitespace().next_back() {
            let Some(label) = word.strip_prefix('#') else {
                break;
            };
            if label.is_empty()
                || !label
                    .chars()
                    .all(|c| c.is_alphanumeric() || matches!(c, '-' | '_'))
            {
                break;
            }
            if !labels
                .iter()
                .any(|l| l.to_lowercase() == label.to_lowercase())
            {
                labels.push(label.to_string());
            }
            title = title[..title.len() - word.len()].trim_end();
        }
        if title.is_empty() {
            return Err("Enter a title on the first line.".into());
        }
        labels.reverse();
        Ok(Self {
            title: title.into(),
            body: format!("{leading}{body}").trim().into(),
            labels,
            images,
        })
    }

    fn html(&self, links: &[String]) -> String {
        let mut output = String::new();
        let lines: Vec<_> = self.body.split('\n').collect();
        let mut i = 0;
        let mut prose = Vec::new();
        let flush = |lines: &mut Vec<String>, out: &mut String| {
            let paragraph = lines.join("<br>");
            if !paragraph.trim().is_empty() {
                out.push_str(&format!("<p>{paragraph}</p>"));
            }
            lines.clear();
        };
        while i < lines.len() {
            let line = lines[i].trim_start();
            let width = line.len() - line.trim_start_matches('`').len();
            if width >= 3 {
                if let Some(end) = (i + 1..lines.len()).find(|&n| {
                    let closing = lines[n].trim();
                    closing.len() >= width && closing.trim_matches('`').is_empty()
                }) {
                    flush(&mut prose, &mut output);
                    let lang = line[width..].split_whitespace().next().unwrap_or("");
                    let class = if !lang.is_empty()
                        && lang
                            .chars()
                            .all(|c| c.is_ascii_alphanumeric() || "_+#.-".contains(c))
                    {
                        format!(" class=\"language-{}\"", lang.to_ascii_lowercase())
                    } else {
                        String::new()
                    };
                    let mut code = escape(&lines[i + 1..end].join("\n"));
                    for image in &self.images {
                        code = code.replace(&image.reference, "[Screenshot]");
                    }
                    output.push_str(&format!("<pre><code{class}>{code}</code></pre>"));
                    i = end + 1;
                    continue;
                }
            }
            let mut text = escape(lines[i]);
            for (n, image) in self.images.iter().enumerate() {
                let img = links
                    .get(n)
                    .map(|url| format!("<img src=\"{}\" alt=\"Screenshot\">", escape(url)))
                    .unwrap_or_default();
                text = text.replace(&image.reference, &img);
            }
            prose.push(text);
            i += 1;
        }
        flush(&mut prose, &mut output);
        output
    }
}

async fn checked(request: reqwest::RequestBuilder, expected: &[u16]) -> Result<Response, String> {
    let res = request.send().await.map_err(|_| "Connection failed.")?;
    if !expected.contains(&res.status().as_u16()) {
        return Err(format!("HTTP {}", res.status().as_u16()));
    }
    Ok(res)
}

async fn read_json(res: Response) -> Result<Value, String> {
    res.json()
        .await
        .map_err(|_| "Invalid Vikunja response.".into())
}

fn id(item: &Value) -> Result<u64, String> {
    item["id"]
        .as_u64()
        .filter(|id| *id > 0)
        .ok_or_else(|| "Missing ID.".into())
}

async fn label_id(client: &Client, api: &str, name: &str) -> Result<u64, String> {
    let url = format!("{api}/labels");
    for page in 1.. {
        let res = checked(
            client
                .get(&url)
                .query(&[("s", name), ("page", &page.to_string())]),
            &[200],
        )
        .await?;
        let pages = res
            .headers()
            .get("x-pagination-total-pages")
            .map(|v| {
                v.to_str()
                    .ok()
                    .and_then(|s| s.parse::<u32>().ok())
                    .ok_or("Invalid pagination.")
            })
            .transpose()?
            .unwrap_or(1);
        let labels = read_json(res).await?;
        for label in labels.as_array().ok_or("Invalid label list.")? {
            if label["title"]
                .as_str()
                .is_some_and(|t| t.to_lowercase() == name.to_lowercase())
            {
                return id(label);
            }
        }
        if page >= pages {
            break;
        }
    }
    let res = checked(client.put(url).json(&json!({"title":name})), &[201]).await?;
    id(&read_json(res).await?)
}

async fn upload(client: &Client, server: &str, task: u64, draft: &Draft) -> Result<(), String> {
    let path = format!("tasks/{task}/attachments");
    let mut endpoint = format!("{server}/api/v2/{path}");
    let form = || {
        let mut files = multipart::Form::new();
        for img in &draft.images {
            let part =
                multipart::Part::stream_with_length(img.bytes.clone(), img.bytes.len() as u64)
                    .file_name(img.name.clone());
            files = files.part("files", part);
        }
        files
    };
    let mut res = checked(
        client.post(&endpoint).multipart(form()),
        &[200, 201, 404, 405],
    )
    .await?;
    if matches!(res.status().as_u16(), 404 | 405) {
        endpoint = format!("{server}/api/v1/{path}");
        res = checked(client.put(&endpoint).multipart(form()), &[200, 201]).await?;
    }
    let result = read_json(res).await?;
    let uploaded = result["success"]
        .as_array()
        .ok_or("Upload not confirmed.")?;
    let mut links = Vec::new();
    for image in &draft.images {
        let item = uploaded
            .iter()
            .find(|item| item["file"]["name"] == image.name)
            .ok_or("Incomplete upload.")?;
        links.push(format!("{endpoint}/{}", id(item)?));
    }
    if result["errors"].as_array().is_some_and(|e| !e.is_empty()) {
        return Err("Incomplete upload.".into());
    }
    let data = json!({"title":draft.title,"description":draft.html(&links)});
    checked(
        client
            .post(format!("{server}/api/v1/tasks/{task}"))
            .json(&data),
        &[200],
    )
    .await?;
    Ok(())
}

#[derive(Serialize)]
pub struct Failure {
    message: String,
    uncertain: bool,
}

impl From<String> for Failure {
    fn from(message: String) -> Self {
        Self {
            message,
            uncertain: false,
        }
    }
}

#[tauri::command]
pub async fn send_task(
    state: tauri::State<'_, Settings>,
    text: String,
    images: Vec<Paste>,
) -> Result<(), Failure> {
    let config = state
        .get()?
        .ok_or_else(|| "Configure Vikunja in Settings.".to_string())?;
    let draft = Draft::parse(&text, images)?;
    let client = Client::builder()
        .default_headers(config.headers()?)
        .redirect(reqwest::redirect::Policy::none())
        .retry(reqwest::retry::never())
        .timeout(Duration::from_secs(45))
        .build()
        .map_err(|_| "Cannot initialize HTTPS.".to_string())?;
    let api = format!("{}/api/v1", config.server);
    let mut labels = Vec::new();
    for name in &draft.labels {
        labels.push(
            label_id(&client, &api, name)
                .await
                .map_err(|e| format!("#{name}: {e}"))?,
        );
    }
    let data = json!({"title":draft.title,"description":draft.html(&[])});
    let unknown = || Failure {
        message: "Creation unconfirmed. Check Vikunja.".into(),
        uncertain: true,
    };
    let response = client
        .put(format!("{api}/projects/{}/tasks", config.project))
        .json(&data)
        .send()
        .await
        .map_err(|_| unknown())?;
    if response.status().as_u16() != 201 {
        let status = response.status();
        if status.is_server_error() || status.is_success() {
            return Err(unknown());
        }
        return Err(format!("Create task: HTTP {}", status.as_u16()).into());
    }
    let task = id(&read_json(response).await.map_err(|_| unknown())?).map_err(|_| unknown())?;
    let mut issues = Vec::new();
    if !draft.images.is_empty() {
        if let Err(e) = upload(&client, &config.server, task, &draft).await {
            issues.push(format!("Images: {e}"));
        }
    }
    for (name, label) in draft.labels.iter().zip(labels) {
        let req = client
            .put(format!("{api}/tasks/{task}/labels"))
            .json(&json!({"label_id":label}));
        if let Err(e) = checked(req, &[201]).await {
            issues.push(format!("#{name}: {e}"));
        }
    }
    if !issues.is_empty() {
        return Err(Failure {
            message: format!("Task #{task} created. {}", issues.join(" ")),
            uncertain: true,
        });
    }
    Ok(())
}

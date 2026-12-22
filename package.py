"""Package a verified Windows release without copying personal data or models."""
import hashlib
import json
from pathlib import Path
import subprocess
import tomllib
import zipfile

ROOT = Path(__file__).resolve().parent
DLLS = {
    "sherpa-onnx-c-api.dll": "7040c4df0b2ef8aceed05e63e5ed97fc23377122b84a6b86798695f879dac57e",
    "onnxruntime.dll": "7f66f939a881baf4f46a2216496798edf4a1429878b646d12674aa62f27d8a25",
    "onnxruntime_providers_shared.dll": "551d0e1fe4c227d8542314ba718d52f4379e0c7bfe729a37c59833a884e27b4d",
}


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def package():
    config = tomllib.loads((ROOT / "deploy.local.toml").read_text(encoding="utf-8-sig"))
    deploy = Path(config["deployment"]["directory"])
    if not deploy.is_absolute():
        raise SystemExit("Use an absolute deployment directory.")
    version = tomllib.loads((ROOT / "src-tauri/Cargo.toml").read_text())["package"]["version"]
    if version != json.loads((ROOT / "src-tauri/tauri.conf.json").read_bytes())["version"]:
        raise SystemExit("Version mismatch between Cargo and Tauri.")
    exe = deploy / "omni.exe"
    if digest(exe) != digest(deploy / "target/release/omni.exe"):
        raise SystemExit("Run deploy.ps1 -Release before packaging.")
    data = exe.read_bytes().lower()
    for path in (ROOT, Path.home(), deploy):
        for encoding in ("utf-8", "utf-16le"):
            if str(path).lower().encode(encoding) in data:
                raise SystemExit("Local path in executable. Check release flags.")
    files = {"omni.exe": exe}
    for name, expected in DLLS.items():
        dll = deploy / "runtime" / name
        if digest(dll) != expected:
            raise SystemExit(f"Unexpected {name}. Check the pinned runtime.")
        files["runtime/" + name] = dll
    for name in (
        "LICENSE", "THIRD_PARTY_NOTICES.md", "SECURITY.md", "CHANGELOG.md",
        "docs/speech.md", "vendor/sherpa-onnx/LICENSE", "licenses/lucide.txt",
        "licenses/onnxruntime.txt", "licenses/onnxruntime-third-party.txt",
        "licenses/sherpa-dependencies.txt", "licenses/rust-dependencies.txt",
        "licenses/webview2-license.txt", "licenses/webview2-notice.txt",
    ):
        files[name] = ROOT / name
    sysroot = subprocess.check_output(["rustc", "--print", "sysroot"], text=True).strip()
    files["licenses/rust-library.html"] = Path(sysroot) / "share/doc/rust/COPYRIGHT-library.html"
    output = deploy / "target/releases"
    output.mkdir(parents=True, exist_ok=True)
    archive = output / f"Omni-{version}-windows-x64.zip"
    temp = archive.with_suffix(".zip.tmp")
    with zipfile.ZipFile(temp, "w", zipfile.ZIP_DEFLATED) as z:
        for name, path in files.items():
            z.write(path, name)
    with zipfile.ZipFile(temp) as z:
        for name, path in files.items():
            if z.read(name) != path.read_bytes():
                raise SystemExit(f"Archive verification failed for {name}")
    temp.replace(archive)
    checksum = f"{digest(archive)}  {archive.name}\n"
    archive.with_suffix(".zip.sha256").write_text(checksum, encoding="ascii")
    print(archive, checksum, sep="\n")


if __name__ == "__main__":
    package()

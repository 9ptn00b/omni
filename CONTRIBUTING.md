# Contributing to Omni

Open an issue for a bug or a proposal before a large change. Include the Windows version, display scaling and steps to reproduce. Use sample clips, fictitious URLs and sanitized screenshots. For sensitive reports see [Security](SECURITY.md).

## Local workflow

1. Follow [Build and deploy](README.md#build-and-deploy). Ordinary Cargo builds work without a deployment file. Keep the existing app identifier and commit `src-tauri/Cargo.lock`.
2. For UI work, open [ui/index.html](ui/index.html) directly in a browser. The preview starts in **Settings → Speech**. Press **Esc** to see the sample dashboard. Model downloads and microphones are simulated. The preview uses separate browser storage. See the [development notes](docs/development.md) for preview options.
3. Keep changes focused. Retain accessible labels, keyboard navigation, compact spacing and theme variables. Keep OS operations in Rust and limit Tauri permissions to the intended window.
4. Run `cargo fmt --check --manifest-path src-tauri/Cargo.toml` and the locked build. With Node installed you can check changed scripts using `node --check ui/preview.js`. Include the checks you ran and any outstanding Windows testing in your pull request.

See [development notes](docs/development.md) for the source map, preference keys and window pitfalls. The shipped header under `vendor/sherpa-onnx` is used by default. Only override `SHERPA_ONNX_DIR` with a matching SDK.

## Preparing a portable release

- Keep the Cargo, Tauri and changelog versions aligned. Check the [notices](THIRD_PARTY_NOTICES.md) against the exact Windows dependency set and runtime. Use the same toolchain as the notice inventory or refresh it.
- Run `.\deploy.ps1 -Release` from the root using a private destination with the [matching DLLs](docs/speech.md). This command stops the matching app, including a copy reopened during compilation.
- With Python 3.11+ run `python package.py` from the root. It checks the deployed build and runtime hashes, packages only the approved files and writes a ZIP and SHA-256 file under the deployment folder’s `target/releases`. Python is optional for normal development.
- Inspect the archive and incoming Git changes for personal data. Before publication check extraction, startup, tray behavior and dictation with and without a model on a clean Windows x64 machine. Use sample data and never ship a settings export. Publish only after review.

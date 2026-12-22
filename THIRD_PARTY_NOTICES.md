# Omni third-party notices

The [MIT license](LICENSE) covers Omni’s original code. Included components retain their own terms.

| Component | Source and notices |
| --- | --- |
| Rust dependencies, including Tauri | [Windows x64 inventory and license texts](licenses/rust-dependencies.txt). Includes build dependencies. Follow each versioned crates.io download URL for the corresponding unmodified source, including MPL 2.0 components. |
| Rust standard library | [Rust 1.92.0](https://github.com/rust-lang/rust/tree/1.92.0/library). The portable ZIP includes the compiler distribution’s standard library notices. |
| Lucide Static 1.94.0, including Feather-derived icons | [Lucide](https://github.com/lucide-icons/lucide), [ISC and MIT notices](licenses/lucide.txt). |
| Microsoft WebView2 SDK loader 1.0.3800.47 | [SDK](https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.3800.47), [license](licenses/webview2-license.txt), [notice](licenses/webview2-notice.txt). The WebView2 Runtime is installed separately. |
| sherpa-onnx 2.0.4 | [Upstream archive](https://github.com/k2-fsa/sherpa-onnx/releases/tag/v2.0.4), [Apache 2.0](vendor/sherpa-onnx/LICENSE), [dependency notices](licenses/sherpa-dependencies.txt). The C header and CPU C API DLL are unmodified. Copyright © 2023 Xiaomi Corporation and other upstream contributors. |
| ONNX Runtime 1.28.2 | [Microsoft](https://github.com/microsoft/onnxruntime/tree/v1.28.2), [MIT license](licenses/onnxruntime.txt), [third-party notices](licenses/onnxruntime-third-party.txt). Both DLLs come from the same sherpa-onnx package. |

The optional sherpa-onnx INT8 conversions of NVIDIA Parakeet [V3](https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3) and [V2](https://huggingface.co/nvidia/parakeet-tdt-0.6b-v2) are downloaded separately. See [speech setup](docs/speech.md) for attribution and licensing.

The crate inventory uses the locked Windows MSVC dependency graph. Its license texts come from the crate packages, matching upstream revisions and standard license texts. Review these notices again whenever changing dependencies or toolchains.

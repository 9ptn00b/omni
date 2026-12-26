# Offline dictation on Windows x64

Dictation is optional. The portable ZIP includes the CPU runtime. The speech model is a separate download. Omni does not download either at startup.

## Choose a model in Omni

1. Open **Settings → Speech → Manage models**. Choose **Download** for Parakeet V3 (25 languages, 488 MB) or V2 (English, 482 MB). Allow 1.3 GB of free space during installation. If you have an extracted model already, use **Add local model** instead.
2. Follow the progress or choose **Cancel**. Omni downloads the current archive over HTTPS without requiring a preset size or checksum. It extracts only the model files and README. It installs into the adjacent `models` directory without replacing existing folders. Downloading leaves the current selection unchanged.
3. Choose the installed model from **Speech model**. Select a microphone and turn on **Enable dictation**. Changes save automatically. Hold Ctrl+Space to speak, then release to transcribe. Turn on **Keep microphone active** only if you prefer a continuously open microphone.

Reopening Speech or expanding Manage models refreshes the list. Omni looks for the four required files in each direct subfolder of `models` and in registered local folders. Only use trusted, compatible NeMo transducer INT8 exports. Matching filenames alone cannot guarantee compatibility.

Select another model before deleting one. **Delete** removes a standard catalog folder after confirmation. **Remove** forgets a linked folder without deleting its files. Use **Open models folder** for manually managed subfolders or folders containing additional files. If a download is interrupted by forcibly quitting Omni, a hidden-from-list `.omni-download-*` directory can remain. Quit Omni and inspect it before removing it.

## Manual installation

1. Download the [Parakeet TDT 0.6B v3 INT8 archive](https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8.tar.bz2) from the [sherpa-onnx project](https://k2-fsa.github.io/sherpa/onnx/pretrained_models/offline-transducer/nemo-transducer-models.html). Choose the INT8 export with three ONNX files. Allow about 640 MiB for the extracted model.
2. Extract the archive, including the inner TAR if your extractor presents two layers. Move the extracted directory beside the executable under `models` and rename it `parakeet-v3-int8`. Keep the model README and any `encoder.int8.weights` file next to the encoder. Older exports embed the weights in the ONNX file. The files should be directly inside that folder.
3. In **Settings → Speech**, select the model, choose a microphone and enable dictation. **Keep model loaded** reduces transcription latency. Turn off **Keep microphone active** for on-demand capture.
4. Focus an editable text field, hold **Ctrl+Space**, speak, then release. Esc cancels recording. Change the hotkey in Settings if another app uses it.

```text
omni.exe
runtime/
  sherpa-onnx-c-api.dll
  onnxruntime.dll
  onnxruntime_providers_shared.dll
models/parakeet-v3-int8/
  README.md
  tokens.txt
  encoder.int8.onnx
  encoder.int8.weights  (when included)
  decoder.int8.onnx
  joiner.int8.onnx
```

For a quick integrity check, compare `Get-FileHash -Algorithm SHA256 <archive>` with the upstream release digest. Use the digest for the matching file on the [current upstream release](https://github.com/k2-fsa/sherpa-onnx/releases/tag/asr-models), since the publisher can replace archives.

## Building from source or replacing missing DLLs

Download the [sherpa-onnx 2.0.4 Windows x64 shared MT Release no-TTS archive](https://github.com/k2-fsa/sherpa-onnx/releases/download/v2.0.4/sherpa-onnx-v2.0.4-win-x64-shared-MT-Release-no-tts.tar.bz2). Its SHA-256 is `156c0bc9d11c2e487988af145b1884e52b407930e4fbe5f0ff16fb65c7a639a8`. Extract only the three DLLs listed above from its `lib` directory into `runtime` beside the executable. Never mix versions or download individual DLLs from unofficial sites.

If the model fails to load, check the exact filenames, directory nesting and runtime version. Paths relative to the portable folder survive moving the app. Recording stops at 60 seconds. Changing foreground windows cancels capture. Elevated programs may reject inserted text.

The [V2 INT8 archive](https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-nemo-parakeet-tdt-0.6b-v2-int8.tar.bz2) uses the same layout under `models/parakeet-v2-int8`.

NVIDIA Parakeet TDT 0.6B [V3](https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3) and [V2](https://huggingface.co/nvidia/parakeet-tdt-0.6b-v2) weights are licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The sherpa-onnx project exported and quantized these models. Retain the upstream attribution and review the model terms before redistributing it. Omni includes no model weights.

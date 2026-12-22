fn main() {
    println!("cargo:rerun-if-env-changed=SHERPA_ONNX_DIR");
    let root = std::path::PathBuf::from(
        std::env::var_os("SHERPA_ONNX_DIR").unwrap_or_else(|| r"..\vendor\sherpa-onnx".into()),
    );
    let header = root.join(r"include\sherpa-onnx\c-api\c-api.h");
    println!("cargo:rerun-if-changed={}", header.display());
    println!("cargo:rerun-if-changed=src/sherpa.cpp");
    cc::Build::new()
        .cpp(true)
        .include(root.join("include"))
        .file("src/sherpa.cpp")
        .flag("/std:c++17")
        .flag("/EHsc")
        .compile("omni_sherpa");
    tauri_build::build()
}

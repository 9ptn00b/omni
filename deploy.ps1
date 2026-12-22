# Run from the repository root with a local deployment file. Never starts Omni.
[CmdletBinding()]
param([switch]$Release)
$ErrorActionPreference = 'Stop'
function Stop-OmniInstance([string]$Path) {
    Get-Process -Name omni -ErrorAction SilentlyContinue |
        Where-Object { $_.Path -eq $Path } |
        ForEach-Object { Stop-Process -Id $_.Id -ErrorAction Stop; $_.WaitForExit() }
}
Push-Location -LiteralPath $PSScriptRoot
$oldTarget = $env:CARGO_TARGET_DIR
$oldFlags = $env:CARGO_ENCODED_RUSTFLAGS
try {
    if (!(Test-Path -LiteralPath deploy.local.toml)) {
        throw 'Copy deploy.example.toml to deploy.local.toml and set your destination first.'
    }
    # Accept only the two-line example format. Never execute configuration text.
    $config = Get-Content -Raw -LiteralPath deploy.local.toml -Encoding UTF8
    if ($config -notmatch "^\s*\[deployment\]\s+directory\s*=\s*'([a-zA-Z]:[\\/][^'\r\n]+)'\s*$") {
        throw 'Expected an absolute drive path in single quotes. See deploy.example.toml.'
    }
    $deploy = [IO.Path]::GetFullPath($Matches[1]).TrimEnd('\')
    if ($deploy.Length -le 2) { throw 'Choose a dedicated folder.' }
    [IO.Directory]::CreateDirectory($deploy) | Out-Null
    $app = Join-Path $deploy 'omni.exe'
    $env:CARGO_TARGET_DIR = Join-Path $deploy 'target'
    $profileName = if ($Release) { 'release' } else { 'debug' }
    $built = Join-Path $env:CARGO_TARGET_DIR "$profileName\omni.exe"
    $buildArgs = @('build','--locked','--manifest-path','src-tauri/Cargo.toml')
    if ($Release) {
        $buildArgs += '--release'
        if ($oldFlags -or $env:RUSTFLAGS) { throw 'Use a shell without custom Rust flags for release builds.' }
        $cargoHome = if ($env:CARGO_HOME) { $env:CARGO_HOME } else { Join-Path $HOME '.cargo' }
        $env:CARGO_ENCODED_RUSTFLAGS = @(
            "--remap-path-prefix=$HOME=/home"
            "--remap-path-prefix=$cargoHome=/cargo"
            "--remap-path-prefix=$PSScriptRoot=/omni"
            "--remap-path-prefix=$env:CARGO_TARGET_DIR=/target"
            '-Clink-arg=/PDBALTPATH:%_PDB%'
        ) -join [char]31
    }
    Stop-OmniInstance $built
    Stop-OmniInstance $app
    cargo @buildArgs
    if ($LASTEXITCODE -ne 0) { throw 'Build failed. No deployment.' }
    # A user can reopen the tray app during a long compile.
    Stop-OmniInstance $app
    Copy-Item -LiteralPath $built -Destination $app -Force
    if ((Get-FileHash -LiteralPath $built).Hash -ne (Get-FileHash -LiteralPath $app).Hash) {
        throw 'Deployed executable differs from build output.'
    }
    Get-Item -LiteralPath $app
} finally {
    $env:CARGO_TARGET_DIR = $oldTarget
    $env:CARGO_ENCODED_RUSTFLAGS = $oldFlags
    Pop-Location
}

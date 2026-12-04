# One-time setup of the local sprite engine on Windows (NVIDIA GPU).
# Run from this folder in PowerShell:
#   powershell -ExecutionPolicy Bypass -File .\setup_windows.ps1            (installs to D:\SpriteEngine)
#   powershell -ExecutionPolicy Bypass -File .\setup_windows.ps1 -Root E:\SpriteEngine
# Safe to run again: it skips anything already there. Needs about 25 GB of disk.
param([string]$Root = 'D:\SpriteEngine')

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'   # Invoke-WebRequest is 10x faster without the progress bar
$Here = Split-Path -Parent $MyInvocation.MyCommand.Path

function Say($t) { Write-Host "`n== $t" -ForegroundColor Cyan }

New-Item -ItemType Directory -Force -Path $Root | Out-Null
$Comfy = Join-Path $Root 'ComfyUI_windows_portable'

# 1. ComfyUI portable (its own Python, CUDA build of PyTorch).
if (-not (Test-Path (Join-Path $Comfy 'ComfyUI\main.py'))) {
  Say 'Downloading ComfyUI portable (about 2 GB)'
  $sevenZip = @("$env:ProgramFiles\7-Zip\7z.exe", "${env:ProgramFiles(x86)}\7-Zip\7z.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
  if (-not $sevenZip) {
    Say 'Installing 7-Zip (to unpack ComfyUI)'
    winget install --id 7zip.7zip -e --accept-source-agreements --accept-package-agreements | Out-Null
    $sevenZip = "$env:ProgramFiles\7-Zip\7z.exe"
  }
  $arch = Join-Path $Root 'ComfyUI_windows_portable_nvidia.7z'
  Invoke-WebRequest 'https://github.com/Comfy-Org/ComfyUI/releases/latest/download/ComfyUI_windows_portable_nvidia.7z' -OutFile $arch
  & $sevenZip x $arch "-o$Root" -y | Out-Null
  Remove-Item $arch
}
$Py = Join-Path $Comfy 'python_embeded\python.exe'
$Nodes = Join-Path $Comfy 'ComfyUI\custom_nodes'
$Models = Join-Path $Comfy 'ComfyUI\models'

# 2. The GGUF loader node (smaller, quantised models = less VRAM).
if (-not (Test-Path (Join-Path $Nodes 'ComfyUI-GGUF'))) {
  Say 'Adding the GGUF loader node'
  $zip = Join-Path $Root 'gguf.zip'
  Invoke-WebRequest 'https://github.com/city96/ComfyUI-GGUF/archive/refs/heads/main.zip' -OutFile $zip
  Expand-Archive $zip -DestinationPath $Nodes -Force
  Rename-Item (Join-Path $Nodes 'ComfyUI-GGUF-main') 'ComfyUI-GGUF'
  Remove-Item $zip
}
Say 'Python packages for the GGUF node and the sheet maker'
& $Py -s -m pip install --quiet --disable-pip-version-check -r (Join-Path $Nodes 'ComfyUI-GGUF\requirements.txt') pillow numpy scipy imageio imageio-ffmpeg

# 3. Models (about 20 GB). Each is skipped if already downloaded.
$files = @(
  @('diffusion_models', 'https://huggingface.co/QuantStack/FLUX.1-Kontext-dev-GGUF/resolve/main/flux1-kontext-dev-Q4_K_M.gguf'),
  @('text_encoders',    'https://huggingface.co/comfyanonymous/flux_text_encoders/resolve/main/clip_l.safetensors'),
  @('text_encoders',    'https://huggingface.co/city96/t5-v1_1-xxl-encoder-gguf/resolve/main/t5-v1_1-xxl-encoder-Q5_K_M.gguf'),
  @('vae',              'https://huggingface.co/Comfy-Org/Lumina_Image_2.0_Repackaged/resolve/main/split_files/vae/ae.safetensors'),
  @('diffusion_models', 'https://huggingface.co/QuantStack/Wan2.2-TI2V-5B-GGUF/resolve/main/Wan2.2-TI2V-5B-Q5_K_M.gguf'),
  @('text_encoders',    'https://huggingface.co/city96/umt5-xxl-encoder-gguf/resolve/main/umt5-xxl-encoder-Q5_K_M.gguf'),
  @('vae',              'https://huggingface.co/Comfy-Org/Wan_2.2_ComfyUI_Repackaged/resolve/main/split_files/vae/wan2.2_vae.safetensors')
)
foreach ($f in $files) {
  $dir = Join-Path $Models $f[0]
  New-Item -ItemType Directory -Force -Path $dir | Out-Null
  $name = Split-Path $f[1] -Leaf
  $dest = Join-Path $dir $name
  if (Test-Path $dest) { Write-Host "have $name"; continue }
  Say "Downloading $name"
  # curl.exe ships with Windows 10/11; it resumes (-C -) if a big download breaks.
  curl.exe -L --fail --retry 5 -C - -o "$dest.part" $f[1]
  if ($LASTEXITCODE -ne 0) { throw "Download failed: $($f[1])" }
  Move-Item "$dest.part" $dest -Force
}

# 4. Launchers next to this script.
# --reserve-vram 4 keeps about 4 GB of the card free at all times (ComfyUI parks model parts in RAM
# instead of filling the GPU), so the PC stays usable while it works.
@"
@echo off
cd /d "$Comfy"
"$Py" -s ComfyUI\main.py --windows-standalone-build --reserve-vram 4 --disable-auto-launch
"@ | Set-Content -Encoding ASCII (Join-Path $Here 'start_comfyui.bat')

@"
@echo off
"$Py" -s "%~dp0engine.py" %*
"@ | Set-Content -Encoding ASCII (Join-Path $Here 'sprite.bat')

Say 'Done'
Write-Host "1. Double-click start_comfyui.bat and leave that window open."
Write-Host "2. In another window here:  .\sprite.bat all --image path\to\front.png --name baker"

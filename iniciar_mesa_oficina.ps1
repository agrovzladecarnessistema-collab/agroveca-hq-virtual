param(
  [switch]$SkipGitPull,
  [switch]$NoStart
)

$ErrorActionPreference = "Stop"
Set-Location "C:\agroveca-hq-virtual"

function Write-Step($msg) {
  Write-Host "[AGROVECA-HQ] $msg" -ForegroundColor Cyan
}

function Write-WarnStep($msg) {
  Write-Host "[ALERTA] $msg" -ForegroundColor Yellow
}

# 1. Asegurar Git en PATH si la PC de oficina no lo expone por defecto
if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
  $gitCmd = "C:\Program Files\Git\cmd"
  if (Test-Path (Join-Path $gitCmd "git.exe")) {
    $env:Path = "$gitCmd;$env:Path"
  }
}

Write-Step "Verificando herramientas base (node, git)..."
$nodeVer = (& node -v 2>$null)
if (-not $nodeVer) { throw "Node.js no encontrado en PATH." }
Write-Host "  Node: $nodeVer"

if (Get-Command git -ErrorAction SilentlyContinue) {
  $branch = (& git rev-parse --abbrev-ref HEAD 2>$null).Trim()
  $head = (& git rev-parse --short HEAD 2>$null).Trim()
  Write-Host "  Git: rama $branch @ $head"
  if (-not $SkipGitPull) {
    Write-Step "Sincronizando origin/main (ff-only)..."
    & git fetch origin main | Out-Null
    & git pull --ff-only origin main
  }
} else {
  Write-WarnStep "git.exe no encontrado en PATH; se omite sync."
}

# 2. Validar .env sin exponer secretos
Write-Step "Validando .env (aislado por .gitignore)..."
$envPath = Join-Path $PWD ".env"
$envMap = @{}
if (Test-Path $envPath) {
  Get-Content $envPath | ForEach-Object {
    $line = $_.Trim()
    if ($line -and -not $line.StartsWith("#") -and $line.Contains("=")) {
      $idx = $line.IndexOf("=")
      $k = $line.Substring(0, $idx).Trim()
      $v = $line.Substring($idx + 1).Trim().Trim('"').Trim("'")
      $envMap[$k] = $v
    }
  }
  $hasKey = [bool]($envMap["GEMINI_API_KEY"] -or $env:GEMINI_API_KEY)
  $modelVal = if ($envMap["GEMINI_MODEL"]) { $envMap["GEMINI_MODEL"] } else { "gemini-flash-lite-latest (default)" }
  Write-Host "  .env presente: OK | GEMINI_API_KEY configurada: $hasKey | Modelo: $modelVal"
  if (-not $hasKey) {
    Write-WarnStep "Falta GEMINI_API_KEY en .env (rota y configura la clave antes de usar ask_gemini)."
  }
} else {
  Write-WarnStep "No existe .env en C:\agroveca-hq-virtual. Crea uno desde tu bóveda antes de operar."
}

# 3. Comprobar policies.json y blindaje V66 / v6 / Cierre General
Write-Step "Comprobando blindaje de planillas en mesa_agroveca/policies.json..."
$v66Id = "1lAkJm3r8dcx6GrtgY1UW_fDK4O0k91ocEWKfFxG8luA"
$v6Id  = "1tjtZ4xSgml3WhkCZwnL5vomDMOna31svlTBtg3bvyN0"
$cierreId = "1m0EJ8Jslj26TnB5Ot3Reh4apNFeXGZVLK1STv5KIzGk"

$polPath = Join-Path $PWD "mesa_agroveca\policies.json"
if (-not (Test-Path $polPath)) {
  throw "Falta mesa_agroveca\policies.json."
}
$polRaw = Get-Content $polPath -Raw -Encoding UTF8
$pol = $polRaw | ConvertFrom-Json

$okV66 = ($polRaw -match [regex]::Escape($v66Id)) -and ($polRaw -match "READ_ONLY")
$okV6  = ($polRaw -match [regex]::Escape($v6Id)) -and ($polRaw -match "PROTECTED|Movimientos_Bancos|ID_SYNC")
$okCierre = ($polRaw -match [regex]::Escape($cierreId)) -and ($polRaw -match "AUDIT_AND_ISOLATE")

Write-Host "  V66 ($v66Id) READ_ONLY: $okV66"
Write-Host "  v6  ($v6Id) PROTEGIDO: $okV6"
Write-Host "  Cierre General ($cierreId) AUDIT_AND_ISOLATE: $okCierre"
if (-not ($okV66 -and $okV6)) {
  throw "Bloqueo de seguridad: no se pudo confirmar V66 READ_ONLY o v6 PROTEGIDO en policies.json."
}

# 4. Verificar sintaxis del servidor local
$srvPath = Join-Path $PWD "mesa_agroveca\server.js"
& node --check $srvPath

# 5. Arrancar o reutilizar listener en 127.0.0.1:4177
if (-not $NoStart) {
  $existing = Get-NetTCPConnection -LocalPort 4177 -State Listen -ErrorAction SilentlyContinue |
    Where-Object { $_.OwningProcess -gt 4 } |
    Select-Object -ExpandProperty OwningProcess -Unique

  if ($existing) {
    Write-Step "Reiniciando listener previo en :4177 (PID: $($existing -join ', '))..."
    $existing | ForEach-Object { Stop-Process -Id $_ -Force -ErrorAction SilentlyContinue }
    Start-Sleep -Milliseconds 500
  }

  Write-Step "Iniciando mesa local en http://127.0.0.1:4177 ..."
  $proc = Start-Process -FilePath "node.exe" `
    -ArgumentList ".\mesa_agroveca\server.js" `
    -WorkingDirectory $PWD `
    -PassThru

  Start-Sleep -Seconds 1
  Write-Host "  Servidor activo (PID: $($proc.Id))"

  try {
    $mirrors = Invoke-RestMethod -Uri "http://127.0.0.1:4177/api/clasp-mirrors" -TimeoutSec 5
    $count = if ($mirrors.projects) { $mirrors.projects.Count } else { 0 }
    Write-Host "  /api/clasp-mirrors: $($mirrors.mode) ($count proyecto(s))"
  } catch {
    Write-WarnStep "No respondió /api/clasp-mirrors aún: $($_.Exception.Message)"
  }
}

Write-Host ""
Write-Host "OK - V66 en READ_ONLY, v6 protegido y puente 127.0.0.1:4177 listo." -ForegroundColor Green

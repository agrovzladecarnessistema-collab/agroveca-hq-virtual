$ErrorActionPreference = "Stop"
$Root = "C:\agroveca-hq-virtual"
$ColaPath = Join-Path $Root "data\cola_santi.json"
$DevScript = Join-Path $Root "santi_dev.ps1"

if (-not (Test-Path $ColaPath)) { throw "No existe $ColaPath" }

$Cola = Get-Content $ColaPath -Raw -Encoding UTF8 | ConvertFrom-Json
$Pendiente = @($Cola.ordenes | Where-Object { $_.estado -eq "pendiente" }) | Select-Object -First 1

if (-not $Pendiente) {
    Write-Host "No hay ordenes pendientes en cola_santi.json" -ForegroundColor Yellow
    exit 0
}

Write-Host "Procesando $($Pendiente.id): $($Pendiente.objetivo)" -ForegroundColor Cyan
$Contexto = if ($Pendiente.archivo_contexto) { Join-Path $Root $Pendiente.archivo_contexto } else { "" }

if ($Contexto -and (Test-Path $Contexto)) {
    & $DevScript -Tarea $Pendiente.objetivo -ArchivoContexto $Contexto
} else {
    & $DevScript -Tarea $Pendiente.objetivo
}

$Pendiente.estado = "completada"
$Pendiente | Add-Member -NotePropertyName "procesado_en" -NotePropertyValue (Get-Date).ToString("o") -Force

$Cola | ConvertTo-Json -Depth 6 | Set-Content -Path $ColaPath -Encoding UTF8
Write-Host "Orden $($Pendiente.id) marcada como completada." -ForegroundColor Green

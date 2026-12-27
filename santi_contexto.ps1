$Root = "C:\agroveca-hq-virtual"
$DataDir = Join-Path $Root "data"
$StatusPath = Join-Path $DataDir "estado_conexion.json"
$OutPath = Join-Path $DataDir "contexto_santi.txt"

$Archivos = Get-ChildItem -Path $DataDir -Force | Select-Object Name, Length, LastWriteTime | Format-Table -AutoSize | Out-String
$Estado = if (Test-Path $StatusPath) { Get-Content $StatusPath -Raw -Encoding UTF8 } else { "No existe estado_conexion.json" }

$Snapshot = @"
=== SNAPSHOT LOCAL AGROVECO HQ VIRTUAL ($(Get-Date -Format "yyyy-MM-dd HH:mm:ss")) ===

[ARCHIVOS EN data/]
$Archivos

[CONTENIDO DE data/estado_conexion.json]
$Estado
"@

Set-Content -Path $OutPath -Value $Snapshot -Encoding UTF8
Write-Host "Snapshot generado en: $OutPath" -ForegroundColor Green
Get-Content $OutPath

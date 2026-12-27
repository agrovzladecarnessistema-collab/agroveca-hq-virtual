param(
  [switch]$Execute
)
$ErrorActionPreference = "Stop"
$Root = "C:\agroveca-hq-virtual"
$Pol = Get-Content "$Root\data\politica_agentes.json" -Raw -Encoding UTF8 | ConvertFrom-Json
$ColaPath = "$Root\data\cola_santi.json"
if (-not (Test-Path $ColaPath)) { throw "No existe data\cola_santi.json" }
$Cola = Get-Content $ColaPath -Raw -Encoding UTF8 | ConvertFrom-Json
$LogPath = "$Root\data\logs_santi.jsonl"

foreach ($ord in $Cola) {
  $ok = $Pol.acciones_permitidas -contains $ord.accion
  $estado = if (-not $ok) { "BLOQUEADA_POLITICA" }
            elseif ($ord.requiere_aprobacion -and -not $Execute) { "PENDIENTE_APROBACION" }
            elseif (-not $Execute) { "DRY_RUN_OK" }
            else { "EJECUTADA" }

  $entry = [PSCustomObject]@{
    ts = (Get-Date).ToString("o")
    id = $ord.id
    agente = $ord.agente
    motor = $ord.motor
    accion = $ord.accion
    estado = $estado
  }
  ($entry | ConvertTo-Json -Compress) | Add-Content -Path $LogPath -Encoding UTF8
  Write-Output "$($ord.id) -> $estado ($($ord.accion))"
}

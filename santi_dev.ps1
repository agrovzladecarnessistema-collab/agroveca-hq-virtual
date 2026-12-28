param(
    [Parameter(Mandatory=$true)]
    [string]$Tarea,
    [string]$ArchivoContexto = "",
    [string]$Model = "nvidia/nemotron-3-ultra-550b-a55b"
)

# --- LIMPIEZA DE CONTEXTO PARA EVITAR ECO DE JSON ---
if ($ArchivoContexto -and (Test-Path $ArchivoContexto) -and ($ArchivoContexto -like "*contexto_santi.txt")) {
    $RawCtx = Get-Content $ArchivoContexto -Raw -Encoding UTF8
    $RawCtx = $RawCtx -replace '"ultima_respuesta"\s*:\s*".*?",?\r?\n', ''
    $TempCtx = Join-Path $env:TEMP "santi_ctx_limpio.txt"
    Set-Content -Path $TempCtx -Value $RawCtx -Encoding UTF8
    $ArchivoContexto = $TempCtx
}
$ErrorActionPreference = "Stop"
$Root = "C:\agroveca-hq-virtual"
$EnvFile = Join-Path $Root ".env"
$StatusFile = Join-Path $Root "data\estado_conexion.json"
$OutDir = Join-Path $Root "data\planes_santi"

New-Item -ItemType Directory -Path $OutDir -Force | Out-Null

# Cargar API Key desde .env
$ApiKey = $env:OPENROUTER_API_KEY
if ([string]::IsNullOrWhiteSpace($ApiKey) -and (Test-Path $EnvFile)) {
    $KeyLine = Get-Content $EnvFile | Where-Object { $_ -match "^\s*OPENROUTER_API_KEY\s*=" } | Select-Object -First 1
    if ($KeyLine) { $ApiKey = ($KeyLine -split "=", 2)[1].Trim().Trim('"').Trim("'") }
}
if ([string]::IsNullOrWhiteSpace($ApiKey)) { throw "Falta OPENROUTER_API_KEY en .env" }

# Leer contexto real si se indica un archivo
$ContextoTexto = ""
if ($ArchivoContexto -and (Test-Path $ArchivoContexto)) {
    $ContextoTexto = Get-Content $ArchivoContexto -Raw -Encoding UTF8
    if ($ContextoTexto.Length -gt 12000) { $ContextoTexto = $ContextoTexto.Substring(0, 12000) + "`n... [truncado]" }
}

$SystemPrompt = @"
Eres Santi (AG-00), Ingeniero Principal y Agente Operativo de Agroveca HQ Virtual (Venezuela).
Reglas obligatorias:
1. Modo borrador y solo lectura por defecto: nunca propongas escrituras directas ni modificaciones destructivas sobre Control_y_Conciliacion_Clientes_Proveedores_v6, libros bancarios (Banesco, BDV) o fichas individuales de clientes/proveedores sin confirmación explícita.
2. Cero invenciones: si un dato, pestaña o columna no figura en el contexto provisto o en data/, responde exactamente "No consta en el contexto actual".
3. Proteccion estructural: preserva pestanas de registro historico, formulas, ID_SYNC y la identidad de Agroveca.
4. Cero secretos: nunca incluyas claves API, tokens ni credenciales en codigo o respuestas.
5. Formato de salida: Diagnostico -> Propuesta de codigo/plan -> Que verificar antes de aplicar.
"@

$UserPrompt = if ($ContextoTexto) {
    "TAREA:`n$Tarea`n`nCONTEXTO DEL ARCHIVO ($ArchivoContexto):`n$ContextoTexto"
} else {
    $Tarea
}

$Headers = @{
    "Authorization" = "Bearer $ApiKey"
    "Content-Type"  = "application/json"
    "HTTP-Referer"  = "https://extension-https-app.netlify.app/"
    "X-Title"       = "Agroveca HQ Virtual - Santi AG-00"
}

$Body = @{
    model       = $Model
    messages    = @(
        @{ role = "system"; content = $SystemPrompt },
        @{ role = "user";   content = $UserPrompt }
    )
    temperature = 0.15
    max_tokens  = 1800
} | ConvertTo-Json -Depth 5

$RawResponse = Invoke-WebRequest -Uri "https://openrouter.ai/api/v1/chat/completions" -Method Post -Headers $Headers -Body ([System.Text.Encoding]::UTF8.GetBytes($Body)) -UseBasicParsing
$JsonText = [System.Text.Encoding]::UTF8.GetString($RawResponse.RawContentStream.ToArray())
$Response = $JsonText | ConvertFrom-Json
$Texto = $Response.choices[0].message.content

# Guardar plan generado en data/planes_santi/
$Stamp = (Get-Date).ToString("yyyyMMdd_HHmmss")
$PlanFile = Join-Path $OutDir "plan_$Stamp.md"
Set-Content -Path $PlanFile -Value $Texto -Encoding UTF8

# Actualizar estado_conexion.json para el portal web (manteniendo esquema compatible)
$Estado = @{
    origen               = "santi_nemotron_openrouter"
    estado               = "conectado"
    timestamp_utc        = (Get-Date).ToUniversalTime().ToString("o")
    colab_conectado      = $true
    motor                = "Santi AG-00 (Nemotron 3 Ultra)"
    modelo               = $Model
    ultima_tarea         = $Tarea
    ultimo_plan_archivo  = "data/planes_santi/plan_$Stamp.md"
    ultima_respuesta     = $Texto
    ultima_actualizacion = (Get-Date).ToString("yyyy-MM-dd HH:mm:ss")
}
$Estado | ConvertTo-Json -Depth 4 | Set-Content -Path $StatusFile -Encoding UTF8

Write-Host "OK - Plan guardado en: $PlanFile" -ForegroundColor Green
Write-Host $Texto




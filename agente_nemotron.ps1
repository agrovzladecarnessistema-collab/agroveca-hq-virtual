param(
    [string]$Prompt = "Confirma estado operativo para Agroveca HQ Virtual en una frase breve.",
    [string]$Model = "nvidia/nemotron-3-ultra-550b-a55b"
)

$ErrorActionPreference = "Stop"
$Root = "C:\agroveca-hq-virtual"
$EnvFile = Join-Path $Root ".env"
$StatusFile = Join-Path $Root "data\estado_conexion.json"

$ApiKey = $env:OPENROUTER_API_KEY
if ([string]::IsNullOrWhiteSpace($ApiKey) -and (Test-Path $EnvFile)) {
    $KeyLine = Get-Content $EnvFile | Where-Object { $_ -match "^\s*OPENROUTER_API_KEY\s*=" } | Select-Object -First 1
    if ($KeyLine) {
        $ApiKey = ($KeyLine -split "=", 2)[1].Trim().Trim('"').Trim("'")
    }
}
if ([string]::IsNullOrWhiteSpace($ApiKey)) {
    throw "Falta OPENROUTER_API_KEY en el entorno o en .env"
}

$ApiKey = $ApiKey.Trim()
$Endpoint = "https://openrouter.ai/api/v1/chat/completions"

$Headers = @{
    "Authorization" = "Bearer $ApiKey"
    "Content-Type"  = "application/json"
    "HTTP-Referer"  = "https://extension-https-app.netlify.app/"
    "X-Title"       = "Agroveca HQ Virtual"
}

$Body = @{
    model       = $Model
    messages    = @(
        @{ role = "system"; content = "Eres Santi, asistente operativo de Agroveca HQ Virtual. Responde de forma concisa y ejecutiva en español." },
        @{ role = "user";   content = $Prompt }
    )
    temperature = 0.2
    max_tokens  = 300
} | ConvertTo-Json -Depth 5

$RawResponse = Invoke-WebRequest -Uri $Endpoint -Method Post -Headers $Headers -Body ([System.Text.Encoding]::UTF8.GetBytes($Body)) -UseBasicParsing
$JsonText = [System.Text.Encoding]::UTF8.GetString($RawResponse.RawContentStream.ToArray())
$Response = $JsonText | ConvertFrom-Json
$Texto = $Response.choices[0].message.content

$AhoraUtc = (Get-Date).ToUniversalTime().ToString("o")
$Estado = @{
    origen               = "powershell_openrouter"
    estado               = "conectado"
    timestamp_utc        = $AhoraUtc
    colab_conectado      = $true
    motor                = "Nemotron via OpenRouter (PowerShell)"
    modelo               = $Model
    ultima_respuesta     = $Texto
    ultima_actualizacion = (Get-Date).ToString("yyyy-MM-dd HH:mm:ss")
}
$Estado | ConvertTo-Json -Depth 4 | Set-Content -Path $StatusFile -Encoding UTF8

Write-Host "OK - Respuesta recibida:" -ForegroundColor Green
Write-Host $Texto



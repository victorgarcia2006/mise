# Compila Flutter Web apuntando a la API pública y arma la carpeta lista para `railway up`:
#   .\prepare.ps1 -ApiUrl https://mise-api-production.up.railway.app
# Resultado: apps/tablet/deploy/out/{Dockerfile,Caddyfile,web/}. La URL se compila dentro del JS (no es un secreto).
param([Parameter(Mandatory = $true)][string]$ApiUrl)
$ErrorActionPreference = 'Stop'
if ($ApiUrl -notmatch '^https://[^\s/]+$') { throw "ApiUrl debe ser https://dominio sin ruta ni diagonal final (recibí '$ApiUrl')." }
$tablet = Split-Path -Parent $PSScriptRoot
Push-Location $tablet
try {
  # Flutter escribe avisos (p. ej. "Wasm dry run findings") en stderr; PowerShell los vería como error. Solo cuenta el código de salida.
  $ErrorActionPreference = 'Continue'
  flutter build web --release --dart-define=API_URL=$ApiUrl 2>&1 | ForEach-Object { "$_" }
  if ($LASTEXITCODE -ne 0) { throw 'flutter build web falló' }
  $ErrorActionPreference = 'Stop'
} finally { Pop-Location }
$out = Join-Path $PSScriptRoot 'out'
if (Test-Path $out) { Remove-Item $out -Recurse -Force }
New-Item -ItemType Directory $out | Out-Null
Copy-Item (Join-Path $PSScriptRoot 'Dockerfile'), (Join-Path $PSScriptRoot 'Caddyfile') $out
Copy-Item (Join-Path $tablet 'build\web') (Join-Path $out 'web') -Recurse
"Listo: $out`nDespliega con:  cd `"$out`"; railway up --service tablet-web"

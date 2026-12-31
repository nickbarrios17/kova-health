# Pasa un entorno de las claves viejas de Supabase (anon, service_role) a las nuevas (publishable, secret).
# Corrélo vos en PowerShell desde la raíz del repo (docs/env.md → "Claves nuevas de Supabase"):
#   .\scripts\migrar-claves.ps1 prueba
#   .\scripts\migrar-claves.ps1 oficial
# Guarda las claves en GitHub y en Vercel con los mismos nombres de siempre. No imprime ninguna clave,
# no desactiva las viejas y se puede correr más de una vez.
param([Parameter(Mandatory = $true)][ValidateSet('prueba', 'oficial')][string]$Entorno)
$ErrorActionPreference = 'Stop'
$repo = 'nickbarrios17/kova-health'
$prueba = $Entorno -eq 'prueba'
$ref = if ($prueba) { 'nvegmmpovtytrmdhgvlh' } else { 'oxfucatgikqbwowtgkow' }

Write-Host "1/3 Leyendo las claves nuevas del proyecto $Entorno..."
gh auth status | Out-Null
$ErrorActionPreference = 'Continue' # npm escribe avisos en stderr: se mira el código de salida
$json = npx --yes supabase@3.8.0 projects api-keys --remote=$ref --reveal -o json 2>$null
if ($LASTEXITCODE -ne 0) { throw 'No pude leer las claves (¿corriste npx supabase login?).' }
$ErrorActionPreference = 'Stop'
$keys = $json | ConvertFrom-Json
$public = @($keys | Where-Object { $_.api_key -like 'sb_publishable_*' })
$secret = @($keys | Where-Object { $_.api_key -like 'sb_secret_*' })
if (-not $public.Count -or -not $secret.Count) {
  throw "Faltan las claves nuevas. Crealas en https://supabase.com/dashboard/project/$ref/settings/api-keys (pestaña 'Publishable and secret API keys') y volvé a correr esto."
}
$pub = (@($public | Where-Object { $_.name -eq 'default' }) + $public)[0].api_key
$sec = (@($secret | Where-Object { $_.name -eq 'default' }) + $secret)[0].api_key
if ($sec -match '[^A-Za-z0-9_\-]') { throw 'La clave secreta vino tapada. Avisale a Claude.' }

Write-Host '2/3 GitHub (compilaciones, copia de datos y aviso para que no se duerma)...'
$varName = if ($prueba) { 'STAGING_SUPABASE_ANON_KEY' } else { 'EXPO_PUBLIC_SUPABASE_ANON_KEY' }
$secName = if ($prueba) { 'STAGING_SUPABASE_SERVICE_ROLE_KEY' } else { 'SUPABASE_SERVICE_ROLE_KEY' }
gh variable set $varName --repo $repo --body $pub | Out-Null
if ($LASTEXITCODE -ne 0) { throw "No pude guardar la variable $varName." }
$sec | gh secret set $secName --repo $repo | Out-Null
if ($LASTEXITCODE -ne 0) { throw "No pude guardar el secreto $secName." }
Write-Host "  $varName y $secName listos"

Write-Host '3/3 Vercel (la web)...'
$ErrorActionPreference = 'Continue' # npm escribe avisos en stderr: se mira el código de salida
npx --yes vercel@latest link --yes --project kova-health --cwd apps/web 2>&1 | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'No pude vincular el proyecto de Vercel (¿entraste con npx vercel login?).' }
if ($prueba) {
  $pub | npx --yes vercel@latest env add NEXT_PUBLIC_SUPABASE_ANON_KEY --environment preview --git-branch develop --no-sensitive --force --yes --cwd apps/web 2>&1 | Out-Null
} else {
  $pub | npx --yes vercel@latest env add NEXT_PUBLIC_SUPABASE_ANON_KEY --environment production --no-sensitive --force --yes --cwd apps/web 2>&1 | Out-Null
}
if ($LASTEXITCODE -ne 0) { throw 'No pude guardar la clave en Vercel.' }
Write-Host '  NEXT_PUBLIC_SUPABASE_ANON_KEY lista'

$rama = if ($prueba) { 'develop' } else { 'master' }
Write-Host ''
Write-Host "Listo. Las claves nuevas entran en la app y en la web con la próxima publicación de la rama $rama."
Write-Host 'Las claves viejas siguen activas: no las desactives hasta terminar la lista de docs/env.md.'

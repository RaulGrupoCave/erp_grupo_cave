<#
  Ejecuta el respaldo de producción (PLAN.md, parte S8). Lo llama la tarea semanal de Windows;
  también se puede ejecutar a mano:

    powershell -ExecutionPolicy Bypass -File scripts\respaldos\ejecutar-respaldo.ps1 -Carpeta "D:\OneDrive\Respaldos CAVE ERP"

  Si el respaldo falla, muestra un aviso en pantalla. El detalle queda en <Carpeta>\registro.log
  y la salida completa de la última ejecución en <Carpeta>\ultima-ejecucion.log.
#>
param(
  [Parameter(Mandatory = $true)][string]$Carpeta
)

$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$salida = Join-Path $Carpeta 'ultima-ejecucion.log'

function Show-Aviso([string]$texto) {
  try {
    (New-Object -ComObject WScript.Shell).Popup($texto, 0, 'CAVE ERP - respaldo', 48) | Out-Null
  } catch { }
}

if (-not (Test-Path -LiteralPath $Carpeta -PathType Container)) {
  Show-Aviso "No se hizo el respaldo: la carpeta no existe o no está disponible.`n$Carpeta"
  exit 1
}

$pnpm = if (Get-Command pnpm -ErrorAction SilentlyContinue) { 'pnpm' } else { 'corepack' }
$pnpmArgs = if ($pnpm -eq 'corepack') { @('pnpm', 'backup', "--dir=$Carpeta") } else { @('backup', "--dir=$Carpeta") }

Push-Location $repo
try {
  # pnpm escribe en stderr; en Windows PowerShell 5.1 eso no debe detener el script.
  $ErrorActionPreference = 'Continue'
  & $pnpm @pnpmArgs 2>&1 | ForEach-Object { "$_" } | Out-File -FilePath $salida -Encoding utf8
  $codigo = $LASTEXITCODE
} finally {
  Pop-Location
}

if ($codigo -eq 2) {
  Show-Aviso "El respaldo se hizo, pero con avisos. Revise:`n$(Join-Path $Carpeta 'registro.log')"
} elseif ($codigo -ne 0) {
  Show-Aviso "El respaldo FALLÓ. Revise:`n$salida"
}
exit $codigo

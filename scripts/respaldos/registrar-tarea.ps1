<#
  Crea (o actualiza) la tarea semanal de Windows que respalda producción (PLAN.md, parte S8).
  Se ejecuta una sola vez, cuando exista la carpeta de respaldos:

    powershell -ExecutionPolicy Bypass -File scripts\respaldos\registrar-tarea.ps1 -Carpeta "D:\OneDrive\Respaldos CAVE ERP"

  Opcional: -Dia Domingo (lunes a domingo, en español) y -Hora 23:00.
  La tarea corre con el usuario actual mientras tenga la sesión iniciada; si el equipo estaba
  apagado a esa hora, corre en cuanto se encienda. Para quitarla:

    Unregister-ScheduledTask -TaskName 'CAVE ERP - respaldo semanal'
#>
param(
  [Parameter(Mandatory = $true)][string]$Carpeta,
  [string]$Dia = 'Domingo',
  [string]$Hora = '23:00'
)

$ErrorActionPreference = 'Stop'
$nombre = 'CAVE ERP - respaldo semanal'
$dias = @{
  'lunes' = 'Monday'; 'martes' = 'Tuesday'; 'miercoles' = 'Wednesday'; 'miércoles' = 'Wednesday'
  'jueves' = 'Thursday'; 'viernes' = 'Friday'; 'sabado' = 'Saturday'; 'sábado' = 'Saturday'; 'domingo' = 'Sunday'
}
$diaIngles = $dias[$Dia.ToLowerInvariant()]
if (-not $diaIngles) { throw "Día no válido: $Dia (use lunes a domingo)." }

if (-not (Test-Path -LiteralPath $Carpeta -PathType Container)) {
  throw "La carpeta no existe: $Carpeta. Créela primero."
}
$Carpeta = (Resolve-Path -LiteralPath $Carpeta).Path
$script = Join-Path $PSScriptRoot 'ejecutar-respaldo.ps1'

$accion = New-ScheduledTaskAction -Execute 'powershell.exe' `
  -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$script`" -Carpeta `"$Carpeta`""
$disparador = New-ScheduledTaskTrigger -Weekly -DaysOfWeek $diaIngles -At $Hora
$opciones = New-ScheduledTaskSettingsSet -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Hours 2) `
  -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
$usuario = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited

Register-ScheduledTask -TaskName $nombre -Action $accion -Trigger $disparador -Settings $opciones -Principal $usuario `
  -Description 'Respaldo semanal de la base y los archivos de CAVE ERP (Supabase). Ver docs/RESPALDOS.md.' -Force | Out-Null

Write-Host "Tarea '$nombre' registrada: cada $Dia a las $Hora, en $Carpeta."
Write-Host "Para probarla ahora: Start-ScheduledTask -TaskName '$nombre'"

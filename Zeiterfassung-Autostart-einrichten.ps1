# Richtet den Autostart der Zeiterfassung ein: Verknuepfung "Auftragsmanagement Zeiterfassung"
# im Autostart-Ordner des angemeldeten Windows-Benutzers, die Pendenzenliste-Hintergrund.vbs
# startet (lokaler Dienst + Taskleistensymbol, ohne Fenster).
#
#   Einrichten:  Rechtsklick -> "Mit PowerShell ausfuehren"
#                oder: powershell -ExecutionPolicy Bypass -File .\Zeiterfassung-Autostart-einrichten.ps1
#   Entfernen:   powershell -ExecutionPolicy Bypass -File .\Zeiterfassung-Autostart-einrichten.ps1 -Entfernen
#
# Keine Administratorrechte noetig, aendert nur den eigenen Autostart-Ordner.

param([switch]$Entfernen)

$ordner = Split-Path -Parent $MyInvocation.MyCommand.Path
$vbs = Join-Path $ordner 'Pendenzenliste-Hintergrund.vbs'
$autostart = [Environment]::GetFolderPath('Startup')
$verknuepfung = Join-Path $autostart 'Auftragsmanagement Zeiterfassung.lnk'

if ($Entfernen) {
  if (Test-Path $verknuepfung) {
    Remove-Item $verknuepfung
    Write-Host "Autostart entfernt: $verknuepfung"
  } else {
    Write-Host 'Kein Autostart eingerichtet.'
  }
  return
}

if (-not (Test-Path $vbs)) { throw "Nicht gefunden: $vbs" }

$shell = New-Object -ComObject WScript.Shell
$lnk = $shell.CreateShortcut($verknuepfung)
$lnk.TargetPath = Join-Path $env:WINDIR 'System32\wscript.exe'
$lnk.Arguments = '"' + $vbs + '"'
$lnk.WorkingDirectory = $ordner
$icon = Join-Path $ordner 'Pendenzenliste.ico'
if (Test-Path $icon) { $lnk.IconLocation = $icon }
$lnk.Description = 'Auftragsmanagement: lokaler Dienst und automatische Zeiterfassung'
$lnk.Save()

Write-Host "Autostart eingerichtet: $verknuepfung"
Write-Host 'Ab der naechsten Anmeldung startet die Zeiterfassung automatisch (Symbol in der Taskleiste).'
Write-Host 'Jetzt sofort starten: Doppelklick auf Pendenzenliste-Hintergrund.vbs'

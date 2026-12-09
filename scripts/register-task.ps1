# Legt die tägliche Aufgabe "OP Ankauf Update" in der Windows-Aufgabenplanung an (06:00 Uhr).
# Wenn der PC um 06:00 aus ist, läuft sie beim nächsten Start nach.
$script = Join-Path $PSScriptRoot 'update.ps1'
$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$script`""
$trigger = New-ScheduledTaskTrigger -Daily -At 06:00
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -RunOnlyIfNetworkAvailable -ExecutionTimeLimit (New-TimeSpan -Hours 2)
Register-ScheduledTask -TaskName 'OP Ankauf Update' -Action $action -Trigger $trigger -Settings $settings -Description 'Lädt täglich die Cardmarket-Preise und lädt die App-Daten auf GitHub hoch.' -Force

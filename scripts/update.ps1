# Tägliches Update: Preise + Katalog neu laden, neue Karten/Bilder ergänzen, auf GitHub hochladen.
# Läuft über die Windows-Aufgabenplanung (siehe scripts\register-task.ps1), ganz ohne Claude.
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
New-Item -ItemType Directory -Force logs | Out-Null
$log = "logs\update-$(Get-Date -Format yyyy-MM-dd).log"
Start-Transcript -Path $log -Append | Out-Null
try {
    # Kartenpool von Bandai: einmal pro Woche (montags) oder wenn er fehlt
    if (-not (Test-Path .cache\bandai-cards.json) -or (Get-Date).DayOfWeek -eq 'Monday') {
        node scripts/fetch-cards.mjs
        if ($LASTEXITCODE) { throw 'fetch-cards fehlgeschlagen' }
    }
    # Versionszuordnung von Limitless: Seiten älter als 7 Tage werden neu geladen (ca. 1 Std. pro Woche)
    node scripts/fetch-limitless.mjs
    if ($LASTEXITCODE) { throw 'fetch-limitless fehlgeschlagen' }
    node scripts/build-data.mjs
    if ($LASTEXITCODE) { throw 'build-data fehlgeschlagen' }
    node scripts/fetch-images.mjs
    if ($LASTEXITCODE) { throw 'fetch-images fehlgeschlagen' }
    # Bildabgleich Bandai <-> Limitless (Bild und Preis aus derselben Version), dann Daten neu bauen
    node scripts/match-images.mjs
    if ($LASTEXITCODE) { throw 'match-images fehlgeschlagen' }
    node scripts/build-data.mjs
    if ($LASTEXITCODE) { throw 'build-data (2) fehlgeschlagen' }

    git add app
    git diff --cached --quiet
    if ($LASTEXITCODE) {
        git commit -m "Preise $(Get-Date -Format dd.MM.yyyy)"
        git push
        if ($LASTEXITCODE) { throw 'git push fehlgeschlagen' }
        Write-Output 'Hochgeladen.'
    } else {
        Write-Output 'Keine Änderungen.'
    }
} catch {
    Write-Output "FEHLER: $_"
    exit 1
} finally {
    Stop-Transcript | Out-Null
}

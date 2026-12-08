<#
.SYNOPSIS
  Enregistre une tâche planifiée Windows qui exécute la sauvegarde PostgreSQL chaque jour, pour
  qu'elle ne dépende plus d'une exécution manuelle (voir docs/deploiement-et-sauvegardes.md).

.DESCRIPTION
  Crée (ou remplace si déjà présente) une tâche planifiée nommée "Busticket-Backup-PostgreSQL" qui
  exécute run-backup-and-log.ps1 (lequel appelle backup.ps1 et journalise le résultat) chaque jour à
  l'heure donnée. DATABASE_URL doit être disponible au compte qui exécute la tâche — définir une
  variable d'environnement SYSTÈME (pas seulement de session), par exemple :
    [Environment]::SetEnvironmentVariable("DATABASE_URL", "postgresql://...", "Machine")
  Ce script ne stocke aucun secret dans la définition de la tâche planifiée elle-même.

  Sur un serveur Linux, l'équivalent est une entrée cron appelant le même wrapper via PowerShell
  (pwsh) si disponible, ou un script shell réécrivant la même logique de journalisation ; ce fichier
  ne couvre que Windows, cohérent avec backup.ps1/restore-test.ps1 déjà écrits en PowerShell.

.PARAMETER At
  Heure quotidienne d'exécution (HH:mm), par défaut 03:00 (faible charge attendue).

.EXAMPLE
  # À exécuter une fois, en administrateur, sur le serveur de production :
  ./scripts/schedule-backup.ps1 -At "03:00"
#>
param(
  [string]$At = "03:00"
)

$ErrorActionPreference = "Stop"

$taskName = "Busticket-Backup-PostgreSQL"
$wrapperScript = Join-Path $PSScriptRoot "run-backup-and-log.ps1"

if (-not (Test-Path $wrapperScript)) {
  Write-Error "run-backup-and-log.ps1 introuvable à côté de ce script : $wrapperScript"
  exit 1
}

$action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$wrapperScript`""
$trigger = New-ScheduledTaskTrigger -Daily -At $At
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -DontStopOnIdleEnd

Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null

Write-Host "Tâche planifiée '$taskName' enregistrée : exécution quotidienne à $At."
Write-Host "Vérifier régulièrement backend/backups/backup-tache-planifiee.log : aucune alerte automatique n'est envoyée en cas d'échec (voir aussi l'étape d'observabilité de l'audit)."

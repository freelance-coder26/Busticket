<#
.SYNOPSIS
  Exécute backup.ps1 et journalise horodatage, sortie et code de sortie dans un fichier, pour que la
  tâche planifiée (voir schedule-backup.ps1) laisse une trace exploitable sans alerting externe.

.DESCRIPTION
  Le Planificateur de tâches Windows n'affiche pas la sortie standard d'une tâche dans une console :
  sans ce wrapper, un échec de sauvegarde (pg_dump absent, base injoignable, disque plein) ne
  laisserait aucune trace consultable facilement. Ce script redirige toute la sortie de backup.ps1
  (succès ET échec) vers -LogFile, avec un horodatage par exécution, et répercute son code de sortie
  afin que l'historique du Planificateur de tâches reflète aussi l'échec/succès réel.

.PARAMETER LogFile
  Fichier auquel chaque exécution ajoute sa sortie. Par défaut backend/backups/backup-tache-planifiee.log
  (même dossier que les sauvegardes elles-mêmes, déjà exclu de git).

.PARAMETER MaxLogSizeMo
  Taille au-delà de laquelle $LogFile est tronqué (en ne gardant que les dernières lignes) avant
  d'ajouter la sortie de cette exécution, pour qu'il ne grossisse pas indéfiniment en l'absence de
  rotation externe. Par défaut 5 Mo.

.EXAMPLE
  ./scripts/run-backup-and-log.ps1
#>
param(
  [string]$LogFile = (Join-Path $PSScriptRoot "..\backups\backup-tache-planifiee.log"),
  [int]$MaxLogSizeMo = 5
)

$ErrorActionPreference = "Continue"

$logDir = Split-Path -Parent $LogFile
if (-not (Test-Path $logDir)) {
  New-Item -ItemType Directory -Path $logDir -Force | Out-Null
}

if ((Test-Path $LogFile) -and (((Get-Item $LogFile).Length / 1MB) -gt $MaxLogSizeMo)) {
  $conserve = Get-Content -Path $LogFile -Tail 2000
  Set-Content -Path $LogFile -Value $conserve -Encoding utf8
}

$backupScript = Join-Path $PSScriptRoot "backup.ps1"
$horodatage = Get-Date -Format "yyyy-MM-dd HH:mm:ss"

Add-Content -Path $LogFile -Value "`n=== $horodatage ==="

# backup.ps1 fixe $ErrorActionPreference="Stop" et utilise Write-Error avant d'y échouer : combinés,
# cela lève une exception qui remonterait ici sans jamais exécuter la suite (code de sortie, log) si
# elle n'était pas interceptée. Le try/catch garantit que ce wrapper journalise et sorte avec un code
# non nul dans tous les cas, y compris une erreur inattendue (pg_dump absent, base injoignable...).
$code = 1
try {
  & $backupScript *>&1 | Add-Content -Path $LogFile
  $code = $LASTEXITCODE
} catch {
  Add-Content -Path $LogFile -Value "Erreur : $($_.Exception.Message)"
  $code = 1
}
Add-Content -Path $LogFile -Value "Code de sortie : $code"

exit $code

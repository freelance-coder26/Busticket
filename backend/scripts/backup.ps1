<#
.SYNOPSIS
  Sauvegarde PostgreSQL complète (format custom pg_dump), selon la procédure décrite dans
  docs/deploiement-et-sauvegardes.md. À planifier (tâche planifiée Windows, cron, ou job CI schedulé) :
  ce script ne fait rien tourner lui-même en arrière-plan, il exécute une sauvegarde unique.

.DESCRIPTION
  Lit DATABASE_URL depuis l'environnement (jamais en argument, pour ne pas finir dans l'historique du
  terminal ni dans les journaux du planificateur), produit un fichier horodaté dans -OutDir, puis
  vérifie le code de sortie de pg_dump ET la taille du fichier avant de considérer la sauvegarde réussie
  (un pg_dump qui s'interrompt tôt peut parfois sortir en code 0 avec un fichier tronqué).

.PARAMETER OutDir
  Dossier de destination des fichiers .dump (créé s'il n'existe pas). Par défaut backend/backups,
  déjà exclu de git (voir .gitignore) : ce dossier est un espace de travail local, pas le stockage
  chiffré hors serveur vers lequel le fichier doit ensuite être transféré (voir la documentation).

.PARAMETER RetentionDays
  Après une sauvegarde réussie, supprime les .dump locaux (dans -OutDir) plus anciens que ce nombre
  de jours : sans purge, ce dossier grossit indéfiniment puisqu'il n'est qu'un espace de travail local
  censé déjà avoir été transféré vers un stockage chiffré distinct (voir la documentation). 0 désactive
  la purge. Par défaut 30 jours, pour laisser largement le temps au transfert manuel de se faire.

.EXAMPLE
  $env:DATABASE_URL = "postgresql://user:password@localhost:5432/busticket"
  ./scripts/backup.ps1
#>
param(
  [string]$OutDir = (Join-Path $PSScriptRoot "..\backups"),
  [int]$RetentionDays = 30
)

$ErrorActionPreference = "Stop"

if (-not $env:DATABASE_URL) {
  Write-Error "DATABASE_URL doit être défini dans l'environnement avant d'appeler ce script."
  exit 1
}

if (-not (Get-Command pg_dump -ErrorAction SilentlyContinue)) {
  Write-Error "pg_dump est introuvable dans le PATH (installer les client tools PostgreSQL)."
  exit 1
}

if (-not (Test-Path $OutDir)) {
  New-Item -ItemType Directory -Path $OutDir -Force | Out-Null
}

$stamp = Get-Date -Format "yyyyMMdd-HHmmss"
$outFile = Join-Path $OutDir "busticket-$stamp.dump"

Write-Host "Sauvegarde en cours vers $outFile ..."
& pg_dump --format=custom --no-owner --file $outFile --dbname $env:DATABASE_URL
$exitCode = $LASTEXITCODE

if ($exitCode -ne 0) {
  Write-Error "pg_dump a échoué (code $exitCode)."
  exit $exitCode
}

if (-not (Test-Path $outFile)) {
  Write-Error "pg_dump a réussi mais le fichier attendu n'existe pas : $outFile"
  exit 1
}

$size = (Get-Item $outFile).Length
if ($size -le 0) {
  Write-Error "Le fichier de sauvegarde est vide ($outFile) : à traiter comme un échec, pas comme une sauvegarde valide."
  exit 1
}

Write-Host "Sauvegarde réussie : $outFile ($([math]::Round($size / 1MB, 2)) Mo)."
Write-Host "Rappel : transférer ce fichier vers un stockage chiffré distinct avant de le considérer en sécurité (voir docs/deploiement-et-sauvegardes.md). Ne jamais inclure .env dans la même archive."

if ($RetentionDays -gt 0) {
  $seuil = (Get-Date).AddDays(-$RetentionDays)
  $anciens = Get-ChildItem -Path $OutDir -Filter "busticket-*.dump" | Where-Object { $_.LastWriteTime -lt $seuil }
  foreach ($fichier in $anciens) {
    Write-Host "Purge de la sauvegarde locale expirée : $($fichier.Name) (plus ancienne que $RetentionDays jours)."
    Remove-Item -Path $fichier.FullName -Force
  }
}

exit 0

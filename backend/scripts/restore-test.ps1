<#
.SYNOPSIS
  Restaure un fichier de sauvegarde pg_dump dans une base de TEST dédiée et vérifie que la restauration
  est exploitable, selon la procédure décrite dans docs/deploiement-et-sauvegardes.md. Une sauvegarde
  jamais testée en restauration n'est qu'une intention : ce script est ce qui manquait pour qu'elle le
  soit réellement, à exécuter périodiquement (voir la fréquence que l'équipe retient dans la doc).

.DESCRIPTION
  Refuse de s'exécuter si RESTORE_DATABASE_URL n'est pas défini, ou s'il est identique à DATABASE_URL
  (pour ne jamais restaurer par erreur sur une base de production/développement en cours d'usage).
  Crée la base cible si besoin (ignorant silencieusement l'erreur si elle existe déjà), restaure le
  dump, puis vérifie que les migrations sont appliquées et que quelques tables métier (Transporteur,
  Vente, Annulation, JournalAudit) sont lisibles. Affiche un résumé (date, durée, comptages) à reporter
  dans le journal de sauvegarde de l'équipe.

.PARAMETER DumpFile
  Chemin du fichier .dump à restaurer (produit par scripts/backup.ps1).

.EXAMPLE
  $env:RESTORE_DATABASE_URL = "postgresql://user:password@localhost:5432/busticket_restore"
  ./scripts/restore-test.ps1 -DumpFile ./backups/busticket-20261205-120000.dump
#>
param(
  [Parameter(Mandatory = $true)][string]$DumpFile
)

$ErrorActionPreference = "Stop"
$start = Get-Date

if (-not $env:RESTORE_DATABASE_URL) {
  Write-Error "RESTORE_DATABASE_URL doit être défini (base de TEST dédiée, jamais la production)."
  exit 1
}
if ($env:DATABASE_URL -and $env:RESTORE_DATABASE_URL -eq $env:DATABASE_URL) {
  Write-Error "RESTORE_DATABASE_URL est identique à DATABASE_URL : restauration refusée pour ne jamais écraser une base déjà en usage."
  exit 1
}
if (-not (Test-Path $DumpFile)) {
  Write-Error "Fichier de sauvegarde introuvable : $DumpFile"
  exit 1
}
foreach ($tool in @("pg_restore", "psql")) {
  if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) {
    Write-Error "$tool est introuvable dans le PATH (installer les client tools PostgreSQL)."
    exit 1
  }
}

$restoreUri = [System.Uri]$env:RESTORE_DATABASE_URL
$dbName = $restoreUri.AbsolutePath.TrimStart("/")
$maintenanceUrl = $env:RESTORE_DATABASE_URL.Replace($restoreUri.AbsolutePath, "/postgres")

Write-Host "Création de la base de test '$dbName' si elle n'existe pas déjà..."
# \" (pas le `" de PowerShell) : l'argument traverse PowerShell pour atteindre un exécutable natif
# (convention argv Win32), qui a besoin du guillemet échappé sous cette forme précise pour le voir
# littéralement plutôt que de le voir disparaître avant d'atteindre psql.
# Le message « la base existe déjà » est attendu et sans conséquence (ON_ERROR_STOP=0) : on relâche
# $ErrorActionPreference juste pour cet appel, car en PowerShell 5.1 un simple texte sur stderr d'un
# exécutable natif devient une erreur PowerShell terminante dès que Stop est actif, même à code 0.
$previousErrorPreference = $ErrorActionPreference
$ErrorActionPreference = "Continue"
& psql $maintenanceUrl -v ON_ERROR_STOP=0 -c "CREATE DATABASE \`"$dbName\`";" 2>&1 | Out-Null
$ErrorActionPreference = $previousErrorPreference

Write-Host "Restauration de $DumpFile vers $dbName ..."
& pg_restore --no-owner --clean --if-exists --dbname $env:RESTORE_DATABASE_URL $DumpFile
$restoreExit = $LASTEXITCODE
if ($restoreExit -ne 0) {
  Write-Error "pg_restore a échoué (code $restoreExit)."
  exit $restoreExit
}

function Get-Count($table) {
  $result = & psql $env:RESTORE_DATABASE_URL -t -A -c "SELECT COUNT(*) FROM \`"$table\`";"
  if ($LASTEXITCODE -ne 0) { throw "Impossible de lire la table $table après restauration." }
  return [int]($result.Trim())
}

$migrationsCount = & psql $env:RESTORE_DATABASE_URL -t -A -c "SELECT COUNT(*) FROM \`"_prisma_migrations\`" WHERE finished_at IS NOT NULL;"
if ($LASTEXITCODE -ne 0) { Write-Error "La table _prisma_migrations est illisible : les migrations ne semblent pas appliquées dans ce dump."; exit 1 }

$counts = [ordered]@{
  Transporteur = Get-Count "Transporteur"
  Vente        = Get-Count "Vente"
  Annulation   = Get-Count "Annulation"
  JournalAudit = Get-Count "JournalAudit"
}

$duration = (Get-Date) - $start
Write-Host ""
Write-Host "=== Résumé du test de restauration ==="
Write-Host "Date                 : $($start.ToString('yyyy-MM-dd HH:mm:ss'))"
Write-Host "Durée                : $([math]::Round($duration.TotalSeconds, 1)) s"
Write-Host "Migrations appliquées: $($migrationsCount.Trim())"
foreach ($key in $counts.Keys) { Write-Host "$($key.PadRight(21)): $($counts[$key])" }
Write-Host ""
Write-Host "Restauration exploitable. Noter ce résumé dans le journal de sauvegarde de l'équipe, puis supprimer la base de test selon la procédure retenue (ex. : psql ... -c `"DROP DATABASE \`"$dbName\`";`")."
exit 0

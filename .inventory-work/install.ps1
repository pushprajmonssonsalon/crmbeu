$ErrorActionPreference = 'Stop'
$inventorySource = 'D:\Work\crmbeu\.inventory-work\backend'
$inventoryDestination = 'D:\Work\saloncartappbackend'
$inventoryManifest = Get-Content -LiteralPath 'D:\Work\crmbeu\.inventory-work\manifest.json' -Raw | ConvertFrom-Json
$inventoryAllowed = @('controllers/inventory.js','controllers/salonInventoryBulk.js','routes/inventory.js','utils/inventoryImport.js','utils/salonInventoryListing.js','models/parlor.js','tests/salonInventoryBulk.test.cjs','tests/salonInventoryPermissions.test.cjs','tests/salonInventoryListing.test.cjs')
foreach ($inventoryEntry in $inventoryManifest) {
    if ($inventoryAllowed -notcontains $inventoryEntry.relative) { throw 'Unexpected inventory target' }
    $inventoryTarget = [IO.Path]::GetFullPath((Join-Path $inventoryDestination $inventoryEntry.relative))
    if (-not $inventoryTarget.StartsWith($inventoryDestination + '\', [StringComparison]::OrdinalIgnoreCase)) { throw 'Inventory target escaped backend directory' }
    $inventoryStaged = Join-Path $inventorySource $inventoryEntry.relative
    if ((Get-FileHash -LiteralPath $inventoryStaged -Algorithm SHA256).Hash -ne $inventoryEntry.stagedHash) { throw "Staged file changed: $($inventoryEntry.relative)" }
    if ($inventoryEntry.originalHash) {
        if (-not (Test-Path -LiteralPath $inventoryTarget)) { throw "Backend file disappeared: $($inventoryEntry.relative)" }
        if ((Get-FileHash -LiteralPath $inventoryTarget -Algorithm SHA256).Hash -ne $inventoryEntry.originalHash) { throw "Backend file changed since review: $($inventoryEntry.relative)" }
    } elseif (Test-Path -LiteralPath $inventoryTarget) { throw "New backend file already exists: $($inventoryEntry.relative)" }
}
$inventoryBackup = 'D:\Work\crmbeu\.inventory-work\backup'
foreach ($inventoryEntry in $inventoryManifest) {
    $inventoryTarget = Join-Path $inventoryDestination $inventoryEntry.relative
    if (Test-Path -LiteralPath $inventoryTarget) {
        $inventoryBackupFile = Join-Path $inventoryBackup $inventoryEntry.relative
        New-Item -ItemType Directory -Force -Path (Split-Path -Parent $inventoryBackupFile) | Out-Null
        if (-not (Test-Path -LiteralPath $inventoryBackupFile)) { Copy-Item -LiteralPath $inventoryTarget -Destination $inventoryBackupFile }
    }
    Copy-Item -LiteralPath (Join-Path $inventorySource $inventoryEntry.relative) -Destination $inventoryTarget
}
Write-Output 'Installed reviewed inventory backend files. No database data was changed.'

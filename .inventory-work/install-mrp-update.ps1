$ErrorActionPreference = 'Stop'
& 'D:\Work\crmbeu\.inventory-work\install.ps1'
$mrpSampleDownloads = Join-Path $env:USERPROFILE 'Downloads'
$mrpSampleRegistry = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders'
$mrpSampleKnownFolder = (Get-ItemProperty -LiteralPath $mrpSampleRegistry -Name '{374DE290-123F-4565-9164-39C4925E467B}' -ErrorAction SilentlyContinue).'{374DE290-123F-4565-9164-39C4925E467B}'
if ($mrpSampleKnownFolder) { $mrpSampleDownloads = [Environment]::ExpandEnvironmentVariables($mrpSampleKnownFolder) }
if (-not (Test-Path -LiteralPath $mrpSampleDownloads -PathType Container)) { throw 'Downloads folder was not found' }
$mrpSampleTarget = Join-Path $mrpSampleDownloads 'inventory_test_sample_mrp.xlsx'
if (Test-Path -LiteralPath $mrpSampleTarget) { $mrpSampleTarget = Join-Path $mrpSampleDownloads ('inventory_test_sample_mrp_' + (Get-Date -Format 'yyyyMMdd_HHmmss') + '.xlsx') }
Copy-Item -LiteralPath 'D:\Work\crmbeu\.inventory-work\inventory_test_sample_mrp.xlsx' -Destination $mrpSampleTarget
Write-Output $mrpSampleTarget

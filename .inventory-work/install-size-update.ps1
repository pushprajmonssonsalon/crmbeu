$ErrorActionPreference = 'Stop'
& 'D:\Work\crmbeu\.inventory-work\install.ps1'
$sizeSampleDownloads = Join-Path $env:USERPROFILE 'Downloads'
$sizeSampleRegistry = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders'
$sizeSampleKnownFolder = (Get-ItemProperty -LiteralPath $sizeSampleRegistry -Name '{374DE290-123F-4565-9164-39C4925E467B}' -ErrorAction SilentlyContinue).'{374DE290-123F-4565-9164-39C4925E467B}'
if ($sizeSampleKnownFolder) { $sizeSampleDownloads = [Environment]::ExpandEnvironmentVariables($sizeSampleKnownFolder) }
if (-not (Test-Path -LiteralPath $sizeSampleDownloads -PathType Container)) { throw 'Downloads folder was not found' }
$sizeSampleTarget = Join-Path $sizeSampleDownloads 'inventory_test_sample_with_size.xlsx'
if (Test-Path -LiteralPath $sizeSampleTarget) { $sizeSampleTarget = Join-Path $sizeSampleDownloads ('inventory_test_sample_with_size_' + (Get-Date -Format 'yyyyMMdd_HHmmss') + '.xlsx') }
Copy-Item -LiteralPath 'D:\Work\crmbeu\.inventory-work\inventory_test_sample_with_size.xlsx' -Destination $sizeSampleTarget
Write-Output $sizeSampleTarget

$ErrorActionPreference = 'Stop'
$realSampleDownloads = Join-Path $env:USERPROFILE 'Downloads'
$realSampleRegistry = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders'
$realSampleKnownFolder = (Get-ItemProperty -LiteralPath $realSampleRegistry -Name '{374DE290-123F-4565-9164-39C4925E467B}' -ErrorAction SilentlyContinue).'{374DE290-123F-4565-9164-39C4925E467B}'
if ($realSampleKnownFolder) { $realSampleDownloads = [Environment]::ExpandEnvironmentVariables($realSampleKnownFolder) }
if (-not (Test-Path -LiteralPath $realSampleDownloads -PathType Container)) { throw 'Downloads folder was not found' }
$realSampleTarget = Join-Path $realSampleDownloads 'inventory_real_catalogue_sample.xlsx'
if (Test-Path -LiteralPath $realSampleTarget) { $realSampleTarget = Join-Path $realSampleDownloads ('inventory_real_catalogue_sample_' + (Get-Date -Format 'yyyyMMdd_HHmmss') + '.xlsx') }
Copy-Item -LiteralPath 'D:\Work\crmbeu\.inventory-work\inventory_real_catalogue_sample.xlsx' -Destination $realSampleTarget
Write-Output $realSampleTarget

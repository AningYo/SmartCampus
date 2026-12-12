param(
    [int]$Port = 4268,
    [switch]$NoBrowser,
    [switch]$NoCredentials
)
$ErrorActionPreference = 'Stop'
$env:PSModulePath = Join-Path $PSHOME 'Modules'
$OutputEncoding = [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
Set-Location -LiteralPath $root
try {
    $python = Join-Path $root 'runtime\python\python.exe'
    & $python -B -m backend.local_demo_launcher --check-dependencies
    if ($LASTEXITCODE -ne 0) { throw 'Extract the complete ZIP before starting.' }
    $launchArgs = @('-B', (Join-Path $PSScriptRoot 'launch_submission.py'), '--port', [string]$Port)
    if ($NoBrowser) { $launchArgs += '--no-browser' }
    if ($NoCredentials) { $launchArgs += '--no-credentials' }
    & $python @launchArgs
    exit $LASTEXITCODE
} catch {
    Write-Host ('START FAILED: ' + $_.Exception.Message) -ForegroundColor Red
    exit 1
}

param(
    [string]$DataDir = '',
    [int]$Port = 4268,
    [switch]$NoBrowser,
    [switch]$NoCredentials
)
$ErrorActionPreference = 'Stop'
$OutputEncoding = [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
$projectRoot = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $projectRoot
$env:PYTHONUTF8 = '1'
$venvPython = Join-Path $projectRoot '.venv\Scripts\python.exe'
try {
    if (-not (Test-Path -LiteralPath $venvPython)) {
        $pythonCommand = $null
        $pythonPrefix = @()
        foreach ($candidate in @('py', 'python', 'python3')) {
            $discovered = Get-Command $candidate -ErrorAction SilentlyContinue
            if (-not $discovered) { continue }
            $candidateArgs = @()
            if ($candidate -eq 'py') { $candidateArgs += '-3.12' }
            try {
                & $discovered.Source @candidateArgs -c 'import sys; sys.exit(0 if sys.version_info[:2] == (3,12) else 12)' 2>$null
                if ($LASTEXITCODE -eq 0) { $pythonCommand = $discovered.Source; $pythonPrefix = $candidateArgs; break }
            } catch { continue }
        }
        if (-not $pythonCommand) {
            throw 'Python 3.12 is required. Install it from python.org with the Python launcher, then double-click Start-SmartCampus.cmd again.'
        }
        Write-Host '[1/3] Creating this project''s Python 3.12 environment...'
        & $pythonCommand @pythonPrefix -m venv (Join-Path $projectRoot '.venv')
        if ($LASTEXITCODE -ne 0) { throw 'Could not create the project virtual environment. Check Python 3.12 and folder write permissions.' }
    }
    & $venvPython -c 'import sys; sys.exit(0 if sys.version_info[:2] == (3,12) else 12)'
    if ($LASTEXITCODE -ne 0) { throw 'The existing .venv is not Python 3.12. Preserve it and select a clean checkout with Python 3.12; no environment was deleted.' }
    Write-Host '[2/3] Checking locked dependencies...'
    & $venvPython -m backend.local_demo_launcher --check-dependencies
    if ($LASTEXITCODE -ne 0) {
        Write-Host 'Installing locked packages into this project only. The first run needs Internet access.'
        & $venvPython -m pip install --disable-pip-version-check -r (Join-Path $projectRoot 'backend\requirements.txt')
        if ($LASTEXITCODE -ne 0) { throw 'Dependency installation failed. Check the network and the pip error above, then run again. Existing demo data is preserved.' }
        & $venvPython -m backend.local_demo_launcher --check-dependencies
        if ($LASTEXITCODE -ne 0) { throw 'The installed package versions do not match backend/requirements.txt.' }
    }
    Write-Host '[3/3] Starting the local API demo...'
    $launchArgs = @('-m', 'backend.local_demo_launcher', '--port', [string]$Port)
    if ($DataDir) { $launchArgs += @('--data-dir', $DataDir) }
    if ($NoBrowser) { $launchArgs += '--no-browser' }
    if ($NoCredentials) { $launchArgs += '--no-credentials' }
    & $venvPython @launchArgs
    exit $LASTEXITCODE
} catch {
    Write-Host ('START FAILED: ' + $_.Exception.Message) -ForegroundColor Red
    Write-Host 'No unrelated process, database, account or configuration was removed.'
    exit 1
}

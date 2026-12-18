$ErrorActionPreference = 'Stop'
Set-Location "$PSScriptRoot\.."
node --version
py -3.12 -m venv .venv
if ($LASTEXITCODE) { throw 'Python 3.12 is required.' }
.venv\Scripts\python.exe -m pip install --no-cache-dir -r backend\requirements.txt
if ($LASTEXITCODE) { throw 'Python package installation failed.' }
npm.cmd ci --prefix frontend --no-audit --no-fund
if ($LASTEXITCODE) { throw 'Frontend installation failed.' }

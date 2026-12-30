param([Parameter(Mandatory)][string]$Bin)
$ErrorActionPreference = "Stop"
$local = Join-Path $PSScriptRoot ".local-pg"
$data = Join-Path $local "data"
$urlFile = Join-Path $local "database-url"
New-Item -ItemType Directory -Force $local | Out-Null
function Invoke-PostgresTool([string]$Tool, [string[]]$Arguments) {
    & (Join-Path $Bin "$Tool.exe") @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Tool failed" }
}
$runtimeRole = "pilotdaily_identity"
if (!(Test-Path $urlFile)) {
    $password = [guid]::NewGuid().ToString("N") + [guid]::NewGuid().ToString("N")
    [IO.File]::WriteAllText($urlFile, "postgresql+psycopg://${runtimeRole}:${password}@127.0.0.1:55432/pilotdaily_identity")
}
$runtimePassword = ([uri]([IO.File]::ReadAllText($urlFile))).UserInfo.Split(":")[1]
$adminFile = Join-Path $local "admin-password"
if (!(Test-Path $adminFile)) { [IO.File]::WriteAllText($adminFile,[guid]::NewGuid().ToString("N")) }
if (!(Test-Path (Join-Path $data "PG_VERSION"))) {
    Invoke-PostgresTool "initdb" @("-D",$data,"-U","postgres","--encoding=UTF8","--auth=scram-sha-256","--pwfile=$adminFile")
}
if (!(Test-Path (Join-Path $data "postmaster.pid"))) {
    Start-Process -WindowStyle Hidden -FilePath (Join-Path $Bin "postgres.exe") -ArgumentList @("-D",("`"" + $data + "`""),"-h","127.0.0.1","-p","55432") -RedirectStandardError (Join-Path $local "postgres.log")
}
Push-Location $PSScriptRoot
try {
    & .\.venv\Scripts\python.exe bootstrap_local.py
    if ($LASTEXITCODE -ne 0) { throw "Database setup failed" }
    & .\.venv\Scripts\python.exe -m alembic upgrade head
    if ($LASTEXITCODE -ne 0) { throw "Migration failed" }
} finally { Pop-Location }

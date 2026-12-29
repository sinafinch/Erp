# Pulls new commits from GitHub and applies them on this Windows server.
# Runs: git pull -> npm install (if package files changed) -> db:migrate -> build -> restart server.
# Log file: <repo>\.data\logs\auto-update.log
param(
    [string]$RepoPath = "",
    [string]$Branch = "main",
    [int]$Port = 3000,
    [switch]$NoRestart,
    [string]$RestartCommand = ""
)

$ErrorActionPreference = "Continue"

if (-not $RepoPath) {
    $RepoPath = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
}

$logDir = Join-Path $RepoPath ".data\logs"
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$logFile = Join-Path $logDir "auto-update.log"

function Write-Log([string]$Message) {
    $line = "{0} {1}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $Message
    Add-Content -Path $logFile -Value $line -Encoding UTF8
    Write-Host $line
}

function Assert-Exit([string]$Label, [int]$Code) {
    if ($Code -ne 0) {
        throw "$Label failed with exit code $Code"
    }
}

$mutex = New-Object System.Threading.Mutex($false, "Global\ChapKhaneErpAutoUpdate")
if (-not $mutex.WaitOne(0)) {
    Write-Log "Another update is already running. Skip."
    exit 0
}

try {
    if (-not (Test-Path (Join-Path $RepoPath ".git"))) {
        throw "Not a git repository: $RepoPath"
    }

    Set-Location $RepoPath
    Write-Log "Check origin/$Branch in $RepoPath"

    git fetch origin $Branch
    Assert-Exit "git fetch" $LASTEXITCODE

    $local = (git rev-parse HEAD).Trim()
    $remote = (git rev-parse "origin/$Branch").Trim()
    Assert-Exit "git rev-parse" $LASTEXITCODE

    if ($local -eq $remote) {
        Write-Log "Already up to date ($local)."
        exit 0
    }

    $dirty = @(git status --porcelain --untracked-files=no)
    if ($dirty.Count -gt 0) {
        Write-Log "Tracked local changes found. Pull skipped. Commit or stash these files:"
        foreach ($item in $dirty) {
            Write-Log ("  " + $item)
        }
        exit 1
    }

    $shortLocal = $local.Substring(0, 7)
    $shortRemote = $remote.Substring(0, 7)
    Write-Log "Update $shortLocal -> $shortRemote"

    git pull --ff-only origin $Branch
    Assert-Exit "git pull" $LASTEXITCODE

    $changed = @(git diff --name-only $local $remote)
    Assert-Exit "git diff" $LASTEXITCODE
    $needInstall = $false
    foreach ($file in $changed) {
        if ($file -eq "package.json" -or $file -eq "package-lock.json") {
            $needInstall = $true
        }
    }

    if ($needInstall) {
        Write-Log "Package files changed. Run npm install..."
        npm install --no-audit --no-fund
        Assert-Exit "npm install" $LASTEXITCODE
    }

    Write-Log "Run database migrations..."
    npm run db:migrate
    Assert-Exit "db:migrate" $LASTEXITCODE

    Write-Log "Build application..."
    npm run build
    Assert-Exit "build" $LASTEXITCODE

    if ($NoRestart) {
        Write-Log "Restart skipped (-NoRestart)."
    }
    elseif ($RestartCommand) {
        Write-Log "Run restart command..."
        cmd.exe /c $RestartCommand
        Assert-Exit "restart command" $LASTEXITCODE
    }
    else {
        Write-Log "Restart server on port $Port..."
        $pids = @(Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue |
            Select-Object -ExpandProperty OwningProcess -Unique)
        foreach ($procId in $pids) {
            if ($procId -and $procId -ne $PID) {
                Write-Log "Stop process $procId"
                Stop-Process -Id $procId -Force -ErrorAction SilentlyContinue
            }
        }
        Start-Sleep -Seconds 2

        $serverLog = Join-Path $logDir "server.log"
        $cmd = "/c npm run start >> `"$serverLog`" 2>&1"
        Start-Process -FilePath "cmd.exe" -ArgumentList $cmd -WorkingDirectory $RepoPath -WindowStyle Hidden
        Start-Sleep -Seconds 5

        $listening = @(Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue)
        if ($listening.Count -gt 0) {
            Write-Log "Server started on port $Port."
        }
        else {
            Write-Log "WARNING: port $Port is not listening after restart. See $serverLog"
        }
    }

    Write-Log "Update finished."
    exit 0
}
catch {
    Write-Log ("ERROR: " + $_.Exception.Message)
    exit 1
}
finally {
    $mutex.ReleaseMutex()
    $mutex.Dispose()
}

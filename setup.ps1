#Requires -Version 5.1
<#
.SYNOPSIS
    Automated TradingView MCP setup for Claude Code on Windows.
    Run this script once from PowerShell (as your normal user, NOT as Administrator).

    Usage:
        Right-click the file → "Run with PowerShell"
        OR from a PowerShell window:
            Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
            .\setup.ps1
#>

$ErrorActionPreference = "Stop"

function Write-Step([string]$msg) { Write-Host "`n==> $msg" -ForegroundColor Cyan }
function Write-OK([string]$msg)   { Write-Host "    [OK] $msg" -ForegroundColor Green }
function Write-WARN([string]$msg) { Write-Host "    [WARN] $msg" -ForegroundColor Yellow }
function Write-FAIL([string]$msg) { Write-Host "    [FAIL] $msg" -ForegroundColor Red }

# ──────────────────────────────────────────────────────────────────────────────
# STEP 1 — Check dependencies
# ──────────────────────────────────────────────────────────────────────────────
Write-Step "STEP 1 — Checking dependencies"

$needNode   = -not (Get-Command node  -ErrorAction SilentlyContinue)
$needGit    = -not (Get-Command git   -ErrorAction SilentlyContinue)
$hasWinget  =  (Get-Command winget -ErrorAction SilentlyContinue) -ne $null

if (Get-Command node  -ErrorAction SilentlyContinue) { Write-OK  "node  $(node --version)" } else { Write-WARN "node  NOT FOUND — will install" }
if (Get-Command npm   -ErrorAction SilentlyContinue) { Write-OK  "npm   $(npm --version)"  } else { Write-WARN "npm   NOT FOUND" }
if (Get-Command git   -ErrorAction SilentlyContinue) { Write-OK  "git   $(git --version)"  } else { Write-WARN "git   NOT FOUND — will install" }
if ($hasWinget)                                       { Write-OK  "winget $(winget --version)" } else { Write-WARN "winget NOT FOUND — install App Installer from the Microsoft Store first" }

# Detect Chrome
$chromePaths = @(
    "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
    "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
    "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe"
)
$chromePath = $chromePaths | Where-Object { Test-Path $_ } | Select-Object -First 1
if ($chromePath) { Write-OK "chrome found at $chromePath" } else { Write-WARN "Chrome NOT FOUND — will install" }

# ──────────────────────────────────────────────────────────────────────────────
# STEP 2 — Install missing tools via winget
# ──────────────────────────────────────────────────────────────────────────────
Write-Step "STEP 2 — Installing missing tools"

if (-not $hasWinget) {
    Write-FAIL "winget is required but not found."
    Write-Host "  Install 'App Installer' from the Microsoft Store, then re-run this script." -ForegroundColor Yellow
    exit 1
}

if (-not $chromePath) {
    Write-Host "    Installing Google Chrome..." -ForegroundColor Yellow
    winget install --id Google.Chrome --accept-package-agreements --accept-source-agreements --silent -e
    $chromePath = $chromePaths | Where-Object { Test-Path $_ } | Select-Object -First 1
    if ($chromePath) { Write-OK "Chrome installed at $chromePath" } else { Write-WARN "Chrome install may need a new terminal — check manually" }
}

if ($needNode) {
    Write-Host "    Installing Node.js LTS..." -ForegroundColor Yellow
    winget install --id OpenJS.NodeJS.LTS --accept-package-agreements --accept-source-agreements --silent -e
    # Refresh PATH in current session
    $env:PATH = [System.Environment]::GetEnvironmentVariable("PATH", "Machine") + ";" +
                [System.Environment]::GetEnvironmentVariable("PATH", "User")
    if (Get-Command node -ErrorAction SilentlyContinue) { Write-OK "node $(node --version)" }
    else { Write-WARN "Node installed — open a new PowerShell window and re-run if next steps fail" }
}

if ($needGit) {
    Write-Host "    Installing Git..." -ForegroundColor Yellow
    winget install --id Git.Git --accept-package-agreements --accept-source-agreements --silent -e
    $env:PATH = [System.Environment]::GetEnvironmentVariable("PATH", "Machine") + ";" +
                [System.Environment]::GetEnvironmentVariable("PATH", "User")
    if (Get-Command git -ErrorAction SilentlyContinue) { Write-OK "git $(git --version)" }
    else { Write-WARN "Git installed — open a new PowerShell window and re-run if next steps fail" }
}

# ──────────────────────────────────────────────────────────────────────────────
# STEP 3 — Clone MCP-Tradingview and install dependencies
# ──────────────────────────────────────────────────────────────────────────────
Write-Step "STEP 3 — Cloning MCP-Tradingview"

$repoUrl    = "https://github.com/santiaristii97-droid/mcp-tradingview.git"
$repoTarget = "$env:USERPROFILE\Desktop\MCP-Tradingview"

if (Test-Path "$repoTarget\.git") {
    Write-OK "Repo already exists at $repoTarget — pulling latest"
    Push-Location $repoTarget
    try { git pull } finally { Pop-Location }
} else {
    Write-Host "    Cloning into $repoTarget ..." -ForegroundColor Yellow
    git clone $repoUrl $repoTarget
    Write-OK "Cloned successfully"
}

Write-Host "    Running npm install..." -ForegroundColor Yellow
Push-Location $repoTarget
try {
    npm install
    Write-OK "npm install completed"
} finally {
    Pop-Location
}

# ──────────────────────────────────────────────────────────────────────────────
# STEP 3b — Create start-mcp.bat (starts the HTTP MCP server + ngrok)
# ──────────────────────────────────────────────────────────────────────────────
Write-Step "STEP 3b — Creating start-mcp.bat"

$startBatPath = "$env:USERPROFILE\Desktop\start-mcp.bat"
$startBatContent = @"
@echo off
echo Starting TradingView MCP server...
cd /d "$repoTarget"
start "MCP Server" cmd /k "node src\server.js"
echo.
echo MCP server started on http://localhost:3000
echo.
echo If you have ngrok installed, run:
echo   ngrok http 3000
echo Then update your Claude Code MCP URL to the ngrok HTTPS address + /tradingview/mcp
pause
"@
Set-Content -Path $startBatPath -Value $startBatContent -Encoding ASCII
Write-OK "Created $startBatPath"

# ──────────────────────────────────────────────────────────────────────────────
# STEP 4 — Create launch-tv.bat
# ──────────────────────────────────────────────────────────────────────────────
Write-Step "STEP 4 — Creating launch-tv.bat"

if (-not $chromePath) {
    # Last-chance search after potential install
    $chromePath = $chromePaths | Where-Object { Test-Path $_ } | Select-Object -First 1
}
if (-not $chromePath) {
    Write-FAIL "Chrome executable not found. Install Chrome and re-run."
    exit 1
}

$batPath    = "$env:USERPROFILE\Desktop\launch-tv.bat"
$profileDir = "$env:USERPROFILE\tv-cdp-profile"

$batContent = @"
@echo off
set CHROME="$chromePath"
set PROFILE=$profileDir
start "" %CHROME% --remote-debugging-port=9222 --user-data-dir="%PROFILE%" --no-first-run --no-default-browser-check "https://www.tradingview.com/chart/"
"@

Set-Content -Path $batPath -Value $batContent -Encoding ASCII
Write-OK "Created $batPath (Chrome: $chromePath)"

# ──────────────────────────────────────────────────────────────────────────────
# STEP 5 — Register MCP server in %USERPROFILE%\.mcp.json
# ──────────────────────────────────────────────────────────────────────────────
Write-Step "STEP 5 — Updating ~/.mcp.json"

$mcpJsonPath  = "$env:USERPROFILE\.mcp.json"
$serverJsPath = "$repoTarget\src\server-stdio.js" -replace "\\", "\\"   # double-backslash for JSON

# Load or initialise the JSON object
if (Test-Path $mcpJsonPath) {
    $raw = Get-Content $mcpJsonPath -Raw
    try {
        $mcpObj = $raw | ConvertFrom-Json
    } catch {
        Write-WARN ".mcp.json exists but is not valid JSON — backing up and creating fresh"
        Copy-Item $mcpJsonPath "$mcpJsonPath.bak"
        $mcpObj = [PSCustomObject]@{ mcpServers = [PSCustomObject]@{} }
    }
} else {
    $mcpObj = [PSCustomObject]@{ mcpServers = [PSCustomObject]@{} }
}

# Ensure mcpServers key exists
if (-not ($mcpObj.PSObject.Properties.Name -contains "mcpServers")) {
    $mcpObj | Add-Member -NotePropertyName "mcpServers" -NotePropertyValue ([PSCustomObject]@{})
}

# Build the tradingview entry (stdio — for Claude Code desktop/CLI)
$tvEntry = [PSCustomObject]@{
    command = "node"
    args    = @(($repoTarget + "\src\server-stdio.js"))
}

# Add/overwrite the tradingview key
if ($mcpObj.mcpServers.PSObject.Properties.Name -contains "tradingview") {
    $mcpObj.mcpServers.tradingview = $tvEntry
    Write-OK "Updated existing 'tradingview' entry in .mcp.json"
} else {
    $mcpObj.mcpServers | Add-Member -NotePropertyName "tradingview" -NotePropertyValue $tvEntry
    Write-OK "Added 'tradingview' entry to .mcp.json"
}

$mcpObj | ConvertTo-Json -Depth 10 | Set-Content -Path $mcpJsonPath -Encoding UTF8
Write-OK "Saved $mcpJsonPath"

# ──────────────────────────────────────────────────────────────────────────────
# DONE
# ──────────────────────────────────────────────────────────────────────────────
Write-Host ""
Write-Host "============================================================" -ForegroundColor Green
Write-Host "  Setup complete!  Follow these manual steps to finish:" -ForegroundColor Green
Write-Host "============================================================" -ForegroundColor Green
Write-Host ""
Write-Host "  1. Double-click 'launch-tv.bat' to open Chrome with CDP." -ForegroundColor White
Write-Host "  2. Log in to TradingView and open any chart." -ForegroundColor White
Write-Host "  3. Double-click 'start-mcp.bat' to start the MCP server." -ForegroundColor White
Write-Host ""
Write-Host "  For Claude Code WEB (via ngrok):" -ForegroundColor Cyan
Write-Host "    4. Run:  ngrok http 3000" -ForegroundColor White
Write-Host "    5. Copy the HTTPS URL (e.g. https://xxxx.ngrok-free.app)" -ForegroundColor White
Write-Host "    6. Set MCP server URL to: https://xxxx.ngrok-free.app/tradingview/mcp" -ForegroundColor White
Write-Host ""
Write-Host "  For Claude Code DESKTOP/CLI (stdio, already configured):" -ForegroundColor Cyan
Write-Host "    4. Quit and reopen Claude Code." -ForegroundColor White
Write-Host ""
Write-Host "  Verify with:  tv_health_check  (expect cdp_connected: true)" -ForegroundColor Green
Write-Host ""
Write-Host "  Files created / updated:" -ForegroundColor DarkGray
Write-Host "    $batPath" -ForegroundColor DarkGray
Write-Host "    $startBatPath" -ForegroundColor DarkGray
Write-Host "    $mcpJsonPath" -ForegroundColor DarkGray
Write-Host "    $repoTarget" -ForegroundColor DarkGray
Write-Host ""

# LZH-hub 0.0.2 Windows One-Click Installer (PowerShell 5.1, pure ASCII, no BOM)
$ErrorActionPreference = "Stop"

function Find-NodeExe {
  $cmd = Get-Command node -ErrorAction SilentlyContinue
  if ($cmd -and $cmd.Source) { return $cmd.Source }
  $candidates = @(
    "C:\Program Files\nodejs\node.exe",
    "$env:LOCALAPPDATA\Programs\nodejs\node.exe",
    "$env:ProgramFiles\nodejs\node.exe"
  )
  foreach ($c in $candidates) {
    if ($c -and (Test-Path -LiteralPath $c)) { return $c }
  }
  return $null
}

$nodeExe = Find-NodeExe
if (-not $nodeExe) {
  Write-Error "Node.js >= 22 not found. Please install Node.js 22+ and retry."
  exit 1
}

$verCheck = & $nodeExe -e "process.exit(parseInt(process.versions.node,10)>=22?0:1)"
if ($LASTEXITCODE -ne 0) {
  $ver = & $nodeExe -v
  Write-Error "Node.js >= 22 required, found $ver"
  exit 1
}

$installer = Join-Path $PSScriptRoot "scripts\installer.mjs"
& $nodeExe $installer --action install @args
exit $LASTEXITCODE

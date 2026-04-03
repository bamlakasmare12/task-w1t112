param(
  [switch]$WithPlaywright
)

$ErrorActionPreference = "Stop"

$RootDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$AppDir = Join-Path $RootDir "pure_frontend"
$PwImage = "mcr.microsoft.com/playwright:v1.54.2-noble"
$NodeImage = "node:20-bookworm"
$ScratchImage = "alpine:3.20"

function Cleanup {
  docker compose -f (Join-Path $RootDir "docker-compose.yml") down | Out-Null
}

try {
  if (-not (Test-Path $AppDir)) {
    throw "pure_frontend directory not found at: $AppDir"
  }

  Write-Host "[1/3] Running Docker-only test pipeline"
  $testCmd = "npm ci && npm run test:unit"
  $testImage = $NodeImage
  if ($WithPlaywright) {
    $testCmd += " && npx vitest run tests/integration && npm run test:e2e"
    $testImage = $PwImage
  }

  docker run --rm --init `
    -v "${AppDir}:/work" `
    -v "wogc_node_modules_cache:/work/node_modules" `
    -w /work `
    $testImage `
    sh -lc $testCmd

  Write-Host "[2/3] Cleaning generated workspace artifacts"
  docker run --rm `
    -v "${AppDir}:/work" `
    -w /work `
    $ScratchImage `
    sh -lc "rm -rf dist test-results playwright/.cache tsconfig.tsbuildinfo .cache || true"

  Write-Host "[3/3] Validating Docker runtime"
  docker compose -f (Join-Path $RootDir "docker-compose.yml") up --build -d

  $timeoutSeconds = 90
  $elapsed = 0
  while ($elapsed -lt $timeoutSeconds) {
    try {
      $response = Invoke-WebRequest -Uri "http://localhost:8080/" -UseBasicParsing -TimeoutSec 3
      if ($response.StatusCode -ge 200 -and $response.StatusCode -lt 400) {
        Write-Host "All checks passed. App is healthy at http://localhost:8080/."
        exit 0
      }
    } catch {
      Start-Sleep -Seconds 3
      $elapsed += 3
      continue
    }
    Start-Sleep -Seconds 3
    $elapsed += 3
  }

  Write-Host "Docker health check failed after ${timeoutSeconds}s."
  docker compose -f (Join-Path $RootDir "docker-compose.yml") logs --no-color
  exit 1
}
finally {
  Cleanup
}

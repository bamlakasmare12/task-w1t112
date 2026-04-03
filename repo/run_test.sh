#!/usr/bin/env sh
set -eu

ROOT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
APP_DIR="$ROOT_DIR/pure_frontend"
PW_IMAGE="mcr.microsoft.com/playwright:v1.54.2-noble"
NODE_IMAGE="node:20-bookworm"
SCRATCH_IMAGE="alpine:3.20"
WITH_PLAYWRIGHT=0

for arg in "$@"; do
  case "$arg" in
    --with-playwright|--e2e)
      WITH_PLAYWRIGHT=1
      ;;
    *)
      echo "Unknown argument: $arg"
      echo "Usage: ./run_test.sh [--with-playwright]"
      exit 1
      ;;
  esac
done

cleanup() {
  docker compose -f "$ROOT_DIR/docker-compose.yml" down >/dev/null 2>&1 || true
}

clean_workspace_artifacts() {
  docker run --rm \
    -v "$APP_DIR:/work" \
    -w /work \
    "$SCRATCH_IMAGE" \
    sh -lc "rm -rf dist test-results playwright/.cache tsconfig.tsbuildinfo .cache || true"
}

trap cleanup EXIT

if ! command -v docker >/dev/null 2>&1; then
  echo "Docker is required but not found in PATH."
  exit 1
fi

if ! command -v curl >/dev/null 2>&1; then
  echo "curl is required but not found in PATH."
  exit 1
fi

if [ ! -d "$APP_DIR" ]; then
  echo "pure_frontend directory not found at: $APP_DIR"
  exit 1
fi

echo "[1/3] Running Docker-only test pipeline"
TEST_CMD="npm ci && npm run test:unit"
TEST_IMAGE="$NODE_IMAGE"
if [ "$WITH_PLAYWRIGHT" -eq 1 ]; then
  TEST_CMD="$TEST_CMD && npx vitest run tests/integration && npm run test:e2e"
  TEST_IMAGE="$PW_IMAGE"
fi

docker run --rm --init \
  -v "$APP_DIR:/work" \
  -v wogc_node_modules_cache:/work/node_modules \
  -w /work \
  "$TEST_IMAGE" \
  sh -lc "$TEST_CMD"

echo "[2/3] Cleaning generated workspace artifacts"
clean_workspace_artifacts

echo "[3/3] Validating Docker runtime"
docker compose -f "$ROOT_DIR/docker-compose.yml" up --build -d

timeout_seconds=90
elapsed=0
while [ "$elapsed" -lt "$timeout_seconds" ]; do
  if curl -s -f "http://localhost:8080/" >/dev/null 2>&1; then
    echo "All checks passed. App is healthy at http://localhost:8080/."
    exit 0
  fi
  sleep 3
  elapsed=$((elapsed + 3))
done

echo "Docker health check failed after ${timeout_seconds}s."
docker compose -f "$ROOT_DIR/docker-compose.yml" logs --no-color || true
exit 1

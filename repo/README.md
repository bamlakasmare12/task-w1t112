# WOGC Frontend Repo

This repository hosts the WOGC frontend application in `pure_frontend/` and root-level project orchestration files.

## Repository Layout

- `pure_frontend/`: React + TypeScript app source, tests, and Docker image assets.
- `docker-compose.yml`: root-level compose stack for local container runtime.
- `run_test.sh`: root-level verification script (build + tests + container smoke check).

## Prerequisites

- Node.js `>=20`
- npm `>=10`
- Docker + Docker Compose

## Local Development

From `pure_frontend/`:

```bash
npm install
npm run dev
```

App URL: `http://localhost:8080`

## Test Commands

From `pure_frontend/`:

```bash
npm run build
npm run test:unit
npx vitest run tests/integration
npm run test:e2e
```

Current E2E suite discovers 18 tests, with 2 intentionally skipped cases.

## Container Runtime

From repository root:

```bash
docker compose up --build -d
docker compose logs -f wogc-frontend
docker compose down
```

Container URL: `http://localhost:8080`

## One-Command Verification

From repository root:

```bash
./run_test.sh
```

Include Playwright + integration suite:

```bash
./run_test.sh --with-playwright
```

On Windows PowerShell:

```powershell
.\run_test.ps1
```

Include Playwright + integration suite:

```powershell
.\run_test.ps1 -WithPlaywright
```

`run_test.sh` / `run_test.ps1` are Docker-only:

- default: runs unit tests only (`npm ci && npm run test:unit`)
- default path uses `node:20-bookworm` (does not pull Playwright image)
- optional: add Playwright path with `--with-playwright` / `-WithPlaywright` to also run integration and E2E tests
- Playwright image is pulled only when that optional flag is used
- does not install dependencies on your host machine
- cleans generated test/build artifacts from `pure_frontend/`
- then validates container runtime health via root `docker-compose.yml`

How the script works:

1. Runs test pipeline in Docker:
   - Default: `npm ci && npm run test:unit`
   - With Playwright flag: `npm ci && npm run test:unit && npx vitest run tests/integration && npm run test:e2e`
2. Cleans generated artifacts from `pure_frontend/` (`dist`, `test-results`, `playwright/.cache`, `.cache`, `tsconfig.tsbuildinfo`).
3. Builds and starts app via root `docker-compose.yml`, probes `http://localhost:8080/`, and exits non-zero on failure.

Notes:

- You do not need local Playwright browser installation for `run_test.sh` / `run_test.ps1`.
- Use local Playwright installation only if you run E2E directly on host (for example `npm run test:e2e` inside `pure_frontend/`).

## Implemented Governance and Hardening Highlights

- Permission model aligned for delivery logs (`administrator`, `dispatcher`, `facilitator`, `auditor`).
- Config access split into public config and guarded operational settings.
- DAL object-level ownership checks hardened for subscriptions, receipts, and attachments.
- Event DLQ persistence and replay/archive support in IndexedDB.
- Conflict resolution validation and quiet-hours behavior hardened.
- 50MB attachment limit enforced at DAL boundary.
- Sensitive log sanitization added for app logger and console output wrappers.

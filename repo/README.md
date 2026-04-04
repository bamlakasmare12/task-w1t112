# WOGC Warehouse Operations Console

Offline-first warehouse UI built with React + Redux Toolkit + Dexie (IndexedDB simulation). This stack has no required live backend API; data persistence and event workflows execute locally through IndexedDB and the app service layer.

## Absolute URLs

- Web UI: `http://localhost:8080`
- Backend/API routes: offline-first, IndexedDB simulated (no external API dependency required)

## Local Setup (Canonical)

From repository root:

```bash
cd pure_frontend
npm install
npm run dev
```

### First-Run Authentication Bootstrap

- No default privileged credentials are shipped.
- On first run, the app requires explicit administrator bootstrap in the login screen.
- Bootstrap creates username `administrator` with a password you provide.

## Local Verification Commands (Non-Docker)

From repository root:

```bash
cd pure_frontend
npm run test:unit
npx vitest run tests/integration
npm run test:e2e
npm run build
```

## Docker Commands (Optional Runtime Path)

From repository root:

```bash
docker compose up --build -d
```

Inspect runtime:

```bash
docker compose logs -f wogc-frontend
```

Stop stack:

```bash
docker compose down
```

Run unit tests inside the running container:

```bash
docker compose exec wogc-frontend npm run test:unit
```

## LocalStorage Configuration Hierarchy

Boot config is read via `src/utils/localStorage.ts` and consumed by `authSlice` + `store`.

1. `theme`
   - Primary key: `theme`
   - Allowed: `light | dark`
   - Fallback: `light`
2. `lastSite`
   - Primary key: `lastSite`
   - Legacy fallback key: `last_site`
   - Value must start with `/`
   - Fallback: `/`
3. `sessionTimeout`
   - Primary key: `sessionTimeout`
   - Value interpreted as milliseconds
   - Fallback: `900000` (15 minutes)

When UI writes values:

- Theme updates via `setThemePreference` (`theme` key)
- Route persistence updates via `setLastSitePreference` (`last_site` key)
- Session timeout may be set via `setSessionTimeoutPreference` (`sessionTimeout` key)

## Requirement-to-Code Traceability

### Core DB Security + Boot Configuration

- Dexie schema and records:
  - `pure_frontend/src/db/schema.ts`
- DAL credential-safe contracts:
  - `getUserForAuth(username)` (auth-only full record)
  - `getUserProfile(id)` / `getUserProfileByUsername(username)` (credential-stripped)
  - `pure_frontend/src/db/dal.ts`
- Auth boot config and idle lock:
  - `pure_frontend/src/store/authSlice.ts`
  - `pure_frontend/src/App.tsx`
- Root reducer logout hard reset:
  - `pure_frontend/src/store/index.ts`
- LocalStorage utilities:
  - `pure_frontend/src/utils/localStorage.ts`

### Event Bus + Auditor Governance

- Event bus pub-sub + retry backoff + DLQ persistence:
  - `pure_frontend/src/services/EventBus.ts`
  - `pure_frontend/src/services/eventBus.ts`
- DLQ governance service, Auditor mutation deny:
  - `pure_frontend/src/services/dlqService.ts`
- Auditor UI with DLQ table and no mutation controls for Auditor:
  - `pure_frontend/src/pages/AuditorTrail.tsx`
- Route permission gating:
  - `pure_frontend/src/components/RoleGate.tsx`

### Dense Operational Interfaces

- Queue triage table + task drawer + conflict workflow:
  - `pure_frontend/src/pages/QueueBoard.tsx`
- Conflict resolver modal (reason required):
  - `pure_frontend/src/components/ConflictResolverModal.tsx`
- Equipment heartbeat panel with timeout alert coloring:
  - `pure_frontend/src/pages/EquipmentPanel.tsx`
- Meeting workspace (agenda, resolutions, attachment ingest, task generation):
  - `pure_frontend/src/pages/MeetingWorkspace.tsx`
- Encrypted backup export helper (Blob/FileSaver path):
  - `pure_frontend/src/utils/backupExport.ts`
  - `pure_frontend/src/services/BackupService.ts`

### Security + QA Coverage

- Unit (DAL security + boot + DLQ RBAC):
  - `pure_frontend/tests/unit/dal.security.test.ts`
  - `pure_frontend/tests/unit/dlq.rbac.test.ts`
- Integration (event bus processing + DLQ retry ceiling):
  - `pure_frontend/tests/integration/eventBus.test.ts`
- E2E (auditor guardrails + queue flow):
  - `pure_frontend/tests/e2e/auditor.spec.tsx`
  - `pure_frontend/tests/e2e/queue.spec.tsx`

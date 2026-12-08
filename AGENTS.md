# campNavi Agent Guidelines & Engineering Standards

## 1. Project Overview
**Camp-Navi** is an interactive campus wayfinding, GIS navigation, and visitor management system designed for Camp Crame (PNP Headquarters).

### Primary Tech Stack
- **Frontend**: React 19, Vite, Tailwind CSS v4, Lucide React.
- **Mapping & GIS**: MapLibre GL and the authored campus navigation network.
- **Backend / Realtime**: Node.js, Express, WebSocket (`ws`), TypeScript (`tsx`), PostGIS / Supabase.
- **Testing**: Node.js native test runner (`node:test`, `tsx --test`).

---

## 2. Engineering & Agent Authority
- **Full Authority**: Coding agents have complete authority to inspect, create, and update project files across the entire codebase without role confirmation or split-ownership restrictions.
- **No Speculative Edits**: For architectural refactors, feature overhauls, or destructive cleanup, always formulate a plan, assess impacts, and confirm with the user before committing destructive changes.
- **Zero Root Clutter**: Never create scratch test files, raw dump logs, or temporary directories (e.g., `work/`, `tmp/`, date-stamped folders) in the repository root. All temporary scripts or files belong in `.system_generated` or designated test fixtures.

---

## 3. Verification Protocol
Before completing any task, ensure code integrity by executing:
1. `npm run lint` — Strict TypeScript compilation check (`tsc --noEmit`).
2. `npm test` — Comprehensive test suite covering contracts, GIS utilities, frontend components, and backend endpoints.
3. `npm run build` — Production bundling through Vite and esbuild.

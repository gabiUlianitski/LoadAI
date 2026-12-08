# CLAUDE.md — LoadAI Workflow Builder Context

## Project Structure
- Root: `C:\python\LoadAI`
- Backend: FastAPI + Python (`C:\python\LoadAI\backend`, virtual env at `backend\.venv`)
- Frontend: React + TypeScript + MUI (`C:\python\LoadAI\frontend`)

## What Has Already Been Implemented
1. **Backend Loop Components (`backend/workflow_components/standard/loop.py` & `__init__.py`):**
   - Registered `LoopComponent` (`loop`, name: `Loop Start`) and `LoopEndComponent` (`loop_end`, name: `Loop End`).
   - Supports 4 modes: `For Each (Container)`, `Fixed Range`, `While Condition`, and `Pagination (Cursor)`.
   - `paired_loop_id` on `LoopEndComponent` is already updated to `required=True` and `FieldType.SELECT`.
2. **Frontend Component Configs (`frontend/src/components/workflow/configs/` & `index.ts`):**
   - Created `LoopConfig.ts` and `LoopEndConfig.ts` and registered both `'loop'` and `'loop_end'` in `frontend/src/components/workflow/index.ts`.
   - `LoopEndConfig.ts` already has `paired_loop_id` configured with `type: 'select'` and `required: true`.
3. **Frontend Workflow Page (`frontend/src/pages/AdvancedWorkflowPage.tsx`):**
   - Added `showWhen` conditional field filtering in the configuration dialog.
   - Added live execution support for `loop` and `loop_end` inside `executeFlowFromNode`.
   - Auto-registered `Loop Start` variables (`index`, `item`, `cursor`) into `flowVariables` on Save.
   - Passed `allNodes={nodes}` and `allEdges={edges}` into `ApiRequestDialog`.

## Exact Next Task to Complete
In `frontend/src/pages/AdvancedWorkflowPage.tsx` inside `ApiRequestDialog`:
1. When `component.type === 'loop_end'` and `rawField.name === 'paired_loop_id'`, traverse upstream through `allEdges` from `node.id` (tracking nested `loop` / `loop_end` depth) to auto-detect the connected `Loop Start` (`type === 'loop'`).
2. Populate `field.options` as a dropdown of all `Loop Start` nodes in `allNodes` (marking the auto-detected one with `(Connected)`), and auto-select it if `config.paired_loop_id` is empty.
3. Disable the dialog's Save button when `component.type === 'loop_end' && !config.paired_loop_id`.

4. **Multi-Tenant SaaS & Self-Hosted Architecture (`backend/`):**
   - Installed packages: `PyJWT`, `bcrypt`, `cryptography` (added to `backend/requirements.txt`).
   - `backend/permissions.py`: `OrgRole` (`admin`, `developer`, `viewer`), granular `Permission` enum, and `resolve_effective_project_role`.
   - `backend/auth.py`: `get_current_user`, `get_current_org`, `get_current_project`, and `require_permission(...)` supporting both `self_hosted` (`00000000-0000-0000-0000-000000000001` default workspace) and `saas` (JWT + `X-Org-ID` + `X-Project-ID` headers).
   - `backend/routes/auth.py`: Mounted in `backend/main.py` providing `/auth/register`, `/auth/login`, `/auth/me`, and `/orgs/{org_id}/projects`.
   - `backend/crypto_utils.py`: Fernet encryption at rest for connector secrets (`encrypted_secrets`) with masked API responses (`****-999`).
   - `backend/storage_provider.py` & `backend/routes/filesystem.py`: `StorageProvider(ctx)` sandboxes `/api/filesystem/browse` and `/api/filesystem/mkdir` inside `<STORAGE_ROOT>/orgs/<org_id>/projects/<project_id>` in `saas` mode and blocks path traversal with `403`.
   - `backend/sql/007_multitenant_schema.sql`: Idempotent migration creating/updating `users`, `organizations`, `organization_members`, `projects`, seeding the default self-hosted workspace, and adding `org_id` + `project_id` columns/indexes to `connectors`, `embedding_models`, `flw_state_machine`, `flw_state_templates`, `flw_api_registry`, and `flw_global_variables`.

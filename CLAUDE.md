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

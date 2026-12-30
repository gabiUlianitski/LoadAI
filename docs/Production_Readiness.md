# LoadAI - Production Readiness List

Checked on 30 December 2026 against the current working copy (including uncommitted changes).

**Internal document.** It describes open security problems. Do not paste it into outside tools or share it publicly.

**Verdict: not ready for production.** The P0 items must be fixed first.

Evidence labels:

- **Tested:** reproduced by an automated test or a direct run.
- **Code:** found by reading the code, not reproduced.

## Check results

| Check | Result |
|---|---|
| Backend tests | 192 passed, 14 known bugs still open, no new failures |
| Frontend type check and production build | Pass |
| Frontend lint | 584 errors, 36 warnings (532 are `any` types) |
| Frontend automated tests | None exist |
| `npm audit` | 6 findings: 2 critical, 1 high, 3 moderate |
| Python packages | No conflicts; not scanned for known vulnerabilities |
| Running app | Server, database and one worker are up; sign-in page loads |
| Not checked | Screens after sign-in, Docker (not installed here), load, real external services |

## Fixed on 30 December 2026

Tests: `test_flow_data_integrity.py`, `test_job_dispatcher.py`, `test_permissions.py`, `test_route_protection.py`, `test_tenant_isolation.py`, `test_project_scope.py` and `test_org_boundaries.py`.

- **D1:** a step with several inputs now receives the rows of all of them, in server and browser runs.
- **D2:** Merge Data now receives its sources. Joins keep every matching row. Shallow and Deep Merge stop with an error when a source has several rows.
- **D3:** loads into SQL Server, Oracle, MySQL, MariaDB and SQLite use one transaction, so a failed or killed load leaves the table unchanged. Tested on SQLite; for the others only the order of statements was tested.
- **R1:** the job dispatcher starts correctly, and a cleanup error can no longer stop it.
- **S1:** the 34 open routes now need a login and a permission. A test fails if a new route is added without a login.
- **S4:** connectors are loaded only from the project that is running, in routes, workflow steps and server runs.
- **S3:** an admin can change the name, email, password or status of an account only if their organization created it and it is used nowhere else. Migration `012_account_owner.sql` stores who created it.
- **S5:** runs, logs, the queue, servers and daemons can be read and changed only by their own organization. On a shared worker, another customer's job shows as busy without details.
- **S9:** server instances need an admin. Copying a workflow needs permission to edit workflows and connectors, and access to both projects. Writing run logs needs `flows:run`.
- **Server settings:** a server cannot be given another customer's project. In SaaS the log path is fixed, because a free path let an admin read any file on the server, such as `.env`.
- **S6:** variables, models, templates and API entries belong to one project. Entries shipped with LoadAI stay readable by everyone, but only their owner can change them, and a key saved on a shared model is not passed on. A webhook runs only workflows of its own project. Migration `011_tenant_unique_keys.sql` lets two customers use the same names.
- **S12:** Database Table triggers read through the project's own connector. Tested on PostgreSQL and SQLite; for SQL Server, Oracle and MySQL only the generated SQL was tested. The row filter is still raw SQL, but it now runs only on the customer's own database.
- **Duplicate project:** always crashed because of a missing function; it now works.
- **S2:** MCP routes need the `connectors:write` permission. MCP `stdio` is off in SaaS, for routes, connector tests and workflow steps. `MCP_ALLOW_STDIO=true` turns it on.
- **P1 item 5:** a job can no longer be assigned or started twice.

## P0 - Must fix before production

### Security

| # | Problem | Evidence | Fix |
|---|---|---|---|
| S7 | File connectors can read any folder on the server. Folder event triggers can too, and can delete the files after a run. | Tested; triggers from code | Limit paths to the project's storage folder |
| S8 | Python code in Transform Data runs inside the server process. The restriction can be bypassed: the supplied `json` module gives access to file functions. | Tested (access only) | Run user code in an isolated process or container, or disable Python mode in SaaS |
| S10 | Model API keys and passwords inside connection URIs are stored as plain text; the Google client secret appears in the browser URL | Tested | Encrypt both; keep OAuth state on the server |
| S13 | Workers are shared: a job goes to any free worker, including one registered by another customer. Any organization admin can also start processes, `pip install` and Docker containers on the host. | Code | Assign jobs only to the customer's own or platform workers; keep server management for the platform operator in SaaS |
| S14 | The "log file path" of a workflow lets a user who can edit and run workflows append to any file on the server | Code | Limit it to the project's storage folder |
| S11 | No `.dockerignore`, so building an image on this machine copies `backend/.env` with its secrets into it | Code | Add `.dockerignore` for `.env`, `.venv`, `node_modules`, `Samples`, logs |

### Wrong or lost data

| # | Problem | Evidence | Fix |
|---|---|---|---|
| D4 | If no embedding model is available, the system silently writes hash-based vectors that carry no real meaning. This is on by default and in the SaaS example file. | Code | Turn it off by default and fail with a clear error |
| D6 | Relational DB Target takes its column list from the first row only. Columns that appear only in later rows are dropped without a message. | Code | Use the columns of all rows, or fail with a clear error |
| D5 | Event triggers save their position before the workflow runs, so files or rows from a failed run are never retried | Code | Save the position after success, or add a retry queue |
| D7 | Several global variable edits in the UI call `PUT /api/variables`, which does not exist (405), so they are not saved | Route tested; UI from code | Add the route or use the existing `POST` |

### Running and deploying

| # | Problem | Evidence | Fix |
|---|---|---|---|
| R2 | The database cannot be created from the repository: a seed file has invalid JSON, `init_db.py` fails, and needed columns are missing | Tested | Use one ordered migration tool (for example Alembic) and test it on an empty database |
| R3 | `docker-compose.yml` sets `DATABASE_URL`, but the backend reads only `DB_HOST`, `DB_NAME` and similar. The app would look for the database inside its own container. | Code | Set the `DB_*` values or support `DATABASE_URL` |
| R4 | `docker-compose.yml` has no worker, so saved workflows would never run | Code | Add a worker service |
| R5 | Workers started as Docker containers get no database settings or encryption key | Code | Pass the required settings securely |
| R7 | Docker builds the UI with an empty `VITE_API_URL`, and `config.ts` then falls back to `http://localhost:8000`. The UI works only in a browser on the server itself. | Code | Treat an empty value as "same address as the page" |
| R6 | 65 changed or new files are not committed, including whole engine modules | Tested | Review, commit and push. Exclude `Samples`: three files are 123 MB each, above GitHub's 100 MB limit. |

## P1 - Fix before real customers

| # | Problem | Evidence |
|---|---|---|
| 1 | Killing a run does not stop a loop. Five of five iterations still ran and the run returned success. | Tested |
| 2 | Regex filters in folder events never match; only wildcards such as `*.csv` work | Tested |
| 3 | After 30 minutes a job is marked failed, but its work is not stopped, so it can continue writing | Code |
| 4 | Restarting the main server marks all running jobs as killed, even when workers are still running them | Code |
| 6 | With several workers on one project, the same event can start a workflow twice | Code |
| 7 | Event runs skip the queue, so worker limits do not apply to them | Code |
| 8 | Webhooks can be created without authentication, and the HMAC option is not verified | Code |
| 9 | No limit on login attempts, 6-character minimum password, tokens valid for 7 days with no way to revoke them | Code |
| 18 | An admin can add an existing user without that user's consent. There are no invitations. | Tested |
| 10 | No email verification or self-service password reset | Code |
| 11 | "Verify environment" runs `pip install` or a Docker build from the web app | Code |
| 12 | `react-router` has a high-severity advisory. The `cross-spawn` critical finding is in development tools. | Tested |
| 13 | Python versions are open (`>=`) and there is no lock file, so each build can differ | Code |
| 14 | API docs (`/docs`) are public | Tested |
| 15 | Execution logs are never deleted, and worker log rotation never runs because its path setting is never set | Code |
| 16 | The `mcp` package is not in `requirements.txt`, so MCP steps fail on a clean install | Code |
| 17 | Scheduled and server runs have no user login, so an API Request step cannot call LoadAI's own protected routes. It now stops with a clear error. | Tested |

## P2 - Improve

- **Conditional Branch:** always evaluated to false in the test and ran both branches. It is hidden from the component list, so it affects only existing flows. Fix it before showing it again.
- **Embedding Model Target:** always fails because it imports a name that does not exist. Before repairing it, add project filters to its SQL and limit which folders it may delete.
- **Loops:** While and Pagination modes do not work in server runs. Fix or hide them.
- **Placeholders:** hide Pipedream, Reusable Workflow, State Storage and Gmail/Slack events until they work.
- **React bug:** `ComponentConfigPanel.tsx` line 627 calls a hook conditionally, which can crash the panel.
- **`eval` in the browser:** `StateMachinePage.tsx` line 878. Replace it with a safe expression parser.
- **Page size:** the app is one 1.9 MB JavaScript file (498 KB compressed). Load pages on demand.
- **Large files:** `AdvancedWorkflowPage.tsx` has 2,555 lines and `ApiRequestDialog.tsx` has 2,012. Split them when next changed.
- **Large data:** database reads load all rows into memory. Stream them in batches.
- **Monitoring:** replace `print` with structured logs, and add error alerts and a health check that includes the dispatcher and workers.
- **Backups:** no backup or restore procedure was found in the repository. Define one and test it. Include the encryption key, because saved credentials cannot be read without it.
- **Tests:** none for the frontend, and none for SQL Server, Oracle or MySQL.

## Recommended order

1. Commit the current work safely (R6).
2. Done: D1, D2, D3, R1. Next in this group: D6.
3. Done: S1 to S6, S9, S12.
4. Finish separating customers: S7, S13, S14.
5. Isolate user code and protect secrets: S8, S10, S11.
6. Fix database creation and Docker deployment: R2 to R5, R7. Test on a clean machine.
7. Fix D4, D5, D7 and the P1 list.
8. Add UI tests, then run load and recovery tests.

## Ready for production when

- All 14 known-bug tests pass as normal tests.
- Every P0 item has a test.
- A clean machine can be deployed using only the repository and its instructions.
- A backup has been restored successfully.
- A full workflow runs through the UI in a test environment with two separate organizations.

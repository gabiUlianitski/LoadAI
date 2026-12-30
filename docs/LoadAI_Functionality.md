# LoadAI - Functional Description

This document describes what the LoadAI product does, based on its source code (December 2026). Section 11 lists features that are visible in the product but not complete.

## 1. Summary

LoadAI is a visual platform for building and running data and AI pipelines. Users draw a workflow on a canvas by connecting components. A workflow reads data from files, databases, web pages or business apps, transforms or enriches it, optionally turns it into vector embeddings, and writes it to a target.

Main uses:

- **ETL:** move and reshape data between files, PostgreSQL and business apps.
- **RAG preparation:** split documents into chunks, embed them and load them into a vector database.
- **AI enrichment:** use an LLM to add structured fields to each record.
- **Embedding model work:** train a custom embedding model, or convert vectors from one model to another.
- **Automation:** start workflows manually, on a schedule, by webhook, or when new files or rows appear.

It runs in two modes from the same code:

- **Self-hosted:** one workspace with automatic login.
- **SaaS:** many organizations, with login, projects, roles and separate storage per project.

## 2. Technology

| Layer | Technology |
|---|---|
| Frontend | React 18, TypeScript, MUI, React Flow, Vite |
| Backend | Python, FastAPI, asyncpg |
| Application database | PostgreSQL |
| Job queue | PostgreSQL tables (no Redis or external broker) |
| Embeddings | FastEmbed (ONNX), sentence-transformers, OpenAI, Cohere, Hugging Face |
| Languages | English and Hebrew, including right-to-left layout |

## 3. Main concepts

- **Organization:** a customer account. Contains users, roles and projects.
- **Project:** a workspace inside an organization. Contains workflows and connectors.
- **Workflow (flow):** a graph of components and connections, stored as JSON and organized in folders.
- **Component (node):** one step, such as "read file" or "transform data".
- **Connector:** saved connection settings and credentials for an external system. Reused by many workflows.
- **Record:** most components exchange a list of JSON objects called `records`.
- **Execution:** one run of a workflow, with status, duration, record counts and logs for each step.
- **Worker:** a separate process that runs workflow jobs.

## 4. Screens

| Screen | Purpose |
|---|---|
| Workflow Builder | Build, configure, run and stop workflows. Several can be open in tabs. Sidebar has Flows, Components, Templates, Connectors and Variables. Includes auto-arrange, JSON export, logging properties and server selection. |
| Executions | Run history with filters by project, workflow, trigger and status, plus step details and a summary. |
| State Flows | Editor for conversation-style flows (messages, conditions, API calls, variables). |
| Templates | Reusable component templates with a block editor, code view and preview. |
| API Registry | Catalog of internal APIs and webhooks, with settings, code view, test tool and usage list. |
| Connectors | Create, test, duplicate and edit connections. |
| Embedding Models | Register and validate embedding models, and check whether the server can run them. |
| AI Playground | Ask a question and see the best-matching passages, with an optional generated answer. |
| Admin Portal | Manage members, roles, projects and server instances. |

## 5. Workflow components

### Triggers
- **Manual Trigger:** start on demand; also holds the schedule settings.
- **Webhook Trigger:** start from an HTTP request to a generated URL. Authentication by API key header or bearer token.
- **Event Trigger:** start when a new file appears in a folder or a new row appears in a table.

### Logic and transformation
- **Transform Data:** map, rename and select fields, or write code in Python or a simple JavaScript-like expression language. Has helpers such as `substring`, `upper`, `concat` and `coalesce`.
- **API Request:** call an internal API or any external HTTP endpoint, with authentication, timeout and retries.
- **Loop Start / Loop End:** repeat the steps between them for each record or over a number range, then combine the results.
- **Delay:** pause the workflow.
- **Conditional Branch, Merge Data:** see section 11.

### Files and databases
- **File Source:** reads JSON, JSONL, JSON5, CSV, TSV, PDF and text files. Supports one file, wildcards or regex. Multiple files can be merged or processed one at a time.
- **File Target:** writes JSON, JSONL or CSV, by overwrite or append. File names can contain variables, and output can be split into files by a field value.
- **Relational DB Source:** reads a PostgreSQL table or SELECT query, with filter, column selection and row limit.
- **Relational DB Target:** writes to PostgreSQL by append, replace or upsert. Can create the table, converts data types, loads in batches and uses fast COPY where possible.

### AI and vectors
- **LLM Record Enricher:** sends each record to an LLM connector and returns structured JSON fields.
- **Generate Vectors:** splits text into chunks and creates embeddings.
- **Field Mapper:** maps ID, text and metadata to target column names.
- **Vector Source / Vector Target:** read vectors from, or bulk upsert them to, a vector database or file.
- **VectorVault Projector:** converts vectors from one embedding model's space to another using a trained matrix, without re-embedding the text. Reports quality metrics.
- **Train Embedding Model:** fine-tunes a sentence-transformers model on the user's text or text pairs.
- **Embedding Model Target:** saves and registers the trained model.

### Web and business apps
- **Firecrawl:** scrapes a web page to Markdown or HTML, with a local fallback.
- **SearchAPI:** web search through SearchAPI, Serper, Tavily or DuckDuckGo.
- **Slack:** read messages and send messages.
- **Google Sheets:** read, append, overwrite or update rows.
- **Gmail:** search and read email.
- **Airtable:** read, create and update records.
- **MCP Source:** reads records from an external Model Context Protocol server.

## 6. JSON and PDF handling

JSON parsing engines, selectable per source:

| Engine | Use |
|---|---|
| Auto | Tries several parsers until one succeeds |
| orjson | Fast parsing of valid JSON |
| JSON5 | Files with comments, trailing commas or unquoted keys |
| ijson | Streaming for large files |
| JSONata | Query, filter and reshape while reading |

PDF options: one record per page, per paragraph or per document; page ranges; removal of repeated headers and footers; section title detection; skipping of table-of-contents pages.

## 7. Connectors

| Category | Providers |
|---|---|
| Vector databases | PostgreSQL/pgvector (including Supabase), Qdrant, Pinecone, Weaviate, SQLite-vec |
| Relational databases | PostgreSQL, SQL Server, Oracle, MySQL, MariaDB, SQLite |
| Files and storage | Local folders, JSON/JSONL, CSV, PDF, NumPy, AWS S3 |
| LLM | OpenAI, Anthropic Claude, Google Gemini |
| Web | Firecrawl, SearchAPI |
| Apps | Slack, Airtable, Google Sheets, Gmail, MCP server |

Connectors can be tested from the UI. Table and column discovery is available for relational databases other than SQLite, and for pgvector. Saved credentials are encrypted and shown masked.

## 8. How workflows run

1. The user runs a saved workflow, or a schedule adds it to the job queue.
2. A dispatcher assigns the job to the online worker with the lowest CPU, memory and job load, or to a worker chosen by the user.
3. The worker runs the components in graph order, passing records from step to step.
4. After each step it saves status, record counts, duration and logs, so the UI shows live progress.
5. The run ends as `completed`, `failed` or `killed`. A failed step stops the workflow.

Notes:

- At least one worker must be online for saved workflows to run. The main server only dispatches jobs.
- Webhook and event runs execute directly, without the queue.
- A workflow that has not been saved runs step by step from the browser.
- **Schedules:** every minute, hourly, daily or weekly, with several times or days, in a chosen time zone.
- **Workers:** started and stopped from the Admin Portal as local processes or Docker containers, each with a group, memory limit and maximum number of parallel jobs. Logs, environment checks and background services are managed there too.

## 9. Users and permissions

| Role | Access |
|---|---|
| Admin | Everything, including users, roles, projects and servers |
| Developer | Build and run workflows; manage connectors, models, APIs and files |
| QA | View and run workflows; no editing |
| Analyst | Read-only access to workflows, models, APIs, logs and files |
| Viewer | Read-only access, including connectors |

Admins can create custom roles from individual permissions and limit members to specific projects. In SaaS mode, users sign in with email and password, and uploaded files are kept in a separate folder per project.

## 10. Main API groups

| Path | Purpose |
|---|---|
| `/auth`, `/orgs` | Login, organizations, members, roles, projects, servers |
| `/state-flows` | Workflows, folders, executions, job queue |
| `/workflow-components` | Component list, settings and execution |
| `/state-templates` | Templates |
| `/custom-apis` | API registry; webhooks are received at `/custom-apis/hooks/{slug}` |
| `/api/connectors`, `/api/models` | Connectors and embedding models |
| `/api/filesystem` | Browse, upload and preview files |
| `/api/playground` | Similarity search and answers |
| `/api/variables`, `/api/mcp` | Global variables and MCP discovery |

## 11. Incomplete or limited features

- **Relational databases:** the source and target components work with PostgreSQL only. SQL Server, Oracle, MySQL, MariaDB and SQLite connectors can be saved and tested, but not used to read or write in a workflow.
- **Conditional Branch:** calculates true or false, but server runs still execute both branches.
- **Merge Data:** the merge logic exists, but server runs do not pass it the separate inputs it needs.
- **Loops:** server runs are always sequential. Parallel and batch modes work only in browser runs. While and Pagination modes are not implemented.
- **Event Trigger:** folder and table watching work, but tables must be in LoadAI's own database. Gmail, Slack and connector events are placeholders.
- **Placeholders that do no real work:** Pipedream, Reusable Workflow and State Storage (values are not kept between steps).
- **Marked "Coming Soon":** Chrome Extension and Web Agent.
- **AI Playground:** searches pgvector, Qdrant and SQLite-vec, but not Pinecone or Weaviate.

## 12. File locations

Root folder: `C:\python\LoadAI`

### Backend (`C:\python\LoadAI\backend`)
- **Entry points:** `main.py` (FastAPI server), `worker_main.py` (worker process)
- **Core:**
  - `core\config.py`, `core\database.py`
  - `core\auth.py`, `core\permissions.py`, `core\credential_vault.py`
  - `core\scheduler.py`
- **Services & workers:**
  - `services\flow_executor.py` (workflow execution engine)
  - `services\job_dispatcher.py` (job queue dispatcher)
  - `services\server_manager.py` (local/Docker worker management)
  - `services\daemon_service.py`, `services\storage_provider.py`
  - `workers\event_watcher.py`
- **API routes (`routes\`):**
  - `auth.py`, `org_admin.py`
  - `flows.py`, `workflow_components.py`, `templates.py`
  - `custom_apis.py`, `webhooks.py`, `event_triggers.py`
  - `connectors.py`, `models.py`, `filesystem.py`
  - `playground.py`, `variables.py`, `mcp_client.py`, `daemons.py`
- **Engine (`engine\`):**
  - `connectors.py`, `dialect_adapters.py`, `schema_types.py`, `pgconn.py`, `supabase_rest.py`
  - `embeddings.py`, `embedding_models.py`, `calibration.py`, `training_data.py`
  - `engine.py`, `io.py`, `streams.py`, `probe.py`, `probe_system.py`
- **Workflow components (`workflow_components\`):**
  - Registry & base: `__init__.py`, `base.py`
  - `triggers\`: `manual.py`, `webhook.py`, `event.py`
  - `standard\`: `api_request.py`, `data_transform.py`, `condition.py`, `loop.py`, `merge.py`, `delay.py`
  - `ai\`: `llm_enricher.py` (unregistered: `gpt.py`, `claude.py`, `gemini.py`, `perplexity.py`, `image_gen.py`, `video_gen.py`)
  - `vector\`: `data_io.py` (file & RDB source/target), `vector_source.py`, `vector_target.py`, `document_embedder.py`, `field_mapper.py`, `vector_projector.py`, `vector_trainer.py`, `model_target.py`, `raw_source.py`, `common.py`
  - `scraping\`: `firecrawl.py`, `searchapi.py`, `chrome_ext.py`, `web_agent.py`
  - `integrations\`: `slack.py`, `google_sheets.py`, `gmail.py`, `airtable.py`, `mcp_source.py`, `pipedream.py`
  - `custom\`: `custom_code.py`, `reusable.py`, `state_store.py`
- **Database migrations:** `sql\001_flow_schema.sql` through `sql\010_workflow_properties.sql`
- **Tests:** `tests\` (pytest config in `pytest.ini`, fixtures in `tests\conftest.py`)

### Frontend (`C:\python\LoadAI\frontend\src`)
- **Pages (`pages\`):**
  - `AdvancedWorkflowPage.tsx` (Workflow Builder)
  - `WorkflowExecutionsPage.tsx` (Executions)
  - `StateMachinePage.tsx` (State Flows)
  - `TemplatesPage.tsx` (Templates)
  - `ApiBuilderPage.tsx` (API Registry)
  - `ConnectorsPage.tsx` (Connectors)
  - `EmbeddingModelsPage.tsx` (Embedding Models)
  - `PlaygroundPage.tsx` (AI Playground)
  - `OrganizationPage.tsx` (Admin Portal)
  - `LoginPage.tsx` (Login)
- **Workflow builder (`components\workflow\`):**
  - `index.ts` (component registry), `types.ts`, `componentValidation.ts`
  - `configs\` (one `*Config.ts` file per component, e.g. `LoopConfig.ts`, `TransformConfig.ts`, `RdbTargetConfig.ts`)
  - `dialogs\` (e.g. `ApiRequestDialog.tsx`, `SourceNodeDialog.tsx`, `RdbTargetDialog.tsx`, `WorkflowModals.tsx`, `VariablesManagerDialog.tsx`)
  - `panels\` (e.g. `WorkflowToolbar.tsx`, `ComponentConfigPanel.tsx`, `JsonSourceStudioPanel.tsx`, `EventTriggerConfigPanel.tsx`, `WebhookTriggerConfigPanel.tsx`, `LoopStartConfigPanel.tsx`)
- **Client libraries (`lib\`):**
  - `apiClient.ts`, `workflowRunner.ts`, `connectors.ts`, `models.ts`, `modelCatalog.ts`, `pgConnection.ts`, `utils.ts`


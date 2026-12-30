# LoadAI — Deployment Guide (Self-Hosted & Multi-Tenant SaaS)

LoadAI supports two deployment modes from a single codebase:
- **`self_hosted` (default)**: Single-workspace local/on-prem deployment with automatic login into the default organization (`00000000-0000-0000-0000-000000000001`).
- **`saas`**: Full multi-tenant cloud deployment with JWT authentication, organization/project isolation (`X-Org-ID`, `X-Project-ID`), Role-Based Access Control (`admin`, `developer`, `viewer`), Fernet encryption at rest for connector secrets, and tenant-jailed storage.

---

## 1. Prerequisites
- **Python**: 3.11+ (tested on Python 3.13)
- **PostgreSQL**: 14+ with `gen_random_uuid()` support
- **Node.js**: 18+ (for building or running the React + TypeScript frontend)

---

## 2. Backend Setup & Installed Packages

Create/activate the backend virtual environment and install all dependencies from `backend/requirements.txt`:

```powershell
cd C:\python\LoadAI\backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
```

### Key Installed Packages
- **Web & Database**: `fastapi>=0.109.0`, `uvicorn[standard]>=0.27.0`, `pydantic>=2.5.0`, `asyncpg>=0.29.0`, `httpx>=0.26.0`, `python-dotenv>=1.0.0`
- **Multi-Tenant Auth, RBAC & Encryption**:
  - `PyJWT>=2.8.0` — Stateless HS256 JWT issuance and verification
  - `bcrypt>=4.0.0` — Password hashing for SaaS user registration and login
  - `cryptography>=42.0.0` — Symmetric Fernet encryption at rest for connector credentials (`encrypted_secrets`)
- **JSON Parser, Query & Document Engines**:
  - `orjson>=3.10.0` — High-speed Rust RFC-8259 JSON parser
  - `pyjson5>=1.6.6` — Lenient JSON5 parser (comments, trailing commas, unquoted keys)
  - `ijson>=3.3.0` — Low-memory streaming parser for large JSON files
  - `jsonata-python>=0.5.0` — Declarative JSONata query, filter, and projection engine
  - `pypdf>=4.0.0` — PDF text extraction for document pipelines
- **Distributed Worker Telemetry & Server Manager**: `psutil>=5.9.0` ? Live CPU/RAM load monitoring and local worker process lifecycle control
- **Relational & Vector Connectors**: `pymssql>=2.3` (SQL Server), `oracledb>=2.0` (Oracle), `pymysql>=1.1` (MySQL/MariaDB), `numpy>=2.1`, `sentence-transformers>=3.0.0`, `datasets>=2.18.0`, `accelerate>=1.1.0`

---

## 3. Environment Configuration (`backend/.env`)

Generate a strong `JWT_SECRET_KEY` and a valid 32-byte URL-safe base64 `ENCRYPTION_KEY`:

```powershell
C:\python\LoadAI\backend\.venv\Scripts\python.exe -c "import secrets; from cryptography.fernet import Fernet; print('JWT_SECRET_KEY=' + secrets.token_urlsafe(48)); print('ENCRYPTION_KEY=' + Fernet.generate_key().decode())"
```

### Option A: Self-Hosted Mode (Default)
```env
DEPLOYMENT_MODE=self_hosted
SELF_HOSTED_AUTO_LOGIN=true

DATABASE_URL=postgresql://postgres:postgres@localhost:5432/loadai
DATA_DIR=C:\python\LoadAI\Samples

JWT_SECRET_KEY=<generated-jwt-secret>
ENCRYPTION_KEY=<generated-fernet-key>
```

### Option B: Multi-Tenant SaaS Mode
```env
DEPLOYMENT_MODE=saas
SELF_HOSTED_AUTO_LOGIN=false

DATABASE_URL=postgresql://postgres:postgres@localhost:5432/loadai
STORAGE_ROOT=C:\python\LoadAI\data

JWT_SECRET_KEY=<generated-jwt-secret>
JWT_ALGORITHM=HS256
JWT_EXPIRE_MINUTES=10080
ENCRYPTION_KEY=<generated-fernet-key>
```

> **Important:** Back up `ENCRYPTION_KEY` securely. Rotating `ENCRYPTION_KEY` without re-encrypting existing rows makes stored connector credentials in `connectors.encrypted_secrets` unreadable.

---

## 4. Database Schema & Migrations

All SQL migration scripts live in `backend/sql/`:
1. `001_flow_schema.sql` — State flows, state templates, API registry
2. `002_seed_state_templates.sql` — Default workflow state templates
3. `003_seed_api_registry.sql` — Default API registry entries
4. `004_connectors_schema.sql` — Connectors table
5. `005_connectors_more_categories.sql` — Extended connector categories
6. `006_embedding_models_schema.sql` — Embedding models registry
7. `007_multitenant_schema.sql` — `users`, `organizations`, `organization_members`, `projects`, default self-hosted workspace seed (`00000000-0000-0000-0000-000000000001`), `encrypted_secrets`, and `org_id` + `project_id` scoping across all domain tables

### Fresh Database Initialization
```powershell
C:\python\LoadAI\backend\.venv\Scripts\python.exe C:\python\LoadAI\backend\scripts\init_db.py
```

FastAPI also applies `004` through `007_multitenant_schema.sql` idempotently on every startup.

---

## 5. Multi-Tenant Architecture Summary

- **Auth & Workspace Routes (`backend/routes/auth.py`)**:
  - `POST /auth/register` — Creates user, organization (`admin` role), and `Default Project`, returning a bearer token.
  - `POST /auth/login` — Verifies `bcrypt` password hash and issues a JWT.
  - `GET /auth/me` — Returns `deployment_mode`, current user profile, and organization memberships.
  - `GET /orgs/{org_id}/projects` & `POST /orgs/{org_id}/projects` — Lists and creates projects within an organization.
- **RBAC Permissions (`backend/permissions.py`)**:
  - `admin`: Full access (`org:*`, `projects:*`, `connectors:*`, `flows:*`, `models:*`, `custom_apis:*`, `files:*`, `debugger:query`, `logs:read`).
  - `developer`: Read/write/run/delete on projects, connectors, flows, models, custom APIs, and files.
  - `viewer`: Read-only access (`*:read`, `debugger:query`).
- **Tenant-Jailed Filesystem (`backend/storage_provider.py` & `backend/routes/filesystem.py`)**:
  - In `saas` mode, `/api/filesystem/browse` and `/api/filesystem/mkdir` sandbox all operations inside `<STORAGE_ROOT>/orgs/<org_id>/projects/<project_id>` and block `../` traversal or absolute paths (`403` / `400`).
- **Encrypted Credentials (`backend/crypto_utils.py` & `backend/routes/connectors.py`)**:
  - Secrets are encrypted at rest in `connectors.encrypted_secrets` and masked (`****-999`) in API responses.

---

## 6. Running the Application

### Start Backend (Uvicorn)
```powershell
cd C:\python\LoadAI\backend
.\.venv\Scripts\uvicorn.exe main:app --host 0.0.0.0 --port 8000 --reload
```
API docs are available at `http://localhost:8000/docs` and health check at `http://localhost:8000/health`.

### Start Frontend (Vite / React)
```powershell
cd C:\python\LoadAI\frontend
npm install
npm run dev
```
For production builds:
```powershell
npm run build
```

---

## Multi-Server Worker Orchestration & Admin Server Instances

LoadAI executes workflows 100% server-side using a PostgreSQL-backed distributed job queue (`flw_job_queue`), live worker registry (`flw_worker_nodes`), and load-aware dispatcher daemon (`backend/services/job_dispatcher.py`):

- **Managing Server Instances from the UI**: Open **Admin Portal -> Server Instances** (`/admin`) to create, start, stop, or remove named worker instances (**Local Process** or **Docker Container**) with custom ports, worker groups, memory limits (`LOADAI_MEMORY_LIMIT_MB`), and concurrency caps (`LOADAI_MAX_CONCURRENT_JOBS`) without manually running `uvicorn` commands.
- **Routing Workflows to Servers**: In **Workflow Builder**, select **`Server: Auto (Least Loaded)`** to let the dispatcher automatically route jobs to the healthiest server with the lowest CPU/RAM/active-job score, or pin a run to a specific server instance.
- **Environment Variables for Standalone Worker Nodes**:
  - `LOADAI_WORKER_ID` ? Unique worker instance name (defaults to `<hostname>-<pid>`)
  - `LOADAI_WORKER_GROUP` ? Logical group tag (e.g., `default`, `etl`, `gpu`)
  - `LOADAI_MAX_CONCURRENT_JOBS` ? Max simultaneous workflow executions per instance (default `4`)
  - `LOADAI_MEMORY_LIMIT_MB` ? Memory cap in MB before pausing new local job claims (default `2048`)

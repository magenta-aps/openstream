# Development Environment

This directory contains environment configuration files for both frontend and backend development.

## Structure

```
dev-environment/
├── backend/
│   ├── realms.json        # Keycloak realm/tenant seed data
│   ├── initdb.sh          # Database initialization script
│   ├── keycloak.env       # Keycloak environment variables
│   └── openstream.env     # Backend/Django environment variables
└── frontend/
    └── frontend.env       # Frontend environment variables (used in both deployment modes)
```

## Backend Environment (backend/)

- **openstream.env**: Contains Django and database configuration
- **keycloak.env**: Contains Keycloak authentication server configuration
- **realms.json**: Keycloak realms, clients and users seeded on startup (see `REALM_CONFIG_FILE`). Besides the realm, users and suborg/branch structure, an entry can set:
  - `organisation_number`: the organisation's CVR.
  - `context_handler_managed`: `true` makes the organisation sign in through FK Adgangsstyring. It then needs an `organisation_number`, gets no realm of its own and cannot seed `users`.
  - `context_handler_realm`: `true` on the `fk-adgangsstyring` entry, which creates the realm shared by every Context Handler managed organisation and belongs to no organisation.

  Leaving a field out keeps the organisation's current value. See `DESIGN.md` at the repo root for the sign-in design.
- **initdb.sh**: PostgreSQL initialization script

## Frontend Environment (frontend/)

- **frontend.env**: Contains frontend environment variables, used in both development and production. `DEPLOYMENT_MODE` itself is set as a shell/compose variable (see Quick Start below), not inside this file — it selects the Docker build `target`.

### Frontend Deployment Modes

Both deployment modes are served by a Node.js + Express server (`frontend/server/main.js`). The `DEPLOYMENT_MODE` environment variable selects the Docker build target:

- **Development mode** (`DEPLOYMENT_MODE=development`):
  - Uses `npm run dev:server`, which starts the Express server with nodemon
  - Express runs Vite in middleware mode
  - Enables hot reloading and live development
  - Exposes port 4174
  - Mounts source code for live editing

- **Production mode** (`DEPLOYMENT_MODE=production`):
  - Runs `npm run build` (Vite) at image-build time to produce the optimized `dist/` output
  - Starts the Express server with `node server/main.js`, which serves the pre-built `dist/` files
  - Exposes port 4173

## Usage

### Quick Start Commands

```bash
# Manually with environment variable
DEPLOYMENT_MODE=development docker compose up --build
DEPLOYMENT_MODE=production docker compose up --build
```

### Frontend URLs

- **Development**: http://localhost:4174 (Express server with Vite middleware)
- **Production**: http://localhost:4173 (Express server serving the built `dist/`)

The Docker Compose file automatically uses the environment files when starting services. Each service loads its own env file (e.g. `dev-environment/frontend/frontend.env` for the frontend), regardless of deployment mode.

## Security Note

These are development environment files and should not contain sensitive production data. For secure configurations, create `overrides.env` files in the respective directories that are not tracked by git.

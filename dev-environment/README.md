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
    ├── frontend.env       # Frontend development environment variables
    └── production.env     # Frontend production environment variables
```

## Backend Environment (backend/)

- **openstream.env**: Contains Django and database configuration
- **keycloak.env**: Contains Keycloak authentication server configuration
- **realms.json**: Keycloak realms, clients and users seeded on startup (see `REALM_CONFIG_FILE`)
- **initdb.sh**: PostgreSQL initialization script

## Frontend Environment (frontend/)

- **frontend.env**: Contains frontend development environment variables (DEPLOYMENT_MODE=development)
- **production.env**: Contains frontend production environment variables (DEPLOYMENT_MODE=production)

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

The Docker Compose file automatically uses the environment files when starting services. The backend services use the backend environment files, and the frontend uses the appropriate frontend environment file based on the deployment mode.

## Security Note

These are development environment files and should not contain sensitive production data. For secure configurations, create `overrides.env` files in the respective directories that are not tracked by git.

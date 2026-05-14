# Development Environment

This directory contains environment configuration files for both frontend and backend development.

## Structure

```
dev-environment/
├── backend/
│   ├── fixtures/           # Django fixtures for database seeding
│   ├── realm-import/       # Keycloak realm import files
│   ├── initdb.sh          # Database initialization script
│   ├── keycloak.env       # Keycloak environment variables
│   └── openstream.env     # Backend/Django environment variables
└── frontend/
    └── frontend.env       # Frontend development environment variables
```

## Backend Environment (backend/)

- **openstream.env**: Contains Django and database configuration
- **keycloak.env**: Contains Keycloak authentication server configuration
- **fixtures/**: Database fixtures for development data
- **realm-import/**: Keycloak realm configuration
- **initdb.sh**: PostgreSQL initialization script

## Frontend Environment (frontend/)

- **frontend.env**: Contains frontend development environment variables (`BASE_URL`, `POLLING_URL`). These are injected at runtime into `window.OPENSTREAM_CONTEXT` by the Express server — not baked into the build.

### Frontend Deployment Modes

The frontend Docker service supports two targets based on the `DEPLOYMENT_MODE` environment variable:

- **Development mode** (`DEPLOYMENT_MODE=development`):
  - Runs Express server with Vite in middleware mode
  - Enables hot reloading and live development
  - Exposes port 4174
  - Mounts source code for live editing

- **Production mode** (`DEPLOYMENT_MODE=production`):
  - Serves the pre-built `dist/` via Express
  - Exposes port 4173

## Usage

### Quick Start

```bash
# Development mode (default)
docker compose up --build

# Or manually
DEPLOYMENT_MODE=development docker compose up --build
DEPLOYMENT_MODE=production docker compose up --build
```

### Frontend URLs

- **Development**: http://localhost:4174
- **Production**: http://localhost:4173

The Docker Compose file automatically loads `frontend.env` for the frontend service.

## Security Note

These are development environment files and should not contain sensitive production data. For secure configurations, create `overrides.env` files in the respective directories that are not tracked by git.

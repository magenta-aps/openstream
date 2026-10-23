# OpenStream Backend

API for the OpenStream frontend, made with Django & Django-Rest-Framework.

## Development

We use docker both in production and for development, so the repo comes with a docker compose file (`compose.yaml`).
Running the docker compose file will start the following containers:

* `openstream` - The Django Backend application
* `openstream-frontend` - Frontend, served by a Node.js + Express server (Vite-built assets)
* `openstream-cron` - CRON container, based on the backend docker-image
* `openstream-keycloak` - Keycloak development instance
* `openstream-db` - Postgres db server with databases for the backend & keycloak
* `openstream-polling` - Polling server used for live display refresh
* `openstream-collab` - Collab server sidecar for multiplayer content-engine editing
* `openstream-seaweedfs` - Local S3-compatible storage (SeaweedFS) for media uploads in development

Configurations / environment variables for each container can be found in the folder `dev-environment/`.

### Installation

Install poetry (https://python-poetry.org/docs/#installation), which is used for intellisense in our IDEs when developing locally:

```shell
pipx install poetry
```

#### Clone GIT repository & install using poetry

```shell
git clone git@git.magenta.dk:os2borgerpc/openstream/openstreamadminsite.git
cd openstreamadminsite/backend

poetry install
```

### IDEs

#### VSCode configuration

If you open the entire GIT repository folder in VSCode, you need to configure the `PYTHONPATH` in order
for VSCode to correctly autocomplete modules & packages.

Create the following files:

```json
// File: .vscode/settings.json
{
    "python.envFile": "${workspaceFolder}/.env",
}
```

```bash
# File: .env
PYTHONPATH=${PYTHONPATH}:${workspaceFolder}/backend/openstream
```

NOTE: These files are in `.gitignore`.

### Running the project (Docker & Compsoe)

You need to have Docker & Docker Compose, or Podman and Podman Compose installed.

To start the application run following:

```shell
docker compose up -d
```

You can now access the site at: http://localhost:8000

### Demo wayfinding system

To try wayfinding with realistic data, create the demo mall in a branch: three
floors with about 130 shops and amenities, categories, walkways, screens,
elevators and escalators (data in `app/management/wayfinding_demo/`):

```shell
docker compose exec openstream python manage.py seed_wayfinding_demo <branch id>
```

Pass `--name` to create another copy in the same branch. Link a display to one
of its screens (the editor, or Manage Displays) to see it on a display.

### Developing with `just`

The project has a `justfile`. It currently has no project-specific recipes beyond the default, which lists what's available:

```shell
just
```

## STATIC files

OpenStream hosts static files using the Whitenoise middleware (`whitenoise.middleware.WhiteNoiseMiddleware`).

Whitenoise will host files specified in `STATIC_ROOT` (`/data/static`) when running in production (`DEBUG=False`).

When running in development (`DEBUG=True`), static files are served directly from the `static/` folder in each Django app
(currently `app`, `osauth`, `project`). The frontend is no longer part of the Django project — it's built and served by
its own Node.js + Express server (see `frontend/README.md`), so there is no longer a `frontend` Django app or an
`npm ci`-into-`/app/frontend/static` workaround for it.

## Production

### SUBJECT TO CHANGE

The OpenStream `Dockerfile` is written with `production` as the default environment, which makes configuration
of `.gitlab-ci.yml` very minimal.

### Running production locally

In order to run OpenStream's production build locally, we need to override the `compose.yaml`-file in the project root,
since that file is configured for development.

To do so, make the following `compose.override.yaml` file (this extension is what `.gitignore` excludes, so it won't get committed by accident):

```yaml
services:
  openstream:
    container_name: openstream-prod
    build:
      context: ./backend
      dockerfile: docker/Dockerfile
      target: production
      args:
        INSTALL_DEV_DEPS: false
    environment:
      - DJANGO_ENV=production
```

Now run the docker compose up command with the `--build`-flag:

```shell
docker compose up -d --build
```

OBS: To revert back to the default development setup, just delete the `compose.override.yaml` file or comment out all the lines in it.

Note: The production image now runs `manage.py collectstatic --noinput` during container startup (entrypoint) so
static assets (including the Django admin CSS) are written to `/data/static` and served by WhiteNoise. Also ensure
`STATIC_URL` is set to begin with a leading slash (`/static/`) so templates generate correct absolute paths.

### Using a local S3 server for media files

If you want to use a local S3-compatible server (such as the `seaweedfs` compose service) for media uploads, set the env vars below in your container or `.env` file.

Example env vars:

```env
# S3 server running on localhost:9000
AWS_S3_KEY=devaccesskey
AWS_S3_SECRET=devsecretkey
AWS_S3_BUCKET=infoscreen
AWS_S3_ENDPOINT_URL=http://localhost:9000
```

With the above, Django will construct MEDIA_URL from the endpoint and bucket, e.g.: `http://localhost:9000/infoscreen/`.
This ensures generated file URLs point to the actual S3 host and port instead of a fabricated `<bucket>.local` domain.
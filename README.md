# OpenStream

This folder contains OpenStream, an open-source digital signage system designed for digital display. The system allows organizations to collect and centralize all their digital signage solutions into one shared platform.

OpenStream was originally developed in Denmark in response to municipalities' growing demand for a unified and flexible solution for managing digital displays.

Features

With OpenStream you can:

-Manage content across multiple screens from one central location.
-Display various content types such as news, videos, calendars, and data from external sources.
-Customize views to specific needs with a user-friendly interface.

OpenStream is designed to be a versatile and scalable solution that can be adapted to the needs of both small and large organizations for information sharing.

The system was developed by Magenta Aps (https://www.magenta.dk)

For more information about the OpenStream project, please see the official home page:
https://www.magenta.dk/en/solutions/openstream-english/

All code is made available under Version 3 of the AGPL  GNU Affero General Public License
License - see the LICENSE file for details.

## Keycloak

OpenStream uses Keycloak for authentication, using its own Keycloak image: [magentaaps/openstream-keycloak](https://hub.docker.com/r/magentaaps/openstream-keycloak).

The image comes pre-build with `postgres` as the database adapter and a custom OpenStream theme.

## Development

To get the GIT repository and start the docker containers in development-mode, run the following:

```shell
git clone git@github.com:magenta-aps/openstream.git && cd openstream

# Install the backend
cd backend && poetry install && cd ..

# Install the frontend
cd frontend && npm install && cd ..

# Start docker containers
docker compose up -d
```

This will start the following docker containers:

* `openstream` - Django backend
    * [localhost:8000](http://localhost:8000)
* `openstream-frontend` - Handlebars frontend
    * [localhost:5173](http://localhost:5173)
* `openstream-keycloak` - OpenStream's own Keycloak image running in development-mode
    * [localhost:8080](http://localhost:8080)
* `openstream-db` - Postgres database
* `openstream-cron` - Container for running cron-jobs using the django backend
* `openstream-minio`- [hub.docker.com/r/minio/minio](https://hub.docker.com/r/minio/minio)

The OpenStrema project is now running, but there are still no users in the system.
See the [keycloak](#keycloak)-section for intructions on how to create a super user.

### Keycloak

The keycloak docker container will be loaded with a development realm called `openstream-customer-dev`.
However, this realm does not come with any users (not part of keycloaks default realm-import process), so you
will have to create your own development users. This can be done with the following Keycloak admin CLI commands:

```shell
# Sign in Admin CLI using the master realm admin
docker exec -it openstream-keycloak \
  /opt/keycloak/bin/kcadm.sh config credentials \
  --server http://localhost:8080 \
  --realm master \
  --user admin \
  --password admin

# Create a superadmin-user
docker exec -it openstream-keycloak \
  /opt/keycloak/bin/kcadm.sh create users \
  -r openstream-customer-dev \
  -s username=superadmin \
  -s enabled=true \
  -s email=superadmin@example.dk

# Create temporary password for new superadmin-user
docker exec -it openstream-keycloak \
  /opt/keycloak/bin/kcadm.sh set-password \
  -r openstream-customer-dev \
  --username superadmin \
  --new-password temppassword \
  --temporary

# Add the "super_admin" role to the new superadmin-user
docker exec -it openstream-keycloak \
  /opt/keycloak/bin/kcadm.sh add-roles \
  --uusername superadmin \
  --rolename super_admin \
  -r openstream-customer-dev
```

### Keycloak Admin Interface

The Keycloak admin interface can be accessed at [localhost:8080/admin](http://localhost:8080/admin),
using the admin credentials, `KC_BOOTSTRAP_ADMIN_USERNAME` and `KC_BOOTSTRAP_ADMIN_PASSWORD`,
defined in `./dev-environment/keycloak/keycloak.env`.
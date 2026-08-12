import argparse
import json
import os
from logging import getLogger

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError

from osauth.keycloak import KeycloakError, kc_adm_client_from_settings

logger = getLogger("django.management.cmd")


def _default_frontend_origin() -> str:
    return (
        os.environ.get("KEYCLOAK_REALM_FRONTEND_ORIGIN")
        or settings.FRONTEND_HOST
        or "http://localhost:5173"
    )


def _default_backend_base_url() -> str:
    return (
        os.environ.get("KEYCLOAK_REALM_BACKEND_BASE_URL")
        or os.environ.get("BACKEND_BASE_URL")
        or "http://localhost:8000"
    )


class Command(BaseCommand):
    help = "Create a Keycloak realm with default OpenStream roles, client, and default users."

    def add_arguments(self, parser):
        parser.add_argument("realm", type=str, help="Name of the realm to create.")
        parser.add_argument(
            "--frontend-origin",
            default=_default_frontend_origin(),
            help="Frontend origin used for redirect URIs (default: settings/front env).",
        )
        parser.add_argument(
            "--backend-base-url",
            default=_default_backend_base_url(),
            help="Backend base URL used for redirect URIs (default: env BACKEND_BASE_URL or http://localhost:8000).",
        )
        parser.add_argument(
            "--users-json",
            default="[]",
            help=(
                'JSON array of users to create. Each object must have "username", "password", '
                'and "role" ("org_admin" or "org_user"). '
                '"first_name" and "last_name" are optional.'
            ),
        )
        # Tri-state on purpose: unset leaves the realm's current value alone.
        # Never turn this on for a realm that federates to an external IdP
        # (SAML/OIOSAML) — see _optional_realm_settings.
        parser.add_argument(
            "--reset-password-allowed",
            action=argparse.BooleanOptionalAction,
            default=None,
            help=(
                "Enable (or disable) Keycloak's own password-recovery flow for this "
                "realm. Only for realms whose users sign in with a local Keycloak "
                "password. Omit to leave the realm's current setting untouched."
            ),
        )
        parser.add_argument(
            "--account-theme",
            default=None,
            help=(
                "Name of the Keycloak theme to use for the account console, where "
                "users manage their own credentials. The theme must exist inside "
                "the Keycloak container. Omit to leave the realm's current theme "
                "untouched."
            ),
        )

    def handle(self, *args, **options):
        realm = options["realm"].strip()
        if not realm:
            raise CommandError("Realm name cannot be empty.")

        frontend_origin = options["frontend_origin"].rstrip("/")
        backend_base_url = options["backend_base_url"].rstrip("/")
        self.reset_password_allowed = options["reset_password_allowed"]
        self.account_theme = options["account_theme"]

        try:
            users = json.loads(options["users_json"])
        except json.JSONDecodeError as e:
            raise CommandError(f"Invalid --users-json: {e}")

        logger.info("Creating Keycloak realm '%s'", realm)

        kc_admin = kc_adm_client_from_settings()

        try:
            token = kc_admin.auth(
                username=settings.KEYCLOAK_ADMIN_USERNAME,
                password=settings.KEYCLOAK_ADMIN_PASSWORD,
            )
        except KeycloakError as exc:
            raise CommandError(
                f"Failed to authenticate against Keycloak admin API: {exc}"
            ) from exc

        try:
            if kc_admin.realm_exists(token, realm):
                self.stdout.write(
                    self.style.WARNING(
                        f"Realm '{realm}' already exists - updating realm settings."
                    )
                )
                self._update_realm(kc_admin, token, realm)
            else:
                self._create_realm(kc_admin, token, realm)

            # Ensure components exist even if realm existed
            self._ensure_roles(kc_admin, token, realm)
            self._ensure_openstream_client(
                kc_admin,
                token,
                realm,
                frontend_origin=frontend_origin,
                backend_base_url=backend_base_url,
            )
            self._ensure_users(kc_admin, token, realm, users)

        except KeycloakError as exc:
            raise CommandError(str(exc)) from exc

        self.stdout.write(self.style.SUCCESS(f"Realm '{realm}' setup complete."))

    def _optional_realm_settings(self):
        """Realm settings that are only sent when a caller explicitly asked for them.

        This command runs on every container start (see docker/entrypoint.sh) and
        the realm config may list realms we don't own, so anything omitted here
        keeps whatever the realm already has rather than being reasserted.

        That matters most for resetPasswordAllowed: recovery acts on the *local*
        Keycloak account, so enabling it on a realm that brokers an external IdP
        (SAML/OIOSAML) would let a federated user set a local password and sign in
        without the IdP, bypassing whatever assurance level it enforces. It also
        opens /login-actions/reset-credentials, reachable by URL even when the
        login page hides the link.
        """
        settings_payload = {}

        if self.reset_password_allowed is not None:
            settings_payload["resetPasswordAllowed"] = self.reset_password_allowed

        if self.account_theme is not None:
            settings_payload["accountTheme"] = self.account_theme

        return settings_payload

    def _create_realm(self, kc_admin, token, realm: str):
        smtp_server = self._get_smtp_server_config()
        kc_admin.create_realm(
            token,
            {
                "realm": realm,
                "displayName": realm,
                "displayNameHtml": realm,
                "enabled": True,
                "loginWithEmailAllowed": True,
                "registrationAllowed": False,
                # The username is the key OpenStream matches a Keycloak identity
                # on, so letting users rewrite it would detach them from their
                # memberships. Keycloak defaults this to false; set explicitly so
                # the guarantee is visible. Not asserted in _update_realm — see
                # _optional_realm_settings for why we don't force realm settings.
                "editUsernameAllowed": False,
                "smtpServer": smtp_server,
                **self._optional_realm_settings(),
            },
        )
        logger.info("Realm '%s' created", realm)

    def _update_realm(self, kc_admin, token, realm: str):
        smtp_server = self._get_smtp_server_config()
        kc_admin.update_realm(
            token,
            realm,
            {
                "smtpServer": smtp_server,
                **self._optional_realm_settings(),
            },
        )
        logger.info("Realm '%s' settings updated", realm)

    def _get_smtp_server_config(self):
        return {
            "host": settings.EMAIL_HOST,
            "port": str(settings.EMAIL_PORT),
            "from": settings.DEFAULT_FROM_EMAIL,
            "auth": (
                "true"
                if settings.EMAIL_HOST_USER and settings.EMAIL_HOST_PASSWORD
                else "false"
            ),
            "user": settings.EMAIL_HOST_USER,
            "password": settings.EMAIL_HOST_PASSWORD,
            "ssl": "false",
            "starttls": str(settings.EMAIL_USE_TLS).lower(),
        }

    def _ensure_roles(self, kc_admin, token, realm: str):
        roles = [
            {
                "name": settings.OSAUTH_ORG_MEMBERSHIP_ORG_ADMIN,
                "description": "Organisation administrator",
            },
            {
                "name": settings.OSAUTH_ORG_MEMBERSHIP_ORG_USER,
                "description": "Organisation user",
            },
        ]

        for role in roles:
            if kc_admin.realm_role_exists(token, realm, role["name"]):
                logger.info("Role '%s' already present", role["name"])
                continue

            kc_admin.create_realm_role(token, realm, role)
            logger.info("Role '%s' created", role["name"])

    def _ensure_users(self, kc_admin, token, realm: str, users: list):
        role_map = {
            "org_admin": settings.OSAUTH_ORG_MEMBERSHIP_ORG_ADMIN,
            "org_user": settings.OSAUTH_ORG_MEMBERSHIP_ORG_USER,
        }
        for user in users:
            self._create_and_assign_user(
                kc_admin,
                token,
                realm,
                username=user["username"],
                password=user["password"],
                role_name=role_map.get(user["role"], user["role"]),
                first_name=user.get("first_name", ""),
                last_name=user.get("last_name", ""),
            )

    def _create_and_assign_user(
        self,
        kc_admin,
        token,
        realm: str,
        username: str,
        password: str,
        role_name: str,
        first_name: str,
        last_name: str,
    ):
        user_id = None

        user_payload = {
            "username": username,
            "enabled": True,
            "emailVerified": True,
            "firstName": first_name,
            "lastName": last_name,
            "email": f"{username}@example.com",
            "credentials": [
                {
                    "type": "password",
                    "value": password,
                    "temporary": False,
                }
            ],
        }

        # 1. Try to create user
        try:
            user_id = kc_admin.create_user(token, realm, user_payload)
            logger.info("User '%s' created", username)
        except Exception as e:
            # Fallback if user exists
            logger.info("User '%s' might exist, attempting to find...", username)
            try:
                existing_users = kc_admin.get_users(
                    token, realm, {"username": username}
                )
                if existing_users:
                    user_id = existing_users[0]["id"]
                    logger.info("User '%s' found", username)
            except AttributeError:
                logger.warning(
                    "SKIPPING USER '%s': 'get_users' method missing in client.",
                    username,
                )
                return

        if not user_id:
            logger.error("Could not obtain ID for user '%s', skipping.", username)
            return

        # 2. Get Role Representation
        role_rep = kc_admin.get_realm_role(token, realm, role_name)
        if not role_rep:
            logger.error(
                "Role '%s' not found, cannot assign to user '%s'.", role_name, username
            )
            return

        # 3. Assign Role
        try:
            kc_admin.add_realm_role_to_user(token, realm, user_id, role_rep)
            logger.info("Role '%s' assigned to user '%s'", role_name, username)
        except Exception:
            logger.info(
                "Role assignment logic finished for '%s' (might already have role).",
                username,
            )

    def _ensure_openstream_client(
        self,
        kc_admin,
        token,
        realm: str,
        frontend_origin: str,
        backend_base_url: str,
    ):
        client_id = "openstream-api"
        if kc_admin.client_exists(token, realm, client_id):
            logger.info("Client '%s' already present", client_id)
            return

        client_config = {
            "clientId": client_id,
            "name": "OpenStream API",
            "rootUrl": backend_base_url,
            "adminUrl": backend_base_url,
            "baseUrl": backend_base_url,
            "enabled": True,
            "protocol": "openid-connect",
            "publicClient": True,
            "standardFlowEnabled": True,
            "directAccessGrantsEnabled": False,
            "implicitFlowEnabled": False,
            "serviceAccountsEnabled": False,
            "frontchannelLogout": False,
            "redirectUris": [
                f"{frontend_origin}/*",
                f"{backend_base_url}/*",
            ],
            "webOrigins": ["/*"],
            "attributes": {
                "post.logout.redirect.uris": "+",
                "realm_client": "false",
                "oidc.ciba.grant.enabled": "false",
                "backchannel.logout.session.required": "true",
                "backchannel.logout.revoke.offline.tokens": "false",
            },
            "protocolMappers": [
                {
                    "name": "OpenStream Realm Roles",
                    "protocol": "openid-connect",
                    "protocolMapper": "oidc-usermodel-realm-role-mapper",
                    "consentRequired": False,
                    "config": {
                        "multivalued": "true",
                        "userinfo.token.claim": "true",
                        "id.token.claim": "true",
                        "access.token.claim": "true",
                        "claim.name": "realm_access.roles",
                        "jsonType.label": "String",
                    },
                }
            ],
            "defaultClientScopes": [
                "web-origins",
                "acr",
                "roles",
                "profile",
                "basic",
                "email",
            ],
            "optionalClientScopes": [
                "address",
                "phone",
                "offline_access",
                "organization",
                "microprofile-jwt",
            ],
            "fullScopeAllowed": True,
        }

        kc_admin.create_client(token, realm, client_config)
        logger.info("Client '%s' created", client_id)

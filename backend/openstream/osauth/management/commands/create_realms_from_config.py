import json
from logging import getLogger

from django.contrib.auth.models import User
from django.core.exceptions import ValidationError
from django.core.management import call_command
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from app.models import Branch, Organisation, OrganisationMembership, SubOrganisation
from app.views.organisation import ensure_shared_assets_branch

logger = getLogger("django.management.cmd")

_VALID_KC_ROLES = {"org_admin", "org_user"}
_VALID_DJANGO_ROLES = {r.value for r in OrganisationMembership.Role}


class Command(BaseCommand):
    help = "Create Keycloak realms and Django organisations from a JSON config file."

    def add_arguments(self, parser):
        parser.add_argument(
            "config_file",
            type=str,
            help="Path to a JSON file containing an array of realm config objects.",
        )

    def handle(self, *args, **options):
        config_file = options["config_file"]
        try:
            with open(config_file) as f:
                realms = json.load(f)
        except FileNotFoundError:
            raise CommandError(f"Config file not found: {config_file}")
        except json.JSONDecodeError as e:
            raise CommandError(f"Invalid JSON in config file: {e}")

        if not isinstance(realms, list):
            raise CommandError("Config file must be a JSON array of realm objects.")

        for i, realm_config in enumerate(realms):
            if not isinstance(realm_config, dict):
                raise CommandError(f"Realm at index {i} must be a JSON object.")

            uri = realm_config.get("uri", "").strip()
            if not uri:
                raise CommandError(
                    f"Realm at index {i} is missing required 'uri' field."
                )

            name = realm_config.get("name", uri)
            users = self._build_user_list(uri, realm_config)

            # Only realms that say so get Keycloak's password-recovery flow. Left
            # unset the realm keeps whatever it has, so adding an SSO customer here
            # (for their org/suborg/branch structure) can't hand their federated
            # users a local password. See create_keycloak_realm._optional_realm_settings.
            extra_options = {}
            if "reset_password" in realm_config:
                reset_password = realm_config["reset_password"]
                if not isinstance(reset_password, bool):
                    raise CommandError(
                        f"Realm '{uri}': 'reset_password' must be true or false,"
                        f" got {reset_password!r}."
                    )
                extra_options["reset_password_allowed"] = reset_password

            if "account_theme" in realm_config:
                account_theme = realm_config["account_theme"]
                if not isinstance(account_theme, str) or not account_theme.strip():
                    raise CommandError(
                        f"Realm '{uri}': 'account_theme' must be a non-empty string,"
                        f" got {account_theme!r}."
                    )
                extra_options["account_theme"] = account_theme.strip()

            self.stdout.write(f"Setting up realm '{uri}'...")
            call_command(
                "create_keycloak_realm",
                uri,
                users_json=json.dumps(
                    [
                        {
                            "username": u["username"],
                            "password": u["password"],
                            "role": u["kc_role"],
                            "first_name": u.get("first_name", ""),
                            "last_name": u.get("last_name", ""),
                        }
                        for u in users
                    ]
                ),
                stdout=self.stdout,
                stderr=self.stderr,
                **extra_options,
            )

            with transaction.atomic():
                org = self._setup_organisation(uri, name, realm_config)
                self._setup_memberships(org, users)

    def _setup_organisation(self, uri, name, realm_config):
        org, created = Organisation.objects.get_or_create(
            uri_name=uri, defaults={"name": name}
        )
        if not created and org.name != name:
            org.name = name
            org.save()
        logger.info(
            "Organisation '%s' %s", uri, "created" if created else "already exists"
        )

        # Global suborg/branch are always created — needed by admin functions.
        global_suborg, _ = SubOrganisation.objects.get_or_create(
            organisation=org, name="Global"
        )
        Branch.objects.get_or_create(suborganisation=global_suborg, name="Global")

        for suborg_config in realm_config.get("suborganisations", []):
            suborg_name = suborg_config.get("name", "").strip()
            if not suborg_name:
                raise CommandError(
                    f"A suborganisation in realm '{uri}' is missing 'name'."
                )

            suborg, suborg_created = SubOrganisation.objects.get_or_create(
                organisation=org, name=suborg_name
            )
            logger.info(
                "SubOrganisation '%s' %s",
                suborg_name,
                "created" if suborg_created else "already exists",
            )

            # Every suborganisation needs exactly one shared-assets branch (for
            # shared media and templates), mirroring the UI's suborg-creation
            # flow. Idempotent, so it also repairs suborgs created before this.
            ensure_shared_assets_branch(suborg)

            for branch_name in suborg_config.get("branches", []):
                if not str(branch_name).strip():
                    raise CommandError(
                        f"Empty branch name in suborganisation"
                        f" '{suborg_name}' of realm '{uri}'."
                    )
                _, branch_created = Branch.objects.get_or_create(
                    suborganisation=suborg, name=str(branch_name).strip()
                )
                logger.info(
                    "Branch '%s/%s' %s",
                    suborg_name,
                    branch_name,
                    "created" if branch_created else "already exists",
                )

        return org

    def _setup_memberships(self, org, users):
        for user_config in users:
            roles = user_config.get("roles", [])
            if not roles:
                continue

            username = user_config["username"]
            django_user, created = User.objects.get_or_create(
                username=username,
                defaults={
                    "first_name": user_config.get("first_name", ""),
                    "last_name": user_config.get("last_name", ""),
                    "email": f"{username}@example.com",
                },
            )
            if created:
                django_user.set_password(user_config["password"])
                django_user.save()
                logger.info("Django user '%s' created", username)

            for role_config in roles:
                role = role_config["role"]
                suborg = None
                branch = None

                if suborg_name := role_config.get("suborganisation"):
                    try:
                        suborg = SubOrganisation.objects.get(
                            organisation=org, name=suborg_name
                        )
                    except SubOrganisation.DoesNotExist:
                        raise CommandError(
                            f"User '{username}': suborganisation '{suborg_name}'"
                            f" not found in '{org.uri_name}'."
                        )

                if branch_name := role_config.get("branch"):
                    if suborg is None:
                        raise CommandError(
                            f"User '{username}':"
                            " 'branch' requires 'suborganisation' to be set."
                        )
                    try:
                        branch = Branch.objects.get(
                            suborganisation=suborg, name=branch_name
                        )
                    except Branch.DoesNotExist:
                        raise CommandError(
                            f"User '{username}': branch '{branch_name}'"
                            f" not found in '{suborg_name}'."
                        )

                try:
                    _, membership_created = (
                        OrganisationMembership.objects.get_or_create(
                            user=django_user,
                            organisation=(
                                org
                                if role != OrganisationMembership.Role.SUPER_ADMIN
                                else None
                            ),
                            suborganisation=suborg,
                            branch=branch,
                            defaults={"role": role},
                        )
                    )
                except ValidationError as e:
                    raise CommandError(
                        f"Invalid membership for user '{username}' (role={role}): {e}"
                    )
                logger.info(
                    "Membership %s → role=%s suborg=%s branch=%s %s",
                    username,
                    role,
                    suborg_name if suborg else "-",
                    branch_name if branch else "-",
                    "created" if membership_created else "already exists",
                )

    def _build_user_list(self, uri, realm_config):
        users = []
        for user in realm_config.get("users", []):
            missing = [
                k for k in ("username", "password", "kc_role") if not user.get(k)
            ]
            if missing:
                raise CommandError(
                    f"User in realm '{uri}' is missing required field(s):"
                    f" {', '.join(missing)}"
                )
            if user["kc_role"] not in _VALID_KC_ROLES:
                raise CommandError(
                    f"Unknown kc_role '{user['kc_role']}' for user"
                    f" '{user['username']}' in realm '{uri}'."
                    f" Valid kc_roles: {', '.join(sorted(_VALID_KC_ROLES))}"
                )
            for role_config in user.get("roles", []):
                if not role_config.get("role"):
                    raise CommandError(
                        f"A roles entry for user '{user['username']}'"
                        f" in realm '{uri}' is missing 'role'."
                    )
                if role_config["role"] not in _VALID_DJANGO_ROLES:
                    raise CommandError(
                        f"Unknown role '{role_config['role']}' for user"
                        f" '{user['username']}' in realm '{uri}'."
                        f" Valid roles: {', '.join(sorted(_VALID_DJANGO_ROLES))}"
                    )
            users.append(user)
        return users

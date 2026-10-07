import json
import uuid
from logging import getLogger

from django.conf import settings
from django.contrib.auth.models import User
from django.core.exceptions import ValidationError
from django.core.management import call_command
from django.core.management.base import BaseCommand, CommandError
from django.db import IntegrityError, transaction
from django.db.models import Q

from app.models import (
    Branch,
    DisplayWebsite,
    DisplayWebsiteGroup,
    EmergencySlideshow,
    Organisation,
    OrganisationMembership,
    Slideshow,
    SlideshowPlayerAPIKey,
    SlideshowVersion,
    SubOrganisation,
)
from app.views.organisation import ensure_shared_assets_branch
from osauth.keycloak import KeycloakError, kc_adm_client_from_settings
from osauth.utils import (
    attach_keycloak_uuid,
    create_user_with_available_username,
)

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

            if realm_config.get("context_handler_realm"):
                self._setup_context_handler_realm(uri, realm_config)
                continue

            if uri == settings.KEYCLOAK_CONTEXT_HANDLER_REALM:
                raise CommandError(
                    f"'{uri}' is the Context Handler realm and cannot be an"
                    " organisation. Mark its entry with"
                    ' "context_handler_realm": true instead.'
                )

            name = realm_config.get("name", uri)
            org_fields = self._build_organisation_fields(uri, realm_config)
            users = self._build_user_list(uri, realm_config)

            # A Context Handler managed organisation has no realm of its own:
            # its users sign in through the shared Context Handler realm and get
            # their roles from the privilege list. There is nothing to create in
            # Keycloak and no one to seed.
            if org_fields.get("context_handler_managed"):
                if users:
                    raise CommandError(
                        f"Realm '{uri}' is Context Handler managed, so it cannot"
                        " seed 'users': they sign in through"
                        f" '{settings.KEYCLOAK_CONTEXT_HANDLER_REALM}'."
                    )
                self.stdout.write(
                    f"Setting up Context Handler managed organisation '{uri}'..."
                )
                with transaction.atomic():
                    self._setup_organisation(uri, name, realm_config, org_fields)
                continue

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

            # Resolved before the transaction opens so no Keycloak round-trip
            # happens while it is held.
            kc_subs = self._fetch_keycloak_subs(uri, users)

            with transaction.atomic():
                org = self._setup_organisation(uri, name, realm_config, org_fields)
                self._setup_memberships(org, users, kc_subs)

    def _setup_context_handler_realm(self, uri, realm_config):
        """Create the realm shared by every Context Handler managed organisation.

        Only the realm and OpenStream's client: it belongs to no organisation,
        and its users come from Context Handler, so there are none to seed.
        """
        if uri != settings.KEYCLOAK_CONTEXT_HANDLER_REALM:
            raise CommandError(
                f"Realm '{uri}' is marked as the Context Handler realm, but the"
                f" Context Handler realm is"
                f" '{settings.KEYCLOAK_CONTEXT_HANDLER_REALM}'."
            )

        unexpected = sorted(set(realm_config) - {"uri", "context_handler_realm"})
        if unexpected:
            raise CommandError(
                f"The Context Handler realm '{uri}' takes no organisation"
                f" settings, but has: {', '.join(unexpected)}."
            )

        self.stdout.write(f"Setting up Context Handler realm '{uri}'...")
        call_command(
            "create_keycloak_realm",
            uri,
            stdout=self.stdout,
            stderr=self.stderr,
        )

    def _build_organisation_fields(self, uri, realm_config):
        """The Organisation fields this entry sets, validated.

        A field left out of the entry is left out here too, so it keeps whatever
        the organisation already has rather than being reset on every start.
        """
        fields = {}

        if "organisation_number" in realm_config:
            number = realm_config["organisation_number"]
            if not isinstance(number, str) or not number.strip():
                raise CommandError(
                    f"Realm '{uri}': 'organisation_number' must be a non-empty"
                    f" string, got {number!r}."
                )
            fields["organisation_number"] = number.strip()

        if "context_handler_managed" in realm_config:
            managed = realm_config["context_handler_managed"]
            if not isinstance(managed, bool):
                raise CommandError(
                    f"Realm '{uri}': 'context_handler_managed' must be true or"
                    f" false, got {managed!r}."
                )
            fields["context_handler_managed"] = managed

            # Mirrors the context_handler_org_has_organisation_number check
            # constraint, so a bad entry fails with a readable message instead
            # of an IntegrityError.
            if managed and "organisation_number" not in fields:
                raise CommandError(
                    f"Realm '{uri}' is Context Handler managed, so it needs an"
                    " 'organisation_number'."
                )

        return fields

    def _setup_organisation(self, uri, name, realm_config, org_fields):
        desired = {"name": name, **org_fields}
        try:
            org, created = Organisation.objects.get_or_create(
                uri_name=uri, defaults=desired
            )
            changed = [f for f, v in desired.items() if getattr(org, f) != v]
            if changed:
                for field in changed:
                    setattr(org, field, desired[field])
                org.save(update_fields=changed)
        except IntegrityError as e:
            # Most likely an organisation_number another organisation holds.
            raise CommandError(f"Organisation '{uri}' could not be saved: {e}")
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

            for branch_config in suborg_config.get("branches", []):
                # A branch is either a plain name string, or a JSON object when
                # it also needs pre-created display groups/displays.
                if isinstance(branch_config, str):
                    branch_config = {"name": branch_config}
                elif not isinstance(branch_config, dict):
                    raise CommandError(
                        f"A branch in suborganisation '{suborg_name}' of realm"
                        f" '{uri}' must be a string or a JSON object."
                    )

                branch_name = str(branch_config.get("name", "")).strip()
                if not branch_name:
                    raise CommandError(
                        f"Empty branch name in suborganisation"
                        f" '{suborg_name}' of realm '{uri}'."
                    )
                branch, branch_created = Branch.objects.get_or_create(
                    suborganisation=suborg, name=branch_name
                )
                logger.info(
                    "Branch '%s/%s' %s",
                    suborg_name,
                    branch_name,
                    "created" if branch_created else "already exists",
                )

                if api_key := branch_config.get("api_key"):
                    self._set_branch_api_key(uri, suborg_name, branch, api_key)

                self._setup_display_groups(uri, suborg_name, branch, branch_config)
                self._setup_blank_slideshows(uri, suborg_name, branch, branch_config)

                if branch_config.get("demo_emergency_slideshow"):
                    self._setup_demo_emergency_slideshow(uri, suborg_name, branch)

        return org

    def _set_branch_api_key(self, uri, suborg_name, branch, api_key):
        try:
            key = uuid.UUID(str(api_key))
        except ValueError:
            raise CommandError(
                f"Branch '{suborg_name}/{branch.name}' in realm '{uri}':"
                f" 'api_key' must be a valid UUID, got {api_key!r}."
            )

        # SlideshowPlayerAPIKey.key is unique, so a value reused across seeded
        # branches would otherwise fail with a raw IntegrityError.
        try:
            SlideshowPlayerAPIKey.objects.update_or_create(
                branch=branch, defaults={"key": key}
            )
        except IntegrityError:
            raise CommandError(
                f"Branch '{suborg_name}/{branch.name}' in realm '{uri}':"
                f" 'api_key' {api_key!r} is already used by another branch."
            )
        logger.info(
            "API key for branch '%s/%s' set to %s", suborg_name, branch.name, key
        )

    def _create_demo_slideshow(self, branch, name, is_emergency=False):
        """A one-slide slideshow with a text box, published so it renders.

        Screens only ever read `Slideshow.published_version`, not the live
        `slideshow_data` (see SlideshowPublishAPIView), so the demo content
        needs a published `SlideshowVersion` to actually show up on a display.
        """
        text = f"<p>{name}</p>"
        slideshow_data = {
            "slides": [
                {
                    "id": str(uuid.uuid4()),
                    "name": "Slide 1",
                    "duration": 5,
                    "backgroundColor": "#ffffff",
                    "elements": [
                        {
                            "id": str(uuid.uuid4()),
                            "type": "tiptap-textbox",
                            "tiptapContent": text,
                            "text": text,
                            "gridX": 10,
                            "gridY": 10,
                            "gridWidth": 1056,
                            "gridHeight": 189,
                            "border": False,
                            "backgroundColor": "transparent",
                            "fontFamily": "Arial",
                            "fontSize": "40",
                            "lineHeight": "1.2",
                            "textColor": "#000000",
                            "textAlign": "left",
                            "verticalAlign": "top",
                            "zIndex": 1,
                            "originSlideIndex": 0,
                            "isLocked": False,
                            "isHidden": False,
                        }
                    ],
                }
            ]
        }

        slideshow = Slideshow.objects.create(
            name=name,
            branch=branch,
            is_emergency_slideshow=is_emergency,
            slideshow_data=slideshow_data,
        )
        version = SlideshowVersion.objects.create(
            slideshow=slideshow,
            name=slideshow.name,
            mode=slideshow.mode,
            preview_width=slideshow.preview_width,
            preview_height=slideshow.preview_height,
            slideshow_data=slideshow.slideshow_data,
        )
        slideshow.published_version = version
        slideshow.save(update_fields=["published_version"])
        logger.info("Demo slideshow created and published: '%s'", name)
        return slideshow

    def _create_blank_slideshow(self, branch, name):
        """A one-slide slideshow with an empty slide, published so it renders.

        Screens only ever read `Slideshow.published_version`, not the live
        `slideshow_data` (see SlideshowPublishAPIView), so the seeded content
        needs a published `SlideshowVersion` to actually show up on a display.
        """
        slideshow_data = {
            "slides": [
                {
                    "id": str(uuid.uuid4()),
                    "name": "Slide 1",
                    "duration": 5,
                    "backgroundColor": "#ffffff",
                    "elements": [],
                }
            ]
        }

        slideshow = Slideshow.objects.create(
            name=name,
            branch=branch,
            slideshow_data=slideshow_data,
        )
        version = SlideshowVersion.objects.create(
            slideshow=slideshow,
            name=slideshow.name,
            mode=slideshow.mode,
            preview_width=slideshow.preview_width,
            preview_height=slideshow.preview_height,
            slideshow_data=slideshow.slideshow_data,
        )
        slideshow.published_version = version
        slideshow.save(update_fields=["published_version"])
        logger.info("Blank slideshow created and published: '%s'", name)
        return slideshow

    def _setup_blank_slideshows(self, uri, suborg_name, branch, branch_config):
        for slideshow_name in branch_config.get("slideshows", []):
            slideshow_name = str(slideshow_name).strip()
            if not slideshow_name:
                raise CommandError(
                    f"Empty slideshow name in branch '{suborg_name}/{branch.name}'"
                    f" of realm '{uri}'."
                )

            if Slideshow.objects.filter(branch=branch, name=slideshow_name).exists():
                logger.info(
                    "Slideshow '%s/%s' already exists", branch.name, slideshow_name
                )
                continue

            self._create_blank_slideshow(branch, slideshow_name)

    def _setup_display_groups(self, uri, suborg_name, branch, branch_config):
        for group_config in branch_config.get("display_groups", []):
            group_name = str(group_config.get("name", "")).strip()
            if not group_name:
                raise CommandError(
                    f"A display group in branch '{suborg_name}/{branch.name}'"
                    f" of realm '{uri}' is missing 'name'."
                )

            group = DisplayWebsiteGroup.objects.filter(
                branch=branch, name=group_name
            ).first()
            if group is None:
                # A group must always have a default slideshow or playlist
                # (DisplayWebsiteGroup.clean()); an empty one is created here
                # purely to satisfy that constraint for seeded environments,
                # unless 'demo_slideshow' asks for one with actual content.
                if group_config.get("demo_slideshow"):
                    default_slideshow = self._create_demo_slideshow(
                        branch, f"{group_name} (demo)"
                    )
                else:
                    default_slideshow, _ = Slideshow.objects.get_or_create(
                        branch=branch, name=f"{group_name} (default)"
                    )
                group = DisplayWebsiteGroup.objects.create(
                    branch=branch,
                    name=group_name,
                    default_slideshow=default_slideshow,
                )
                logger.info(
                    "DisplayWebsiteGroup '%s/%s' created", branch.name, group_name
                )
            else:
                logger.info(
                    "DisplayWebsiteGroup '%s/%s' already exists",
                    branch.name,
                    group_name,
                )

            for display_name in group_config.get("displays", []):
                display_name = str(display_name).strip()
                if not display_name:
                    raise CommandError(
                        f"Empty display name in display group '{group_name}'"
                        f" of branch '{suborg_name}/{branch.name}' in realm '{uri}'."
                    )
                _, display_created = DisplayWebsite.objects.get_or_create(
                    branch=branch,
                    name=display_name,
                    defaults={"display_website_group": group},
                )
                logger.info(
                    "DisplayWebsite '%s/%s' %s",
                    group_name,
                    display_name,
                    "created" if display_created else "already exists",
                )

    def _setup_demo_emergency_slideshow(self, uri, suborg_name, branch):
        # An emergency slideshow only ever takes effect on the display groups
        # it's linked to, so a branch needs at least one to seed a demo for.
        groups = list(DisplayWebsiteGroup.objects.filter(branch=branch))
        if not groups:
            raise CommandError(
                f"Branch '{suborg_name}/{branch.name}' in realm '{uri}' has"
                " 'demo_emergency_slideshow' set but no display groups to attach"
                " it to. Add a 'display_groups' entry to the branch first."
            )

        slideshow = Slideshow.objects.filter(
            branch=branch, name="Demo Emergency Slideshow"
        ).first()
        if slideshow is None:
            slideshow = self._create_demo_slideshow(
                branch, "Demo Emergency Slideshow", is_emergency=True
            )

        # is_active is never set to True here or touched on an existing row --
        # this only ever seeds a dormant demo, never a live emergency.
        emergency, emergency_created = EmergencySlideshow.objects.get_or_create(
            slideshow=slideshow, defaults={"is_active": False}
        )
        emergency.display_website_groups.set(groups)
        logger.info(
            "Demo emergency slideshow for branch '%s/%s' %s (inactive)",
            suborg_name,
            branch.name,
            "created" if emergency_created else "already exists",
        )

    def _fetch_keycloak_subs(self, realm, users):
        """Map each seeded username to its Keycloak id in `realm`.

        The Keycloak users were just created by `create_keycloak_realm`, but it
        does not report their ids back, so they are read here — the local account
        has to be tied to a specific Keycloak identity rather than to a username,
        which is only unique within one realm.
        """
        kc_adm_client = kc_adm_client_from_settings()
        try:
            token = kc_adm_client.auth(
                settings.KEYCLOAK_ADMIN_USERNAME, settings.KEYCLOAK_ADMIN_PASSWORD
            )
        except KeycloakError as e:
            raise CommandError(f"Keycloak admin authentication failed: {e}")

        subs = {}
        for user_config in users:
            username = user_config["username"]
            try:
                found = kc_adm_client.get_users(
                    token, realm, query={"username": username, "exact": "true"}
                )
            except KeycloakError as e:
                raise CommandError(
                    f"realm '{realm}': looking up Keycloak user"
                    f" '{username}' failed: {e}"
                )

            # `exact` is ignored by older Keycloak versions, which substring-match
            # instead, so the comparison is repeated here.
            exact = [
                u
                for u in found
                if (u.get("username") or "").lower() == username.lower() and u.get("id")
            ]
            if len(exact) != 1:
                raise CommandError(
                    f"realm '{realm}': expected exactly one Keycloak user named"
                    f" '{username}', found {len(exact)}. Refusing to seed a Django"
                    " account that is not tied to a specific Keycloak identity."
                )

            subs[username] = exact[0]["id"]

        return subs

    def _setup_memberships(self, org, users, kc_subs):
        for user_config in users:
            roles = user_config.get("roles", [])
            if not roles:
                continue

            username = user_config["username"]
            django_user = self._resolve_seeded_user(org, user_config, kc_subs[username])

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

    def _resolve_seeded_user(self, org, user_config, sub):
        """The Django account for a seeded Keycloak user, tied to its Keycloak id.

        `get_or_create(username=...)` was wrong here: usernames are unique only
        within a Keycloak realm, so seeding two realms that each list an
        `anders.jensen` handed the second one the first's Django account,
        manufacturing that cross-tenant account sharing before anyone had even
        signed in.
        """
        realm = org.uri_name
        username = user_config["username"]

        django_user = User.objects.filter(userextended__kc_uuid=sub).first()
        if django_user:
            return django_user

        # Adopt an account seeded before Keycloak ids were recorded, but only
        # when it is unambiguously this realm's: right username, already a member
        # of this organisation, and not already claimed by another identity.
        # Another realm's same-named user fails the membership test and so gets
        # its own account below instead of taking this one over.
        django_user = (
            User.objects.filter(
                Q(userextended__kc_uuid__isnull=True) | Q(userextended__isnull=True),
                username=username,
                organisation_memberships__organisation=org,
            )
            .distinct()
            .first()
        )
        if django_user:
            attach_keycloak_uuid(django_user, sub)
            logger.info(
                "Django user '%s' linked to %s:%s", django_user.username, realm, sub
            )
            return django_user

        django_user = create_user_with_available_username(
            username,
            realm,
            first_name=user_config.get("first_name", ""),
            last_name=user_config.get("last_name", ""),
            email=f"{username}@example.com",
        )
        django_user.set_password(user_config["password"])
        django_user.save(update_fields=["password"])
        attach_keycloak_uuid(django_user, sub)

        if django_user.username != username:
            self.stdout.write(
                self.style.WARNING(
                    f"  '{username}' is already taken by another realm's user;"
                    f" seeded as '{django_user.username}'"
                )
            )
        logger.info(
            "Django user '%s' created for %s:%s", django_user.username, realm, sub
        )
        return django_user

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

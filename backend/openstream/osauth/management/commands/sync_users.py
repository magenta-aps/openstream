# SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
# SPDX-License-Identifier: AGPL-3.0-only

from datetime import datetime
import math
from logging import getLogger
import secrets
import textwrap
from typing import Dict, List
from django.conf import settings
from django.contrib.auth.models import User
from django.core.mail import send_mail
from django.core.management import BaseCommand

from app.models import OrganisationMembership
from osauth.keycloak import (
    KeycloakAdminClient,
    KeycloakError,
    TokenResponse,
    UserRepresentation,
    kc_client_from_settings,
)

logger = getLogger("django.management.cmd")


def get_user_sync_password_reset_mail_template(
    user: UserRepresentation, temporary_password: str
):
    return textwrap.dedent(
        f"""\
        Hello {user.first_name or user.username},

        Your user at OpenStream has successfully been migrated to the new authentication system at: {datetime.now().strftime('%Y-%m-%d %H:%M:%S')}

        Since we can't migrate passwords due to security, we now ask you to reset your password in the new system.

        We have generated a temporary password you can log in with, but you will be asked to change it immediately.

        Your temporary password is:
        {temporary_password}

        Best regards,
        OpenStream Team
    """
    )


class Command(BaseCommand):
    verbose = False
    dry_run = False
    batch_size = 100
    compare_field = "username"

    def __init__(self, **kwargs):
        super().__init__(**kwargs)
        self.kc_client = kc_client_from_settings()
        self.kc_adm = KeycloakAdminClient(
            host=settings.KEYCLOAK_HOST,
            port=settings.KEYCLOAK_PORT,
            client_id="admin-cli",
        )

    def add_arguments(self, parser):
        parser.add_argument(
            "--verbose",
            action="store_true",
            help="Print all INFO logs.",
        )
        parser.add_argument(
            "--dry_run",
            action="store_true",
            help="Prevent actual changes and just show what will happen.",
        )
        parser.add_argument(
            "--batch_size",
            type=int,
            default=self.batch_size,
            help=f"Number of users to process per batch (default: {self.batch_size}).",
        )
        parser.add_argument(
            "--compare_field",
            type=str,
            default=self.compare_field,
            help=f"What user-field to use for getting Keycloak user equivilent (default: {self.batch_size}).",
        )

    def signin_keycloak_admin(self) -> TokenResponse:
        return self.kc_adm.auth(
            username=settings.KEYCLOAK_ADMIN_CLIENT_ID,
            password=settings.KEYCLOAK_ADMIN_CLIENT_SECRET,
        )

    def get_keycloak_users(self):
        kc_token = self.signin_keycloak_admin()
        kc_users_count = self.kc_adm.count_realm_users(
            kc_token, settings.KEYCLOAK_REALM
        )

        logger.info(f"  - Total: {kc_users_count}")

        kc_users = self.kc_adm.list_realm_users(kc_token, settings.KEYCLOAK_REALM)

    def send_password_reset_mail(self, user: UserRepresentation):
        from_email = settings.DEFAULT_FROM_EMAIL
        recipient_list = [user.email]

        send_mail(
            subject="Reset password - OpenStream User migration",
            message=get_user_sync_password_reset_mail_template(
                user, "magenta-testtest"
            ),
            from_email=from_email,
            recipient_list=recipient_list,
            fail_silently=False,
        )

    def get_django_users(
        self, kc_users: List[UserRepresentation], django_users_total: int
    ):
        users_to_create: List[User] = []
        users_to_update: List[User] = []

        num_batches = math.ceil(django_users_total / self.batch_size)
        for batch_index in range(num_batches):
            start = batch_index * self.batch_size
            end = start + self.batch_size
            users = User.objects.all().order_by("id")[start:end]

            if self.verbose:
                self.stdout.write(
                    f"Processing batch {batch_index + 1}/{num_batches} "
                    f"({len(users)} users)"
                )

            for user in users:
                if self.verbose:
                    logger.info(f"  - {user.username}")

                kc_user_equivilent = next(
                    (
                        kc_user
                        for kc_user in kc_users
                        if kc_user.username == user.username
                    ),
                    None,
                )

                if not kc_user_equivilent:
                    users_to_create.append(user)
                    continue

                # TODO: Check if user needs to be updated

        return users_to_create, users_to_update

    def get_django_user_org_memberships(
        self, user: User
    ) -> tuple[bool, List[int], List[int], List[int], List[int]]:
        user_memberships = OrganisationMembership.objects.filter(user=user)
        return (
            user_memberships.filter(role="super_admin").count() > 0,
            list(
                user_memberships.filter(role="org_admin").values_list("id", flat=True)
            ),
            list(
                user_memberships.filter(role="suborg_admin").values_list(
                    "id", flat=True
                )
            ),
            list(
                user_memberships.filter(role="branch_admin").values_list(
                    "id", flat=True
                )
            ),
            list(user_memberships.filter(role="employee").values_list("id", flat=True)),
        )

    def handle(self, *args, **options):
        logger.info("Sync Users Management Command")
        logger.info("-----------------------------")
        self.verbose = options["verbose"]
        self.dry_run = options["dry_run"]
        self.batch_size = options["batch_size"]
        self.compare_field = options["compare_field"]

        # Get Keycloak users
        kc_token = self.kc_adm.auth(
            username=settings.KEYCLOAK_ADMIN_CLIENT_ID,
            password=settings.KEYCLOAK_ADMIN_CLIENT_SECRET,
        )

        kc_users_total = self.kc_adm.count_realm_users(
            kc_token, settings.KEYCLOAK_REALM
        )
        logger.info(f"Total Keycloak-users: {kc_users_total}")
        kc_users = self.kc_adm.list_realm_users(
            kc_token, settings.KEYCLOAK_REALM, kc_users_total
        )

        # Get local users
        django_users_total = User.objects.count()
        logger.info(f"Total Django-users: {django_users_total}")
        django_users_to_create, django_users_to_update = self.get_django_users(
            kc_users, django_users_total
        )

        # Perform creates
        kc_users_created: List[UserRepresentation] = []
        kc_users_created_failed: List[UserRepresentation] = []

        for user in django_users_to_create:
            (
                super_admin_membership,
                org_admin_memberships,
                subOrg_admin_memberships,
                branch_admin_memberships,
                employee_memberships,
            ) = self.get_django_user_org_memberships(user.id)

            try:
                new_kc_user = UserRepresentation(
                    username=user.username,
                    email=user.email,
                    # NOTE: `emailVerified=True` since we will send a password-reset mail
                    emailVerified=True,
                    enabled=True,
                    attributes={
                        "organistationAdmin": ",".join(
                            str(om) for om in org_admin_memberships
                        ),
                        "subOrganisationAdmin": ",".join(
                            str(om) for om in subOrg_admin_memberships
                        ),
                        "branchAdmin": ",".join(
                            str(om) for om in branch_admin_memberships
                        ),
                        "employee": ",".join(str(om) for om in employee_memberships),
                    },
                )

                if not self.dry_run:
                    self.kc_adm.create_realm_user(
                        kc_token, settings.KEYCLOAK_REALM, new_kc_user
                    )
                    kc_users_created.append(user)
            except KeycloakError:
                logger.exception("Failed to create keycloak user")
                kc_users_created_failed.append(user)

            # TODO: Create existing OrganisationMembership's in Keycloak

        # TODO: Perform updates
        kc_users_updated = []
        kc_users_updated_fails = []

        # TODO: Handle password reset for new users
        password_resets_sent: List[Dict] = []
        password_resets_fails: List[Dict] = []
        password_resets_total = len(kc_users_created)
        for user in kc_users_created:
            # TODO: Generate a new temporary password for the user
            temp_pass = secrets.token_urlsafe(8)

            # Send mail with temp password
            send_mail_dict = {
                "subject": "OpenStream authentication migration - Password Reset",
                "message": get_user_sync_password_reset_mail_template(user, temp_pass),
                "from_email": settings.DEFAULT_FROM_EMAIL,
                "recipient_list": [user.email],
            }

            try:
                if not self.dry_run:
                    send_mail(**send_mail_dict)
                    password_resets_sent.append(send_mail_dict)
            except Exception:
                logger.exception("Error sending password-reset mail")
                password_resets_fails.append(send_mail_dict)

        # Final report
        logger.info("\nReport:")
        logger.info("-----------------------------")
        logger.info(
            f"  - Created users: {len(kc_users_created)} / {len(django_users_to_create)}"
        )
        logger.info(
            f"  - Updated users: {len(kc_users_updated)} / {len(django_users_to_update)}"
        )
        logger.info(
            f"  - Password resets: {len(password_resets_sent)} / {password_resets_total}"
        )

from django.contrib.auth.models import User
from django.test import TestCase

from app.models import Organisation, OrganisationMembership
from app.permissions import user_is_super_admin
from osauth.utils import (
    sync_keycloak_privilege_list_org_memberships,
    sync_keycloak_realm_roles_org_memberships,
)


class KeycloakRoleSyncScopeTests(TestCase):
    """
    Regression tests for the realm-role sync at sign-in.

    `sync_keycloak_realm_roles_org_memberships` used to filter incoming realm
    roles against every value in `OrganisationMembership.Role`, not against the
    two roles Keycloak is authoritative for (`keycloak_org_roles`). That made a
    realm role's *name* a grant: a role named `super_admin` in any single realm
    produced a membership `user_is_super_admin` reads as authority over every
    organisation, since it matches on `role` alone and ignores `organisation`.
    A role assignable inside one tenant's realm escalated out of that tenant.

    Realm creation only ever mints `org_admin`/`org_user`
    (`create_keycloak_realm._ensure_roles`), so nothing could reach it in
    practice -- but that was a Keycloak-side convention, not a guarantee the
    code made. One hand-created role in one realm's admin console was enough.
    `super_admin` is now granted only in the Django admin, never by a sign-in.

    The scoped roles are covered too for a different reason: they fail
    `_validate_role_requirements`, which demands a suborganisation a realm role
    cannot name, and the Django ValidationError from `save()` is uncaught in
    AuthCodeAPIView -- so letting one through broke sign-in with a 500 rather
    than escalating.
    """

    def setUp(self):
        self.org = Organisation.objects.create(name="Org A")
        self.user = User.objects.create_user(
            username="federated_user", password="testpass123"
        )

    def _roles(self):
        return set(
            OrganisationMembership.objects.filter(user=self.user).values_list(
                "role", flat=True
            )
        )

    def test_super_admin_realm_role_is_ignored(self):
        sync_keycloak_realm_roles_org_memberships(
            self.org, self.user, ["org_user", "super_admin"]
        )

        self.assertFalse(
            user_is_super_admin(self.user),
            "a realm role named 'super_admin' promoted a federated user to "
            "global super_admin at sign-in",
        )
        self.assertEqual(self._roles(), {"org_user"})

    def test_scoped_roles_are_ignored_rather_than_breaking_sign_in(self):
        # These would raise ValidationError out of save() if they were synced,
        # which AuthCodeAPIView does not catch.
        sync_keycloak_realm_roles_org_memberships(
            self.org,
            self.user,
            ["org_admin", "suborg_admin", "branch_admin", "employee"],
        )

        self.assertEqual(self._roles(), {"org_admin"})

    def test_unrelated_realm_role_names_are_ignored(self):
        # Keycloak hands out its own defaults on every token; none of them are
        # OpenStream roles, and some are longer than the `role` column.
        sync_keycloak_realm_roles_org_memberships(
            self.org,
            self.user,
            ["default-roles-org-a", "offline_access", "uma_authorization"],
        )

        self.assertEqual(self._roles(), set())

    def test_organisation_roles_still_sync(self):
        # The fix belongs in the allowlist, not in the sync as a whole: this is
        # the behaviour sign-in depends on.
        new, existing = sync_keycloak_realm_roles_org_memberships(
            self.org, self.user, ["org_admin", "org_user"]
        )

        self.assertEqual(self._roles(), {"org_admin", "org_user"})
        self.assertEqual(len(new), 2)
        self.assertEqual(existing, [])

    def test_repeated_sign_in_does_not_duplicate_memberships(self):
        sync_keycloak_realm_roles_org_memberships(self.org, self.user, ["org_admin"])
        new, existing = sync_keycloak_realm_roles_org_memberships(
            self.org, self.user, ["org_admin"]
        )

        self.assertEqual(new, [])
        self.assertEqual(len(existing), 1)

    def test_privilege_list_cannot_grant_super_admin(self):
        """The IdP-driven path, where the keys come straight from the assertion.

        `parse_kc_sso_privilege_list` builds its keys from the tail of each
        <Privilege> URL, so an identity provider that can set the attribute
        controls them entirely. It has always filtered to the organisation
        roles; this pins that, since it is the only path whose input an
        external party writes directly.
        """
        sync_keycloak_privilege_list_org_memberships(
            self.org,
            self.user,
            {"super_admin": "1", "org_admin": "1"},
        )

        self.assertFalse(user_is_super_admin(self.user))
        self.assertEqual(self._roles(), {"org_admin"})

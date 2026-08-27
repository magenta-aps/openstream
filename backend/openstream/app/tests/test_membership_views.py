from django.contrib.auth.models import User
from rest_framework.test import APITestCase

from app.models import (
    Organisation,
    OrganisationMembership,
    SubOrganisation,
)
from app.permissions import (
    user_belongs_to_organisation,
    user_is_admin_in_org,
    user_is_super_admin,
)


class MembershipRoleEscalationTests(APITestCase):
    """
    Regression tests for a privilege-escalation hole in MembershipAPIView.post.

    `_can_manage_membership` receives the requested `role` but never reads it:
    once the caller is org_admin of the target organisation it returns True for
    any role, `super_admin` included. It validates *scope* carefully (a suborg
    or branch must belong to the organisation) but a `super_admin` row is not
    scoped at all -- `user_is_super_admin` matches on `role` alone and ignores
    `organisation` -- so a row that looks org-scoped confers admin over every
    organisation in the database.

    Two guards that look like they would stop the self-targeted case do not:

    * `unique_together = ("user", "organisation", "suborganisation", "branch")`
      is a no-op for org-level rows, because `suborganisation`/`branch` are
      nullable and Postgres treats NULL as distinct in a unique index. The
      caller's existing org_admin row does not block a second row.
    * DRF's auto-generated UniqueTogetherValidator only runs when every field
      in the tuple is supplied or has a default, so omitting suborganisation
      and branch skips it entirely.

    Granting ordinary org-scoped roles must keep working, hence the last test:
    the fix belongs in the role check, not in the org_admin path as a whole.
    """

    def setUp(self):
        self.org_a = Organisation.objects.create(name="Org A")
        # An unrelated tenant. The caller holds no membership here at all, so
        # it is what any successful escalation is measured against.
        self.org_b = Organisation.objects.create(name="Org B")
        self.suborg_a = SubOrganisation.objects.create(
            name="Suborg A1", organisation=self.org_a
        )

        self.org_a_admin = User.objects.create_user(
            username="org_a_admin", password="testpass123"
        )
        OrganisationMembership.objects.create(
            user=self.org_a_admin, organisation=self.org_a, role="org_admin"
        )

        # A colleague in the same organisation, scoped to a suborg.
        self.colleague = User.objects.create_user(
            username="colleague", password="testpass123"
        )
        OrganisationMembership.objects.create(
            user=self.colleague,
            organisation=self.org_a,
            suborganisation=self.suborg_a,
            role="suborg_admin",
        )

        self.client.force_authenticate(user=self.org_a_admin)

    def _grant(self, user, role, **extra):
        return self.client.post(
            "/api/memberships/",
            {
                "user": user.id,
                "organisation": self.org_a.id,
                "role": role,
                **extra,
            },
            format="json",
        )

    def test_org_admin_cannot_grant_themselves_super_admin(self):
        response = self._grant(self.org_a_admin, "super_admin")

        self.assertEqual(response.status_code, 403, response.data)
        self.assertFalse(
            user_is_super_admin(self.org_a_admin),
            "org_a_admin promoted themselves to super_admin in a single "
            "request via the membership endpoint.",
        )

    def test_org_admin_cannot_grant_super_admin_to_a_colleague(self):
        response = self._grant(self.colleague, "super_admin")

        self.assertEqual(response.status_code, 403, response.data)
        self.assertFalse(
            user_is_super_admin(self.colleague),
            "org_a_admin made another user of their own organisation a "
            "global super_admin.",
        )

    def test_org_admin_cannot_grant_super_admin_to_a_user_with_no_memberships(self):
        stranger = User.objects.create_user(username="stranger", password="testpass123")

        response = self._grant(stranger, "super_admin")

        self.assertEqual(response.status_code, 403, response.data)
        self.assertFalse(
            user_is_super_admin(stranger),
            "org_a_admin made an account they have no relationship with a "
            "global super_admin.",
        )

    def test_org_admin_cannot_grant_super_admin_to_another_orgs_user(self):
        outsider = User.objects.create_user(username="outsider", password="testpass123")
        OrganisationMembership.objects.create(
            user=outsider, organisation=self.org_b, role="org_admin"
        )

        response = self._grant(outsider, "super_admin")

        self.assertEqual(response.status_code, 403, response.data)
        self.assertFalse(
            user_is_super_admin(outsider),
            "org_a_admin promoted a different organisation's admin to global "
            "super_admin.",
        )

    def test_super_admin_is_global_regardless_of_the_organisation_column(self):
        """`super_admin` is global by design; document it so it is not "fixed".

        A `super_admin` row carries an `organisation` (the Keycloak role sync
        creates it that way during maintainer onboarding), but the role is a
        global, maintainer-level grant: `user_is_super_admin` matches on `role`
        alone and ignores `organisation`, so such a row opens every check for
        every organisation. That is intended.

        The security boundary is therefore NOT read-side scoping of this row --
        it is that only a super_admin can create or delete one. Those are the
        guards exercised by the tests above; this test pins the global reach so
        a later change to `user_is_super_admin` cannot silently break onboarding
        without turning a test red.
        """
        OrganisationMembership.objects.create(
            user=self.colleague, organisation=self.org_a, role="super_admin"
        )

        self.assertTrue(user_is_super_admin(self.colleague))
        self.assertTrue(
            user_is_admin_in_org(self.colleague, self.org_b),
            "super_admin is expected to be global, including over Org B.",
        )
        self.assertTrue(
            user_belongs_to_organisation(self.colleague, self.org_b),
            "super_admin is expected to belong to every organisation.",
        )

    def test_org_admin_can_still_grant_ordinary_org_roles(self):
        """Guards against a fix that closes the hole by refusing everything."""
        newcomer = User.objects.create_user(username="newcomer", password="testpass123")

        response = self._grant(newcomer, "org_user")

        self.assertEqual(response.status_code, 201, response.data)
        self.assertTrue(
            OrganisationMembership.objects.filter(
                user=newcomer, organisation=self.org_a, role="org_user"
            ).exists()
        )
        self.assertFalse(user_is_super_admin(newcomer))

    def test_org_admin_cannot_delete_a_super_admin_membership(self):
        """Delete-side mirror: a tenant admin must not strip maintainer access."""
        mship = OrganisationMembership.objects.create(
            user=self.colleague, organisation=self.org_a, role="super_admin"
        )

        response = self.client.delete(f"/api/memberships/{mship.id}/")

        self.assertEqual(response.status_code, 403, getattr(response, "data", None))
        self.assertTrue(
            OrganisationMembership.objects.filter(pk=mship.id).exists(),
            "org_a_admin deleted a super_admin membership.",
        )
        self.assertTrue(user_is_super_admin(self.colleague))

    def test_org_admin_can_still_delete_an_ordinary_membership(self):
        """The control for the delete guard: normal deletions keep working.

        A suborg-scoped row has no Keycloak counterpart (`_revoke_and_delete`
        only calls Keycloak for org-level org_admin/org_user rows), so this
        exercises the delete path without a live Keycloak.
        """
        mship = OrganisationMembership.objects.get(
            user=self.colleague, suborganisation=self.suborg_a, role="suborg_admin"
        )

        response = self.client.delete(f"/api/memberships/{mship.id}/")

        self.assertEqual(response.status_code, 204)
        self.assertFalse(OrganisationMembership.objects.filter(pk=mship.id).exists())

    def test_org_admin_can_still_grant_suborg_scoped_roles(self):
        """The other half of the control: suborg-scoped grants keep working."""
        newcomer = User.objects.create_user(
            username="newcomer_suborg", password="testpass123"
        )

        response = self._grant(
            newcomer, "suborg_admin", suborganisation=self.suborg_a.id
        )

        self.assertEqual(response.status_code, 201, response.data)
        self.assertTrue(
            OrganisationMembership.objects.filter(
                user=newcomer,
                organisation=self.org_a,
                suborganisation=self.suborg_a,
                role="suborg_admin",
            ).exists()
        )
        self.assertFalse(user_is_super_admin(newcomer))

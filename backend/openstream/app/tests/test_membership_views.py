from unittest.mock import patch

from django.contrib.auth.models import User
from django.core.exceptions import ValidationError
from rest_framework.test import APITestCase

from app.models import (
    Branch,
    CustomColor,
    Organisation,
    OrganisationAPIAccess,
    OrganisationMembership,
    SubOrganisation,
)
from app.permissions import (
    check_api_access,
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


class SuborgAdminCrossOrgMembershipTests(APITestCase):
    """
    Regression tests for a second privilege-escalation hole in
    MembershipAPIView.post, independent of the super_admin one above.

    `_can_manage_membership` validates the suborg/branch scope carefully on the
    org_admin path -- `suborg.organisation_id != org_id` is rejected there --
    but its suborg_admin path never compares the two:

        if suborg:
            is_suborg_admin = ...filter(suborganisation=suborg,
                                        role="suborg_admin").exists()
            if is_suborg_admin:
                if branch and branch.suborganisation_id != suborg.id:
                    return False
                return True          # `org_id` is never looked at

    The model does not catch it either. `_validate_hierarchy_consistency`
    checks branch -> suborganisation but never suborganisation ->
    organisation, so a row whose `organisation` and `suborganisation` belong to
    *different* tenants passes `full_clean()`.

    Together that lets a suborg_admin of Org A post
    `{organisation: <Org B>, suborganisation: <own suborg in Org A>}` and have
    the row created. It is a full tenant crossing, because everything
    downstream reads the `organisation` column and ignores the suborganisation:
    `user_belongs_to_organisation` and `get_orgs_from_user` both match on it, so
    the forged row opens Org B's org-scoped endpoints (colours, fonts,
    categories, tags, text-formatting settings) and, through
    `check_api_access`, Org B's third-party integration entitlements.

    The last three tests are controls: grants inside the caller's own
    suborganisation must keep working, so the fix belongs in the missing
    suborg -> organisation invariant, not in refusing the suborg_admin path.
    """

    def setUp(self):
        self.org_a = Organisation.objects.create(name="Org A")
        self.suborg_a = SubOrganisation.objects.create(
            name="Suborg A1", organisation=self.org_a
        )
        self.branch_a = Branch.objects.create(
            name="Branch A1", suborganisation=self.suborg_a
        )

        # The unrelated tenant. The attacker holds no membership here at all,
        # which is what any successful crossing is measured against.
        self.org_b = Organisation.objects.create(name="Org B")
        self.suborg_b = SubOrganisation.objects.create(
            name="Suborg B1", organisation=self.org_b
        )

        self.suborg_a_admin = User.objects.create_user(
            username="suborg_a_admin", password="testpass123"
        )
        OrganisationMembership.objects.create(
            user=self.suborg_a_admin,
            organisation=self.org_a,
            suborganisation=self.suborg_a,
            role="suborg_admin",
        )

        self.client.force_authenticate(user=self.suborg_a_admin)

    def _grant(self, user, organisation, role, **extra):
        return self.client.post(
            "/api/memberships/",
            {
                "user": user.id,
                "organisation": organisation.id,
                "role": role,
                **extra,
            },
            format="json",
        )

    def test_suborg_admin_cannot_grant_themselves_a_foreign_org_membership(self):
        response = self._grant(
            self.suborg_a_admin,
            self.org_b,
            "org_user",
            suborganisation=self.suborg_a.id,
        )

        self.assertEqual(response.status_code, 403, response.data)
        self.assertFalse(
            user_belongs_to_organisation(self.suborg_a_admin, self.org_b),
            "suborg_a_admin granted themselves membership of Org B by pairing "
            "Org B's id with their own suborganisation.",
        )

    def test_suborg_admin_cannot_grant_a_foreign_org_membership_to_a_colleague(self):
        colleague = User.objects.create_user(
            username="colleague", password="testpass123"
        )

        response = self._grant(
            colleague, self.org_b, "org_user", suborganisation=self.suborg_a.id
        )

        self.assertEqual(response.status_code, 403, response.data)
        self.assertFalse(
            user_belongs_to_organisation(colleague, self.org_b),
            "suborg_a_admin let a user of their own suborganisation into Org B.",
        )

    def test_foreign_org_membership_does_not_reach_org_scoped_endpoints(self):
        """What the crossing is worth, measured at an endpoint rather than a helper.

        `CustomColorAPIView` gates on `user_belongs_to_organisation`, so it goes
        from 403 to 200 on Org B's data the moment the forged row exists.
        """
        CustomColor.objects.create(
            organisation=self.org_b,
            name="Org B brand",
            hex_value="#abcdef",
            type="primary",
        )

        self._grant(
            self.suborg_a_admin,
            self.org_b,
            "org_user",
            suborganisation=self.suborg_a.id,
        )

        response = self.client.get(
            f"/api/custom-colors/?organisation_id={self.org_b.id}"
        )

        self.assertEqual(
            response.status_code,
            403,
            "suborg_a_admin read Org B's custom colours after forging a "
            "membership row that pairs Org B with their own suborganisation.",
        )

    def test_foreign_org_membership_does_not_grant_integration_access(self):
        """The same crossing also buys the victim's paid integrations."""
        OrganisationAPIAccess.objects.create(
            organisation=self.org_b, api_name="kmd", is_active=True
        )

        self._grant(
            self.suborg_a_admin,
            self.org_b,
            "org_user",
            suborganisation=self.suborg_a.id,
        )

        self.assertFalse(
            check_api_access(self.suborg_a_admin, "kmd"),
            "suborg_a_admin gained Org B's KMD integration entitlement.",
        )

    def test_model_rejects_a_suborganisation_from_another_organisation(self):
        """The root cause, asserted at the layer that should hold the invariant.

        `_validate_hierarchy_consistency` pins branch -> suborganisation but not
        suborganisation -> organisation, so this row is currently valid. Every
        writer shares the gap -- the membership API, the Keycloak role sync, the
        Django admin and the management commands -- which is why the check
        belongs here rather than only in the view.
        """
        stranger = User.objects.create_user(username="stranger", password="testpass123")
        mismatched = OrganisationMembership(
            user=stranger,
            organisation=self.org_b,
            suborganisation=self.suborg_a,
            role="org_user",
        )

        with self.assertRaises(
            ValidationError,
            msg="a membership pairing Org B with a suborganisation of Org A "
            "passed full_clean().",
        ):
            mismatched.full_clean()

    def test_suborg_admin_can_still_grant_roles_in_their_own_suborganisation(self):
        """Control: the ordinary suborg-scoped grant must keep working."""
        newcomer = User.objects.create_user(username="newcomer", password="testpass123")

        response = self._grant(
            newcomer, self.org_a, "suborg_admin", suborganisation=self.suborg_a.id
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

    def test_suborg_admin_can_still_grant_branch_roles_in_their_own_suborg(self):
        """The other half of the control: branch-scoped grants keep working."""
        newcomer = User.objects.create_user(
            username="newcomer_branch", password="testpass123"
        )

        response = self._grant(
            newcomer,
            self.org_a,
            "employee",
            suborganisation=self.suborg_a.id,
            branch=self.branch_a.id,
        )

        self.assertEqual(response.status_code, 201, response.data)
        self.assertTrue(
            OrganisationMembership.objects.filter(
                user=newcomer,
                organisation=self.org_a,
                suborganisation=self.suborg_a,
                branch=self.branch_a,
                role="employee",
            ).exists()
        )

    def test_suborg_admin_still_cannot_touch_another_suborganisation(self):
        """The pre-existing scope guard must survive the fix."""
        newcomer = User.objects.create_user(
            username="newcomer_foreign_sub", password="testpass123"
        )

        response = self._grant(
            newcomer, self.org_b, "suborg_admin", suborganisation=self.suborg_b.id
        )

        self.assertEqual(response.status_code, 403, response.data)
        self.assertFalse(
            OrganisationMembership.objects.filter(
                user=newcomer, suborganisation=self.suborg_b
            ).exists()
        )


@patch("app.views.users.revoke_keycloak_org_roles")
class KombitMembershipTests(APITestCase):
    """Memberships from FK Adgangsstyring are managed in KOMBIT, not here."""

    def setUp(self):
        self.org = Organisation.objects.create(
            name="Test Kommune",
            organisation_number="25052943",
            context_handler_managed=True,
        )
        self.suborg = SubOrganisation.objects.create(
            name="Skoler", organisation=self.org
        )
        self.admin = User.objects.create_user(username="admin")
        OrganisationMembership.objects.create(
            user=self.admin, organisation=self.org, role="org_admin"
        )
        self.ch_user = User.objects.create_user(username="ch_user")
        self.kombit = OrganisationMembership.objects.create(
            user=self.ch_user,
            organisation=self.org,
            role="org_user",
            source=OrganisationMembership.Source.CONTEXT_HANDLER,
        )
        self.client.force_authenticate(user=self.admin)

    def test_a_kombit_membership_cannot_be_removed(self, revoke):
        response = self.client.delete(f"/api/memberships/{self.kombit.id}/")

        self.assertEqual(response.status_code, 403)
        self.assertTrue(OrganisationMembership.objects.filter(pk=self.kombit.pk))

    def test_manual_roles_can_still_be_added_alongside(self, revoke):
        response = self.client.post(
            "/api/memberships/",
            {
                "user": self.ch_user.id,
                "organisation": self.org.id,
                "suborganisation": self.suborg.id,
                "role": "suborg_admin",
                "source": "context_handler",
            },
            format="json",
        )

        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(response.data["source"], "manual")

    def test_a_manual_grant_of_the_same_role_coexists(self, revoke):
        OrganisationMembership.objects.create(
            user=self.ch_user, organisation=self.org, role="org_user"
        )

        self.assertEqual(
            OrganisationMembership.objects.filter(
                user=self.ch_user, role="org_user"
            ).count(),
            2,
        )

    def test_removing_the_user_keeps_their_kombit_memberships(self, revoke):
        manual = OrganisationMembership.objects.create(
            user=self.ch_user,
            organisation=self.org,
            suborganisation=self.suborg,
            role="suborg_admin",
        )

        response = self.client.delete(f"/api/users/{self.ch_user.id}/")

        self.assertEqual(response.status_code, 200)
        self.assertFalse(OrganisationMembership.objects.filter(pk=manual.pk))
        self.assertTrue(OrganisationMembership.objects.filter(pk=self.kombit.pk))

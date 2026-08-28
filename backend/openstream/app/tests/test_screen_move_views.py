"""Regression tests for moving a physical screen between branches of the same
organisation via the API-key + uid bootstrap endpoints.

Admins remote-control the players with an external scripting tool. When a
physical machine is moved to another branch, the tool re-runs the screen
bootstrap with the *new* branch's API key but the machine's unchanged `uid`.
The backend must recognise the `uid` within the organisation and move the
existing DisplayWebsite to the new branch (clearing its group so it re-shows as
not-activated) rather than creating a duplicate -- so the screen keeps working
without being reconfigured.

Two endpoints implement this and must both keep the behaviour:
  - CreateScreenAPIView       POST /api/create-screen/
  - CheckScreenGroupAPIView   GET  /api/check-screen-group/

The move is deliberately scoped to a single organisation
(`branch__suborganisation__organisation`): a screen carrying the same uid in a
*different* organisation must never be adopted across the tenant boundary.

These endpoints authenticate by the branch-bound SlideshowPlayerAPIKey (created
automatically for every Branch by app.signals.create_slideshow_player_api_key),
never by a user; there is no force_authenticate here.
"""

from django.contrib.auth.models import User
from rest_framework.test import APITestCase

from app.models import (
    Branch,
    DisplayWebsite,
    DisplayWebsiteGroup,
    Organisation,
    Slideshow,
    SubOrganisation,
)


class ScreenMoveWithinOrganisationTests(APITestCase):
    def setUp(self):
        # Org A with two branches under two different suborgs. The move feature
        # is org-scoped, not suborg-scoped, so crossing a suborg boundary inside
        # the same org must still work.
        self.org_a = Organisation.objects.create(name="Org A")
        self.suborg_a1 = SubOrganisation.objects.create(
            name="Suborg A1", organisation=self.org_a
        )
        self.suborg_a2 = SubOrganisation.objects.create(
            name="Suborg A2", organisation=self.org_a
        )
        self.branch_a1 = Branch.objects.create(
            name="Branch A1", suborganisation=self.suborg_a1
        )
        self.branch_a2 = Branch.objects.create(
            name="Branch A2", suborganisation=self.suborg_a2
        )

        # A second, unrelated organisation with its own branch.
        self.org_b = Organisation.objects.create(name="Org B")
        self.suborg_b1 = SubOrganisation.objects.create(
            name="Suborg B1", organisation=self.org_b
        )
        self.branch_b1 = Branch.objects.create(
            name="Branch B1", suborganisation=self.suborg_b1
        )

        # API keys are auto-created per branch by a post_save signal.
        self.key_a1 = str(self.branch_a1.api_key.key)
        self.key_a2 = str(self.branch_a2.api_key.key)
        self.key_b1 = str(self.branch_b1.api_key.key)

        self.uid = "PHYSICAL-SCREEN-UID-1"

    def _screen_in(self, branch, uid, name="SCR-orig"):
        return DisplayWebsite.objects.create(branch=branch, name=name, uid=uid)

    def _group_in(self, branch, name="Group"):
        """A display group needs exactly one default content source."""
        slideshow = Slideshow.objects.create(name=f"{name} slideshow", branch=branch)
        return DisplayWebsiteGroup.objects.create(
            name=name, branch=branch, default_slideshow=slideshow
        )

    # -- create-screen ----------------------------------------------------

    def test_create_screen_moves_screen_to_sibling_branch_same_org(self):
        screen = self._screen_in(self.branch_a1, self.uid)
        # Put it in a group so we can assert the move clears the group.
        screen.display_website_group = self._group_in(self.branch_a1)
        screen.save()

        response = self.client.post(
            "/api/create-screen/",
            {"apiKey": self.key_a2, "uid": self.uid},
            format="json",
        )

        self.assertEqual(response.status_code, 200, response.data)
        # The SAME row is returned, now reporting the new branch.
        self.assertEqual(response.data["screenId"], screen.id)
        self.assertEqual(response.data["branch_id"], self.branch_a2.id)

        screen.refresh_from_db()
        self.assertEqual(
            screen.branch_id,
            self.branch_a2.id,
            "the screen was not moved to the branch of the API key used.",
        )
        self.assertIsNone(
            screen.display_website_group_id,
            "the moved screen kept its old group instead of being reset to "
            "not-activated.",
        )
        # No duplicate row was created for the uid.
        self.assertEqual(DisplayWebsite.objects.filter(uid=self.uid).count(), 1)

    def test_create_screen_same_branch_and_uid_is_idempotent(self):
        """Control: re-bootstrapping in the screen's own branch is a no-op move."""
        screen = self._screen_in(self.branch_a1, self.uid)

        response = self.client.post(
            "/api/create-screen/",
            {"apiKey": self.key_a1, "uid": self.uid},
            format="json",
        )

        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["screenId"], screen.id)
        self.assertEqual(response.data["branch_id"], self.branch_a1.id)
        screen.refresh_from_db()
        self.assertEqual(screen.branch_id, self.branch_a1.id)
        self.assertEqual(DisplayWebsite.objects.filter(uid=self.uid).count(), 1)

    def test_create_screen_with_unknown_uid_creates_in_key_branch(self):
        """Control: a brand-new uid creates a screen in the key's own branch."""
        response = self.client.post(
            "/api/create-screen/",
            {"apiKey": self.key_a2, "uid": "BRAND-NEW-UID"},
            format="json",
        )

        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["branch_id"], self.branch_a2.id)
        self.assertTrue(
            DisplayWebsite.objects.filter(
                uid="BRAND-NEW-UID", branch=self.branch_a2
            ).exists()
        )

    def test_create_screen_does_not_adopt_a_uid_from_another_org(self):
        """The tenant boundary: a same-uid screen in Org B must not be moved.

        A create-screen call with Org A's key and a uid that only exists in Org
        B must leave Org B's screen where it is and instead create a fresh Org A
        screen -- never reassign across organisations.
        """
        foreign = self._screen_in(self.branch_b1, self.uid, name="Org B screen")

        response = self.client.post(
            "/api/create-screen/",
            {"apiKey": self.key_a2, "uid": self.uid},
            format="json",
        )

        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["branch_id"], self.branch_a2.id)
        self.assertNotEqual(
            response.data["screenId"],
            foreign.id,
            "Org A's key adopted Org B's screen across the tenant boundary.",
        )

        foreign.refresh_from_db()
        self.assertEqual(
            foreign.branch_id,
            self.branch_b1.id,
            "Org B's screen was moved by a call made with Org A's API key.",
        )
        # One uid row per organisation now: Org B's original + Org A's new one.
        self.assertEqual(DisplayWebsite.objects.filter(uid=self.uid).count(), 2)
        self.assertTrue(
            DisplayWebsite.objects.filter(
                uid=self.uid, branch__suborganisation__organisation=self.org_a
            ).exists()
        )

    # -- check-screen-group ----------------------------------------------

    def test_check_screen_group_moves_screen_to_sibling_branch_same_org(self):
        screen = self._screen_in(self.branch_a1, self.uid)
        screen.display_website_group = self._group_in(self.branch_a1)
        screen.save()

        response = self.client.get(
            "/api/check-screen-group/",
            {"apiKey": self.key_a2, "uid": self.uid, "screenId": screen.id},
        )

        self.assertEqual(response.status_code, 200, response.data)
        # Group was cleared by the move, so the screen reads as not-activated.
        self.assertIsNone(response.data.get("groupId"))

        screen.refresh_from_db()
        self.assertEqual(
            screen.branch_id,
            self.branch_a2.id,
            "check-screen-group did not move the screen to the key's branch.",
        )
        self.assertIsNone(screen.display_website_group_id)
        self.assertEqual(DisplayWebsite.objects.filter(uid=self.uid).count(), 1)

    def test_check_screen_group_does_not_adopt_a_uid_from_another_org(self):
        foreign = self._screen_in(self.branch_b1, self.uid, name="Org B screen")

        response = self.client.get(
            "/api/check-screen-group/",
            {"apiKey": self.key_a2, "uid": self.uid, "screenId": foreign.id},
        )

        # Org A's key cannot see Org B's screen; with no Org A screen for this
        # uid the lookup finds nothing.
        self.assertEqual(response.status_code, 404, getattr(response, "data", None))
        foreign.refresh_from_db()
        self.assertEqual(foreign.branch_id, self.branch_b1.id)

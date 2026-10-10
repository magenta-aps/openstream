from django.contrib.auth.models import User
from django.test import TestCase
from django.urls import reverse
from rest_framework.test import APIClient

from app.models import Organisation
from osauth.models import KeycloakSession
from osauth.tests.helpers import id_token_from


class UserInfoTests(TestCase):
    """
    /api/user/info/, for a user with memberships in two organisations.

    Mostly about `show_user_settings`: what the navbar uses to decide whether to
    offer "Sign-in & security" at all. It has to agree with
    AccountConsoleAPIView's own gate — keyed on the organisation that issued the
    caller's Keycloak identity, not whichever one they are currently browsing —
    or the row promises a console that 404s, or hides one that would have opened
    fine.
    """

    def setUp(self):
        self.issuing_org = Organisation.objects.create(
            name="Magenta", show_user_settings=True
        )
        self.other_org = Organisation.objects.create(
            name="Lyngby-Taarbaek", show_user_settings=True
        )

        self.user = User.objects.create_user(
            username="multi_org_user",
            password="testpass123",
            email="multi_org_user@example.test",
        )
        self.session = KeycloakSession.objects.create(
            user=self.user,
            access_token="access",
            refresh_token="refresh",
            id_token=id_token_from(self.issuing_org.uri_name),
        )

        self.client = APIClient()
        self.client.force_authenticate(user=self.user)

    def show_user_settings(self) -> bool:
        response = self.client.get(reverse("user_info"))
        self.assertEqual(response.status_code, 200)

        return response.data["show_user_settings"]

    def test_still_answers_with_the_username_and_email(self):
        # The two fields this endpoint existed for before show_user_settings
        # joined them. The serializer's field list was rewritten around that
        # third field, and nothing else here would notice if one of them fell
        # out: the navbar renders the name, and the account console needs the
        # address to be the one Keycloak holds.
        response = self.client.get(reverse("user_info"))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["username"], "multi_org_user")
        self.assertEqual(response.data["email"], "multi_org_user@example.test")

    def test_display_name_is_the_full_name_or_the_username(self):
        response = self.client.get(reverse("user_info"))
        self.assertEqual(response.data["display_name"], "multi_org_user")

        self.user.first_name, self.user.last_name = "Hans", "Hansen"
        self.user.save()
        response = self.client.get(reverse("user_info"))
        self.assertEqual(response.data["display_name"], "Hans Hansen")

    def test_follows_the_issuing_organisation_not_the_one_browsed(self):
        self.issuing_org.show_user_settings = False
        self.issuing_org.save()
        # Viewing org has it on; the identity's own organisation does not.
        self.assertTrue(self.other_org.show_user_settings)

        self.assertFalse(self.show_user_settings())

    def test_true_when_the_issuing_organisation_opted_in(self):
        self.other_org.show_user_settings = False
        self.other_org.save()

        self.assertTrue(self.show_user_settings())

    def test_false_without_a_resolvable_identity(self):
        # A caller with no Keycloak session at all -- e.g. a Django
        # superuser -- has no organisation to resolve the setting from.
        self.session.delete()

        self.assertFalse(self.show_user_settings())

    def test_false_for_a_realm_no_organisation_claims(self):
        # The other way an identity fails to resolve: a readable issuer naming
        # a realm OpenStream has no Organisation for. Closed rather than
        # unknown, and matching what AccountConsoleAPIView does with it, so the
        # row is not offered for a console the endpoint would refuse.
        self.session.id_token = id_token_from("realm-with-no-organisation")
        self.session.save()

        self.assertFalse(self.show_user_settings())

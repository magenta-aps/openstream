from urllib.parse import parse_qs, urlparse

from django.conf import settings
from django.contrib.auth.models import User
from django.test import TestCase
from django.urls import reverse
from rest_framework.test import APIClient

from app.models import Organisation
from osauth.models import KeycloakSession
from osauth.tests.helpers import id_token_from


class AccountConsoleRealmTests(TestCase):
    """
    Which realm the "Sign-in & security" row opens, for a user with memberships
    in two organisations.

    An organisation is a Keycloak realm, so such a user has one identity in one
    realm plus a membership granted in the other, and Change Organisation can
    leave them viewing the organisation that did not issue their token. The
    account console used to be built from the organisation on screen, which sent
    the user to a realm that has never heard of their account: a sign-in prompt
    where their credentials do not work, for credentials it does not hold. The
    same shape as the sign-out bug next door.
    """

    def setUp(self):
        # Where the identity lives, and where it was granted a membership.
        self.issuing_org = Organisation.objects.create(
            name="Magenta", show_user_settings=True
        )
        self.other_org = Organisation.objects.create(
            name="Lyngby-Taarbaek", show_user_settings=True
        )

        self.user = User.objects.create_user(
            username="multi_org_user", password="testpass123"
        )
        self.session = KeycloakSession.objects.create(
            user=self.user,
            access_token="access",
            refresh_token="refresh",
            id_token=id_token_from(self.issuing_org.uri_name),
        )

        self.client = APIClient()
        self.client.force_authenticate(user=self.user)

    def console_url_from(self, org: Organisation, **params) -> str:
        response = self.client.get(
            reverse("osauth_account"), {"org": org.uri_name, **params}
        )
        self.assertEqual(response.status_code, 200)

        return response.data["redirect_url"]

    def test_opens_the_console_of_the_realm_that_issued_the_token(self):
        redirect_url = self.console_url_from(self.other_org)

        self.assertIn(f"/realms/{self.issuing_org.uri_name}/account/", redirect_url)
        self.assertNotIn(f"/realms/{self.other_org.uri_name}/", redirect_url)

    def test_sends_the_user_back_to_the_organisation_they_were_viewing(self):
        # The realm follows the identity; the return trip follows the page. A
        # user who opened the console from the organisation they switched into
        # expects to come back to it, not to the one that happens to hold their
        # account.
        return_to = f"{settings.FRONTEND_HOST}/{self.other_org.uri_name}/screens"
        redirect_url = self.console_url_from(self.other_org, return_to=return_to)

        params = parse_qs(urlparse(redirect_url).query)
        self.assertEqual(params["referrer_uri"], [return_to])

    def test_falls_back_to_the_organisation_in_the_request(self):
        # A token whose issuer cannot be read leaves the organisation asked
        # about as the best guess available — and it is what every
        # single-organisation user resolves to anyway.
        self.session.id_token = "not-a-jwt"
        self.session.save()

        redirect_url = self.console_url_from(self.other_org)

        self.assertIn(f"/realms/{self.other_org.uri_name}/account/", redirect_url)

    def test_requires_a_caller_we_can_identify(self):
        # The realm is read off the caller's own stored token, so an anonymous
        # request has nothing to resolve it from and must not be answered with
        # a guess.
        self.client.force_authenticate(user=None)

        response = self.client.get(
            reverse("osauth_account"), {"org": self.other_org.uri_name}
        )

        self.assertEqual(response.status_code, 401)

    def test_stays_closed_when_the_issuing_organisation_opted_out(self):
        # The gate follows the same organisation as the realm: the one that
        # issued the token, not the one on screen. A user who opted their
        # account out of self-service must not regain it just by switching to
        # viewing a different organisation that left it on.
        self.issuing_org.show_user_settings = False
        self.issuing_org.save()

        response = self.client.get(
            reverse("osauth_account"), {"org": self.other_org.uri_name}
        )

        self.assertEqual(response.status_code, 404)

    def test_stays_open_when_only_the_viewed_organisation_opted_out(self):
        # The mirror image of the case above, and the bug this replaces: the
        # organisation being browsed has no say over an account it did not
        # issue.
        self.other_org.show_user_settings = False
        self.other_org.save()

        response = self.client.get(
            reverse("osauth_account"), {"org": self.other_org.uri_name}
        )

        self.assertEqual(response.status_code, 200)

    def test_stays_closed_when_the_fallback_organisation_opted_out(self):
        # When the issuer can't be read, the gate falls back to the same
        # organisation the realm resolution falls back to.
        self.session.id_token = "not-a-jwt"
        self.session.save()
        self.other_org.show_user_settings = False
        self.other_org.save()

        response = self.client.get(
            reverse("osauth_account"), {"org": self.other_org.uri_name}
        )

        self.assertEqual(response.status_code, 404)

    def test_stays_closed_for_a_realm_no_organisation_claims(self):
        # A readable issuer naming a realm OpenStream has no Organisation for
        # is not the same as an unreadable one, and must not fall back to the
        # organisation on screen: there is no opted-in organisation behind this
        # identity, so nothing has approved self-service for it. The viewed
        # organisation's own setting is left on to show it has no say here.
        self.session.id_token = id_token_from("realm-with-no-organisation")
        self.session.save()

        response = self.client.get(
            reverse("osauth_account"), {"org": self.other_org.uri_name}
        )

        self.assertEqual(response.status_code, 404)

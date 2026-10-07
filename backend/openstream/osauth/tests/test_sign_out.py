from urllib.parse import parse_qs, urlparse

import jwt
from django.conf import settings
from django.contrib.auth.models import User
from django.test import SimpleTestCase, TestCase, override_settings
from django.urls import reverse
from rest_framework.test import APIClient

from app.models import Organisation
from osauth.keycloak import realm_from_token
from osauth.models import KeycloakSession
from osauth.tests.helpers import id_token_from


class RealmFromTokenTests(SimpleTestCase):
    def test_reads_the_realm_out_of_the_issuer(self):
        self.assertEqual(realm_from_token(id_token_from("magenta")), "magenta")

    def test_returns_none_for_something_that_is_not_a_token(self):
        self.assertIsNone(realm_from_token("not-a-jwt"))
        self.assertIsNone(realm_from_token(""))

    def test_returns_none_when_the_issuer_names_no_realm(self):
        # Not every OIDC issuer is a Keycloak realm URL, and a token from one is
        # not something to guess a realm name out of.
        token = jwt.encode({"iss": "https://accounts.example.com"}, "k")
        self.assertIsNone(realm_from_token(token))

    def test_returns_none_when_the_token_carries_no_issuer(self):
        self.assertIsNone(realm_from_token(jwt.encode({"sub": "abc"}, "k")))


class SignOutRealmTests(TestCase):
    """
    Which realm sign-out addresses, for a user with memberships in two
    organisations.

    An organisation is a Keycloak realm, so such a user has one identity in one
    realm plus a membership granted in the other, and Change Organisation can
    leave them viewing the organisation that did not issue their token. Sign-out
    used to build the Keycloak logout URL from the organisation on screen, which
    meant handing a realm another realm's id_token: Keycloak answered "Invalid
    parameter: id_token_hint" and the client's own session was already cleared,
    so the user was signed out of OpenStream, still signed in to Keycloak, and
    on an error page with no way back.
    """

    def setUp(self):
        # Where the identity lives, and where it was granted a membership.
        self.issuing_org = Organisation.objects.create(name="Magenta")
        self.other_org = Organisation.objects.create(name="Lyngby-Taarbaek")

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

    def sign_out_from(self, org: Organisation) -> str:
        response = self.client.get(reverse("osauth_signout_api"), {"org": org.uri_name})
        self.assertEqual(response.status_code, 200)

        return response.data["redirect_url"]

    def test_signs_out_against_the_realm_that_issued_the_token(self):
        redirect_url = self.sign_out_from(self.other_org)

        self.assertIn(
            f"/realms/{self.issuing_org.uri_name}/protocol/openid-connect/logout",
            redirect_url,
        )
        self.assertNotIn(f"/realms/{self.other_org.uri_name}/", redirect_url)

        params = parse_qs(urlparse(redirect_url).query)
        self.assertEqual(params["id_token_hint"], [self.session.id_token])

    def test_sends_the_browser_on_to_the_issuing_realms_sign_in(self):
        # Signing in again has to happen where the identity is: the sign-in page
        # of the organisation just left would refuse this account outright.
        redirect_url = self.sign_out_from(self.other_org)

        params = parse_qs(urlparse(redirect_url).query)
        self.assertEqual(
            params["post_logout_redirect_uri"],
            [f"{settings.FRONTEND_HOST}/{self.issuing_org.uri_name}/sign-in"],
        )

    def test_the_ordinary_case_is_unchanged(self):
        # One organisation, or the switched-into one being the issuer: the realm
        # on screen and the realm in the token agree, and nothing moves.
        redirect_url = self.sign_out_from(self.issuing_org)

        self.assertIn(
            f"/realms/{self.issuing_org.uri_name}/protocol/openid-connect/logout",
            redirect_url,
        )

    def test_answers_400_for_a_caller_with_no_keycloak_session(self):
        # Someone signed in another way — a Django superuser, say. There is no
        # id_token to hand Keycloak and so no logout URL to build, which the
        # view has always meant to say with a 400. It said it with an unhandled
        # DoesNotExist instead, making a merely unusual request a 500.
        self.session.delete()

        response = self.client.get(
            reverse("osauth_signout_api"), {"org": self.issuing_org.uri_name}
        )

        self.assertEqual(response.status_code, 400)

    def test_falls_back_to_the_requested_organisation_when_the_issuer_is_unreadable(
        self,
    ):
        # A token from before this code, or a corrupted one. There is nothing
        # better to go on than the organisation the request is about, which is
        # what sign-out used unconditionally before.
        self.session.id_token = "not-a-jwt"
        self.session.save()

        redirect_url = self.sign_out_from(self.other_org)

        self.assertIn(
            f"/realms/{self.other_org.uri_name}/protocol/openid-connect/logout",
            redirect_url,
        )


@override_settings(KEYCLOAK_CONTEXT_HANDLER_REALM="fk-adgangsstyring")
class ContextHandlerSignOutTests(TestCase):
    def test_sends_the_browser_on_to_the_landing_page(self):
        org = Organisation.objects.create(name="Test Kommune")
        user = User.objects.create_user(username="ch_user")
        KeycloakSession.objects.create(
            user=user,
            access_token="access",
            refresh_token="refresh",
            id_token=id_token_from("fk-adgangsstyring"),
        )
        client = APIClient()
        client.force_authenticate(user=user)

        response = client.get(reverse("osauth_signout_api"), {"org": org.uri_name})

        redirect_url = response.data["redirect_url"]
        self.assertIn("/realms/fk-adgangsstyring/", redirect_url)
        self.assertEqual(
            parse_qs(urlparse(redirect_url).query)["post_logout_redirect_uri"],
            [f"{settings.FRONTEND_HOST}/"],
        )

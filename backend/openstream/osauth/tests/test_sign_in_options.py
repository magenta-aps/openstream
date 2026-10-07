import base64
from unittest.mock import patch
from urllib.parse import parse_qs, urlparse
from uuid import uuid4

from django.core.management.base import CommandError
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from app.models import Organisation, OrganisationMembership
from osauth.keycloak import TokenResponse, UserInfo
from osauth.management.commands.create_realms_from_config import Command
from osauth.utils import parse_context_handler_privileges

from .helpers import id_token_from


class SignInOrganisationsTests(TestCase):
    """The public list of organisations offered under Direct Login."""

    def setUp(self):
        self.client = APIClient()
        Organisation.objects.create(name="Brøndby Kommune", uri_name="brondby")
        Organisation.objects.create(
            name="Albertslund Kommune",
            uri_name="albertslund",
            organisation_number="12345678",
        )
        Organisation.objects.create(
            name="Context Handler Kommune",
            uri_name="ch-kommune",
            organisation_number="87654321",
            context_handler_managed=True,
        )

    def test_lists_direct_login_organisations_by_name(self):
        response = self.client.get("/auth/signin/organisations/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.json(),
            [
                {"name": "Albertslund Kommune", "uri_name": "albertslund"},
                {"name": "Brøndby Kommune", "uri_name": "brondby"},
            ],
        )

    def test_exposes_nothing_beyond_name_and_uri_name(self):
        response = self.client.get("/auth/signin/organisations/")

        for organisation in response.json():
            self.assertEqual(set(organisation), {"name", "uri_name"})

    def test_a_stale_token_does_not_turn_it_into_a_401(self):
        self.client.credentials(HTTP_AUTHORIZATION="Bearer not-a-valid-token")

        response = self.client.get("/auth/signin/organisations/")

        self.assertEqual(response.status_code, 200)


@override_settings(
    KEYCLOAK_HOST="keycloak.example",
    KEYCLOAK_PORT="",
    KEYCLOAK_SCHEME="https",
    KEYCLOAK_CLIENT_ID="openstream-api",
    KEYCLOAK_CONTEXT_HANDLER_REALM="fk-adgangsstyring",
    FRONTEND_HOST="https://openstream.example",
)
class ContextHandlerSignInTests(TestCase):
    def setUp(self):
        self.client = APIClient()

    def test_sign_in_goes_to_the_context_handler_realm(self):
        response = self.client.get("/auth/signin/context-handler/")

        self.assertEqual(response.status_code, 302)
        location = urlparse(response["Location"])
        self.assertIn("/realms/fk-adgangsstyring/", location.path)
        redirect_uri = parse_qs(location.query)["redirect_uri"][0]
        self.assertTrue(redirect_uri.endswith("/auth/code/context-handler/"))

    def test_the_realm_cannot_be_chosen_by_the_request(self):
        response = self.client.get("/auth/signin/context-handler/?org=ltk")

        self.assertIn("/realms/fk-adgangsstyring/", response["Location"])

    def test_direct_login_to_a_context_handler_organisation_goes_to_context_handler(
        self,
    ):
        Organisation.objects.create(
            name="Test Kommune",
            uri_name="test-kommune",
            organisation_number="25052943",
            context_handler_managed=True,
        )

        response = self.client.get("/auth/signin/?org=test-kommune")

        self.assertIn("/realms/fk-adgangsstyring/", response["Location"])

    def test_a_context_handler_organisation_refuses_its_own_realms_sign_in(self):
        Organisation.objects.create(
            name="Test Kommune",
            uri_name="test-kommune",
            organisation_number="25052943",
            context_handler_managed=True,
        )

        with patch("osauth.views.KeycloakClient.token_from_code") as token_from_code:
            response = self.client.get("/auth/code/?org=test-kommune&code=abc")

        self.assertEqual(response.status_code, 403)
        token_from_code.assert_not_called()


def privilege_list(*groups, prefix=""):
    """A base64 PrivilegeList with one group per (CVR, role) pair."""
    body = "".join(
        f'<{prefix}PrivilegeGroup Scope="urn:dk:gov:saml:cvrNumberIdentifier:{cvr}">'
        f"<{prefix}Privilege>http://test.openstream.dk/roles/usersystemrole/{role}/1"
        f"</{prefix}Privilege></{prefix}PrivilegeGroup>"
        for cvr, role in groups
    )
    xml = (
        '<bpp:PrivilegeList xmlns:bpp="http://digst.dk/oiosaml/basic_privilege_profile">'
        f"{body}</bpp:PrivilegeList>"
    )
    return base64.b64encode(xml.encode()).decode()


class ContextHandlerPrivilegesTests(TestCase):
    def test_roles_are_grouped_by_scope_cvr(self):
        roles = parse_context_handler_privileges(
            privilege_list(
                ("25052943", "org_admin"),
                ("25052943", "org_user"),
                ("12345678", "org_user"),
            )
        )

        self.assertEqual(
            roles,
            {"25052943": {"org_admin", "org_user"}, "12345678": {"org_user"}},
        )

    def test_namespaced_elements_are_read(self):
        roles = parse_context_handler_privileges(
            privilege_list(("25052943", "org_user"), prefix="bpp:")
        )

        self.assertEqual(roles, {"25052943": {"org_user"}})


@override_settings(
    KEYCLOAK_CONTEXT_HANDLER_REALM="fk-adgangsstyring",
    FRONTEND_HOST="https://openstream.example",
)
@patch("osauth.views.KeycloakClient.token_from_code")
@patch("osauth.views.KeycloakClient.user_info")
class ContextHandlerCallbackTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.org = Organisation.objects.create(
            name="Test Kommune",
            uri_name="test-kommune",
            organisation_number="25052943",
            context_handler_managed=True,
        )
        self.token = TokenResponse.model_validate(
            {
                "token_type": "Bearer",
                "access_token": "access",
                "expires_in": 300,
                "refresh_token": "refresh",
                "refresh_expires_in": 1800,
                "id_token": id_token_from("fk-adgangsstyring"),
                "not-before-policy": 0,
                "session_state": "state",
                "scope": "openid email profile",
            }
        )

    def user_info(self, privileges):
        return UserInfo(
            sub=uuid4(),
            preferred_username="123464f5-f4dc-43a8-af14-9f548db65626",
            email="anna@example.com",
            email_verified=False,
            sso_privilege_list=privileges,
        )

    def test_signs_in_to_the_organisation_of_the_scope_cvr(
        self, user_info, token_from_code
    ):
        token_from_code.return_value = self.token
        user_info.return_value = self.user_info(
            privilege_list(("25052943", "org_admin"))
        )

        response = self.client.get("/auth/code/context-handler/?code=abc")

        self.assertTrue(
            response["Location"].startswith(
                "https://openstream.example/test-kommune/sign-in-callback?"
            )
        )
        self.assertTrue(
            OrganisationMembership.objects.filter(
                organisation=self.org, role="org_admin"
            ).exists()
        )

    def test_a_cvr_of_an_organisation_not_managed_by_context_handler_gives_no_access(
        self, user_info, token_from_code
    ):
        Organisation.objects.filter(pk=self.org.pk).update(
            context_handler_managed=False
        )
        token_from_code.return_value = self.token
        user_info.return_value = self.user_info(
            privilege_list(("25052943", "org_admin"))
        )

        response = self.client.get("/auth/code/context-handler/?code=abc")

        self.assertEqual(
            response["Location"],
            "https://openstream.example/?sign_in_error=context_handler_no_access",
        )
        self.assertFalse(OrganisationMembership.objects.exists())

    def test_no_privileges_gives_no_access(self, user_info, token_from_code):
        token_from_code.return_value = self.token
        user_info.return_value = self.user_info(None)

        response = self.client.get("/auth/code/context-handler/?code=abc")

        self.assertEqual(
            response["Location"],
            "https://openstream.example/?sign_in_error=context_handler_no_access",
        )


@override_settings(KEYCLOAK_CONTEXT_HANDLER_REALM="fk-adgangsstyring")
class RealmConfigOrganisationFieldsTests(TestCase):
    """Validation of the organisation fields a realms.json entry can set."""

    def setUp(self):
        self.command = Command()

    def test_absent_fields_are_left_out(self):
        self.assertEqual(self.command._build_organisation_fields("x", {}), {})

    def test_fields_are_read(self):
        fields = self.command._build_organisation_fields(
            "x",
            {"organisation_number": " 12345678 ", "context_handler_managed": False},
        )

        self.assertEqual(
            fields,
            {"organisation_number": "12345678", "context_handler_managed": False},
        )

    def test_context_handler_managed_needs_an_organisation_number(self):
        with self.assertRaisesMessage(CommandError, "needs an 'organisation_number'"):
            self.command._build_organisation_fields(
                "x", {"context_handler_managed": True}
            )

    def test_flag_must_be_a_boolean(self):
        with self.assertRaisesMessage(CommandError, "must be true or false"):
            self.command._build_organisation_fields(
                "x", {"context_handler_managed": "yes"}
            )

    def test_organisation_number_must_be_a_non_empty_string(self):
        for bad in ("", "  ", 12345678):
            with self.subTest(bad=bad):
                with self.assertRaises(CommandError):
                    self.command._build_organisation_fields(
                        "x", {"organisation_number": bad}
                    )

    def test_context_handler_realm_must_be_the_configured_one(self):
        with self.assertRaisesMessage(CommandError, "the Context Handler realm is"):
            self.command._setup_context_handler_realm(
                "other-realm", {"uri": "other-realm", "context_handler_realm": True}
            )

    def test_context_handler_realm_takes_no_organisation_settings(self):
        with self.assertRaisesMessage(CommandError, "takes no organisation settings"):
            self.command._setup_context_handler_realm(
                "fk-adgangsstyring",
                {
                    "uri": "fk-adgangsstyring",
                    "context_handler_realm": True,
                    "users": [],
                },
            )

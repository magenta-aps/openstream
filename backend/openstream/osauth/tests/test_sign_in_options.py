from urllib.parse import parse_qs, urlparse

from django.core.management.base import CommandError
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from app.models import Organisation
from osauth.management.commands.create_realms_from_config import Command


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

    def test_callback_returns_to_the_landing_page_until_implemented(self):
        response = self.client.get("/auth/code/context-handler/?code=abc")

        self.assertEqual(response.status_code, 302)
        self.assertEqual(
            response["Location"],
            "https://openstream.example/?sign_in_error=context_handler_unavailable",
        )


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

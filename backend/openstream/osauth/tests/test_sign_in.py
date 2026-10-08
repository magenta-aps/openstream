from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from app.models import User
from osauth.keycloak import TokenResponse
from osauth.utils import configure_keycloak_session

from .helpers import id_token_from


class LastLoginTests(TestCase):
    """configure_keycloak_session records the sign-in on the user.

    It is the one place every Keycloak sign-in passes through, and Django's
    own `login()`, which would otherwise set `last_login`, is never called.
    """

    def setUp(self):
        self.user = User.objects.create(username="anna")
        # Shaped like Keycloak's token endpoint response, whose
        # "not-before-policy" key is not a valid Python keyword argument.
        self.token = TokenResponse.model_validate(
            {
                "token_type": "Bearer",
                "access_token": "access",
                "expires_in": 300,
                "refresh_token": "refresh",
                "refresh_expires_in": 1800,
                "id_token": id_token_from("ltk"),
                "not-before-policy": 0,
                "session_state": "state",
                "scope": "openid email profile",
            }
        )

    def test_first_sign_in_sets_last_login(self):
        self.assertIsNone(self.user.last_login)

        before = timezone.now()
        configure_keycloak_session(self.user, self.token)

        self.user.refresh_from_db()
        self.assertGreaterEqual(self.user.last_login, before)

    def test_later_sign_in_moves_last_login_forward(self):
        stale = timezone.now() - timezone.timedelta(days=200)
        User.objects.filter(pk=self.user.pk).update(last_login=stale)

        configure_keycloak_session(self.user, self.token)

        self.user.refresh_from_db()
        self.assertGreater(self.user.last_login, stale)


class SessionRefreshTests(TestCase):
    """The frontend keeps an active session alive by trading in its tokens."""

    def test_a_refresh_token_buys_a_fresh_pair(self):
        user = User.objects.create(username="anna")
        refresh = configure_keycloak_session(
            user,
            TokenResponse.model_validate(
                {
                    "token_type": "Bearer",
                    "access_token": "access",
                    "expires_in": 300,
                    "refresh_token": "refresh",
                    "refresh_expires_in": 1800,
                    "id_token": id_token_from("ltk"),
                    "not-before-policy": 0,
                    "session_state": "state",
                    "scope": "openid email profile",
                }
            ),
        )["refresh"]

        response = APIClient().post(
            "/api/token/refresh/", {"refresh": str(refresh)}, format="json"
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(set(response.json()), {"access", "refresh"})

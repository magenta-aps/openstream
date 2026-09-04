from django.contrib.auth.models import User
from django.test import TestCase
from django.urls import reverse
from rest_framework.test import APIClient

from app.models import UserExtended


class UserLanguagePreferenceTests(TestCase):
    """
    Which language codes the preference endpoint accepts.

    Release-guide case 1.8 switches through all five languages the user menu
    offers. Norsk used to fail: the view validates against settings.LANGUAGES,
    which was undeclared, so Django's own 99-language default applied — it has
    "nb" and "nn" but no plain "no", while the whole frontend uses "no". The
    POST came back 400, genericFetch threw, and the cookie-set and reload that
    would have applied the choice never ran, so the page stayed in the language
    it was already in.

    The five codes below are therefore not a list of "some languages that
    work": they are exactly the options in base/navbar/user-dropdown.hbs, and
    each one has to survive the round trip or that entry in the menu is dead.
    """

    OFFERED = ["da", "sv", "de", "no", "en"]

    def setUp(self):
        self.user = User.objects.create_user(username="employee", password="pw")
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)
        self.url = reverse("user_language_preference")

    def test_every_language_the_menu_offers_can_be_saved(self):
        for code in self.OFFERED:
            with self.subTest(language=code):
                response = self.client.post(self.url, {"language_preference": code})

                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.data["language_preference"], code)
                self.assertEqual(
                    UserExtended.objects.get(user=self.user).language_preference, code
                )

    def test_the_saved_language_reads_back(self):
        self.client.post(self.url, {"language_preference": "no"})

        response = self.client.get(self.url)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["language_preference"], "no")

    def test_a_language_the_frontend_cannot_render_is_refused(self):
        # The other half of the same defect: validating against Django's default
        # accepted any of its 99 codes, and a preference the render path does not
        # know falls back to English — a setting that saves and does nothing.
        response = self.client.post(self.url, {"language_preference": "zh-hans"})

        self.assertEqual(response.status_code, 400)
        self.assertIn("zh-hans", response.data["error"])

    def test_nb_is_not_accepted_in_place_of_no(self):
        # Django's spelling of Norwegian Bokmål. Accepting it would store a code
        # the cookie, <html lang> and translations.json have no entry for.
        response = self.client.post(self.url, {"language_preference": "nb"})

        self.assertEqual(response.status_code, 400)

    def test_a_missing_language_is_refused(self):
        response = self.client.post(self.url, {})

        self.assertEqual(response.status_code, 400)
        self.assertEqual(
            UserExtended.objects.get(user=self.user).language_preference, "en"
        )

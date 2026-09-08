from django.contrib.auth.models import User
from rest_framework.test import APITestCase

from app.models import (
    THEME_COLOR_ROLES,
    Branch,
    CustomFont,
    DisplayWebsite,
    Organisation,
    OrganisationMembership,
    OrganisationTheme,
    SlideshowPlayerAPIKey,
    SubOrganisation,
)
from app.serializers.assets import derive_ink


def a_palette(**overrides):
    """A complete, valid set of colour roles."""
    colors = {role: "#123456" for role in THEME_COLOR_ROLES}
    colors.update(overrides)
    return colors


class OrganisationThemeAPITests(APITestCase):
    """
    An organisation's own slide themes.

    Two properties matter more here than in the other settings endpoints, and
    both are why this endpoint is not simply a copy of CustomColorAPIView.

    A theme has to be readable by a *display*, which has no user account and
    authenticates with a branch-scoped API key -- a screen that cannot read the
    theme it was told to render falls back to the built-in colours, which is the
    organisation's branding silently absent from the one place it is for. So the
    read path deliberately accepts an API key, and these tests pin that it still
    refuses a key belonging to another organisation.

    And a theme is written by an organisation admin only, while every member may
    read one, so the read and write gates are different checks rather than one
    permission class -- which is exactly the shape that tends to drift apart.
    """

    def setUp(self):
        self.org = Organisation.objects.create(name="Org A")
        self.other_org = Organisation.objects.create(name="Org B")

        self.suborg = SubOrganisation.objects.create(
            name="Suborg A1", organisation=self.org
        )
        self.branch = Branch.objects.create(
            name="Branch A1", suborganisation=self.suborg
        )

        self.admin = User.objects.create_user(username="admin", password="pw")
        OrganisationMembership.objects.create(
            user=self.admin, organisation=self.org, role="org_admin"
        )

        self.employee = User.objects.create_user(username="employee", password="pw")
        OrganisationMembership.objects.create(
            user=self.employee,
            organisation=self.org,
            suborganisation=self.suborg,
            branch=self.branch,
            role="employee",
        )

        self.outsider = User.objects.create_user(username="outsider", password="pw")
        OrganisationMembership.objects.create(
            user=self.outsider, organisation=self.other_org, role="org_admin"
        )

        self.font = CustomFont.objects.create(
            organisation=self.org, name="Brand Bold", font_url="https://x.test/b.woff2"
        )

        self.list_url = f"/api/slide-themes/?organisation_id={self.org.id}"

    def detail_url(self, theme_id, organisation=None):
        org = organisation or self.org
        return f"/api/slide-themes/{theme_id}/?organisation_id={org.id}"

    def api_key_for(self, branch):
        """
        A branch already has a key: one is created by a signal the moment the
        branch is, so creating a second violates the OneToOne.
        """
        key, _created = SlideshowPlayerAPIKey.objects.get_or_create(branch=branch)
        return str(key.key)

    def create_theme(self, name="Brand", **kwargs):
        return OrganisationTheme.objects.create(
            organisation=self.org, name=name, colors=a_palette(), **kwargs
        )

    # -- reading -----------------------------------------------------------

    def test_any_member_may_read_the_themes(self):
        self.create_theme()
        self.client.force_authenticate(user=self.employee)

        response = self.client.get(self.list_url)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.data["themes"]), 1)

    def test_a_member_of_another_organisation_may_not_read_them(self):
        self.create_theme()
        self.client.force_authenticate(user=self.outsider)

        response = self.client.get(self.list_url)

        self.assertEqual(response.status_code, 403)

    def test_the_list_carries_the_policy_with_the_themes(self):
        """
        One request answers both "which themes may I offer" and "what does a
        built-in name resolve to". Two would be free to disagree with each other
        in between.
        """
        theme = self.create_theme()
        self.org.slide_themes_mode = "only"
        self.org.save()
        self.client.force_authenticate(user=self.admin)

        response = self.client.get(self.list_url)

        self.assertEqual(response.data["mode"], "only")
        self.assertEqual(response.data["default_theme_id"], theme.id)

    def test_the_first_theme_stands_in_for_an_unset_default(self):
        """
        Switching to 'only' must never leave a screen with nothing to resolve
        to merely because nobody picked a default.
        """
        first = self.create_theme(name="Aaa", position=1)
        self.create_theme(name="Bbb", position=2)
        self.client.force_authenticate(user=self.admin)

        response = self.client.get(self.list_url)

        self.assertIsNone(self.org.default_slide_theme_id)
        self.assertEqual(response.data["default_theme_id"], first.id)

    def test_no_themes_leaves_the_default_empty_rather_than_erroring(self):
        self.client.force_authenticate(user=self.admin)

        response = self.client.get(self.list_url)

        self.assertEqual(response.status_code, 200)
        self.assertIsNone(response.data["default_theme_id"])
        self.assertEqual(response.data["themes"], [])

    # -- reading as a display ---------------------------------------------

    def test_a_display_may_read_themes_with_its_api_key(self):
        self.create_theme()
        response = self.client.get(
            self.list_url, HTTP_X_API_KEY=self.api_key_for(self.branch)
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.data["themes"]), 1)

    def test_an_api_key_from_another_organisation_is_refused(self):
        self.create_theme()
        other_suborg = SubOrganisation.objects.create(
            name="Suborg B1", organisation=self.other_org
        )
        other_branch = Branch.objects.create(
            name="Branch B1", suborganisation=other_suborg
        )
        response = self.client.get(
            self.list_url, HTTP_X_API_KEY=self.api_key_for(other_branch)
        )

        self.assertEqual(response.status_code, 403)

    def test_a_display_may_name_itself_instead_of_its_organisation(self):
        """A screen knows its own id; it does not necessarily know its org."""
        self.create_theme()
        display = DisplayWebsite.objects.create(name="Screen 1", branch=self.branch)

        response = self.client.get(
            f"/api/slide-themes/?displayWebsiteId={display.id}",
            HTTP_X_API_KEY=self.api_key_for(self.branch),
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.data["themes"]), 1)

    # -- writing -----------------------------------------------------------

    def test_an_org_admin_may_create_a_theme(self):
        self.client.force_authenticate(user=self.admin)

        response = self.client.post(
            self.list_url,
            {"name": "Brand", "colors": a_palette(), "font_header_text": self.font.id},
            format="json",
        )

        self.assertEqual(response.status_code, 201)
        self.assertEqual(OrganisationTheme.objects.count(), 1)

    def test_a_non_admin_member_may_not_create_a_theme(self):
        self.client.force_authenticate(user=self.employee)

        response = self.client.post(
            self.list_url, {"name": "Brand", "colors": a_palette()}, format="json"
        )

        self.assertEqual(response.status_code, 403)
        self.assertEqual(OrganisationTheme.objects.count(), 0)

    def test_an_admin_of_another_organisation_may_not_create_a_theme(self):
        self.client.force_authenticate(user=self.outsider)

        response = self.client.post(
            self.list_url, {"name": "Brand", "colors": a_palette()}, format="json"
        )

        self.assertEqual(response.status_code, 403)

    def test_a_theme_of_another_organisation_is_not_reachable_by_pk(self):
        """
        The org comes from a query parameter, so a detail lookup that trusted
        the pk alone would be a cross-tenant read.
        """
        theirs = OrganisationTheme.objects.create(
            organisation=self.other_org, name="Theirs", colors=a_palette()
        )
        self.client.force_authenticate(user=self.admin)

        response = self.client.get(self.detail_url(theirs.id))

        self.assertEqual(response.status_code, 404)

    def test_an_org_admin_may_delete_a_theme(self):
        theme = self.create_theme()
        self.client.force_authenticate(user=self.admin)

        response = self.client.delete(self.detail_url(theme.id))

        self.assertEqual(response.status_code, 204)
        self.assertEqual(OrganisationTheme.objects.count(), 0)

    # -- validation --------------------------------------------------------

    def test_a_missing_colour_role_is_rejected(self):
        """
        A theme is self-contained: half its roles from one theme and half from
        a built-in is not a look anyone chose.
        """
        colors = a_palette()
        del colors["accent"]
        self.client.force_authenticate(user=self.admin)

        response = self.client.post(
            self.list_url, {"name": "Brand", "colors": colors}, format="json"
        )

        self.assertEqual(response.status_code, 400)
        self.assertIn("accent", str(response.data))

    def test_an_unknown_colour_role_is_rejected(self):
        self.client.force_authenticate(user=self.admin)

        response = self.client.post(
            self.list_url,
            {"name": "Brand", "colors": a_palette(sparkle="#ffffff")},
            format="json",
        )

        self.assertEqual(response.status_code, 400)
        self.assertIn("sparkle", str(response.data))

    def test_a_colour_that_is_not_a_hex_value_is_rejected(self):
        self.client.force_authenticate(user=self.admin)

        response = self.client.post(
            self.list_url,
            {"name": "Brand", "colors": a_palette(bg="rebeccapurple")},
            format="json",
        )

        self.assertEqual(response.status_code, 400)

    def test_a_font_from_another_organisation_is_rejected(self):
        """It would resolve to a URL this organisation's displays cannot load."""
        theirs = CustomFont.objects.create(
            organisation=self.other_org,
            name="Theirs",
            font_url="https://y.test/t.woff2",
        )
        self.client.force_authenticate(user=self.admin)

        response = self.client.post(
            self.list_url,
            {"name": "Brand", "colors": a_palette(), "font_text": theirs.id},
            format="json",
        )

        self.assertEqual(response.status_code, 400)

    def test_a_duplicate_name_within_the_organisation_is_rejected(self):
        self.create_theme(name="Brand")
        self.client.force_authenticate(user=self.admin)

        response = self.client.post(
            self.list_url, {"name": "Brand", "colors": a_palette()}, format="json"
        )

        self.assertEqual(response.status_code, 400)

    # -- the derived ink role ---------------------------------------------

    def test_ink_is_derived_from_the_surface_rather_than_supplied(self):
        """
        `ink` is pure black or white for the things that are drawn rather than
        styled -- ddf-events paints its QR code onto a canvas, and a canvas
        takes a colour, not a var(). Letting an administrator choose it invites
        the one answer that makes the code unscannable.
        """
        self.client.force_authenticate(user=self.admin)

        self.client.post(
            self.list_url,
            {"name": "Light", "colors": a_palette(surface="#ffffff")},
            format="json",
        )
        self.client.post(
            self.list_url,
            {"name": "Dark", "colors": a_palette(surface="#000000")},
            format="json",
        )

        self.assertEqual(
            OrganisationTheme.objects.get(name="Light").colors["ink"], "#000"
        )
        self.assertEqual(
            OrganisationTheme.objects.get(name="Dark").colors["ink"], "#fff"
        )

    def test_a_supplied_ink_is_ignored_rather_than_rejected(self):
        """A client round-tripping a theme it just read must not be failed."""
        self.client.force_authenticate(user=self.admin)

        response = self.client.post(
            self.list_url,
            {"name": "Brand", "colors": a_palette(surface="#ffffff", ink="#fff")},
            format="json",
        )

        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.data["colors"]["ink"], "#000")

    def test_derive_ink_matches_the_built_in_themes(self):
        self.assertEqual(derive_ink("#ffffff"), "#000")
        self.assertEqual(derive_ink("#000000"), "#fff")
        # $darkest-gray, the `dark` theme's surface, which ships ink #fff.
        self.assertEqual(derive_ink("#212529"), "#fff")

    # -- the policy --------------------------------------------------------

    def test_an_org_admin_may_change_the_mode(self):
        theme = self.create_theme()
        self.client.force_authenticate(user=self.admin)

        response = self.client.patch(
            self.list_url,
            {"mode": "only", "default_theme_id": theme.id},
            format="json",
        )

        self.org.refresh_from_db()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.org.slide_themes_mode, "only")
        self.assertEqual(self.org.default_slide_theme_id, theme.id)

    def test_a_non_admin_may_not_change_the_mode(self):
        self.client.force_authenticate(user=self.employee)

        response = self.client.patch(self.list_url, {"mode": "only"}, format="json")

        self.assertEqual(response.status_code, 403)

    def test_an_unknown_mode_is_rejected(self):
        self.client.force_authenticate(user=self.admin)

        response = self.client.patch(
            self.list_url, {"mode": "brand-only"}, format="json"
        )

        self.assertEqual(response.status_code, 400)

    def test_a_default_theme_from_another_organisation_is_rejected(self):
        theirs = OrganisationTheme.objects.create(
            organisation=self.other_org, name="Theirs", colors=a_palette()
        )
        self.client.force_authenticate(user=self.admin)

        response = self.client.patch(
            self.list_url, {"default_theme_id": theirs.id}, format="json"
        )

        self.assertEqual(response.status_code, 404)

    # -- fonts going away --------------------------------------------------

    def test_deleting_a_font_leaves_the_theme_usable(self):
        """
        A font can be deleted from Global Settings while a theme still names it.
        The role falls back to the theme's default font; the alternative -- a
        theme that cannot be saved, or one pointing at a file that 404s on every
        screen -- is worse than a role quietly reverting.
        """
        theme = self.create_theme(font_header_text=self.font)

        self.font.delete()
        theme.refresh_from_db()

        self.assertIsNone(theme.font_header_text_id)
        self.assertEqual(OrganisationTheme.objects.count(), 1)

import importlib
from io import StringIO

from django.apps import apps
from django.contrib.auth.models import User
from django.core.management import call_command
from django.test import SimpleTestCase, TestCase
from rest_framework.test import APITestCase

from app.models import (
    Branch,
    CustomFont,
    Organisation,
    OrganisationMembership,
    SlideTemplate,
    Slideshow,
    SlideshowVersion,
    SubOrganisation,
)

migration = importlib.import_module(
    "app.migrations.0081_reference_custom_fonts_by_uuid"
)
FamilyRewriter = migration.FamilyRewriter


def tiptap_html(family):
    """A textbox's stored HTML, as Tiptap's getHTML serialises it."""
    return (
        '<p><span style="font-family: &quot;'
        + family
        + "&quot;, &quot;Figtree Variable&quot;, &quot;Noto Color Emoji&quot;; "
        'font-size: 3.5cqw">Hello</span></p>'
    )


def textbox(family):
    html = tiptap_html(family)
    return {
        "id": 1,
        "type": "textbox",
        "fontFamily": family,
        "tiptapContent": html,
        "text": html,
    }


class FamilyRewriterTests(SimpleTestCase):
    def rewrite(self, data, fonts=(("Old Sans", "osf-1"),)):
        return FamilyRewriter(fonts).rewrite(data)

    def test_rewrites_element_keys_and_tiptap_html(self):
        data = {
            "slides": [
                {
                    "elements": [
                        textbox("Old Sans"),
                        {
                            "type": "table",
                            "headerFontFamily": "Old Sans",
                            "rowFontFamily": "Other",
                        },
                    ]
                }
            ]
        }

        new, changed = self.rewrite(data)

        self.assertTrue(changed)
        box, table = new["slides"][0]["elements"]
        self.assertEqual(box, textbox("osf-1"))
        self.assertEqual(table["headerFontFamily"], "osf-1")
        self.assertEqual(table["rowFontFamily"], "Other")
        # The input is left alone.
        self.assertEqual(data["slides"][0]["elements"][0]["fontFamily"], "Old Sans")

    def test_legacy_quote_forms(self):
        cases = {
            "font-family: 'Old Sans'": "font-family: 'osf-1'",
            'font-family:"Old Sans", sans-serif': 'font-family:"osf-1", sans-serif',
            "font-family: &#39;Old Sans&#39;;": "font-family: &#39;osf-1&#39;;",
            '<span style="font-family: Old Sans">': '<span style="font-family: osf-1">',
            "font-family: Old Sans; color: red": "font-family: osf-1; color: red",
            "font-family: Old Sans !important": "font-family: osf-1 !important",
            "font-family: 'Old Sans' !important": "font-family: 'osf-1' !important",
            # Double-escaped, as in an iframe srcdoc.
            "style=&quot;font-family: Old Sans&quot;": (
                "style=&quot;font-family: osf-1&quot;"
            ),
        }
        for before, after in cases.items():
            with self.subTest(before=before):
                self.assertEqual(
                    self.rewrite({"text": before}), ({"text": after}, True)
                )

    def test_leaves_other_names_and_text_alone(self):
        # Overlapping names are different fonts; text that merely mentions the
        # name is not a reference; global and system fonts stay name-based.
        data = {
            "elements": [
                {"fontFamily": name, "text": tiptap_html(name)}
                for name in ["Old Sans Pro", "Bold Old Sans", "Science Gothic"]
            ],
            "legacy": '<span style="font-family: Old Sans Pro">Old Sans</span>',
            "title": "Old Sans",
        }
        self.assertEqual(self.rewrite(data), (data, False))

    def test_matches_case_insensitively_with_the_oldest_font_winning(self):
        fonts = [("Dumbcount", "osf-old"), ("dumbcount", "osf-new")]
        data = {
            "exact_old": {"fontFamily": "Dumbcount"},
            "exact_new": {"fontFamily": "dumbcount", "text": tiptap_html("dumbcount")},
            "neither": {"fontFamily": "DUMBCOUNT", "text": tiptap_html("DUMBCOUNT")},
        }

        new, _ = self.rewrite(data, fonts)

        self.assertEqual(new["exact_old"], {"fontFamily": "osf-old"})
        self.assertEqual(
            new["exact_new"],
            {"fontFamily": "osf-new", "text": tiptap_html("osf-new")},
        )
        self.assertEqual(
            new["neither"],
            {"fontFamily": "osf-old", "text": tiptap_html("osf-old")},
        )

    def test_html_escaped_and_awkward_names(self):
        fonts = [
            ("A & B", "osf-amp"),
            ('Say "Hi"', "osf-quote"),
            ("O'Neil", "osf-apos"),
        ]
        data = {
            "amp": {"fontFamily": "A & B", "text": tiptap_html("A &amp; B")},
            "quote": {"fontFamily": 'Say "Hi"'},
            "apos": {"fontFamily": "O'Neil"},
        }

        new, changed = self.rewrite(data, fonts)

        self.assertTrue(changed)
        self.assertEqual(
            new["amp"], {"fontFamily": "osf-amp", "text": tiptap_html("osf-amp")}
        )
        self.assertEqual(new["quote"], {"fontFamily": "osf-quote"})
        self.assertEqual(new["apos"], {"fontFamily": "osf-apos"})

    def test_is_idempotent(self):
        data = {"elements": [textbox("osf-1")]}
        self.assertEqual(self.rewrite(data), (data, False))


class ConvertFontReferencesTests(TestCase):
    def setUp(self):
        self.org = Organisation.objects.create(name="Org")
        self.other_org = Organisation.objects.create(name="Other org")
        self.branch = self.make_branch(self.org)
        self.other_branch = self.make_branch(self.other_org)
        self.font = CustomFont.objects.create(
            organisation=self.org, name="Old Sans", font_url="https://x/old.woff2"
        )

    @staticmethod
    def make_branch(org):
        return Branch.objects.create(
            name="Branch",
            suborganisation=SubOrganisation.objects.create(
                name="Suborg", organisation=org
            ),
        )

    @staticmethod
    def deck(family):
        return {"slides": [{"elements": [textbox(family)]}]}

    def test_rewrites_slideshows_versions_and_templates(self):
        slideshow = Slideshow.objects.create(
            name="Show", branch=self.branch, slideshow_data=self.deck("Old Sans")
        )
        version = SlideshowVersion.objects.create(
            slideshow=slideshow, name="Show", slideshow_data=self.deck("Old Sans")
        )
        template = SlideTemplate.objects.create(
            organisation=self.org,
            name="Template",
            slide_data={"elements": [textbox("Old Sans")]},
        )
        untouched = Slideshow.objects.create(
            name="Global font",
            branch=self.branch,
            slideshow_data=self.deck("Science Gothic"),
        )
        updated_at = slideshow.updated_at

        migration.convert_font_references(apps, None)

        family = self.font.css_family
        for row in (slideshow, version, template, untouched):
            row.refresh_from_db()
        self.assertEqual(slideshow.slideshow_data, self.deck(family))
        self.assertEqual(version.slideshow_data, self.deck(family))
        self.assertEqual(template.slide_data, {"elements": [textbox(family)]})
        self.assertEqual(untouched.slideshow_data, self.deck("Science Gothic"))
        self.assertEqual(slideshow.updated_at, updated_at)

    def test_each_organisation_uses_its_own_fonts(self):
        other_font = CustomFont.objects.create(
            organisation=self.other_org,
            name="Old Sans",
            font_url="https://x/other-old.woff2",
        )
        mine = Slideshow.objects.create(
            name="Mine", branch=self.branch, slideshow_data=self.deck("Old Sans")
        )
        theirs = Slideshow.objects.create(
            name="Theirs",
            branch=self.other_branch,
            slideshow_data=self.deck("Old Sans"),
        )

        migration.convert_font_references(apps, None)

        mine.refresh_from_db()
        theirs.refresh_from_db()
        self.assertEqual(mine.slideshow_data, self.deck(self.font.css_family))
        self.assertEqual(theirs.slideshow_data, self.deck(other_font.css_family))

    def test_organisation_without_fonts_is_untouched(self):
        CustomFont.objects.all().delete()
        slideshow = Slideshow.objects.create(
            name="Show", branch=self.branch, slideshow_data=self.deck("Old Sans")
        )

        migration.convert_font_references(apps, None)

        slideshow.refresh_from_db()
        self.assertEqual(slideshow.slideshow_data, self.deck("Old Sans"))

    def run_command(self, *args):
        out = StringIO()
        call_command("convert_font_references", *args, stdout=out)
        return out.getvalue()

    def test_command_converts_names_saved_after_the_migration(self):
        # One element already converted, one saved by an editor tab still
        # running the old bundle: only the latter changes.
        family = self.font.css_family
        slideshow = Slideshow.objects.create(
            name="Show",
            branch=self.branch,
            slideshow_data={
                "slides": [{"elements": [textbox(family), textbox("Old Sans")]}]
            },
        )

        self.assertIn("Rewrote 1 row(s).", self.run_command())

        slideshow.refresh_from_db()
        self.assertEqual(
            slideshow.slideshow_data,
            {"slides": [{"elements": [textbox(family), textbox(family)]}]},
        )
        self.assertIn("Rewrote 0 row(s).", self.run_command())

    def test_command_dry_run_saves_nothing(self):
        slideshow = Slideshow.objects.create(
            name="Show", branch=self.branch, slideshow_data=self.deck("Old Sans")
        )

        self.assertIn("Would rewrite 1 row(s).", self.run_command("--dry-run"))

        slideshow.refresh_from_db()
        self.assertEqual(slideshow.slideshow_data, self.deck("Old Sans"))


class CustomFontFamilyApiTests(APITestCase):
    def setUp(self):
        self.org = Organisation.objects.create(name="Org")
        self.font = CustomFont.objects.create(
            organisation=self.org, name="Old Sans", font_url="https://x/old.woff2"
        )
        self.admin = User.objects.create_user(username="admin", password="pw")
        OrganisationMembership.objects.create(
            user=self.admin, organisation=self.org, role="org_admin"
        )
        self.client.force_authenticate(self.admin)

    def test_family_is_the_prefixed_uuid(self):
        response = self.client.get(f"/api/fonts/?organisation_id={self.org.pk}")

        self.assertEqual(response.status_code, 200, response.content)
        (font,) = response.json()
        self.assertEqual(font["name"], "Old Sans")
        self.assertEqual(font["family"], f"osf-{self.font.uuid}")

    def test_rename_keeps_the_family(self):
        family = self.font.css_family

        response = self.client.patch(
            f"/api/fonts/{self.font.pk}/?organisation_id={self.org.pk}",
            {"name": "New Sans"},
            format="json",
        )

        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()["family"], family)
        self.font.refresh_from_db()
        self.assertEqual(self.font.name, "New Sans")
        self.assertEqual(self.font.css_family, family)

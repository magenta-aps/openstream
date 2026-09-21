from django.test import TestCase, override_settings

from app.models import Branch, Organisation, Slideshow, SubOrganisation
from app.serializers.content import (
    GlobalSlideTemplateSerializer,
    SlideTemplateSerializer,
    SlideshowPlaylistSerializer,
    SlideshowSerializer,
)
from app.serializers.screens import DisplayWebsiteGroupSerializer
from app.validation import (
    normalize_name,
    sanitize_iframe_url,
    sanitize_slide_elements,
    sanitize_slideshow_data,
)


@override_settings(FRONTEND_HOST="https://openstream.dk")
class SanitizeIframeUrlTests(TestCase):
    def test_valid_https_url_is_kept(self):
        self.assertEqual(
            sanitize_iframe_url("https://example.com/dashboard"),
            "https://example.com/dashboard",
        )

    def test_bare_host_gets_https_prefixed(self):
        self.assertEqual(sanitize_iframe_url("example.com"), "https://example.com")

    def test_surrounding_whitespace_is_trimmed(self):
        self.assertEqual(
            sanitize_iframe_url("  https://example.com  "), "https://example.com"
        )

    def test_javascript_scheme_is_rejected(self):
        # No "//" after the colon, so this is a bare "javascript:alert(1)"
        # string: it gets prefixed to "https://javascript:alert(1)". Unlike
        # the browser's URL(), Python's urlparse doesn't validate that the
        # authority is a well-formed host[:port] on its own, so this must be
        # caught explicitly (regression: this used to slip through as a
        # "valid" URL with hostname "javascript").
        self.assertEqual(sanitize_iframe_url("javascript:alert(1)"), "")

    def test_data_scheme_is_rejected(self):
        self.assertEqual(sanitize_iframe_url("data:text/html,<script>1</script>"), "")

    def test_explicit_javascript_scheme_is_rejected(self):
        self.assertEqual(sanitize_iframe_url("javascript://alert(1)"), "")

    def test_bare_host_with_numeric_port_is_allowed(self):
        # "javascript:1234" reads as a host:port pair (no scheme intended),
        # same as "intranet:8080" below - only a non-numeric "port" segment
        # is a sign the input was actually not a host at all.
        self.assertEqual(
            sanitize_iframe_url("javascript:1234"), "https://javascript:1234"
        )

    def test_bare_host_with_port_is_prefixed(self):
        self.assertEqual(sanitize_iframe_url("intranet:8080"), "https://intranet:8080")

    def test_file_scheme_is_rejected(self):
        self.assertEqual(sanitize_iframe_url("file:///etc/passwd"), "")

    def test_own_origin_is_rejected(self):
        self.assertEqual(sanitize_iframe_url("https://openstream.dk/anything"), "")

    def test_own_origin_is_rejected_case_insensitively(self):
        self.assertEqual(sanitize_iframe_url("https://OpenStream.DK/x"), "")

    def test_different_scheme_on_own_host_is_allowed(self):
        # Only an exact (scheme, host) match to FRONTEND_HOST is unsafe; http
        # on the same host is a different origin from the browser's
        # perspective and does not carry cookies/storage for the https site.
        self.assertEqual(
            sanitize_iframe_url("http://openstream.dk"), "http://openstream.dk"
        )

    def test_empty_and_blank_input(self):
        self.assertEqual(sanitize_iframe_url(""), "")
        self.assertEqual(sanitize_iframe_url("   "), "")

    def test_non_string_input_does_not_raise(self):
        self.assertEqual(sanitize_iframe_url(None), "")
        self.assertEqual(sanitize_iframe_url(123), "")
        self.assertEqual(sanitize_iframe_url(["https://example.com"]), "")

    def test_garbage_url_does_not_raise(self):
        self.assertEqual(sanitize_iframe_url("://///"), "")


@override_settings(FRONTEND_HOST="https://openstream.dk")
class SanitizeSlideElementsTests(TestCase):
    def test_scrubs_invalid_url_on_iframe_embed_element(self):
        slide = {
            "elements": [
                {"type": "iframe-embed", "url": "javascript:alert(1)"},
            ]
        }
        sanitize_slide_elements(slide)
        self.assertEqual(slide["elements"][0]["url"], "")

    def test_keeps_valid_url_on_iframe_embed_element(self):
        slide = {
            "elements": [
                {"type": "iframe-embed", "url": "https://example.com"},
            ]
        }
        sanitize_slide_elements(slide)
        self.assertEqual(slide["elements"][0]["url"], "https://example.com")

    def test_other_element_types_are_left_untouched(self):
        slide = {
            "elements": [
                {"type": "text", "url": "javascript:alert(1)"},
            ]
        }
        sanitize_slide_elements(slide)
        self.assertEqual(slide["elements"][0]["url"], "javascript:alert(1)")

    def test_strips_persisted_undo_redo_stacks(self):
        # Local-only editor state the pre-multiplayer editor used to autosave.
        slide = {
            "id": "s1",
            "undoStack": [[{"type": "text"}]],
            "redoStack": [],
            "elements": [{"type": "text"}],
        }
        sanitize_slide_elements(slide)
        self.assertNotIn("undoStack", slide)
        self.assertNotIn("redoStack", slide)
        self.assertEqual(slide["id"], "s1")
        self.assertEqual(slide["elements"], [{"type": "text"}])

    def test_strips_undo_stacks_on_slide_without_elements(self):
        slide = {"undoStack": [], "redoStack": []}
        self.assertEqual(sanitize_slide_elements(slide), {})

    def test_non_dict_slide_does_not_raise(self):
        self.assertEqual(sanitize_slide_elements("not a slide"), "not a slide")
        self.assertIsNone(sanitize_slide_elements(None))

    def test_missing_or_malformed_elements_does_not_raise(self):
        self.assertEqual(sanitize_slide_elements({}), {})
        self.assertEqual(
            sanitize_slide_elements({"elements": "not a list"}),
            {"elements": "not a list"},
        )
        slide = {"elements": ["not a dict", 42, None]}
        sanitize_slide_elements(slide)  # must not raise (test will fail if it does)


@override_settings(FRONTEND_HOST="https://openstream.dk")
class SanitizeSlideshowDataTests(TestCase):
    def test_scrubs_across_multiple_slides(self):
        sd = {
            "slides": [
                {"elements": [{"type": "iframe-embed", "url": "https://good.com"}]},
                {
                    "elements": [
                        {"type": "iframe-embed", "url": "https://openstream.dk"}
                    ]
                },
            ]
        }
        sanitize_slideshow_data(sd)
        self.assertEqual(sd["slides"][0]["elements"][0]["url"], "https://good.com")
        self.assertEqual(sd["slides"][1]["elements"][0]["url"], "")

    def test_strips_undo_redo_stacks_from_every_slide(self):
        sd = {
            "slides": [
                {"id": "a", "undoStack": [[{"type": "text"}]], "redoStack": []},
                {"id": "b", "undoStack": [], "redoStack": [[{"type": "image"}]]},
            ]
        }
        sanitize_slideshow_data(sd)
        for slide in sd["slides"]:
            self.assertNotIn("undoStack", slide)
            self.assertNotIn("redoStack", slide)
        self.assertEqual([s["id"] for s in sd["slides"]], ["a", "b"])

    def test_non_dict_or_missing_slides_does_not_raise(self):
        self.assertEqual(sanitize_slideshow_data("garbage"), "garbage")
        self.assertEqual(sanitize_slideshow_data({}), {})
        self.assertEqual(
            sanitize_slideshow_data({"slides": "not a list"}),
            {"slides": "not a list"},
        )


class NormalizeNameTests(TestCase):
    """normalize_name(): the invisible characters that must not reach a name."""

    def test_strips_autohyphenate_output(self):
        # What a name copied out of any admin table actually contains: one soft
        # hyphen between every character, courtesy of autoHyphenate().
        copied = "\u00ad".join("Reception Screen")
        self.assertEqual(normalize_name(copied), "Reception Screen")

    def test_strips_every_targeted_character(self):
        for char, label in (
            ("\u00ad", "soft hyphen"),
            ("\u200b", "zero width space"),
            ("\u200c", "zero width non-joiner"),
            ("\u200d", "zero width joiner"),
            ("\u2060", "word joiner"),
            ("\ufeff", "zero width no-break space"),
        ):
            with self.subTest(char=label):
                self.assertEqual(normalize_name(f"Foy{char}er"), "Foyer")

    def test_leaves_a_clean_name_untouched(self):
        self.assertEqual(normalize_name("Foyer 16:9"), "Foyer 16:9")

    def test_keeps_a_real_hyphen(self):
        # U+002D is a character the user typed and can see; only the invisible
        # U+00AD is the problem.
        self.assertEqual(normalize_name("Foyer-Screen"), "Foyer-Screen")

    def test_keeps_non_ascii_names(self):
        self.assertEqual(
            normalize_name("Hovedindgang \u00e6\u00f8\u00e5"),
            "Hovedindgang \u00e6\u00f8\u00e5",
        )

    def test_leaves_whitespace_alone(self):
        # Deliberate: trimming and collapsing runs would change names in ways
        # nobody asked for, and the clients already trim.
        self.assertEqual(normalize_name("  Foyer  "), "  Foyer  ")

    def test_no_break_space_is_kept(self):
        # Also deliberate -- it renders as something the user can see.
        self.assertEqual(normalize_name("Foyer\u00a0Screen"), "Foyer\u00a0Screen")

    def test_a_name_of_only_invisibles_becomes_empty(self):
        # Which then fails the field's own blank validation, as it should.
        self.assertEqual(normalize_name("\u00ad\u200b"), "")

    def test_non_strings_pass_through(self):
        # DRF's field validation is what should report a wrong type.
        self.assertIsNone(normalize_name(None))
        self.assertEqual(normalize_name(42), 42)


class SerializerNameNormalizationTests(TestCase):
    """NormalizedNameMixin, through DRF's own validation.

    normalize_name() being correct is not enough: the mixin has to actually be
    in the bases of every serializer that writes a name, and DRF has to reach
    validate_name when the field arrives. These go through is_valid() so both
    are covered -- a serializer that loses the mixin fails here rather than
    silently going back to storing whatever was pasted.
    """

    # A name as it comes off the clipboard from any admin table: autoHyphenate
    # joins every character with a soft hyphen.
    PASTED = "\u00ad".join("Foyer Screen")

    def setUp(self):
        self.org = Organisation.objects.create(name="Org A")
        self.suborg = SubOrganisation.objects.create(
            name="Suborg A1", organisation=self.org
        )
        self.branch = Branch.objects.create(
            name="Branch A1", suborganisation=self.suborg
        )

    def assert_normalizes(self, serializer_class, extra=None):
        serializer = serializer_class(data={"name": self.PASTED, **(extra or {})})
        self.assertTrue(serializer.is_valid(), serializer.errors)
        self.assertEqual(serializer.validated_data["name"], "Foyer Screen")

    def test_slideshow(self):
        self.assert_normalizes(SlideshowSerializer)

    def test_slideshow_playlist(self):
        self.assert_normalizes(SlideshowPlaylistSerializer)

    def test_slide_template(self):
        self.assert_normalizes(
            SlideTemplateSerializer, {"organisation_id": self.org.pk}
        )

    def test_global_slide_template(self):
        self.assert_normalizes(GlobalSlideTemplateSerializer)

    def test_display_website_group(self):
        # A group's own validate() insists on exactly one default, so this one
        # needs a real slideshow to point at.
        slideshow = Slideshow.objects.create(name="Default", branch=self.branch)
        self.assert_normalizes(
            DisplayWebsiteGroupSerializer, {"default_slideshow_id": slideshow.pk}
        )

    def test_a_clean_name_is_left_alone(self):
        serializer = SlideshowSerializer(
            data={"name": "Foyer-Screen \u00e6\u00f8\u00e5"}
        )
        self.assertTrue(serializer.is_valid(), serializer.errors)
        self.assertEqual(
            serializer.validated_data["name"], "Foyer-Screen \u00e6\u00f8\u00e5"
        )

from django.test import TestCase, override_settings

from app.validation import (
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

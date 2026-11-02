from django.test import SimpleTestCase

from app.document_references import extract_document_ids


class ExtractDocumentIdsTests(SimpleTestCase):
    def test_slideshow_shape(self):
        data = {
            "slides": [
                {"elements": [{"type": "image", "content": 1}]},
                {"elements": [{"type": "video", "content": 2}]},
            ]
        }
        self.assertEqual(extract_document_ids(data), {1, 2})

    def test_template_shape(self):
        data = {"elements": [{"type": "image", "content": 3}]}
        self.assertEqual(extract_document_ids(data), {3})

    def test_mask_fields(self):
        data = {
            "elements": [
                {"type": "mask", "maskSourceId": 4, "contentMediaId": 5},
            ]
        }
        self.assertEqual(extract_document_ids(data), {4, 5})

    def test_background_image(self):
        slideshow = {"slides": [{"backgroundImage": 6, "elements": []}]}
        template = {"backgroundImage": "7", "elements": []}
        self.assertEqual(extract_document_ids(slideshow), {6})
        self.assertEqual(extract_document_ids(template), {7})

    def test_string_ids_normalised_to_int(self):
        data = {
            "slides": [
                {
                    "backgroundImage": " 8 ",
                    "elements": [
                        {"type": "image", "content": "9"},
                        {"type": "mask", "maskSourceId": "10"},
                    ],
                }
            ]
        }
        self.assertEqual(extract_document_ids(data), {8, 9, 10})

    def test_same_id_as_int_and_string_is_deduplicated(self):
        data = {
            "slides": [
                {"elements": [{"type": "image", "content": 11}]},
                {"elements": [{"type": "image", "content": "11"}]},
            ]
        }
        self.assertEqual(extract_document_ids(data), {11})

    def test_content_ignored_for_non_media_elements(self):
        data = {
            "elements": [
                {"type": "tiptap-textbox", "content": "42"},
                {"type": "html", "content": 43},
                {"content": 44},
            ]
        }
        self.assertEqual(extract_document_ids(data), set())

    def test_invalid_values_ignored(self):
        data = {
            "backgroundImage": True,
            "elements": [
                {"type": "image", "content": None},
                {"type": "image", "content": ""},
                {"type": "image", "content": "abc"},
                {"type": "image", "content": "1.5"},
                {"type": "image", "content": 0},
                {"type": "image", "content": -3},
                {"type": "image", "content": 2.0},
                {"type": "image", "content": "²"},
                {"type": "mask", "maskSourceId": False, "contentMediaId": {}},
            ],
        }
        self.assertEqual(extract_document_ids(data), set())

    def test_malformed_data_does_not_raise(self):
        for data in (
            None,
            [],
            "x",
            {},
            {"slides": None},
            {"slides": [None, "x", {"elements": None}]},
            {"slides": [{"elements": [None, 1, "x"]}]},
        ):
            with self.subTest(data=data):
                self.assertEqual(extract_document_ids(data), set())

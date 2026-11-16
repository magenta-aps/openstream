from unittest import mock

from django.test import SimpleTestCase, TestCase, override_settings
from rest_framework.test import APITestCase

from app.document_references import (
    DOCUMENT_UPLOAD_DIR,
    extract_document_ids,
    extract_document_references,
    resolve_document_ids,
)
from app.models import (
    Branch,
    Document,
    GlobalSlideTemplate,
    Organisation,
    SlideTemplate,
    Slideshow,
    SlideshowVersion,
    SubOrganisation,
)
from app.views.documents import find_document_usage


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
                {"type": "image", "content": 2**63},
                {"type": "image", "content": "99999999999999999999"},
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


class ExtractDocumentFileNamesTests(SimpleTestCase):
    """Direct media URLs, as global templates store them."""

    def file_names(self, data):
        return extract_document_references(data)[1]

    def test_upload_dir_matches_the_document_model(self):
        self.assertEqual(
            Document._meta.get_field("file").upload_to, DOCUMENT_UPLOAD_DIR
        )

    def test_urls_in_every_reference_field(self):
        data = {
            "backgroundImage": "https://s3.example/bucket/uploads/bg.png",
            "elements": [
                {"type": "image", "content": "http://api.example/media/uploads/a.png"},
                {"type": "video", "content": "https://s3.example/b/uploads/v.mp4"},
                {
                    "type": "mask",
                    "maskSourceId": "https://s3.example/b/uploads/m.png",
                    "contentMediaId": "https://s3.example/b/uploads/c.webp",
                },
            ],
        }
        self.assertEqual(
            self.file_names(data),
            {
                "uploads/bg.png",
                "uploads/a.png",
                "uploads/v.mp4",
                "uploads/m.png",
                "uploads/c.webp",
            },
        )
        self.assertEqual(extract_document_ids(data), set())

    def test_url_is_unquoted_and_query_ignored(self):
        data = {
            "elements": [
                {
                    "type": "image",
                    "content": " HTTPS://x.example/uploads/my%20logo.png?v=2#f ",
                }
            ]
        }
        self.assertEqual(self.file_names(data), {"uploads/my logo.png"})

    def test_non_upload_urls_ignored(self):
        data = {
            "elements": [
                {"type": "image", "content": "https://cdn.example/a.png"},
                {"type": "image", "content": "https://x.example/myuploads/a.png"},
                {"type": "image", "content": "https://x.example/uploads/"},
                {"type": "image", "content": "https://x.example/uploads/sub/a.png"},
                {"type": "image", "content": "/media/uploads/a.png"},
                {"type": "image", "content": "ftp://x.example/uploads/a.png"},
                {"type": "image", "content": "https://[bad/uploads/a.png"},
                {
                    "type": "tiptap-textbox",
                    "content": "https://x.example/uploads/t.png",
                },
            ]
        }
        self.assertEqual(self.file_names(data), set())


class ResolveDocumentIdsTests(TestCase):
    def setUp(self):
        org = Organisation.objects.create(name="Org A")
        suborg = SubOrganisation.objects.create(name="Suborg A1", organisation=org)
        self.branch = Branch.objects.create(name="Branch A1", suborganisation=suborg)
        self.document = Document.objects.create(
            title="Logo", branch=self.branch, file="uploads/logo.png"
        )

    def url(self, document):
        return f"https://s3.example/bucket/{document.file.name}"

    def test_urls_resolve_to_documents_alongside_ids(self):
        data = {
            "backgroundImage": 5,
            "elements": [
                {"type": "image", "content": self.url(self.document)},
                {"type": "image", "content": "https://s3.example/b/uploads/gone.png"},
            ],
        }
        self.assertEqual(resolve_document_ids(data), {5, self.document.pk})

    def test_shared_file_name_references_every_document(self):
        """Same upload twice gives the same hashed name; both are in use."""
        twin = Document.objects.create(
            title="Logo copy", branch=self.branch, file="uploads/logo.png"
        )
        self.assertEqual(twin.file.name, self.document.file.name)

        data = {"elements": [{"type": "image", "content": self.url(self.document)}]}
        self.assertEqual(resolve_document_ids(data), {self.document.pk, twin.pk})

    def test_no_query_without_urls(self):
        with self.assertNumQueries(0):
            self.assertEqual(resolve_document_ids(image_deck(1)), {1})


def image_deck(*doc_ids):
    """A slideshow_data blob with one image element per id."""
    return {
        "slides": [
            {"elements": [{"type": "image", "content": doc_id} for doc_id in doc_ids]}
        ]
    }


class ReferencedDocumentIdsOnSaveTests(TestCase):
    """The models' save() keeps referenced_document_ids in sync with the JSON."""

    def setUp(self):
        self.org = Organisation.objects.create(name="Org A")
        self.suborg = SubOrganisation.objects.create(
            name="Suborg A1", organisation=self.org
        )
        self.branch = Branch.objects.create(
            name="Branch A1", suborganisation=self.suborg
        )

    def stored_ids(self, obj):
        """The ids as written to the database, not as held on the instance."""
        return (
            type(obj)
            .objects.values_list("referenced_document_ids", flat=True)
            .get(pk=obj.pk)
        )

    def make_slideshow(self, slideshow_data):
        return Slideshow.objects.create(
            name="Lobby loop", branch=self.branch, slideshow_data=slideshow_data
        )

    def test_create_fills_every_model(self):
        slideshow = self.make_slideshow(image_deck(2, "1"))
        version = SlideshowVersion.objects.create(
            slideshow=slideshow, name="v1", slideshow_data=image_deck(3)
        )
        template = SlideTemplate.objects.create(
            name="Org template",
            organisation=self.org,
            slide_data={"elements": [{"type": "mask", "maskSourceId": 4}]},
        )
        global_template = GlobalSlideTemplate.objects.create(
            name="Global template",
            slide_data={"backgroundImage": 5, "elements": []},
        )

        self.assertEqual(self.stored_ids(slideshow), [1, 2])
        self.assertEqual(self.stored_ids(version), [3])
        self.assertEqual(self.stored_ids(template), [4])
        self.assertEqual(self.stored_ids(global_template), [5])

    def test_save_with_update_fields_writes_the_ids(self):
        slideshow = self.make_slideshow(image_deck(1))

        slideshow.slideshow_data = image_deck(7, 8)
        slideshow.save(update_fields=["slideshow_data", "updated_at"])

        self.assertEqual(self.stored_ids(slideshow), [7, 8])

    def test_save_with_update_fields_on_template_writes_the_ids(self):
        template = SlideTemplate.objects.create(
            name="Org template", organisation=self.org, slide_data={}
        )

        template.slide_data = {"backgroundImage": "9", "elements": []}
        template.save(update_fields=["slide_data"])

        self.assertEqual(self.stored_ids(template), [9])

    def test_removing_media_empties_the_ids(self):
        slideshow = self.make_slideshow(image_deck(1))

        slideshow.slideshow_data = {"slides": [{"elements": []}]}
        slideshow.save()

        self.assertEqual(self.stored_ids(slideshow), [])

    def test_save_of_other_fields_leaves_the_ids_alone(self):
        """A save that doesn't write the JSON mustn't write ids derived from it.

        Otherwise an unsaved in-memory edit to the JSON would leak into the
        ids, and the two would disagree in the database.
        """
        slideshow = self.make_slideshow(image_deck(1))
        version = SlideshowVersion.objects.create(
            slideshow=slideshow, name="v1", slideshow_data=image_deck(1)
        )

        slideshow.slideshow_data = image_deck(2)
        slideshow.published_version = version
        slideshow.save(update_fields=["published_version"])

        self.assertEqual(self.stored_ids(slideshow), [1])


@override_settings(COLLAB_SERVER_API_KEY="test-collab-key")
class CollabPersistReferencedDocumentIdsTests(APITestCase):
    """The collab sidecar's write-back, the main write path, stores the ids."""

    def setUp(self):
        self.org = Organisation.objects.create(name="Org A")
        self.suborg = SubOrganisation.objects.create(
            name="Suborg A1", organisation=self.org
        )
        self.branch = Branch.objects.create(
            name="Branch A1", suborganisation=self.suborg
        )

    def persist(self, url, payload):
        response = self.client.patch(
            url, payload, format="json", HTTP_X_COLLAB_KEY="test-collab-key"
        )
        self.assertEqual(response.status_code, 200, response.content)

    def test_slideshow_persist(self):
        slideshow = Slideshow.objects.create(
            name="Lobby loop", branch=self.branch, slideshow_data=image_deck(1)
        )

        self.persist(
            f"/api/collab/persist/{slideshow.pk}/",
            {
                "slideshow_data": {
                    "slides": [
                        {
                            "backgroundImage": 3,
                            "elements": [{"type": "video", "content": "2"}],
                        }
                    ]
                }
            },
        )

        slideshow.refresh_from_db()
        self.assertEqual(slideshow.referenced_document_ids, [2, 3])

    @override_settings(EXPRESS_REFRESH_URL="http://express.test/refresh")
    def test_slideshow_persist_does_not_refresh_screens(self):
        """save() adds referenced_document_ids to update_fields; an autosave
        must still count as a working-copy-only save, which screens ignore."""
        slideshow = Slideshow.objects.create(
            name="Lobby loop", branch=self.branch, slideshow_data=image_deck(1)
        )

        with mock.patch("app.signals.requests.get") as notify:
            self.persist(
                f"/api/collab/persist/{slideshow.pk}/",
                {"slideshow_data": image_deck(2)},
            )
            notify.assert_not_called()

            # Publishing still refreshes screens.
            version = SlideshowVersion.objects.create(
                slideshow=slideshow, name="v1", slideshow_data=image_deck(2)
            )
            slideshow.published_version = version
            slideshow.save(update_fields=["published_version"])
            notify.assert_called_once()

    def test_org_template_persist(self):
        template = SlideTemplate.objects.create(
            name="Org template", organisation=self.org, slide_data={}
        )

        self.persist(
            f"/api/collab/persist-template/org/{template.pk}/",
            {
                "slides": [
                    {
                        "elements": [
                            {"type": "mask", "maskSourceId": 4, "contentMediaId": 5}
                        ]
                    }
                ]
            },
        )

        template.refresh_from_db()
        self.assertEqual(template.referenced_document_ids, [4, 5])

    def test_global_template_persist(self):
        """Global templates persist image media as direct URLs, not ids.

        The collab write-back resolves image/mask element ids to file URLs;
        those URLs still count as references to their Documents. An external
        URL is not a reference. backgroundImage isn't resolved and stays an id.
        """
        document = Document.objects.create(
            title="Logo", branch=self.branch, file="uploads/logo.png"
        )
        template = GlobalSlideTemplate.objects.create(
            name="Global template", slide_data={}
        )

        self.persist(
            f"/api/collab/persist-template/global/{template.pk}/",
            {
                "slides": [
                    {
                        "backgroundImage": 6,
                        "elements": [
                            {"type": "image", "content": document.pk},
                            {"type": "image", "content": "https://cdn.example/a.png"},
                        ],
                    }
                ]
            },
        )

        template.refresh_from_db()
        # The id really was replaced by a URL before being stored.
        stored_content = template.slide_data["elements"][0]["content"]
        self.assertTrue(stored_content.startswith("http"), stored_content)
        self.assertEqual(template.referenced_document_ids, sorted([6, document.pk]))


class FindDocumentUsageTests(TestCase):
    """find_document_usage() looks references up via referenced_document_ids."""

    def setUp(self):
        self.org = Organisation.objects.create(name="Org A")
        self.suborg = SubOrganisation.objects.create(
            name="Suborg A1", organisation=self.org
        )
        self.branch = Branch.objects.create(
            name="Branch A1", suborganisation=self.suborg
        )
        # A file name only: nothing here reads the file itself.
        self.document = Document.objects.create(
            title="Logo", branch=self.branch, file="uploads/logo.png"
        )
        self.doc_id = self.document.id

    def make_slideshow(self, name, slideshow_data, branch=None):
        return Slideshow.objects.create(
            name=name, branch=branch or self.branch, slideshow_data=slideshow_data
        )

    def names(self, entries):
        return [entry["name"] for entry in entries]

    def test_finds_every_kind_of_reference(self):
        self.make_slideshow("Element", image_deck(self.doc_id))
        self.make_slideshow(
            "Background",
            {"slides": [{"backgroundImage": str(self.doc_id), "elements": []}]},
        )
        SlideTemplate.objects.create(
            name="Mask template",
            organisation=self.org,
            suborganisation=self.suborg,
            slide_data={"elements": [{"type": "mask", "contentMediaId": self.doc_id}]},
        )
        GlobalSlideTemplate.objects.create(
            name="Global",
            slide_data={"backgroundImage": self.doc_id, "elements": []},
        )

        slideshows, templates = find_document_usage(self.document)

        self.assertEqual(
            slideshows,
            [
                {"name": "Background", "detail": "Suborg A1 / Branch A1"},
                {"name": "Element", "detail": "Suborg A1 / Branch A1"},
            ],
        )
        self.assertEqual(
            templates,
            [
                {
                    "name": "Mask template",
                    "detail": "Suborganisation template · Suborg A1",
                },
                {"name": "Global", "detail": "Global template"},
            ],
        )

    def test_finds_global_template_using_a_direct_url(self):
        GlobalSlideTemplate.objects.create(
            name="Global",
            slide_data={
                "elements": [
                    {
                        "type": "image",
                        "content": f"https://s3.example/bucket/{self.document.file.name}",
                    }
                ]
            },
        )

        _, templates = find_document_usage(self.document)

        self.assertEqual(templates, [{"name": "Global", "detail": "Global template"}])

    def test_ignores_content_that_does_not_reference_the_document(self):
        self.make_slideshow("Other image", image_deck(self.doc_id + 1))
        self.make_slideshow(
            "Text",
            {
                "slides": [
                    {
                        "elements": [
                            {"type": "tiptap-textbox", "content": str(self.doc_id)}
                        ]
                    }
                ]
            },
        )

        self.assertEqual(find_document_usage(self.document), ([], []))

    def test_published_version_counts_once_per_slideshow(self):
        """Removed from the working copy but still live via published versions."""
        slideshow = self.make_slideshow("Lobby loop", image_deck())
        for name in ("v1", "v2"):
            SlideshowVersion.objects.create(
                slideshow=slideshow,
                name=name,
                slideshow_data=image_deck(self.doc_id),
            )

        slideshows, _ = find_document_usage(self.document)

        self.assertEqual(self.names(slideshows), ["Lobby loop"])

    def test_flags_slideshow_used_only_in_an_earlier_version(self):
        slideshow = self.make_slideshow("Lobby loop", image_deck())
        SlideshowVersion.objects.create(
            slideshow=slideshow, name="v1", slideshow_data=image_deck(self.doc_id)
        )
        slideshow.published_version = SlideshowVersion.objects.create(
            slideshow=slideshow, name="v2", slideshow_data=image_deck()
        )
        slideshow.save()

        slideshows, _ = find_document_usage(self.document)

        self.assertEqual(
            slideshows,
            [
                {
                    "name": "Lobby loop",
                    "detail": "Suborg A1 / Branch A1",
                    "earlier_version_only": True,
                }
            ],
        )

    def test_current_published_version_is_not_flagged(self):
        """Removed from the working copy but not republished yet: still live."""
        slideshow = self.make_slideshow("Lobby loop", image_deck())
        slideshow.published_version = SlideshowVersion.objects.create(
            slideshow=slideshow, name="v1", slideshow_data=image_deck(self.doc_id)
        )
        slideshow.save()

        slideshows, _ = find_document_usage(self.document)

        self.assertEqual(
            slideshows, [{"name": "Lobby loop", "detail": "Suborg A1 / Branch A1"}]
        )

    def test_current_published_version_is_not_flagged(self):
        slideshow = self.make_slideshow("Lobby loop", image_deck())
        version = SlideshowVersion.objects.create(
            slideshow=slideshow, name="v1", slideshow_data=image_deck(self.doc_id)
        )
        slideshow.published_version = version
        slideshow.save(update_fields=["published_version"])

        slideshows, _ = find_document_usage(self.document)

        self.assertEqual(
            slideshows, [{"name": "Lobby loop", "detail": "Suborg A1 / Branch A1"}]
        )

    def test_earlier_version_only_is_flagged(self):
        """Only an older version uses it; the published one has moved on."""
        slideshow = self.make_slideshow("Lobby loop", image_deck())
        SlideshowVersion.objects.create(
            slideshow=slideshow, name="v1", slideshow_data=image_deck(self.doc_id)
        )
        current = SlideshowVersion.objects.create(
            slideshow=slideshow, name="v2", slideshow_data=image_deck()
        )
        slideshow.published_version = current
        slideshow.save(update_fields=["published_version"])

        slideshows, _ = find_document_usage(self.document)

        self.assertEqual(
            slideshows,
            [
                {
                    "name": "Lobby loop",
                    "detail": "Suborg A1 / Branch A1",
                    "earlier_version_only": True,
                }
            ],
        )

    def test_working_copy_and_version_count_once(self):
        slideshow = self.make_slideshow("Lobby loop", image_deck(self.doc_id))
        SlideshowVersion.objects.create(
            slideshow=slideshow, name="v1", slideshow_data=image_deck(self.doc_id)
        )

        slideshows, _ = find_document_usage(self.document)

        self.assertEqual(self.names(slideshows), ["Lobby loop"])

    def test_scoped_to_the_documents_organisation(self):
        other_org = Organisation.objects.create(name="Org B")
        other_suborg = SubOrganisation.objects.create(
            name="Suborg B1", organisation=other_org
        )
        other_branch = Branch.objects.create(
            name="Branch B1", suborganisation=other_suborg
        )
        self.make_slideshow("Elsewhere", image_deck(self.doc_id), other_branch)
        SlideTemplate.objects.create(
            name="Elsewhere template",
            organisation=other_org,
            slide_data={"backgroundImage": self.doc_id},
        )

        self.assertEqual(find_document_usage(self.document), ([], []))

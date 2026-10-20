import shutil
import tempfile
from unittest import mock

import fitz  # PyMuPDF
from django.contrib.auth.models import User
from django.core.files.base import ContentFile
from django.core.files.storage import FileSystemStorage
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import SimpleTestCase, override_settings
from rest_framework.test import APITestCase
from storages.utils import get_available_overwrite_name

from app.models import (
    Branch,
    Document,
    Organisation,
    OrganisationMembership,
    SubOrganisation,
    Tag,
    TaxonomyDomain,
)
from app.utils import convert_document_pdf, create_hashed_filename


class OverwritingFileSystemStorage(FileSystemStorage):
    """Local storage that names files the way S3Storage does in production.

    With AWS_S3_FILE_OVERWRITE at its default, S3Storage never renames a file
    to avoid a clash: it overwrites, and shortens a name that is too long by
    cutting from the end. Django's own storages add a random suffix instead,
    which would hide two different uploads landing on the same key.
    """

    def __init__(self, **kwargs):
        super().__init__(allow_overwrite=True, **kwargs)

    def get_available_name(self, name, max_length=None):
        return get_available_overwrite_name(name, max_length)


class MediaStorageTestCase(APITestCase):
    """Runs each test against its own empty overwriting storage on disk."""

    def setUp(self):
        self.media_root = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.media_root, ignore_errors=True)
        storage_settings = override_settings(
            MEDIA_ROOT=self.media_root,
            STORAGES={
                "default": {
                    "BACKEND": f"{__name__}.OverwritingFileSystemStorage",
                },
                "staticfiles": {
                    "BACKEND": "django.contrib.staticfiles.storage.StaticFilesStorage",
                },
            },
        )
        storage_settings.enable()
        self.addCleanup(storage_settings.disable)

        self.org = Organisation.objects.create(name="Org")
        self.suborg = SubOrganisation.objects.create(
            name="Suborg", organisation=self.org
        )
        self.branch = Branch.objects.create(name="Branch", suborganisation=self.suborg)
        self.tag = Tag.objects.create(
            name="Tag", organisation=self.org, domain=TaxonomyDomain.MEDIA
        )
        self.admin = User.objects.create_user(username="admin", password="pw")
        OrganisationMembership.objects.create(
            user=self.admin, organisation=self.org, role="org_admin"
        )
        self.client.force_authenticate(user=self.admin)

    def upload(self, name, content, title="Title", tags=()):
        return self.client.post(
            f"/api/documents/?branch_id={self.branch.id}",
            {
                "title": title,
                "file": SimpleUploadedFile(name, content),
                "tags[]": [str(t.id) for t in tags],
            },
            format="multipart",
        )

    def edit(self, doc, title, tags=()):
        return self.client.patch(
            f"/api/documents/{doc.id}/?branch_id={self.branch.id}",
            {"title": title, "tags[]": [str(t.id) for t in tags]},
            format="multipart",
        )

    def stored_files(self):
        storage = Document._meta.get_field("file").storage
        if not storage.exists("uploads"):
            return []
        return storage.listdir("uploads")[1]


class CreateHashedFilenameTests(SimpleTestCase):
    def test_adds_the_hash_before_the_extension(self):
        self.assertEqual(
            create_hashed_filename("photo.png", "0123456789ab"),
            "photo-0123456789ab.png",
        )

    def test_shortens_the_base_and_keeps_the_hash(self):
        name = create_hashed_filename("a" * 300 + ".jpeg", "0123456789ab", 100)
        self.assertEqual(len(name), 100)
        self.assertTrue(name.endswith("-0123456789ab.jpeg"))

    def test_replaces_an_existing_hash_instead_of_adding_another(self):
        self.assertEqual(
            create_hashed_filename("uploads/doc-aaaaaaaaaaaa.png", "0123456789ab"),
            "doc-0123456789ab.png",
        )

    def test_returns_the_name_unchanged_without_a_hash(self):
        self.assertEqual(create_hashed_filename("photo.png", None), "photo.png")


class DocumentFileNameTests(MediaStorageTestCase):
    """Problem: names over 100 characters lost their hash when storage shortened
    them, so two different files with the same long name overwrote each other."""

    def test_different_files_with_the_same_long_name_are_both_kept(self):
        name = "a" * 90 + ".png"
        first = self.upload(name, b"first")
        second = self.upload(name, b"second")
        self.assertEqual(first.status_code, 201, first.data)
        self.assertEqual(second.status_code, 201, second.data)

        first_doc = Document.objects.get(pk=first.data["id"])
        second_doc = Document.objects.get(pk=second.data["id"])
        self.assertNotEqual(first_doc.file.name, second_doc.file.name)
        with first_doc.file.open("rb") as f:
            self.assertEqual(f.read(), b"first")
        with second_doc.file.open("rb") as f:
            self.assertEqual(f.read(), b"second")

    def test_a_very_long_name_fits_the_column_with_its_hash(self):
        response = self.upload("b" * 400 + ".webp", b"content")
        self.assertEqual(response.status_code, 201, response.data)

        stored = Document.objects.get(pk=response.data["id"]).file.name
        self.assertLessEqual(len(stored), Document._meta.get_field("file").max_length)
        self.assertRegex(stored, r"^uploads/b+-[0-9a-f]{12}\.webp$")

    def test_a_converted_pdf_has_one_hash(self):
        pdf = fitz.open()
        pdf.new_page()
        # Conversion normally runs in a background thread after the upload.
        with mock.patch("app.signals.convert_document_pdf"):
            response = self.upload("report.pdf", pdf.tobytes())
        self.assertEqual(response.status_code, 201, response.data)

        convert_document_pdf(response.data["id"])

        doc = Document.objects.get(pk=response.data["id"])
        self.assertEqual(doc.processing_status, Document.ProcessingStatus.COMPLETED)
        self.assertRegex(doc.file.name, r"^uploads/report-[0-9a-f]{12}\.png$")


class DocumentNullCharacterTests(MediaStorageTestCase):
    """Problem: Postgres rejects NUL, so a title containing one crashed the
    search, left an orphaned file after an upload and leaked the DB error."""

    def test_search_with_nul_does_not_crash(self):
        self.upload("x.png", b"x", title="Holiday")
        response = self.client.post(
            f"/api/documents/list/?branch_id={self.branch.id}",
            {"title": "Holi\x00day"},
            format="json",
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual([d["title"] for d in response.data["results"]], ["Holiday"])

    def test_upload_with_nul_in_title_is_rejected_before_storing_the_file(self):
        response = self.upload("x.png", b"x", title="a\x00b")
        self.assertEqual(response.status_code, 400)
        self.assertIn("Null characters are not allowed", response.data["message"])
        self.assertFalse(Document.objects.exists())
        self.assertEqual(self.stored_files(), [])

    def test_edit_with_nul_in_title_changes_nothing(self):
        doc = Document.objects.get(pk=self.upload("x.png", b"x").data["id"])

        response = self.edit(doc, "a\x00b", tags=[self.tag])

        self.assertEqual(response.status_code, 400)
        doc.refresh_from_db()
        self.assertEqual(doc.title, "Title")
        self.assertFalse(doc.tags.exists())


class DocumentSaveFailureTests(MediaStorageTestCase):
    """A failed upload leaves neither a row nor a file, and hides the error."""

    def failing_tags(self):
        tags = mock.MagicMock()
        tags.__iter__.side_effect = RuntimeError("database detail")
        return mock.patch("app.views.documents.Tag.objects.filter", return_value=tags)

    def test_a_failed_upload_removes_its_stored_file(self):
        with self.failing_tags():
            response = self.upload("x.png", b"x")

        self.assertEqual(response.status_code, 500)
        self.assertNotIn("database detail", response.data["message"])
        self.assertFalse(Document.objects.exists())
        self.assertEqual(self.stored_files(), [])

    def test_a_failed_upload_keeps_a_file_another_document_shares(self):
        # Identical uploads share one stored file.
        self.assertEqual(self.upload("x.png", b"x").status_code, 201)
        with self.failing_tags():
            response = self.upload("x.png", b"x")

        self.assertEqual(response.status_code, 500)
        doc = Document.objects.get()
        self.assertTrue(doc.file.storage.exists(doc.file.name))


class DocumentTitleValidationTests(MediaStorageTestCase):
    def test_upload_with_a_blank_title_is_rejected(self):
        response = self.upload("x.png", b"x", title="   ")
        self.assertEqual(response.status_code, 400)
        self.assertFalse(Document.objects.exists())

    def test_edit_with_a_blank_title_is_rejected(self):
        doc = Document.objects.get(pk=self.upload("x.png", b"x").data["id"])
        response = self.edit(doc, "   ")
        self.assertEqual(response.status_code, 400)
        doc.refresh_from_db()
        self.assertEqual(doc.title, "Title")

    def test_titles_are_saved_without_surrounding_whitespace(self):
        response = self.upload("x.png", b"x", title="  Holiday \n")
        self.assertEqual(response.data["title"], "Holiday")

        doc = Document.objects.get(pk=response.data["id"])
        self.assertEqual(self.edit(doc, " Summer ").data["title"], "Summer")

    def test_a_too_long_title_says_what_is_wrong(self):
        response = self.upload("x.png", b"x", title="t" * 256)
        self.assertEqual(response.status_code, 400)
        self.assertIn("at most 255 characters", response.data["message"])
        self.assertEqual(self.stored_files(), [])

    def test_a_rejected_edit_leaves_the_tags_alone(self):
        doc = Document.objects.get(pk=self.upload("x.png", b"x").data["id"])

        response = self.edit(doc, "t" * 256, tags=[self.tag])

        self.assertEqual(response.status_code, 400)
        self.assertIn("at most 255 characters", response.data["message"])
        self.assertFalse(doc.tags.exists())

    def test_an_unsupported_file_type_still_says_so(self):
        response = self.upload("x.exe", b"x")
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.data["message"], "Unsupported file type: .exe")

"""Document.file_size: stored on save, used by the info endpoint, backfilled.

Reading a size from storage is a HEAD request against S3 in production, so the
tests that must not touch storage make its size() raise.
"""

from io import StringIO
from unittest import mock

import fitz  # PyMuPDF
from django.core.management import call_command

from app.models import Document
from app.tests.test_document_views import (
    MediaStorageTestCase,
    OverwritingFileSystemStorage,
)
from app.utils import convert_document_pdf


def storage_size_fails():
    return mock.patch.object(
        OverwritingFileSystemStorage,
        "size",
        side_effect=AssertionError("storage size() was called"),
    )


class DocumentFileSizeTests(MediaStorageTestCase):
    def upload_doc(self, name="photo.png", content=b"hello"):
        response = self.upload(name, content)
        self.assertEqual(response.status_code, 201, response.data)
        return Document.objects.get(pk=response.data["id"])

    def clear_size(self, doc):
        """Make the document look like one stored before the field existed."""
        Document.objects.filter(pk=doc.pk).update(file_size=None)

    def stored_size(self, doc):
        return Document.objects.values_list("file_size", flat=True).get(pk=doc.pk)

    def info(self, doc):
        response = self.client.get(
            f"/api/documents/{doc.id}/?info=true&branch_id={self.branch.id}"
        )
        self.assertEqual(response.status_code, 200, response.data)
        return response.data

    def test_upload_stores_the_size_without_asking_storage(self):
        with storage_size_fails():
            doc = self.upload_doc(content=b"hello")

        self.assertEqual(doc.file_size, 5)

    def test_editing_keeps_the_size(self):
        doc = self.upload_doc(content=b"hello")

        response = self.edit(doc, "New title")

        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(self.stored_size(doc), 5)

    def test_converted_pdf_stores_the_size_of_the_png(self):
        pdf = fitz.open()
        pdf.new_page()
        # Conversion normally runs in a background thread after the upload.
        with mock.patch("app.signals.convert_document_pdf"):
            doc = self.upload_doc("report.pdf", pdf.tobytes())

        convert_document_pdf(doc.pk)

        doc.refresh_from_db()
        self.assertTrue(doc.file.name.endswith(".png"))
        self.assertEqual(doc.file_size, doc.file.storage.size(doc.file.name))

    def test_info_uses_the_stored_size(self):
        doc = self.upload_doc(content=b"hello")

        with storage_size_fails():
            data = self.info(doc)

        self.assertEqual(data["file_size"], 5)

    def test_info_reads_and_stores_a_missing_size(self):
        doc = self.upload_doc(content=b"hello")
        self.clear_size(doc)

        data = self.info(doc)

        self.assertEqual(data["file_size"], 5)
        self.assertEqual(self.stored_size(doc), 5)

    def test_info_tolerates_a_missing_file(self):
        doc = self.upload_doc(content=b"hello")
        self.clear_size(doc)
        doc.file.storage.delete(doc.file.name)

        data = self.info(doc)

        self.assertIsNone(data["file_size"])
        self.assertIsNone(self.stored_size(doc))

    def test_store_file_size_does_not_overwrite_a_replaced_file(self):
        """The row moved on to another file between reading and writing."""
        doc = self.upload_doc(content=b"hello")
        self.clear_size(doc)
        Document.objects.filter(pk=doc.pk).update(file="uploads/other.png")

        doc.store_file_size()

        self.assertIsNone(self.stored_size(doc))


class BackfillDocumentFileSizesTests(MediaStorageTestCase):
    def upload_doc(self, name, content):
        response = self.upload(name, content)
        self.assertEqual(response.status_code, 201, response.data)
        doc = Document.objects.get(pk=response.data["id"])
        Document.objects.filter(pk=doc.pk).update(file_size=None)
        return doc

    def run_command(self):
        out, err = StringIO(), StringIO()
        call_command("backfill_document_file_sizes", stdout=out, stderr=err)
        return out.getvalue(), err.getvalue()

    def stored_size(self, doc):
        return Document.objects.values_list("file_size", flat=True).get(pk=doc.pk)

    def test_fills_sizes_and_skips_missing_files(self):
        present = self.upload_doc("a.png", b"hello")
        missing = self.upload_doc("b.png", b"goodbye")
        missing.file.storage.delete(missing.file.name)

        out, err = self.run_command()

        self.assertEqual(self.stored_size(present), 5)
        self.assertIsNone(self.stored_size(missing))
        self.assertIn("Stored 1 file size(s).", out)
        self.assertIn("1 file(s) missing or unreadable", out)
        self.assertIn(f"Document {missing.pk}", err)

    def test_rerun_only_retries_documents_without_a_size(self):
        present = self.upload_doc("a.png", b"hello")
        missing = self.upload_doc("b.png", b"goodbye")
        missing.file.storage.delete(missing.file.name)
        self.run_command()

        out, _ = self.run_command()

        self.assertIn("1 document(s) without a file size.", out)
        self.assertEqual(self.stored_size(present), 5)

    def test_leaves_documents_that_have_a_size_alone(self):
        doc = self.upload_doc("a.png", b"hello")
        Document.objects.filter(pk=doc.pk).update(file_size=123)

        with storage_size_fails():
            out, _ = self.run_command()

        self.assertIn("0 document(s) without a file size.", out)
        self.assertEqual(self.stored_size(doc), 123)

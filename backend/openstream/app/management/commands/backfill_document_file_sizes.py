# Copyright (C) 2026 Magenta ApS, https://magenta.dk.
# Contact: info@magenta.dk.

"""Fill Document.file_size for documents stored before the field existed.

Document.save() records the size whenever a new file is stored, using the
upload itself. Older documents have no size, and reading it means one storage
request per file (a HEAD against S3), which is why this is a command and not a
migration: it can take a while, and a slow or failing storage shouldn't hold
up a deploy.

Only documents whose size is still empty are touched, so it is safe to re-run.
A file that is missing or can't be read is reported and skipped; its size stays
empty and the next run tries it again. Until a document is filled, the media
info endpoint reads the size from storage itself and stores it.

    python manage.py backfill_document_file_sizes
"""

from django.core.management.base import BaseCommand

from app.models import Document

# How often (in documents) to report progress on a large run.
LOG_EVERY = 500


class Command(BaseCommand):
    help = (
        "Read and store the file size of documents that don't have one yet. "
        "One storage request per file; missing or unreadable files are "
        "skipped and retried on the next run."
    )

    def handle(self, *args, **options):
        documents = (
            Document.objects.filter(file_size__isnull=True)
            .exclude(file="")
            .only("pk", "file")
            .order_by("pk")
        )
        total = documents.count()
        self.stdout.write(f"{total} document(s) without a file size.")

        stored = failed = 0
        for done, doc in enumerate(documents.iterator(chunk_size=200), start=1):
            try:
                doc.store_file_size()
                stored += 1
            except Exception as exc:
                failed += 1
                self.stderr.write(f"Document {doc.pk} ({doc.file.name}): {exc}")
            if done % LOG_EVERY == 0:
                self.stdout.write(f"{done}/{total} checked")

        self.stdout.write(f"Stored {stored} file size(s).")
        if failed:
            self.stdout.write(
                f"{failed} file(s) missing or unreadable; left empty and retried "
                "on the next run."
            )

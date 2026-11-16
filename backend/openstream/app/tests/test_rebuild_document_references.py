"""The rebuild_document_references command and the sync it runs.

save() keeps referenced_document_ids in sync, so every test here first puts a
row out of date with queryset update(), the way a write that skips save()
would.
"""

from io import StringIO

from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import TestCase

from app.document_references import sync_document_references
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


def image_deck(*doc_ids):
    return {
        "slides": [
            {"elements": [{"type": "image", "content": doc_id} for doc_id in doc_ids]}
        ]
    }


class RebuildDocumentReferencesTests(TestCase):
    def setUp(self):
        self.org = Organisation.objects.create(name="Org A")
        self.suborg = SubOrganisation.objects.create(
            name="Suborg A1", organisation=self.org
        )
        self.branch = Branch.objects.create(
            name="Branch A1", suborganisation=self.suborg
        )
        self.slideshow = Slideshow.objects.create(
            name="Lobby loop", branch=self.branch, slideshow_data=image_deck(1)
        )
        self.version = SlideshowVersion.objects.create(
            slideshow=self.slideshow, name="v1", slideshow_data=image_deck(2)
        )
        self.template = SlideTemplate.objects.create(
            name="Org template",
            organisation=self.org,
            slide_data={"backgroundImage": 3, "elements": []},
        )
        self.global_template = GlobalSlideTemplate.objects.create(
            name="Global template",
            slide_data={"backgroundImage": 4, "elements": []},
        )

    def make_stale(self, obj, ids=()):
        type(obj).objects.filter(pk=obj.pk).update(referenced_document_ids=list(ids))

    def stored_ids(self, obj):
        return (
            type(obj)
            .objects.values_list("referenced_document_ids", flat=True)
            .get(pk=obj.pk)
        )

    def run_command(self, *args):
        out = StringIO()
        call_command("rebuild_document_references", *args, stdout=out)
        return out.getvalue()

    def test_fixes_out_of_date_rows_in_every_model(self):
        for obj in (self.slideshow, self.version, self.template, self.global_template):
            self.make_stale(obj, [99])

        output = self.run_command()

        self.assertEqual(self.stored_ids(self.slideshow), [1])
        self.assertEqual(self.stored_ids(self.version), [2])
        self.assertEqual(self.stored_ids(self.template), [3])
        self.assertEqual(self.stored_ids(self.global_template), [4])
        self.assertIn(
            f"Slideshow: 1 of 1 row(s) updated (pk {self.slideshow.pk})", output
        )

    def test_in_sync_rows_are_not_reported(self):
        output = self.run_command()

        self.assertIn("Slideshow: 0 of 1 row(s) updated", output)
        self.assertIn("GlobalSlideTemplate: 0 of 1 row(s) updated", output)

    def test_check_reports_without_writing(self):
        self.make_stale(self.version)

        out = StringIO()
        with self.assertRaisesMessage(CommandError, "1 row(s) out of date"):
            call_command("rebuild_document_references", "--check", stdout=out)

        self.assertIn(
            f"SlideshowVersion: 1 of 1 row(s) out of date (pk {self.version.pk})",
            out.getvalue(),
        )
        self.assertEqual(self.stored_ids(self.version), [])

    def test_check_passes_when_in_sync(self):
        output = self.run_command("--check")

        self.assertIn("Slideshow: 0 of 1 row(s) out of date", output)

    def test_model_option_limits_the_run(self):
        self.make_stale(self.slideshow)
        self.make_stale(self.template)

        output = self.run_command("--model", "SlideTemplate")

        self.assertEqual(self.stored_ids(self.template), [3])
        self.assertEqual(self.stored_ids(self.slideshow), [])
        self.assertNotIn("Slideshow:", output)

    def test_does_not_bump_updated_at(self):
        self.make_stale(self.slideshow)
        before = Slideshow.objects.values_list("updated_at", flat=True).get(
            pk=self.slideshow.pk
        )

        self.run_command()

        after = Slideshow.objects.values_list("updated_at", flat=True).get(
            pk=self.slideshow.pk
        )
        self.assertEqual(before, after)

    def test_sync_runs_past_the_first_batch(self):
        """More rows than the batch size, so the batching loop runs repeatedly."""
        slideshows = [
            Slideshow.objects.create(
                name=f"Deck {index}",
                branch=self.branch,
                slideshow_data=image_deck(index + 10),
            )
            for index in range(5)
        ]
        for slideshow in slideshows:
            self.make_stale(slideshow)

        checked, out_of_date = sync_document_references(
            Slideshow, "slideshow_data", chunk_size=2
        )

        self.assertEqual(checked, 6)
        self.assertEqual(out_of_date, [slideshow.pk for slideshow in slideshows])
        self.assertEqual(
            [self.stored_ids(slideshow) for slideshow in slideshows],
            [[index + 10] for index in range(5)],
        )

    def test_resolves_global_template_urls_with_one_lookup_per_batch(self):
        """Templates saved before URLs counted get their Documents back."""
        logo = Document.objects.create(
            title="Logo", branch=self.branch, file="uploads/logo.png"
        )
        banner = Document.objects.create(
            title="Banner", branch=self.branch, file="uploads/banner.png"
        )
        templates = [
            GlobalSlideTemplate.objects.create(
                name=f"Global {document.title}",
                slide_data={
                    "elements": [
                        {
                            "type": "image",
                            "content": f"https://s3.example/b/{document.file.name}",
                        }
                    ]
                },
            )
            for document in (logo, banner)
        ]
        for template in templates:
            self.make_stale(template)

        # The pk list, then one batch: savepoint, locked read, one file-name
        # lookup for both rows, the write, release.
        with self.assertNumQueries(6):
            sync_document_references(GlobalSlideTemplate, "slide_data")

        self.assertEqual(
            [self.stored_ids(template) for template in templates],
            [[logo.pk], [banner.pk]],
        )

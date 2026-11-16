# Copyright (C) 2026 Magenta ApS, https://magenta.dk.
# Contact: info@magenta.dk.

"""Recompute referenced_document_ids from the slide JSON, or check it.

Slideshow, SlideshowVersion, SlideTemplate and GlobalSlideTemplate store the
media Document ids their slide JSON references in `referenced_document_ids`,
which the media info popup and the delete check look up. Each model's save()
derives it from the JSON with resolve_document_ids, so normal editing,
publishing and restoring never need this command.

It is for the cases where stored ids can be out of date:

- the extractor (document_references.py) changes in a way that affects data
  already stored: fixing a field it missed (as backgroundImage once was, and
  global templates' direct media URLs were), catching up with an
  element type the frontend started storing ids in before the extractor knew
  about it, or no longer counting something it used to. Rows saved before the
  change keep the old result, and published versions are never saved again.
  A brand-new element type that ships together with its extractor support
  doesn't need a rebuild: no older row can contain it.
- slide JSON was written without save(): queryset update(), bulk_create(),
  loaddata or raw SQL, including manual fixes on a server.
- to confirm everything is in sync, e.g. after a deploy, or when the info
  popup or delete check gives a wrong answer and you want to rule out
  out-of-date ids.

If --check finds out-of-date rows when neither of the first two happened,
some code path is writing slide JSON without save(); fix that as well.

Only out-of-date rows are written, without bumping `updated_at` or sending
post_save, so it is safe to run while people are editing.

    python manage.py rebuild_document_references                         # fix
    python manage.py rebuild_document_references --check                 # report only
    python manage.py rebuild_document_references --model SlideshowVersion
"""

from django.core.management.base import BaseCommand, CommandError

from app.document_references import sync_document_references
from app.models import GlobalSlideTemplate, SlideTemplate, Slideshow, SlideshowVersion

MODELS = {
    Model.__name__: Model
    for Model in (Slideshow, SlideshowVersion, SlideTemplate, GlobalSlideTemplate)
}

# How many out-of-date primary keys to print per model.
MAX_EXAMPLE_PKS = 10


class Command(BaseCommand):
    help = (
        "Recompute referenced_document_ids from the slide JSON. save() keeps it "
        "in sync, so this is for rows written some other way (queryset "
        "update(), bulk_create(), loaddata, raw SQL) and for after "
        "the extractor changes. Only out-of-date rows are written."
    )

    def add_arguments(self, parser):
        parser.add_argument(
            "--check",
            action="store_true",
            help="Report out-of-date rows without writing; fail if there are any.",
        )
        parser.add_argument(
            "--model",
            choices=sorted(MODELS),
            action="append",
            help="Only this model (repeatable). Defaults to all four.",
        )

    def handle(self, *args, **options):
        check = options["check"]
        names = options["model"] or list(MODELS)

        total_out_of_date = 0
        for name in names:
            Model = MODELS[name]
            checked, out_of_date = sync_document_references(
                Model, Model.slide_data_field, check=check
            )
            total_out_of_date += len(out_of_date)

            verb = "out of date" if check else "updated"
            line = f"{name}: {len(out_of_date)} of {checked} row(s) {verb}"
            if out_of_date:
                examples = ", ".join(map(str, out_of_date[:MAX_EXAMPLE_PKS]))
                more = "" if len(out_of_date) <= MAX_EXAMPLE_PKS else ", ..."
                line += f" (pk {examples}{more})"
            self.stdout.write(line)

        if check and total_out_of_date:
            raise CommandError(
                f"{total_out_of_date} row(s) out of date. "
                "Run without --check to fix them."
            )

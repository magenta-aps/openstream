# Copyright (C) 2026 Magenta ApS, https://magenta.dk.
# Contact: info@magenta.dk.

import importlib

from django.apps import apps
from django.core.management.base import BaseCommand
from django.db import transaction

# The conversion lives in the migration so the migration stays self-contained;
# a module name starting with a digit can only be imported this way. This ties
# the command to that module, so delete the command once the release that
# ships 0081 is out and its post-deploy runs are done; it must go before any
# squash that removes 0081.
migration = importlib.import_module(
    "app.migrations.0081_reference_custom_fonts_by_uuid"
)


class Command(BaseCommand):
    help = (
        "Rerun migration 0081's conversion of custom font names in slide content "
        "to their osf-<uuid> families. The old collab server's shutdown flush "
        "and pages loaded before the deploy can still save font names after "
        "the migration, so run this right after the deploy, and once more "
        "later to catch stale pages. Content already converted is left alone. "
        "Don't wait long: a font renamed in the meantime no longer matches the "
        "names those saves carry."
    )

    def add_arguments(self, parser):
        parser.add_argument(
            "--dry-run",
            action="store_true",
            help="Report how many rows would change without saving anything.",
        )

    def handle(self, *args, **options):
        with transaction.atomic():
            total = migration.convert_font_references(apps, None)
            if options["dry_run"]:
                transaction.set_rollback(True)

        verb = "Would rewrite" if options["dry_run"] else "Rewrote"
        self.stdout.write(f"{verb} {total} row(s).")

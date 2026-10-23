# Copyright (C) 2026 Magenta ApS, https://magenta.dk.
# Contact: info@magenta.dk.

"""Create a demo wayfinding system: a three-floor mall with its shops,
walkways, elevators and escalators (data in app/management/wayfinding_demo).
"""

import copy
import json
from pathlib import Path

from django.core.files import File
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from app.models import Branch, Document, WayfindingSystem
from app.wayfinding import services

DATA = Path(__file__).resolve().parent.parent / "wayfinding_demo"


class Command(BaseCommand):
    help = (
        "Create the demo mall wayfinding system in a branch: three floors with "
        "their shops, categories, walkways, screens, elevators and escalators."
    )

    def add_arguments(self, parser):
        parser.add_argument("branch_id", type=int, help="Branch to create it in")
        parser.add_argument(
            "--name", default=None, help='System name (default: "Mall")'
        )

    def handle(self, *args, **options):
        try:
            branch = Branch.objects.get(pk=options["branch_id"])
        except Branch.DoesNotExist as error:
            raise CommandError(f"Branch {options['branch_id']} not found.") from error
        data = json.loads((DATA / "mall.json").read_text())
        name = options["name"] or data["name"]
        if WayfindingSystem.objects.filter(branch=branch, name__iexact=name).exists():
            raise CommandError(
                f'Branch "{branch}" already has a wayfinding system named "{name}". '
                "Pass --name to create another."
            )

        with transaction.atomic():
            payload = copy.deepcopy(data)
            payload["name"] = name
            for map_ in payload["maps"]:
                with (DATA / map_["image"]).open("rb") as image:
                    document = Document.objects.create(
                        title=f"{name} – {map_['name']}",
                        file=File(image, name=map_["image"]),
                        branch=branch,
                    )
                map_["image"] = document.id
            system = services.create_system(branch, name, data["default_language"])
            # The payload's categories replace the defaults create_system adds.
            try:
                services.save_system(system, payload, force=True)
            except services.SaveError as error:
                raise CommandError(
                    "The demo data didn't validate: " + "; ".join(error.errors)
                ) from error

        system.refresh_from_db()
        self.stdout.write(
            self.style.SUCCESS(
                f'Created "{system.name}" (id {system.id}) in "{branch}": '
                f"{system.maps.count()} floors, "
                f"{sum(m.pois.count() for m in system.maps.all())} places, "
                f"{system.issue_count} issues."
            )
        )

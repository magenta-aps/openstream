# Copyright (C) 2025 Magenta ApS, https://magenta.dk.
# Contact: info@magenta.dk.

"""Generate a branch full of heavy content, to load-test the list endpoints.

The data is generated rather than checked in: a fixture big enough to be
interesting here would be hundreds of megabytes of JSON, and the interesting
part is the shape and the scale, both of which are arguments.

Decks are built with the per-slide `undoStack`/`redoStack` the pre-multiplayer
editor used to persist (see migration 0077), because that is what made real
branches heavy. Writing through the ORM is what makes that possible —
sanitize_slide_elements strips those keys on every API write path, so the
legacy shape cannot be reproduced through the API. Pass --undo-depth 0 for
decks as they look today.

    python manage.py seed_loadtest                 # defaults, own LOADTEST org
    python manage.py seed_loadtest --branch-id 44  # into an existing branch
    python manage.py seed_loadtest --delete        # remove it again
"""

import json
import uuid
from datetime import timedelta

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone

from app.models import (
    Branch,
    DisplayWebsite,
    DisplayWebsiteGroup,
    Organisation,
    RecurringScheduledContent,
    ScheduledContent,
    Slideshow,
    SlideshowPlaylist,
    SlideshowPlaylistItem,
    SubOrganisation,
)

PREFIX = "LOADTEST"


def build_deck(slides, elements_per_slide, undo_depth):
    """A slideshow_data deck, optionally carrying legacy undo/redo history."""

    def element(i):
        return {
            "id": f"el-{i}",
            "type": "text",
            "x": i * 7,
            "y": i * 3,
            "width": 400,
            "height": 120,
            "rotation": 0,
            "isLocked": False,
            "content": f"<p>Headline {i} "
            + ("lorem ipsum dolor sit amet " * 6)
            + "</p>",
            "style": {
                "fontFamily": "Inter",
                "fontSize": 34,
                "color": "#112233",
                "backgroundColor": "#ffffff",
                "borderRadius": 8,
                "padding": 12,
            },
        }

    deck = {"slides": []}
    for n in range(slides):
        els = [element(i) for i in range(elements_per_slide)]
        slide = {
            "id": f"slide-{n}",
            "name": f"Slide {n}",
            "duration": 8,
            "backgroundColor": "#ffffff",
            "elements": els,
        }
        if undo_depth:
            # Each entry is a deep snapshot of the whole element array, which
            # is exactly why these dwarfed the content they belonged to.
            snapshot = json.dumps(els)
            slide["undoStack"] = [json.loads(snapshot) for _ in range(undo_depth)]
            slide["redoStack"] = [
                json.loads(snapshot) for _ in range(max(undo_depth // 4, 0))
            ]
        deck["slides"].append(slide)
    return deck


class Command(BaseCommand):
    help = "Fill a branch with bulky slideshows, playlists, groups and screens."

    def add_arguments(self, parser):
        parser.add_argument(
            "--branch-id",
            type=int,
            help="Seed into this existing branch instead of a dedicated LOADTEST org.",
        )
        parser.add_argument("--slideshows", type=int, default=30)
        parser.add_argument("--playlists", type=int, default=15)
        parser.add_argument("--items-per-playlist", type=int, default=12)
        parser.add_argument("--groups", type=int, default=40)
        parser.add_argument("--screens", type=int, default=400)
        parser.add_argument(
            "--scheduled",
            type=int,
            default=120,
            help="Scheduled rows, and the same number of recurring rows.",
        )
        parser.add_argument("--slides-per-deck", type=int, default=5)
        parser.add_argument("--elements-per-slide", type=int, default=20)
        parser.add_argument(
            "--undo-depth",
            type=int,
            default=18,
            help="Legacy undo snapshots per slide (redo gets a quarter). 0 for none.",
        )
        parser.add_argument(
            "--delete",
            action="store_true",
            help="Remove previously seeded data instead of creating it.",
        )
        parser.add_argument(
            "--allow-production",
            action="store_true",
            help="Required to run when DEBUG is off.",
        )

    def handle(self, *args, **options):
        if not settings.DEBUG and not options["allow_production"]:
            raise CommandError(
                "DEBUG is off — refusing to seed. Pass --allow-production to override."
            )

        branch = self.resolve_branch(
            options["branch_id"], creating=not options["delete"]
        )

        if options["delete"]:
            self.delete(branch, options["branch_id"])
            return

        with transaction.atomic():
            shows = self.make_slideshows(branch, options)
            playlists = self.make_playlists(branch, shows, options)
            groups = self.make_groups(branch, shows, playlists, options)
            self.make_screens(branch, groups, options)
            self.make_scheduled(shows, playlists, groups, options)

        self.stdout.write(
            self.style.SUCCESS(
                f"Seeded branch {branch.id} ({branch.name}): "
                f"{len(shows)} slideshows, {len(playlists)} playlists, "
                f"{len(groups)} groups, {options['screens']} screens."
            )
        )

    def resolve_branch(self, branch_id, creating):
        if branch_id:
            try:
                return Branch.objects.get(pk=branch_id)
            except Branch.DoesNotExist:
                raise CommandError(f"No branch with id {branch_id}.")

        if not creating:
            return Branch.objects.filter(
                suborganisation__organisation__name=PREFIX
            ).first()

        org, _ = Organisation.objects.get_or_create(
            name=PREFIX, defaults={"uri_name": PREFIX.lower()}
        )
        suborg, _ = SubOrganisation.objects.get_or_create(
            organisation=org, name=f"{PREFIX} suborg"
        )
        branch, _ = Branch.objects.get_or_create(
            suborganisation=suborg, name=f"{PREFIX} branch"
        )
        return branch

    def delete(self, branch, branch_id):
        if not branch_id:
            deleted, _ = Organisation.objects.filter(name=PREFIX).delete()
            self.stdout.write(
                self.style.SUCCESS(
                    f"Deleted the {PREFIX} organisation ({deleted} rows)."
                )
            )
            return

        # Seeded into someone else's branch: take back only what carries the
        # prefix, so anything that was already there survives.
        DisplayWebsite.objects.filter(branch=branch, name__startswith=PREFIX).delete()
        DisplayWebsiteGroup.objects.filter(
            branch=branch, name__startswith=PREFIX
        ).delete()
        SlideshowPlaylist.objects.filter(
            branch=branch, name__startswith=PREFIX
        ).delete()
        Slideshow.objects.filter(branch=branch, name__startswith=PREFIX).delete()
        self.stdout.write(
            self.style.SUCCESS(f"Deleted {PREFIX} objects from branch {branch.id}.")
        )

    def make_slideshows(self, branch, options):
        deck = build_deck(
            options["slides_per_deck"],
            options["elements_per_slide"],
            options["undo_depth"],
        )
        encoded = json.dumps(deck)
        self.stdout.write(f"deck size: {len(encoded) / 1e6:.2f} MB")

        # Built and inserted in batches: at these deck sizes, holding every
        # instance in memory first is what would fall over, not the insert.
        created = 0
        while created < options["slideshows"]:
            batch = [
                Slideshow(
                    name=f"{PREFIX} slideshow {i}",
                    branch=branch,
                    slideshow_data=json.loads(encoded),
                )
                for i in range(created, min(created + 5, options["slideshows"]))
            ]
            Slideshow.objects.bulk_create(batch)
            created += len(batch)
        return list(Slideshow.objects.filter(branch=branch, name__startswith=PREFIX))

    def make_playlists(self, branch, shows, options):
        playlists, items = [], []
        for p in range(options["playlists"]):
            playlists.append(
                SlideshowPlaylist.objects.create(
                    name=f"{PREFIX} playlist {p}", branch=branch, aspect_ratio="16:9"
                )
            )
            for pos in range(1, options["items_per_playlist"] + 1):
                items.append(
                    SlideshowPlaylistItem(
                        slideshow_playlist=playlists[-1],
                        slideshow=shows[(p + pos) % len(shows)],
                        position=pos,
                    )
                )
        # bulk_create skips Model.save(), and so the position>=1 full_clean.
        SlideshowPlaylistItem.objects.bulk_create(items, batch_size=200)
        return playlists

    def make_groups(self, branch, shows, playlists, options):
        groups = []
        for g in range(options["groups"]):
            groups.append(
                DisplayWebsiteGroup.objects.create(
                    name=f"{PREFIX} group {g}",
                    branch=branch,
                    aspect_ratio="16:9",
                    # Alternate so both nested branches of the serializer are
                    # represented in the payload.
                    default_playlist=(
                        playlists[g % len(playlists)] if g % 2 == 0 else None
                    ),
                    default_slideshow=shows[g % len(shows)] if g % 2 else None,
                )
            )
        return groups

    def make_screens(self, branch, groups, options):
        screens = [
            DisplayWebsite(
                name=f"{PREFIX} screen {i}",
                branch=branch,
                uid=str(uuid.uuid4())[:16],
                aspect_ratio="16:9",
                display_website_group=groups[i % len(groups)],
            )
            for i in range(options["screens"])
        ]
        DisplayWebsite.objects.bulk_create(screens, batch_size=200)

    def make_scheduled(self, shows, playlists, groups, options):
        start = timezone.now() + timedelta(hours=1)
        today = timezone.now().date()
        count = options["scheduled"]

        ScheduledContent.objects.bulk_create(
            [
                ScheduledContent(
                    display_website_group=groups[i % len(groups)],
                    slideshow=shows[i % len(shows)] if i % 2 else None,
                    playlist=playlists[i % len(playlists)] if i % 2 == 0 else None,
                    start_time=start,
                    end_time=start + timedelta(hours=2),
                    combine_with_default=True,
                )
                for i in range(count)
            ],
            batch_size=100,
        )
        RecurringScheduledContent.objects.bulk_create(
            [
                RecurringScheduledContent(
                    display_website_group=groups[i % len(groups)],
                    slideshow=shows[i % len(shows)] if i % 2 else None,
                    playlist=playlists[i % len(playlists)] if i % 2 == 0 else None,
                    weekday=i % 7,
                    start_time="09:00:00",
                    end_time="10:00:00",
                    active_from=today,
                    combine_with_default=True,
                )
                for i in range(count)
            ],
            batch_size=100,
        )

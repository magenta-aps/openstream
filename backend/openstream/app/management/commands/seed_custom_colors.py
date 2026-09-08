# Copyright (C) 2026 Magenta ApS, https://magenta.dk.
# Contact: info@magenta.dk.

from django.core.management.base import BaseCommand, CommandError

from app.models import CustomColor, Organisation

# The OpenStream palette, transcribed from frontend/src/assets/scss/colors.scss.
#
# Only the colour variables that file defines. Its `$theme-colors` map and the
# Bootstrap compatibility aliases below it ($success, $danger, $light …) are
# second names for colours already here, and seeding those too would fill the
# editor's palette with duplicate swatches under different names.
#
# `type` is either primary or secondary because those are the only two the
# colour modal offers (see color-modal.hbs) — the model allows three more, but a
# colour seeded as one of those could never be edited back in the UI. The brand
# colours are primary; everything else supports them, so it is secondary.
#
# Hex values are written in full six digits, even where the stylesheet uses the
# three-digit shorthand: the colour form validates against ^#[0-9A-Fa-f]{6}$, so
# a seeded "#fff" would be a value nobody could re-save.
PALETTE = [
    # Brand
    ("Primary", "#e00099", "primary"),
    ("Secondary", "#2c285a", "primary"),
    ("Primary Hover", "#a2006f", "primary"),
    # Secondary colours
    ("Secondary Tab", "#3e3a65", "secondary"),
    ("Secondary Hover", "#4a467f", "secondary"),
    ("Secondary Light", "#bab8dd", "secondary"),
    ("Secondary Accent", "#dfeff7", "secondary"),
    ("Secondary Accent Hover", "#c8dfec", "secondary"),
    ("Secondary Accent Lighter", "#eff7fb", "secondary"),
    ("Secondary Accent Light", "#fafdff", "secondary"),
    # Neutrals
    ("White", "#ffffff", "secondary"),
    ("Gray", "#cbd3d8", "secondary"),
    ("Light Gray", "#d2dbdf", "secondary"),
    ("Lighter Gray", "#ebf0f2", "secondary"),
    ("Lightest Gray", "#fafafa", "secondary"),
    ("Black", "#000000", "secondary"),
    ("Darkest Gray", "#363839", "secondary"),
    ("Darker Gray", "#72787b", "secondary"),
    ("Dark Gray", "#989ea1", "secondary"),
    # Semantic
    ("Error Red", "#b30021", "secondary"),
    ("Orange", "#d35d08", "secondary"),
    ("Warning Yellow", "#ffc008", "secondary"),
    ("Success Green", "#007f51", "secondary"),
    ("Turquoise", "#00cca7", "secondary"),
    ("Neutral Blue", "#0057d7", "secondary"),
    ("Cold Purple", "#8853d3", "secondary"),
    ("Purple", "#9700b9", "secondary"),
    ("Error Red Light", "#e8b2bc", "secondary"),
    ("Orange Light", "#f2ceb5", "secondary"),
    ("Warning Yellow Light", "#ffecb5", "secondary"),
    ("Success Green Light", "#b2d9cb", "secondary"),
    # The stylesheet spells this one $turqouise-light; the display name is
    # spelled correctly, since it is what users pick from in the editor.
    ("Turquoise Light", "#b2f0e5", "secondary"),
    ("Neutral Blue Light", "#b2cdf3", "secondary"),
    ("Cold Purple Light", "#dbcbf2", "secondary"),
    ("Purple Light", "#e0b2ea", "secondary"),
]


class Command(BaseCommand):
    help = (
        "Seed an organisation's custom colour scheme with the OpenStream "
        "palette from frontend/src/assets/scss/colors.scss, so there is "
        "something to pick from in the editor's colour palette and in the "
        "theme editor during development. Colours are matched by name, so "
        "running this twice adds nothing and never overwrites a colour that "
        "has been edited."
    )

    def add_arguments(self, parser):
        parser.add_argument(
            "uri_name",
            type=str,
            nargs="?",
            help="URI-safe name (slug) of the organisation to seed colours for",
        )
        parser.add_argument(
            "--all-organisations",
            action="store_true",
            help="Seed the palette for every organisation instead of a single one",
        )

    def handle(self, *args, **options):
        uri_name = options["uri_name"]
        all_organisations = options["all_organisations"]

        if all_organisations:
            organisations = Organisation.objects.all()
            if not organisations:
                raise CommandError("No organisations exist")
        elif uri_name:
            try:
                organisations = [Organisation.objects.get(uri_name=uri_name)]
            except Organisation.DoesNotExist:
                raise CommandError(
                    f"Organisation with uri_name='{uri_name}' does not exist"
                )
        else:
            raise CommandError(
                "Provide an organisation uri_name or use --all-organisations"
            )

        for org in organisations:
            created_count = 0

            for position, (name, hex_value, color_type) in enumerate(PALETTE, start=1):
                _, created = CustomColor.objects.get_or_create(
                    organisation=org,
                    name=name,
                    defaults={
                        "hex_value": hex_value,
                        "type": color_type,
                        "position": position,
                    },
                )
                if created:
                    created_count += 1

            if created_count:
                self.stdout.write(
                    self.style.SUCCESS(
                        f"{org.name}: added {created_count} new colour(s)"
                    )
                )
            else:
                self.stdout.write(
                    self.style.NOTICE(
                        f"{org.name}: all palette colours already present"
                    )
                )

# Copyright (C) 2026 Magenta ApS, https://magenta.dk.
# Contact: info@magenta.dk.

from django.core.management.base import BaseCommand, CommandError

from app.management.commands.seed_custom_colors import PALETTE
from app.models import THEME_COLOR_ROLES, Organisation, OrganisationTheme
from app.serializers.assets import derive_ink

# Every role is filled by *naming a colour from the palette* rather than by
# repeating a hex value. So these themes are demonstrably built out of the
# organisation's own colours — which is the point of the feature — and a colour
# that is renamed or corrected in seed_custom_colors.py cannot leave a theme
# quietly holding the old value.
#
# Every role must be named: an organisation theme is self-contained, and the
# serializer rejects a partial one. _resolve() checks that here too, so a
# missing role fails when the command runs rather than at the API.
THEMES = {
    # The everyday one: white page, navy type, magenta for the things that
    # should be looked at first.
    "Magenta Light": {
        "bg": "White",
        "surface": "White",
        "surface-alt": "Lighter Gray",
        "text": "Secondary",
        # Darkest Gray, not Darker Gray: the meta line is drawn on the striped
        # rows, and Darker Gray on Lighter Gray is 3.9:1 — under the 4.5:1 body
        # text needs. A neutral dark grey also reads as quieter next to the
        # navy `text` than another navy would.
        "text-muted": "Darkest Gray",
        "border": "Light Gray",
        "header-bg": "Secondary",
        "header-text": "White",
        "section-bg": "Secondary Accent",
        "section-text": "Secondary",
        "accent": "Primary",
        "accent-text": "White",
        "text-accent": "Primary Hover",
        "text-alt": "Neutral Blue",
    },
    # For screens in a dim room, and for the ones that run all night.
    "Magenta Dark": {
        "bg": "Darkest Gray",
        "surface": "Darkest Gray",
        # A navy stripe rather than a grey one. Darker Gray is the only palette
        # colour that sits between the page and mid-grey, and it is light enough
        # that the muted meta line on top of it fell to 2.95:1. This lifts off
        # the page by about as much while keeping that line at 5.6:1.
        "surface-alt": "Secondary Hover",
        "text": "White",
        "text-muted": "Gray",
        "border": "Dark Gray",
        "header-bg": "Secondary",
        "header-text": "White",
        "section-bg": "Secondary Tab",
        "section-text": "White",
        "accent": "Primary",
        "accent-text": "White",
        # Warning Yellow the way the built-in `dark` theme highlights its
        # times, and a turquoise second highlight that cannot be mistaken for
        # it. Secondary Light reads at only 4.44:1 on the navy row stripe, which
        # is the surface these are most often drawn on.
        "text-accent": "Warning Yellow",
        "text-alt": "Turquoise Light",
    },
    # The quieter one: the pale blue accents carry the surfaces instead of grey,
    # so a list reads as cooler and less stark than Magenta Light.
    "Magenta Frost": {
        "bg": "Secondary Accent Lighter",
        "surface": "Secondary Accent Light",
        "surface-alt": "Secondary Accent",
        "text": "Secondary",
        "text-muted": "Secondary Tab",
        "border": "Secondary Accent Hover",
        "header-bg": "Secondary Hover",
        "header-text": "White",
        "section-bg": "Secondary Light",
        "section-text": "Secondary",
        "accent": "Primary",
        "accent-text": "White",
        "text-accent": "Primary Hover",
        "text-alt": "Neutral Blue",
    },
}

PALETTE_BY_NAME = {name: hex_value for name, hex_value, _type in PALETTE}


def _resolve(theme_name, roles):
    """Turn a role -> colour-name mapping into the role -> hex a theme stores."""
    missing = sorted(set(THEME_COLOR_ROLES) - set(roles))
    if missing:
        raise CommandError(
            f"{theme_name} is missing colour role(s): {', '.join(missing)}"
        )

    unknown = sorted(set(roles) - set(THEME_COLOR_ROLES))
    if unknown:
        raise CommandError(f"{theme_name} names unknown role(s): {', '.join(unknown)}")

    colors = {}
    for role, color_name in roles.items():
        if color_name not in PALETTE_BY_NAME:
            raise CommandError(
                f"{theme_name}: '{color_name}' is not a colour in the palette"
            )
        colors[role] = PALETTE_BY_NAME[color_name]

    # Not asked for and not chosen: pure black or white, whichever reads on the
    # surface. See derive_ink.
    colors["ink"] = derive_ink(colors["surface"])

    return colors


class Command(BaseCommand):
    help = (
        "Seed an organisation with three slide themes built from the palette "
        "in seed_custom_colors.py, so there is something to pick in the "
        "editor's theme selector during development. Themes are matched by "
        "name, so running this twice adds nothing and never overwrites a theme "
        "that has been edited."
    )

    def add_arguments(self, parser):
        parser.add_argument(
            "uri_name",
            type=str,
            nargs="?",
            help="URI-safe name (slug) of the organisation to seed themes for",
        )
        parser.add_argument(
            "--all-organisations",
            action="store_true",
            help="Seed the themes for every organisation instead of a single one",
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

        # Resolved before anything is written, so a bad role name is an error
        # rather than a half-seeded organisation.
        resolved = {name: _resolve(name, roles) for name, roles in THEMES.items()}

        for org in organisations:
            created_count = 0

            for position, (name, colors) in enumerate(resolved.items(), start=1):
                _, created = OrganisationTheme.objects.get_or_create(
                    organisation=org,
                    name=name,
                    defaults={"colors": colors, "position": position},
                )
                if created:
                    created_count += 1

            if created_count:
                self.stdout.write(
                    self.style.SUCCESS(
                        f"{org.name}: added {created_count} new theme(s)"
                    )
                )
            else:
                self.stdout.write(
                    self.style.NOTICE(f"{org.name}: all themes already present")
                )

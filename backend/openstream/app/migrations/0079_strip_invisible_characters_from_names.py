"""Remove invisible characters from every stored name.

autoHyphenate() (frontend utils.js) renders names with a soft hyphen (U+00AD)
between every character so long names can wrap in table cells. That makes the
rendered text unsafe to copy: a name lifted out of a table and pasted into a
create or rename field arrives carrying one soft hyphen per character, and
nothing stripped it on the way in.

The result looks perfectly normal on screen and is invisible in most log
output, but it breaks search -- MiniSearch sees a soft hyphen between every
letter and indexes tokens no user will ever type -- and quietly defeats every
equality check and grep anyone reaches for while debugging it.

The content-engine title rename generated them without any copy-paste at all:
it seeded its <input> from the title element's textContent, which is the
hyphenated string.

normalize_name() (app/validation.py) now strips these on the way in for every
serializer that writes a name, so this is a one-off sweep of what predates it.
Covers the plain name columns only -- slide names nested in slideshow_data are
never searched and their inline rename reads slide.name from the model rather
than from the DOM, so they have no equivalent corruption path.

Uses .update() so `updated_at` is not bumped: removing a character nobody can
see is not an edit, and touching the timestamp would reorder every "recently
edited" list in the product on deploy day.
"""

import logging

from django.db import migrations
from django.db.models import F, Q, Value
from django.db.models.functions import Replace

logger = logging.getLogger(__name__)

# Keep in sync with _INVISIBLE_NAME_CHARS in app/validation.py.
INVISIBLE_NAME_CHARS = (
    "\u00ad",  # SOFT HYPHEN          <- autoHyphenate's output
    "\u200b",  # ZERO WIDTH SPACE
    "\u200c",  # ZERO WIDTH NON-JOINER
    "\u200d",  # ZERO WIDTH JOINER
    "\u2060",  # WORD JOINER
    "\ufeff",  # ZERO WIDTH NO-BREAK SPACE / BOM
)

# Every model with a user-supplied `name` that is rendered through
# autoHyphenate, and therefore copyable in poisoned form.
TARGET_MODELS = (
    "Slideshow",
    "SlideshowPlaylist",
    "SlideTemplate",
    "GlobalSlideTemplate",
    "DisplayWebsiteGroup",
)


def _clean_names(Model):
    """Strip the invisible characters from Model.name, in one UPDATE.

    The strip is expressed as nested REPLACE()s evaluated in the database
    rather than a read-modify-write loop in Python: names are short, there is
    no JSON to parse, and one statement per table avoids pulling every row of
    every content table into memory during a deploy.

    The filter matters as much as the update -- without it this rewrites every
    row of every table to set most of them to the value they already hold.
    """
    matches_any = Q()
    for char in INVISIBLE_NAME_CHARS:
        matches_any |= Q(name__contains=char)

    stripped = F("name")
    for char in INVISIBLE_NAME_CHARS:
        stripped = Replace(stripped, Value(char), Value(""))

    updated = Model.objects.filter(matches_any).update(name=stripped)
    if updated:
        logger.info(
            "0079: cleaned %d %s name(s)",
            updated,
            Model.__name__,
        )
    return updated


def strip_invisible_characters(apps, schema_editor):
    total = 0
    for model_name in TARGET_MODELS:
        total += _clean_names(apps.get_model("app", model_name))

    logger.info("0079: cleaned %d name(s) in total", total)


def noop_reverse(apps, schema_editor):
    # The removed characters were never meant to be there and carry no meaning
    # to restore; re-inserting them would only recreate the bug.
    pass


class Migration(migrations.Migration):

    dependencies = [
        ("app", "0078_strip_persisted_undo_stacks"),
    ]

    operations = [
        migrations.RunPython(strip_invisible_characters, noop_reverse),
    ]

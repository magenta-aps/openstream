"""Drop the per-slide undo/redo stacks left behind by the pre-multiplayer editor.

The old editor autosaved `store.slides` verbatim, so each slide's in-memory
`undoStack`/`redoStack` was PATCHed straight into the `slideshow_data` JSON.
Multiplayer moved history into the collab document and both the client and the
collab server now drop these keys on the way in, but nothing ever removed the
ones already written — a slideshow untouched since the rollout still carries
them, and migration 0063 copied them verbatim into the published versions that
screens fetch.

They are dead weight, and not a little of it: an entry is a full deep snapshot
of a slide's entire element array, kept up to 50 deep, plus a redo stack of the
same shape. That can dwarf the slide's actual content, on the largest column in
the schema, on every payload that serializes a deck.

Nothing reads them: the editor's history is Y.UndoManager, the collab seed
discards these keys, and sanitize_slide_elements now strips them on write, so
this is a one-off sweep of what predates that. Covers live working copies
(Slideshow), published snapshots (SlideshowVersion), and single-slide templates
(SlideTemplate / GlobalSlideTemplate). Uses .update() so it does not bump
`updated_at`, and so no post_save fires: a strip changes nothing a screen shows,
and notifying per row would tell every screen in the install to reload.
"""

import logging

from django.db import migrations

logger = logging.getLogger(__name__)

LOCAL_ONLY_SLIDE_KEYS = ("undoStack", "redoStack")

# Slide decks are large and this walks every row, so the rows are fetched a
# handful at a time. Keep this small: a legacy deck carrying undo history runs
# to megabytes of JSON, which is several times that again once parsed into
# Python, and a chunk is held in memory all at once.
CHUNK_SIZE = 20

# How often (in rows) to log progress. The container isn't serving traffic
# until this migration returns, so on a large install an operator watching
# `docker logs` during a deploy needs a way to tell the sweep is still moving
# rather than stuck -- logging every CHUNK_SIZE would flood that output, so
# this is a coarser cadence just for that visibility.
LOG_EVERY = 2000


def _strip_slide(slide):
    """Remove the local-only keys from one slide dict. Returns whether it changed."""
    if not isinstance(slide, dict):
        return False
    changed = False
    for key in LOCAL_ONLY_SLIDE_KEYS:
        if key in slide:
            del slide[key]
            changed = True
    return changed


def _strip_slides(slides):
    """Strip every slide in a deck. Returns whether anything changed."""
    if not isinstance(slides, list):
        return False
    changed = False
    for slide in slides:
        # Every slide, not just up to the first hit — no short-circuiting.
        changed |= _strip_slide(slide)
    return changed


def _rows(Model, field):
    """Yield every row of Model, CHUNK_SIZE at a time, carrying only `field`.

    The primary keys are collected up front and the rows fetched by key in
    small batches, rather than streamed from one long-lived cursor: this
    migration writes as it reads, and the batches keep a bounded number of
    decks in memory at a time regardless of how much content the install has.
    """
    pks = list(Model.objects.order_by("pk").values_list("pk", flat=True))
    total = len(pks)
    if total:
        logger.info("0077: checking %d %s.%s row(s)", total, Model.__name__, field)

    done = 0
    next_log = LOG_EVERY
    for start in range(0, total, CHUNK_SIZE):
        batch = pks[start : start + CHUNK_SIZE]
        yield from Model.objects.filter(pk__in=batch).only("pk", field)

        done += len(batch)
        if done >= next_log or done == total:
            logger.info(
                "0077: %s.%s -- %d/%d checked", Model.__name__, field, done, total
            )
            next_log = done + LOG_EVERY


def _strip_slideshow_field(Model, field):
    """Strip a `{"slides": [...]}` JSON field on every row of Model."""
    for obj in _rows(Model, field):
        data = getattr(obj, field)
        if not isinstance(data, dict):
            continue
        if _strip_slides(data.get("slides")):
            Model.objects.filter(pk=obj.pk).update(**{field: data})


def _strip_template_field(Model, field):
    """Strip a single-slide `slide_data` JSON field on every row of Model."""
    for obj in _rows(Model, field):
        slide = getattr(obj, field)
        if _strip_slide(slide):
            Model.objects.filter(pk=obj.pk).update(**{field: slide})


def strip_undo_stacks(apps, schema_editor):
    Slideshow = apps.get_model("app", "Slideshow")
    SlideshowVersion = apps.get_model("app", "SlideshowVersion")
    SlideTemplate = apps.get_model("app", "SlideTemplate")
    GlobalSlideTemplate = apps.get_model("app", "GlobalSlideTemplate")

    _strip_slideshow_field(Slideshow, "slideshow_data")
    _strip_slideshow_field(SlideshowVersion, "slideshow_data")
    _strip_template_field(SlideTemplate, "slide_data")
    _strip_template_field(GlobalSlideTemplate, "slide_data")


def noop_reverse(apps, schema_editor):
    # Discarded history carries no meaning to restore; nothing to undo.
    pass


class Migration(migrations.Migration):

    # Not one transaction. Django would otherwise wrap the whole sweep in one,
    # holding a row lock on every slideshow it has touched until the last
    # template is done — a long time on a large install, and long enough to
    # block editor saves during a deploy. Each row is stripped independently and
    # re-running is a no-op, so committing as it goes loses nothing if it stops
    # halfway.
    atomic = False

    dependencies = [
        ("app", "0076_organisation_show_user_settings_help_text"),
    ]

    operations = [
        migrations.RunPython(strip_undo_stacks, noop_reverse),
    ]

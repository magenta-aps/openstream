"""Fill referenced_document_ids for rows that existed before 0085 added it.

From 0085 on, each model's save() derives referenced_document_ids from its
slide JSON, but rows written before that start with the column's default (an
empty list). This computes it once for every existing Slideshow,
SlideshowVersion, SlideTemplate and GlobalSlideTemplate.

Historical models don't carry the custom save(), so the extractor is imported
directly. That means this migration uses whatever extract_document_ids does at
the time it runs, which is what we want: it should match what save() writes.

Uses bulk_update() on the one column, so `updated_at` is not bumped and no
post_save fires: nothing a screen shows changes.
"""

import logging

from django.db import migrations

from app.document_references import extract_document_ids

logger = logging.getLogger(__name__)

# Slide decks are large and this walks every row, so the rows are fetched a
# handful at a time (see 0078 for the reasoning behind these numbers).
CHUNK_SIZE = 20

# How often (in rows) to log progress, so an operator watching `docker logs`
# during a deploy can tell the backfill is still moving.
LOG_EVERY = 2000


def _backfill(Model, field):
    """Compute referenced_document_ids from `field` on every row of Model.

    The primary keys are collected up front and the rows fetched by key in
    small batches, so a bounded number of decks are in memory at a time.
    """
    pks = list(Model.objects.order_by("pk").values_list("pk", flat=True))
    total = len(pks)
    if total:
        logger.info("0086: backfilling %d %s row(s)", total, Model.__name__)

    done = 0
    next_log = LOG_EVERY
    for start in range(0, total, CHUNK_SIZE):
        batch = pks[start : start + CHUNK_SIZE]
        changed = []
        for obj in Model.objects.filter(pk__in=batch).only("pk", field):
            ids = sorted(extract_document_ids(getattr(obj, field)))
            # The column starts out empty, so rows without media need no write.
            if ids:
                obj.referenced_document_ids = ids
                changed.append(obj)
        if changed:
            Model.objects.bulk_update(changed, ["referenced_document_ids"])

        done += len(batch)
        if done >= next_log or done == total:
            logger.info("0086: %s -- %d/%d done", Model.__name__, done, total)
            next_log = done + LOG_EVERY


def backfill_referenced_document_ids(apps, schema_editor):
    Slideshow = apps.get_model("app", "Slideshow")
    SlideshowVersion = apps.get_model("app", "SlideshowVersion")
    SlideTemplate = apps.get_model("app", "SlideTemplate")
    GlobalSlideTemplate = apps.get_model("app", "GlobalSlideTemplate")

    _backfill(Slideshow, "slideshow_data")
    _backfill(SlideshowVersion, "slideshow_data")
    _backfill(SlideTemplate, "slide_data")
    _backfill(GlobalSlideTemplate, "slide_data")


def noop_reverse(apps, schema_editor):
    # Reversing 0085 drops the column; nothing to undo here.
    pass


class Migration(migrations.Migration):

    # Not one transaction, so a large install doesn't hold row locks on every
    # slideshow until the last template is done (see 0078). Each row is
    # computed independently and re-running gives the same result, so
    # committing as it goes loses nothing if it stops halfway.
    atomic = False

    dependencies = [
        ("app", "0085_globalslidetemplate_referenced_document_ids_and_more"),
    ]

    operations = [
        migrations.RunPython(backfill_referenced_document_ids, noop_reverse),
    ]

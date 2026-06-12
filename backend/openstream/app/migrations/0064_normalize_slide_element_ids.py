# SPDX-FileCopyrightText: 2026 Magenta ApS <https://magenta.dk>
# SPDX-License-Identifier: AGPL-3.0-only
"""Normalize slide and element ids to unique UUIDs.

Multiplayer editing reconciles slides and elements keyed by their `id`. Legacy
content used per-counter numeric ids, and a duplicate id makes that keying
ambiguous — the collab reconcile can then clone the ambiguous rows, doubling
content. This migration rewrites every slide id and element id that is not a
valid, not-yet-seen UUID to a fresh uuid4, so collab keying is unambiguous.

Order is preserved (it comes from array position, never the id), and ids are
not referenced from anywhere else (elements link to their slide by
`originSlideIndex`, masks reference media Document ids), so reassigning is safe.

Applies to the live working copies (Slideshow), published snapshots
(SlideshowVersion), and single-slide templates (SlideTemplate /
GlobalSlideTemplate). Uses .update() so it does not bump `updated_at`.
"""

import re
import uuid

from django.db import migrations

_UUID_RE = re.compile(
    r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$", re.IGNORECASE
)


def _is_uuid(value):
    return isinstance(value, str) and bool(_UUID_RE.match(value))


def _normalize_slides(slides):
    """Ensure every slide id and element id is a unique UUID. Returns whether
    anything changed; mutates the slide dicts in place. Element ids are deduped
    across the whole collection (element DOM ids are page-global)."""
    if not isinstance(slides, list):
        return False
    changed = False
    seen_slide_ids = set()
    seen_element_ids = set()
    for slide in slides:
        if not isinstance(slide, dict):
            continue
        sid = slide.get("id")
        if not _is_uuid(sid) or sid in seen_slide_ids:
            slide["id"] = str(uuid.uuid4())
            changed = True
        seen_slide_ids.add(slide["id"])

        elements = slide.get("elements")
        if isinstance(elements, list):
            for element in elements:
                if not isinstance(element, dict):
                    continue
                eid = element.get("id")
                if not _is_uuid(eid) or eid in seen_element_ids:
                    element["id"] = str(uuid.uuid4())
                    changed = True
                seen_element_ids.add(element["id"])
    return changed


def _normalize_slideshow_field(Model, field):
    """Normalize a `{"slides": [...]}` JSON field on every row of Model."""
    for obj in Model.objects.all().iterator():
        data = getattr(obj, field)
        if not isinstance(data, dict):
            continue
        if _normalize_slides(data.get("slides")):
            Model.objects.filter(pk=obj.pk).update(**{field: data})


def _normalize_template_field(Model, field):
    """Normalize a single-slide `slide_data` JSON field on every row of Model."""
    for obj in Model.objects.all().iterator():
        slide = getattr(obj, field)
        if not isinstance(slide, dict):
            continue
        # Wrap the single slide so the shared helper can process it.
        if _normalize_slides([slide]):
            Model.objects.filter(pk=obj.pk).update(**{field: slide})


def normalize_ids(apps, schema_editor):
    Slideshow = apps.get_model("app", "Slideshow")
    SlideshowVersion = apps.get_model("app", "SlideshowVersion")
    SlideTemplate = apps.get_model("app", "SlideTemplate")
    GlobalSlideTemplate = apps.get_model("app", "GlobalSlideTemplate")

    _normalize_slideshow_field(Slideshow, "slideshow_data")
    _normalize_slideshow_field(SlideshowVersion, "slideshow_data")
    _normalize_template_field(SlideTemplate, "slide_data")
    _normalize_template_field(GlobalSlideTemplate, "slide_data")


def noop_reverse(apps, schema_editor):
    # Reassigned ids carry no meaning to restore; nothing to undo.
    pass


class Migration(migrations.Migration):

    dependencies = [
        ("app", "0063_backfill_published_versions"),
    ]

    operations = [
        migrations.RunPython(normalize_ids, noop_reverse),
    ]

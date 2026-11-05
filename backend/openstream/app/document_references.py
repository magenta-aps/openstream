"""Extract the media Document ids that slide JSON references.

Media references are stored only as ids inside slide JSON, never as DB
relations. This module is the single place that knows where those ids live, so
usage lookups (and anything that later stores the derived ids) agree on it.
A new media-capable element or slide setting must be added here, or the files
it uses can be deleted while still in use. (The one other list of media
fields is _resolve_global_template_assets in views/collab.py, which turns ids
into URLs for global templates; keep it in step.)

Where a slide references a Document:
  - slide-level "backgroundImage"
  - image / video elements store the id in "content" (other element types use
    "content" for text/HTML, so it is only read for these types)
  - mask elements store the source image in "maskSourceId" and the masked
    image/video in "contentMediaId"

Ids may be stored as ints or numeric strings; both are normalised to int.

The slide models store the result in `referenced_document_ids` on save();
sync_document_references() recomputes it for rows written some other way, or
after this extractor changes. Run it with the `rebuild_document_references`
management command (`--check` only reports); see that command's docstring for
when it's needed.
"""

from django.db import transaction

# Changing what counts as a reference only affects rows saved afterwards. If
# the change matters for data already stored (a field that was missed, or ids
# the frontend already writes), run `manage.py rebuild_document_references`
# after deploying it, or call sync_document_references() from a data migration.
#
# Data migrations that rewrite slide JSON must recompute the field too:
# historical models don't run the live save(), and .update()/bulk_update()
# skip it anyway. End such a migration with
# sync_document_references(Model, field) for each model it touched, or set
# referenced_document_ids alongside the JSON in the same write. A rewrite that
# can't change media ids (e.g. renaming fonts) doesn't need it.
MEDIA_CONTENT_ELEMENT_TYPES = ("image", "video")
ELEMENT_REFERENCE_FIELDS = ("maskSourceId", "contentMediaId")
SLIDE_REFERENCE_FIELDS = ("backgroundImage",)

# Document ids are bigints. Slide JSON is client-written, so anything larger
# can't be a real id, and storing it would make the save fail.
MAX_DOCUMENT_ID = 2**63 - 1


def _normalise_id(value):
    """Return ``value`` as a positive int Document id, or None."""
    # bool is an int subclass; True must not become Document 1.
    if isinstance(value, bool):
        return None
    if isinstance(value, str):
        value = value.strip()
        if not (value.isdecimal() and value.isascii()):
            return None
        value = int(value)
    if isinstance(value, int) and 0 < value <= MAX_DOCUMENT_ID:
        return value
    return None


def _extract_from_slide(slide, ids):
    if not isinstance(slide, dict):
        return
    for field in SLIDE_REFERENCE_FIELDS:
        doc_id = _normalise_id(slide.get(field))
        if doc_id is not None:
            ids.add(doc_id)

    elements = slide.get("elements")
    if not isinstance(elements, list):
        return
    for element in elements:
        if not isinstance(element, dict):
            continue
        values = [element.get(field) for field in ELEMENT_REFERENCE_FIELDS]
        if element.get("type") in MEDIA_CONTENT_ELEMENT_TYPES:
            values.append(element.get("content"))
        for value in values:
            doc_id = _normalise_id(value)
            if doc_id is not None:
                ids.add(doc_id)


def extract_document_ids(slide_data):
    """Return the set of Document ids referenced by a slide_data blob.

    Slideshows wrap their slides in a "slides" list; a template's slide_data is
    a single slide object (its own "elements", no "slides" wrapper), so both
    shapes are handled. Malformed data is skipped rather than raising.
    """
    ids = set()
    if not isinstance(slide_data, dict):
        return ids
    slides = slide_data.get("slides")
    if not isinstance(slides, list):
        slides = [slide_data]
    for slide in slides:
        _extract_from_slide(slide, ids)
    return ids


# Slide JSON can run to megabytes per row, so rows are read a handful at a time.
SYNC_CHUNK_SIZE = 20


def sync_document_references(Model, field, *, check=False, chunk_size=SYNC_CHUNK_SIZE):
    """Recompute referenced_document_ids from `field` on every row of Model.

    Returns ``(checked, out_of_date_pks)``. With ``check=True`` nothing is
    written. Otherwise each batch is re-read under select_for_update() and
    written in the same transaction, so a save that lands meanwhile can't have
    its ids overwritten with ids computed from older JSON.

    Takes the model and field explicitly so migrations can pass historical
    models, which don't carry the live models' save() or slide_data_field.
    Writes with bulk_update(), so `updated_at` is not bumped and no post_save
    fires.
    """
    pks = list(Model.objects.order_by("pk").values_list("pk", flat=True))
    out_of_date = []
    for start in range(0, len(pks), chunk_size):
        batch = pks[start : start + chunk_size]
        with transaction.atomic():
            rows = (
                Model.objects.filter(pk__in=batch)
                .only("pk", field, "referenced_document_ids")
                .order_by("pk")
            )
            if not check:
                rows = rows.select_for_update()
            changed = []
            for obj in rows:
                ids = sorted(extract_document_ids(getattr(obj, field)))
                if obj.referenced_document_ids != ids:
                    obj.referenced_document_ids = ids
                    changed.append(obj)
            out_of_date.extend(obj.pk for obj in changed)
            if changed and not check:
                Model.objects.bulk_update(changed, ["referenced_document_ids"])
    return len(pks), out_of_date

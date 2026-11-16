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

Global templates store direct file URLs in those same fields instead of ids
(_resolve_global_template_assets), so they render without an org. Such a URL
is matched back to its Document by file name: the URL path ends in
"uploads/<name>", which is Document.file's stored name. The host is ignored,
so a changed MEDIA_URL or BACKEND_HOST doesn't lose the reference. A URL that
names no Document (an external image) is not a reference.

The slide models store the result in `referenced_document_ids` on save();
sync_document_references() recomputes it for rows written some other way, or
after this extractor changes. Run it with the `rebuild_document_references`
management command (`--check` only reports); see that command's docstring for
when it's needed.
"""

from urllib.parse import unquote, urlsplit

from django.apps import apps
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

# Document.file's upload_to. Repeated here because models.py imports this
# module; a test checks the two agree.
DOCUMENT_UPLOAD_DIR = "uploads/"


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


def _file_name_from_url(value):
    """Return the Document file name a direct media URL points at, or None.

    Matches ".../uploads/<name>" and returns "uploads/<name>". Stored names
    have no further slashes, so only the last path segment is taken.
    """
    if not isinstance(value, str):
        return None
    value = value.strip()
    if not value.lower().startswith(("http://", "https://")):
        return None
    try:
        path = unquote(urlsplit(value).path)
    except ValueError:
        return None
    directory, _, name = path.rpartition("/")
    if not name or not f"{directory}/".endswith(f"/{DOCUMENT_UPLOAD_DIR}"):
        return None
    return DOCUMENT_UPLOAD_DIR + name


def _add_reference(value, ids, file_names):
    doc_id = _normalise_id(value)
    if doc_id is not None:
        ids.add(doc_id)
        return
    file_name = _file_name_from_url(value)
    if file_name is not None:
        file_names.add(file_name)


def _extract_from_slide(slide, ids, file_names):
    if not isinstance(slide, dict):
        return
    for field in SLIDE_REFERENCE_FIELDS:
        _add_reference(slide.get(field), ids, file_names)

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
            _add_reference(value, ids, file_names)


def extract_document_references(slide_data):
    """Return ``(ids, file_names)`` referenced by a slide_data blob.

    ``ids`` are Document ids stored directly; ``file_names`` are Document file
    names taken from direct media URLs (see the module docstring), still to be
    looked up. No database access.

    Slideshows wrap their slides in a "slides" list; a template's slide_data is
    a single slide object (its own "elements", no "slides" wrapper), so both
    shapes are handled. Malformed data is skipped rather than raising.
    """
    ids = set()
    file_names = set()
    if not isinstance(slide_data, dict):
        return ids, file_names
    slides = slide_data.get("slides")
    if not isinstance(slides, list):
        slides = [slide_data]
    for slide in slides:
        _extract_from_slide(slide, ids, file_names)
    return ids, file_names


def extract_document_ids(slide_data):
    """Return the Document ids stored directly in a slide_data blob.

    Ignores direct media URLs, which need a database lookup; use
    resolve_document_ids() for the full set of references.
    """
    return extract_document_references(slide_data)[0]


def _document_ids_by_file_name(file_names, Document):
    """Map each file name to the ids of the Documents stored under it.

    File names are content hashes, so the same upload in two places gives two
    Documents sharing one name; a URL to it references both.
    """
    by_name = {}
    if file_names:
        rows = (
            Document.objects.filter(file__in=file_names)
            .order_by()
            .values_list("file", "pk")
        )
        for name, pk in rows:
            by_name.setdefault(name, set()).add(pk)
    return by_name


def _resolve(ids, file_names, ids_by_file_name):
    resolved = set(ids)
    for name in file_names:
        resolved |= ids_by_file_name.get(name, set())
    return resolved


def resolve_document_ids(slide_data, Document=None):
    """Return every Document id slide_data references, URLs included.

    One query when the JSON holds direct media URLs, none otherwise. Pass a
    historical Document model from a migration.
    """
    Document = Document or apps.get_model("app", "Document")
    ids, file_names = extract_document_references(slide_data)
    return _resolve(ids, file_names, _document_ids_by_file_name(file_names, Document))


# Slide JSON can run to megabytes per row, so rows are read a handful at a time.
SYNC_CHUNK_SIZE = 20


def sync_document_references(
    Model, field, *, check=False, chunk_size=SYNC_CHUNK_SIZE, Document=None
):
    """Recompute referenced_document_ids from `field` on every row of Model.

    Returns ``(checked, out_of_date_pks)``. With ``check=True`` nothing is
    written. Otherwise each batch is re-read under select_for_update() and
    written in the same transaction, so a save that lands meanwhile can't have
    its ids overwritten with ids computed from older JSON.

    Takes the model and field explicitly so migrations can pass historical
    models, which don't carry the live models' save() or slide_data_field;
    a migration should pass its historical Document too. Writes with
    bulk_update(), so `updated_at` is not bumped and no post_save fires.
    """
    Document = Document or apps.get_model("app", "Document")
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
            rows = list(rows)
            # One file-name lookup for the whole batch, not one per row.
            references = {
                obj.pk: extract_document_references(getattr(obj, field)) for obj in rows
            }
            ids_by_file_name = _document_ids_by_file_name(
                set().union(*(names for _, names in references.values())),
                Document,
            )
            changed = []
            for obj in rows:
                ids = sorted(_resolve(*references[obj.pk], ids_by_file_name))
                if obj.referenced_document_ids != ids:
                    obj.referenced_document_ids = ids
                    changed.append(obj)
            out_of_date.extend(obj.pk for obj in changed)
            if changed and not check:
                Model.objects.bulk_update(changed, ["referenced_document_ids"])
    return len(pks), out_of_date

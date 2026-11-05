"""Extract the media Document ids that slide JSON references.

Media references are stored only as ids inside slide JSON, never as DB
relations. This module is the single place that knows where those ids live, so
usage lookups (and anything that later stores the derived ids) agree on it.

Where a slide references a Document:
  - slide-level "backgroundImage"
  - image / video elements store the id in "content" (other element types use
    "content" for text/HTML, so it is only read for these types)
  - mask elements store the source image in "maskSourceId" and the masked
    image/video in "contentMediaId"

Ids may be stored as ints or numeric strings; both are normalised to int.
"""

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

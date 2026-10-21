"""Map images: the downscaled display copy for the player, and PDF import."""

import base64
import os
import uuid

import fitz
from django.core.files.base import ContentFile

# The player gets a copy with the long edge capped, so kiosk hardware doesn't
# have to decode huge floor plans.
DISPLAY_MAX_EDGE = 4096
# PDF pages are rendered this large: floor plans are usually vector drawings,
# and room names must stay readable when zoomed in.
PDF_IMPORT_MAX_EDGE = 6000
PDF_THUMBNAIL_MAX_EDGE = 240

RASTER_TYPES = {"png", "jpeg", "WebP", "gif"}
MAP_IMAGE_TYPES = RASTER_TYPES | {"svg"}


class MapImageError(Exception):
    """The document can't be used as a map image."""


def _read(document):
    document.file.open("rb")
    try:
        return document.file.read()
    finally:
        document.file.close()


def _filetype(document):
    extension = os.path.splitext(document.file.name)[1].lower().lstrip(".")
    return {"jpg": "jpeg"}.get(extension, extension)


def intrinsic_size(document, data=None):
    """(width, height) of the image in pixels (SVG: its own coordinate size)."""
    data = data if data is not None else _read(document)
    if document.file_type == "svg":
        with fitz.open(stream=data, filetype="svg") as doc:
            rect = doc[0].rect
            return round(rect.width), round(rect.height)
    try:
        pixmap = fitz.Pixmap(data)
    except Exception as error:
        raise MapImageError(f"Can't read the image: {error}") from error
    return pixmap.width, pixmap.height


def render_display_image(document):
    """Return (ContentFile with a JPEG, width, height) for a map image.

    width and height are the intrinsic size of the original image, which the
    routing engine uses for aspect-correct distances.
    """
    if document.file_type not in MAP_IMAGE_TYPES:
        raise MapImageError(
            "Map images must be PNG, JPEG, WebP, GIF or SVG. Import PDF floor "
            "plans with the PDF import."
        )
    data = _read(document)
    width, height = intrinsic_size(document, data)
    if not width or not height:
        raise MapImageError("The image has no size.")
    try:
        with fitz.open(stream=data, filetype=_filetype(document)) as doc:
            page = doc[0]
            zoom = min(1.0, DISPLAY_MAX_EDGE / max(width, height))
            matrix = fitz.Matrix(
                zoom * width / page.rect.width, zoom * height / page.rect.height
            )
            pixmap = page.get_pixmap(matrix=matrix, alpha=False)
            jpeg = pixmap.tobytes("jpeg", jpg_quality=85)
    except MapImageError:
        raise
    except Exception as error:
        raise MapImageError(f"Can't render the image: {error}") from error
    # A unique name per render: S3 storage overwrites files with the same
    # name, and maps using the same image must not share (and delete) a file.
    name = f"map-{document.id}-{uuid.uuid4().hex[:12]}.jpg"
    return ContentFile(jpeg, name=name), width, height


def pdf_page_count(data):
    with fitz.open(stream=data, filetype="pdf") as doc:
        return doc.page_count


def _render_page(page, max_edge):
    zoom = max_edge / max(page.rect.width, page.rect.height)
    return page.get_pixmap(matrix=fitz.Matrix(zoom, zoom), alpha=False)


def pdf_thumbnails(data):
    """Small PNG data URLs of every page, for choosing which to import."""
    thumbnails = []
    with fitz.open(stream=data, filetype="pdf") as doc:
        for index, page in enumerate(doc):
            png = _render_page(page, PDF_THUMBNAIL_MAX_EDGE).tobytes("png")
            thumbnails.append(
                {
                    "index": index,
                    "thumbnail": "data:image/png;base64,"
                    + base64.b64encode(png).decode("ascii"),
                }
            )
    return thumbnails

"""Server-side sanitization for user-supplied content: names, and the element
data embedded in slide/slideshow JSON.

The editor already restricts iframe-embed URLs on the client
(iframeEmbedElement.js's normalizeIframeUrl), but slideshow_data/slide_data are
plain JSONFields with no schema, and slideshow_data in particular is also
written directly by the collab sidecar (CollabPersistView), bypassing any
serializer. Anyone able to reach either write path can otherwise set an
iframe-embed element's url to a disallowed scheme or to the app's own origin,
which is unsafe together with the "allow-same-origin" sandbox flag that iframe
is given. This module is the server-side backstop; keep it in sync with
normalizeIframeUrl if the allowed schemes or same-origin check ever change.

normalize_name() at the bottom is the equivalent backstop for name fields,
and exists for the same reason: the client cannot be the only thing enforcing
it, because the public API and the Django admin both write names without
going near the frontend.
"""

import re
from urllib.parse import urlparse

from django.conf import settings

_ALLOWED_IFRAME_SCHEMES = {"http", "https"}

# Mirrors normalizeIframeUrl's HAS_SCHEME: a scheme only counts as given when
# "//" follows it, so a bare "host:port" ("intranet:8080") is read as a host
# rather than as the scheme "intranet:".
_HAS_SCHEME = re.compile(r"^[a-z][a-z0-9+.-]*://", re.IGNORECASE)


def sanitize_iframe_url(raw_url):
    """Return a safe iframe-embed URL, or "" when the input is not usable.

    Never raises: callers (a live collab write-back in particular) must not
    have a single bad URL turn into a 500 for the whole document.
    """
    if not isinstance(raw_url, str):
        return ""

    trimmed = raw_url.strip()
    if not trimmed:
        return ""

    candidate = trimmed if _HAS_SCHEME.match(trimmed) else f"https://{trimmed}"

    try:
        parsed = urlparse(candidate)
        # Unlike the browser's URL(), urlparse never validates that netloc is
        # a well-formed host[:port] — "https://javascript:alert(1)" parses
        # "successfully" with netloc "javascript:alert(1)" and would
        # otherwise sail through. Touching .port forces that validation
        # (raises ValueError when the part after the colon isn't numeric).
        parsed.port
    except ValueError:
        return ""

    if parsed.scheme not in _ALLOWED_IFRAME_SCHEMES or not parsed.hostname:
        return ""

    own = urlparse(settings.FRONTEND_HOST)
    if (parsed.scheme, parsed.netloc.lower()) == (own.scheme, own.netloc.lower()):
        return ""

    return parsed.geturl()


# Editor state that belongs to one client and must never be persisted. The
# undo/redo history used to be autosaved along with the slide, back when the
# editor PATCHed store.slides verbatim; multiplayer moved history into the
# collab document, and both the client and the collab server now drop these on
# the way in (LOCAL_ONLY_KEYS in collabYjs.js / slidesDoc.js). Anything still
# arriving here is stale legacy state, and it is not small: an undo stack is up
# to 50 deep snapshots of the slide's entire element array.
_LOCAL_ONLY_SLIDE_KEYS = ("undoStack", "redoStack")


def sanitize_slide_elements(slide):
    """Scrub a single slide dict: local-only editor state, then iframe URLs."""
    if not isinstance(slide, dict):
        return slide

    for key in _LOCAL_ONLY_SLIDE_KEYS:
        slide.pop(key, None)

    elements = slide.get("elements")
    if not isinstance(elements, list):
        return slide

    for element in elements:
        if isinstance(element, dict) and element.get("type") == "iframe-embed":
            element["url"] = sanitize_iframe_url(element.get("url", ""))

    return slide


def sanitize_slideshow_data(slideshow_data):
    """Scrub invalid iframe-embed URLs across every slide of a slideshow."""
    if not isinstance(slideshow_data, dict):
        return slideshow_data

    slides = slideshow_data.get("slides")
    if not isinstance(slides, list):
        return slideshow_data

    for slide in slides:
        sanitize_slide_elements(slide)

    return slideshow_data


# Invisible characters that must never survive into a stored name.
#
# U+00AD is the one that actually bites: autoHyphenate() (utils.js) renders
# every name in the admin with a soft hyphen between *every* character, so a
# name copied out of any table or title carries one per character. Pasted into
# a create or rename field, that reaches the database and breaks search both
# ways: MiniSearch sees a soft hyphen between every letter and indexes tokens
# no user will ever type, and every equality check and grep someone reaches for
# while debugging it silently misses too. On screen it looks entirely normal,
# which is what makes it so unpleasant to track down.
#
# The content-engine's inline title rename produces them without any copying at
# all: it seeds its <input> from titleEl.textContent, and the title's text
# content is the hyphenated string.
#
# The rest are the zero-width characters that arrive the same way from Word,
# PDFs and rich-text editors. They are equally invisible and break search
# equally well, so they are worth removing while we are here.
#
# Deliberately NOT included: U+00A0 NO-BREAK SPACE. It is a common paste
# artifact too, but unlike these it renders as something the user can see and
# intended, so silently rewriting it would change a visible name.
_INVISIBLE_NAME_CHARS = (
    "\u00ad",  # SOFT HYPHEN          <- autoHyphenate's output
    "\u200b",  # ZERO WIDTH SPACE
    "\u200c",  # ZERO WIDTH NON-JOINER
    "\u200d",  # ZERO WIDTH JOINER
    "\u2060",  # WORD JOINER
    "\ufeff",  # ZERO WIDTH NO-BREAK SPACE / BOM
)

_INVISIBLE_NAME_RE = re.compile(f"[{''.join(_INVISIBLE_NAME_CHARS)}]")


def normalize_name(value):
    """Strip invisible characters from a user-supplied name.

    Scrubs rather than rejects, matching how this module treats slideshow_data:
    a pasted name is a typo the user cannot see, so failing the save would only
    show them an error about characters that are not on screen. Whitespace is
    left alone -- callers already trim, and collapsing runs would change names
    in ways nobody asked for.

    Non-strings pass through untouched so DRF's own field validation is what
    reports a wrong type.
    """
    if not isinstance(value, str):
        return value

    return _INVISIBLE_NAME_RE.sub("", value)

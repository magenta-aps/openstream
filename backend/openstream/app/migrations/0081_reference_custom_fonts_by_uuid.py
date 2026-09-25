"""Point slide content at custom fonts by UUID instead of by name.

Slides used to reference an organisation font by its display name: an element
stores the bare family under one of FONT_NAME_KEYS, and a textbox's Tiptap HTML
repeats it as an inline `font-family` on every styled span. Renaming the font
therefore orphaned every reference. From here on content stores the font's
`css_family` ("osf-<uuid>") and the name is display-only, so this is a one-off
rewrite of what predates it.

Only the first family of a `font-family` stack is looked at: it is the one the
element was given (see stripEmojiFallback in fontUtils.js); the rest is the
appended fallback. Names are matched exactly first and then ignoring case,
because browsers match family names case-insensitively, so "roboto" in a slide
rendered the organisation's "Roboto". When two fonts differ only in case, the
older one (lowest id) wins the case-insensitive match. Names that match none of
the organisation's fonts -- global fonts, system fonts, fonts deleted earlier --
are left alone.

Covers every slideshow's working copy, every published version (screens render
those) and the organisation's slide templates. Global templates only use the
global fonts, which stay name-based. Uses .update() so `updated_at` is not
bumped and no post_save handler tells screens their content changed: a screen
reloads fonts and content together, so it never sees a mix of the two.

Not reversible: a UUID can be mapped back to a name, but not to the spelling,
quoting and escaping the reference had before, and unapplying past this point
would drop the column the rewritten content depends on.

This release bumps the collab protocol version (COLLAB_PROTOCOL_VERSION in
collab-server/main.js), so editor tabs still running the old bundle can no
longer reach the collab server and write names back. Two writes can still
land after this has run: the old collab server's shutdown flush of rooms
edited during the deploy, and pages loaded before the deploy that save slide
data over REST (save-as-template, duplicating a template). The
convert_font_references management command reruns this conversion for them.
"""

import html
import logging
import re
import uuid

from django.db import migrations

logger = logging.getLogger(__name__)

# Keep in sync with CustomFont.css_family in app/models.py.
FONT_FAMILY_PREFIX = "osf-"

# Element keys whose value is a bare family name. Mirrors FONT_PROPERTY_KEYS in
# the frontend's content-engine/modules/utils/fontUtils.js.
FONT_NAME_KEYS = frozenset({"fontFamily", "headerFontFamily", "rowFontFamily"})

# The quote forms a family name turns up in: plain CSS quotes in a style
# string, or their HTML-escaped spellings once the browser has serialised a
# style attribute (Tiptap's getHTML writes `&quot;Name&quot;`).
_QUOTES = r"&quot;|&#34;|&#39;|&#x27;|\"|'"

# `font-family:` and the first family of its stack: quoted (group 3, with the
# quote in group 2 so the closing one must match) or bare (group 4, running up
# to the end of that family: a stack separator, the end of the declaration or
# attribute, `!important`, or an escaped quote such as `&quot;`).
_DECLARATION = re.compile(
    r"((?i:font-family)\s*:\s*)"
    rf"(?:({_QUOTES})(.*?)\2"
    r"|([^,;\"'}<>&!]+?)(?=\s*(?:[,;\"'}<&!]|$)))"
)


class FamilyRewriter:
    """Rewrites an organisation's font names in slide JSON to their families."""

    def __init__(self, fonts):
        """`fonts` is (name, family) pairs, oldest font first."""
        self.exact = {}
        self.folded = {}
        for name, family in fonts:
            key = name.strip()
            self.exact.setdefault(key, family)
            self.folded.setdefault(key.casefold(), family)

    def lookup(self, name):
        name = name.strip()
        return self.exact.get(name) or self.folded.get(name.casefold())

    def _replace_declaration(self, match):
        quote = match.group(2)
        name = match.group(3) if quote else match.group(4)
        # Inside HTML a name holding `&` is escaped (`A &amp; B`).
        family = self.lookup(name) or self.lookup(html.unescape(name))
        if not family:
            return match.group(0)
        # The family is a valid CSS identifier, so a bare name can stay bare.
        quote = quote or ""
        return f"{match.group(1)}{quote}{family}{quote}"

    def _rewrite_css(self, value):
        if "font-family" not in value.lower():
            return value
        return _DECLARATION.sub(self._replace_declaration, value)

    def rewrite(self, value, key=None):
        """Return `value` with font names replaced, and whether any were.

        `value` is not mutated.
        """
        if isinstance(value, dict):
            changed = False
            out = {}
            for k, v in value.items():
                out[k], child_changed = self.rewrite(v, k)
                changed = changed or child_changed
            return (out, True) if changed else (value, False)
        if isinstance(value, list):
            changed = False
            out = []
            for v in value:
                new_v, child_changed = self.rewrite(v)
                out.append(new_v)
                changed = changed or child_changed
            return (out, True) if changed else (value, False)
        if isinstance(value, str):
            if key in FONT_NAME_KEYS:
                # A few old elements kept the family's CSS quotes.
                family = self.lookup(value) or self.lookup(value.strip().strip("'\""))
                if family:
                    return family, family != value
            new_value = self._rewrite_css(value)
            return new_value, new_value != value
        return value, False


def _rewrite_rows(queryset, field, rewriter):
    updated = 0
    for pk, data in queryset.values_list("pk", field).iterator():
        new_data, changed = rewriter.rewrite(data)
        if changed:
            queryset.model.objects.filter(pk=pk).update(**{field: new_data})
            updated += 1
    return updated


def _assign_uuids(CustomFont):
    for font in CustomFont.objects.filter(uuid__isnull=True):
        font.uuid = uuid.uuid4()
        font.save(update_fields=["uuid"])


def convert_font_references(apps, schema_editor):
    CustomFont = apps.get_model("app", "CustomFont")
    Slideshow = apps.get_model("app", "Slideshow")
    SlideshowVersion = apps.get_model("app", "SlideshowVersion")
    SlideTemplate = apps.get_model("app", "SlideTemplate")

    _assign_uuids(CustomFont)

    org_ids = (
        CustomFont.objects.order_by()
        .values_list("organisation_id", flat=True)
        .distinct()
    )
    total = 0
    for org_id in org_ids:
        rewriter = FamilyRewriter(
            (name, f"{FONT_FAMILY_PREFIX}{font_uuid}")
            for name, font_uuid in CustomFont.objects.filter(organisation_id=org_id)
            .order_by("id")
            .values_list("name", "uuid")
        )
        org_filter = {"branch__suborganisation__organisation_id": org_id}
        updated = (
            _rewrite_rows(
                Slideshow.objects.filter(**org_filter), "slideshow_data", rewriter
            )
            + _rewrite_rows(
                SlideshowVersion.objects.filter(
                    **{f"slideshow__{k}": v for k, v in org_filter.items()}
                ),
                "slideshow_data",
                rewriter,
            )
            + _rewrite_rows(
                SlideTemplate.objects.filter(organisation_id=org_id),
                "slide_data",
                rewriter,
            )
        )
        if updated:
            logger.info("0081: organisation %s: rewrote %d row(s)", org_id, updated)
        total += updated

    logger.info("0081: rewrote %d row(s) in total", total)
    return total


class Migration(migrations.Migration):

    dependencies = [
        ("app", "0080_customfont_uuid"),
    ]

    operations = [
        # No reverse: see the module docstring.
        migrations.RunPython(convert_font_references),
    ]

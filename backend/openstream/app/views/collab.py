"""Endpoints supporting the collab-server sidecar (multiplayer editing).

See collab-server/DESIGN.md. Two kinds of endpoint live here: the authorize
views, which the sidecar calls with the end user's JWT on every WebSocket
join, and the load/persist views, which it calls with the shared
`X-COLLAB-KEY` secret to seed a room and write its content back. Both kinds
exist in a slideshow flavour and a template flavour.
"""

import logging
import time
from urllib.parse import urljoin

from django.conf import settings
from django.shortcuts import get_object_or_404
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from app.models import Document, GlobalSlideTemplate, SlideTemplate, Slideshow
from app.permissions import (
    HasCollabServerKey,
    handle_branch_request,
    user_can_manage_suborg,
    user_is_admin_in_org,
    user_is_super_admin,
)
from app.validation import sanitize_slide_elements, sanitize_slideshow_data

logger = logging.getLogger(__name__)


def _user_payload(user):
    return {
        "id": user.id,
        "username": user.get_username(),
        "name": (user.get_full_name() or user.get_username()),
    }


def _int_or_none(value):
    """Parse an id query param; None on anything that isn't an int."""
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def _clamped_int(value, minimum=1):
    """Validate an int field from the (client-controlled) Y.Doc; None if bad."""
    try:
        v = int(value)
    except (TypeError, ValueError):
        return None
    return v if v >= minimum else None


def _template_for_scope(scope, pk):
    """Resolve the template row for a collab scope.

    scope "global" -> GlobalSlideTemplate; "org"/"suborg" -> SlideTemplate.
    Each row maps to exactly ONE canonical scope (org rows have no
    suborganisation, suborg rows do) — otherwise the same row could back two
    independent collab rooms whose write-backs clobber each other.
    """
    if scope == "global":
        return get_object_or_404(GlobalSlideTemplate, pk=pk)
    if scope == "suborg":
        return get_object_or_404(SlideTemplate, pk=pk, suborganisation__isnull=False)
    return get_object_or_404(SlideTemplate, pk=pk, suborganisation__isnull=True)


def _is_direct_url(value):
    return isinstance(value, str) and value.lower().startswith(("http://", "https://"))


def _document_file_url(document_id, cache):
    """Absolute file URL for a media Document id (None if unresolvable).

    Mirrors DocumentFileTokenView's URL construction. The URL must be built
    from a PUBLIC base: the request reaching this code is the sidecar's
    service call, whose Host is the internal Docker name (openstream:8000) —
    persisting that would corrupt the org-independent rendering global
    templates exist to guarantee.
    """
    if document_id in cache:
        return cache[document_id]

    url = None
    try:
        doc = Document.objects.filter(pk=int(document_id)).first()
    except (TypeError, ValueError):
        doc = None
    if doc and doc.file:
        media_url = getattr(settings, "MEDIA_URL", "")
        if media_url and media_url.startswith("http"):
            url = urljoin(media_url, doc.file.name)
        else:
            # FileSystemStorage: /media/ is served by the Django/API host, NOT
            # the frontend host, so build from BACKEND_HOST (DocumentFileTokenView
            # used request.build_absolute_uri, i.e. the API host, for this case).
            url = urljoin(settings.BACKEND_HOST, doc.file.url)

    cache[document_id] = url
    return url


def _resolve_global_template_assets(slide):
    """Resolve media asset ids to direct file URLs in a global template slide.

    Global templates must render org-independently, so they are persisted with
    direct media URLs instead of org-scoped Document ids. This mirrors the
    frontend special-save transform (specialSaveUtils.js) that the legacy HTTP
    save path applied for ?special_save sessions: image elements resolve
    `content`; mask elements resolve `maskSourceId` (image sources) and
    `contentMediaId` (image/video content). Values that are already URLs (or
    unresolvable) are left untouched rather than failing the persist.
    """
    elements = slide.get("elements") if isinstance(slide, dict) else None
    if not isinstance(elements, list):
        return slide

    cache = {}
    for element in elements:
        if not isinstance(element, dict):
            continue

        fields = []
        if element.get("type") == "image":
            fields.append("content")
        elif element.get("type") == "mask":
            if element.get("maskSourceType") == "image":
                fields.append("maskSourceId")
            if element.get("contentMediaId") and element.get("contentType") in (
                "image",
                "video",
            ):
                fields.append("contentMediaId")

        for field in fields:
            value = element.get(field)
            if not value or _is_direct_url(value):
                continue
            url = _document_file_url(value, cache)
            if url:
                element[field] = url

    return slide


class CollabAuthorizeView(APIView):
    """Authorize a collaborative-editing connection for a slideshow.

    Called by the collab-server sidecar during the WebSocket upgrade with the
    end user's JWT. Reuses the exact branch access rules the REST API enforces
    (`handle_branch_request`) plus a check that the slideshow belongs to the
    requested branch. Returns the user identity used for presence/attribution.
    """

    permission_classes = [IsAuthenticated]

    @handle_branch_request
    def get(self, request, branch):
        started = time.monotonic()
        slideshow_id = _int_or_none(request.query_params.get("slideshow_id"))
        if slideshow_id is None:
            return Response(
                {"detail": "slideshow_id is required and must be an integer."},
                status=400,
            )

        slideshow = get_object_or_404(Slideshow, pk=slideshow_id, branch=branch)
        user = request.user

        logger.info(
            "[collab] authorize slideshow=%s branch=%s server=%.0fms",
            slideshow_id,
            branch.id,
            (time.monotonic() - started) * 1000,
        )
        return Response(
            {
                "authorized": True,
                "slideshow_id": slideshow.id,
                "branch_id": branch.id,
                "user": {
                    "id": user.id,
                    "username": user.get_username(),
                    "name": (user.get_full_name() or user.get_username()),
                },
            }
        )


class CollabLoadView(APIView):
    """Service endpoint: return a slideshow's content for seeding a Y.Doc.

    Authenticated by the shared collab-server secret (`X-COLLAB-KEY`), not by
    an end user. Called once per room cold-start when the sidecar has no
    in-memory/cached copy of the document.
    """

    permission_classes = [HasCollabServerKey]
    authentication_classes = []

    def get(self, request, pk):
        started = time.monotonic()
        slideshow = get_object_or_404(Slideshow, pk=pk)
        data = slideshow.slideshow_data or {}
        slides = data.get("slides", [])
        logger.info(
            "[collab] load slideshow=%s slides=%d server=%.0fms",
            pk,
            len(slides) if isinstance(slides, list) else 0,
            (time.monotonic() - started) * 1000,
        )
        return Response(
            {
                "slides": slides,
                "preview_width": slideshow.preview_width,
                "preview_height": slideshow.preview_height,
                "name": slideshow.name,
                "mode": getattr(slideshow, "mode", None),
            }
        )


class CollabPersistView(APIView):
    """Service endpoint: write a slideshow's content back from the sidecar.

    Authenticated by the shared collab-server secret (`X-COLLAB-KEY`). The
    sidecar is the intended sole writer of `slideshow_data` (the legacy
    per-user HTTP autosave has been removed), but `slideshow_data` is still
    writable via SlideshowSerializer, and `name` renames go over the HTTP
    path — hence the update_fields below.
    """

    permission_classes = [HasCollabServerKey]
    authentication_classes = []

    def patch(self, request, pk):
        slideshow = get_object_or_404(Slideshow, pk=pk)
        data = request.data

        # The values come from the shared Y.Doc, which any authorized client
        # can write arbitrarily; clamp/skip invalid values instead of letting
        # save() raise — a 500 here would block ALL persistence for the room.
        update_fields = []
        sd = data.get("slideshow_data")
        if isinstance(sd, dict) and isinstance(sd.get("slides"), list):
            slideshow.slideshow_data = sanitize_slideshow_data(sd)
            update_fields.append("slideshow_data")
        width = _clamped_int(data.get("preview_width"))
        if width is not None:
            slideshow.preview_width = width
            update_fields.append("preview_width")
        height = _clamped_int(data.get("preview_height"))
        if height is not None:
            slideshow.preview_height = height
            update_fields.append("preview_height")

        if update_fields:
            # update_fields: a full-row save would write back every column
            # from this stale read, reverting e.g. a concurrent title rename
            # on the HTTP path. auto_now fields only update when listed.
            slideshow.save(update_fields=[*update_fields, "updated_at"])
        return Response(
            {
                "ok": True,
                "id": slideshow.id,
                "updated_at": slideshow.updated_at,
            }
        )


class CollabTemplateAuthorizeView(APIView):
    """Authorize a collaborative-editing connection for a slide template.

    Scope-aware: org templates require org-admin, global templates require
    super-admin, suborg templates require suborg management rights — mirroring
    the template REST endpoints.
    """

    permission_classes = [IsAuthenticated]

    def get(self, request):
        started = time.monotonic()
        scope = request.query_params.get("scope")
        template_id = _int_or_none(request.query_params.get("template_id"))
        if not scope or template_id is None:
            return Response(
                {"detail": "scope and an integer template_id are required."},
                status=400,
            )

        # Scope is canonical per row (see _template_for_scope): a suborg
        # template must NOT be authorizable as an org room too, or the same
        # row would back two independent docs that overwrite each other.
        user = request.user
        if scope == "global":
            get_object_or_404(GlobalSlideTemplate, pk=template_id)
            allowed = user_is_super_admin(user)
        elif scope == "suborg":
            tmpl = get_object_or_404(
                SlideTemplate, pk=template_id, suborganisation__isnull=False
            )
            allowed = user_can_manage_suborg(user, tmpl.suborganisation)
        else:  # org
            tmpl = get_object_or_404(
                SlideTemplate, pk=template_id, suborganisation__isnull=True
            )
            allowed = user_is_admin_in_org(user, tmpl.organisation)

        if not allowed:
            return Response({"detail": "Not allowed."}, status=403)

        logger.info(
            "[collab] authorize-template scope=%s template=%s server=%.0fms",
            scope,
            template_id,
            (time.monotonic() - started) * 1000,
        )
        return Response({"authorized": True, "user": _user_payload(user)})


class CollabTemplateLoadView(APIView):
    """Service endpoint: return a template's content for seeding a Y.Doc.

    A template's slide_data is a single slide object; it is wrapped as a
    one-element `slides` list so the sidecar/binding can treat it uniformly.
    """

    permission_classes = [HasCollabServerKey]
    authentication_classes = []

    def get(self, request, scope, pk):
        started = time.monotonic()
        tmpl = _template_for_scope(scope, pk)
        slide = tmpl.slide_data or None
        logger.info(
            "[collab] load-template scope=%s template=%s server=%.0fms",
            scope,
            pk,
            (time.monotonic() - started) * 1000,
        )
        return Response(
            {
                "slides": [slide] if slide else [],
                "name": tmpl.name,
                "preview_width": getattr(tmpl, "preview_width", None),
                "preview_height": getattr(tmpl, "preview_height", None),
                "aspect_ratio": getattr(tmpl, "aspect_ratio", None),
            }
        )


class CollabTemplatePersistView(APIView):
    """Service endpoint: write a template's content back from the sidecar.

    Receives the materialized `slides` list; a template stores a single slide,
    so slides[0] becomes slide_data.
    """

    permission_classes = [HasCollabServerKey]
    authentication_classes = []

    def patch(self, request, scope, pk):
        tmpl = _template_for_scope(scope, pk)
        data = request.data

        # `name` and `aspect_ratio` are REST-owned metadata (the binding never
        # writes them into the doc); applying the seeded values here would
        # revert any rename done over REST during the session, so they are
        # deliberately NOT accepted. Values are clamped/skipped rather than
        # allowed to make save() raise (see CollabPersistView).
        update_fields = []
        slides = data.get("slides")
        if isinstance(slides, list):
            slide = slides[0] if slides else {}
            if scope == "global":
                slide = _resolve_global_template_assets(slide)
            tmpl.slide_data = sanitize_slide_elements(slide)
            update_fields.append("slide_data")
        # SlideTemplate has no preview_*; only set where the field exists.
        width = _clamped_int(data.get("preview_width"))
        if width is not None and hasattr(tmpl, "preview_width"):
            tmpl.preview_width = width
            update_fields.append("preview_width")
        height = _clamped_int(data.get("preview_height"))
        if height is not None and hasattr(tmpl, "preview_height"):
            tmpl.preview_height = height
            update_fields.append("preview_height")

        if update_fields:
            tmpl.save(update_fields=[*update_fields, "updated_at"])
        return Response({"ok": True, "id": tmpl.id, "updated_at": tmpl.updated_at})

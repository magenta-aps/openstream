# SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
# SPDX-License-Identifier: AGPL-3.0-only
"""Endpoints supporting the collab-server sidecar (multiplayer editing).

See collab-server/DESIGN.md. This module currently exposes the connection
authorization endpoint the sidecar calls on every WebSocket join. The
service-to-service seed/persist endpoints are added in a later phase.
"""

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


def _user_payload(user):
    return {
        "id": user.id,
        "username": user.get_username(),
        "name": (user.get_full_name() or user.get_username()),
    }


def _template_for_scope(scope, pk):
    """Resolve the template row for a collab scope.

    scope "global" -> GlobalSlideTemplate; "org"/"suborg" -> SlideTemplate.
    """
    if scope == "global":
        return get_object_or_404(GlobalSlideTemplate, pk=pk)
    return get_object_or_404(SlideTemplate, pk=pk)


def _is_direct_url(value):
    return isinstance(value, str) and value.lower().startswith(("http://", "https://"))


def _document_file_url(request, document_id, cache):
    """Absolute file URL for a media Document id (None if unresolvable).

    Mirrors DocumentFileTokenView's URL construction.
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
            url = request.build_absolute_uri(doc.file.url)

    cache[document_id] = url
    return url


def _resolve_global_template_assets(request, slide):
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
            url = _document_file_url(request, value, cache)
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
        slideshow_id = request.query_params.get("slideshow_id")
        if not slideshow_id:
            return Response({"detail": "slideshow_id is required."}, status=400)

        slideshow = get_object_or_404(Slideshow, pk=slideshow_id, branch=branch)
        user = request.user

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
        slideshow = get_object_or_404(Slideshow, pk=pk)
        data = slideshow.slideshow_data or {}
        return Response(
            {
                "slides": data.get("slides", []),
                "preview_width": slideshow.preview_width,
                "preview_height": slideshow.preview_height,
                "name": slideshow.name,
                "mode": getattr(slideshow, "mode", None),
            }
        )


class CollabPersistView(APIView):
    """Service endpoint: write a slideshow's content back from the sidecar.

    Authenticated by the shared collab-server secret (`X-COLLAB-KEY`). The
    sidecar is the sole writer of `slideshow_data`: the legacy per-user HTTP
    autosave has been removed, so this debounced write-back races with nothing.
    """

    permission_classes = [HasCollabServerKey]
    authentication_classes = []

    def patch(self, request, pk):
        slideshow = get_object_or_404(Slideshow, pk=pk)
        data = request.data

        if "slideshow_data" in data:
            slideshow.slideshow_data = data["slideshow_data"]
        if data.get("preview_width"):
            slideshow.preview_width = data["preview_width"]
        if data.get("preview_height"):
            slideshow.preview_height = data["preview_height"]

        slideshow.save()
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
        scope = request.query_params.get("scope")
        template_id = request.query_params.get("template_id")
        if not scope or not template_id:
            return Response(
                {"detail": "scope and template_id are required."}, status=400
            )

        user = request.user
        if scope == "global":
            get_object_or_404(GlobalSlideTemplate, pk=template_id)
            allowed = user_is_super_admin(user)
        elif scope == "suborg":
            tmpl = get_object_or_404(SlideTemplate, pk=template_id)
            allowed = tmpl.suborganisation is not None and user_can_manage_suborg(
                user, tmpl.suborganisation
            )
        else:  # org
            tmpl = get_object_or_404(SlideTemplate, pk=template_id)
            allowed = user_is_admin_in_org(user, tmpl.organisation)

        if not allowed:
            return Response({"detail": "Not allowed."}, status=403)

        return Response({"authorized": True, "user": _user_payload(user)})


class CollabTemplateLoadView(APIView):
    """Service endpoint: return a template's content for seeding a Y.Doc.

    A template's slide_data is a single slide object; it is wrapped as a
    one-element `slides` list so the sidecar/binding can treat it uniformly.
    """

    permission_classes = [HasCollabServerKey]
    authentication_classes = []

    def get(self, request, scope, pk):
        tmpl = _template_for_scope(scope, pk)
        slide = tmpl.slide_data or None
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

        if "slides" in data:
            slides = data["slides"] or []
            slide = slides[0] if slides else {}
            if scope == "global":
                slide = _resolve_global_template_assets(request, slide)
            tmpl.slide_data = slide
        if data.get("name"):
            tmpl.name = data["name"]
        if data.get("aspect_ratio") and hasattr(tmpl, "aspect_ratio"):
            tmpl.aspect_ratio = data["aspect_ratio"]
        # SlideTemplate has no preview_*; only set where the field exists.
        if data.get("preview_width") and hasattr(tmpl, "preview_width"):
            tmpl.preview_width = data["preview_width"]
        if data.get("preview_height") and hasattr(tmpl, "preview_height"):
            tmpl.preview_height = data["preview_height"]

        tmpl.save()
        return Response({"ok": True, "id": tmpl.id, "updated_at": tmpl.updated_at})

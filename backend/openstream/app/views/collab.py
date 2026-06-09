# SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
# SPDX-License-Identifier: AGPL-3.0-only
"""Endpoints supporting the collab-server sidecar (multiplayer editing).

See collab-server/DESIGN.md. This module currently exposes the connection
authorization endpoint the sidecar calls on every WebSocket join. The
service-to-service seed/persist endpoints are added in a later phase.
"""

from django.shortcuts import get_object_or_404
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from app.models import GlobalSlideTemplate, SlideTemplate, Slideshow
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
    sidecar is the sole writer of `slideshow_data` while a collaborative
    session is live, so this debounced write-back does not race with the
    (disabled-in-collab-mode) per-user HTTP autosave.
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
            tmpl.slide_data = slides[0] if slides else {}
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

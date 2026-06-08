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

from app.models import Slideshow
from app.permissions import HasCollabServerKey, handle_branch_request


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

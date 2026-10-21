import logging
from django.core.paginator import Paginator
from django.contrib.admin.models import LogEntry
from django.contrib.contenttypes.models import ContentType
from django.shortcuts import get_object_or_404
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from app.models import (
    Category,
    GlobalSlideTemplate,
    SlideTemplate,
    Slideshow,
    SlideshowPlaylist,
    SlideshowPlaylistItem,
    SlideshowVersion,
    SubOrganisation,
    Tag,
)
from app.serializers import (
    GlobalSlideTemplateSerializer,
    SlideTemplateSerializer,
    SlideshowSerializer,
    SlideshowVersionSerializer,
    SlideshowPlaylistSerializer,
    SlideshowPlaylistOverviewSerializer,
    SlideshowPlaylistItemSerializer,
    SlideshowPlaylistItemOverviewSerializer,
)

logger = logging.getLogger(__name__)

from app.utils import query_flag

from app.wayfinding.usage import sync_slideshow_wayfinding_systems
from app.permissions import (
    get_organisation_from_identifier,
    user_can_access_branch,
    handle_branch_request,
    user_can_access_suborg,
    user_can_manage_suborg,
    user_can_read_org_templates,
    user_can_read_template,
    user_is_admin_in_org,
    user_is_super_admin,
)

from rest_framework import status


class SlideshowCRUDView(APIView):
    permission_classes = [IsAuthenticated]

    @handle_branch_request
    def get(self, request, branch):
        """
        Retrieve 1 or more manage_content for a given branch_id.
        Use ?id=<slideshow_id> to fetch a single slideshow.
        Set ?includeSlideshowData=false to exclude the JSON data.
        """

        slideshow_id = request.query_params.get("id")
        include_data = query_flag(request.query_params, "includeSlideshowData", True)
        # `?published_only=true` returns each slideshow's published snapshot
        # instead of the live working copy — used by previews that show what a
        # screen would actually render (e.g. the slideshow picker on the playlists
        # page). Defaults to the working copy, so existing callers are unchanged.
        published_only = query_flag(request.query_params, "published_only", False)

        context = {
            "include_slideshow_data": include_data,
            "published_only": published_only,
        }

        if slideshow_id:
            # Through the same builder as the list below, not a bare
            # get_object_or_404: this is the preview's own path
            # (renderSlide.js fetches `?id=…&published_only=true` every time a
            # preview opens), so it wants the deck deferrals just as much —
            # one row, but that row is a whole slide deck.
            ss = get_object_or_404(
                self.read_queryset(branch, include_data, published_only),
                pk=slideshow_id,
            )
            ser = SlideshowSerializer(ss, context=context)
            return Response(ser.data)
        else:
            slideshows = self.read_queryset(branch, include_data, published_only)
            # Presence is what turns this filter on; the value only picks which
            # side of it to keep, and an unreadable one means the emergency
            # slideshows are not what was asked for.
            if request.query_params.get("is_emergency_slideshow") is not None:
                emergency_flag = query_flag(
                    request.query_params, "is_emergency_slideshow", False
                )
                slideshows = slideshows.filter(is_emergency_slideshow=emergency_flag)
            ser = SlideshowSerializer(slideshows, many=True, context=context)
            return Response(ser.data)

    @staticmethod
    def read_queryset(branch, include_data, published_only):
        """The branch's slideshows, loaded in a fixed number of queries.

        Both of get()'s branches build on this — the list and the single
        `?id=` read — so a preview fetching one slideshow gets the same joins
        and the same deferred columns as a picker fetching forty.

        SlideshowSerializer nests the category and the tag list, which off a
        plain queryset costs two queries per slideshow — and this is the list
        every picker and dropdown in the app reads (manage-displays, the
        playlists page, the emergency page all call it with
        `includeSlideshowData=false`).

        Join the organisation under both, not just the category and the tags:
        CategorySerializer and TagSerializer each nest one, so stopping a level
        short trades two queries per slideshow for two others and leaves the
        count growing with the branch.

        Those callers also get the slide decks left in the database. Dropping
        `slideshow_data` from the payload is only half the saving; without the
        `.defer()` the column is still read off every row and thrown away, and
        it is the largest one in the schema.
        """
        slideshows = (
            Slideshow.objects.filter(branch=branch)
            .select_related("category__organisation")
            .prefetch_related("tags__organisation")
        )

        if not include_data:
            slideshows = slideshows.defer("slideshow_data")

        if published_only:
            # The snapshot's mode and preview size are read per row, so join it
            # rather than querying it once per slideshow. Its own deck comes
            # along only when the caller asked for slides.
            #
            # The working copy's deck never does: on this fork the serializer
            # answers with the snapshot's slides, so that column has no reader
            # whether or not slides were asked for.
            slideshows = slideshows.select_related("published_version").defer(
                "slideshow_data"
            )
            if not include_data:
                slideshows = slideshows.defer("published_version__slideshow_data")

        return slideshows

    @handle_branch_request
    def post(self, request, branch):
        tags = request.data.get("tags")
        if tags:
            request.data["tag_ids"] = [
                tag["id"] if isinstance(tag, dict) else tag for tag in tags
            ]
        serializer = SlideshowSerializer(data=request.data)
        if serializer.is_valid():
            slideshow = serializer.save(branch=branch, created_by=request.user)
            return Response(SlideshowSerializer(slideshow).data, status=201)
        return Response(serializer.errors, status=400)

    @handle_branch_request
    def patch(self, request, branch, pk):
        slideshow = get_object_or_404(Slideshow, pk=pk, branch=branch)
        serializer = SlideshowSerializer(slideshow, data=request.data, partial=True)
        if serializer.is_valid():
            updated = serializer.save()
            return Response(SlideshowSerializer(updated).data)
        return Response(serializer.errors, status=400)

    @handle_branch_request
    def delete(self, request, branch, pk):
        slideshow = get_object_or_404(Slideshow, pk=pk, branch=branch)
        slideshow.delete()
        return Response(status=204)


class SlideshowPublishAPIView(APIView):
    """Publish a slideshow's current working copy to the screens.

    Snapshots the slideshow's current `slideshow_data` (the live copy the collab
    sidecar autosaves) into a new immutable SlideshowVersion and points the
    slideshow at it, so screens start showing this version. Anyone who can edit
    the slideshow (branch access) may publish.
    """

    permission_classes = [IsAuthenticated]

    @handle_branch_request
    def post(self, request, branch, pk):
        slideshow = get_object_or_404(Slideshow, pk=pk, branch=branch)

        version = SlideshowVersion.objects.create(
            slideshow=slideshow,
            name=slideshow.name,
            mode=slideshow.mode,
            preview_width=slideshow.preview_width,
            preview_height=slideshow.preview_height,
            slideshow_data=slideshow.slideshow_data or {},
            published_by=request.user,
        )
        slideshow.published_version = version
        # Before saving: the save notifies screens, and they read the derived
        # wayfinding systems when they reload.
        sync_slideshow_wayfinding_systems(slideshow)
        slideshow.save(update_fields=["published_version"])

        return Response(
            SlideshowVersionSerializer(version).data,
            status=status.HTTP_201_CREATED,
        )


class SlideshowVersionAPIView(APIView):
    """List a slideshow's published versions, or fetch one version's data.

    - GET without version_id: lightweight list (no slide data) for the panel.
    - GET with version_id: the full version incl. `slideshow_data`, used when
      restoring it into the editor.
    """

    permission_classes = [IsAuthenticated]

    @handle_branch_request
    def get(self, request, branch, pk, version_id=None):
        slideshow = get_object_or_404(Slideshow, pk=pk, branch=branch)

        if version_id is not None:
            version = get_object_or_404(
                SlideshowVersion, pk=version_id, slideshow=slideshow
            )
            return Response(
                SlideshowVersionSerializer(version, context={"include_data": True}).data
            )

        versions = slideshow.versions.all()
        return Response(SlideshowVersionSerializer(versions, many=True).data)


class SlideshowPlaylistAPIView(APIView):
    permission_classes = [IsAuthenticated]

    @handle_branch_request
    def get(self, request, branch):
        """List the branch's playlists, or one of them with ?id=.

        Answers with overviews. Nothing that lists playlists renders slides, so
        the whole item→slideshow tree stays out: on a branch with a lot of
        content that tree was the payload, and every slideshow in it carried a
        deck. The preview fetches what it renders from
        /api/slideshow-playlist-items/?published_only=true instead.
        """

        playlist_id = request.query_params.get("id")

        if playlist_id:
            sp = get_object_or_404(SlideshowPlaylist, pk=playlist_id, branch=branch)
            return Response(SlideshowPlaylistOverviewSerializer(sp).data)
        else:
            playlists = SlideshowPlaylist.objects.filter(branch=branch)
            return Response(
                SlideshowPlaylistOverviewSerializer(playlists, many=True).data
            )

    @handle_branch_request
    def post(self, request, branch):
        serializer = SlideshowPlaylistSerializer(data=request.data)
        if serializer.is_valid():
            sp = serializer.save(branch=branch, created_by=request.user)
            return Response(
                SlideshowPlaylistOverviewSerializer(sp).data,
                status=201,
            )
        return Response(serializer.errors, status=400)

    @handle_branch_request
    def put(self, request, branch, pk):
        sp = get_object_or_404(SlideshowPlaylist, pk=pk, branch=branch)
        serializer = SlideshowPlaylistSerializer(sp, data=request.data)
        if serializer.is_valid():
            updated = serializer.save()
            return Response(SlideshowPlaylistOverviewSerializer(updated).data)
        return Response(serializer.errors, status=400)

    @handle_branch_request
    def delete(self, request, branch, pk):
        sp = get_object_or_404(SlideshowPlaylist, pk=pk, branch=branch)
        sp.delete()
        return Response(status=204)


class SlideshowPlaylistItemAPIView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        """
        Retrieve items from a specific playlist by ?playlist_id=...
        """
        playlist_id = request.query_params.get("playlist_id")
        if not playlist_id:
            return Response({"detail": "playlist_id is required."}, status=400)

        items = SlideshowPlaylistItem.objects.filter(slideshow_playlist_id=playlist_id)
        if not items.exists():
            return Response([], status=200)

        # Check that user can access the underlying branch
        branch = items.first().slideshow_playlist.branch
        if not user_can_access_branch(request.user, branch):
            return Response(
                {"detail": "Not allowed to view this playlist."}, status=403
            )

        # The playlist editor lists items by name, but the playlist preview needs
        # the *published* slideshow snapshots (what screens actually render), not
        # the live working copies. `?published_only=true` swaps each item's
        # slideshow_data for its published version (empty if never published),
        # matching get-active-content.
        published_only = query_flag(request.query_params, "published_only", False)

        if published_only:
            # The preview renders these, so it does need the decks — but only
            # the published ones. The snapshot comes off a second table, and
            # the full serializer nests the category and tags too, each of
            # which nests an organisation of its own, so the join goes all the
            # way down. The working copy's deck is deferred: `published_only`
            # replaces every slide it holds, so on a full playlist it was the
            # largest column in the schema read once per item and discarded.
            items = (
                items.select_related(
                    "slideshow__category__organisation", "slideshow__published_version"
                )
                .prefetch_related("slideshow__tags__organisation")
                .defer("slideshow__slideshow_data")
            )
            ser = SlideshowPlaylistItemSerializer(
                items, many=True, context={"published_only": True}
            )
        else:
            # The editor lists items by name; overviews leave the decks in the
            # database rather than loading them to throw them away.
            items = items.select_related("slideshow").defer("slideshow__slideshow_data")
            ser = SlideshowPlaylistItemOverviewSerializer(items, many=True)

        return Response(ser.data)

    def post(self, request):
        """
        Create a SlideshowPlaylistItem => must ensure slideshow + playlist belong to same branch
        and user can access that branch.
        """
        ser = SlideshowPlaylistItemSerializer(data=request.data)
        if ser.is_valid():
            sp = ser.validated_data["slideshow_playlist"]
            ss = ser.validated_data["slideshow"]
            if sp.branch != ss.branch:
                return Response(
                    {"detail": "Slideshow and playlist must be in the same branch."},
                    status=400,
                )
            if not user_can_access_branch(request.user, sp.branch):
                return Response(
                    {"detail": "Not allowed to modify this branch content."}, status=403
                )

            item = ser.save()
            return Response(
                SlideshowPlaylistItemOverviewSerializer(item).data, status=201
            )
        return Response(ser.errors, status=400)

    def put(self, request, pk):
        item = get_object_or_404(SlideshowPlaylistItem, pk=pk)
        # Must ensure user can access the item’s branch
        branch = item.slideshow_playlist.branch
        if not user_can_access_branch(request.user, branch):
            return Response({"detail": "Not allowed."}, status=403)

        ser = SlideshowPlaylistItemSerializer(item, data=request.data)
        if ser.is_valid():
            new_sp = ser.validated_data.get(
                "slideshow_playlist", item.slideshow_playlist
            )
            new_ss = ser.validated_data.get("slideshow", item.slideshow)
            if new_sp.branch != new_ss.branch:
                return Response(
                    {"detail": "Slideshow and playlist must be in the same branch."},
                    status=400,
                )
            if not user_can_access_branch(request.user, new_sp.branch):
                return Response({"detail": "Not allowed."}, status=403)

            updated = ser.save()
            return Response(SlideshowPlaylistItemOverviewSerializer(updated).data)
        return Response(ser.errors, status=400)

    def patch(self, request, pk):
        item = get_object_or_404(SlideshowPlaylistItem, pk=pk)
        branch = item.slideshow_playlist.branch
        if not user_can_access_branch(request.user, branch):
            return Response({"detail": "Not allowed."}, status=403)

        ser = SlideshowPlaylistItemSerializer(item, data=request.data, partial=True)
        if ser.is_valid():
            new_sp = ser.validated_data.get(
                "slideshow_playlist", item.slideshow_playlist
            )
            new_ss = ser.validated_data.get("slideshow", item.slideshow)
            if new_sp.branch != new_ss.branch:
                return Response(
                    {"detail": "Slideshow and playlist must be in the same branch."},
                    status=400,
                )
            if not user_can_access_branch(request.user, new_sp.branch):
                return Response({"detail": "Not allowed."}, status=403)

            updated = ser.save()
            return Response(SlideshowPlaylistItemOverviewSerializer(updated).data)
        return Response(ser.errors, status=400)

    def delete(self, request, pk):
        item = get_object_or_404(SlideshowPlaylistItem, pk=pk)
        branch = item.slideshow_playlist.branch
        if not user_can_access_branch(request.user, branch):
            return Response({"detail": "Not allowed."}, status=403)
        item.delete()
        return Response(status=204)


class LatestEditedSlideshowsAPIView(APIView):
    """Return slideshows for a branch ordered by their latest slide.updated_at (descending).

    Query params:
      - branch_id (required)
      - page (optional, default=1)

    Returns paginated JSON with 20 items per page.
    """

    permission_classes = [IsAuthenticated]

    @handle_branch_request
    def get(self, request, branch):
        try:
            page = int(request.query_params.get("page", 1))
        except ValueError:
            page = 1

        page_size = 20

        # Annotate slideshows with the most recent 'updated_at' from their slides
        # Use the Slideshow.updated_at field (set via auto_now) for last-edited.
        # Only the three fields the dashboard renders are loaded: the rows are
        # otherwise dominated by `slideshow_data`, and no deck is read here.
        qs = (
            Slideshow.objects.filter(branch=branch)
            .only("id", "name", "updated_at")
            .order_by("-updated_at", "-id")
        )

        paginator = Paginator(qs, page_size)
        page_obj = paginator.get_page(page)

        # Build lightweight result set for dashboard (id, name, last_edited)
        results = []
        for ss in page_obj.object_list:
            # Prefer the durable model field `updated_at` (auto_now) as the last edited timestamp.
            last = getattr(ss, "updated_at", None) or getattr(ss, "last_edited", None)
            # If model field isn't available for some reason, try admin LogEntry as a fallback
            if not last:
                try:
                    ct = ContentType.objects.get_for_model(Slideshow)
                    le = (
                        LogEntry.objects.filter(content_type=ct, object_id=ss.id)
                        .order_by("-action_time")
                        .first()
                    )
                    if le:
                        last = le.action_time
                except Exception:
                    last = None
            results.append(
                {
                    "id": ss.id,
                    "name": ss.name,
                    "last_edited": last.isoformat() if last else None,
                }
            )

        data = {
            "count": paginator.count,
            "num_pages": paginator.num_pages,
            "current_page": page_obj.number,
            "items_per_page": paginator.per_page,
            "next": page_obj.next_page_number() if page_obj.has_next() else None,
            "previous": (
                page_obj.previous_page_number() if page_obj.has_previous() else None
            ),
            "results": results,
        }

        return Response(data)


class LatestEditedPlaylistsAPIView(APIView):
    """Return playlists for a branch ordered by the most recent update of slides
    referenced by items in the playlist (descending).

    Query params:
      - branch_id (required)
      - page (optional, default=1)

    Returns paginated JSON with 20 items per page.
    """

    permission_classes = [IsAuthenticated]

    @handle_branch_request
    def get(self, request, branch):
        try:
            page = int(request.query_params.get("page", 1))
        except ValueError:
            page = 1

        page_size = 20

        qs = SlideshowPlaylist.objects.filter(branch=branch).order_by(
            "-updated_at", "-id"
        )

        paginator = Paginator(qs, page_size)
        page_obj = paginator.get_page(page)

        results = []
        for pl in page_obj.object_list:
            # Prefer the durable model field `updated_at` (auto_now) as the last edited timestamp.
            last = getattr(pl, "updated_at", None) or getattr(pl, "last_edited", None)
            # Fallback to admin LogEntry if necessary
            if not last:
                try:
                    ct = ContentType.objects.get_for_model(SlideshowPlaylist)
                    le = (
                        LogEntry.objects.filter(content_type=ct, object_id=pl.id)
                        .order_by("-action_time")
                        .first()
                    )
                    if le:
                        last = le.action_time
                except Exception:
                    last = None
            results.append(
                {
                    "id": pl.id,
                    "name": pl.name,
                    "last_edited": last.isoformat() if last else None,
                }
            )

        data = {
            "count": paginator.count,
            "num_pages": paginator.num_pages,
            "current_page": page_obj.number,
            "items_per_page": paginator.per_page,
            "next": page_obj.next_page_number() if page_obj.has_next() else None,
            "previous": (
                page_obj.previous_page_number() if page_obj.has_previous() else None
            ),
            "results": results,
        }

        return Response(data)


def _invalid_template_taxonomy_scope(org, category_id, tag_ids):
    """
    Category/Tag rows are org-scoped (see Category/Tag models), but the
    serializer's category_id/tag_ids querysets only filter by domain, not by
    organisation. Reject any id that isn't one of this org's own org-level
    rows so a template can't be tagged with another org's vocabulary.
    """
    if (
        category_id
        and not Category.objects.filter(
            pk=category_id, organisation=org, suborganisation__isnull=True
        ).exists()
    ):
        return "Invalid category for this organisation."
    if tag_ids:
        valid_count = Tag.objects.filter(
            pk__in=tag_ids, organisation=org, suborganisation__isnull=True
        ).count()
        if valid_count != len(set(tag_ids)):
            return "Invalid tags for this organisation."
    return None


class SlideTemplateAPIView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, pk=None):
        """
            - If pk is provided, return that template detail (check membership).
        - Otherwise, expect ?organisation_id=... (id or name) to list all templates of that org (global templates only).
        """
        if pk:
            template = get_object_or_404(SlideTemplate, pk=pk)
            # This route serves both scopes of SlideTemplate — the editor's
            # template picker previews suborg rows through it — so the check
            # follows the row (see user_can_read_template).
            if not user_can_read_template(request.user, template):
                return Response(
                    {"detail": "Not allowed."}, status=status.HTTP_403_FORBIDDEN
                )
            serializer = SlideTemplateSerializer(template)
            return Response(serializer.data, status=status.HTTP_200_OK)

        # List - only global templates (no suborganisation)
        org_identifier = request.query_params.get("organisation_id")
        if not org_identifier:
            return Response(
                {"detail": "organisation_id query param is required."}, status=400
            )

        org = get_organisation_from_identifier(org_identifier)
        if not org:
            return Response({"detail": "Organization not found."}, status=404)
        if not user_can_read_org_templates(request.user, org):
            return Response({"detail": "Not allowed."}, status=403)

        templates = SlideTemplate.objects.filter(
            organisation=org, suborganisation__isnull=True
        ).order_by("slide_data__id")
        serializer = SlideTemplateSerializer(templates, many=True)
        return Response(serializer.data, status=status.HTTP_200_OK)

    def post(self, request):
        """
            Creates a new SlideTemplate.
        Expects ?organisation_id=... (id or name)
            The rest of the JSON (name, slide_data, category_id, tag_ids) is in the request body.
        """
        org_identifier = request.query_params.get("organisation_id")
        if not org_identifier:
            return Response(
                {"detail": "organisation_id query param is required."}, status=400
            )

        org = get_organisation_from_identifier(org_identifier)
        if not org:
            return Response({"detail": "Organization not found."}, status=404)
        if not user_is_admin_in_org(request.user, org):
            return Response({"detail": "Not allowed."}, status=403)

        # Clone the request data so we can inject the 'organisation' field
        data = request.data.copy()
        # The serializer expects 'organisation_id' or 'organisation' to be set
        data["organisation_id"] = org.id
        # Org-level templates aren't scoped to a suborg or cloned from a
        # parent through this endpoint — that's SuborgTemplateAPIView's job,
        # and it runs its own permission check (user_can_manage_suborg) that
        # this endpoint doesn't. Without stripping these, a client could
        # attach the new template to a suborg in a different organisation.
        data.pop("suborganisation_id", None)
        data.pop("parent_template_id", None)

        taxonomy_error = _invalid_template_taxonomy_scope(
            org, data.get("category_id"), data.get("tag_ids")
        )
        if taxonomy_error:
            return Response({"detail": taxonomy_error}, status=400)

        serializer = SlideTemplateSerializer(data=data)
        if serializer.is_valid():
            template = serializer.save()
            return Response(
                SlideTemplateSerializer(template).data, status=status.HTTP_201_CREATED
            )
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

    def patch(self, request, pk):
        """
        Partially update an existing SlideTemplate.
        Must ensure user is part of that template’s organisation.
        """
        template = get_object_or_404(SlideTemplate, pk=pk)
        if not user_is_admin_in_org(request.user, template.organisation):
            return Response({"detail": "Not allowed."}, status=403)
        if template.suborganisation is not None:
            return Response(
                {"detail": "This endpoint is only for organisation-level templates."},
                status=400,
            )

        # Disallow changing organisation, suborganisation, or parent_template
        # on PATCH — same reasoning as post() above.
        data = request.data.copy()
        data.pop("organisation_id", None)
        data.pop("suborganisation_id", None)
        data.pop("parent_template_id", None)

        taxonomy_error = _invalid_template_taxonomy_scope(
            template.organisation, data.get("category_id"), data.get("tag_ids")
        )
        if taxonomy_error:
            return Response({"detail": taxonomy_error}, status=400)

        serializer = SlideTemplateSerializer(template, data=data, partial=True)
        if serializer.is_valid():
            updated = serializer.save()
            return Response(SlideTemplateSerializer(updated).data, status=200)
        return Response(serializer.errors, status=400)

    def delete(self, request, pk):
        """
        Deletes a SlideTemplate by its primary key (pk).
        """
        template = get_object_or_404(SlideTemplate, pk=pk)

        # Ensure the user is an admin in the template's organisation
        if not user_is_admin_in_org(request.user, template.organisation):
            return Response(
                {"detail": "Not authorized to delete this template."},
                status=status.HTTP_403_FORBIDDEN,
            )

        template.delete()
        return Response(
            {"detail": "Template deleted successfully."},
            status=status.HTTP_204_NO_CONTENT,
        )


class GlobalSlideTemplateAPIView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, pk=None):
        if pk:
            template = get_object_or_404(GlobalSlideTemplate, pk=pk)
            serializer = GlobalSlideTemplateSerializer(
                template, context={"request": request}
            )
            return Response(serializer.data, status=status.HTTP_200_OK)

        templates = GlobalSlideTemplate.objects.all().order_by("name")
        serializer = GlobalSlideTemplateSerializer(
            templates, many=True, context={"request": request}
        )
        return Response(serializer.data, status=status.HTTP_200_OK)

    def post(self, request):
        if not user_is_super_admin(request.user):
            return Response(
                {"detail": "Only super admins can manage global templates."},
                status=status.HTTP_403_FORBIDDEN,
            )

        serializer = GlobalSlideTemplateSerializer(
            data=request.data, context={"request": request}
        )
        if serializer.is_valid():
            template = serializer.save()
            return Response(
                GlobalSlideTemplateSerializer(
                    template, context={"request": request}
                ).data,
                status=status.HTTP_201_CREATED,
            )
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

    def patch(self, request, pk):
        if not user_is_super_admin(request.user):
            return Response(
                {"detail": "Only super admins can manage global templates."},
                status=status.HTTP_403_FORBIDDEN,
            )

        template = get_object_or_404(GlobalSlideTemplate, pk=pk)
        serializer = GlobalSlideTemplateSerializer(
            template,
            data=request.data,
            partial=True,
            context={"request": request},
        )
        if serializer.is_valid():
            updated = serializer.save()
            return Response(
                GlobalSlideTemplateSerializer(
                    updated, context={"request": request}
                ).data,
                status=status.HTTP_200_OK,
            )
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

    def delete(self, request, pk):
        if not user_is_super_admin(request.user):
            return Response(
                {"detail": "Only super admins can manage global templates."},
                status=status.HTTP_403_FORBIDDEN,
            )

        template = get_object_or_404(GlobalSlideTemplate, pk=pk)
        template.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class SuborgTemplateAPIView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, pk=None):
        """
        GET /api/suborg-templates/?suborg_id=<id> - List a suborg's own templates
        GET /api/suborg-templates/<pk>/ - Get details of a specific template
        """
        if pk:
            template = get_object_or_404(SlideTemplate, pk=pk)
            # Reading a template only needs access to its scope, not the right to
            # manage it: branch members build content from the suborg's templates,
            # so they may read them here as well as list them below.
            if not user_can_read_template(request.user, template):
                return Response(
                    {"detail": "Not allowed."}, status=status.HTTP_403_FORBIDDEN
                )
            serializer = SlideTemplateSerializer(template)
            return Response(serializer.data, status=status.HTTP_200_OK)

        # List templates for a suborg
        suborg_id = request.query_params.get("suborg_id")
        if not suborg_id:
            return Response(
                {"detail": "suborg_id query param is required."}, status=400
            )

        suborg = get_object_or_404(SubOrganisation, pk=suborg_id)

        # User must be able to access this suborg. Branch-scoped members
        # (branch_admin, employee) build slideshows from the suborg's templates,
        # so they are allowed to list them alongside the suborg's admins.
        if not user_can_access_suborg(request.user, suborg):
            return Response({"detail": "Not allowed."}, status=403)

        templates = SlideTemplate.objects.filter(suborganisation=suborg).order_by(
            "name"
        )
        serializer = SlideTemplateSerializer(templates, many=True)
        return Response(serializer.data, status=status.HTTP_200_OK)

    def post(self, request):
        """
        Create a new suborg template based on a global template.
        Required: suborg_id, parent_template_id
        Optional: name (defaults to parent template name)
        """
        suborg_id = request.data.get("suborg_id")
        parent_template_id = request.data.get("parent_template_id")

        if not suborg_id:
            return Response(
                {"detail": "suborg_id is required."}, status=status.HTTP_400_BAD_REQUEST
            )
        if not parent_template_id:
            return Response(
                {"detail": "parent_template_id is required."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        suborg = get_object_or_404(SubOrganisation, pk=suborg_id)
        parent_template = get_object_or_404(SlideTemplate, pk=parent_template_id)

        # Check permissions - user must be suborg_admin or org_admin
        if not user_can_manage_suborg(request.user, suborg):
            return Response(
                {
                    "detail": "Not authorized to create templates for this suborganisation."
                },
                status=status.HTTP_403_FORBIDDEN,
            )

        # Verify parent template is a global template from the same organisation
        if parent_template.suborganisation is not None:
            return Response(
                {"detail": "Parent template must be a global template."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if parent_template.organisation != suborg.organisation:
            return Response(
                {"detail": "Parent template must belong to the same organisation."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        # Create the new suborg template
        # Note: slide_data is copied as-is, including any preventSettingsChanges flags
        # from the parent template. These will be enforced in the frontend so that
        # suborg admins cannot modify settings that were locked by the global template.
        new_template_name = request.data.get("name", f"{parent_template.name} (Copy)")

        data = {
            "name": new_template_name,
            "slide_data": parent_template.slide_data,
            "organisation_id": suborg.organisation.id,
            "suborganisation_id": suborg.id,
            "parent_template_id": parent_template.id,
            "aspect_ratio": parent_template.aspect_ratio,
            "is_legacy": parent_template.is_legacy,
        }

        if parent_template.category:
            data["category_id"] = parent_template.category.id

        serializer = SlideTemplateSerializer(data=data)
        if serializer.is_valid():
            template = serializer.save()
            # Copy tags from parent
            template.tags.set(parent_template.tags.all())
            return Response(
                SlideTemplateSerializer(template).data, status=status.HTTP_201_CREATED
            )
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

    def patch(self, request, pk):
        """
        Update a suborg template.
        Only the suborg_admin, org_admin, or super_admin can update.
        """
        template = get_object_or_404(SlideTemplate, pk=pk)

        # Must be a suborg template
        if not template.suborganisation:
            return Response(
                {"detail": "This endpoint is only for suborg templates."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if not user_can_manage_suborg(request.user, template.suborganisation):
            return Response(
                {"detail": "Not allowed."}, status=status.HTTP_403_FORBIDDEN
            )

        # Don't allow changing organisation, suborganisation, or parent_template
        data = request.data.copy()
        data.pop("organisation_id", None)
        data.pop("suborganisation_id", None)
        data.pop("parent_template_id", None)
        data.pop("is_legacy", None)

        serializer = SlideTemplateSerializer(template, data=data, partial=True)
        if serializer.is_valid():
            updated = serializer.save()
            return Response(SlideTemplateSerializer(updated).data, status=200)
        return Response(serializer.errors, status=400)

    def delete(self, request, pk):
        """
        Delete a suborg template.
        Only suborg_admin, org_admin, or super_admin can delete.
        """
        template = get_object_or_404(SlideTemplate, pk=pk)

        # Must be a suborg template
        if not template.suborganisation:
            return Response(
                {"detail": "This endpoint is only for suborg templates."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if not user_can_manage_suborg(request.user, template.suborganisation):
            return Response(
                {"detail": "Not authorized to delete this template."},
                status=status.HTTP_403_FORBIDDEN,
            )

        template.delete()
        return Response(
            {"detail": "Template deleted successfully."},
            status=status.HTTP_204_NO_CONTENT,
        )

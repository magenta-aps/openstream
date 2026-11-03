from datetime import datetime, timedelta
from django.utils import timezone
import logging
from django.core.paginator import Paginator
from django.db import transaction
from django.db.models import Prefetch, Q
from django.shortcuts import get_object_or_404
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from app.models import (
    Branch,
    DisplayWebsite,
    DisplayWebsiteGroup,
    EmergencySlideshow,
    RecurringScheduledContent,
    ScheduledContent,
    SlideshowPlaylistItem,
    SlideshowWayfindingSystem,
)
from app.serializers import (
    DisplayWebsiteGroupSerializer,
    EmergencySlideshowSerializer,
    SlideshowSerializer,
    SlideshowPlaylistSerializer,
    DisplayWebsiteSerializer,
    RecurringScheduledContentSerializer,
    ScheduledContentSerializer,
)

logger = logging.getLogger(__name__)

from zoneinfo import ZoneInfo

from app.permissions import (
    authenticate_for_branch,
    branch_organisation_id,
    user_can_access_branch,
    get_branch_and_authenticate,
    handle_branch_request,
    HasAPIKeyOrIsAuthenticated,
)


def _default_content_cross_org_error(branch, validated_data):
    """Reject a group default slideshow/playlist from another organisation.

    default_slideshow_id/default_playlist_id accept any pk (their querysets are
    not organisation-scoped), while the group is created/updated under a branch
    the caller can access. Without this a caller could set another
    organisation's slideshow as their group's default -- and read its content
    back through the nested read serializer. Returns an error Response or None.
    """
    system = validated_data.get("default_wayfinding_system")
    if system is not None and system.branch_id != branch.id:
        return Response(
            {
                "detail": "The wayfinding system must belong to the same branch "
                "as the display group."
            },
            status=400,
        )
    target_org = branch_organisation_id(branch)
    for key in ("default_slideshow", "default_playlist"):
        content = validated_data.get(key)
        if content is not None and branch_organisation_id(content) != target_org:
            return Response(
                {
                    "detail": "Default content must belong to the same "
                    "organisation as the display group."
                },
                status=400,
            )
    return None


def _display_group_cross_org_error(branch, validated_data):
    """Reject assigning a screen to a display group in another organisation.

    DisplayWebsiteSerializer exposes `display_website_group` against an
    unscoped queryset, and DisplayWebsite.clean() checks only the aspect ratio
    (both sides default to "16:9", so it always passes). The view scopes only
    the screen, by `branch=branch`. Without this a caller with access to their
    own branch could point their screen at another organisation's group -- and
    read that group's published content back through GetActiveContentAPIView,
    which re-checks only the screen's branch. Returns an error Response or None.
    """
    group = validated_data.get("display_website_group")
    if group is not None and branch_organisation_id(group) != branch_organisation_id(
        branch
    ):
        return Response(
            {
                "detail": "Display group must belong to the same organisation "
                "as the screen."
            },
            status=400,
        )
    return None


from app.services import compute_next_change_seconds, filter_active_recurring
from app.utils import localize_wallclock, query_flag

# Serializer context that makes the active-content endpoints emit each
# slideshow's *published* snapshot (what screens render) instead of the live
# working copy. Shared by both active-content views below so they stay in sync.
# The same context serves playlists: SlideshowPlaylistSerializer passes it down
# through the item serializer to the nested SlideshowSerializer, which is what
# actually reads these keys.
PUBLISHED_SLIDESHOW_CONTEXT = {
    "include_slideshow_data": True,
    "published_only": True,
}

# Same published-snapshot view of the content, minus the slides: for callers
# that list what is playing by name rather than render it (the dashboard's "now
# playing" column). Pairs with defer() on the two deck columns — the working
# copy and the published snapshot — so the decks are neither read nor sent.
PUBLISHED_OVERVIEW_CONTEXT = {
    "include_slideshow_data": False,
    "published_only": True,
}


def prefetch_content_relations(queryset, slideshow_field, playlist_field):
    """Load a model's slideshow/playlist pair in a fixed number of queries.

    These endpoints serialize the pair as overviews — a name and an id — so
    joining both rows is all it takes. The two relation names differ by model:
    scheduled content calls them slideshow/playlist, display groups call them
    default_slideshow and default_playlist, so pass whichever pair applies.

    The slide deck is deliberately left behind. `slideshow_data` is by far the
    largest column on a slideshow, joining the row would otherwise drag it
    along, and no overview has a field that could render it.
    """
    return queryset.select_related(slideshow_field, playlist_field).defer(
        f"{slideshow_field}__slideshow_data"
    )


def requested_groups(group_ids):
    """The display groups named by an `?id=`/`?ids=` parameter.

    Every caller of this hands the rows to user_can_access_branch(), which
    walks branch -> suborganisation -> organisation; joining that chain keeps a
    list of group ids from costing two queries per group before the permission
    check has even run.
    """
    return DisplayWebsiteGroup.objects.filter(id__in=group_ids).select_related(
        "branch__suborganisation__organisation"
    )


def emergency_queryset(queryset):
    """Load emergencies with everything EmergencySlideshowSerializer serializes.

    That serializer nests the emergency's own slideshow plus every display
    group it covers, and each group nests its default slideshow/playlist — so
    off a plain queryset the emergency list costs a query per emergency, two
    more per group, and the emergency page refetches it on every live update.
    Overviews all the way down, so no deck is needed anywhere.
    """
    groups = prefetch_content_relations(
        DisplayWebsiteGroup.objects.all(), "default_slideshow", "default_playlist"
    )
    return (
        queryset.select_related("slideshow")
        .defer("slideshow__slideshow_data")
        .prefetch_related(Prefetch("display_website_groups", queryset=groups))
    )


def summarize_emergency_slideshow(emergency):
    """Compact description of an emergency slideshow that was switched off.

    Used to report which emergency slideshows an activation took over and which
    ones an all-clear switched off, without shipping the whole slideshow payload.
    """
    return {
        "id": emergency.pk,
        "slideshow_id": emergency.slideshow_id,
        "slideshow_name": emergency.slideshow.name,
        "display_website_groups": [
            {"id": group.pk, "name": group.name}
            for group in emergency.display_website_groups.all()
        ],
    }


def can_access_emergency_groups(request, groups):
    """Whether the caller may touch an emergency covering `groups`.

    A branch-bound API key may only reach its own branch; a user needs access to
    every branch the groups belong to. Shared by the CRUD view, the toggle
    endpoint and the all-clear so they gate on exactly the same rule.

    Every group has a branch (DisplayWebsiteGroup.branch is required), so there is
    no unscoped group to wave through.
    """
    if hasattr(request, "api_key_obj"):
        api_key_branch_id = request.api_key_obj.branch_id
        return all(group.branch_id == api_key_branch_id for group in groups)
    return all(user_can_access_branch(request.user, group.branch) for group in groups)


def emergency_response(emergency, superseded, status=200):
    """Serialize `emergency` alongside the rows its activation took over.

    Callers pass the list returned by `deactivate_conflicting()`; it is reported
    under `deactivated` so clients (alarm systems and the like) can tell the user
    what was switched off without a second call.
    """
    data = EmergencySlideshowSerializer(emergency).data
    data["deactivated"] = [summarize_emergency_slideshow(other) for other in superseded]
    return Response(data, status=status)


class DisplayWebsiteAPIView(APIView):
    permission_classes = [IsAuthenticated]

    @handle_branch_request
    def get(self, request, branch, pk=None):

        if pk:
            dw = get_object_or_404(DisplayWebsite, pk=pk, branch=branch)
            ser = DisplayWebsiteSerializer(dw)
            return Response(ser.data)
        else:
            websites = DisplayWebsite.objects.filter(branch=branch)
            ser = DisplayWebsiteSerializer(websites, many=True)
            return Response(ser.data)

    @handle_branch_request
    def post(self, request, branch):
        ser = DisplayWebsiteSerializer(data=request.data)
        if ser.is_valid():
            error = _display_group_cross_org_error(branch, ser.validated_data)
            if error:
                return error
            dw = ser.save(branch=branch)
            return Response(DisplayWebsiteSerializer(dw).data, status=201)
        return Response(ser.errors, status=400)

    @handle_branch_request
    def patch(self, request, branch, pk):
        dw = get_object_or_404(DisplayWebsite, pk=pk, branch=branch)
        ser = DisplayWebsiteSerializer(dw, data=request.data, partial=True)
        if ser.is_valid():
            error = _display_group_cross_org_error(branch, ser.validated_data)
            if error:
                return error
            updated = ser.save()
            return Response(DisplayWebsiteSerializer(updated).data)
        return Response(ser.errors, status=400)

    @handle_branch_request
    def delete(self, request, branch, pk):
        dw = get_object_or_404(DisplayWebsite, pk=pk, branch=branch)
        dw.delete()
        return Response(status=204)


class DisplayWebsiteGroupAPIView(APIView):
    permission_classes = [IsAuthenticated]

    @handle_branch_request
    def get(self, request, branch, pk=None):

        if pk:
            dwg = get_object_or_404(DisplayWebsiteGroup, pk=pk, branch=branch)
            ser = DisplayWebsiteGroupSerializer(dwg)
            return Response(ser.data)
        else:
            # The list view (manage-displays' group sidebar) only ever reads
            # id/name/mode off default_slideshow and id/name off
            # default_playlist, so it wants nothing the slide decks carry.
            groups = prefetch_content_relations(
                DisplayWebsiteGroup.objects.filter(branch=branch),
                "default_slideshow",
                "default_playlist",
            ).select_related("default_wayfinding_system")
            ser = DisplayWebsiteGroupSerializer(groups, many=True)
            return Response(ser.data)

    @handle_branch_request
    def post(self, request, branch):
        ser = DisplayWebsiteGroupSerializer(data=request.data)
        if ser.is_valid():
            error = _default_content_cross_org_error(branch, ser.validated_data)
            if error:
                return error
            dwg = ser.save(branch=branch)
            return Response(DisplayWebsiteGroupSerializer(dwg).data, status=201)
        return Response(ser.errors, status=400)

    @handle_branch_request
    def patch(self, request, branch, pk):
        dwg = get_object_or_404(DisplayWebsiteGroup, pk=pk, branch=branch)
        ser = DisplayWebsiteGroupSerializer(dwg, data=request.data, partial=True)
        if ser.is_valid():
            error = _default_content_cross_org_error(branch, ser.validated_data)
            if error:
                return error
            updated = ser.save()
            return Response(DisplayWebsiteGroupSerializer(updated).data)
        return Response(ser.errors, status=400)

    @handle_branch_request
    def delete(self, request, branch, pk):
        dwg = get_object_or_404(DisplayWebsiteGroup, pk=pk, branch=branch)
        dwg.delete()
        return Response(status=204)


class ScheduledContentAPIView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        """
        Expects ?id=<group_id> or ?ids=<comma separated group_ids>.
        Must ensure the user can access the branch for each group.
        """
        group_ids = request.query_params.get("ids")
        single_id = request.query_params.get("id")

        if not group_ids and not single_id:
            return Response(
                {"detail": "Either 'id' or 'ids' parameter is required."}, status=400
            )

        if group_ids:
            group_ids_list = [int(x) for x in group_ids.split(",") if x.strip()]
            groups = requested_groups(group_ids_list)
            if groups.count() != len(group_ids_list):
                return Response(
                    {"detail": "Unknown display website group."}, status=404
                )

            for group in groups:
                if not user_can_access_branch(request.user, group.branch):
                    return Response({"detail": "Not allowed."}, status=403)

            results = ScheduledContent.objects.filter(
                display_website_group__id__in=group_ids_list
            )
        else:
            # single group
            group_id = int(single_id)
            group = get_object_or_404(DisplayWebsiteGroup, pk=group_id)
            if not user_can_access_branch(request.user, group.branch):
                return Response({"detail": "Not allowed."}, status=403)

            results = ScheduledContent.objects.filter(display_website_group=group)

        # The calendar (manage-displays' getFilteredEvents) labels each event
        # with its slideshow's or playlist's name and never renders its slides.
        results = prefetch_content_relations(results, "slideshow", "playlist")
        ser = ScheduledContentSerializer(results, many=True)
        return Response(ser.data)

    def post(self, request):
        ser = ScheduledContentSerializer(data=request.data)
        if ser.is_valid():
            group = ser.validated_data["display_website_group"]
            if not user_can_access_branch(request.user, group.branch):
                return Response({"detail": "Not allowed."}, status=403)

            sc = ser.save()
            return Response(ScheduledContentSerializer(sc).data, status=201)
        return Response(ser.errors, status=400)

    def patch(self, request, pk):
        sc = get_object_or_404(ScheduledContent, pk=pk)
        group = sc.display_website_group
        if not user_can_access_branch(request.user, group.branch):
            return Response({"detail": "Not allowed."}, status=403)

        ser = ScheduledContentSerializer(sc, data=request.data, partial=True)
        if ser.is_valid():
            new_group = ser.validated_data.get("display_website_group", group)
            if not user_can_access_branch(request.user, new_group.branch):
                return Response({"detail": "Not allowed."}, status=403)

            updated = ser.save()
            return Response(ScheduledContentSerializer(updated).data)
        return Response(ser.errors, status=400)

    def delete(self, request, pk):
        sc = get_object_or_404(ScheduledContent, pk=pk)
        group = sc.display_website_group
        if not user_can_access_branch(request.user, group.branch):
            return Response({"detail": "Not allowed."}, status=403)
        sc.delete()
        return Response(status=204)


class RecurringScheduledContentAPIView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        """
        Get recurring scheduled content for given group IDs.
        Returns the recurring event definitions - frontend will generate calendar instances.
        Expects ?ids=<comma separated group_ids> or ?id=<single_group_id>
        """
        group_ids = request.query_params.get("ids")
        single_id = request.query_params.get("id")

        if not group_ids and not single_id:
            return Response(
                {"detail": "Either 'id' or 'ids' parameter is required."}, status=400
            )

        if group_ids:
            group_ids_list = [int(x) for x in group_ids.split(",") if x.strip()]
            groups = requested_groups(group_ids_list)
            if groups.count() != len(group_ids_list):
                return Response(
                    {"detail": "Unknown display website group."}, status=404
                )

            for group in groups:
                if not user_can_access_branch(request.user, group.branch):
                    return Response({"detail": "Not allowed."}, status=403)

            recurring_content = RecurringScheduledContent.objects.filter(
                display_website_group__id__in=group_ids_list
            )
        else:
            # single group
            group_id = int(single_id)
            group = get_object_or_404(DisplayWebsiteGroup, pk=group_id)
            if not user_can_access_branch(request.user, group.branch):
                return Response({"detail": "Not allowed."}, status=403)

            recurring_content = RecurringScheduledContent.objects.filter(
                display_website_group=group
            )

        # As with ScheduledContentAPIView.get: the calendar only needs the name
        # behind each definition, never the slides.
        recurring_content = prefetch_content_relations(
            recurring_content, "slideshow", "playlist"
        )

        # Return the recurring content definitions
        # Frontend will generate calendar instances as needed
        ser = RecurringScheduledContentSerializer(recurring_content, many=True)
        return Response(ser.data)

    def post(self, request):
        """Create new recurring scheduled content"""
        ser = RecurringScheduledContentSerializer(data=request.data)
        if ser.is_valid():
            group = ser.validated_data["display_website_group"]
            if not user_can_access_branch(request.user, group.branch):
                return Response({"detail": "Not allowed."}, status=403)

            recurring_content = ser.save()
            return Response(
                RecurringScheduledContentSerializer(recurring_content).data, status=201
            )
        return Response(ser.errors, status=400)

    def patch(self, request, pk):
        """Update recurring scheduled content"""
        recurring_content = get_object_or_404(RecurringScheduledContent, pk=pk)
        group = recurring_content.display_website_group
        if not user_can_access_branch(request.user, group.branch):
            return Response({"detail": "Not allowed."}, status=403)

        ser = RecurringScheduledContentSerializer(
            recurring_content, data=request.data, partial=True
        )
        if ser.is_valid():
            new_group = ser.validated_data.get("display_website_group", group)
            if not user_can_access_branch(request.user, new_group.branch):
                return Response({"detail": "Not allowed."}, status=403)

            updated = ser.save()
            return Response(RecurringScheduledContentSerializer(updated).data)
        return Response(ser.errors, status=400)

    def delete(self, request, pk):
        """Delete recurring scheduled content"""
        recurring_content = get_object_or_404(RecurringScheduledContent, pk=pk)
        group = recurring_content.display_website_group
        if not user_can_access_branch(request.user, group.branch):
            return Response({"detail": "Not allowed."}, status=403)
        recurring_content.delete()
        return Response(status=204)


class EmergencySlideshowAPIView(APIView):
    permission_classes = [HasAPIKeyOrIsAuthenticated]

    def _groups_share_branch(self, groups):
        return len({group.branch_id for group in groups}) <= 1

    def get(self, request, pk=None):
        if pk is not None:
            emergency = get_object_or_404(
                emergency_queryset(EmergencySlideshow.objects.all()), pk=pk
            )
            groups = list(emergency.display_website_groups.all())
            if not can_access_emergency_groups(request, groups):
                return Response({"detail": "Not allowed."}, status=403)
            serializer = EmergencySlideshowSerializer(emergency)
            return Response(serializer.data)

        group_ids = request.query_params.get("ids")
        single_id = request.query_params.get("id")

        if not group_ids and not single_id:
            return Response(
                {"detail": "Either 'id' or 'ids' parameter is required."},
                status=400,
            )

        requested_ids = []
        if group_ids:
            try:
                requested_ids = [
                    int(val.strip()) for val in group_ids.split(",") if val.strip()
                ]
            except ValueError:
                return Response({"detail": "Invalid ids parameter."}, status=400)
        else:
            try:
                requested_ids = [int(single_id)]
            except (TypeError, ValueError):
                return Response({"detail": "Invalid id parameter."}, status=400)

        if not requested_ids:
            return Response(
                {"detail": "No valid display website group ids supplied."}, status=400
            )

        requested_set = set(requested_ids)
        groups = requested_groups(requested_set)
        if groups.count() != len(requested_set):
            return Response({"detail": "Unknown display website group."}, status=404)

        if not can_access_emergency_groups(request, groups):
            return Response({"detail": "Not allowed."}, status=403)

        emergencies = emergency_queryset(
            EmergencySlideshow.objects.filter(
                display_website_groups__in=groups
            ).distinct()
        )
        serializer = EmergencySlideshowSerializer(emergencies, many=True)
        return Response(serializer.data)

    def post(self, request):
        serializer = EmergencySlideshowSerializer(data=request.data)
        if serializer.is_valid():
            groups = list(serializer.validated_data["display_website_groups"])
            if not can_access_emergency_groups(request, groups):
                return Response({"detail": "Not allowed."}, status=403)
            if not self._groups_share_branch(groups):
                return Response(
                    {
                        "detail": "All display website groups must belong to the same branch."
                    },
                    status=400,
                )

            # One transaction for the create and the takeover it triggers: the
            # "one active emergency per group" invariant is only enforceable if
            # no other activation can land between the two writes. The group
            # locks come first -- see EmergencySlideshow.lock_display_groups.
            with transaction.atomic():
                EmergencySlideshow.lock_display_groups(group.pk for group in groups)
                emergency = serializer.save()
                superseded = emergency.deactivate_conflicting()
            return emergency_response(emergency, superseded, status=201)
        return Response(serializer.errors, status=400)

    def patch(self, request, pk):
        emergency = get_object_or_404(EmergencySlideshow, pk=pk)
        existing_groups = list(emergency.display_website_groups.all())
        if not can_access_emergency_groups(request, existing_groups):
            return Response({"detail": "Not allowed."}, status=403)

        serializer = EmergencySlideshowSerializer(
            emergency, data=request.data, partial=True
        )
        if serializer.is_valid():
            groups = serializer.validated_data.get(
                "display_website_groups", existing_groups
            )
            groups = list(groups)
            if not can_access_emergency_groups(request, groups):
                return Response({"detail": "Not allowed."}, status=403)
            if not self._groups_share_branch(groups):
                return Response(
                    {
                        "detail": "All display website groups must belong to the same branch."
                    },
                    status=400,
                )

            with transaction.atomic():
                # Before the row is written, so this save cannot deadlock against
                # another one on a shared group. `groups` is the set the emergency
                # ends up on, which is the set the takeover will claim.
                EmergencySlideshow.lock_display_groups(group.pk for group in groups)
                updated = serializer.save()
                superseded = updated.deactivate_conflicting()
            return emergency_response(updated, superseded)
        return Response(serializer.errors, status=400)

    def delete(self, request, pk):
        emergency = get_object_or_404(EmergencySlideshow, pk=pk)
        groups = list(emergency.display_website_groups.all())
        if not can_access_emergency_groups(request, groups):
            return Response({"detail": "Not allowed."}, status=403)
        emergency.delete()
        return Response(status=204)


class EmergencySlideshowToggleAPIView(APIView):
    """Flip one emergency slideshow between active and inactive.

    Lets an integration wire a single physical button to an emergency: the same
    call switches it on and off again, so the button needs no memory of what the
    screens are currently showing. The explicit PATCH `is_active` route stays
    available for callers that know which state they want (an alarm system that
    only ever raises the alarm, say).

    Answers with the emergency in its new state, plus `deactivated` listing what
    switching it on took over.
    """

    permission_classes = [HasAPIKeyOrIsAuthenticated]

    def post(self, request, pk):
        emergency = get_object_or_404(EmergencySlideshow, pk=pk)
        groups = list(emergency.display_website_groups.all())
        if not can_access_emergency_groups(request, groups):
            return Response({"detail": "Not allowed."}, status=403)

        with transaction.atomic():
            # Groups first, row second: writing the row before taking the group
            # locks is what deadlocks two activations on a shared group. See
            # EmergencySlideshow.lock_display_groups.
            EmergencySlideshow.lock_display_groups(group.pk for group in groups)
            # Re-read behind the lock, because the state this flips is whatever
            # the winner of that lock left behind. Locked for the
            # read-modify-write too: two presses of the same button arriving
            # together must flip the state once, not race and land on whichever
            # wrote last.
            emergency = get_object_or_404(
                EmergencySlideshow.objects.select_for_update(), pk=pk
            )

            emergency.is_active = not emergency.is_active
            emergency.save(update_fields=["is_active"])
            # Inside the same transaction as the flip, so a concurrent
            # activation on a shared group cannot read this row as active
            # before the takeover has run.
            superseded = emergency.deactivate_conflicting()

        return emergency_response(emergency, superseded)


class EmergencySlideshowDeactivateAllAPIView(APIView):
    """All-clear: switch off every active emergency slideshow in a branch.

    The counterpart to activating one, for integrations (alarm systems and the
    like) that need to end an emergency without knowing which slideshows are
    running. An API key is scoped to its own branch; users pass `branch_id`.
    Deactivating is idempotent, so calling this when nothing is active is a
    no-op that still answers 200.
    """

    permission_classes = [HasAPIKeyOrIsAuthenticated]

    def post(self, request):
        branch_id = request.query_params.get("branch_id")
        if branch_id:
            try:
                branch_id = int(branch_id)
            except (TypeError, ValueError):
                return Response({"detail": "Invalid branch_id."}, status=400)
            branch = get_object_or_404(Branch, pk=branch_id)
            # Rejects a key aimed at someone else's branch, so a misconfigured
            # integration cannot end another branch's emergency.
            error_response = authenticate_for_branch(request, branch)
            if error_response:
                return error_response
        elif hasattr(request, "api_key_obj"):
            branch_id = request.api_key_obj.branch_id
        else:
            return Response({"detail": "branch_id is required."}, status=400)

        # The whole all-clear in one transaction. An emergency activated while
        # this runs must either be switched off by it or queue up behind it --
        # never slip through the gap between the read and the writes and stay on
        # screen after the operator was told the branch was clear. Nothing is
        # written until every row is off either, so a failure part-way through
        # cannot leave the branch half-cleared.
        with transaction.atomic():
            # Every display group in the branch, locked before any emergency row
            # is read or written, in the order EmergencySlideshow requires. This
            # is what an activation racing the all-clear queues up behind, and it
            # covers the whole branch rather than one emergency's groups, so it
            # blocks activations on groups that had nothing active yet.
            EmergencySlideshow.lock_display_groups(
                DisplayWebsiteGroup.objects.filter(branch_id=branch_id).values_list(
                    "pk", flat=True
                )
            )
            active = list(
                EmergencySlideshow.objects.filter(
                    is_active=True, display_website_groups__branch_id=branch_id
                )
                .select_related("slideshow")
                .prefetch_related("display_website_groups")
                .distinct()
                .order_by("pk")
            )
            # One save per row rather than a bulk update: `QuerySet.update()` sends
            # no signals, and the post_save receiver in app.signals is what pushes
            # the all-clear out over SSE. Switching them off in one statement would
            # leave every screen showing its emergency until the next poll.
            for emergency in active:
                emergency.is_active = False
                emergency.save(update_fields=["is_active"])

        return Response(
            {
                "deactivated": [
                    summarize_emergency_slideshow(emergency) for emergency in active
                ],
                "count": len(active),
            }
        )


class GetActiveContentAPIView(APIView):
    permission_classes = [HasAPIKeyOrIsAuthenticated]

    def wrap_slideshow_as_playlist_item(self, slideshow_data, position=0):
        """
        Wrap a serialized slideshow (dict) as a playlist-style item.
        This ensures standalone slideshow content uses the same format as playlist items.
        """
        return {
            "id": slideshow_data.get("id"),
            "position": position,
            "slideshow_playlist": 1,
            "slideshow": slideshow_data,
        }

    def serialize_content(self, content, content_type):
        """
        Serialize content using the appropriate serializer.
        """
        if content_type == "slideshow":
            return SlideshowSerializer(content, context=PUBLISHED_SLIDESHOW_CONTEXT)
        elif content_type == "playlist":
            return SlideshowPlaylistSerializer(
                content, context=PUBLISHED_SLIDESHOW_CONTEXT
            )
        return None

    def get_playlist_items(self, content, content_type):
        """
        Return a list of playlist entry items from the content.
        - For playlists, the serializer is assumed to return a dict with an "items" key.
        - For manage_content, we wrap the entire slideshow data into a single playlist item.
        """
        if content_type == "wayfinding":
            # Wayfinding is exclusive, full-screen content: one item that the
            # player renders as the wayfinding view instead of slides.
            return [
                {
                    "id": content.id,
                    "position": 0,
                    "wayfinding_system": {"id": content.id, "name": content.name},
                }
            ]
        serializer = self.serialize_content(content, content_type)
        data = serializer.data
        if content_type == "playlist":
            return data.get("items", [])
        elif content_type == "slideshow":
            return [self.wrap_slideshow_as_playlist_item(data)]
        return []

    def get(self, request):
        # --- Authentication Section ---
        display_website_id = request.query_params.get("id")
        if not display_website_id:
            return Response({"detail": "Display website ID is required."}, status=400)

        dw = get_object_or_404(DisplayWebsite, id=display_website_id)

        # Permission class has already validated authentication
        # Now validate branch access
        if hasattr(request, "api_key_obj"):
            # For API key auth, verify branch-bound key matches the display website's branch
            if not request.api_key_obj.branch:
                return Response(
                    {"detail": "API key must be bound to a branch."},
                    status=403,
                )
            if request.api_key_obj.branch != dw.branch:
                return Response(
                    {"detail": "API key not valid for this branch."}, status=403
                )
        else:
            # For user auth, check branch access
            if not user_can_access_branch(request.user, dw.branch):
                return Response({"detail": "Not allowed."}, status=403)

        dwg = dw.display_website_group
        if not dwg:
            return Response({"detail": "No display_website_group found."}, status=404)

        slideshow_ids = set()
        playlist_ids = set()
        wayfinding_system_ids = set()
        scheduled_ids = set()
        recurring_ids = set()
        emergency_slideshow_ids = set()

        def track_slides_from_items(items):
            if not items:
                return
            for item in items:
                slideshow_data = (
                    item.get("slideshow") if isinstance(item, dict) else None
                )
                if isinstance(slideshow_data, dict):
                    slideshow_id = slideshow_data.get("id")
                    if slideshow_id is not None:
                        slideshow_ids.add(slideshow_id)

        def metadata_payload():
            # Systems shown directly, or by wayfinding elements in the
            # slideshows playing now: their changes reload the screen too.
            wayfinding_system_ids.update(
                SlideshowWayfindingSystem.objects.filter(
                    slideshow_id__in=slideshow_ids
                ).values_list("wayfinding_system_id", flat=True)
            )
            return {
                "slideshow_ids": sorted(slideshow_ids),
                "wayfinding_system_ids": sorted(wayfinding_system_ids),
                "slideshow_playlist_ids": sorted(playlist_ids),
                "scheduled_content_ids": sorted(scheduled_ids),
                "recurring_scheduled_content_ids": sorted(recurring_ids),
                "emergency_slideshow_ids": sorted(emergency_slideshow_ids),
                "display_website_group_id": dwg.id,
                "org_id": dw.branch.suborganisation.organisation.id,
                "suborg_id": dw.branch.suborganisation.id,
                "branch_id": dw.branch.id,
                # Seconds until the active content set next changes due to a
                # scheduled boundary (None when nothing is scheduled). The screen
                # uses this to reload precisely at the transition.
                "next_change_in_seconds": compute_next_change_seconds(dwg, tz_now),
            }

        tz_now = timezone.now()

        active_emergency = (
            EmergencySlideshow.objects.filter(
                display_website_groups=dwg, is_active=True
            )
            .select_related("slideshow")
            .order_by("-pk")
            .first()
        )

        if active_emergency:
            emergency_slideshow_ids.add(active_emergency.pk)
            emergency_items = self.get_playlist_items(
                active_emergency.slideshow, "slideshow"
            )
            track_slides_from_items(emergency_items)
            if active_emergency.slideshow_id:
                slideshow_ids.add(active_emergency.slideshow_id)

            payload = {"items": emergency_items, "emergency_active": True}
            payload.update(metadata_payload())
            return Response(payload, status=200)

        scheduled_qs = ScheduledContent.objects.filter(
            display_website_group=dwg, start_time__lte=tz_now, end_time__gte=tz_now
        ).order_by("start_time")

        # Recurring content is evaluated per-entry against the current moment in
        # each entry's own saved timezone.
        recurring_qs = sorted(
            filter_active_recurring(
                RecurringScheduledContent.objects.filter(display_website_group=dwg),
                tz_now,
            ),
            key=lambda r: r.start_time,
        )

        scheduled_items = []
        combine_with_default = False

        for sc in scheduled_qs:
            scheduled_ids.add(sc.id)
            if sc.slideshow is not None:
                slideshow_items = self.get_playlist_items(sc.slideshow, "slideshow")
                track_slides_from_items(slideshow_items)
                scheduled_items += slideshow_items
                if sc.slideshow_id:
                    slideshow_ids.add(sc.slideshow_id)
            elif sc.playlist is not None:
                playlist_items = self.get_playlist_items(sc.playlist, "playlist")
                track_slides_from_items(playlist_items)
                scheduled_items += playlist_items
                if sc.playlist_id:
                    playlist_ids.add(sc.playlist_id)
            # If any scheduled content requires merging with default, mark the flag.
            if sc.combine_with_default:
                combine_with_default = True

        # Iterate over all recurring scheduled content records.
        for rsc in recurring_qs:
            recurring_ids.add(rsc.id)
            if rsc.slideshow is not None:
                slideshow_items = self.get_playlist_items(rsc.slideshow, "slideshow")
                track_slides_from_items(slideshow_items)
                scheduled_items += slideshow_items
                if rsc.slideshow_id:
                    slideshow_ids.add(rsc.slideshow_id)
            elif rsc.playlist is not None:
                playlist_items = self.get_playlist_items(rsc.playlist, "playlist")
                track_slides_from_items(playlist_items)
                scheduled_items += playlist_items
                if rsc.playlist_id:
                    playlist_ids.add(rsc.playlist_id)
            # If any recurring content requires merging with default, mark the flag.
            if rsc.combine_with_default:
                combine_with_default = True

        def merge_items(list1, list2):
            """Merge two lists of playlist items."""
            return list1 + list2

        if scheduled_items:
            if combine_with_default:
                default_items = []
                if (
                    hasattr(dwg, "default_slideshow")
                    and dwg.default_slideshow is not None
                ):
                    default_slideshow_items = self.get_playlist_items(
                        dwg.default_slideshow, "slideshow"
                    )
                    track_slides_from_items(default_slideshow_items)
                    default_items += default_slideshow_items
                    if getattr(dwg, "default_slideshow_id", None):
                        slideshow_ids.add(dwg.default_slideshow_id)
                if (
                    hasattr(dwg, "default_playlist")
                    and dwg.default_playlist is not None
                ):
                    default_playlist_items = self.get_playlist_items(
                        dwg.default_playlist, "playlist"
                    )
                    track_slides_from_items(default_playlist_items)
                    default_items += default_playlist_items
                    if getattr(dwg, "default_playlist_id", None):
                        playlist_ids.add(dwg.default_playlist_id)
                # A wayfinding default is never combined: scheduled content
                # on a wayfinding group always overrides it.
                merged_items = merge_items(scheduled_items, default_items)
            else:
                merged_items = scheduled_items

            payload = {"items": merged_items}
            payload.update(metadata_payload())
            return Response(payload, status=200)
        else:
            # Fallback: if no scheduled content is active, use default content.
            default_items = []
            if hasattr(dwg, "default_slideshow") and dwg.default_slideshow is not None:
                default_slideshow_items = self.get_playlist_items(
                    dwg.default_slideshow, "slideshow"
                )
                track_slides_from_items(default_slideshow_items)
                default_items += default_slideshow_items
                if getattr(dwg, "default_slideshow_id", None):
                    slideshow_ids.add(dwg.default_slideshow_id)
            if hasattr(dwg, "default_playlist") and dwg.default_playlist is not None:
                default_playlist_items = self.get_playlist_items(
                    dwg.default_playlist, "playlist"
                )
                track_slides_from_items(default_playlist_items)
                default_items += default_playlist_items
                if getattr(dwg, "default_playlist_id", None):
                    playlist_ids.add(dwg.default_playlist_id)
            if dwg.default_wayfinding_system is not None:
                default_items += self.get_playlist_items(
                    dwg.default_wayfinding_system, "wayfinding"
                )
                wayfinding_system_ids.add(dwg.default_wayfinding_system_id)
            if not default_items:
                return Response({"detail": "No default content found."}, status=404)
            else:
                payload = {"items": default_items}
                payload.update(metadata_payload())
                return Response(payload, status=200)


class BranchActiveContentAPIView(APIView):
    """Return all currently active content for a branch (aggregated across groups), paginated.

    Query params:
      - branch_id (required)
      - page (optional, default=1)
      - page_size (optional, default=10)
    Authentication: Accepts X-API-KEY header (branch-bound) or normal user auth.
    """

    permission_classes = []  # we handle auth internally

    # Whether the response carries each slideshow's slides. The dashboard's
    # "now playing" column renders `item.slideshow.name` and nothing else, so it
    # asks for `?include_slideshow_data=false` and every deck — a group's
    # default content, everything scheduled on it, and every slideshow of every
    # playlist involved — stays out of both the queries and the payload. Screens
    # do not read this endpoint (they have
    # /api/display-website/get-active-content), but external branch-level API
    # consumers might, so the full payload stays the default.
    include_slideshow_data = True

    def serializer_context(self):
        return (
            PUBLISHED_SLIDESHOW_CONTEXT
            if self.include_slideshow_data
            else PUBLISHED_OVERVIEW_CONTEXT
        )

    def content_relations(
        self, queryset, slideshow_field="slideshow", playlist_field="playlist"
    ):
        """Join a row's slideshow/playlist and everything serialized off them.

        Every slideshow here is serialized as its published snapshot, so that
        row is joined too rather than fetched per slideshow. A playlist expands
        into its items, each nesting a whole slideshow: without the prefetch
        those arrive one query — and one deck — at a time, which is also what
        would defeat the deferral.

        The category and tags come with the organisation each of their
        serializers nests. Joining only as far as the category and the tag
        leaves a query per slideshow behind for the level below, which is the
        cost this method exists to remove.

        Relation names differ by model, as in prefetch_content_relations():
        scheduled rows call them slideshow/playlist, display groups call them
        default_slideshow/default_playlist.
        """
        playlist_items = SlideshowPlaylistItem.objects.select_related(
            "slideshow__category__organisation", "slideshow__published_version"
        ).prefetch_related("slideshow__tags__organisation")

        # Both forks of this endpoint are published_only, so no payload it can
        # produce carries a working copy's slides. That column comes out of
        # every query here unconditionally — it was being read for a group's
        # default content, for everything scheduled on it, and once per item of
        # every playlist involved.
        playlist_items = playlist_items.defer("slideshow__slideshow_data")
        queryset = queryset.defer(f"{slideshow_field}__slideshow_data")

        # The snapshot's deck is the one the full payload actually serves, so
        # it only goes when the caller asked for no slides at all.
        if not self.include_slideshow_data:
            playlist_items = playlist_items.defer(
                "slideshow__published_version__slideshow_data",
            )
            queryset = queryset.defer(
                f"{slideshow_field}__published_version__slideshow_data",
            )

        return queryset.select_related(
            f"{slideshow_field}__category__organisation",
            f"{slideshow_field}__published_version",
            playlist_field,
        ).prefetch_related(
            f"{slideshow_field}__tags__organisation",
            Prefetch(f"{playlist_field}__items", queryset=playlist_items),
        )

    def get_playlist_items(self, content, content_type):
        context = self.serializer_context()
        if content_type == "slideshow":
            return [
                {
                    "id": content.id,
                    "position": 0,
                    "slideshow_playlist": 1,
                    "slideshow": SlideshowSerializer(content, context=context).data,
                }
            ]
        elif content_type == "playlist":
            return SlideshowPlaylistSerializer(content, context=context).data.get(
                "items", []
            )
        elif content_type == "wayfinding":
            return [
                {
                    "id": content.id,
                    "position": 0,
                    "wayfinding_system": {"id": content.id, "name": content.name},
                }
            ]
        return []

    def get(self, request):
        branch, error = get_branch_and_authenticate(request, "branch_id")
        if error:
            return error

        self.include_slideshow_data = query_flag(
            request.query_params, "include_slideshow_data", True
        )

        tz_now = timezone.now()

        items = []
        grouped = []  # new: list of { display_website_group: name, items: [...] }

        groups = self.content_relations(
            DisplayWebsiteGroup.objects.filter(branch=branch),
            "default_slideshow",
            "default_playlist",
        ).select_related("default_wayfinding_system")
        for dwg in groups:
            scheduled_qs = self.content_relations(
                ScheduledContent.objects.filter(
                    display_website_group=dwg,
                    start_time__lte=tz_now,
                    end_time__gte=tz_now,
                )
            ).order_by("start_time")
            # Recurring content is evaluated per-entry against the current moment
            # in each entry's own saved timezone.
            recurring_qs = sorted(
                filter_active_recurring(
                    self.content_relations(
                        RecurringScheduledContent.objects.filter(
                            display_website_group=dwg
                        )
                    ),
                    tz_now,
                ),
                key=lambda r: r.start_time,
            )

            scheduled_items = []
            combine_with_default = False

            for sc in scheduled_qs:
                if sc.slideshow is not None:
                    scheduled_items += self.get_playlist_items(
                        sc.slideshow, "slideshow"
                    )
                elif sc.playlist is not None:
                    scheduled_items += self.get_playlist_items(sc.playlist, "playlist")
                if sc.combine_with_default:
                    combine_with_default = True

            for rsc in recurring_qs:
                if rsc.slideshow is not None:
                    scheduled_items += self.get_playlist_items(
                        rsc.slideshow, "slideshow"
                    )
                elif rsc.playlist is not None:
                    scheduled_items += self.get_playlist_items(rsc.playlist, "playlist")
                if rsc.combine_with_default:
                    combine_with_default = True

            if scheduled_items:
                if combine_with_default:
                    default_items = []
                    if (
                        hasattr(dwg, "default_slideshow")
                        and dwg.default_slideshow is not None
                    ):
                        default_items += self.get_playlist_items(
                            dwg.default_slideshow, "slideshow"
                        )
                    if (
                        hasattr(dwg, "default_playlist")
                        and dwg.default_playlist is not None
                    ):
                        default_items += self.get_playlist_items(
                            dwg.default_playlist, "playlist"
                        )
                    merged = scheduled_items + default_items
                else:
                    merged = scheduled_items

                for _it in merged:
                    try:
                        _it["display_website_group"] = dwg.name
                    except Exception:
                        pass

                grouped.append({"display_website_group": dwg.name, "items": merged})
                items += merged
            else:
                default_items = []
                if (
                    hasattr(dwg, "default_slideshow")
                    and dwg.default_slideshow is not None
                ):
                    default_items += self.get_playlist_items(
                        dwg.default_slideshow, "slideshow"
                    )
                if (
                    hasattr(dwg, "default_playlist")
                    and dwg.default_playlist is not None
                ):
                    default_items += self.get_playlist_items(
                        dwg.default_playlist, "playlist"
                    )
                if dwg.default_wayfinding_system is not None:
                    default_items += self.get_playlist_items(
                        dwg.default_wayfinding_system, "wayfinding"
                    )

                for _it in default_items:
                    try:
                        _it["display_website_group"] = dwg.name
                    except Exception:
                        pass

                grouped.append(
                    {"display_website_group": dwg.name, "items": default_items}
                )
                items += default_items

        # Pagination
        try:
            page = int(request.query_params.get("page", 1))
        except ValueError:
            page = 1
        try:
            page_size = int(request.query_params.get("page_size", 10))
        except ValueError:
            page_size = 10

        paginator = Paginator(items, page_size)
        page_obj = paginator.get_page(page)

        data = {
            "count": paginator.count,
            "num_pages": paginator.num_pages,
            "current_page": page_obj.number,
            "items_per_page": paginator.per_page,
            "next": page_obj.next_page_number() if page_obj.has_next() else None,
            "previous": (
                page_obj.previous_page_number() if page_obj.has_previous() else None
            ),
            "results": page_obj.object_list,
            "grouped": grouped,
        }

        return Response(data)


class BranchUpcomingContentAPIView(APIView):
    """Return the next upcoming scheduled and recurring content for a branch (limit 10).

    Query params:
      - branch_id (required)
    Authentication: Accepts X-API-KEY header (branch-bound) or normal user auth.
    """

    permission_classes = []

    def get_next_recurring_instance(self, rsc, now_dt):
        """Compute the next occurrence datetime for a RecurringScheduledContent after now_dt.
        Returns (start_datetime, end_datetime) or (None, None) if none within active range.

        Occurrence wall-clock times are interpreted in the recurring entry's own
        saved timezone, and "today" is determined in that timezone.
        """
        try:
            local_today = now_dt.astimezone(ZoneInfo(rsc.timezone)).date()
        except Exception:
            local_today = timezone.localtime(now_dt).date()

        start_date = max(local_today, rsc.active_from)
        days_ahead = (rsc.weekday - start_date.weekday() + 7) % 7
        candidate = start_date + timedelta(days=days_ahead)

        candidate_start_dt = localize_wallclock(
            datetime.combine(candidate, rsc.start_time), rsc.timezone
        )
        if candidate_start_dt <= now_dt:
            candidate = candidate + timedelta(days=7)
            candidate_start_dt = localize_wallclock(
                datetime.combine(candidate, rsc.start_time), rsc.timezone
            )

        # Check active_until
        if rsc.active_until and candidate > rsc.active_until:
            return (None, None)

        candidate_end_dt = localize_wallclock(
            datetime.combine(candidate, rsc.end_time), rsc.timezone
        )
        return (candidate_start_dt, candidate_end_dt)

    def get(self, request):
        branch, error = get_branch_and_authenticate(request, "branch_id")
        if error:
            return error

        now_dt = timezone.now()

        # Upcoming scheduled content (start_time >= now)
        # Each entry below reads the group's, slideshow's and playlist's name,
        # so all three are joined: a query per row per relation would otherwise
        # pull a whole slide deck along for every scheduled row in the branch,
        # only to keep the ten soonest.
        scheduled_qs = prefetch_content_relations(
            ScheduledContent.objects.filter(
                display_website_group__branch=branch, start_time__gte=now_dt
            ).select_related("display_website_group"),
            "slideshow",
            "playlist",
        ).order_by("start_time")

        upcoming = []

        for sc in scheduled_qs:
            entry = {
                "type": "scheduled",
                "id": sc.id,
                "group": (
                    sc.display_website_group.name if sc.display_website_group else None
                ),
                "start_time": sc.start_time.isoformat(),
                "end_time": sc.end_time.isoformat() if sc.end_time else None,
            }
            if sc.slideshow:
                entry["content"] = {
                    "type": "slideshow",
                    "id": sc.slideshow.id,
                    "name": sc.slideshow.name,
                }
            elif sc.playlist:
                entry["content"] = {
                    "type": "playlist",
                    "id": sc.playlist.id,
                    "name": sc.playlist.name,
                }
            upcoming.append(entry)

        # Recurring scheduled content: compute next instance for each recurring entry.
        # The date bounds are loosened by a day so entries near a timezone/midnight
        # boundary are not dropped; get_next_recurring_instance applies the precise,
        # per-entry-timezone check.
        recurring_qs = prefetch_content_relations(
            RecurringScheduledContent.objects.filter(
                display_website_group__branch=branch,
                active_from__lte=now_dt.date() + timedelta(days=1),
            )
            .filter(
                Q(active_until__isnull=True)
                | Q(active_until__gte=now_dt.date() - timedelta(days=1))
            )
            .select_related("display_website_group"),
            "slideshow",
            "playlist",
        )

        for rsc in recurring_qs:
            start_dt, end_dt = self.get_next_recurring_instance(rsc, now_dt)
            if start_dt is None:
                continue
            entry = {
                "type": "recurring",
                "id": rsc.id,
                "group": (
                    rsc.display_website_group.name
                    if rsc.display_website_group
                    else None
                ),
                "start_time": start_dt.isoformat(),
                "end_time": end_dt.isoformat() if end_dt else None,
            }
            if rsc.slideshow:
                entry["content"] = {
                    "type": "slideshow",
                    "id": rsc.slideshow.id,
                    "name": rsc.slideshow.name,
                }
            elif rsc.playlist:
                entry["content"] = {
                    "type": "playlist",
                    "id": rsc.playlist.id,
                    "name": rsc.playlist.name,
                }
            upcoming.append(entry)

        # Sort all upcoming entries by start_time and limit to 10
        def parse_dt(v):
            try:
                dt = datetime.fromisoformat(v)
                # make aware if naive
                if timezone.is_naive(dt):
                    dt = timezone.make_aware(dt, timezone.get_current_timezone())
                return dt
            except Exception:
                return datetime.max

        upcoming_sorted = sorted(upcoming, key=lambda x: parse_dt(x.get("start_time")))[
            :10
        ]

        return Response({"results": upcoming_sorted}, status=200)

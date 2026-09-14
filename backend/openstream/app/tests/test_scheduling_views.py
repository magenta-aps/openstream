import json
from datetime import time, timedelta

from django.contrib.auth.models import User
from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from rest_framework.test import APITestCase

from app.models import (
    Branch,
    Category,
    DisplayWebsite,
    DisplayWebsiteGroup,
    EmergencySlideshow,
    Organisation,
    OrganisationMembership,
    RecurringScheduledContent,
    ScheduledContent,
    Slideshow,
    SlideshowPlaylist,
    SlideshowPlaylistItem,
    SlideshowVersion,
    SubOrganisation,
    Tag,
    TaxonomyDomain,
)
from app.tests.helpers import working_copy_deck_reads


class SchedulingCrossTenantTests(APITestCase):
    """
    Regression tests for a tenant-isolation gap shared by the scheduling,
    emergency and display-group serializers.

    ScheduledContentSerializer / RecurringScheduledContentSerializer /
    EmergencySlideshowSerializer / DisplayWebsiteGroupSerializer expose
    `slideshow_id` / `playlist_id` / `default_slideshow_id` /
    `default_playlist_id` whose querysets are `Slideshow.objects.all()` /
    `SlideshowPlaylist.objects.all()` -- not scoped to the organisation being
    written to. The views only ever check access to the *container* (the
    display website group's branch, via user_can_access_branch /
    can_access_emergency_groups), never that the referenced slideshow belongs
    to the same tenant.

    So an org_admin of Org A can point their own group at Org B's slideshow by
    pk, linking another tenant's content onto your screens.

    These responses nest SlideshowOverviewSerializer, which carries no slide
    content, so a rejected write can no longer echo the foreign deck back. The
    leak assertions below stay as regression cover: they would catch a nested
    serializer growing `slideshow_data` again as much as they catch the write
    itself being let through.

    This is the same class of hole already closed for SlideTemplate
    (see SlideTemplateCrossTenantTests / _invalid_template_taxonomy_scope).
    The last two tests are controls: referencing the caller's OWN slideshow
    must keep working, so the fix belongs in a tenant-scope check, not in a
    blanket rejection.
    """

    def setUp(self):
        # Org A: the attacker's own tenant, with a display group to schedule on.
        self.org_a = Organisation.objects.create(name="Org A")
        self.suborg_a = SubOrganisation.objects.create(
            name="Suborg A1", organisation=self.org_a
        )
        self.branch_a = Branch.objects.create(
            name="Branch A1", suborganisation=self.suborg_a
        )
        self.own_slideshow = Slideshow.objects.create(
            name="Org A slideshow",
            branch=self.branch_a,
            slideshow_data={"slides": [{"id": "a-public"}]},
        )
        self.group_a = DisplayWebsiteGroup.objects.create(
            name="Group A1",
            branch=self.branch_a,
            default_slideshow=self.own_slideshow,
        )

        # Org B: an unrelated tenant with a private slideshow. org_a_admin holds
        # no membership here at all.
        self.org_b = Organisation.objects.create(name="Org B")
        self.suborg_b = SubOrganisation.objects.create(
            name="Suborg B1", organisation=self.org_b
        )
        self.branch_b = Branch.objects.create(
            name="Branch B1", suborganisation=self.suborg_b
        )
        self.secret_marker = "org-b-confidential-slide"
        self.foreign_slideshow = Slideshow.objects.create(
            name="Org B secret slideshow",
            branch=self.branch_b,
            slideshow_data={"slides": [{"id": self.secret_marker}]},
        )

        self.org_a_admin = User.objects.create_user(
            username="org_a_admin", password="testpass123"
        )
        OrganisationMembership.objects.create(
            user=self.org_a_admin, organisation=self.org_a, role="org_admin"
        )

        self.client.force_authenticate(user=self.org_a_admin)

    @staticmethod
    def _leaks_secret(payload, marker):
        """True if the serialized response echoes the foreign slide content."""
        import json

        return marker in json.dumps(payload)

    # -- ScheduledContent --------------------------------------------------

    def test_scheduled_content_rejects_another_orgs_slideshow(self):
        start = timezone.now() + timedelta(hours=1)
        end = start + timedelta(hours=2)

        response = self.client.post(
            "/api/scheduled-contents/",
            {
                "display_website_group": self.group_a.id,
                "slideshow_id": self.foreign_slideshow.id,
                "start_time": start.isoformat(),
                "end_time": end.isoformat(),
                "combine_with_default": True,
            },
            format="json",
        )

        self.assertEqual(response.status_code, 400, response.data)
        self.assertFalse(
            ScheduledContent.objects.filter(slideshow=self.foreign_slideshow).exists(),
            "org_a_admin scheduled Org B's slideshow onto their own group.",
        )
        self.assertFalse(
            self._leaks_secret(response.data, self.secret_marker),
            "the response disclosed Org B's slide content.",
        )

    def test_recurring_scheduled_content_rejects_another_orgs_slideshow(self):
        today = timezone.now().date()

        response = self.client.post(
            "/api/recurring-scheduled-contents/",
            {
                "display_website_group": self.group_a.id,
                "slideshow_id": self.foreign_slideshow.id,
                "weekday": 0,
                "start_time": "09:00:00",
                "end_time": "10:00:00",
                "active_from": today.isoformat(),
                "combine_with_default": True,
            },
            format="json",
        )

        self.assertEqual(response.status_code, 400, response.data)
        self.assertFalse(
            RecurringScheduledContent.objects.filter(
                slideshow=self.foreign_slideshow
            ).exists(),
            "org_a_admin created recurring content from Org B's slideshow.",
        )
        self.assertFalse(
            self._leaks_secret(response.data, self.secret_marker),
            "the response disclosed Org B's slide content.",
        )

    # -- EmergencySlideshow ------------------------------------------------

    def test_emergency_slideshow_rejects_another_orgs_slideshow(self):
        response = self.client.post(
            "/api/emergency-slideshows/",
            {
                "slideshow_id": self.foreign_slideshow.id,
                "display_website_group_ids": [self.group_a.id],
            },
            format="json",
        )

        self.assertEqual(response.status_code, 400, response.data)
        self.assertFalse(
            EmergencySlideshow.objects.filter(
                slideshow=self.foreign_slideshow
            ).exists(),
            "org_a_admin created an emergency slideshow from Org B's slideshow.",
        )
        self.assertFalse(
            self._leaks_secret(response.data, self.secret_marker),
            "the response disclosed Org B's slide content.",
        )

    # -- DisplayWebsiteGroup default content -------------------------------

    def test_group_default_rejects_another_orgs_slideshow_on_create(self):
        response = self.client.post(
            f"/api/display-website-groups/?branch_id={self.branch_a.id}",
            {
                "name": "Injected group",
                "default_slideshow_id": self.foreign_slideshow.id,
            },
            format="json",
        )

        self.assertEqual(response.status_code, 400, response.data)
        self.assertFalse(
            DisplayWebsiteGroup.objects.filter(
                default_slideshow=self.foreign_slideshow
            ).exists(),
            "org_a_admin set Org B's slideshow as a group's default content.",
        )
        self.assertFalse(
            self._leaks_secret(response.data, self.secret_marker),
            "the response disclosed Org B's slide content.",
        )

    def test_group_default_rejects_another_orgs_slideshow_on_patch(self):
        response = self.client.patch(
            f"/api/display-website-groups/{self.group_a.id}/"
            f"?branch_id={self.branch_a.id}",
            {"default_slideshow_id": self.foreign_slideshow.id},
            format="json",
        )

        self.assertEqual(response.status_code, 400, response.data)
        self.group_a.refresh_from_db()
        self.assertEqual(
            self.group_a.default_slideshow_id,
            self.own_slideshow.id,
            "org_a_admin re-pointed their group at Org B's slideshow via PATCH.",
        )

    # -- Controls: own-tenant content must still work ----------------------

    def test_scheduled_content_accepts_own_slideshow(self):
        start = timezone.now() + timedelta(hours=1)
        end = start + timedelta(hours=2)

        response = self.client.post(
            "/api/scheduled-contents/",
            {
                "display_website_group": self.group_a.id,
                "slideshow_id": self.own_slideshow.id,
                "start_time": start.isoformat(),
                "end_time": end.isoformat(),
                "combine_with_default": True,
            },
            format="json",
        )

        self.assertEqual(response.status_code, 201, response.data)
        self.assertTrue(
            ScheduledContent.objects.filter(
                display_website_group=self.group_a, slideshow=self.own_slideshow
            ).exists()
        )

    def test_emergency_slideshow_accepts_own_slideshow(self):
        response = self.client.post(
            "/api/emergency-slideshows/",
            {
                "slideshow_id": self.own_slideshow.id,
                "display_website_group_ids": [self.group_a.id],
            },
            format="json",
        )

        self.assertEqual(response.status_code, 201, response.data)
        self.assertTrue(
            EmergencySlideshow.objects.filter(slideshow=self.own_slideshow).exists()
        )


class DisplayWebsiteGroupCrossTenantTests(APITestCase):
    """
    Regression tests for the screen -> display-group edge of the same
    tenant-isolation gap SchedulingCrossTenantTests covers.

    `DisplayWebsiteSerializer` is `fields = "__all__"` with only `branch`
    read-only, so `display_website_group` is writable against an unscoped
    queryset, and nothing checks that the group belongs to the same tenant as
    the screen: `DisplayWebsite.clean()` validates only the aspect ratio (both
    sides default to "16:9", so it always passes) and the uid uniqueness, while
    `DisplayWebsiteAPIView` scopes only the screen itself, by `branch=branch`.

    The consequence is a cross-tenant read. `GetActiveContentAPIView`
    authorises on `dw.branch` -- the caller's own branch -- and then serves
    whatever `dw.display_website_group` points at, with `slideshow_data` in the
    payload via PUBLISHED_SLIDESHOW_CONTEXT. So an org_admin of Org A repoints
    their own screen at Org B's group and reads Org B's published slide content
    back through an endpoint that never re-checks the group's owner.

    The container-side guards added for this class of hole
    (`_reject_cross_org_content`, `_default_content_cross_org_error`) both
    compare `branch_organisation_id` of content against container; this edge has
    no equivalent, on either create or update. The last two tests are controls:
    assigning a group in the screen's own branch must keep working, so the fix
    belongs in a tenant-scope check rather than in making the field read-only.
    """

    def setUp(self):
        # Org A: the attacker's own tenant, with a screen and a group of its own.
        self.org_a = Organisation.objects.create(name="Org A")
        self.suborg_a = SubOrganisation.objects.create(
            name="Suborg A1", organisation=self.org_a
        )
        self.branch_a = Branch.objects.create(
            name="Branch A1", suborganisation=self.suborg_a
        )
        self.own_slideshow = Slideshow.objects.create(
            name="Org A slideshow",
            branch=self.branch_a,
            slideshow_data={"slides": [{"id": "a-public"}]},
        )
        self.own_group = DisplayWebsiteGroup.objects.create(
            name="Group A1",
            branch=self.branch_a,
            default_slideshow=self.own_slideshow,
        )
        self.own_screen = DisplayWebsite.objects.create(
            name="SCR-A1", branch=self.branch_a
        )

        # Org B: an unrelated tenant whose group shows a *published* slideshow,
        # which is what a screen renders and therefore what leaks.
        self.org_b = Organisation.objects.create(name="Org B")
        self.suborg_b = SubOrganisation.objects.create(
            name="Suborg B1", organisation=self.org_b
        )
        self.branch_b = Branch.objects.create(
            name="Branch B1", suborganisation=self.suborg_b
        )
        self.secret_marker = "org-b-confidential-slide"
        self.foreign_slideshow = Slideshow.objects.create(
            name="Org B secret slideshow",
            branch=self.branch_b,
            slideshow_data={"slides": [{"id": self.secret_marker}]},
        )
        version = SlideshowVersion.objects.create(
            slideshow=self.foreign_slideshow,
            name=self.foreign_slideshow.name,
            slideshow_data=self.foreign_slideshow.slideshow_data,
        )
        self.foreign_slideshow.published_version = version
        self.foreign_slideshow.save(update_fields=["published_version"])
        self.foreign_group = DisplayWebsiteGroup.objects.create(
            name="Group B1",
            branch=self.branch_b,
            default_slideshow=self.foreign_slideshow,
        )

        self.org_a_admin = User.objects.create_user(
            username="org_a_admin", password="testpass123"
        )
        OrganisationMembership.objects.create(
            user=self.org_a_admin, organisation=self.org_a, role="org_admin"
        )

        self.client.force_authenticate(user=self.org_a_admin)

    def _patch_screen(self, screen, group_id):
        return self.client.patch(
            f"/api/display-websites/{screen.id}/?branch_id={self.branch_a.id}",
            {"display_website_group": group_id},
            format="json",
        )

    def test_patch_rejects_another_orgs_display_group(self):
        response = self._patch_screen(self.own_screen, self.foreign_group.id)

        self.assertEqual(response.status_code, 400, response.data)
        self.own_screen.refresh_from_db()
        self.assertIsNone(
            self.own_screen.display_website_group_id,
            "org_a_admin moved their own screen into Org B's display group.",
        )

    def test_create_rejects_another_orgs_display_group(self):
        """The create path needs the same check, not just the update path."""
        response = self.client.post(
            f"/api/display-websites/?branch_id={self.branch_a.id}",
            {
                "name": "SCR-A2",
                "display_website_group": self.foreign_group.id,
            },
            format="json",
        )

        self.assertEqual(response.status_code, 400, response.data)
        self.assertFalse(
            DisplayWebsite.objects.filter(
                display_website_group=self.foreign_group,
                branch=self.branch_a,
            ).exists(),
            "org_a_admin created a screen already inside Org B's display group.",
        )

    def test_active_content_does_not_disclose_another_orgs_slides(self):
        """The end of the chain: the payload the hijacked screen would serve.

        `GetActiveContentAPIView` re-checks only `dw.branch`, so if the repoint
        above succeeds this endpoint hands Org B's published `slideshow_data` to
        a caller with no membership in Org B at all.
        """
        self._patch_screen(self.own_screen, self.foreign_group.id)

        response = self.client.get(
            f"/api/display-website/get-active-content?id={self.own_screen.id}"
        )

        self.assertNotIn(
            self.secret_marker,
            json.dumps(getattr(response, "data", None), default=str),
            "get-active-content disclosed Org B's published slide content to "
            "an Org A admin.",
        )

    def test_patch_accepts_a_group_in_the_screens_own_branch(self):
        """Control: the ordinary assign-screen-to-group flow must keep working."""
        response = self._patch_screen(self.own_screen, self.own_group.id)

        self.assertEqual(response.status_code, 200, response.data)
        self.own_screen.refresh_from_db()
        self.assertEqual(self.own_screen.display_website_group_id, self.own_group.id)

    def test_create_accepts_a_group_in_the_screens_own_branch(self):
        """The other half of the control: creating a grouped screen still works."""
        response = self.client.post(
            f"/api/display-websites/?branch_id={self.branch_a.id}",
            {"name": "SCR-A3", "display_website_group": self.own_group.id},
            format="json",
        )

        self.assertEqual(response.status_code, 201, response.data)
        self.assertTrue(
            DisplayWebsite.objects.filter(
                name="SCR-A3",
                branch=self.branch_a,
                display_website_group=self.own_group,
            ).exists()
        )


class EmergencyAndDashboardOverviewTests(APITestCase):
    """Two read paths that answer with names, and must not pay for slides.

    The emergency list nests every display group an emergency covers, and each
    group its default slideshow or playlist -- so it walked a relation tree per
    row, and the emergency page refetches it on every live update. The
    dashboard's "now playing" column renders `item.slideshow.name` only, but
    /api/branch/get-active-content/ answers screens as well, so it keeps the
    full payload by default and the dashboard opts out.
    """

    def setUp(self):
        self.org = Organisation.objects.create(name="Org A")
        self.suborg = SubOrganisation.objects.create(
            name="Suborg A1", organisation=self.org
        )
        self.branch = Branch.objects.create(
            name="Branch A1", suborganisation=self.suborg
        )

        self.published_marker = "published-snapshot-slide"
        self.slideshow = self._slideshow("Evacuate", is_emergency=True)
        version = SlideshowVersion.objects.create(
            slideshow=self.slideshow,
            name=self.slideshow.name,
            slideshow_data={"slides": [{"id": self.published_marker}]},
        )
        self.slideshow.published_version = version
        self.slideshow.save()

        self.admin = User.objects.create_user(
            username="org_admin_a", password="testpass123"
        )
        OrganisationMembership.objects.create(
            user=self.admin, organisation=self.org, role="org_admin"
        )
        self.client.force_authenticate(user=self.admin)

    def _slideshow(self, name, is_emergency=False):
        """A slideshow carrying a category and a tag, like real content does.

        get-active-content serializes these with the full SlideshowSerializer,
        which nests the category and the tag list -- and each of those nests an
        organisation. A slideshow with neither walks none of that, so the query
        counts below would hold no matter how few relations the view joined.
        Each row gets its own category and tag, so nothing is shared between
        rows and no per-row query can hide behind Django's instance cache.
        """
        category = Category.objects.create(
            name=f"Category for {name}",
            organisation=self.org,
            domain=TaxonomyDomain.SLIDESHOW,
        )
        tag = Tag.objects.create(
            name=f"Tag for {name}",
            organisation=self.org,
            domain=TaxonomyDomain.SLIDESHOW,
        )
        slideshow = Slideshow.objects.create(
            name=name,
            branch=self.branch,
            category=category,
            is_emergency_slideshow=is_emergency,
            slideshow_data={"slides": [{"id": "live-working-copy-slide"}]},
        )
        slideshow.tags.add(tag)
        return slideshow

    def _group(self, name):
        return DisplayWebsiteGroup.objects.create(
            name=name, branch=self.branch, default_slideshow=self.slideshow
        )

    def _emergency(self, groups):
        emergency = EmergencySlideshow.objects.create(
            slideshow=self.slideshow, is_active=False
        )
        emergency.display_website_groups.set(groups)
        return emergency

    def test_emergency_list_does_not_grow_a_query_per_emergency(self):
        """Adding emergencies must not add queries.

        The list is O(groups) by design -- user_can_access_branch() is asked
        about every group named in `?ids=`, one membership check each -- so the
        group set is held fixed here and only the number of emergencies over it
        varies. That is the part the serializer walks: each emergency nests its
        slideshow and every group it covers, each group its default content.
        """
        groups = [self._group("Group 1"), self._group("Group 2")]
        ids = ",".join(str(g.id) for g in groups)
        url = f"/api/emergency-slideshows/?ids={ids}"

        self._emergency(groups)
        with CaptureQueriesContext(connection) as one:
            response = self.client.get(url)
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(len(response.data), 1)

        self._emergency(groups)
        self._emergency(groups[:1])
        with CaptureQueriesContext(connection) as three:
            response = self.client.get(url)

        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(len(response.data), 3)
        self.assertEqual(
            len(three.captured_queries),
            len(one.captured_queries),
            "the emergency list gained queries as emergencies were added -- the "
            "nested group/default-content tree is not being prefetched.",
        )
        self.assertNotIn(self.published_marker, json.dumps(response.data))
        self.assertNotIn("live-working-copy-slide", json.dumps(response.data))

    def test_branch_active_content_serves_slides_by_default(self):
        self._group("Group 1")

        response = self.client.get(
            f"/api/branch/get-active-content/?branch_id={self.branch.id}"
        )

        self.assertEqual(response.status_code, 200, response.data)
        item = response.data["results"][0]
        self.assertEqual(item["slideshow"]["name"], self.slideshow.name)
        self.assertEqual(
            [s["id"] for s in item["slideshow"]["slideshow_data"]["slides"]],
            [self.published_marker],
            "the default payload still has to render: a screen-side consumer "
            "reads the published slides from here.",
        )

    def test_branch_active_content_reads_only_the_deck_it_emits(self):
        """Serving slides here means serving the published ones, only.

        This endpoint is `published_only` on both of its forks, so the working
        copy's deck is never emitted even in the full payload above -- and
        every group's default content, everything scheduled on it and every
        slideshow of every playlist involved would otherwise read one.
        """
        playlist = SlideshowPlaylist.objects.create(
            name="Foyer playlist", branch=self.branch
        )
        SlideshowPlaylistItem.objects.create(
            slideshow_playlist=playlist, slideshow=self.slideshow, position=1
        )
        self._group("Group 1")
        DisplayWebsiteGroup.objects.create(
            name="Group with playlist", branch=self.branch, default_playlist=playlist
        )

        with CaptureQueriesContext(connection) as captured:
            response = self.client.get(
                f"/api/branch/get-active-content/?branch_id={self.branch.id}"
            )

        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(
            [
                s["id"]
                for s in response.data["results"][0]["slideshow"]["slideshow_data"][
                    "slides"
                ]
            ],
            [self.published_marker],
        )
        self.assertFalse(
            working_copy_deck_reads(captured),
            "a working-copy deck was read for a payload built entirely from "
            "published snapshots.",
        )

    def test_branch_active_content_omits_playlist_slides_without_reloading_them(self):
        """A playlist's items are the deep end of this payload.

        Each item nests a whole slideshow, so this is both where the decks were
        heaviest and where a deferred column can quietly reload one row at a
        time -- which would leave the payload small while the database work
        stayed exactly as it was.
        """
        playlist = SlideshowPlaylist.objects.create(
            name="Foyer playlist", branch=self.branch
        )
        SlideshowPlaylistItem.objects.create(
            slideshow_playlist=playlist, slideshow=self.slideshow, position=1
        )
        DisplayWebsiteGroup.objects.create(
            name="Group with playlist", branch=self.branch, default_playlist=playlist
        )

        with CaptureQueriesContext(connection) as captured:
            response = self.client.get(
                f"/api/branch/get-active-content/?branch_id={self.branch.id}"
                f"&include_slideshow_data=false"
            )

        self.assertEqual(response.status_code, 200, response.data)
        item = response.data["results"][0]
        self.assertEqual(item["slideshow"]["name"], self.slideshow.name)
        self.assertNotIn("slideshow_data", item["slideshow"])
        self.assertNotIn(self.published_marker, json.dumps(response.data))
        self.assertFalse(
            [
                q["sql"]
                for q in captured.captured_queries
                if "slideshow_data" in q["sql"]
            ],
            "a deck column was still read off the database for a payload that "
            "does not carry it.",
        )

    def test_branch_active_content_does_not_grow_a_query_per_playlist_item(self):
        """Adding slideshows to the playlist must not add queries.

        This is the endpoint's deepest relation: a group's default playlist,
        each of its items, and the whole slideshow each item nests -- category,
        tags, published snapshot, and the organisation hanging off the category
        and off every tag. Every one of those is a place a missing join turns
        into a query per item, and the slideshows here carry the taxonomy for
        exactly that reason (see _slideshow).
        """
        playlist = SlideshowPlaylist.objects.create(
            name="Foyer playlist", branch=self.branch
        )
        DisplayWebsiteGroup.objects.create(
            name="Group with playlist", branch=self.branch, default_playlist=playlist
        )
        url = (
            f"/api/branch/get-active-content/?branch_id={self.branch.id}"
            f"&include_slideshow_data=false&page_size=100"
        )

        def add_items(count, start):
            for position in range(start, start + count):
                SlideshowPlaylistItem.objects.create(
                    slideshow_playlist=playlist,
                    slideshow=self._slideshow(f"Playlist slideshow {position}"),
                    position=position,
                )

        add_items(1, start=1)
        with CaptureQueriesContext(connection) as one_item:
            response = self.client.get(url)
        self.assertEqual(response.status_code, 200, response.data)

        add_items(3, start=2)
        with CaptureQueriesContext(connection) as four_items:
            response = self.client.get(url)

        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(len(response.data["results"]), 4)
        self.assertEqual(
            len(four_items.captured_queries),
            len(one_item.captured_queries),
            "the payload gained a query per playlist item -- a serializer is "
            "reaching for a relation content_relations() does not join.",
        )

    def test_upcoming_content_does_not_grow_a_query_per_entry(self):
        """The dashboard's calendar column: every entry is three names.

        The endpoint keeps only the ten soonest entries, but both querysets
        walk every future row in the branch to find them -- so an unjoined
        relation here costs a query, and a whole deck, per scheduled row that
        will not even be rendered. The group, the slideshow and the playlist
        are all read per entry, so all three have to be joined.

        Nothing else in the suite exercises this endpoint.
        """
        group = self._group("Group 1")
        playlist = SlideshowPlaylist.objects.create(
            name="Foyer playlist", branch=self.branch
        )
        url = f"/api/branch/get-upcoming-content/?branch_id={self.branch.id}"
        soon = timezone.now() + timedelta(days=1)

        def add_scheduled(count, start_offset):
            """Scheduled and recurring rows in equal number, both relations used.

            Each pair uses a fresh slideshow so no per-row query can hide
            behind Django's instance cache, and every other row points at a
            playlist instead so the playlist join is exercised too.
            """
            for index in range(start_offset, start_offset + count):
                content = (
                    {"playlist": playlist}
                    if index % 2
                    else {"slideshow": self._slideshow(f"Scheduled {index}")}
                )
                ScheduledContent.objects.create(
                    display_website_group=group,
                    start_time=soon + timedelta(hours=index),
                    end_time=soon + timedelta(hours=index + 1),
                    combine_with_default=True,
                    **content,
                )
                RecurringScheduledContent.objects.create(
                    display_website_group=group,
                    weekday=index % 7,
                    start_time=time(9, 0),
                    end_time=time(17, 0),
                    active_from=timezone.now().date(),
                    combine_with_default=True,
                    **content,
                )

        add_scheduled(1, start_offset=0)
        with CaptureQueriesContext(connection) as one_each:
            response = self.client.get(url)
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(len(response.data["results"]), 2)

        add_scheduled(3, start_offset=1)
        with CaptureQueriesContext(connection) as four_each:
            response = self.client.get(url)

        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(len(response.data["results"]), 8)
        # Names, not slides -- what the column renders.
        for entry in response.data["results"]:
            self.assertIn("name", entry["content"])
            self.assertEqual(entry["group"], group.name)
        self.assertEqual(
            len(four_each.captured_queries),
            len(one_each.captured_queries),
            "the upcoming list gained a query per entry -- the group, "
            "slideshow or playlist is not being joined.",
        )
        self.assertNotIn(self.published_marker, json.dumps(response.data))
        self.assertFalse(
            [
                q["sql"]
                for q in four_each.captured_queries
                if "slideshow_data" in q["sql"]
            ],
            "a deck column was read for a list of names.",
        )

    def test_branch_active_content_can_omit_slides(self):
        self._group("Group 1")

        response = self.client.get(
            f"/api/branch/get-active-content/?branch_id={self.branch.id}"
            f"&include_slideshow_data=false"
        )

        self.assertEqual(response.status_code, 200, response.data)
        item = response.data["results"][0]
        # The dashboard's column needs exactly this much.
        self.assertEqual(item["slideshow"]["name"], self.slideshow.name)
        self.assertNotIn("slideshow_data", item["slideshow"])
        self.assertNotIn(self.published_marker, json.dumps(response.data))

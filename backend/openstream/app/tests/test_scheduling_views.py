import json
from datetime import timedelta

from django.contrib.auth.models import User
from django.utils import timezone
from rest_framework.test import APITestCase

from app.models import (
    Branch,
    DisplayWebsite,
    DisplayWebsiteGroup,
    EmergencySlideshow,
    Organisation,
    OrganisationMembership,
    RecurringScheduledContent,
    ScheduledContent,
    Slideshow,
    SlideshowVersion,
    SubOrganisation,
)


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

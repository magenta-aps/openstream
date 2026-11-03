from datetime import date, time, timedelta

from django.utils import timezone
from rest_framework.test import APITestCase

from app.models import (
    Branch,
    DisplayWebsite,
    DisplayWebsiteGroup,
    ScheduledContent,
    Slideshow,
)
from app.tests.wayfinding_helpers import WayfindingTestMixin
from app.wayfinding import services


def wayfinding_slides(system_id):
    return {
        "slides": [
            {
                "id": 1,
                "duration": 10,
                "elements": [
                    {"id": 1, "type": "wayfinding", "wayfindingSystemId": system_id}
                ],
            }
        ]
    }


class ContentFixture(WayfindingTestMixin):
    def setUp(self):
        super().setUp()
        self.client.force_authenticate(user=self.admin)
        self.system = services.create_system(self.branch, "Mall")
        self.slideshow = Slideshow.objects.create(
            name="Info", branch=self.branch, slideshow_data={"slides": []}
        )

    def groups_url(self, pk=None):
        path = f"{pk}/" if pk else ""
        return f"/api/display-website-groups/{path}?branch_id={self.branch.id}"


class DisplayGroupAPITests(ContentFixture, APITestCase):
    def test_create_group_with_wayfinding_default(self):
        response = self.client.post(
            self.groups_url(),
            {
                "name": "Kiosks",
                "aspect_ratio": "9:16",
                "default_wayfinding_system_id": self.system.id,
            },
            format="json",
        )
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(
            response.data["default_wayfinding_system"],
            {"id": self.system.id, "name": "Mall"},
        )

    def test_switching_default_clears_the_others(self):
        group = DisplayWebsiteGroup.objects.create(
            name="Kiosks", branch=self.branch, default_slideshow=self.slideshow
        )
        response = self.client.patch(
            self.groups_url(group.id),
            {"default_wayfinding_system_id": self.system.id},
            format="json",
        )
        self.assertEqual(response.status_code, 200, response.data)
        group.refresh_from_db()
        self.assertIsNone(group.default_slideshow)
        response = self.client.patch(
            self.groups_url(group.id),
            {"default_slideshow_id": self.slideshow.id},
            format="json",
        )
        self.assertEqual(response.status_code, 200, response.data)
        group.refresh_from_db()
        self.assertIsNone(group.default_wayfinding_system)

    def test_system_from_another_branch_is_rejected(self):
        other_branch = Branch.objects.create(name="Other", suborganisation=self.suborg)
        foreign = services.create_system(other_branch, "Foreign")
        response = self.client.post(
            self.groups_url(),
            {"name": "Kiosks", "default_wayfinding_system_id": foreign.id},
            format="json",
        )
        self.assertEqual(response.status_code, 400)

    def test_switch_blocked_by_combined_schedules(self):
        group = DisplayWebsiteGroup.objects.create(
            name="Kiosks", branch=self.branch, default_slideshow=self.slideshow
        )
        start = timezone.now() + timedelta(hours=1)
        ScheduledContent.objects.create(
            display_website_group=group,
            slideshow=self.slideshow,
            start_time=start,
            end_time=start + timedelta(hours=1),
            combine_with_default=True,
        )
        response = self.client.patch(
            self.groups_url(group.id),
            {"default_wayfinding_system_id": self.system.id},
            format="json",
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("override", str(response.data))


class ScheduledContentAPITests(ContentFixture, APITestCase):
    def setUp(self):
        super().setUp()
        self.group = DisplayWebsiteGroup.objects.create(
            name="Kiosks", branch=self.branch, default_wayfinding_system=self.system
        )
        self.start = timezone.now() + timedelta(hours=1)

    def schedule(self, combine):
        return self.client.post(
            "/api/scheduled-contents/",
            {
                "display_website_group": self.group.id,
                "slideshow_id": self.slideshow.id,
                "start_time": self.start.isoformat(),
                "end_time": (self.start + timedelta(hours=1)).isoformat(),
                "combine_with_default": combine,
            },
            format="json",
        )

    def test_override_is_accepted(self):
        self.assertEqual(self.schedule(False).status_code, 201)

    def test_combine_is_rejected(self):
        response = self.schedule(True)
        self.assertEqual(response.status_code, 400)
        self.assertIn("combine_with_default", response.data)

    def test_recurring_combine_is_rejected(self):
        response = self.client.post(
            "/api/recurring-scheduled-contents/",
            {
                "display_website_group": self.group.id,
                "slideshow_id": self.slideshow.id,
                "weekday": 0,
                "start_time": time(9).isoformat(),
                "end_time": time(10).isoformat(),
                "active_from": date.today().isoformat(),
                "combine_with_default": True,
            },
            format="json",
        )
        self.assertEqual(response.status_code, 400)


class ActiveContentTests(ContentFixture, APITestCase):
    def setUp(self):
        super().setUp()
        self.group = DisplayWebsiteGroup.objects.create(
            name="Kiosks", branch=self.branch, default_wayfinding_system=self.system
        )
        self.display = DisplayWebsite.objects.create(
            name="Kiosk", branch=self.branch, display_website_group=self.group
        )
        self.client.force_authenticate(user=None)
        self.api_key = str(self.branch.api_key.key)

    def active(self):
        response = self.client.get(
            f"/api/display-website/get-active-content?id={self.display.id}",
            HTTP_X_API_KEY=self.api_key,
        )
        self.assertEqual(response.status_code, 200, response.data)
        return response.data

    def test_wayfinding_default_is_one_item(self):
        data = self.active()
        self.assertEqual(
            data["items"],
            [
                {
                    "id": self.system.id,
                    "position": 0,
                    "wayfinding_system": {"id": self.system.id, "name": "Mall"},
                }
            ],
        )
        self.assertEqual(data["wayfinding_system_ids"], [self.system.id])

    def test_scheduled_override_replaces_wayfinding(self):
        now = timezone.now()
        ScheduledContent.objects.create(
            display_website_group=self.group,
            slideshow=self.slideshow,
            start_time=now - timedelta(minutes=5),
            end_time=now + timedelta(minutes=5),
        )
        data = self.active()
        self.assertEqual(len(data["items"]), 1)
        self.assertIn("slideshow", data["items"][0])
        self.assertEqual(data["wayfinding_system_ids"], [])

    def test_systems_of_embedded_elements_are_in_the_metadata(self):
        self.slideshow.slideshow_data = wayfinding_slides(self.system.id)
        self.slideshow.save()
        self.client.force_authenticate(user=self.admin)
        response = self.client.post(
            f"/api/manage_content/{self.slideshow.id}/publish/?branch_id={self.branch.id}"
        )
        self.assertEqual(response.status_code, 201, response.data)
        self.client.force_authenticate(user=None)
        self.group.default_wayfinding_system = None
        self.group.default_slideshow = self.slideshow
        self.group.save()
        self.assertEqual(self.active()["wayfinding_system_ids"], [self.system.id])

    def test_branch_active_content_lists_wayfinding(self):
        response = self.client.get(
            f"/api/branch/get-active-content/?branch_id={self.branch.id}"
            "&include_slideshow_data=false",
            HTTP_X_API_KEY=self.api_key,
        )
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(
            response.data["results"][0]["wayfinding_system"]["name"], "Mall"
        )


class PublishDerivesSystemsTests(ContentFixture, APITestCase):
    def publish(self):
        response = self.client.post(
            f"/api/manage_content/{self.slideshow.id}/publish/?branch_id={self.branch.id}"
        )
        self.assertEqual(response.status_code, 201, response.data)

    def test_publish_adds_and_removes_systems(self):
        self.slideshow.slideshow_data = wayfinding_slides(self.system.id)
        self.slideshow.save()
        self.publish()
        self.assertEqual(list(self.slideshow.wayfinding_systems.all()), [self.system])
        self.slideshow.slideshow_data = {"slides": []}
        self.slideshow.save()
        # Editing the working copy changes nothing until published.
        self.assertEqual(list(self.slideshow.wayfinding_systems.all()), [self.system])
        self.publish()
        self.assertEqual(list(self.slideshow.wayfinding_systems.all()), [])

    def test_systems_of_other_branches_are_ignored(self):
        other_branch = Branch.objects.create(name="Other", suborganisation=self.suborg)
        foreign = services.create_system(other_branch, "Foreign")
        self.slideshow.slideshow_data = wayfinding_slides(foreign.id)
        self.slideshow.save()
        self.publish()
        self.assertEqual(list(self.slideshow.wayfinding_systems.all()), [])

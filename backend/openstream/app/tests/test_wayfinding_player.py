from datetime import date, timedelta

from django.utils import timezone
from rest_framework.test import APITestCase

from app.models import (
    Branch,
    CustomColor,
    CustomFont,
    DisplayWebsite,
    DisplayWebsiteGroup,
    ScheduledContent,
    Slideshow,
    SlideshowPlaylist,
    SlideshowPlaylistItem,
    SlideshowWayfindingSystem,
    WayfindingHoursException,
    WayfindingPOI,
    WayfindingScreen,
    WayfindingSystem,
)
from app.tests.wayfinding_helpers import WayfindingTestMixin
from app.wayfinding import services

CORRIDOR = {
    "nodes": [{"id": "a", "x": 0.1, "y": 0.5}, {"id": "b", "x": 0.9, "y": 0.5}],
    "edges": [{"id": "ab", "a": "a", "b": "b"}],
}


class PlayerFixture(WayfindingTestMixin):
    def setUp(self):
        super().setUp()
        self.system = services.create_system(self.branch, "Mall")
        self.floor = self.make_map(
            self.system, walkways=CORRIDOR, image_width=1000, image_height=500
        )
        self.display = DisplayWebsite.objects.create(name="Kiosk", branch=self.branch)
        self.screen = WayfindingScreen.objects.create(
            map=self.floor, name="Entrance", x=0.1, y=0.55, display=self.display
        )
        category = self.system.categories.first()
        self.reachable = WayfindingPOI.objects.create(
            map=self.floor, name="Shop", x=0.9, y=0.55, category=category
        )
        self.unreachable = WayfindingPOI.objects.create(
            map=self.floor, name="Island", x=0.95, y=0.98, category=category
        )
        services.recompute_routes(self.system)
        self.api_key = str(self.branch.api_key.key)

    def player_url(self, query):
        return f"/api/wayfinding-systems/{self.system.id}/player/?{query}"


class PlayerAPITests(PlayerFixture, APITestCase):
    def test_display_gets_its_point_of_view_and_reachable_places(self):
        response = self.client.get(
            self.player_url(f"display={self.display.id}"),
            HTTP_X_API_KEY=self.api_key,
        )
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["pov"]["id"], self.screen.id)
        self.assertEqual([p["id"] for p in response.data["pois"]], [self.reachable.id])
        self.assertIn(str(self.reachable.id), response.data["routes"])
        self.assertEqual(response.data["maps"][0]["image_width"], 1000)

    def test_display_without_point_of_view_lists_everything(self):
        other = DisplayWebsite.objects.create(name="Other", branch=self.branch)
        response = self.client.get(
            self.player_url(f"display={other.id}"), HTTP_X_API_KEY=self.api_key
        )
        self.assertIsNone(response.data["pov"])
        self.assertEqual(response.data["routes"], {})
        self.assertEqual(len(response.data["pois"]), 2)

    def test_api_key_of_another_branch_is_rejected(self):
        other_branch = Branch.objects.create(name="Other", suborganisation=self.suborg)
        response = self.client.get(
            self.player_url(f"display={self.display.id}"),
            HTTP_X_API_KEY=str(other_branch.api_key.key),
        )
        self.assertEqual(response.status_code, 403)

    def test_preview_by_screen_with_login(self):
        self.client.force_authenticate(user=self.admin)
        response = self.client.get(self.player_url(f"screen={self.screen.id}"))
        self.assertEqual(response.data["pov"]["name"], "Entrance")

    def test_requires_authentication(self):
        response = self.client.get(self.player_url(f"display={self.display.id}"))
        self.assertIn(response.status_code, (401, 403))

    def test_theme_resolves_colors_and_font(self):
        color = CustomColor.objects.create(
            organisation=self.org, name="Brand", hex_value="#ff0000", type="primary"
        )
        font = CustomFont.objects.create(
            organisation=self.org, name="Brand font", font_url="https://x/f.woff2"
        )
        self.system.display_settings = {
            "colors": {"primary": color.id},
            "font": font.css_family,
        }
        self.system.save()
        response = self.client.get(
            self.player_url(f"display={self.display.id}"), HTTP_X_API_KEY=self.api_key
        )
        theme = response.data["system"]["theme"]
        self.assertEqual(theme["colors"]["primary"], "#ff0000")
        self.assertIsNone(theme["colors"]["accent"])
        self.assertEqual(theme["font"]["url"], "https://x/f.woff2")

    def test_only_current_and_upcoming_exceptions(self):
        today = date.today()
        WayfindingHoursException.objects.create(
            system=self.system,
            date_from=today - timedelta(days=10),
            date_to=today - timedelta(days=5),
            applies_to_building_hours=True,
        )
        WayfindingHoursException.objects.create(
            system=self.system,
            date_from=today,
            date_to=today + timedelta(days=1),
            applies_to_building_hours=True,
            label="Inventory",
        )
        response = self.client.get(
            self.player_url(f"display={self.display.id}"), HTTP_X_API_KEY=self.api_key
        )
        self.assertEqual(
            [e["label"] for e in response.data["exceptions"]], ["Inventory"]
        )


class DisplayGroupPointOfViewTests(PlayerFixture, APITestCase):
    def setUp(self):
        super().setUp()
        self.client.force_authenticate(user=self.admin)
        self.group = DisplayWebsiteGroup.objects.create(
            name="Kiosks", branch=self.branch, default_wayfinding_system=self.system
        )
        self.display.display_website_group = self.group
        self.display.save()
        self.second_screen = WayfindingScreen.objects.create(
            map=self.floor, name="Food court", x=0.5, y=0.55
        )

    def get(self):
        response = self.client.get(
            f"/api/wayfinding/display-groups/?branch_id={self.branch.id}"
        )
        self.assertEqual(response.status_code, 200)
        return response.data

    def put(self, assignments, expect=200):
        response = self.client.put(
            f"/api/wayfinding/display-groups/{self.group.id}/?branch_id={self.branch.id}",
            {"assignments": assignments},
            format="json",
        )
        self.assertEqual(response.status_code, expect, response.data)
        return response.data

    def test_default_wayfinding_system_is_listed(self):
        data = self.get()
        group = next(g for g in data["groups"] if g["id"] == self.group.id)
        self.assertEqual(group["system_ids"], [self.system.id])
        screens = {s["name"]: s["display"] for s in data["systems"][0]["screens"]}
        self.assertEqual(screens["Entrance"], self.display.id)

    def test_systems_from_scheduled_and_playlist_slideshows(self):
        other = services.create_system(self.branch, "Garage")
        third = services.create_system(self.branch, "Campus")
        slideshow = Slideshow.objects.create(name="Info", branch=self.branch)
        SlideshowWayfindingSystem.objects.create(
            slideshow=slideshow, wayfinding_system=other
        )
        start = timezone.now() + timedelta(hours=1)
        ScheduledContent.objects.create(
            display_website_group=self.group,
            slideshow=slideshow,
            start_time=start,
            end_time=start + timedelta(hours=1),
        )
        playlist = SlideshowPlaylist.objects.create(name="P", branch=self.branch)
        listed = Slideshow.objects.create(name="Listed", branch=self.branch)
        SlideshowPlaylistItem.objects.create(
            slideshow_playlist=playlist, slideshow=listed, position=1
        )
        SlideshowWayfindingSystem.objects.create(
            slideshow=listed, wayfinding_system=third
        )
        playlist_group = DisplayWebsiteGroup.objects.create(
            name="Lobby", branch=self.branch, default_playlist=playlist
        )
        groups = {g["id"]: g["system_ids"] for g in self.get()["groups"]}
        self.assertEqual(groups[self.group.id], sorted([self.system.id, other.id]))
        self.assertEqual(groups[playlist_group.id], [third.id])

    def test_assign_moves_the_display(self):
        updated_at = self.system.updated_at
        self.put(
            [
                {
                    "display": self.display.id,
                    "system": self.system.id,
                    "screen": self.second_screen.id,
                }
            ]
        )
        self.screen.refresh_from_db()
        self.second_screen.refresh_from_db()
        self.assertIsNone(self.screen.display)
        self.assertEqual(self.second_screen.display, self.display)
        self.system.refresh_from_db()
        self.assertGreater(self.system.updated_at, updated_at)

    def test_marker_linked_to_another_display_is_taken_over(self):
        other = DisplayWebsite.objects.create(
            name="Other", branch=self.branch, display_website_group=self.group
        )
        self.put(
            [{"display": other.id, "system": self.system.id, "screen": self.screen.id}]
        )
        self.screen.refresh_from_db()
        self.assertEqual(self.screen.display, other)

    def test_clear(self):
        self.put(
            [{"display": self.display.id, "system": self.system.id, "screen": None}]
        )
        self.assertFalse(WayfindingScreen.objects.filter(display=self.display).exists())

    def test_rejects_display_outside_group_and_unused_system(self):
        stranger = DisplayWebsite.objects.create(name="Stranger", branch=self.branch)
        unused = WayfindingSystem.objects.create(branch=self.branch, name="Unused")
        self.put(
            [{"display": stranger.id, "system": self.system.id, "screen": None}],
            expect=400,
        )
        self.put(
            [{"display": self.display.id, "system": unused.id, "screen": None}],
            expect=400,
        )

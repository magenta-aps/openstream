from unittest import mock

from django.test import SimpleTestCase
from rest_framework.test import APITestCase

from app.models import WayfindingHoursException, WayfindingPOI
from app.tests.wayfinding_helpers import WayfindingTestMixin
from app.wayfinding import hours, services


class WeeklyScheduleTests(SimpleTestCase):
    def test_valid_schedule(self):
        self.assertEqual(
            hours.validate_weekly(
                {"mon": [["10:00", "14:00"], ["15:00", "20:00"]], "sat": []}
            ),
            [],
        )

    def test_crossing_midnight_is_allowed(self):
        self.assertEqual(hours.validate_weekly({"fri": [["22:00", "02:00"]]}), [])

    def test_invalid_schedules(self):
        cases = {
            "unknown day": {"funday": []},
            "bad time": {"mon": [["25:00", "26:00"]]},
            "empty interval": {"mon": [["10:00", "10:00"]]},
            "overlap": {"mon": [["10:00", "14:00"], ["13:00", "15:00"]]},
            "too many": {"mon": [["0%d:00" % h, "0%d:30" % h] for h in range(5)]},
            "not a list": {"mon": "10-14"},
        }
        for name, value in cases.items():
            with self.subTest(name):
                self.assertTrue(hours.validate_weekly(value))

    def test_normalize_fills_days_and_sorts(self):
        weekly = hours.normalize_weekly(
            {"mon": [["15:00", "20:00"], ["09:00", "12:00"]]}
        )
        self.assertEqual(weekly["mon"], [["09:00", "12:00"], ["15:00", "20:00"]])
        self.assertEqual(weekly["sun"], [])
        self.assertEqual(hours.normalize_weekly({}), {})


class ExceptionAPITests(WayfindingTestMixin, APITestCase):
    def setUp(self):
        super().setUp()
        self.client.force_authenticate(user=self.admin)
        self.system = services.create_system(self.branch, "Mall")
        floor = self.make_map(self.system)
        category = self.system.categories.first()
        self.shop = WayfindingPOI.objects.create(
            map=floor, name="Shop", x=0.5, y=0.5, category=category
        )
        self.cafe = WayfindingPOI.objects.create(
            map=floor, name="Cafe", x=0.4, y=0.5, category=category
        )
        self.updated_at = self.system.updated_at

    def url(self, pk=None):
        base = f"/api/wayfinding-systems/{self.system.id}/hours-exceptions/"
        if pk:
            base += f"{pk}/"
        return f"{base}?branch_id={self.branch.id}"

    def create(self, expect=201, **data):
        payload = {
            "date_from": "2026-12-25",
            "date_to": "2026-12-26",
            "intervals": [],
            "label": "Christmas",
            "applies_to_building_hours": True,
            "pois": [],
            **data,
        }
        response = self.client.post(self.url(), payload, format="json")
        self.assertEqual(response.status_code, expect, response.data)
        return response.data

    def test_one_exception_for_many_places(self):
        created = self.create(pois=[self.shop.id, self.cafe.id])
        self.assertEqual(sorted(created["pois"]), sorted([self.shop.id, self.cafe.id]))
        listed = self.client.get(self.url()).data
        self.assertEqual(len(listed), 1)
        self.assertTrue(listed[0]["applies_to_building_hours"])

    def test_special_hours(self):
        created = self.create(
            date_from="2026-12-24",
            date_to="2026-12-24",
            intervals=[["10:00", "14:00"]],
            label="Christmas Eve",
            translations={"en": {"label": "Christmas Eve"}},
        )
        self.assertEqual(created["intervals"], [["10:00", "14:00"]])
        self.assertEqual(created["translations"], {"en": {"label": "Christmas Eve"}})

    def test_needs_a_target(self):
        errors = self.create(expect=400, applies_to_building_hours=False)["errors"]
        self.assertTrue(any("Choose the places" in e for e in errors))

    def test_dates_in_order(self):
        self.create(expect=400, date_from="2026-12-26", date_to="2026-12-25")

    def test_direct_exceptions_cannot_overlap_on_a_place(self):
        self.create(pois=[self.shop.id], applies_to_building_hours=False)
        errors = self.create(
            expect=400,
            date_from="2026-12-26",
            date_to="2026-12-27",
            pois=[self.shop.id],
        )["errors"]
        self.assertTrue(any("Shop" in e for e in errors), errors)
        # A different place on the same dates is fine.
        self.create(pois=[self.cafe.id], applies_to_building_hours=False)

    def test_building_exceptions_may_overlap_direct_ones(self):
        self.create(pois=[self.shop.id], applies_to_building_hours=False)
        self.create(applies_to_building_hours=True, pois=[])

    def test_places_from_another_system_are_rejected(self):
        other = services.create_system(self.branch, "Other")
        foreign = WayfindingPOI.objects.create(
            map=self.make_map(other),
            name="Foreign",
            x=0.5,
            y=0.5,
            category=other.categories.first(),
        )
        self.create(expect=400, pois=[foreign.id])

    def test_update_and_delete(self):
        created = self.create(pois=[self.shop.id])
        response = self.client.put(
            self.url(created["id"]),
            {**created, "label": "Xmas", "pois": [self.cafe.id]},
            format="json",
        )
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["pois"], [self.cafe.id])
        response = self.client.delete(self.url(created["id"]))
        self.assertEqual(response.status_code, 204)
        self.assertFalse(WayfindingHoursException.objects.exists())

    def test_updating_itself_is_not_an_overlap(self):
        created = self.create(pois=[self.shop.id])
        response = self.client.put(
            self.url(created["id"]), {**created, "date_to": "2026-12-27"}, format="json"
        )
        self.assertEqual(response.status_code, 200, response.data)

    def test_exceptions_do_not_bump_the_editor_version(self):
        self.create(pois=[self.shop.id])
        self.system.refresh_from_db()
        self.assertEqual(self.system.updated_at, self.updated_at)

    def test_screens_are_notified_after_commit(self):
        with self.settings(EXPRESS_REFRESH_URL="http://polling/trigger-refresh"):
            with mock.patch("app.signals.requests.get") as get:
                with self.captureOnCommitCallbacks(execute=True):
                    self.create(pois=[self.shop.id])
        get.assert_called_once()
        self.assertEqual(get.call_args.kwargs["params"]["reason"], "WayfindingSystem")
        self.assertEqual(get.call_args.kwargs["params"]["object_id"], self.system.id)

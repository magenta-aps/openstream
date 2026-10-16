from unittest.mock import patch

from django.core.cache import cache
from django.test import SimpleTestCase
from rest_framework.test import APIClient

KMD_URL = "/api/kmd/"
LOCATION = "Lundtoftehallen"


def _booking(object_name, fom="18:00", tom="20:00"):
    """A booking as `fetch_kmd_data` returns it after cleaning."""
    return {
        "FacilityName": LOCATION,
        "PartOfObjectName": object_name,
        "ObjectName": object_name,
        "Activity": "Håndbold",
        "CustomerName": "Lyngby HK",
        "FomKlo": fom,
        "TomKlo": tom,
    }


class KMDNoBookingsTests(SimpleTestCase):
    """A valid location with nothing left today is an empty list, not an error.

    `fetch_kmd_data` drops bookings that have already ended and groups the rest
    by facility, so once the last booking of the day is over the location has
    no key at all. That must read the same as a sublocation with no bookings:
    a 200 with empty data, so the slide shows "Ingen begivenheder".
    """

    def setUp(self):
        # The view caches the fetched data per location.
        cache.clear()
        self.client = APIClient()

    def post(self, kmd_data, sub_locations="all"):
        with (
            patch(
                "app.views.integrations.authorise_integration_request",
                return_value=None,
            ),
            patch("app.views.integrations.fetch_kmd_data", return_value=kmd_data),
        ):
            return self.client.post(
                KMD_URL,
                {"location": LOCATION, "sub_locations": sub_locations},
                format="json",
            )

    def test_location_with_no_remaining_bookings_returns_empty_list(self):
        response = self.post({})

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["loc_name"], LOCATION)
        self.assertEqual(response.data["data"], [])
        self.assertFalse(response.data["is_sub_loc"])

    def test_location_with_no_remaining_bookings_and_sublocations(self):
        response = self.post({}, sub_locations=["Hele idrætshallen"])

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["data"], [])
        self.assertTrue(response.data["is_sub_loc"])

    def test_sublocation_with_no_bookings_returns_empty_list(self):
        response = self.post({LOCATION: [_booking("Hal 1")]}, sub_locations=["Hal 2"])

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["data"], [])

    def test_failed_fetch_is_still_an_error(self):
        response = self.post(None)

        self.assertEqual(response.status_code, 400)

from datetime import datetime, timedelta, timezone as dt_timezone
from unittest.mock import patch

from django.core.cache import cache
from django.test import SimpleTestCase
from rest_framework.test import APIClient

DDF_EVENTS_URL = "/api/ddf/events/"
KOMMUNE = "Brøndby"


def _start(days_ahead=1):
    """An ISO start time inside any sane `days` window."""
    return (datetime.now(dt_timezone.utc) + timedelta(days=days_ahead)).isoformat()


def _event(title, start=None, **extra):
    """A DDF event as the feed delivers it, carrying no id of its own.

    That is the case that matters: with no id, the only identifier either side
    can build is the composite `title|start` (see `_collect_event_identifiers`),
    so the id inherits every character of the title — commas included.
    """
    event = {"title": title, "date_time": {"start": start or _start()}}
    event.update(extra)
    return event


def _composite_id(event):
    """The id the frontend sends for an event the feed gave no id."""
    return f"{event['title']}|{event['date_time']['start']}"


class ManualEventSelectionTests(SimpleTestCase):
    """Manual selection filters the feed down to the events the editor picked.

    The ids travel as repeated `event_ids` parameters, one per entry, because
    an id built from a title can contain a comma — the API must take each
    parameter whole rather than splitting it into fragments that match nothing.
    """

    def setUp(self):
        # get_cached_ddf_categories memoises per kommune in LocMemCache.
        cache.clear()
        self.client = APIClient()

    def get_events(self, feed, **params):
        query = {"kommune": KOMMUNE, "days": "30", "selectionMode": "manual"}
        query.update(params)

        with patch("app.views.integrations.fetch_cached_ddf_events", return_value=feed):
            response = self.client.get(DDF_EVENTS_URL, query)

        self.assertEqual(response.status_code, 200)
        return [event["title"] for event in response.data]

    def test_selects_an_event_whose_id_contains_a_comma(self):
        wanted = _event("Jazz, Blues og Rock")
        other = _event("Fortællestund")

        titles = self.get_events([wanted, other], event_ids=[_composite_id(wanted)])

        self.assertEqual(titles, ["Jazz, Blues og Rock"])

    def test_a_comma_in_the_title_does_not_drag_in_its_neighbours(self):
        """The halves of a split id must not match anything on their own.

        Splitting "Jazz, Blues og Rock|<start>" yields "Jazz" and
        "Blues og Rock|<start>" — decoys named after each fragment are the
        events a split would wrongly select, or wrongly select instead.
        """
        wanted = _event("Jazz, Blues og Rock")
        decoy_head = _event("Jazz")
        decoy_tail = _event("Blues og Rock")

        titles = self.get_events(
            [wanted, decoy_head, decoy_tail], event_ids=[_composite_id(wanted)]
        )

        self.assertEqual(titles, ["Jazz, Blues og Rock"])

    def test_selects_several_events_at_once(self):
        first = _event("Jazz, Blues og Rock", start=_start(1))
        second = _event("Strik, kaffe og hygge", start=_start(2))
        other = _event("Fortællestund", start=_start(3))

        titles = self.get_events(
            [first, second, other],
            event_ids=[_composite_id(first), _composite_id(second)],
        )

        self.assertEqual(titles, ["Jazz, Blues og Rock", "Strik, kaffe og hygge"])

    def test_accepts_the_camel_case_spelling(self):
        """`eventIds` is what the slide URL carries; `event_ids` is the API's own."""
        wanted = _event("Jazz, Blues og Rock")
        other = _event("Fortællestund")

        titles = self.get_events([wanted, other], eventIds=[_composite_id(wanted)])

        self.assertEqual(titles, ["Jazz, Blues og Rock"])

    def test_still_splits_a_comma_joined_value_of_plain_ids(self):
        """Slides saved before the switch to repeated parameters keep working.

        Feed-supplied ids have no commas, so joining them was unambiguous and a
        stored slide URL may still carry that form.
        """
        first = _event("Fortællestund", id="abc123")
        second = _event("Strikkecafé", id="def456")
        other = _event("Filmklub", id="ghi789")

        titles = self.get_events([first, second, other], event_ids="abc123,def456")

        self.assertEqual(titles, ["Fortællestund", "Strikkecafé"])

    def test_an_unknown_id_selects_nothing(self):
        titles = self.get_events([_event("Fortællestund")], event_ids=["not-an-event"])

        self.assertEqual(titles, [])

import copy
import json
from pathlib import Path

from django.test import SimpleTestCase

from app.wayfinding.routing import (
    CONNECTOR_DEFAULTS,
    analyze,
    attach_pins,
    compute_routes,
    issue_count,
    metres_per_pixel,
    round_half_up,
)

FIXTURES = Path(__file__).parent / "fixtures" / "wayfinding"


def load_fixture(name):
    return json.loads((FIXTURES / f"{name}.json").read_text())


class RoutingFixtureTests(SimpleTestCase):
    """The fixtures are shared with the frontend's routing.js tests.

    If a change to the engine is intended, regenerate the "expected" blocks
    and make the same change in routing.js; the frontend tests then prove the
    two engines still agree.
    """

    def test_fixtures_match_expected_output(self):
        for path in sorted(FIXTURES.glob("*.json")):
            with self.subTest(fixture=path.name):
                data = json.loads(path.read_text())
                self.assertEqual(
                    compute_routes(data["snapshot"]), data["expected"]["routes"]
                )
                self.assertEqual(
                    analyze(data["snapshot"]), data["expected"]["analysis"]
                )


class RoutingBehaviourTests(SimpleTestCase):
    def setUp(self):
        self.multi = load_fixture("multi_floor")["snapshot"]
        self.single = load_fixture("single_floor")["snapshot"]

    def test_distance_uses_the_map_scale(self):
        # 635 px at 50 m per 1000 px.
        routes = compute_routes(self.single)
        self.assertEqual(routes["1"]["10"][0]["distance"], 31.75)
        self.assertTrue(routes["1"]["10"][0]["calibrated"])

    def test_pin_too_far_from_walkways_is_not_connected(self):
        attachments = attach_pins(self.single)
        self.assertNotIn("poi:12", attachments)
        self.assertNotIn("12", compute_routes(self.single)["1"])

    def test_entrance_joins_the_walkway_it_faces(self):
        # The shop's back path is closer, but its entrance faces the hall.
        snapshot = load_fixture("entrances")["snapshot"]
        attachments = attach_pins(snapshot)
        self.assertEqual(attachments["poi:10"]["edge"], "e3")
        self.assertTrue(attachments["poi:10"]["facing"])
        self.assertEqual(attachments["poi:11"]["edge"], "e1")
        self.assertNotIn("facing", attachments["poi:11"])

    def test_entrance_facing_nothing_falls_back_to_the_nearest_walkway(self):
        snapshot = load_fixture("entrances")["snapshot"]
        self.assertEqual(attach_pins(snapshot)["poi:12"]["edge"], "e1")
        self.assertEqual(analyze(snapshot)["entrance_fallbacks"], ["12"])

    def test_same_floor_route_has_only_the_default_option(self):
        options = compute_routes(self.multi)["1"]["23"]
        self.assertEqual([o["kind"] for o in options], ["default"])
        self.assertEqual(len(options[0]["legs"]), 1)

    def test_up_only_escalator_is_not_used_going_down(self):
        options = compute_routes(self.multi)["2"]["21"]
        for option in options:
            self.assertNotIn("escalator", option["types"])

    def test_default_is_cheapest_and_alternatives_follow(self):
        options = compute_routes(self.multi)["1"]["20"]
        self.assertEqual(options[0]["kind"], "default")
        self.assertEqual(options[0]["types"], ["escalator", "stairs"])
        self.assertEqual([o["kind"] for o in options[1:]], ["elevator", "stairs"])
        self.assertTrue(all(o["cost"] >= options[0]["cost"] for o in options))

    def test_identical_options_are_merged(self):
        # From floor 2 the default route already takes the stairs, so there
        # is no separate "stairs" option.
        kinds = [o["kind"] for o in compute_routes(self.multi)["2"]["21"]]
        self.assertEqual(kinds, ["default", "elevator"])

    def test_transitions_carry_connector_and_levels(self):
        legs = compute_routes(self.multi)["1"]["20"][1]["legs"]
        self.assertEqual(
            legs[1],
            {"via": 1, "type": "elevator", "from_map": 1, "to_map": 3, "levels": 2},
        )

    def test_exit_is_neutral(self):
        option = compute_routes(self.multi)["1"]["22"][0]
        self.assertEqual(option["types"], [])
        self.assertEqual(option["legs"][1]["type"], "exit")

    def test_connector_costs_change_the_choice(self):
        snapshot = copy.deepcopy(self.multi)
        for connector in snapshot["connectors"]:
            if connector["id"] == 1:
                connector["base_cost"] = 0
                connector["cost_per_level"] = 0
        option = compute_routes(snapshot)["1"]["20"][0]
        # A free elevator now beats the escalator for the first floor change.
        self.assertEqual(option["types"][0], "elevator")
        self.assertLess(option["cost"], 105.5)

    def test_down_only_connector(self):
        snapshot = copy.deepcopy(self.multi)
        snapshot["connectors"] = [
            {
                "id": 1,
                "type": "escalator",
                "direction": "down_only",
                "base_cost": 0,
                "cost_per_level": 8,
                "stops": [
                    {"map": 1, "x": 0.5, "y": 0.45},
                    {"map": 2, "x": 0.5, "y": 0.45},
                ],
            }
        ]
        routes = compute_routes(snapshot)
        self.assertNotIn("21", routes["1"])

    def test_uncalibrated_systems_assume_a_default_width(self):
        scales = metres_per_pixel(self.multi)
        # Reference map 1 is 1000 px wide and assumed 100 m wide.
        self.assertEqual(scales, {1: 0.1, 2: 0.1, 3: 0.1, 4: 0.1})

    def test_issue_count(self):
        data = load_fixture("mixed_calibration")
        self.assertEqual(issue_count(data["expected"]["analysis"]), 2)

    def test_round_half_up_matches_javascript(self):
        self.assertEqual(round_half_up(2.5, 0), 3)
        self.assertEqual(round_half_up(-2.5, 0), -2)
        self.assertEqual(round_half_up(0.1234565, 6), 0.123457)

    def test_connector_defaults_cover_every_type(self):
        self.assertEqual(
            set(CONNECTOR_DEFAULTS),
            {"elevator", "stairs", "escalator", "ramp", "exit"},
        )
        self.assertEqual(CONNECTOR_DEFAULTS["stairs"]["cost_per_level"], 15.0)

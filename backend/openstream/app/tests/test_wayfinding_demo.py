from io import StringIO

from django.core.management import CommandError, call_command
from django.test import TestCase

from app.models import Document, WayfindingSystem
from app.tests.wayfinding_helpers import WayfindingTestMixin


class SeedWayfindingDemoTests(WayfindingTestMixin, TestCase):
    def seed(self, *args):
        out = StringIO()
        call_command("seed_wayfinding_demo", self.branch.id, *args, stdout=out)
        return out.getvalue()

    def test_creates_the_mall_without_issues(self):
        output = self.seed()
        system = WayfindingSystem.objects.get(branch=self.branch, name="Mall")
        self.assertIn("Created", output)
        self.assertEqual(system.maps.count(), 3)
        self.assertEqual(Document.objects.filter(branch=self.branch).count(), 3)
        self.assertGreater(sum(m.pois.count() for m in system.maps.all()), 100)
        self.assertEqual(system.floor_connectors.count(), 10)
        # The demo's own categories replace the defaults of a new system.
        self.assertIn("Fashion", system.categories.values_list("name", flat=True))
        self.assertNotIn("Shops", system.categories.values_list("name", flat=True))
        # Every place is reachable from every screen, with no warnings.
        self.assertEqual(system.issue_count, 0)
        self.assertTrue(system.routes)

    def test_refuses_a_name_already_used(self):
        self.seed()
        with self.assertRaises(CommandError):
            self.seed()
        self.seed("--name", "Second mall")
        self.assertEqual(WayfindingSystem.objects.filter(branch=self.branch).count(), 2)

    def test_unknown_branch(self):
        with self.assertRaises(CommandError):
            call_command("seed_wayfinding_demo", 999999, stdout=StringIO())

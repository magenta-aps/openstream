from datetime import date, time, timedelta

from django.core.exceptions import ValidationError
from django.db.models import ProtectedError
from django.test import TestCase
from django.utils import timezone

from app.models import (
    Branch,
    DisplayWebsiteGroup,
    RecurringScheduledContent,
    ScheduledContent,
    Slideshow,
    SlideshowWayfindingSystem,
    WayfindingHoursException,
    WayfindingScreen,
)
from app.tests.wayfinding_helpers import WayfindingTestMixin


class DisplayGroupWayfindingDefaultTests(WayfindingTestMixin, TestCase):
    def setUp(self):
        super().setUp()
        self.system = self.make_system()
        self.slideshow = Slideshow.objects.create(name="Show", branch=self.branch)

    def test_wayfinding_can_be_the_only_default_content(self):
        group = DisplayWebsiteGroup.objects.create(
            name="Kiosks", branch=self.branch, default_wayfinding_system=self.system
        )
        self.assertEqual(group.default_wayfinding_system, self.system)

    def test_exactly_one_default_content(self):
        with self.assertRaises(ValidationError):
            DisplayWebsiteGroup.objects.create(
                name="Both",
                branch=self.branch,
                default_slideshow=self.slideshow,
                default_wayfinding_system=self.system,
            )
        with self.assertRaises(ValidationError):
            DisplayWebsiteGroup.objects.create(name="None", branch=self.branch)

    def test_system_must_belong_to_the_groups_branch(self):
        other_branch = Branch.objects.create(name="Other", suborganisation=self.suborg)
        foreign = self.make_system(name="Foreign", branch=other_branch)
        with self.assertRaises(ValidationError):
            DisplayWebsiteGroup.objects.create(
                name="Kiosks", branch=self.branch, default_wayfinding_system=foreign
            )

    def test_cannot_switch_to_wayfinding_while_schedules_combine(self):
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
        group.default_slideshow = None
        group.default_wayfinding_system = self.system
        with self.assertRaisesMessage(ValidationError, "override"):
            group.save()

    def test_can_switch_to_wayfinding_with_override_schedules(self):
        group = DisplayWebsiteGroup.objects.create(
            name="Kiosks", branch=self.branch, default_slideshow=self.slideshow
        )
        start = timezone.now() + timedelta(hours=1)
        ScheduledContent.objects.create(
            display_website_group=group,
            slideshow=self.slideshow,
            start_time=start,
            end_time=start + timedelta(hours=1),
            combine_with_default=False,
        )
        group.default_slideshow = None
        group.default_wayfinding_system = self.system
        group.save()

    def test_system_shown_by_a_group_cannot_be_deleted(self):
        DisplayWebsiteGroup.objects.create(
            name="Kiosks", branch=self.branch, default_wayfinding_system=self.system
        )
        with self.assertRaises(ProtectedError):
            self.system.delete()


class ScheduledContentOnWayfindingGroupTests(WayfindingTestMixin, TestCase):
    def setUp(self):
        super().setUp()
        self.system = self.make_system()
        self.slideshow = Slideshow.objects.create(name="Show", branch=self.branch)
        self.group = DisplayWebsiteGroup.objects.create(
            name="Kiosks", branch=self.branch, default_wayfinding_system=self.system
        )
        self.start = timezone.now() + timedelta(hours=1)

    def test_override_is_allowed(self):
        ScheduledContent.objects.create(
            display_website_group=self.group,
            slideshow=self.slideshow,
            start_time=self.start,
            end_time=self.start + timedelta(hours=1),
            combine_with_default=False,
        )

    def test_combine_is_rejected(self):
        with self.assertRaises(ValidationError) as ctx:
            ScheduledContent.objects.create(
                display_website_group=self.group,
                slideshow=self.slideshow,
                start_time=self.start,
                end_time=self.start + timedelta(hours=1),
                combine_with_default=True,
            )
        self.assertIn("combine_with_default", ctx.exception.message_dict)

    def test_recurring_combine_is_rejected(self):
        with self.assertRaises(ValidationError):
            RecurringScheduledContent.objects.create(
                display_website_group=self.group,
                slideshow=self.slideshow,
                weekday=0,
                start_time=time(9),
                end_time=time(10),
                active_from=date.today(),
                combine_with_default=True,
            )


class WayfindingSystemModelTests(WayfindingTestMixin, TestCase):
    def test_languages_must_be_supported(self):
        system = self.make_system(languages=["da", "xx"])
        with self.assertRaises(ValidationError):
            system.full_clean()

    def test_default_language_must_be_enabled(self):
        system = self.make_system(languages=["da"], default_language="en")
        with self.assertRaises(ValidationError):
            system.full_clean()

    def test_valid_languages(self):
        system = self.make_system(languages=["da", "en"], default_language="en")
        system.full_clean()

    def test_screen_coordinates_are_normalized(self):
        system = self.make_system()
        floor = self.make_map(system)
        screen = WayfindingScreen(map=floor, name="S1", x=1.5, y=0.5, rotation=400)
        with self.assertRaises(ValidationError) as ctx:
            screen.full_clean()
        self.assertIn("x", ctx.exception.message_dict)
        self.assertIn("rotation", ctx.exception.message_dict)

    def test_exception_dates_in_order(self):
        system = self.make_system()
        exception = WayfindingHoursException(
            system=system, date_from=date(2026, 12, 26), date_to=date(2026, 12, 25)
        )
        with self.assertRaises(ValidationError):
            exception.full_clean()

    def test_system_used_by_published_slideshow_cannot_be_deleted(self):
        system = self.make_system()
        slideshow = Slideshow.objects.create(name="Show", branch=self.branch)
        SlideshowWayfindingSystem.objects.create(
            slideshow=slideshow, wayfinding_system=system
        )
        with self.assertRaises(ProtectedError):
            system.delete()

    def test_map_image_cannot_be_deleted_while_used(self):
        system = self.make_system()
        floor = self.make_map(system)
        with self.assertRaises(ProtectedError):
            floor.image.delete()

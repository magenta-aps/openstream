"""Data-migration sweeps, exercised against rows.

Covers the one-off migrations that walk existing rows and rewrite them:
0078 (strip persisted undo stacks), 0079 (strip invisible characters from
names) and 0086 (backfill referenced_document_ids).

Every migration runs during test-database setup, but on an empty database: a
sweep collects no primary keys, so its batching loop never iterates and the
deferred-column queryset it builds per batch is never compiled. The code that
touches every row on a real install is therefore untested by the act of
running the suite.

Each test class calls its migration's own entry point against real rows rather
than re-implementing the sweep, so the batching, the `.only()` projection and
the writes are the ones that will run on a deploy.
"""

import importlib

from django.apps import apps as global_apps
from django.db import connection
from django.db.models.signals import post_save
from django.test import TestCase
from django.test.utils import CaptureQueriesContext

from app.models import (
    Branch,
    DisplayWebsiteGroup,
    GlobalSlideTemplate,
    Organisation,
    SlideTemplate,
    Slideshow,
    SlideshowPlaylist,
    SlideshowVersion,
    SubOrganisation,
)

# The module name starts with a digit, so it cannot be imported by `from`.
migration = importlib.import_module("app.migrations.0078_strip_persisted_undo_stacks")


def legacy_slide(slide_id):
    """A slide as the pre-multiplayer editor autosaved it.

    The undo entries are what the sweep is after; `id` and `elements` are the
    slide's actual content and have to come through untouched.
    """
    return {
        "id": slide_id,
        "elements": [{"id": f"{slide_id}-el", "type": "textbox", "text": "keep me"}],
        "undoStack": [{"elements": [{"id": "old", "type": "textbox"}]}],
        "redoStack": [{"elements": []}],
    }


class StripPersistedUndoStacksTests(TestCase):
    """Migration 0078's one-off sweep of the persisted undo/redo stacks."""

    def setUp(self):
        self.org = Organisation.objects.create(name="Org A")
        self.suborg = SubOrganisation.objects.create(
            name="Suborg A1", organisation=self.org
        )
        self.branch = Branch.objects.create(
            name="Branch A1", suborganisation=self.suborg
        )

    def sweep(self):
        """Run the migration's forward function.

        `schema_editor` is unused -- the sweep only reads and writes rows -- and
        the historical models for these four are shape-identical to the live
        ones on the fields it touches, so the global registry stands in for the
        migration state.
        """
        migration.strip_undo_stacks(global_apps, None)

    def make_slideshow(self, name, slides):
        # Straight to the model: sanitize_slideshow_data strips these keys on
        # every serializer and collab write path, so the legacy shape cannot be
        # planted through the API. That is the whole reason this sweep exists.
        return Slideshow.objects.create(
            name=name, branch=self.branch, slideshow_data={"slides": slides}
        )

    def test_strips_every_slide_of_every_model(self):
        slideshow = self.make_slideshow("Lobby loop", [legacy_slide("a")])
        version = SlideshowVersion.objects.create(
            slideshow=slideshow,
            name="v1",
            slideshow_data={"slides": [legacy_slide("b"), legacy_slide("c")]},
        )
        template = SlideTemplate.objects.create(
            name="Suborg template",
            organisation=self.org,
            suborganisation=self.suborg,
            slide_data=legacy_slide("d"),
        )
        global_template = GlobalSlideTemplate.objects.create(
            name="Global template", slide_data=legacy_slide("e")
        )

        self.sweep()

        slideshow.refresh_from_db()
        version.refresh_from_db()
        template.refresh_from_db()
        global_template.refresh_from_db()

        for slide in (
            slideshow.slideshow_data["slides"]
            + version.slideshow_data["slides"]
            + [template.slide_data, global_template.slide_data]
        ):
            self.assertNotIn("undoStack", slide)
            self.assertNotIn("redoStack", slide)
            # The slide itself survives: the sweep drops two keys, not history
            # of the slide's own content.
            self.assertEqual(slide["elements"][0]["text"], "keep me")

        self.assertEqual(
            [s["id"] for s in version.slideshow_data["slides"]],
            ["b", "c"],
            "a deck's slides were reordered or dropped by the strip.",
        )

    def test_strips_past_the_first_batch(self):
        """More rows than CHUNK_SIZE, so the batching loop runs more than once.

        This is the assertion the empty-database run cannot make. With a single
        batch a broken projection or a mis-sliced range would still leave the
        one batch correct; the last row of a multi-batch sweep is what catches
        an off-by-one in the slicing.
        """
        count = migration.CHUNK_SIZE * 2 + 3
        for index in range(count):
            self.make_slideshow(f"Deck {index}", [legacy_slide(f"slide-{index}")])

        self.sweep()

        stripped = 0
        for slideshow in Slideshow.objects.order_by("pk"):
            slide = slideshow.slideshow_data["slides"][0]
            self.assertNotIn("undoStack", slide, f"{slideshow.name} was skipped")
            self.assertNotIn("redoStack", slide, f"{slideshow.name} was skipped")
            stripped += 1
        self.assertEqual(stripped, count)

    def test_leaves_updated_at_alone(self):
        """`updated_at` is auto_now, so a model save would restamp every row.

        Every slideshow in the install would then claim it was just edited, and
        the Manage Content list orders on exactly that field.
        """
        slideshow = self.make_slideshow("Lobby loop", [legacy_slide("a")])
        before = Slideshow.objects.values_list("updated_at", flat=True).get(
            pk=slideshow.pk
        )

        self.sweep()

        after = Slideshow.objects.values_list("updated_at", flat=True).get(
            pk=slideshow.pk
        )
        self.assertEqual(after, before)

    def test_fires_no_post_save(self):
        """The other half of why the sweep writes with .update().

        notify_express_of_change() answers post_save on a Slideshow with a
        blocking call to the polling server and a reload broadcast to the
        screens. A strip changes nothing a screen renders, so a sweep that
        signalled per row would tell every screen in the install to reload --
        during a deploy, once per slideshow.

        Asserted on the signal rather than on the receiver's behaviour: the
        receiver has its own reasons to skip a working-copy save, and those
        could change without making it safe for a migration to emit thousands
        of saves.
        """
        slideshow = self.make_slideshow("Lobby loop", [legacy_slide("a")])
        SlideshowVersion.objects.create(
            slideshow=slideshow,
            name="v1",
            slideshow_data={"slides": [legacy_slide("b")]},
        )
        SlideTemplate.objects.create(
            name="Suborg template",
            organisation=self.org,
            suborganisation=self.suborg,
            slide_data=legacy_slide("d"),
        )
        GlobalSlideTemplate.objects.create(
            name="Global template", slide_data=legacy_slide("e")
        )

        saved = []

        def record(sender, instance, **kwargs):
            saved.append(sender.__name__)

        senders = (Slideshow, SlideshowVersion, SlideTemplate, GlobalSlideTemplate)
        for sender in senders:
            post_save.connect(record, sender=sender)
        try:
            self.sweep()
        finally:
            for sender in senders:
                post_save.disconnect(record, sender=sender)

        self.assertEqual(
            saved,
            [],
            "the sweep saved models instead of using .update(), so every "
            "stripped row now notifies the screens.",
        )

    def test_writes_nothing_on_a_second_run(self):
        """Re-running is a no-op, which is what makes atomic = False safe.

        The migration commits as it goes rather than holding a lock on every
        row it has touched, so a sweep that stops halfway is finished by simply
        running it again.
        """
        self.make_slideshow("Lobby loop", [legacy_slide("a")])
        SlideTemplate.objects.create(
            name="Suborg template",
            organisation=self.org,
            suborganisation=self.suborg,
            slide_data=legacy_slide("d"),
        )
        self.sweep()
        before = list(Slideshow.objects.values_list("slideshow_data", flat=True))

        with CaptureQueriesContext(connection) as captured:
            self.sweep()

        self.assertFalse(
            [q["sql"] for q in captured.captured_queries if "UPDATE" in q["sql"]],
            "the second sweep issued writes -- it is not idempotent, so a "
            "half-finished migration cannot simply be re-run.",
        )
        self.assertEqual(
            list(Slideshow.objects.values_list("slideshow_data", flat=True)), before
        )

    def test_tolerates_decks_that_are_not_the_expected_shape(self):
        """Nothing here may raise: the sweep runs unattended during a deploy.

        `slideshow_data` is a JSONField with no schema behind it, and eight
        years of editors have written it. A row whose shape the sweep does not
        recognise is left alone rather than crashing the migration.
        """
        empty = self.make_slideshow("Empty", [])
        Slideshow.objects.filter(pk=empty.pk).update(slideshow_data=None)
        not_a_dict = self.make_slideshow("Bare list", [])
        Slideshow.objects.filter(pk=not_a_dict.pk).update(slideshow_data=[])
        slides_not_a_list = self.make_slideshow("Odd slides", [])
        Slideshow.objects.filter(pk=slides_not_a_list.pk).update(
            slideshow_data={"slides": "nonsense"}
        )
        slide_not_a_dict = self.make_slideshow("Odd slide", [])
        Slideshow.objects.filter(pk=slide_not_a_dict.pk).update(
            slideshow_data={"slides": ["nonsense", None]}
        )
        no_slide_data = SlideTemplate.objects.create(
            name="Empty template", organisation=self.org, suborganisation=self.suborg
        )
        SlideTemplate.objects.filter(pk=no_slide_data.pk).update(slide_data=None)

        # A well-formed row alongside them, to prove the sweep did not simply
        # bail out at the first oddity.
        good = self.make_slideshow("Lobby loop", [legacy_slide("a")])

        self.sweep()

        good.refresh_from_db()
        self.assertNotIn("undoStack", good.slideshow_data["slides"][0])
        self.assertIsNone(Slideshow.objects.get(pk=empty.pk).slideshow_data)
        self.assertEqual(Slideshow.objects.get(pk=not_a_dict.pk).slideshow_data, [])
        self.assertEqual(
            Slideshow.objects.get(pk=slides_not_a_list.pk).slideshow_data,
            {"slides": "nonsense"},
        )
        self.assertEqual(
            Slideshow.objects.get(pk=slide_not_a_dict.pk).slideshow_data,
            {"slides": ["nonsense", None]},
        )
        self.assertIsNone(SlideTemplate.objects.get(pk=no_slide_data.pk).slide_data)

    def test_reverse_is_a_noop(self):
        slideshow = self.make_slideshow("Lobby loop", [legacy_slide("a")])
        self.sweep()

        migration.noop_reverse(global_apps, None)

        slideshow.refresh_from_db()
        self.assertNotIn("undoStack", slideshow.slideshow_data["slides"][0])


name_migration = importlib.import_module(
    "app.migrations.0079_strip_invisible_characters_from_names"
)


def copied_from_the_ui(name):
    """A name as it comes back off the clipboard from any admin table.

    autoHyphenate() joins every character with a soft hyphen, so this is what
    the user actually pastes into a create or rename field -- and it renders
    identically to the clean string, which is why it went unnoticed.
    """
    return "\u00ad".join(name)


class StripInvisibleCharactersFromNamesTests(TestCase):
    """Migration 0079's sweep of the invisible characters in name columns."""

    def setUp(self):
        self.org = Organisation.objects.create(name="Org A")
        self.suborg = SubOrganisation.objects.create(
            name="Suborg A1", organisation=self.org
        )
        self.branch = Branch.objects.create(
            name="Branch A1", suborganisation=self.suborg
        )

    def sweep(self):
        """Run the migration's forward function against the live models.

        `schema_editor` is unused -- the sweep only updates rows -- and the
        historical models are shape-identical to the live ones on `name`.
        """
        name_migration.strip_invisible_characters(global_apps, None)

    def test_cleans_the_name_on_every_targeted_model(self):
        slideshow = Slideshow.objects.create(
            name=copied_from_the_ui("Foyer"), branch=self.branch
        )
        playlist = SlideshowPlaylist.objects.create(
            name=copied_from_the_ui("Morning Loop"), branch=self.branch
        )
        template = SlideTemplate.objects.create(
            name=copied_from_the_ui("Welcome"), organisation=self.org
        )
        global_template = GlobalSlideTemplate.objects.create(
            name=copied_from_the_ui("Notice")
        )
        # A group validates on save: exactly one default must be set, and its
        # aspect ratio has to match. Both slideshows here are the 16:9 default.
        group = DisplayWebsiteGroup.objects.create(
            name=copied_from_the_ui("Lobby"),
            branch=self.branch,
            default_slideshow=slideshow,
        )

        self.sweep()

        for obj, expected in (
            (slideshow, "Foyer"),
            (playlist, "Morning Loop"),
            (template, "Welcome"),
            (global_template, "Notice"),
            (group, "Lobby"),
        ):
            with self.subTest(model=type(obj).__name__):
                obj.refresh_from_db()
                self.assertEqual(obj.name, expected)

    def test_strips_every_targeted_character(self):
        planted = "Foyer\u00ad\u200b\u200c\u200d\u2060\ufeffScreen"
        slideshow = Slideshow.objects.create(name=planted, branch=self.branch)

        self.sweep()

        slideshow.refresh_from_db()
        self.assertEqual(slideshow.name, "FoyerScreen")

    def test_leaves_clean_names_exactly_as_they_are(self):
        clean = Slideshow.objects.create(name="Foyer-Screen æøå", branch=self.branch)

        self.sweep()

        clean.refresh_from_db()
        # The real hyphen, the spacing and the non-ASCII all survive: only the
        # invisible characters are in scope.
        self.assertEqual(clean.name, "Foyer-Screen æøå")

    def test_only_dirty_rows_are_rewritten(self):
        clean = Slideshow.objects.create(name="Already Fine", branch=self.branch)
        Slideshow.objects.create(name=copied_from_the_ui("Dirty"), branch=self.branch)

        with self.assertLogs(name_migration.logger, level="INFO") as logs:
            with CaptureQueriesContext(connection) as queries:
                self.sweep()

        # One row touched, not both. An unfiltered sweep would instead rewrite
        # every row of every content table on deploy to set most of them to the
        # value they already hold.
        self.assertIn("0079: cleaned 1 name(s) in total", logs.output[-1])

        updates = [q["sql"] for q in queries.captured_queries if "UPDATE" in q["sql"]]
        # One statement per targeted model, each carrying the LIKE filter that
        # keeps it off the clean rows.
        self.assertEqual(len(updates), len(name_migration.TARGET_MODELS))
        self.assertTrue(all("LIKE" in sql for sql in updates))

        clean.refresh_from_db()
        self.assertEqual(clean.name, "Already Fine")

    def test_does_not_bump_updated_at(self):
        slideshow = Slideshow.objects.create(
            name=copied_from_the_ui("Foyer"), branch=self.branch
        )
        before = Slideshow.objects.values_list("updated_at", flat=True).get(
            pk=slideshow.pk
        )

        self.sweep()

        after = Slideshow.objects.values_list("updated_at", flat=True).get(
            pk=slideshow.pk
        )
        # Removing a character nobody can see is not an edit; bumping the
        # timestamp would reorder every "recently edited" list on deploy day.
        self.assertEqual(before, after)

    def test_is_idempotent(self):
        slideshow = Slideshow.objects.create(
            name=copied_from_the_ui("Foyer"), branch=self.branch
        )

        self.sweep()
        self.sweep()

        slideshow.refresh_from_db()
        self.assertEqual(slideshow.name, "Foyer")


backfill_migration = importlib.import_module(
    "app.migrations.0086_backfill_referenced_document_ids"
)


class BackfillReferencedDocumentIdsTests(TestCase):
    """Migration 0086's one-off fill of referenced_document_ids."""

    def setUp(self):
        self.org = Organisation.objects.create(name="Org A")
        self.suborg = SubOrganisation.objects.create(
            name="Suborg A1", organisation=self.org
        )
        self.branch = Branch.objects.create(
            name="Branch A1", suborganisation=self.suborg
        )

    def backfill(self):
        backfill_migration.backfill_referenced_document_ids(global_apps, None)

    def clear_ids(self, *objs):
        """Reset the column the way pre-0085 rows have it.

        create() goes through save(), which already fills the ids, so without
        this the backfill would have nothing to do.
        """
        for obj in objs:
            type(obj).objects.filter(pk=obj.pk).update(referenced_document_ids=[])

    def make_slideshow(self, name, slides):
        return Slideshow.objects.create(
            name=name, branch=self.branch, slideshow_data={"slides": slides}
        )

    def test_fills_every_model(self):
        slideshow = self.make_slideshow(
            "Lobby loop",
            [{"backgroundImage": 3, "elements": [{"type": "image", "content": 1}]}],
        )
        version = SlideshowVersion.objects.create(
            slideshow=slideshow,
            name="v1",
            slideshow_data={
                "slides": [{"elements": [{"type": "video", "content": "2"}]}]
            },
        )
        template = SlideTemplate.objects.create(
            name="Suborg template",
            organisation=self.org,
            suborganisation=self.suborg,
            slide_data={"elements": [{"type": "mask", "maskSourceId": 4}]},
        )
        global_template = GlobalSlideTemplate.objects.create(
            name="Global template",
            slide_data={"backgroundImage": "5", "elements": []},
        )
        self.clear_ids(slideshow, version, template, global_template)

        self.backfill()

        for obj, expected in (
            (slideshow, [1, 3]),
            (version, [2]),
            (template, [4]),
            (global_template, [5]),
        ):
            obj.refresh_from_db()
            self.assertEqual(obj.referenced_document_ids, expected)

    def test_fills_past_the_first_batch(self):
        count = backfill_migration.CHUNK_SIZE * 2 + 3
        slideshows = [
            self.make_slideshow(
                f"Deck {index}",
                [{"elements": [{"type": "image", "content": index + 1}]}],
            )
            for index in range(count)
        ]
        self.clear_ids(*slideshows)

        self.backfill()

        self.assertEqual(
            list(
                Slideshow.objects.order_by("pk").values_list(
                    "referenced_document_ids", flat=True
                )
            ),
            [[index + 1] for index in range(count)],
        )

    def test_does_not_bump_updated_at(self):
        slideshow = self.make_slideshow(
            "Foyer", [{"elements": [{"type": "image", "content": 1}]}]
        )
        self.clear_ids(slideshow)
        before = Slideshow.objects.values_list("updated_at", flat=True).get(
            pk=slideshow.pk
        )

        self.backfill()

        after = Slideshow.objects.values_list("updated_at", flat=True).get(
            pk=slideshow.pk
        )
        self.assertEqual(before, after)

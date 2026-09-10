"""The load-test seeder, exercised against rows.

Nothing else runs this command, so its batching, its per-run naming and its
`--delete` scoping are only ever proven here. All three have already been
wrong: a second run into the same branch used to die on the screens with an
IntegrityError and roll the whole thing back, and the slideshows handed to the
playlists were matched by name rather than by key, so a re-run distributed one
run's playlists over both runs' decks.

DEBUG is off under test, which is exactly what the command refuses to seed
into -- hence `allow_production` on every call here, including the deletes.
"""

from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import TestCase

from app.models import (
    Branch,
    DisplayWebsite,
    DisplayWebsiteGroup,
    Organisation,
    RecurringScheduledContent,
    ScheduledContent,
    Slideshow,
    SlideshowPlaylist,
    SlideshowPlaylistItem,
    SubOrganisation,
)

# Small, but past the seeder's internal batch size of 5 so the insert loop runs
# more than once -- a single batch would hide an off-by-one in the slicing.
SMALL = dict(
    slideshows=7,
    playlists=2,
    items_per_playlist=3,
    groups=4,
    screens=5,
    scheduled=2,
    slides_per_deck=1,
    elements_per_slide=1,
    undo_depth=0,
    allow_production=True,
)


def seed(**overrides):
    call_command("seed_loadtest", **dict(SMALL, **overrides))


class SeedLoadtestTests(TestCase):
    def test_seeds_exactly_the_counts_asked_for(self):
        seed()
        branch = Branch.objects.get(name="LOADTEST branch")

        self.assertEqual(Slideshow.objects.filter(branch=branch).count(), 7)
        self.assertEqual(SlideshowPlaylist.objects.filter(branch=branch).count(), 2)
        self.assertEqual(SlideshowPlaylistItem.objects.count(), 2 * 3)
        self.assertEqual(DisplayWebsiteGroup.objects.filter(branch=branch).count(), 4)
        self.assertEqual(DisplayWebsite.objects.filter(branch=branch).count(), 5)
        # --scheduled seeds the same number of recurring rows as one-off ones.
        self.assertEqual(ScheduledContent.objects.count(), 2)
        self.assertEqual(RecurringScheduledContent.objects.count(), 2)

    def test_runs_twice_into_the_same_branch(self):
        """Two runs stack rather than collide.

        DisplayWebsite is unique on (name, branch), so a run whose names do not
        carry something unique to it cannot follow another into the same
        branch -- and the default branch is get_or_create'd, so that is the
        ordinary case, not an edge one.
        """
        seed()
        branch = Branch.objects.get(name="LOADTEST branch")

        seed(branch_id=branch.id)

        self.assertEqual(Slideshow.objects.filter(branch=branch).count(), 14)
        self.assertEqual(DisplayWebsite.objects.filter(branch=branch).count(), 10)

    def test_a_run_wires_up_only_its_own_slideshows(self):
        """The second run's playlists must not reach into the first run's decks.

        make_slideshows() re-reads what it inserted so the decks can be left in
        the database; re-reading by name would match a previous run's rows,
        which carry the same prefix *and* the same numbering.
        """
        seed()
        branch = Branch.objects.get(name="LOADTEST branch")
        first_run_ids = set(
            Slideshow.objects.filter(branch=branch).values_list("id", flat=True)
        )

        seed(branch_id=branch.id)

        second_run_playlists = SlideshowPlaylist.objects.filter(branch=branch).exclude(
            items__slideshow_id__in=first_run_ids
        )
        self.assertEqual(
            second_run_playlists.count(),
            2,
            "a playlist created by the second run points at a slideshow from "
            "the first -- make_slideshows returned rows it did not create.",
        )

    def test_rejects_a_zero_count_it_would_divide_by(self):
        for name in ("slideshows", "playlists", "groups"):
            with self.assertRaises(CommandError, msg=name):
                seed(**{name: 0})

    def test_delete_takes_back_only_what_it_seeded(self):
        """`--branch-id` seeds into someone else's branch, so it cannot sweep."""
        org = Organisation.objects.create(name="Tenant")
        suborg = SubOrganisation.objects.create(name="Sub", organisation=org)
        shared = Branch.objects.create(name="Shared", suborganisation=suborg)
        keep = Slideshow.objects.create(name="Real content", branch=shared)

        seed(branch_id=shared.id)
        self.assertEqual(Slideshow.objects.filter(branch=shared).count(), 8)

        call_command(
            "seed_loadtest",
            branch_id=shared.id,
            delete=True,
            allow_production=True,
        )

        self.assertEqual(list(Slideshow.objects.filter(branch=shared)), [keep])
        self.assertFalse(DisplayWebsite.objects.filter(branch=shared).exists())

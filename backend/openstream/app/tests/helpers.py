"""Shared assertions for the tests that watch which columns a read touches."""

from app.models import Slideshow

# A slideshow's working copy and its published snapshot both store their deck
# in a column called `slideshow_data`, on two different tables. On a
# `published_only` fork only the snapshot's is ever emitted, so searching
# captured SQL for the bare column name cannot tell the wanted read from the
# wasted one -- qualify it with the table. Derived rather than written out: a
# hardcoded name that quietly stopped matching would leave every assertion
# using it passing against nothing.
WORKING_COPY_DECK_COLUMN = f'"{Slideshow._meta.db_table}"."slideshow_data"'


def working_copy_deck_reads(captured):
    """The captured queries that read a live slideshow's deck column.

    Pair with assertFalse: a `published_only` payload serves the snapshot's
    slides, so any hit here is a deck read off the database and thrown away --
    or a deferred column being reloaded a row at a time, which is worse.
    """
    return [
        q["sql"]
        for q in captured.captured_queries
        if WORKING_COPY_DECK_COLUMN in q["sql"]
    ]

# SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
# SPDX-License-Identifier: AGPL-3.0-only
"""Backfill an initial published version for every existing slideshow.

Before this feature, screens read the live working copy (`slideshow_data`)
directly. After it, screens read `published_version` instead. Without seeding a
version here, every existing screen would go blank until its slideshow is
published again, so we publish the current working copy as the first version.
"""

from django.db import migrations


def backfill_published_versions(apps, schema_editor):
    Slideshow = apps.get_model("app", "Slideshow")
    SlideshowVersion = apps.get_model("app", "SlideshowVersion")

    for slideshow in Slideshow.objects.filter(published_version__isnull=True):
        data = slideshow.slideshow_data or {}
        slides = data.get("slides") if isinstance(data, dict) else None
        # Only seed slideshows that actually have content; an empty one has
        # nothing to show on screen and will get a version on its first publish.
        if not slides:
            continue
        version = SlideshowVersion.objects.create(
            slideshow=slideshow,
            name=slideshow.name,
            mode=slideshow.mode,
            preview_width=slideshow.preview_width,
            preview_height=slideshow.preview_height,
            slideshow_data=data,
            published_by=slideshow.created_by,
        )
        slideshow.published_version = version
        slideshow.save(update_fields=["published_version"])


def noop_reverse(apps, schema_editor):
    # Versions are immutable history; leave them in place on reverse.
    pass


class Migration(migrations.Migration):

    dependencies = [
        ("app", "0062_slideshowversion_slideshow_published_version"),
    ]

    operations = [
        migrations.RunPython(backfill_published_versions, noop_reverse),
    ]

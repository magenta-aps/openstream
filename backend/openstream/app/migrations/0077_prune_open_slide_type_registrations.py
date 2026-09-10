from django.db import migrations, models

# Slide types that still need a per-organisation grant: the ones backed by a
# closed integration. Kept as literals because migrations must not depend on
# the current model definition.
RESTRICTED_SLIDE_TYPE_IDS = [9, 10, 11]  # KMD, Frontdesk, WinKAS


def delete_open_slide_type_rows(apps, schema_editor):
    """Drop registrations for slide types that are now open to everyone.

    The slide-type endpoint hands every organisation the open slide types
    unconditionally, so these rows no longer grant anything. Leaving them would
    be worse than useless: if a slide type is ever moved back behind the gate,
    stale rows would silently grant it to whoever happened to be registered.
    """
    RegisteredSlideTypes = apps.get_model("app", "RegisteredSlideTypes")
    RegisteredSlideTypes.objects.exclude(
        slide_type_id__in=RESTRICTED_SLIDE_TYPE_IDS
    ).delete()


class Migration(migrations.Migration):

    dependencies = [
        ("app", "0076_organisation_show_user_settings_help_text"),
    ]

    operations = [
        # Not reversible: the deleted rows carried no access, so there is
        # nothing meaningful to restore.
        migrations.RunPython(delete_open_slide_type_rows, migrations.RunPython.noop),
        migrations.AlterField(
            model_name="registeredslidetypes",
            name="slide_type_id",
            field=models.IntegerField(
                choices=[
                    (1, "DDF Events API"),
                    (3, "Newsfeed with Image"),
                    (4, "Dreambroker"),
                    (5, "Newsticker"),
                    (7, "Clock"),
                    (8, "DR Streams"),
                    (9, "KMD Foreningsportalen"),
                    (10, "Frontdesk LTK Borgerservice"),
                    (11, "WinKAS"),
                    (12, "Date"),
                    (13, "DDF Opening hours"),
                    (14, "DDF Events Rolling"),
                    (15, "Calendar Events"),
                ],
                help_text=(
                    "Restricted slide type to grant this organisation. Open "
                    "slide types do not need a registration."
                ),
            ),
        ),
    ]

import django.db.models.deletion
from django.db import migrations, models


def check_every_group_has_a_branch(apps, schema_editor):
    """Fail with a fixable message rather than a bare NotNullViolation.

    A display website group has always been created under a branch, but the
    column allowed NULL, so an old or hand-edited row could still be missing one.
    Name those rows instead of letting Postgres reject the ALTER TABLE.
    """
    DisplayWebsiteGroup = apps.get_model("app", "DisplayWebsiteGroup")
    orphans = list(
        DisplayWebsiteGroup.objects.filter(branch__isnull=True).values_list(
            "pk", "name"
        )
    )
    if orphans:
        listed = ", ".join(f"#{pk} {name!r}" for pk, name in orphans)
        raise RuntimeError(
            "DisplayWebsiteGroup.branch is becoming required, but these groups "
            f"have no branch: {listed}. Give each one a branch (or delete it), "
            "then run the migration again."
        )


class Migration(migrations.Migration):

    dependencies = [
        ("app", "0073_remove_speedadmin_integration"),
    ]

    operations = [
        migrations.RunPython(
            check_every_group_has_a_branch,
            migrations.RunPython.noop,
            elidable=False,
        ),
        migrations.AlterField(
            model_name="displaywebsitegroup",
            name="branch",
            field=models.ForeignKey(
                on_delete=django.db.models.deletion.CASCADE,
                related_name="display_website_groups",
                to="app.branch",
            ),
        ),
    ]

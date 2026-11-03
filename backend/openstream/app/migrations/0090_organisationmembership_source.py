from django.conf import settings
from django.db import migrations, models


def remove_duplicate_memberships(apps, schema_editor):
    """Drop exact duplicates, which the old unique_together let through.

    It treated NULLs as distinct, so organisation-level rows (no suborg, no
    branch) could be stored twice. The new constraint does not.
    """
    OrganisationMembership = apps.get_model("app", "OrganisationMembership")
    seen = set()
    for membership in OrganisationMembership.objects.order_by("id"):
        key = (
            membership.user_id,
            membership.organisation_id,
            membership.suborganisation_id,
            membership.branch_id,
            membership.role,
        )
        if key in seen:
            membership.delete()
        else:
            seen.add(key)


class Migration(migrations.Migration):

    dependencies = [
        ("app", "0089_organisation_context_handler_managed"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.AlterUniqueTogether(
            name="organisationmembership",
            unique_together=set(),
        ),
        migrations.AddField(
            model_name="organisationmembership",
            name="source",
            field=models.CharField(
                choices=[("manual", "Manual"), ("context_handler", "KOMBIT")],
                default="manual",
                max_length=20,
            ),
        ),
        migrations.RunPython(remove_duplicate_memberships, migrations.RunPython.noop),
        migrations.AddConstraint(
            model_name="organisationmembership",
            constraint=models.UniqueConstraint(
                fields=(
                    "user",
                    "organisation",
                    "suborganisation",
                    "branch",
                    "role",
                    "source",
                ),
                name="unique_membership",
                nulls_distinct=False,
            ),
        ),
    ]

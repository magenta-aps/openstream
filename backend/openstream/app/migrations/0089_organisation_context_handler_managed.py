from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("app", "0088_suborganisation_branch_uuid_unique"),
    ]

    operations = [
        migrations.AddField(
            model_name="organisation",
            name="context_handler_managed",
            field=models.BooleanField(
                default=False,
                help_text=(
                    "Users sign in through KOMBIT's Context Handler and are "
                    "matched to this organisation by its organisation number "
                    "(CVR), which is then required."
                ),
            ),
        ),
        migrations.AddConstraint(
            model_name="organisation",
            constraint=models.CheckConstraint(
                condition=models.Q(("context_handler_managed", False))
                | (
                    models.Q(("organisation_number__isnull", False))
                    & ~models.Q(("organisation_number", ""))
                ),
                name="context_handler_org_has_organisation_number",
                violation_error_message=(
                    "A Context Handler managed organisation needs an "
                    "organisation number."
                ),
            ),
        ),
    ]

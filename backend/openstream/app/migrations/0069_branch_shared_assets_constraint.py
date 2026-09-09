from django.db import migrations, models


class Migration(migrations.Migration):

    # Added in its own migration so the unique index is created in a separate
    # transaction from the 0068 data migration (Postgres refuses to CREATE INDEX
    # in a transaction with pending trigger events from cascade deletes).
    dependencies = [
        ("app", "0068_branch_shared_assets"),
    ]

    operations = [
        migrations.AddConstraint(
            model_name="branch",
            constraint=models.UniqueConstraint(
                condition=models.Q(("is_shared_assets", True)),
                fields=("suborganisation",),
                name="unique_shared_assets_branch_per_suborganisation",
            ),
        ),
    ]

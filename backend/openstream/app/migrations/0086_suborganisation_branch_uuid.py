"""Add SubOrganisation.uuid and Branch.uuid, nullable for now.

Existing rows need a distinct UUID each, which a field default can't give them
(AddField evaluates it once for the whole table), so 0085 fills them in and
0086 makes the columns unique -- the same three-step pattern as CustomFont.uuid
in 0080-0082.
"""

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("app", "0085_organisation_organisation_number"),
    ]

    operations = [
        migrations.AddField(
            model_name="suborganisation",
            name="uuid",
            field=models.UUIDField(editable=False, null=True),
        ),
        migrations.AddField(
            model_name="branch",
            name="uuid",
            field=models.UUIDField(editable=False, null=True),
        ),
    ]

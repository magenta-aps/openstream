"""Add CustomFont.uuid, nullable for now.

Existing rows need a distinct UUID each, which a field default can't give them
(AddField evaluates it once for the whole table), so 0081 fills them in and
0082 makes the column unique -- the three-step pattern from Django's "Migrations
that add unique fields".
"""

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("app", "0079_strip_invisible_characters_from_names"),
    ]

    operations = [
        migrations.AddField(
            model_name="customfont",
            name="uuid",
            field=models.UUIDField(editable=False, null=True),
        ),
        migrations.AlterField(
            model_name="customfont",
            name="name",
            field=models.CharField(
                help_text="Display name of the font (e.g., 'Roboto Slab')",
                max_length=100,
            ),
        ),
    ]

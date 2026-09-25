import uuid

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("app", "0081_reference_custom_fonts_by_uuid"),
    ]

    operations = [
        migrations.AlterField(
            model_name="customfont",
            name="uuid",
            field=models.UUIDField(default=uuid.uuid4, editable=False, unique=True),
        ),
    ]

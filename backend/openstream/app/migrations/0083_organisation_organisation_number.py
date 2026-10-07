from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("app", "0082_customfont_uuid_unique"),
    ]

    operations = [
        migrations.AddField(
            model_name="organisation",
            name="organisation_number",
            field=models.CharField(
                blank=True,
                help_text="Official registration number, e.g. the CVR number.",
                max_length=64,
                null=True,
                unique=True,
            ),
        ),
    ]

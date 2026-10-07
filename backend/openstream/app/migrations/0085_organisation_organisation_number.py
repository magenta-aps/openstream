from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("app", "0084_alter_registeredslidetypes_slide_type_id"),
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

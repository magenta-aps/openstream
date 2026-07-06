from django.db import migrations


class Migration(migrations.Migration):

    dependencies = [
        ("app", "0043_customcolor_customfont_position"),
    ]

    operations = [
        migrations.AlterModelOptions(
            name="customcolor",
            options={"ordering": ["organisation", "position", "name"]},
        ),
        migrations.AlterModelOptions(
            name="customfont",
            options={
                "ordering": ["organisation", "position", "name"],
                "verbose_name": "Custom Font",
                "verbose_name_plural": "Custom Fonts",
            },
        ),
    ]

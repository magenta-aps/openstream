from django.db import migrations


class Migration(migrations.Migration):

    dependencies = [
        ("app", "0049_rename_camelcase_fields"),
    ]

    operations = [
        migrations.RenameField(
            model_name="globalslidetemplate",
            old_name="slideData",
            new_name="slide_data",
        ),
        migrations.RenameField(
            model_name="globalslidetemplate",
            old_name="previewWidth",
            new_name="preview_width",
        ),
        migrations.RenameField(
            model_name="globalslidetemplate",
            old_name="previewHeight",
            new_name="preview_height",
        ),
        migrations.RenameField(
            model_name="globalslidetemplate",
            old_name="isLegacy",
            new_name="is_legacy",
        ),
    ]

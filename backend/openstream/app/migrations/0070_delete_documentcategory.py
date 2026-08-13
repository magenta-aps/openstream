from django.db import migrations


class Migration(migrations.Migration):

    dependencies = [
        ("app", "0069_branch_shared_assets_constraint"),
    ]

    operations = [
        migrations.DeleteModel(
            name="DocumentCategory",
        ),
    ]

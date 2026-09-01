from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("app", "0070_delete_documentcategory"),
    ]

    operations = [
        migrations.AddField(
            model_name="userextended",
            name="kc_uuid",
            field=models.UUIDField(blank=True, null=True, unique=True),
        ),
    ]

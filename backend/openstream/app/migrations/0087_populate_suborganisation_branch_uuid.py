"""Give every existing SubOrganisation and Branch its own UUID."""

import uuid

from django.db import migrations


def populate_uuids(apps, schema_editor):
    for model_name in ("SubOrganisation", "Branch"):
        model = apps.get_model("app", model_name)
        for obj in model.objects.filter(uuid__isnull=True).only("pk"):
            model.objects.filter(pk=obj.pk).update(uuid=uuid.uuid4())


class Migration(migrations.Migration):

    dependencies = [
        ("app", "0086_suborganisation_branch_uuid"),
    ]

    operations = [
        migrations.RunPython(populate_uuids, migrations.RunPython.noop),
    ]

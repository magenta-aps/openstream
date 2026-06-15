# SPDX-FileCopyrightText: 2026 Magenta ApS <https://magenta.dk>
# SPDX-License-Identifier: AGPL-3.0-only

from django.db import migrations, models


def forwards(apps, schema_editor):
    """
    Consolidate the per-suborg hidden asset branches into a single visible
    "<Suborg> - Shared Assets" branch:
      - the existing "suborg_templates" branch becomes the shared-assets branch
        (flagged + renamed); its media is preserved in place,
      - the dev-only "suborg_media" branches are deleted,
      - any suborganisation without one gets a shared-assets branch created.
    """
    Branch = apps.get_model("app", "Branch")
    SubOrganisation = apps.get_model("app", "SubOrganisation")

    # Drop the throwaway suborg_media branches (never existed in production).
    Branch.objects.filter(name__iexact="suborg_media").delete()

    for suborg in SubOrganisation.objects.all():
        desired_name = f"{suborg.name} - Shared Assets"
        shared = suborg.branches.filter(name__iexact="suborg_templates").first()

        if shared is not None:
            shared.is_shared_assets = True
            # Only rename if the friendly name isn't already taken in this suborg.
            taken = (
                suborg.branches.filter(name=desired_name).exclude(pk=shared.pk).exists()
            )
            if not taken:
                shared.name = desired_name
            shared.save(update_fields=["is_shared_assets", "name"])
            continue

        # No suborg_templates branch -> create a shared-assets branch unless a
        # branch with the friendly name already exists (then just flag it).
        existing = suborg.branches.filter(name=desired_name).first()
        if existing is not None:
            existing.is_shared_assets = True
            existing.save(update_fields=["is_shared_assets"])
        else:
            Branch.objects.create(
                suborganisation=suborg,
                name=desired_name,
                is_shared_assets=True,
            )


def backwards(apps, schema_editor):
    """Best-effort reverse: rename shared-assets branches back to suborg_templates."""
    Branch = apps.get_model("app", "Branch")
    for branch in Branch.objects.filter(is_shared_assets=True):
        branch.is_shared_assets = False
        if (
            not Branch.objects.filter(
                suborganisation=branch.suborganisation, name="suborg_templates"
            )
            .exclude(pk=branch.pk)
            .exists()
        ):
            branch.name = "suborg_templates"
        branch.save(update_fields=["is_shared_assets", "name"])


class Migration(migrations.Migration):

    dependencies = [
        ("app", "0067_add_suborganisation_to_tags_categories"),
    ]

    operations = [
        migrations.AddField(
            model_name="branch",
            name="is_shared_assets",
            field=models.BooleanField(default=False),
        ),
        migrations.RunPython(forwards, backwards),
    ]

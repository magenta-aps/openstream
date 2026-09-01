# Copyright (C) 2026 Magenta ApS, https://magenta.dk.
# Contact: info@magenta.dk.

from django.core.management.base import BaseCommand, CommandError

from app.models import Organisation, RegisteredSlideTypes


class Command(BaseCommand):
    help = (
        "Register all available slide types for an organisation, so you don't "
        "have to add each one manually in the Django admin during development."
    )

    def add_arguments(self, parser):
        parser.add_argument(
            "uri_name",
            type=str,
            nargs="?",
            help="URI-safe name (slug) of the organisation to register slide types for",
        )
        parser.add_argument(
            "--all-organisations",
            action="store_true",
            help="Register all slide types for every organisation instead of a single one",
        )

    def handle(self, *args, **options):
        uri_name = options["uri_name"]
        all_organisations = options["all_organisations"]

        if all_organisations:
            organisations = Organisation.objects.all()
            if not organisations:
                raise CommandError("No organisations exist")
        elif uri_name:
            try:
                organisations = [Organisation.objects.get(uri_name=uri_name)]
            except Organisation.DoesNotExist:
                raise CommandError(
                    f"Organisation with uri_name='{uri_name}' does not exist"
                )
        else:
            raise CommandError(
                "Provide an organisation uri_name or use --all-organisations"
            )

        for org in organisations:
            created_count = 0
            for slide_type_id, _label in RegisteredSlideTypes.SlideType.choices:
                _, created = RegisteredSlideTypes.objects.get_or_create(
                    organisation=org, slide_type_id=slide_type_id
                )
                if created:
                    created_count += 1

            if created_count:
                self.stdout.write(
                    self.style.SUCCESS(
                        f"{org.name}: registered {created_count} new slide type(s)"
                    )
                )
            else:
                self.stdout.write(
                    self.style.NOTICE(f"{org.name}: all slide types already registered")
                )

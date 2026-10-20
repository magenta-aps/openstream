from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("app", "0083_document_file_max_length_and_title_nul"),
    ]

    operations = [
        migrations.AlterField(
            model_name="registeredslidetypes",
            name="slide_type_id",
            field=models.IntegerField(
                choices=[
                    (1, "DDF Events API"),
                    (3, "Newsfeed with Image"),
                    (4, "Dreambroker"),
                    (5, "Newsticker"),
                    (7, "Clock"),
                    (8, "DR Streams"),
                    (9, "KMD Foreningsportalen"),
                    (10, "Frontdesk LTK Borgerservice"),
                    (11, "WinKAS"),
                    (12, "Date"),
                    (13, "DDF Opening hours"),
                    (14, "DDF Events Rolling"),
                    (15, "Calendar Events"),
                    (16, "Countdown"),
                ],
                help_text=(
                    "Restricted slide type to grant this organisation. Open "
                    "slide types do not need a registration."
                ),
            ),
        ),
    ]

"""Serializers for scheduling content."""

from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from rest_framework import serializers

from app.models import (
    DisplayWebsiteGroup,
    EmergencySlideshow,
    RecurringScheduledContent,
    ScheduledContent,
)
from django.conf import settings

from app.permissions import branch_organisation_id
from app.utils import localize_wallclock

from .content import (
    SlideshowOverviewSerializer,
    SlideshowPlaylistOverviewSerializer,
)
from .screens import DisplayWebsiteGroupSerializer


def _validate_timezone_value(value):
    """Reject anything that is not a known IANA timezone name."""
    try:
        ZoneInfo(value)
    except (ZoneInfoNotFoundError, ValueError) as exc:
        raise serializers.ValidationError(
            f"'{value}' is not a valid IANA timezone."
        ) from exc
    return value


def _reject_combining_with_wayfinding(group, combine_with_default):
    """Scheduled content on a wayfinding group must override it.

    Wayfinding is interactive full-screen content, so it's never combined into
    a rotation with slideshows (WAYFINDING_SPEC.md §8.1).
    """
    if (
        group is not None
        and combine_with_default
        and group.default_wayfinding_system_id is not None
    ):
        raise serializers.ValidationError(
            {"combine_with_default": "Wayfinding can't be combined with other content."}
        )


def _reject_cross_org_content(group, slideshow, playlist):
    """Reject a slideshow/playlist from a different organisation than `group`.

    slideshow_id/playlist_id accept any pk (their querysets are not scoped to an
    organisation), while the views only ever check access to the display group.
    Without this, an admin of one organisation could link another organisation's
    slideshow onto their own group -- and read its full content back through the
    nested read serializer. Content is scoped to the group's organisation here;
    the tenant boundary, not the branch, is what matters.
    """
    content = slideshow if slideshow is not None else playlist
    if content is None or group is None:
        return
    if branch_organisation_id(content) != branch_organisation_id(group):
        raise serializers.ValidationError(
            "Content must belong to the same organisation as the display group."
        )


class ScheduledContentSerializer(serializers.ModelSerializer):
    slideshow = SlideshowOverviewSerializer(read_only=True)
    slideshow_id = serializers.PrimaryKeyRelatedField(
        queryset=ScheduledContent._meta.get_field(
            "slideshow"
        ).related_model.objects.all(),
        source="slideshow",
        write_only=True,
        allow_null=True,
        required=False,
    )
    playlist = SlideshowPlaylistOverviewSerializer(read_only=True)
    playlist_id = serializers.PrimaryKeyRelatedField(
        queryset=ScheduledContent._meta.get_field(
            "playlist"
        ).related_model.objects.all(),
        source="playlist",
        write_only=True,
        allow_null=True,
        required=False,
    )

    class Meta:
        model = ScheduledContent
        fields = "__all__"

    def validate_timezone(self, value):
        return _validate_timezone_value(value)

    def validate(self, data):
        from django.core.exceptions import ValidationError

        from app.services import validate_scheduled_content

        if self.instance:
            slideshow = data.get("slideshow", self.instance.slideshow)
            playlist = data.get("playlist", self.instance.playlist)
        else:
            slideshow = data.get("slideshow")
            playlist = data.get("playlist")

        if (slideshow is None and playlist is None) or (
            slideshow is not None and playlist is not None
        ):
            raise serializers.ValidationError(
                "Exactly one of slideshow or playlist must be set."
            )

        start_time = data.get(
            "start_time", self.instance.start_time if self.instance else None
        )
        end_time = data.get(
            "end_time", self.instance.end_time if self.instance else None
        )
        group = data.get(
            "display_website_group",
            self.instance.display_website_group if self.instance else None,
        )
        combine_with_default = data.get(
            "combine_with_default",
            self.instance.combine_with_default if self.instance else True,
        )
        tz_name = data.get(
            "timezone",
            self.instance.timezone if self.instance else settings.TIME_ZONE,
        )

        _reject_cross_org_content(group, slideshow, playlist)
        _reject_combining_with_wayfinding(group, combine_with_default)

        if start_time and end_time and group:
            # A wall-clock supplied in this request is expressed in the chosen
            # timezone, not the server timezone DRF assumed when parsing the naive
            # input. Re-localize it so the stored UTC instant is correct and write
            # the corrected value back. Values taken from the existing instance are
            # already correct absolute instants and must not be re-localized.
            if "start_time" in data:
                start_time = localize_wallclock(start_time, tz_name)
                data["start_time"] = start_time
            if "end_time" in data:
                end_time = localize_wallclock(end_time, tz_name)
                data["end_time"] = end_time

            try:
                validate_scheduled_content(
                    start_time,
                    end_time,
                    group,
                    combine_with_default,
                    instance_id=self.instance.pk if self.instance else None,
                )
            except ValidationError as exc:
                error_data = getattr(exc, "message_dict", exc)
                raise serializers.ValidationError(error_data) from exc

        return data


class RecurringScheduledContentSerializer(serializers.ModelSerializer):
    slideshow = SlideshowOverviewSerializer(read_only=True)
    slideshow_id = serializers.PrimaryKeyRelatedField(
        queryset=RecurringScheduledContent._meta.get_field(
            "slideshow"
        ).related_model.objects.all(),
        source="slideshow",
        write_only=True,
        allow_null=True,
        required=False,
    )
    playlist = SlideshowPlaylistOverviewSerializer(read_only=True)
    playlist_id = serializers.PrimaryKeyRelatedField(
        queryset=RecurringScheduledContent._meta.get_field(
            "playlist"
        ).related_model.objects.all(),
        source="playlist",
        write_only=True,
        allow_null=True,
        required=False,
    )
    weekday_display = serializers.CharField(
        source="get_weekday_display_name", read_only=True
    )

    class Meta:
        model = RecurringScheduledContent
        fields = "__all__"

    def validate_timezone(self, value):
        return _validate_timezone_value(value)

    def validate(self, data):
        from django.core.exceptions import ValidationError

        from app.services import validate_recurring_content

        if self.instance:
            slideshow = data.get("slideshow", self.instance.slideshow)
            playlist = data.get("playlist", self.instance.playlist)
        else:
            slideshow = data.get("slideshow")
            playlist = data.get("playlist")

        if (slideshow is None and playlist is None) or (
            slideshow is not None and playlist is not None
        ):
            raise serializers.ValidationError(
                "Exactly one of slideshow or playlist must be set."
            )

        weekday = data.get("weekday", self.instance.weekday if self.instance else None)
        start_time = data.get(
            "start_time", self.instance.start_time if self.instance else None
        )
        end_time = data.get(
            "end_time", self.instance.end_time if self.instance else None
        )
        group = data.get(
            "display_website_group",
            self.instance.display_website_group if self.instance else None,
        )
        active_from = data.get(
            "active_from", self.instance.active_from if self.instance else None
        )
        active_until = data.get(
            "active_until", self.instance.active_until if self.instance else None
        )
        combine_with_default = data.get(
            "combine_with_default",
            self.instance.combine_with_default if self.instance else True,
        )
        tz_name = data.get(
            "timezone",
            self.instance.timezone if self.instance else settings.TIME_ZONE,
        )

        _reject_cross_org_content(group, slideshow, playlist)
        _reject_combining_with_wayfinding(group, combine_with_default)

        if weekday is not None and start_time and end_time and group and active_from:
            try:
                validate_recurring_content(
                    weekday,
                    start_time,
                    end_time,
                    active_from,
                    active_until,
                    group,
                    combine_with_default,
                    tz_name,
                    instance_id=self.instance.pk if self.instance else None,
                )
            except ValidationError as exc:
                error_data = getattr(exc, "message_dict", exc)
                raise serializers.ValidationError(error_data) from exc

        return data


class EmergencySlideshowSerializer(serializers.ModelSerializer):
    slideshow = SlideshowOverviewSerializer(read_only=True)
    slideshow_id = serializers.PrimaryKeyRelatedField(
        queryset=EmergencySlideshow._meta.get_field(
            "slideshow"
        ).related_model.objects.all(),
        source="slideshow",
        write_only=True,
        required=False,
    )
    display_website_groups = DisplayWebsiteGroupSerializer(many=True, read_only=True)
    display_website_group_ids = serializers.PrimaryKeyRelatedField(
        queryset=DisplayWebsiteGroup.objects.all(),
        source="display_website_groups",
        write_only=True,
        many=True,
        allow_empty=False,
    )

    class Meta:
        model = EmergencySlideshow
        fields = [
            "id",
            "slideshow",
            "slideshow_id",
            "display_website_groups",
            "display_website_group_ids",
            "is_active",
        ]

    def validate(self, data):
        if self.instance is None and "slideshow" not in data:
            raise serializers.ValidationError("slideshow_id is required.")

        # The slideshow must belong to the same organisation as every display
        # group it covers; slideshow_id's queryset is not organisation-scoped,
        # so without this an admin could point an emergency at another
        # organisation's slideshow (and read it back through the nested
        # serializer). Groups sharing a branch is enforced separately in the
        # view; here we only guard the tenant boundary.
        slideshow = data.get("slideshow") or (
            self.instance.slideshow if self.instance else None
        )
        groups = data.get("display_website_groups")
        if groups is None and self.instance is not None:
            groups = list(self.instance.display_website_groups.all())
        if slideshow is not None and groups:
            content_org = branch_organisation_id(slideshow)
            if any(branch_organisation_id(g) != content_org for g in groups):
                raise serializers.ValidationError(
                    "Slideshow must belong to the same organisation as the "
                    "display groups."
                )

        return data

    def create(self, validated_data):
        groups = validated_data.pop("display_website_groups", [])
        instance = super().create(validated_data)
        instance.display_website_groups.set(groups)
        return instance

    def update(self, instance, validated_data):
        groups = validated_data.pop("display_website_groups", None)
        instance = super().update(instance, validated_data)
        if groups is not None:
            instance.display_website_groups.set(groups)
        return instance

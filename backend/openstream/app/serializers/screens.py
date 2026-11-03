"""Serializers for screen-related objects."""

from rest_framework import serializers

from app.models import (
    DisplayWebsite,
    DisplayWebsiteGroup,
    Slideshow,
    SlideshowPlaylist,
    WayfindingSystem,
    combined_scheduled_content_descriptions,
)

from .content import (
    NormalizedNameMixin,
    SlideshowOverviewSerializer,
    SlideshowPlaylistOverviewSerializer,
)


class DisplayWebsiteSerializer(serializers.ModelSerializer):
    class Meta:
        model = DisplayWebsite
        fields = "__all__"
        read_only_fields = ("branch",)


class DisplayWebsiteGroupSerializer(NormalizedNameMixin, serializers.ModelSerializer):
    default_slideshow = SlideshowOverviewSerializer(read_only=True)
    default_slideshow_id = serializers.PrimaryKeyRelatedField(
        queryset=Slideshow.objects.all(),
        source="default_slideshow",
        write_only=True,
        allow_null=True,
        required=False,
    )
    default_playlist = SlideshowPlaylistOverviewSerializer(read_only=True)
    default_playlist_id = serializers.PrimaryKeyRelatedField(
        queryset=SlideshowPlaylist.objects.all(),
        source="default_playlist",
        write_only=True,
        allow_null=True,
        required=False,
    )
    default_wayfinding_system = serializers.SerializerMethodField()
    default_wayfinding_system_id = serializers.PrimaryKeyRelatedField(
        queryset=WayfindingSystem.objects.all(),
        source="default_wayfinding_system",
        write_only=True,
        allow_null=True,
        required=False,
    )

    DEFAULT_CONTENT_FIELDS = (
        "default_slideshow",
        "default_playlist",
        "default_wayfinding_system",
    )

    class Meta:
        model = DisplayWebsiteGroup
        fields = "__all__"
        read_only_fields = ("branch",)

    def get_default_wayfinding_system(self, obj):
        system = obj.default_wayfinding_system
        return {"id": system.id, "name": system.name} if system else None

    def validate(self, data):
        fields = self.DEFAULT_CONTENT_FIELDS
        if self.instance:
            # Setting one kind of default content clears the others.
            chosen = [f for f in fields if f in data and data[f] is not None]
            if len(chosen) == 1:
                for field in fields:
                    if field != chosen[0] and field not in data:
                        data[field] = None
            values = {f: data.get(f, getattr(self.instance, f)) for f in fields}
        else:
            values = {f: data.get(f) for f in fields}

        if sum(value is not None for value in values.values()) != 1:
            raise serializers.ValidationError(
                "Exactly one of default_slideshow, default_playlist or "
                "default_wayfinding_system must be set."
            )

        system = values["default_wayfinding_system"]
        if system is not None and self.instance is not None:
            if system.branch_id != self.instance.branch_id:
                raise serializers.ValidationError(
                    {
                        "default_wayfinding_system_id": "The wayfinding system "
                        "must belong to the same branch as the group."
                    }
                )
            combined = combined_scheduled_content_descriptions(self.instance)
            if combined:
                raise serializers.ValidationError(
                    {
                        "default_wayfinding_system_id": "Wayfinding can't be "
                        "combined with other content. Switch these scheduled "
                        "entries to override first: " + "; ".join(combined)
                    }
                )
        return data

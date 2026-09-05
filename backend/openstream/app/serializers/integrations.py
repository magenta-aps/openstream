"""Serializers for integration-related models."""

from rest_framework import serializers

from app.models import RegisteredSlideTypes


class AllowedSlideTypeSerializer(serializers.Serializer):
    """
    Serializes a slide type an organisation is allowed to use.

    Covers both open slide types (available to everyone, no database row) and
    restricted ones granted through RegisteredSlideTypes, so the API exposes a
    single, uniform list.
    """

    slide_type_id = serializers.IntegerField()
    name = serializers.CharField()
    restricted = serializers.BooleanField()

    @classmethod
    def from_choice(cls, slide_type):
        return {
            "slide_type_id": int(slide_type),
            "name": slide_type.label,
            "restricted": slide_type in RegisteredSlideTypes.RESTRICTED_SLIDE_TYPES,
        }

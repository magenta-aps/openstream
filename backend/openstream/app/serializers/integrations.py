"""Serializers for integration-related models."""

from rest_framework import serializers

from app.models import RegisteredSlideTypes


class RegisteredSlideTypesSerializer(serializers.ModelSerializer):
    class Meta:
        model = RegisteredSlideTypes
        fields = [
            "id",
            "slide_type_id",
            "name",
            "description",
            "organisation",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["id", "organisation", "created_at", "updated_at"]

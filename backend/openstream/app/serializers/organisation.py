"""Serializers for organisation hierarchy objects."""

from rest_framework import serializers

from app.models import Branch, BranchURLCollectionItem, Organisation, SubOrganisation


class OrganisationSerializer(serializers.ModelSerializer):
    class Meta:
        model = Organisation
        fields = ["id", "name", "uri_name"]
        read_only_fields = ["uri_name"]


class OrganisationConfigSerializer(serializers.ModelSerializer):
    """
    The presentation settings the frontend's render path reads.

    Kept apart from OrganisationSerializer because that one is nested read-only
    in the content serializers, where an organisation's settings have no
    business riding along on every slideshow and playlist payload.

    Settings only, deliberately — no `name`, and nothing else identifying. This
    answers to a shared service key rather than to a member; frontend/README.md
    ("Server-side data") is where that constraint is argued out.
    """

    class Meta:
        model = Organisation
        fields = ["show_user_settings"]
        read_only_fields = fields


class BranchURLCollectionItemSerializer(serializers.ModelSerializer):
    class Meta:
        model = BranchURLCollectionItem
        fields = ["id", "branch", "url"]


class SubOrganisationSerializer(serializers.ModelSerializer):
    organisation = serializers.StringRelatedField(read_only=True)
    organisation_id = serializers.PrimaryKeyRelatedField(
        source="organisation", queryset=Organisation.objects.all(), write_only=True
    )
    organisation_uri_name = serializers.SerializerMethodField(read_only=True)

    class Meta:
        model = SubOrganisation
        fields = [
            "id",
            "name",
            "organisation",
            "organisation_id",
            "organisation_uri_name",
        ]

    def get_organisation_uri_name(self, obj):
        return obj.organisation.uri_name if obj.organisation_id else None


class BranchSerializer(serializers.ModelSerializer):
    """Basic serializer for Branch objects."""

    suborganisation = SubOrganisationSerializer(read_only=True)
    suborganisation_id = serializers.PrimaryKeyRelatedField(
        source="suborganisation",
        queryset=SubOrganisation.objects.all(),
        write_only=True,
    )

    class Meta:
        model = Branch
        fields = [
            "id",
            "name",
            "suborganisation",
            "suborganisation_id",
            "is_shared_assets",
        ]
        read_only_fields = ["is_shared_assets"]

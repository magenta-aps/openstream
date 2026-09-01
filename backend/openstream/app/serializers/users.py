"""Serializers for user accounts and memberships."""

from django.contrib.auth.models import User
from rest_framework import serializers

from app.models import OrganisationMembership, SubOrganisation

from .organisation import BranchSerializer


class OrganisationMembershipSerializer(serializers.ModelSerializer):
    """Expose organisation membership hierarchy fields."""

    class Meta:
        model = OrganisationMembership
        fields = ["id", "user", "organisation", "suborganisation", "branch", "role"]
        read_only_fields = ["id"]


class UserMembershipDetailSerializer(serializers.ModelSerializer):
    """Organisation membership with human-readable names."""

    organisation_name = serializers.SerializerMethodField()
    suborganisation_name = serializers.SerializerMethodField()
    branch_name = serializers.SerializerMethodField()

    class Meta:
        model = OrganisationMembership
        fields = [
            "id",
            "role",
            "organisation",
            "suborganisation",
            "branch",
            "organisation_name",
            "suborganisation_name",
            "branch_name",
        ]

    def get_organisation_name(self, obj):
        return obj.organisation.name if obj.organisation else None

    def get_suborganisation_name(self, obj):
        return obj.suborganisation.name if obj.suborganisation else None

    def get_branch_name(self, obj):
        return obj.branch.name if obj.branch else None


class SubOrganisationWithRoleSerializer(serializers.ModelSerializer):
    user_role = serializers.SerializerMethodField()
    organisation_name = serializers.SerializerMethodField()
    organisation_uri_name = serializers.SerializerMethodField()
    branches = serializers.SerializerMethodField()

    class Meta:
        model = SubOrganisation
        fields = [
            "id",
            "name",
            "organisation",
            "organisation_name",
            "organisation_uri_name",
            "user_role",
            "branches",
        ]

    def get_user_role(self, suborg):
        org_admin_org_ids = self.context.get("org_admin_org_ids", set())
        suborg_roles = self.context.get("suborg_roles", {})
        if suborg.organisation_id in org_admin_org_ids:
            return "org_admin"
        return suborg_roles.get(suborg.id)

    def get_organisation_name(self, suborg):
        return suborg.organisation.name

    def get_organisation_uri_name(self, suborg):
        return suborg.organisation.uri_name

    def get_branches(self, suborg):
        request = self.context.get("request")
        if not request:
            branches = suborg.branches.all()
        else:
            user_role = self.get_user_role(suborg)
            if user_role in ["org_admin", "suborg_admin"]:
                branches = suborg.branches.all()
            else:
                branches = suborg.branches.filter(memberships__user=request.user)
        return BranchSerializer(branches, many=True, context=self.context).data


class UserSerializer(serializers.ModelSerializer):
    """Basic user info (omits password)."""

    class Meta:
        model = User
        fields = ["id", "username", "email"]


class ShowUsernameAndEmailSerializer(serializers.ModelSerializer):
    """Read-only username + email.

    The declared fields this replaced were never reached: a hand-written
    `to_representation` returned the same two keys directly, and touching
    `.fields` would in fact have raised, because both declarations repeated
    `source=` with the field's own name. `id` was listed in `Meta.fields` but
    the override never emitted it, so it is not listed here either.
    """

    class Meta:
        model = User
        fields = ["username", "email"]
        read_only_fields = fields

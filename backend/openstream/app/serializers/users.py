"""Serializers for user accounts and memberships."""

from django.contrib.auth.models import User
from rest_framework import serializers

from app.models import OrganisationMembership, SubOrganisation
from osauth.utils import (
    display_name,
    identity_realm,
    offers_account_console,
    organisation_for_realm,
)

from .organisation import BranchSerializer


class OrganisationMembershipSerializer(serializers.ModelSerializer):
    """Expose organisation membership hierarchy fields."""

    class Meta:
        model = OrganisationMembership
        fields = [
            "id",
            "user",
            "organisation",
            "suborganisation",
            "branch",
            "role",
            "source",
        ]
        # Only the Context Handler sync creates KOMBIT memberships.
        read_only_fields = ["id", "source"]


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
            "source",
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
            "uuid",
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

    display_name = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = ["id", "username", "display_name", "email"]

    def get_display_name(self, user):
        return display_name(user)


class UserInfoSerializer(serializers.ModelSerializer):
    """The signed-in user's own account details, for the navbar.

    Read-only username and email, plus whether their identity offers
    self-service account management.

    No `id`: this answers "who am I and what may I do", and the caller's primary
    key is not part of either. Nothing that reads this endpoint has ever been
    served one.
    """

    display_name = serializers.SerializerMethodField()
    show_user_settings = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = ["username", "display_name", "email", "show_user_settings"]
        # A SerializerMethodField is read-only already, and DRF asserts if a
        # declared field is named here as well — hence the explicit two rather
        # than `fields`.
        read_only_fields = ["username", "email"]

    def get_display_name(self, user):
        return display_name(user)

    def get_show_user_settings(self, user):
        """Whether the organisation that issued this user's Keycloak identity
        offers the account console — not whichever organisation they happen to
        be browsing. A user can be a member of several organisations but has
        exactly one Keycloak session, so this is keyed on the organisation
        AccountConsoleAPIView would open the console in, and decided by the
        predicate that endpoint gates on.

        The one place the two part company: for an identity whose realm cannot
        be read at all, the endpoint falls back to the organisation in its own
        request, and there is nothing equivalent to fall back to here — the
        navbar is asking about a caller, not about a page. So this can be False
        for a caller the endpoint would still answer, hiding a console that
        would have opened.

        That is the harmless direction — a row that is absent rather than one
        that 404s — which is what makes it worth accepting rather than
        reconciling. Only one of the two ways to land there is even reachable
        from the render path: a caller with no Keycloak session at all has no
        access token to have asked with, but one whose stored id_token cannot
        be read did sign in through Keycloak and does carry the cookie.
        """
        return offers_account_console(organisation_for_realm(identity_realm(user)))

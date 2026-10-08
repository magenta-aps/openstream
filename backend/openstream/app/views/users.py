import logging

from django.conf import settings
from django.contrib.auth.models import User
from django.http import Http404
from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.generics import ListAPIView
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from app.models import (
    Organisation,
    UserExtended,
    OrganisationMembership,
)
from app.serializers import (
    UserSerializer,
    UserInfoSerializer,
    UserMembershipDetailSerializer,
    OrganisationMembershipSerializer,
)

from app.permissions import (
    get_organisation_from_identifier,
    user_is_super_admin,
)
from osauth.keycloak import KeycloakError
from osauth.utils import keycloak_org_roles, revoke_keycloak_org_roles

logger = logging.getLogger(__name__)


def _revoke_in_keycloak(target_user, realms_to_roles):
    """Strip Keycloak roles before the local memberships go.

    Removing a membership without this revokes nothing: the realm role survives
    and the next sign-in re-creates the membership from it, so the caller would
    report a success that quietly undoes itself.

    Keycloak is done first on purpose. If it fails, the memberships are still in
    place and the operator can retry; the reverse order would leave the person
    locally removed but able to sign straight back in with the role intact.
    Returns an error Response to return as-is, or None on success.
    """
    for realm, roles in realms_to_roles.items():
        try:
            revoke_keycloak_org_roles(target_user, realm, roles=roles)
        except KeycloakError as e:
            logger.error(
                "Keycloak role removal failed for '%s' in realm '%s': %s",
                target_user.username,
                realm,
                e,
            )
            return Response(
                {
                    "error": (
                        "Could not remove the user's roles in Keycloak. No "
                        "memberships were removed, but some Keycloak roles may "
                        "already have been. Retrying is safe and will finish the "
                        "job; until it succeeds the user keeps their access."
                    )
                },
                status=status.HTTP_502_BAD_GATEWAY,
            )
    return None


KOMBIT_MANAGED_ERROR = {
    "detail": (
        "This role comes from FK Adgangsstyring and is managed by the "
        "municipality in KOMBIT."
    )
}


class UserDetailAPIView(APIView):
    permission_classes = [IsAuthenticated]

    def delete(self, request, pk):
        target_user = get_object_or_404(User, pk=pk)

        if target_user == request.user:
            return Response(
                {"error": "You cannot remove yourself from organizations."}, status=403
            )

        # Super admins can delete users from any organization
        if user_is_super_admin(request.user):
            # Get all organizations where the target user has memberships
            admin_orgs = OrganisationMembership.objects.filter(
                user=target_user
            ).values_list("organisation_id", flat=True)
        else:
            # Get the orgs where the request.user is org_admin
            admin_orgs = OrganisationMembership.objects.filter(
                user=request.user, role="org_admin"
            ).values_list("organisation_id", flat=True)

        if not admin_orgs:
            if user_is_super_admin(request.user):
                error_msg = "No organizations found for the target user."
            else:
                error_msg = "You must be org_admin in at least one organization to perform this action."
            return Response(
                {"error": error_msg},
                status=403,
            )

        # Remove memberships for target_user in the appropriate organizations.
        # KOMBIT memberships stay: the municipality manages those.
        memberships_to_remove = OrganisationMembership.objects.filter(
            user=target_user,
            organisation_id__in=admin_orgs,
            source=OrganisationMembership.Source.MANUAL,
        )

        if not memberships_to_remove.exists():
            if user_is_super_admin(request.user):
                error_msg = (
                    f"User {target_user.username} is not a member of any organizations."
                )
            else:
                error_msg = f"User {target_user.username} is not a member of any organizations where you are admin."
            return Response(
                {"error": error_msg},
                status=403,
            )

        # Every realm the user is being removed from loses both organisation-level
        # roles — that is what "remove from the organisation" means. Suborg and
        # branch memberships go too, but Keycloak never knew about those.
        realms_to_roles = {
            org.uri_name: keycloak_org_roles()
            for org in Organisation.objects.filter(
                id__in=memberships_to_remove.values_list(
                    "organisation_id", flat=True
                ).distinct()
            )
        }
        error = _revoke_in_keycloak(target_user, realms_to_roles)
        if error:
            return error

        memberships_to_remove.delete()

        if user_is_super_admin(request.user):
            message = "User removed from all organizations."
        else:
            message = "User removed from organizations where you are admin."

        return Response(
            {"message": message},
            status=200,
        )


class UserInfoView(APIView):
    """The caller's own account details. Always about `request.user`, so it
    takes no identifier and there is nothing here to authorise beyond being
    signed in."""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        ser = UserInfoSerializer(request.user)
        return Response(ser.data, status=200)


class OrganisationUsersListAPIView(ListAPIView):
    """
    Lists all users in a given org.
    GET /api/organisations/<org_identifier>/users/
    """

    serializer_class = UserSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        org_identifier = self.kwargs["org_identifier"]
        organisation = get_organisation_from_identifier(org_identifier)
        if not organisation:
            raise Http404("Organisation not found.")

        # Ensure request.user is at least suborg_admin, org_admin in that org, or super_admin
        # For simplicity, let's say org_admin or super_admin can see all
        # or suborg_admin can see all users in the same org if we want that logic
        is_authorized = (
            user_is_super_admin(self.request.user)
            or OrganisationMembership.objects.filter(
                user=self.request.user, organisation=organisation, role="org_admin"
            ).exists()
        )
        if not is_authorized:
            # If you want suborg_admin to see the same, do a bigger check
            # For now, we only let org_admin see. So if not org_admin => empty
            return User.objects.none()

        return User.objects.filter(
            organisation_memberships__organisation=organisation
        ).distinct()


class MembershipAPIView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        """
        Get memberships for a specific user.
        Requires ?user=<user_id> parameter.

        Authorization:
        - Super admins can query any user's memberships
        - Org admins can query memberships for users in their organizations
        - Regular users can only query their own memberships
        """
        user_id = request.query_params.get("user")
        if not user_id:
            return Response(
                {"detail": "user parameter is required."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        # Convert user_id to int for comparison
        try:
            target_user_id = int(user_id)
        except ValueError:
            return Response(
                {"detail": "Invalid user_id format."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        # Check authorization
        if user_is_super_admin(request.user):
            # Super admins can query any user's memberships
            memberships = OrganisationMembership.objects.filter(user_id=target_user_id)
        elif request.user.id == target_user_id:
            # Users can always query their own memberships
            memberships = OrganisationMembership.objects.filter(user_id=target_user_id)
        else:
            # Check if requesting user is org_admin in any of the target user's organizations
            target_user_org_ids = OrganisationMembership.objects.filter(
                user_id=target_user_id
            ).values_list("organisation_id", flat=True)

            requesting_user_admin_org_ids = OrganisationMembership.objects.filter(
                user=request.user, role="org_admin"
            ).values_list("organisation_id", flat=True)

            # Check if there's any overlap
            common_orgs = set(target_user_org_ids) & set(requesting_user_admin_org_ids)

            if not common_orgs:
                return Response(
                    {"detail": "Not authorized to view this user's memberships."},
                    status=status.HTTP_403_FORBIDDEN,
                )

            # Only return memberships in organizations where the requesting user is org_admin
            memberships = OrganisationMembership.objects.filter(
                user_id=target_user_id, organisation_id__in=common_orgs
            )

        ser = UserMembershipDetailSerializer(memberships, many=True)
        return Response(ser.data, status=200)

    def post(self, request):
        data = request.data.copy()
        # Allow passing organisation as an identifier (id, uri_name, or name)
        org_input = data.get("organisation")
        if org_input is not None:
            # If a nested dict with 'id' was provided, prefer that
            if isinstance(org_input, dict) and "id" in org_input:
                data["organisation"] = org_input.get("id")
            else:
                org_obj = get_organisation_from_identifier(org_input)
                if not org_obj:
                    return Response({"error": "Organisation not found"}, status=400)
                data["organisation"] = org_obj.id

        ser = OrganisationMembershipSerializer(data=data)
        ser.is_valid(raise_exception=True)

        org_id = ser.validated_data["organisation"].id
        suborg = ser.validated_data.get("suborganisation", None)
        branch = ser.validated_data.get("branch", None)
        role = ser.validated_data["role"]

        if not self._can_manage_membership(request.user, org_id, suborg, branch, role):
            return Response({"detail": "Not allowed to create membership."}, status=403)

        new_mship = ser.save()
        return Response(OrganisationMembershipSerializer(new_mship).data, status=201)

    def _can_manage_membership(self, acting_user, org_id, suborg, branch, role):
        # If acting_user is super_admin => can manage any membership anywhere
        if user_is_super_admin(acting_user):
            return True

        # super_admin is a global, maintainer-only role. It is granted through
        # Keycloak onboarding, never through this endpoint, and it is not scoped
        # to an organisation (user_is_super_admin ignores `organisation`). A
        # tenant admin who could create one would escalate straight out of their
        # own organisation into every other, so only an existing super_admin —
        # handled above — may grant it. The scoped checks below deliberately
        # never see this role.
        if role == OrganisationMembership.Role.SUPER_ADMIN:
            return False

        # If acting_user is org_admin for org_id => can manage any membership in that org
        is_org_admin = OrganisationMembership.objects.filter(
            user=acting_user, organisation_id=org_id, role="org_admin"
        ).exists()
        if is_org_admin:
            # also ensure suborg/branch belongs to the same org
            if suborg and suborg.organisation_id != org_id:
                return False
            if branch and branch.suborganisation.organisation_id != org_id:
                return False
            return True

        # If suborg_admin => can manage suborg/branch memberships
        if suborg:
            # The suborg must belong to the organisation named on the
            # membership. Otherwise a suborg_admin could pair their own suborg
            # with a foreign organisation and grant themselves org-level access
            # to it (the `organisation` field is what downstream access checks
            # read). Mirrors the org_admin path above and the model invariant in
            # OrganisationMembership._validate_hierarchy_consistency; this just
            # returns a clean 403 rather than letting save() raise.
            if suborg.organisation_id != org_id:
                return False
            is_suborg_admin = OrganisationMembership.objects.filter(
                user=acting_user, suborganisation=suborg, role="suborg_admin"
            ).exists()
            if is_suborg_admin:
                # ensure branch (if any) belongs to suborg
                if branch and branch.suborganisation_id != suborg.id:
                    return False
                return True

        return False


class MembershipDetailAPIView(APIView):
    permission_classes = [IsAuthenticated]

    def _revoke_and_delete(self, mship):
        """Delete a membership, first removing its Keycloak role if it has one.

        Only organisation-level rows have a Keycloak counterpart: `org_admin`
        and `org_user` are the only roles Keycloak asserts, and the role sync
        only ever creates them org-level. `_validate_role_requirements`
        (`app/models.py:209`) pins `org_admin` there too, but not `org_user` —
        a suborg-scoped `org_user` row is creatable through the membership API.
        Skipping the Keycloak call for such a row is still right: the realm role
        belongs to the unscoped row, which this method does handle, and nothing
        re-creates a scoped one, so the local delete stands. Suborg and branch
        memberships are OpenStream's alone and need no Keycloak call at all.

        Returns an error Response to return as-is, or None once deleted.
        """
        keycloak_owned = (
            mship.organisation is not None
            and mship.suborganisation is None
            and mship.branch is None
            and mship.role in keycloak_org_roles()
        )
        if keycloak_owned:
            error = _revoke_in_keycloak(
                mship.user, {mship.organisation.uri_name: [mship.role]}
            )
            if error:
                return error

        mship.delete()
        return None

    def delete(self, request, pk):
        mship = get_object_or_404(OrganisationMembership, pk=pk)

        # Managed by the municipality in KOMBIT: the next Context Handler
        # sign-in would only bring it back.
        if mship.source == OrganisationMembership.Source.CONTEXT_HANDLER:
            return Response(KOMBIT_MANAGED_ERROR, status=403)
        # If you want the same checks as above:
        # i.e. _can_manage_membership(acting_user, mship.org, mship.suborg, etc.)
        # For brevity, let's allow super_admin, org_admin of that org or suborg_admin of that suborg:

        # super_admin can delete any membership
        if user_is_super_admin(request.user):
            return self._revoke_and_delete(mship) or Response(status=204)

        # The delete-side mirror of the create-side guard: super_admin is
        # maintainer-only, so a tenant admin must not be able to strip it (which
        # would let an org_admin lock the maintainers out of their own org).
        # Only a super_admin — handled above — may delete a super_admin row.
        if mship.role == OrganisationMembership.Role.SUPER_ADMIN:
            return Response({"detail": "Not allowed."}, status=403)

        if (
            mship.organisation
            and OrganisationMembership.objects.filter(
                user=request.user, organisation=mship.organisation, role="org_admin"
            ).exists()
        ):
            return self._revoke_and_delete(mship) or Response(status=204)

        if (
            mship.suborganisation
            and OrganisationMembership.objects.filter(
                user=request.user,
                suborganisation=mship.suborganisation,
                role="suborg_admin",
            ).exists()
        ):
            return self._revoke_and_delete(mship) or Response(status=204)

        return Response({"detail": "Not allowed."}, status=403)


class UserLanguagePreferenceView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        user_extended, _ = UserExtended.objects.get_or_create(user=request.user)
        return Response({"language_preference": user_extended.language_preference})

    def post(self, request):
        # get_or_create, not get_object_or_404: app.signals.create_user_extended
        # makes the row for every user created through the ORM, so this only has
        # to cover rows predating that signal or users created by a path that
        # skips signals.
        user_extended, _ = UserExtended.objects.get_or_create(user=request.user)
        language_code = request.data.get("language_preference")

        if not language_code:
            return Response(
                {"error": "Language preference is required."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        # Validate if the language code is supported by Django
        supported_languages = [lang_code for lang_code, lang_name in settings.LANGUAGES]
        if language_code not in supported_languages:
            return Response(
                {"error": f"Unsupported language code: {language_code}."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        user_extended.language_preference = language_code
        user_extended.save()
        return Response(
            {
                "message": "Language preference updated successfully.",
                "language_preference": language_code,
            },
            status=status.HTTP_200_OK,
        )

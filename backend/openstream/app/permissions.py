import secrets

from django.conf import settings
from django.core.exceptions import (
    ImproperlyConfigured,
    ValidationError as DjangoValidationError,
)
from django.shortcuts import get_object_or_404
from django.utils.text import slugify
from rest_framework.permissions import BasePermission
from rest_framework.response import Response
from app.models import (
    Organisation,
    SubOrganisation,
    Branch,
    OrganisationMembership,
    OrganisationAPIAccess,
    SlideshowPlayerAPIKey,
)


def user_is_super_admin(user):
    """Check if user has super_admin role"""
    return OrganisationMembership.objects.filter(user=user, role="super_admin").exists()


def get_orgs_from_user(user):
    """
    Every organisation the user holds a membership in.

    A user may be a member of more than one organisation, so this returns a
    queryset rather than picking one arbitrarily.

    Reading `organisation` alone is sufficient: OrganisationMembership.save()
    runs full_clean(), which requires an organisation on every role except
    super_admin, so suborg- and branch-scoped rows carry it too.
    """
    return Organisation.objects.filter(memberships__user=user).distinct()


def user_is_admin_in_org(user, org):
    """Check if user is org_admin in specific org OR super_admin"""
    if user_is_super_admin(user):
        return True
    return OrganisationMembership.objects.filter(
        user=user, organisation=org, role="org_admin"
    ).exists()


def user_can_manage_suborg(user, suborg):
    """
    Returns True if 'user' is org_admin for suborg's organisation,
    suborg_admin for that suborg, or super_admin, else False.
    """
    # super_admin can manage everything
    if user_is_super_admin(user):
        return True

    if OrganisationMembership.objects.filter(
        user=user, organisation=suborg.organisation, role="org_admin"
    ).exists():
        return True

    if OrganisationMembership.objects.filter(
        user=user, suborganisation=suborg, role="suborg_admin"
    ).exists():
        return True

    return False


def user_can_access_suborg(user, suborg):
    """
    Returns True if 'user' holds a membership at or under the suborganisation.

    The suborg-level analogue of user_can_access_branch, and wider than
    user_can_manage_suborg: on top of super_admin, org_admin and suborg_admin it
    admits branch-scoped members (branch_admin, employee) of any branch in the
    suborganisation. Its caller today is template reads — branch members build
    content from the suborg's templates — but the rule itself is about scope,
    not about templates.
    """
    if user_can_manage_suborg(user, suborg):
        return True

    return OrganisationMembership.objects.filter(
        user=user, branch__suborganisation=suborg
    ).exists()


def user_can_read_org_templates(user, org):
    """
    Returns True if 'user' may read the organisation's org-level templates.

    Writing them is org_admin-only (see user_is_admin_in_org); reading is one
    step wider, because a suborg_admin builds the suborg's templates from the
    org's templates and browses them as parents. Branch-scoped members are not
    admitted: they work from their suborg's templates, never from the org's
    (see user_can_access_suborg).
    """
    if user_is_admin_in_org(user, org):
        return True

    return OrganisationMembership.objects.filter(
        user=user, suborganisation__organisation=org, role="suborg_admin"
    ).exists()


def user_can_read_template(user, template):
    """
    Returns True if 'user' may read `template`, whichever scope it belongs to.

    Both template routes take a bare SlideTemplate pk, so either can be handed a
    row of either scope — the org-scope detail route is what the editor's
    template picker previews suborg rows through. The rule therefore follows the
    row, not the URL: suborg rows are readable by that suborg
    (user_can_access_suborg), org-level ones by the org's and its suborgs'
    admins (user_can_read_org_templates).
    """
    if template.suborganisation:
        return user_can_access_suborg(user, template.suborganisation)

    return user_can_read_org_templates(user, template.organisation)


def get_suborg_from_request(request):
    """
    Checks for 'suborg_id' in request.data or request.query_params,
    then verifies user is either org_admin of that org, suborg_admin
    for that specific suborg, or super_admin.
    """
    suborg_id = request.data.get("suborg_id") or request.query_params.get("suborg_id")
    if not suborg_id:
        raise ValueError("suborg_id is required.")

    suborg = get_object_or_404(SubOrganisation, id=suborg_id)

    # super_admin can access everything
    if user_is_super_admin(request.user):
        return suborg

    # org_admin check
    if OrganisationMembership.objects.filter(
        user=request.user, organisation=suborg.organisation, role="org_admin"
    ).exists():
        return suborg

    # suborg_admin check
    if OrganisationMembership.objects.filter(
        user=request.user, suborganisation=suborg, role="suborg_admin"
    ).exists():
        return suborg

    raise ValueError(
        f"User '{request.user.username}' is not org_admin, suborg_admin, or super_admin "
        f"for suborg_id={suborg_id}."
    )


def user_can_access_branch(user, branch):
    """
    Returns True if user is org_admin of the parent org, suborg_admin of the parent suborg,
    branch_admin/employee on that branch, or super_admin.
    """
    # super_admin can access everything
    if user_is_super_admin(user):
        return True

    # org_admin
    if OrganisationMembership.objects.filter(
        user=user, organisation=branch.suborganisation.organisation, role="org_admin"
    ).exists():
        return True

    # suborg_admin
    if OrganisationMembership.objects.filter(
        user=user, suborganisation=branch.suborganisation, role="suborg_admin"
    ).exists():
        return True

    # branch_admin or employee
    if OrganisationMembership.objects.filter(user=user, branch=branch).exists():
        return True

    return False


def get_branch_from_request(request):
    """
    Checks for 'branch_id' in request.data or request.query_params,
    then verifies the user is org_admin of the branch's org, or
    suborg_admin of the branch's suborg, or branch_admin / employee
    for that exact branch, or super_admin.
    """
    branch_id = request.data.get("branch_id") or request.query_params.get("branch_id")
    if not branch_id:
        raise ValueError("branch_id is required.")

    branch = get_object_or_404(Branch, id=branch_id)

    # super_admin can access everything
    if user_is_super_admin(request.user):
        return branch

    # org_admin
    if OrganisationMembership.objects.filter(
        user=request.user,
        organisation=branch.suborganisation.organisation,
        role="org_admin",
    ).exists():
        return branch

    # suborg_admin
    if OrganisationMembership.objects.filter(
        user=request.user, suborganisation=branch.suborganisation, role="suborg_admin"
    ).exists():
        return branch

    # branch_admin or employee for that branch
    if OrganisationMembership.objects.filter(user=request.user, branch=branch).exists():
        return branch

    raise ValueError(
        f"User '{request.user.username}' does not have permission to access branch_id={branch_id}."
    )


def check_api_access(user, api_name):
    """
    Check if any organisation the user belongs to has access to the specified API.
    Returns True if access is granted, False otherwise.

    The integration endpoints guarded by this check are not org-scoped — they
    return the whole third-party dataset — so a user is entitled to the
    integration if any of their organisations has it enabled.

    Args:
        user: The user making the request
        api_name: The API name to check (e.g., 'winkas', 'kmd')

    Returns:
        bool: True if access is granted, False otherwise
    """
    # The integration views are AllowAny, so unauthenticated requests reach
    # this with an AnonymousUser, which cannot be used in a membership lookup.
    if not (user and user.is_authenticated):
        return False

    # Super admin always has access
    if user_is_super_admin(user):
        return True

    return OrganisationAPIAccess.objects.filter(
        organisation__in=get_orgs_from_user(user),
        api_name=api_name,
        is_active=True,
    ).exists()


INTEGRATION_DISPLAY_NAMES = {
    "kmd": "KMD",
    "winkas": "WinKAS",
}


def authorise_integration_request(request, api_name):
    """
    Authorise a request for the third-party integration `api_name`.

    Accepts either a branch-scoped X-API-KEY (used by the slideshow players,
    which have no user) or an authenticated user. Either way access requires an
    active OrganisationAPIAccess row for the resolved organisation.

    Args:
        request: The DRF request object
        api_name: The API name to check (e.g. 'winkas', 'kmd')

    Returns:
        Response or None: an error Response if access is denied, None if allowed
    """
    label = INTEGRATION_DISPLAY_NAMES.get(api_name, api_name)
    no_access = Response(
        {"error": f"Your organisation does not have access to {label} API"},
        status=403,
    )

    api_key_value = request.headers.get("X-API-KEY")
    if api_key_value:
        invalid_key = Response({"error": "Invalid or inactive API key."}, status=403)
        try:
            key_obj = SlideshowPlayerAPIKey.objects.filter(
                key=api_key_value, is_active=True
            ).first()
        except (DjangoValidationError, ValueError):
            # `key` is a UUIDField, so a malformed header can never match.
            return invalid_key
        if not key_obj:
            return invalid_key

        # API keys are always branch-scoped (SlideshowPlayerAPIKey.branch)
        org = key_obj.branch.suborganisation.organisation
        if not OrganisationAPIAccess.objects.filter(
            organisation=org, api_name=api_name, is_active=True
        ).exists():
            return no_access
        return None

    if not check_api_access(request.user, api_name):
        return no_access

    return None


def get_organisation_from_identifier(identifier):
    """Resolve an organisation by numeric id, URI name, or legacy display name."""
    if identifier is None:
        return None

    if isinstance(identifier, Organisation):
        return identifier

    # Normalise to string for downstream checks
    value = str(identifier).strip()
    if not value:
        return None

    if value.isdigit():
        try:
            return Organisation.objects.get(pk=int(value))
        except Organisation.DoesNotExist:
            return None

    slug_candidate = slugify(value)
    slug_lookups = []

    if slug_candidate:
        slug_lookups.append({"uri_name": slug_candidate})

    # Legacy casing support for already-normalised slugs
    slug_lookups.append({"uri_name": value.lower()})
    # Final fallback to the human readable name (case-insensitive)
    slug_lookups.append({"name__iexact": value})

    for lookup in slug_lookups:
        try:
            return Organisation.objects.get(**lookup)
        except Organisation.DoesNotExist:
            continue

    return None


def branch_organisation_id(obj):
    """The organisation id that owns a branch-scoped row, or None.

    Content (Slideshow, SlideshowPlaylist) and containers (DisplayWebsiteGroup)
    are all owned at the branch level; the organisation is
    branch.suborganisation.organisation. A Branch may be passed directly. This
    is the tenant key used to check that a referenced slideshow/playlist belongs
    to the same organisation as the group/branch being written to -- the scope
    the scheduling/emergency/display-group serializers' slideshow_id/playlist_id
    querysets (Slideshow.objects.all()) do not enforce on their own.

    None is returned when the organisation cannot be resolved (e.g. a branchless
    row); callers treat that as "not the same organisation" and reject, since an
    unownable row must not be attachable across a tenant boundary.
    """
    branch = obj if isinstance(obj, Branch) else getattr(obj, "branch", None)
    suborg = getattr(branch, "suborganisation", None)
    return getattr(suborg, "organisation_id", None)


def user_belongs_to_organisation(user, organisation):
    """
    Returns True if the user has any membership (org_admin, suborg_admin,
    branch_admin, employee, etc.) in the given organisation, or is super_admin.
    """
    # Super admin has access to all organisations
    if user_is_super_admin(user):
        return True

    return OrganisationMembership.objects.filter(
        user=user, organisation=organisation
    ).exists()


###############################################################################
# Helper Functions for Branch Authentication
###############################################################################


def validate_api_key_for_branch(api_key_value, branch):
    """
    Validates that an API key is active and authorized for the given branch.

    Args:
        api_key_value: The API key string from the X-API-KEY header
        branch: The Branch object to validate access for

    Returns:
        tuple: (is_valid: bool, error_response: Response or None)
    """
    if not api_key_value:
        return False, None

    key_obj = SlideshowPlayerAPIKey.objects.filter(
        key=api_key_value, is_active=True
    ).first()

    if not key_obj:
        return False, Response({"detail": "Invalid or inactive API key."}, status=403)

    # API keys are always branch-scoped (SlideshowPlayerAPIKey.branch)
    if key_obj.branch != branch:
        return False, Response(
            {"detail": "API key not valid for this branch."}, status=403
        )

    return True, None


def authenticate_for_branch(request, branch):
    """
    Authenticates a request for a specific branch using either API key or user auth.

    Args:
        request: The DRF request object
        branch: The Branch object to authenticate for

    Returns:
        Response or None: Returns an error Response if authentication fails, None if successful
    """
    api_key_value = request.headers.get("X-API-KEY")

    if api_key_value:
        is_valid, error_response = validate_api_key_for_branch(api_key_value, branch)
        if not is_valid:
            return error_response
    else:
        # User authentication
        if not request.user or not request.user.is_authenticated:
            return Response({"detail": "Authentication required."}, status=401)
        if not user_can_access_branch(request.user, branch):
            return Response({"detail": "Not allowed."}, status=403)

    return None


def get_branch_and_authenticate(request, branch_id_param="branch_id"):
    """
    Gets a branch by ID and authenticates the request for that branch.

    Args:
        request: The DRF request object
        branch_id_param: The query parameter name for the branch ID (default: "branch_id")

    Returns:
        tuple: (branch: Branch or None, error_response: Response or None)
    """
    branch_id = request.query_params.get(branch_id_param)
    if not branch_id:
        return None, Response({"detail": f"{branch_id_param} is required."}, status=400)

    branch = get_object_or_404(Branch, id=branch_id)
    auth_error = authenticate_for_branch(request, branch)

    if auth_error:
        return None, auth_error

    return branch, None


def handle_branch_request(request_func):
    """
    Decorator to handle branch authentication in views.
    Extracts branch from request and validates access.

    Usage:
        @handle_branch_request
        def get(self, request, branch):
            # branch is already validated
            pass
    """

    def wrapper(self, request, *args, **kwargs):
        try:
            branch = get_branch_from_request(request)
        except ValueError as e:
            return Response({"detail": str(e)}, status=403)
        return request_func(self, request, branch, *args, **kwargs)

    return wrapper


###############################################################################
# Django Rest Framework Permission Classes
###############################################################################


class CanAccessBranch(BasePermission):
    """
    Permission class that checks if user can access a specific branch.
    User must be org_admin, suborg_admin, branch_admin, employee, or super_admin.
    """

    def has_permission(self, request, view):
        if not (request.user and request.user.is_authenticated):
            return False

        if user_is_super_admin(request.user):
            return True

        branch = self._get_branch(request, view)
        if not branch:
            return False

        return user_can_access_branch(request.user, branch)

    def has_object_permission(self, request, view, obj):
        """Check permission for a specific Branch object."""
        if not (request.user and request.user.is_authenticated):
            return False

        if user_is_super_admin(request.user):
            return True

        # obj should be a Branch or have a branch attribute
        if isinstance(obj, Branch):
            return user_can_access_branch(request.user, obj)

        if hasattr(obj, "branch"):
            return user_can_access_branch(request.user, obj.branch)

        return False

    def _get_branch(self, request, view):
        """Helper to extract branch from various sources."""
        if hasattr(view, "get_branch"):
            return view.get_branch()

        # Check for branch_id in various places
        branch_id = (
            request.query_params.get("branch_id")
            or request.data.get("branch_id")
            or view.kwargs.get("branch_id")
        )

        if branch_id:
            try:
                return Branch.objects.get(id=branch_id)
            except Branch.DoesNotExist:
                return None

        # Check for pk if this is a detail view on Branch
        pk = view.kwargs.get("pk")
        if pk:
            if hasattr(view, "get_object"):
                try:
                    obj = view.get_object()
                except Exception:
                    obj = None
                if isinstance(obj, Branch):
                    return obj
                if hasattr(obj, "branch"):
                    return obj.branch

            try:
                return Branch.objects.get(id=pk)
            except Branch.DoesNotExist:
                return None

        return None


class HasServiceKey(BasePermission):
    """
    Base for the service-to-service permissions.

    A subclass names the header it reads and the setting holding the secret it
    must match; the comparison itself is the same either way. An unset secret
    fails closed rather than admitting every request.
    """

    header = None
    setting_name = None

    def __init_subclass__(cls, **kwargs):
        # Checked once at import, not on every request through every permission.
        # A subclass that forgot one of these is a coding error, and letting
        # getattr(settings, None) surface as a TypeError from inside a permission
        # check points nowhere near the mistake.
        super().__init_subclass__(**kwargs)

        if not cls.header or not cls.setting_name:
            raise ImproperlyConfigured(
                f"{cls.__name__} must set both header and setting_name."
            )

    def has_permission(self, request, view):
        expected = getattr(settings, self.setting_name)
        provided = request.headers.get(self.header)
        if not expected or not provided:
            return False
        # Constant-time compare to avoid leaking the key via timing.
        return secrets.compare_digest(str(provided), str(expected))


class HasCollabServerKey(HasServiceKey):
    """
    Service-to-service permission for the collab-server sidecar.

    Used by the sidecar's write-back / seed endpoints, which act on behalf of
    the collaborative session rather than an individual authenticated user.
    """

    header = "X-COLLAB-KEY"
    setting_name = "COLLAB_SERVER_API_KEY"


class HasFrontendServerKey(HasServiceKey):
    """
    Service-to-service permission for the frontend's Express render path.

    Used by the endpoints server-side rendering reads before a page is sent:
    what they return belongs to the organisation in the URL rather than to
    whoever is looking at it, so the renderer authenticates as itself rather
    than borrowing the caller's token. frontend/README.md ("Server-side data")
    is where that trade-off is argued out.
    """

    header = "X-FRONTEND-KEY"
    setting_name = "FRONTEND_SERVER_API_KEY"


class HasAPIKeyOrIsAuthenticated(BasePermission):
    """
    Permission class that allows access via valid API key or user authentication.
    API key is checked via X-API-KEY header.
    """

    def has_permission(self, request, view):
        # Check for API key authentication
        api_key_value = request.headers.get("X-API-KEY")
        if api_key_value:
            try:
                api_key_obj = SlideshowPlayerAPIKey.objects.get(
                    key=api_key_value, is_active=True
                )
                # Store the API key object in request for later use
                request.api_key_obj = api_key_obj
                return True
            except SlideshowPlayerAPIKey.DoesNotExist:
                pass

        # Fall back to user authentication
        return request.user and request.user.is_authenticated


class CanManageBranchAPIKey(BasePermission):
    """
    Permission class for managing branch API keys.
    User must be org_admin, suborg_admin, or super_admin for the branch.
    """

    def has_permission(self, request, view):
        if not (request.user and request.user.is_authenticated):
            return False

        if user_is_super_admin(request.user):
            return True

        branch = self._get_branch(request, view)
        if not branch:
            return False

        # Check if user is org_admin
        is_org_admin = OrganisationMembership.objects.filter(
            user=request.user,
            organisation=branch.suborganisation.organisation,
            role="org_admin",
        ).exists()

        # Check if user is suborg_admin
        is_suborg_admin = OrganisationMembership.objects.filter(
            user=request.user,
            suborganisation=branch.suborganisation,
            role="suborg_admin",
        ).exists()

        return is_org_admin or is_suborg_admin

    def _get_branch(self, request, view):
        """Helper to extract branch from request."""
        if hasattr(view, "get_branch"):
            return view.get_branch()

        branch_id = request.query_params.get("branch_id") or request.data.get(
            "branch_id"
        )
        if branch_id:
            try:
                return Branch.objects.get(id=branch_id)
            except Branch.DoesNotExist:
                return None

        return None

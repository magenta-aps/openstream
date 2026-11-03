import logging
from urllib.parse import urlencode, urlparse
from django.conf import settings
from django.http import Http404
from django.shortcuts import get_object_or_404, redirect
from app.models import Organisation, User
from rest_framework import exceptions
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from osauth.utils import (
    configure_keycloak_session,
    context_handler_memberships,
    create_local_user,
    identity_realm,
    match_local_user,
    mirror_keycloak_identity,
    offers_account_console,
    organisation_for_realm,
    parse_context_handler_privileges,
    parse_kc_sso_privilege_list,
    sync_keycloak_privilege_list_org_memberships,
    sync_context_handler_memberships,
    sync_keycloak_realm_roles_org_memberships,
)
from osauth.models import KeycloakSession
from osauth.errors import handle_keycloak_error
from osauth.keycloak import (
    KeycloakClient,
    KeycloakError,
    kc_client_from_settings,
    realm_from_token,
)
from osauth.serializers import (
    AccountConsoleResponseSerializer,
    SignOutResponseSerializer,
)

logger = logging.getLogger(__name__)


def _get_org_helper(request: Request):
    org_realm = request.GET.get("org")
    if not org_realm:
        raise exceptions.APIException("Missing org_realm")
    return get_object_or_404(Organisation, uri_name=org_realm)


def _keycloak_sign_in_redirect(request: Request, realm: str, callback_path: str):
    """Send the browser to `realm`'s login, to come back to `callback_path`."""
    kc_client = KeycloakClient(
        host=settings.KEYCLOAK_HOST,
        port=settings.KEYCLOAK_PORT,
        realm=realm,
        client_id=settings.KEYCLOAK_CLIENT_ID,
        scheme=settings.KEYCLOAK_SCHEME,
    )

    params = {
        "client_id": kc_client.client_id,
        "response_type": "code",
        "scope": "openid email profile",
        "redirect_uri": request.build_absolute_uri(callback_path),
    }

    return redirect(
        f"{kc_client.url_realm()}/protocol/openid-connect/auth?{urlencode(params)}"
    )


class SignInViewAPIView(APIView):
    """Direct Login: sign in through the organisation's own realm."""

    def get(self, request: Request):
        org_realm = request.GET.get("org")
        if not org_realm:
            raise exceptions.APIException("Missing org_realm")

        # Old /<org>/sign-in links of a Context Handler organisation go to
        # FK Adgangsstyring, the only sign-in it accepts.
        if Organisation.objects.filter(
            uri_name=org_realm, context_handler_managed=True
        ).exists():
            return _keycloak_sign_in_redirect(
                request,
                settings.KEYCLOAK_CONTEXT_HANDLER_REALM,
                "/auth/code/context-handler/",
            )

        return _keycloak_sign_in_redirect(
            request, org_realm, f"/auth/code/?{urlencode({'org': org_realm})}"
        )


class SignInOrganisationsAPIView(APIView):
    """The organisations offered under Direct Login on the landing page.

    Public, since it is read before anyone has signed in, so it exposes only
    what the list shows: the name, and the uri_name the sign-in goes to. Only
    organisations with a realm of their own are listed. A Context Handler
    managed organisation has none, and its users sign in through FK
    Adgangsstyring instead.
    """

    permission_classes = [AllowAny]
    # A stale token in the browser must not turn this public read into a 401.
    authentication_classes = []

    def get(self, request: Request):
        organisations = (
            Organisation.objects.filter(context_handler_managed=False)
            .order_by("name")
            .values("name", "uri_name")
        )
        return Response(list(organisations))


class ContextHandlerSignInAPIView(APIView):
    """FK Adgangsstyring: sign in through the shared Context Handler realm.

    The realm comes from settings and never from the request, so nothing a
    caller sends can choose which realm's payload is treated as Context
    Handler's (DESIGN.md, "Trust model").
    """

    permission_classes = [AllowAny]
    authentication_classes = []

    def get(self, request: Request):
        return _keycloak_sign_in_redirect(
            request,
            settings.KEYCLOAK_CONTEXT_HANDLER_REALM,
            "/auth/code/context-handler/",
        )


class ContextHandlerAuthCodeAPIView(APIView):
    """Callback for the FK Adgangsstyring sign-in.

    Each PrivilegeGroup's `Scope` CVR picks a Context Handler managed
    organisation, and the group's role and constraints become memberships there
    (`context_handler_memberships`), replacing whatever the user held in
    Context Handler organisations before (`sync_context_handler_memberships`).
    """

    permission_classes = [AllowAny]
    authentication_classes = []

    def get(self, request: Request):
        code = request.GET.get("code")
        if not code:
            raise exceptions.APIException("Missing SSO authorization code")

        kc_client = KeycloakClient(
            host=settings.KEYCLOAK_INTERNAL_HOST,
            port=settings.KEYCLOAK_PORT,
            realm=settings.KEYCLOAK_CONTEXT_HANDLER_REALM,
            client_id=settings.KEYCLOAK_CLIENT_ID,
            scheme=settings.KEYCLOAK_SCHEME,
        )
        try:
            keycloak_token = kc_client.token_from_code(
                code,
                redirect_uri=request.build_absolute_uri("/auth/code/context-handler/"),
            )
        except KeycloakError as e:
            handle_keycloak_error(e)
        keycloak_user_info = kc_client.user_info(keycloak_token.access_token)

        groups = (
            parse_context_handler_privileges(keycloak_user_info.sso_privilege_list)
            if keycloak_user_info.sso_privilege_list
            else []
        )
        memberships_by_org = {}
        for org in Organisation.objects.filter(
            context_handler_managed=True,
            organisation_number__in={group.cvr for group in groups},
        ).order_by("name"):
            memberships = context_handler_memberships(org, groups)
            if memberships:
                memberships_by_org[org] = memberships
        if not memberships_by_org:
            # Offboarded on the municipality's side: drop what they held.
            django_user = User.objects.filter(
                userextended__kc_uuid=keycloak_user_info.sub
            ).first()
            if django_user:
                sync_context_handler_memberships(django_user, {})
            params = urlencode({"sign_in_error": "context_handler_no_access"})
            return redirect(f"{settings.FRONTEND_HOST}/?{params}")
        organisations = list(memberships_by_org)

        django_user = match_local_user(keycloak_user_info, organisations[0])
        if not django_user:
            django_user = create_local_user(keycloak_user_info, organisations[0])
        else:
            mirror_keycloak_identity(django_user, keycloak_user_info)
        sync_context_handler_memberships(django_user, memberships_by_org)

        return _signed_in_redirect(django_user, keycloak_token, organisations[0])


def _return_url_helper(request: Request, org: Organisation) -> str:
    """Where Keycloak should offer to send the user back to.

    The value ends up as a redirect target, so only URLs on our own frontend are
    accepted — otherwise this endpoint would be an open redirect. Anything else
    (including a missing parameter) falls back to the organisation's landing page.
    """
    default = f"{settings.FRONTEND_HOST}/{org.uri_name}/select-organisation"

    requested = request.GET.get("return_to")
    if not requested:
        return default

    frontend = urlparse(settings.FRONTEND_HOST)
    candidate = urlparse(requested)
    if (candidate.scheme, candidate.netloc) != (frontend.scheme, frontend.netloc):
        logger.warning("Ignoring off-site account-console return_to: %s", requested)
        return default

    return requested


class AccountConsoleAPIView(APIView):
    """Hand back the URL of the user's Keycloak account console.

    Credentials live in Keycloak, not Django, so password changes belong in
    Keycloak's own account console rather than in an OpenStream form. The
    deep link targets the "signing in" section; Keycloak falls back to the
    console home if the fragment is unknown to its account theme.

    The console is the one in the realm that issued the user's token, and not
    the one belonging to the organisation on screen. Those are the same realm
    for almost everyone, and different for a user with memberships in two
    organisations: an organisation *is* a realm, so their one Keycloak identity
    lives in the realm they signed in to, and Change Organisation can leave them
    viewing the other one. Sending them to that realm's console offered them the
    sign-in of a realm that has never heard of their account, to manage
    credentials it does not hold. Same reasoning as SignOutAPIView, which is
    where realm_from_token is explained; `org` is the fallback here too, for a
    token whose issuer cannot be read.

    Answering with a URL rather than a redirect is what makes that possible: the
    realm can only be read off the stored token, which means knowing who is
    asking, and a plain <a href> to this endpoint carries no Authorization
    header. The caller fetches the URL with its token and navigates, exactly as
    sign-out does.

    `referrer`/`referrer_uri` are what make Keycloak render a link back to
    OpenStream, so the user is not stranded in the console. Keycloak only
    honours a referrer_uri that matches the named client's valid redirect URIs
    (the OpenStream client allows the whole frontend origin) and silently drops
    the link otherwise. The return trip goes to the organisation being viewed,
    which is where the user was, and not to the one that issued the token.

    Gated on show_user_settings, and on the same organisation the realm above
    resolves to rather than the one being viewed: it is the organisation that
    issued the identity which holds the credentials, and so the one whose say
    it is whether they are self-managed. Hiding the navbar row alone would
    leave this reachable by URL. Note what the gate does and does not do — it
    closes OpenStream's route to the console, not the console, which Keycloak
    goes on serving to anyone who knows its URL until a realm setting says
    otherwise.
    """

    permission_classes = [IsAuthenticated]

    def get(self, request: Request):
        org = _get_org_helper(request)

        # A user signed in through Keycloak has a token naming their realm; one
        # signed in some other way (a Django superuser, say) has none, and falls
        # back to the organisation in the request.
        realm = identity_realm(request.user)

        if realm is None:
            identity_org, realm = org, org.uri_name
        else:
            # The organisation this realm belongs to may differ from `org` (the
            # one being viewed), so resolve it: the gate below has to be the
            # organisation whose console is about to open, not the one on screen.
            # A real realm that no Organisation claims must not fall back to
            # `org` either — an unmapped identity has no policy that could have
            # approved this — which is what None here goes on to close.
            identity_org = organisation_for_realm(realm)

            if identity_org is None:
                # The one way to reach the 404 below that means misconfiguration
                # rather than policy: Keycloak minted this token in a realm that
                # has no Organisation here. Said out loud because the refusal
                # itself is indistinguishable from an ordinary opt-out — a realm
                # that drifted out of step with its organisation would otherwise
                # present as "the console 404s" for everyone in it, with nothing
                # in the log to separate it from a setting someone meant to turn
                # off.
                logger.warning(
                    "No organisation for realm %s: refusing the account console "
                    "for user %s",
                    realm,
                    request.user.pk,
                )

        if not offers_account_console(identity_org):
            # The navbar omits the row that points here, but this endpoint takes
            # its organisation from a query parameter and is reachable by URL. An
            # organisation that turned credential self-service off has to have it
            # off here too, or the setting was never more than cosmetic. Same
            # predicate the navbar decides on, so the row cannot promise what
            # this refuses.
            #
            # "this account" rather than "this organisation": the organisation
            # this closes over is the caller's own and not the one they named in
            # the request, and one of the three ways to arrive here — a realm no
            # Organisation claims — has no organisation behind it to name.
            raise Http404("Account console is not available for this account.")

        kc_client = kc_client_from_settings(realm)

        params = urlencode(
            {
                "referrer": kc_client.client_id,
                "referrer_uri": _return_url_helper(request, org),
            }
        )

        serializer = AccountConsoleResponseSerializer(
            instance={
                "redirect_url": (
                    f"{kc_client.url_realm()}/account/?{params}#/security/signingin"
                ),
            },
            context={"request": request},
        )

        return Response(serializer.data, status=200)


class AuthCodeAPIView(APIView):
    def get(self, request: Request):
        org = _get_org_helper(request)
        # A Context Handler organisation accepts only Context Handler sign-ins
        # (DESIGN.md, "Trust model"), never one from a realm named after it.
        if org.context_handler_managed:
            raise exceptions.PermissionDenied(
                "This organisation signs in through FK Adgangsstyring"
            )
        code = request.GET.get("code")
        if not code:
            raise exceptions.APIException("Missing SSO authorization code")

        # Fetch access- & refresh-token using the authorization code
        kc_client = KeycloakClient(
            host=settings.KEYCLOAK_INTERNAL_HOST,
            port=settings.KEYCLOAK_PORT,
            realm=org.uri_name,
            client_id=settings.KEYCLOAK_CLIENT_ID,
        )

        keycloak_token = None
        try:
            keycloak_token = kc_client.token_from_code(
                code,
                redirect_uri=request.build_absolute_uri(
                    f"/auth/code/?{urlencode({'org': org.uri_name})}"
                ),
            )
        except KeycloakError as e:
            handle_keycloak_error(e)

        if not keycloak_token:
            logger.error("Token is None after successful fetch from Keycloak")
            raise exceptions.AuthenticationFailed()

        # Get KC user
        keycloak_user_info = kc_client.user_info(keycloak_token.access_token)

        # --- SAFEGUARD: Extract roles safely ---
        current_user_roles = []
        if keycloak_user_info.realm_access:
            current_user_roles = keycloak_user_info.realm_access.roles

        # Also check Access Token directly if UserInfo was empty (Double check)
        # (Optional, but robust if your Mapper is inconsistent)
        if not current_user_roles:
            import jwt

            decoded = jwt.decode(
                keycloak_token.access_token, options={"verify_signature": False}
            )
            if "realm_access" in decoded and "roles" in decoded["realm_access"]:
                current_user_roles = decoded["realm_access"]["roles"]

        kc_user_privilege_list = (
            parse_kc_sso_privilege_list(keycloak_user_info.sso_privilege_list)
            if keycloak_user_info.sso_privilege_list
            else {}
        )

        # Get local django user - if it exists. Keyed on the Keycloak `sub`, not
        # the username: the token was issued by this org's realm, and a username
        # is only unique inside one.
        django_user = match_local_user(keycloak_user_info, org)

        # Verify first time login / new user - make sure they have access to OpenStream
        keycloak_realm_roles_org_memberships = [
            settings.OSAUTH_ORG_MEMBERSHIP_ORG_ADMIN,
            settings.OSAUTH_ORG_MEMBERSHIP_ORG_USER,
        ]

        kc_user_has_access = any(
            x in current_user_roles for x in keycloak_realm_roles_org_memberships
        ) or any(
            x in kc_user_privilege_list for x in keycloak_realm_roles_org_memberships
        )

        if not django_user and not kc_user_has_access:
            raise exceptions.PermissionDenied("You don't have access to OpenStream")

        # Create the local django user if missing, otherwise refresh the fields
        # Keycloak owns — it is where the user edits them, so a change made
        # there reaches OpenStream on their next sign-in.
        if not django_user:
            django_user = create_local_user(keycloak_user_info, org)
        else:
            mirror_keycloak_identity(django_user, keycloak_user_info)

        # ---------------------------------------------------------
        # Sync Keycloak roles OrganisationMemberships
        # ---------------------------------------------------------

        # 1. Sync from SSO Privilege List (if it exists)
        if kc_user_privilege_list:
            sync_keycloak_privilege_list_org_memberships(
                org, django_user, kc_user_privilege_list
            )

        # 2. Sync Realm Roles
        # If the user has any relevant realm roles, we pass THEIR ROLES to the sync function.
        # OLD BUGGY CODE: passed keycloak_realm_roles_org_memberships (the config list)
        # NEW CODE: passes current_user_roles (the actual roles the user has)

        user_has_realm_roles = any(
            x in current_user_roles for x in keycloak_realm_roles_org_memberships
        )

        if user_has_realm_roles:
            sync_keycloak_realm_roles_org_memberships(
                org,
                django_user,
                current_user_roles,  # <--- CRITICAL FIX: Pass what the user HAS
            )

        return _signed_in_redirect(django_user, keycloak_token, org)


def _signed_in_redirect(django_user, keycloak_token, org: Organisation):
    """Store the Keycloak session and send the browser on into `org`."""
    redirect_params = configure_keycloak_session(django_user, keycloak_token)
    redirect_url = f"{settings.FRONTEND_HOST}/{org.uri_name}/sign-in-callback?{urlencode(redirect_params)}"
    response = redirect(redirect_url)
    try:
        language = django_user.userextended.language_preference
    except AttributeError:
        language = "en"
    response.set_cookie(
        "django_language",
        language,
        max_age=365 * 24 * 60 * 60,
        path="/",
        samesite="Lax",
    )
    return response


class SignOutAPIView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request: Request):
        org = _get_org_helper(request)

        # Fetch auth-session "id_token" from DB. Filtered rather than `get()`,
        # which raised DoesNotExist for a caller signed in some other way (a
        # Django superuser, say) and made that a 500 — while the check below it,
        # a model instance never being falsy, could not fire. At most one row to
        # find either way: KeycloakSession.user is a OneToOneField.
        db_keycloak_session = KeycloakSession.objects.filter(user=request.user).first()
        if not db_keycloak_session:
            raise exceptions.ValidationError("No login session for user")

        # The realm to end the session in is the one that issued the stored
        # id_token, and not the organisation the caller is looking at. Those are
        # the same realm for almost everyone, and different for a user with
        # memberships in two organisations: an organisation *is* a realm, so
        # their one Keycloak identity lives in the realm they signed in to, and
        # Change Organisation can leave them viewing the other one. Sending that
        # realm another realm's token used to get an "Invalid parameter:
        # id_token_hint" error page out of Keycloak, having already cleared the
        # client's own session — signed out of OpenStream, still signed in to
        # Keycloak, with no page left to retry from.
        #
        # `org` stays the fallback, for a token whose issuer cannot be read: it
        # is the realm this request is about, so it is the best guess available,
        # and it is what every single-organisation sign-out resolves to anyway.
        #
        # osauth.utils.identity_realm is this same resolution for a caller that
        # wants only the realm; done inline here because this view needs the row
        # itself for the id_token_hint below, and would otherwise read it twice.
        realm = realm_from_token(db_keycloak_session.id_token) or org.uri_name

        # Generate signout redirect URL for user
        kc_client = KeycloakClient(
            host=settings.KEYCLOAK_HOST,
            port=settings.KEYCLOAK_PORT,
            realm=realm,
            client_id=settings.KEYCLOAK_CLIENT_ID,
            scheme=settings.KEYCLOAK_SCHEME,
        )

        # Keycloak sends the browser on to this once the session is closed, and
        # it is the issuing realm's sign-in page for the same reason the logout
        # is: signing in again means signing in where the identity is. For the
        # switched-into case that is not the organisation just left — its sign-in
        # page would refuse the account, because the realm has never heard of it.
        # The Context Handler realm is no organisation, so its users go to the
        # landing page instead.
        if realm == settings.KEYCLOAK_CONTEXT_HANDLER_REALM:
            post_logout_url = f"{settings.FRONTEND_HOST}/"
        else:
            post_logout_url = f"{settings.FRONTEND_HOST}/{realm}/sign-in"
        serializer = SignOutResponseSerializer(
            instance={
                "redirect_url": kc_client.url_signout(
                    db_keycloak_session.id_token, post_logout_url
                ),
            },
            context={"request": request},
        )

        return Response(serializer.data, status=200)

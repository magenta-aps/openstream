import base64
import logging
from http import HTTPStatus
from typing import Any, Dict, Iterator, List, NamedTuple, Optional, Set
from uuid import UUID
import xml.etree.ElementTree as ET
from collections import defaultdict

from django.conf import settings
from django.contrib.auth.models import update_last_login
from django.db import IntegrityError, transaction
from django.db.models import Q
from rest_framework_simplejwt.tokens import RefreshToken
from osauth.models import KeycloakSession
from osauth.keycloak import (
    KeycloakError,
    TokenResponse,
    UserInfo,
    kc_adm_client_from_settings,
    realm_from_token,
)
from app.models import (
    Branch,
    Organisation,
    OrganisationMembership,
    SubOrganisation,
    User,
    UserExtended,
)

logger = logging.getLogger(__name__)

# Django's own limit on User.username, read off the field so a change to it
# cannot silently start producing names the database will reject.
USERNAME_MAX_LENGTH = User._meta.get_field("username").max_length

# How many numbered variants to try before giving up on finding a free username.
_MAX_USERNAME_ATTEMPTS = 10


def identity_realm(user: User) -> Optional[str]:
    """The realm that issued `user`'s stored Keycloak id_token, or None.

    None means there is no identity to resolve at all — no Keycloak session
    (a Django superuser, say), or a token whose issuer can't be read. It does
    not mean the realm is unmapped to any Organisation: that is
    organisation_for_realm's answer to give, because the two mean different
    things to a caller with an organisation of its own to fall back on.
    """
    session = KeycloakSession.objects.filter(user=user).first()
    return realm_from_token(session.id_token) if session else None


def organisation_for_realm(realm: Optional[str]) -> Optional[Organisation]:
    """The Organisation that owns Keycloak `realm`, or None if none does.

    An organisation *is* a realm, so this is a lookup by name and not a
    mapping table. None for a realm OpenStream has no Organisation for, and
    for no realm at all, which lets a caller resolve an identity in one step
    when it treats those two alike.
    """
    return Organisation.objects.filter(uri_name=realm).first() if realm else None


def offers_account_console(org: Optional[Organisation]) -> bool:
    """Whether `org` offers its users Keycloak's own account console.

    False for None as well as for an organisation that opted out: an identity
    whose realm no Organisation claims has no policy that could have approved
    self-service, so it is closed rather than unknown.

    One predicate, because two places have to agree on it — the navbar row
    (UserInfoSerializer) and the endpoint the row leads to
    (AccountConsoleAPIView). A row shown where the endpoint 404s is the whole
    failure mode worth designing against, so the answer is computed once here
    rather than asserted to match in two docstrings.
    """
    return bool(org and org.show_user_settings)


def display_name(user: User) -> str:
    """The user's full name, or their username when Keycloak gave no name."""
    return user.get_full_name() or user.get_username()


def keycloak_identity_fields(kc_user: UserInfo) -> Dict[str, str]:
    """The local user fields Keycloak is authoritative for.

    Deliberately excludes `username`: the identity is matched on `kc_uuid` (see
    `match_local_user`), and the local username may differ from the Keycloak one
    anyway when another realm already holds that name — so rewriting it from
    Keycloak would only undo that disambiguation. `given_name`/`family_name` are
    optional claims, hence the fallbacks.
    """
    return {
        "email": kc_user.email,
        "first_name": kc_user.given_name or "",
        "last_name": kc_user.family_name or "",
    }


def mirror_keycloak_identity(user: User, kc_user: UserInfo) -> List[str]:
    """Copy Keycloak's identity fields onto an existing user; return what changed.

    Keycloak is the system of record for identity and these fields are not
    editable in OpenStream, so its values win on every sign-in — otherwise a
    change made in Keycloak would never reach us. Only changed fields are
    written, so an unchanged sign-in costs no UPDATE. Mirroring is
    unconditional: Keycloak clears `email_verified` while a new address is
    pending confirmation, but nothing here keys on the local copy, so
    reflecting the pending value beats showing a stale one.
    """
    changed = []
    for field, value in keycloak_identity_fields(kc_user).items():
        if getattr(user, field) != value:
            setattr(user, field, value)
            changed.append(field)

    if changed:
        user.save(update_fields=changed)

    return changed


def attach_keycloak_uuid(user: User, sub: UUID) -> None:
    """Record which Keycloak identity a local account belongs to.

    The realm is deliberately not stored alongside it: a Keycloak id is unique
    across the whole instance, so asking a realm about one is already the
    authoritative test of whether the account lives there. A local copy of the
    realm would only be a second source of truth to keep in step.

    `update_or_create` rather than touching `user.userextended`: the row is
    normally created by a `post_save` signal on `User`, but accounts predating
    that signal have none, and this must not depend on signal ordering.
    """
    UserExtended.objects.update_or_create(user=user, defaults={"kc_uuid": sub})


def local_username_candidates(preferred_username: str, realm: str) -> Iterator[str]:
    """Local usernames to try for a brand-new Keycloak identity, best first.

    `preferred_username` is unique only within `realm`, while `User.username` is
    unique across the whole database, so the name a second realm's user prefers
    can already belong to an unrelated person. Only that case gets a suffix — the
    ordinary case keeps the bare Keycloak name, so existing accounts and every
    non-colliding new one are unaffected.

    The value is cosmetic: sign-in matches on `kc_uuid`, so nothing about
    identity or authorisation depends on which candidate wins. It is what the
    user sees in the navbar, hence a readable `name@realm` over an opaque id.
    """
    yield _fit_username(preferred_username)

    qualified = f"{preferred_username}@{realm}"
    yield _fit_username(qualified)

    # Only reachable if a local account already holds `name@realm` — a
    # Django-only account squatting the string, since Keycloak itself cannot
    # hold two users with this username in one realm.
    for n in range(2, _MAX_USERNAME_ATTEMPTS):
        yield _fit_username(qualified, suffix=f"-{n}")


def _fit_username(value: str, suffix: str = "") -> str:
    """Trim `value` so that `value + suffix` fits Django's username column."""
    return value[: USERNAME_MAX_LENGTH - len(suffix)] + suffix


def match_local_user(kc_user: UserInfo, organisation: Organisation) -> Optional[User]:
    """The local account belonging to this Keycloak identity, if there is one.

    Matched on the Keycloak `sub`, which is unique across the whole Keycloak
    instance and stable across username and email changes. Username is *not* an
    acceptable key on its own: it is unique only within a realm, so matching on
    it merges two realms' unrelated users into one account.

    The username fallback exists for accounts that predate `kc_uuid` being
    recorded — ones the `backfill_keycloak_uuids` command has not reached, or
    that a seeding command created since. It is narrowed so that it cannot
    reintroduce the cross-realm merge: the account must have no Keycloak
    identity of its own yet, and must already be a member of *this*
    organisation, which means someone has already granted it access here.

    A `super_admin`'s own membership is org-less and does not satisfy that test,
    which is less of an exclusion than it looks: Keycloak defines only
    `org_admin` and `org_user`, and the sign-in gate requires one of them, so a
    super_admin's Keycloak account holds one too and the role sync gives them an
    ordinary organisation membership on their first sign-in. What the test does
    rule out is adopting an account on username alone *because* it holds
    `super_admin` — that would let any realm's same-named user inherit it.

    The residual gap is an account that holds `super_admin`, has no `kc_uuid`,
    and has never signed in — which means it was made by hand, since seeding and
    the backfill both record the identity. It would get a duplicate account
    rather than adopt its own; whoever created it by hand can paste the UUID in.
    """
    user = User.objects.filter(userextended__kc_uuid=kc_user.sub).first()
    if user:
        return user

    user = (
        User.objects.filter(
            # No Keycloak identity of its own yet...
            Q(userextended__kc_uuid__isnull=True) | Q(userextended__isnull=True),
            # ...and already part of this tenant.
            organisation_memberships__organisation=organisation,
            username=kc_user.preferred_username,
        )
        .distinct()
        .first()
    )
    if user:
        attach_keycloak_uuid(user, kc_user.sub)

    return user


def create_user_with_available_username(
    preferred_username: str, realm: str, **fields: Any
) -> User:
    """Create a `User`, working around another realm already holding the name.

    Each candidate insert gets its own savepoint because a failed one aborts the
    surrounding transaction in Postgres, and the unique violation is caught
    rather than pre-checked so that two simultaneous first sign-ins cannot both
    pass a check and then race on the insert.
    """
    for candidate in local_username_candidates(preferred_username, realm):
        try:
            with transaction.atomic():
                return User.objects.create(username=candidate, **fields)
        except IntegrityError:
            continue

    raise IntegrityError(
        f"Could not find a free local username for Keycloak user "
        f"'{preferred_username}' in realm '{realm}' after "
        f"{_MAX_USERNAME_ATTEMPTS} attempts."
    )


def create_local_user(kc_user: UserInfo, organisation: Organisation) -> User:
    """Create the local account for a Keycloak identity signing in for the first time.

    The account and its identity are written in one transaction. Two genuinely
    concurrent first sign-ins of the same identity would otherwise both get past
    `match_local_user`, both commit an account, and the second would then fail
    the unique constraint on `kc_uuid` while its `User` row stayed behind —
    orphaned, since it has no identity for `match_local_user` to find it by and
    no memberships for the username fallback to accept. Rolling back and
    matching again hands the loser the winner's account instead.
    """
    try:
        with transaction.atomic():
            user = create_user_with_available_username(
                kc_user.preferred_username,
                organisation.uri_name,
                **keycloak_identity_fields(kc_user),
            )
            attach_keycloak_uuid(user, kc_user.sub)
            return user
    except IntegrityError:
        user = match_local_user(kc_user, organisation)
        if user is None:
            raise
        return user


def keycloak_org_roles() -> List[str]:
    """The realm roles Keycloak is authoritative for.

    Exactly the two `create_keycloak_realm._ensure_roles` creates per realm.
    `suborg_admin`, `branch_admin`, `employee` and `super_admin` are granted in
    OpenStream and Keycloak knows nothing about them, so they must never be
    touched by anything that syncs against it.
    """
    return [
        settings.OSAUTH_ORG_MEMBERSHIP_ORG_ADMIN,
        settings.OSAUTH_ORG_MEMBERSHIP_ORG_USER,
    ]


def _keycloak_username_lookup(kc_adm_client, token, user: User, realm: str):
    """The id of `realm`'s user with this exact username, if there is exactly one."""
    found = kc_adm_client.get_users(
        token, realm, query={"username": user.username, "exact": "true"}
    )
    # `exact` is ignored by older Keycloak versions, which substring-match, so
    # the comparison is repeated here.
    exact = [
        u
        for u in found
        if (u.get("username") or "").lower() == user.username.lower() and u.get("id")
    ]
    return exact[0]["id"] if len(exact) == 1 else None


def _keycloak_user_id_in_realm(kc_adm_client, token, user: User, realm: str):
    """This user's Keycloak id in `realm`, or None if they have no account there.

    The recorded `kc_uuid` is used directly, because a Keycloak id is unique
    across the whole instance: asking this realm about it both identifies the
    account and proves it lives here. An id belonging to another realm is simply
    not found, which is the right answer for a user who belongs to two
    organisations but has a Keycloak account in only one of their realms. That
    is also why the realm is not stored locally: Keycloak is authoritative,
    so there is nothing here that a stale copy could mislead.

    Only an account with no recorded identity at all — the pre-backfill case —
    falls back to matching on username, which is safe because it is confined to
    one realm, where usernames are unique. Matching on username *across* realms
    is what would strip a same-named stranger's roles.
    """
    extended = getattr(user, "userextended", None)
    if not (extended and extended.kc_uuid):
        return _keycloak_username_lookup(kc_adm_client, token, user, realm)

    recorded = str(extended.kc_uuid)
    if kc_adm_client.realm_user_exists(token, realm, recorded):
        return recorded

    return None


def revoke_keycloak_org_roles(
    user: User, realm: str, roles: Optional[List[str]] = None
) -> Optional[List[str]]:
    """Strip organisation-level realm roles from this user's Keycloak account.

    Removing an OpenStream membership on its own does not revoke anything: the
    realm role survives, and the next sign-in re-creates the membership from it.
    Callers that remove such a membership must call this first.

    Returns the roles Keycloak was asked to remove — not necessarily ones the
    user held, since Keycloak answers 204 either way and is not asked first — or
    None when the user has no Keycloak account in this realm, in which case
    nothing can re-grant the membership and removing it locally is enough.
    Raises `KeycloakError` if Keycloak is reachable but the removal fails, so a
    caller can abort rather than report a success that will quietly undo itself.
    """
    roles = roles if roles is not None else keycloak_org_roles()

    kc_adm_client = kc_adm_client_from_settings()
    token = kc_adm_client.auth(
        settings.KEYCLOAK_ADMIN_USERNAME, settings.KEYCLOAK_ADMIN_PASSWORD
    )

    kc_user_id = _keycloak_user_id_in_realm(kc_adm_client, token, user, realm)
    if not kc_user_id:
        logger.info(
            "No Keycloak account for '%s' in realm '%s'; nothing to revoke",
            user.username,
            realm,
        )
        return None

    removed = []
    for role_name in roles:
        try:
            role = kc_adm_client.get_realm_role(token, realm, role_name)
        except KeycloakError as e:
            # A realm that predates `_ensure_roles` may not define the role at
            # all, in which case nobody can hold it and there is nothing to do.
            if e.status_code == HTTPStatus.NOT_FOUND:
                continue
            raise

        kc_adm_client.remove_realm_role_from_user(token, realm, kc_user_id, role)
        removed.append(role_name)
        logger.info(
            "Removed realm role '%s' from '%s' in realm '%s'",
            role_name,
            user.username,
            realm,
        )

    return removed


def sync_keycloak_realm_roles_org_memberships(
    organisation: Organisation, user: User, realm_roles: List[str]
) -> tuple[List[OrganisationMembership], List[OrganisationMembership]]:
    # Only the two roles Keycloak is authoritative for (see keycloak_org_roles),
    # never every local role key. `super_admin`, `suborg_admin`, `branch_admin`
    # and `employee` are granted in OpenStream alone
    valid_roles = set(keycloak_org_roles())
    filtered_roles = [r for r in realm_roles if r in valid_roles]

    memberships = [
        OrganisationMembership.objects.get_or_create(
            user=user,
            organisation=organisation,
            role=role,
            source=OrganisationMembership.Source.MANUAL,
        )
        for role in filtered_roles
    ]
    new = [m for m, created in memberships if created]
    existing = [m for m, created in memberships if not created]
    return new, existing


def sync_keycloak_privilege_list_org_memberships(
    organisation: Organisation,
    user: User,
    privilege_list: Dict[Any, str],
):
    return sync_keycloak_realm_roles_org_memberships(
        organisation,
        user,
        [
            role
            for role in (
                settings.OSAUTH_ORG_MEMBERSHIP_ORG_ADMIN,
                settings.OSAUTH_ORG_MEMBERSHIP_ORG_USER,
            )
            if role in privilege_list
        ],
    )


def parse_kc_sso_privilege_list(privilege_list: str):
    privilege_list_xml = base64.b64decode(privilege_list)
    xml_root = ET.fromstring(privilege_list_xml)
    xml_privileges = xml_root.findall(".//Privilege")

    privilege_dict = defaultdict(list)
    for priv in xml_privileges:
        url = priv.text.strip()
        parts = url.split("/")
        role = parts[-2]
        value = parts[-1]
        privilege_dict[role].append(value)

    return {k: ",".join(v) for k, v in privilege_dict.items()}


CVR_SCOPE_PREFIX = "urn:dk:gov:saml:cvrNumberIdentifier:"


class PrivilegeGroup(NamedTuple):
    cvr: str
    roles: Set[str]
    # Constraint name -> its comma-separated values, split.
    constraints: Dict[str, List[str]]


def parse_context_handler_privileges(privilege_list: str) -> List[PrivilegeGroup]:
    """The PrivilegeGroups of a Context Handler PrivilegeList, kept apart.

    Groups are never merged, since each group's constraints apply only to its
    own privileges. Groups whose `Scope` is not a CVR are skipped.
    """
    root = ET.fromstring(base64.b64decode(privilege_list))
    groups = []
    for group in root.findall(".//{*}PrivilegeGroup"):
        scope = group.get("Scope", "")
        if not scope.startswith(CVR_SCOPE_PREFIX):
            continue
        groups.append(
            PrivilegeGroup(
                cvr=scope.removeprefix(CVR_SCOPE_PREFIX),
                roles={p.text.strip() for p in group.findall("{*}Privilege")},
                constraints={
                    c.get("Name", "").strip(): [
                        v.strip() for v in (c.text or "").split(",") if v.strip()
                    ]
                    for c in group.findall("{*}Constraint")
                },
            )
        )
    return groups


# The constraint each role Context Handler may grant requires, or None.
CONTEXT_HANDLER_ROLE_CONSTRAINTS = {
    OrganisationMembership.Role.ORG_ADMIN: None,
    OrganisationMembership.Role.ORG_USER: None,
    OrganisationMembership.Role.SUBORG_ADMIN: "suborg_admin",
    OrganisationMembership.Role.EMPLOYEE: "branch",
}


def _context_handler_uri(kind: str, name: str) -> str:
    """The exact URI registered in FK Administration, e.g. for a role:
    `http://test.openstream.dk/roles/usersystemrole/org_user/1`."""
    prefix = settings.CONTEXT_HANDLER_URI_PREFIX.rstrip("/")
    return f"{prefix}/{kind}/{name}/1"


def _group_memberships(
    organisation: Organisation, group: PrivilegeGroup
) -> Optional[List[Dict[str, Any]]]:
    """The memberships `group` grants in `organisation`, or None if invalid."""
    roles = {
        _context_handler_uri("roles/usersystemrole", role): role
        for role in CONTEXT_HANDLER_ROLE_CONSTRAINTS
    }
    memberships = []
    for role_uri in group.roles:
        if role_uri not in roles:
            return None
        role = roles[role_uri]
        constraint = CONTEXT_HANDLER_ROLE_CONSTRAINTS[role]
        constraint_uri = constraint and _context_handler_uri("constraints", constraint)
        if set(group.constraints) != ({constraint_uri} if constraint else set()):
            return None
        if constraint is None:
            memberships.append({"role": role, "suborganisation": None, "branch": None})
            continue

        try:
            uuids = {UUID(v) for v in group.constraints[constraint_uri]}
        except ValueError:
            return None
        # Every UUID must belong to the Scope's organisation: KOMBIT does not
        # stop a municipality from entering another customer's.
        if constraint == "branch":
            found = Branch.objects.filter(
                uuid__in=uuids, suborganisation__organisation=organisation
            ).select_related("suborganisation")
            scopes = [(b.suborganisation, b) for b in found]
        else:
            found = SubOrganisation.objects.filter(
                uuid__in=uuids, organisation=organisation
            )
            scopes = [(suborg, None) for suborg in found]
        if not uuids or len(scopes) != len(uuids):
            return None
        memberships += [
            {"role": role, "suborganisation": suborg, "branch": branch}
            for suborg, branch in scopes
        ]
    return memberships


def context_handler_memberships(
    organisation: Organisation, groups: List[PrivilegeGroup]
) -> List[Dict[str, Any]]:
    """The memberships the groups scoped to `organisation`'s CVR grant there.

    Roles and constraints are matched on their exact URIs. A group with any
    other role, constraints that do not fit its role, or a UUID outside the
    organisation is dropped with a warning (DESIGN.md, "Roles
    from the privilege list").
    """
    memberships = []
    for group in groups:
        if group.cvr != organisation.organisation_number:
            continue
        group_memberships = _group_memberships(organisation, group)
        if group_memberships is None:
            logger.warning(
                "Dropped Context Handler privilege group for '%s': %s",
                organisation.uri_name,
                group,
            )
        else:
            memberships += group_memberships
    return memberships


def sync_context_handler_memberships(
    user: User, memberships_by_org: Dict[Organisation, List[Dict[str, Any]]]
) -> None:
    """Make `user`'s Context Handler memberships exactly these.

    Only rows with `source=context_handler` are touched: one the token no
    longer grants is removed, and a missing one is created (DESIGN.md, "Role
    sync"). Manual memberships, wherever they are, are left alone.
    """
    wanted = {
        (
            org.pk,
            m["role"],
            m["suborganisation"] and m["suborganisation"].pk,
            m["branch"] and m["branch"].pk,
        ): (org, m)
        for org, memberships in memberships_by_org.items()
        for m in memberships
    }
    with transaction.atomic():
        for membership in user.organisation_memberships.filter(
            source=OrganisationMembership.Source.CONTEXT_HANDLER
        ):
            key = (
                membership.organisation_id,
                membership.role,
                membership.suborganisation_id,
                membership.branch_id,
            )
            if wanted.pop(key, None) is None:
                membership.delete()
        for org, m in wanted.values():
            OrganisationMembership.objects.create(
                user=user,
                organisation=org,
                source=OrganisationMembership.Source.CONTEXT_HANDLER,
                **m,
            )


def configure_keycloak_session(django_user: User, keycloak_token: TokenResponse):
    # Record the sign-in. Nothing else sets `last_login` for a Keycloak user:
    # Django only does so in `login()`, which this flow never calls, since it
    # issues its own JWTs. Inactivity cleanup of Context Handler users keys on
    # it, so it has to be written on every sign-in, not just the first.
    update_last_login(None, django_user)

    # Generate django-rest-framework tokens
    refresh = RefreshToken.for_user(django_user)
    access = str(refresh.access_token)

    # Cleanup user keycloak sessions & create a new one
    KeycloakSession.objects.filter(user=django_user).delete()

    # Create signin-session in DB
    KeycloakSession.objects.create(
        user=django_user,
        access_token=keycloak_token.access_token,
        refresh_token=keycloak_token.refresh_token,
        id_token=keycloak_token.id_token,
    )

    # Redirect back to the frontend
    redirect_params = {
        "username": display_name(django_user),
        "access": access,
        "refresh": refresh,
    }

    return redirect_params

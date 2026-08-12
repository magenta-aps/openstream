import base64
from typing import Any, Dict, List
import xml.etree.ElementTree as ET
from collections import defaultdict

from django.conf import settings
from rest_framework_simplejwt.tokens import RefreshToken
from osauth.models import KeycloakSession
from osauth.keycloak import TokenResponse, UserInfo
from app.models import Organisation, OrganisationMembership, User

# Mirror the role keys available in OrganisationMembership to guard against stale imports.
ROLE_CHOICES = OrganisationMembership.Role.choices


def keycloak_identity_fields(kc_user: UserInfo) -> Dict[str, str]:
    """The local user fields Keycloak is authoritative for.

    Deliberately excludes `username`: it is the key the Keycloak identity is
    matched on (see AuthCodeAPIView), so it is set once at creation and never
    rewritten. `given_name`/`family_name` are optional claims, hence the
    fallbacks.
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


def sync_keycloak_realm_roles_org_memberships(
    organisation: Organisation, user: User, realm_roles: List[str]
) -> tuple[List[OrganisationMembership], List[OrganisationMembership]]:
    # Only allow syncing roles that are valid local role keys (protect against
    # long or unrelated Keycloak role names which may exceed DB field lengths).
    valid_roles = {r[0] for r in ROLE_CHOICES}
    filtered_roles = [r for r in realm_roles if r in valid_roles]

    memberships = [
        OrganisationMembership.objects.get_or_create(
            user=user, organisation=organisation, role=role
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


def configure_keycloak_session(django_user: User, keycloak_token: TokenResponse):
    # Generate django-rest-framework tokens
    refresh = RefreshToken.for_user(django_user)
    access = str(refresh.access_token)

    # Cleanup user keycloak sessions & create a new one
    KeycloakSession.objects.filter(user=django_user).delete()

    # Create signin-session in DB
    db_keycloak_session = KeycloakSession.objects.create(
        user=django_user,
        access_token=keycloak_token.access_token,
        refresh_token=keycloak_token.refresh_token,
        id_token=keycloak_token.id_token,
    )

    # Redirect back to the frontend
    redirect_params = {
        "username": django_user.username,
        "access": access,
        "refresh": refresh,
    }

    return redirect_params

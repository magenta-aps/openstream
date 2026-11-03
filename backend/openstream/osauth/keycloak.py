from urllib.parse import urlencode
from uuid import UUID
from http import HTTPStatus
from typing import Any, Dict, Optional, List
from django.conf import settings
from pydantic import BaseModel, Field
import jwt
import requests


def realm_from_token(token: str) -> Optional[str]:
    """
    The realm that issued `token`, read off its `iss` claim, or None.

    An OpenStream organisation is a Keycloak realm, and a token is only ever
    valid in the realm that minted it — so anything acting on a stored token has
    to address that realm, not whichever organisation the caller happens to be
    looking at. A user with memberships in two organisations has one Keycloak
    identity, in one realm, and can be viewing the other one when they sign out;
    see SignOutAPIView.

    The signature is deliberately not verified. This reads one claim to decide
    *where to send a request*, and it authenticates nothing: the realm named
    here only ever ends up in a URL, and Keycloak validates the token itself.
    Verifying would mean fetching that realm's keys to learn which realm to
    fetch keys from. Expiry is not checked either — an expired token still says
    truthfully who issued it, and its session is exactly the one worth ending.
    """
    try:
        claims = jwt.decode(token, options={"verify_signature": False})
    except jwt.PyJWTError:
        return None

    _, separator, realm = str(claims.get("iss", "")).partition("/realms/")

    if not separator:
        return None

    # A realm name is one path segment: `iss` is <host>/realms/<realm> and
    # nothing follows it, so anything that looks like a longer path is not an
    # issuer we recognise.
    return realm if realm and "/" not in realm else None


# Errors


class KeycloakError(Exception):
    def __init__(
        self,
        status_code: int,
        message: Optional[str] = None,
        data: Optional[Any] = None,
    ):
        self.status_code = status_code
        self.message = message
        self.data = data

        super().__init__(
            self.message
            if self.message
            else "KeycloakError {status_code}: {message}".format(
                status_code=self.status_code,
                message=HTTPStatus(self.status_code).phrase,
            )
        )


# Models


class UserInfo(BaseModel):
    sub: UUID
    preferred_username: str
    email: str = ""
    email_verified: bool = False

    name: Optional[str] = None
    given_name: Optional[str] = None
    family_name: Optional[str] = None

    realm_access: Optional["RealmAccess"] = None

    # Custom keycloak UserInfo-attribute. The sign-in path reads organisation
    # roles from `realm_access` and from this privilege list; the per-role
    # attributes Keycloak may also send are not consulted, so they are not
    # declared here (pydantic ignores unmodelled keys).
    sso_privilege_list: Optional[str] = None


class RealmAccess(BaseModel):
    roles: List[str]


class TokenResponse(BaseModel):
    token_type: str
    access_token: str
    expires_in: int

    refresh_token: str
    refresh_expires_in: int

    id_token: Optional[str] = None
    not_before_policy: int = Field(alias="not-before-policy")
    session_state: str
    scope: str


# Keycloak clients


class KeycloakBaseClient:
    def __init__(
        self, host: str, port: str, realm: str, client_id: str, scheme: str = None
    ):
        self.host = host
        self.port = port
        self.realm = realm
        self.client_id = client_id
        self.scheme = scheme or ("http" if port else "https")

    def url(self):
        return "{schema}://{host}{port}".format(
            schema=self.scheme,
            host=self.host,
            port=f":{self.port}" if self.port else "",
        )

    def url_realm(self):
        return f"{self.url()}/realms/{self.realm}"


class KeycloakClient(KeycloakBaseClient):
    def __init__(
        self, host: str, port: str, realm: str, client_id: str, scheme: str = None
    ):
        super().__init__(
            host=host, port=port, realm=realm, client_id=client_id, scheme=scheme
        )

    def user_info(self, access_token: str) -> UserInfo:
        resp = requests.get(
            f"{self.url_realm()}/protocol/openid-connect/userinfo",
            headers={"Authorization": f"Bearer {access_token}"},
        )

        if resp.status_code != 200:
            raise KeycloakError(
                resp.status_code, data=resp.json() if resp.content else None
            )

        return UserInfo.model_validate(resp.json())

    def token_from_code(self, code: str, redirect_uri: str):
        resp = requests.post(
            f"{self.url_realm()}/protocol/openid-connect/token",
            headers={
                "Content-Type": f"application/x-www-form-urlencoded",
            },
            data={
                "grant_type": "authorization_code",
                "client_id": self.client_id,
                "code": code,
                "redirect_uri": redirect_uri,
            },
        )

        if resp.status_code != 200:
            raise KeycloakError(
                resp.status_code, data=resp.json() if resp.content else None
            )

        return TokenResponse.model_validate(resp.json())

    def url_signout(self, id_token: str, post_logout_redirect_uri: str):
        params = {
            "post_logout_redirect_uri": post_logout_redirect_uri,
            "id_token_hint": id_token,
        }

        return f"{self.url_realm()}/protocol/openid-connect/logout?{urlencode(params)}"


class KeycloakAdminClient(KeycloakBaseClient):
    def __init__(self, host: str, port: str, client_id: str):
        super().__init__(host=host, port=port, realm="master", client_id=client_id)

    def auth(self, username: str, password: str):
        resp = requests.post(
            f"{self.url()}/realms/{self.realm}/protocol/openid-connect/token",
            headers={
                "Content-Type": f"application/x-www-form-urlencoded",
            },
            data={
                "grant_type": "password",
                "client_id": self.client_id,
                "username": username,
                "password": password,
            },
        )

        if resp.status_code != 200:
            raise KeycloakError(resp.status_code, data=resp.json())

        return TokenResponse.model_validate(resp.json())

    def realm_exists(self, token: TokenResponse, realm: str) -> bool:
        resp = requests.get(
            f"{self.url()}/admin/realms/{realm}",
            headers={"Authorization": f"Bearer {token.access_token}"},
        )

        if resp.status_code == 200:
            return True
        if resp.status_code == 404:
            return False

        raise KeycloakError(
            resp.status_code,
            data=resp.json() if resp.content else None,
        )

    def create_realm(self, token: TokenResponse, realm_config: Dict[str, Any]):
        resp = requests.post(
            f"{self.url()}/admin/realms",
            headers={
                "Authorization": f"Bearer {token.access_token}",
                "Content-Type": "application/json",
            },
            json=realm_config,
        )

        if resp.status_code not in (201, 204):
            raise KeycloakError(
                resp.status_code,
                data=resp.json() if resp.content else None,
            )

    def update_realm(
        self, token: TokenResponse, realm: str, realm_config: Dict[str, Any]
    ):
        resp = requests.put(
            f"{self.url()}/admin/realms/{realm}",
            headers={
                "Authorization": f"Bearer {token.access_token}",
                "Content-Type": "application/json",
            },
            json=realm_config,
        )

        if resp.status_code not in (200, 204):
            raise KeycloakError(
                resp.status_code,
                data=resp.json() if resp.content else None,
            )

    def client_exists(self, token: TokenResponse, realm: str, client_id: str) -> bool:
        resp = requests.get(
            f"{self.url()}/admin/realms/{realm}/clients",
            headers={"Authorization": f"Bearer {token.access_token}"},
            params={"clientId": client_id},
        )

        if resp.status_code != 200:
            raise KeycloakError(
                resp.status_code,
                data=resp.json() if resp.content else None,
            )

        clients = resp.json()
        return any(client.get("clientId") == client_id for client in clients)

    def create_client(
        self,
        token: TokenResponse,
        realm: str,
        client_config: Dict[str, Any],
    ):
        resp = requests.post(
            f"{self.url()}/admin/realms/{realm}/clients",
            headers={
                "Authorization": f"Bearer {token.access_token}",
                "Content-Type": "application/json",
            },
            json=client_config,
        )

        if resp.status_code not in (201, 204):
            raise KeycloakError(
                resp.status_code,
                data=resp.json() if resp.content else None,
            )

    def realm_role_exists(
        self, token: TokenResponse, realm: str, role_name: str
    ) -> bool:
        resp = requests.get(
            f"{self.url()}/admin/realms/{realm}/roles/{role_name}",
            headers={"Authorization": f"Bearer {token.access_token}"},
        )

        if resp.status_code == 200:
            return True
        if resp.status_code == 404:
            return False

        raise KeycloakError(
            resp.status_code,
            data=resp.json() if resp.content else None,
        )

    def create_realm_role(self, token: TokenResponse, realm: str, role: Dict[str, Any]):
        resp = requests.post(
            f"{self.url()}/admin/realms/{realm}/roles",
            headers={
                "Authorization": f"Bearer {token.access_token}",
                "Content-Type": "application/json",
            },
            json=role,
        )

        if resp.status_code not in (201, 204):
            raise KeycloakError(
                resp.status_code,
                data=resp.json() if resp.content else None,
            )

    # --- ADDED: Generic method to find users by query (username, email) ---
    def get_users(self, token: TokenResponse, realm: str, query: Dict[str, str] = None):
        resp = requests.get(
            f"{self.url()}/admin/realms/{realm}/users",
            headers={"Authorization": f"Bearer {token.access_token}"},
            params=query or {},
        )

        if resp.status_code != 200:
            raise KeycloakError(
                resp.status_code, data=resp.json() if resp.content else None
            )

        return resp.json()

    # --- ADDED: Generic method to create user from dict (supports passwords/names) ---
    def create_user(
        self, token: TokenResponse, realm: str, user_payload: Dict[str, Any]
    ):
        resp = requests.post(
            f"{self.url()}/admin/realms/{realm}/users",
            headers={
                "Authorization": f"Bearer {token.access_token}",
                "Content-Type": "application/json",
            },
            json=user_payload,
        )

        if resp.status_code != 201:
            raise KeycloakError(
                resp.status_code, data=resp.json() if resp.content else None
            )

        # Extract ID from Location header
        return resp.headers["Location"].rstrip("/").split("/")[-1]

    def add_realm_role_to_user(
        self, token: TokenResponse, realm: str, user_id: str, role
    ):
        # NOTE: role should be a single dict. This method wraps it in a list.
        resp = requests.post(
            f"{self.url()}/admin/realms/{realm}/users/{user_id}/role-mappings/realm",
            headers={
                "Authorization": f"Bearer {token.access_token}",
                "Content-Type": "application/json",
            },
            json=[role],
        )

        if resp.status_code != 204:
            raise KeycloakError(
                resp.status_code, data=resp.json() if resp.content else None
            )

    def realm_user_exists(self, token: TokenResponse, realm: str, user_id: str) -> bool:
        """Whether this Keycloak id belongs to a user in this realm.

        Keycloak ids are unique across the whole instance, so this is also the
        authoritative test of *which* realm an account lives in: an id from
        another realm is simply not found here.
        """
        resp = requests.get(
            f"{self.url()}/admin/realms/{realm}/users/{user_id}",
            headers={"Authorization": f"Bearer {token.access_token}"},
        )

        if resp.status_code == 200:
            return True
        if resp.status_code == 404:
            return False

        raise KeycloakError(
            resp.status_code,
            data=resp.json() if resp.content else None,
        )

    def remove_realm_role_from_user(
        self, token: TokenResponse, realm: str, user_id: str, role
    ):
        # NOTE: role should be a single dict. This method wraps it in a list.
        # Keycloak answers 204 whether or not the user actually held the role,
        # so this is idempotent and safe to retry.
        resp = requests.delete(
            f"{self.url()}/admin/realms/{realm}/users/{user_id}/role-mappings/realm",
            headers={
                "Authorization": f"Bearer {token.access_token}",
                "Content-Type": "application/json",
            },
            json=[role],
        )

        if resp.status_code != 204:
            raise KeycloakError(
                resp.status_code, data=resp.json() if resp.content else None
            )

    def get_realm_role(self, token: TokenResponse, realm: str, role_name: str):
        resp = requests.get(
            f"{self.url()}/admin/realms/{realm}/roles/{role_name}",
            headers={"Authorization": f"Bearer {token.access_token}"},
        )

        if resp.status_code != 200:
            raise KeycloakError(
                resp.status_code, data=resp.json() if resp.content else None
            )

        return resp.json()


def kc_client_from_settings(realm: str) -> KeycloakClient:
    return KeycloakClient(
        host=settings.KEYCLOAK_HOST,
        port=settings.KEYCLOAK_PORT,
        realm=realm,
        client_id=settings.KEYCLOAK_CLIENT_ID,
        scheme=settings.KEYCLOAK_SCHEME,
    )


def kc_adm_client_from_settings() -> KeycloakAdminClient:
    return KeycloakAdminClient(
        host=getattr(settings, "KEYCLOAK_INTERNAL_HOST", settings.KEYCLOAK_HOST),
        port=settings.KEYCLOAK_PORT,
        client_id="admin-cli",
    )

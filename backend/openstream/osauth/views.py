# SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
# SPDX-License-Identifier: AGPL-3.0-only
import logging
from urllib.parse import urlencode
from django.conf import settings
from django.shortcuts import redirect
from django.utils.translation import gettext_lazy as _
from rest_framework import exceptions
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView


from osauth.errors import handle_keycloak_error
from osauth.authentication import OSAuth
from osauth.keycloak import (
    KeycloakError,
    kc_adm_client_from_settings,
    kc_client_from_settings,
)
from osauth.serializers import TokenResponseSerializer
from osauth.utils import parse_kc_sso_privilege_list

from app.serializers import UserSerializer


logger = logging.getLogger(__name__)

kc_client = kc_client_from_settings()


class SignInView(APIView):
    serializer_class = TokenResponseSerializer

    def post(self, request: Request):
        try:
            token_resp = kc_client.authenticate(
                request.data["username"],
                request.data["password"],
            )
        except KeyError as e:
            raise exceptions.ParseError(f"Missing {e}")

        serializer = self.serializer_class(
            instance=token_resp, context={"request": request}
        )

        return Response(serializer.data)


class SignOutView(APIView):
    authentication_classes = [OSAuth]
    permission_classes = [IsAuthenticated]

    def post(self, request: Request):
        try:
            kc_client.sign_out(request.data["refresh_token"])
            return Response({"message": "success!"})
        except KeyError as e:
            raise exceptions.ParseError(f"Missing {e}")
        except Exception as e:
            logger.exception("error refreshing Keycloak access_tokens")
            raise exceptions.APIException


class RefreshView(APIView):
    serializer_class = TokenResponseSerializer

    def post(self, request: Request):
        try:
            resp_refresh = kc_client.refresh(request.data["refresh_token"])
            serializer = self.serializer_class(
                instance=resp_refresh, context={"request": request}
            )

            return Response(serializer.data)
        except KeyError as e:
            raise exceptions.ParseError(f"Missing {e}")
        except Exception as e:
            logger.exception("error refreshing Keycloak access_tokens")
            raise exceptions.APIException


class WhoAmIView(APIView):
    authentication_classes = [OSAuth]
    permission_classes = [IsAuthenticated]

    serializer_class = UserSerializer

    def get(self, request: Request, format=None):
        serializer = self.serializer_class(
            instance=request.user, context={"request": request}
        )
        return Response(serializer.data)


# SSO views


class SSOSignInView(APIView):
    def get(self, request: Request):
        redirect_uri = request.GET.get("redirect_uri")
        if not redirect_uri:
            raise exceptions.APIException("Missing SSO redirect_uri")

        kc_client = kc_client_from_settings()
        params = {
            "client_id": kc_client.client_id,
            "response_type": "code",
            "scope": "openid email profile",
            "redirect_uri": redirect_uri,
        }

        return redirect(
            f"{kc_client.url_realm()}/protocol/openid-connect/auth?{urlencode(params)}"
        )


class SSOAuthCodeView(APIView):
    serializer_class = TokenResponseSerializer

    def get(self, request: Request):
        code = request.GET.get("code")
        if not code:
            raise exceptions.APIException("Missing SSO authorization code")

        redirect_uri = request.GET.get("redirect_uri")
        if not redirect_uri:
            raise exceptions.APIException("Missing SSO redirect_uri")

        # Fetch access- & refresh-token using the authroization code
        token = None
        try:
            token = kc_client.token_from_code(code, redirect_uri)
        except KeycloakError as e:
            handle_keycloak_error(e)

        if not token:
            logger.error("Token is None after successful fetch from Keycloak")
            raise exceptions.AuthenticationFailed()

        # Get user-info & sync SSO permissions to keycloak
        user_info = kc_client.user_info(token.access_token)
        if user_info.sso_privilege_list:
            privilege_list = parse_kc_sso_privilege_list(user_info.sso_privilege_list)

            kc_adm_client = kc_adm_client_from_settings()
            kc_adm_token = kc_adm_client.auth(
                username=settings.KEYCLOAK_ADMIN_USERNAME,
                password=settings.KEYCLOAK_ADMIN_PASSWORD,
            )
            kc_user = kc_adm_client.get_realm_user(
                kc_adm_token, settings.KEYCLOAK_REALM, user_info.sub
            )

            # Update user attributes
            kc_user.attributes.org_admin = (
                [privilege_list[settings.OSAUTH_KC_USER_ATTR_ORG_ADMIN]]
                if settings.OSAUTH_KC_USER_ATTR_ORG_ADMIN in privilege_list
                else []
            )
            kc_user.attributes.suborg_admin = (
                [privilege_list[settings.OSAUTH_KC_USER_ATTR_SUBORG_ADMIN]]
                if settings.OSAUTH_KC_USER_ATTR_SUBORG_ADMIN in privilege_list
                else []
            )
            kc_user.attributes.branch_admin = (
                [privilege_list[settings.OSAUTH_KC_USER_ATTR_BRANCH_ADMIN]]
                if settings.OSAUTH_KC_USER_ATTR_BRANCH_ADMIN in privilege_list
                else []
            )
            kc_user.attributes.employee = (
                [privilege_list[settings.OSAUTH_KC_USER_ATTR_ORG_EMPLOYEE]]
                if settings.OSAUTH_KC_USER_ATTR_ORG_EMPLOYEE in privilege_list
                else []
            )

            kc_adm_client.update_realm_user(
                kc_adm_token,
                settings.KEYCLOAK_REALM,
                user_info.sub,
                kc_user,
            )

        # Return the token to the frontend
        serializer = self.serializer_class(instance=token, context={"request": request})
        return Response(serializer.data)

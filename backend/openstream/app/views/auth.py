import logging
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from app.models import (
    SlideshowPlayerAPIKey,
)
from django.conf import settings

logger = logging.getLogger(__name__)

from app.permissions import (
    handle_branch_request,
    CanManageBranchAPIKey,
)


class ValidateTokenView(APIView):
    """
    Validates the provided JWT token.
    Relies on IsAuthenticated permission class to handle validation.
    """

    permission_classes = [IsAuthenticated]

    def get(self, request):
        return Response({"detail": "Token is valid"}, status=status.HTTP_200_OK)


class GetUsernameFromTokenView(APIView):
    """
    Endpoint to retrieve the username based on the provided JWT token.
    """

    permission_classes = [IsAuthenticated]

    def get(self, request, *args, **kwargs) -> Response:
        try:
            from rest_framework_simplejwt.authentication import JWTAuthentication

            jwt_authenticator = JWTAuthentication()
            user, token = jwt_authenticator.authenticate(request)

            if user:
                return Response({"username": user.username}, status=status.HTTP_200_OK)
            else:
                return Response(
                    {"detail": "Invalid token"}, status=status.HTTP_401_UNAUTHORIZED
                )
        except Exception as e:
            logger.error(f"Error decoding token: {e}")
            return Response(
                {"detail": "An error occurred while processing the token."},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )


class BranchAPIKeyView(APIView):
    permission_classes = [IsAuthenticated, CanManageBranchAPIKey]

    @handle_branch_request
    def get(self, request, branch):
        # Permission already checked by CanManageBranchAPIKey

        # Access the API key directly via the branch's one-to-one relation
        try:
            api_key_obj = branch.api_key
        except SlideshowPlayerAPIKey.DoesNotExist:
            return Response(
                {"detail": "No API key found for this branch."},
                status=status.HTTP_404_NOT_FOUND,
            )

        return Response(
            {
                "branch_id": branch.id,
                "api_key": str(api_key_obj.key),
                "is_active": api_key_obj.is_active,
            },
            status=status.HTTP_200_OK,
        )


class UserAPIKeyView(APIView):
    """
    This view is used for fetching and (optionally) regenerating a user's API key.
    """

    permission_classes = [IsAuthenticated]

    def get(self, request, *args, **kwargs):
        from app.models import SlideshowPlayerAPIKey
        import uuid

        api_key, created = SlideshowPlayerAPIKey.objects.get_or_create(
            user=request.user
        )
        return Response({"api_key": str(api_key.key)}, status=status.HTTP_200_OK)

    def post(self, request, *args, **kwargs):
        from app.models import SlideshowPlayerAPIKey
        import uuid

        api_key, _ = SlideshowPlayerAPIKey.objects.get_or_create(user=request.user)
        api_key.key = uuid.uuid4()
        api_key.save()
        return Response({"api_key": str(api_key.key)}, status=status.HTTP_200_OK)


class FrontdeskAPIKey(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        # Return the API key with the property name expected by the frontend
        return Response({"apiKey": settings.FRONTDESK_API_KEY}, status=200)


class TokenOrAPIKeyMixin:
    """
    Mixin to handle both JWT token and API key authentication
    """

    def check_auth(self, request):
        # Check for a Bearer token if available.
        auth_header = request.headers.get("Authorization")
        if auth_header and auth_header.startswith("Bearer "):
            # JWT authentication already handled by DRF
            if hasattr(request, "user") and request.user.is_authenticated:
                return request.user

        # Check for X-API-KEY
        api_key = request.headers.get("X-API-KEY")
        if api_key:
            key_obj = SlideshowPlayerAPIKey.objects.filter(
                key=api_key, is_active=True
            ).first()
            if key_obj:
                return key_obj

        # Fallback: if request.user is already authenticated.
        if hasattr(request, "user") and request.user and request.user.is_authenticated:
            return request.user

        return None

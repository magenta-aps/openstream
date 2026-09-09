from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from app.models import (
    SlideshowPlayerAPIKey,
)
from django.conf import settings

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


class FrontdeskAPIKey(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        # Return the API key with the property name expected by the frontend
        return Response({"apiKey": settings.FRONTDESK_API_KEY}, status=200)

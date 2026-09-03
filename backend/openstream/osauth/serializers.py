from rest_framework import serializers


class SignOutResponseSerializer(serializers.Serializer):
    redirect_url = serializers.CharField()


# Both of these carry a Keycloak URL the client is expected to navigate to, and
# they stay separate serializers because they answer different questions —
# "where do I end this session" and "where does this user manage it" — and only
# happen to have the same one field today.
class AccountConsoleResponseSerializer(serializers.Serializer):
    redirect_url = serializers.CharField()

from rest_framework import serializers


class SignOutResponseSerializer(serializers.Serializer):
    redirect_url = serializers.CharField()

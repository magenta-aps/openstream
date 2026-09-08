"""Serializers for theme assets like colors and fonts."""

import re

from rest_framework import serializers

from app.models import (
    THEME_COLOR_ROLES,
    THEME_FONT_ROLES,
    CustomColor,
    CustomFont,
    OrganisationTheme,
    TextFormattingSettings,
)

HEX_COLOR = re.compile(r"#[0-9A-Fa-f]{6}")


class CustomColorSerializer(serializers.ModelSerializer):
    class Meta:
        model = CustomColor
        fields = ["id", "name", "hex_value", "type", "position", "organisation"]
        read_only_fields = ["id", "organisation"]

    def validate(self, data):
        """Ensure the color name is unique within the same organisation."""
        organisation = self.context.get("organisation")
        name = data.get("name")

        if organisation and name:
            color_id = self.instance.id if self.instance else None
            if (
                CustomColor.objects.filter(organisation=organisation, name=name)
                .exclude(id=color_id)
                .exists()
            ):
                raise serializers.ValidationError(
                    {
                        "message": "A color with this name already exists in this organisation."
                    }
                )

        return data


class CustomFontSerializer(serializers.ModelSerializer):
    class Meta:
        model = CustomFont
        fields = ["id", "name", "font_url", "position", "organisation"]
        read_only_fields = ["id", "organisation"]

    def validate(self, data):
        """Ensure the font name is unique within the same organisation."""
        organisation = self.context.get("organisation")
        name = data.get("name")

        if organisation and name:
            font_id = self.instance.id if self.instance else None
            if (
                CustomFont.objects.filter(organisation=organisation, name=name)
                .exclude(id=font_id)
                .exists()
            ):
                raise serializers.ValidationError(
                    {
                        "message": "A font with this name already exists in this organisation."
                    }
                )

        return data


class TextFormattingSettingsSerializer(serializers.ModelSerializer):
    class Meta:
        model = TextFormattingSettings
        fields = [
            "id",
            "organisation",
            "allow_bold",
            "allow_italic",
            "allow_underline",
        ]
        read_only_fields = ["id", "organisation"]


def derive_ink(surface_hex):
    """
    Pure black or pure white, whichever reads on `surface_hex`.

    This is `ink`, the one role an administrator is never asked for. It exists
    for the things that must be drawn rather than styled — ddf-events paints its
    QR code onto a canvas, and a canvas takes a colour value, not a var() — so
    the only requirement on it is maximum contrast against the surface it lands
    on. A frontend test asserts exactly that for every built-in theme, and a
    theme that let someone choose black-on-black would be the one shape that
    breaks it.

    Relative luminance per WCAG, with the sRGB transfer function undone first;
    the 0.179 threshold is the luminance at which black and white contrast
    equally.
    """

    def channel(value):
        srgb = value / 255
        return srgb / 12.92 if srgb <= 0.04045 else ((srgb + 0.055) / 1.055) ** 2.4

    red, green, blue = (int(surface_hex[i : i + 2], 16) for i in (1, 3, 5))
    luminance = 0.2126 * channel(red) + 0.7152 * channel(green) + 0.0722 * channel(blue)

    return "#000" if luminance > 0.179 else "#fff"


class OrganisationThemeSerializer(serializers.ModelSerializer):
    # The writable side of the fonts is ids; the readable side is the names and
    # URLs, because that is what a renderer needs and it would otherwise have to
    # fetch the font list separately and join the two by hand — in the slide-type
    # iframe, which has neither the font list nor the editor's modules.
    fonts = serializers.SerializerMethodField()

    class Meta:
        model = OrganisationTheme
        fields = [
            "id",
            "name",
            "colors",
            "position",
            "organisation",
            "fonts",
            "font_default",
            *(f"font_{role.replace('-', '_')}" for role in THEME_FONT_ROLES),
        ]
        read_only_fields = ["id", "organisation"]

    def get_fonts(self, theme):
        """Role -> {name, font_url}, omitting the roles with no font set."""
        fonts = {}

        for role in ("default", *THEME_FONT_ROLES):
            font = getattr(theme, f"font_{role.replace('-', '_')}")
            if font:
                fonts[role] = {"name": font.name, "font_url": font.font_url}

        return fonts

    def validate_colors(self, colors):
        """
        Exactly the colour roles, each a six-digit hex.

        A theme is deliberately self-contained: there is no inheriting the roles
        you did not fill in from some built-in, because a slide painting half its
        roles from one theme and half from another is not a look anyone chose.
        """
        if not isinstance(colors, dict):
            raise serializers.ValidationError("Colours must be an object.")

        # `ink` is derived, so it is accepted and ignored rather than rejected —
        # a client that round-trips a theme it just read back should not fail.
        supplied = {role for role in colors if role != "ink"}
        expected = set(THEME_COLOR_ROLES)

        if missing := sorted(expected - supplied):
            raise serializers.ValidationError(
                f"Missing colour roles: {', '.join(missing)}."
            )
        if unknown := sorted(supplied - expected):
            raise serializers.ValidationError(
                f"Unknown colour roles: {', '.join(unknown)}."
            )

        for role in THEME_COLOR_ROLES:
            if not HEX_COLOR.fullmatch(str(colors[role])):
                raise serializers.ValidationError(
                    f"Colour for '{role}' must be a #RRGGBB value."
                )

        cleaned = {role: str(colors[role]) for role in THEME_COLOR_ROLES}
        cleaned["ink"] = derive_ink(cleaned["surface"])

        return cleaned

    def validate(self, data):
        """Unique name within the organisation, and fonts the org actually owns."""
        organisation = self.context.get("organisation")
        name = data.get("name")

        if organisation and name:
            theme_id = self.instance.id if self.instance else None
            if (
                OrganisationTheme.objects.filter(organisation=organisation, name=name)
                .exclude(id=theme_id)
                .exists()
            ):
                raise serializers.ValidationError(
                    {
                        "message": "A theme with this name already exists in this organisation."
                    }
                )

        # A font from another organisation would resolve to a URL this
        # organisation's displays are not meant to load, so reject it here
        # rather than let it through as a broken @font-face at render time.
        if organisation:
            font_fields = ["font_default"] + [
                f"font_{role.replace('-', '_')}" for role in THEME_FONT_ROLES
            ]
            for field in font_fields:
                font = data.get(field)
                if font and font.organisation_id != organisation.id:
                    raise serializers.ValidationError(
                        {field: "That font belongs to another organisation."}
                    )

        return data

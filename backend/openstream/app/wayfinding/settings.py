"""Display settings of a wayfinding system (WAYFINDING_SPEC.md §7.3, §7.7)."""

COLOR_ROLES = ("primary", "accent", "background", "text")

DEFAULT_DISPLAY_SETTINGS = {
    "title": "",
    "panel_side": "left",
    # How much the map image is dimmed so pins and routes stand out (0..0.6).
    "map_dim": 0.15,
    # Custom color id per role; null = the neutral built-in theme color.
    "colors": {role: None for role in COLOR_ROLES},
    # css_family of a custom font; "" = the default font.
    "font": "",
    # Seconds without touch before the display resets to its idle state.
    "idle_timeout": 30,
}

IDLE_TIMEOUT_RANGE = (15, 120)
MAP_DIM_RANGE = (0.0, 0.6)
MAX_TITLE_LENGTH = 100


def normalize_display_settings(value):
    """Validate display settings and fill in defaults.

    Returns (settings, errors) where errors maps field names to messages.
    """
    if value is None:
        value = {}
    if not isinstance(value, dict):
        return dict(DEFAULT_DISPLAY_SETTINGS), {
            "display_settings": "Must be an object."
        }
    errors = {}
    result = {
        **DEFAULT_DISPLAY_SETTINGS,
        "colors": dict(DEFAULT_DISPLAY_SETTINGS["colors"]),
    }

    title = value.get("title", "")
    if not isinstance(title, str) or len(title) > MAX_TITLE_LENGTH:
        errors["title"] = f"Must be text of at most {MAX_TITLE_LENGTH} characters."
    else:
        result["title"] = title

    panel_side = value.get("panel_side", "left")
    if panel_side not in ("left", "right"):
        errors["panel_side"] = 'Must be "left" or "right".'
    else:
        result["panel_side"] = panel_side

    map_dim = value.get("map_dim", DEFAULT_DISPLAY_SETTINGS["map_dim"])
    if (
        isinstance(map_dim, bool)
        or not isinstance(map_dim, (int, float))
        or not MAP_DIM_RANGE[0] <= map_dim <= MAP_DIM_RANGE[1]
    ):
        errors["map_dim"] = (
            f"Must be a number from {MAP_DIM_RANGE[0]} to {MAP_DIM_RANGE[1]}."
        )
    else:
        result["map_dim"] = float(map_dim)

    colors = value.get("colors") or {}
    if not isinstance(colors, dict):
        errors["colors"] = "Must be an object."
    else:
        for role in COLOR_ROLES:
            color = colors.get(role)
            if color is not None and (
                isinstance(color, bool) or not isinstance(color, int)
            ):
                errors[f"colors.{role}"] = "Must be a custom color id or null."
            else:
                result["colors"][role] = color

    font = value.get("font", "")
    if not isinstance(font, str) or len(font) > 255:
        errors["font"] = "Must be a font family name."
    else:
        result["font"] = font

    idle_timeout = value.get("idle_timeout", DEFAULT_DISPLAY_SETTINGS["idle_timeout"])
    low, high = IDLE_TIMEOUT_RANGE
    if (
        isinstance(idle_timeout, bool)
        or not isinstance(idle_timeout, int)
        or not low <= idle_timeout <= high
    ):
        errors["idle_timeout"] = (
            f"Must be a whole number of seconds from {low} to {high}."
        )
    else:
        result["idle_timeout"] = idle_timeout

    return result, errors

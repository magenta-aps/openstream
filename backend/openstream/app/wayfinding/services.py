"""Reading and saving whole wayfinding systems.

The editor loads a system as one payload and saves it back as one payload
(WAYFINDING_SPEC.md §9). Saving updates existing rows by id, creates new ones
and deletes removed ones; it never deletes and recreates everything, because
screen markers carry display links and POIs carry opening hour exceptions.
New objects arrive with temporary client ids (any id that isn't an existing
row of this system), and the response maps them to real ids.
"""

import math
import re
import zoneinfo
from urllib.parse import urljoin

from django.conf import settings
from django.db import IntegrityError, transaction
from django.db.models import Count

from app.models import (
    WAYFINDING_LANGUAGES,
    CustomColor,
    DisplayWebsite,
    Document,
    FloorConnector,
    FloorConnectorStop,
    WayfindingCategory,
    WayfindingHoursException,
    WayfindingMap,
    WayfindingMarker,
    WayfindingPOI,
    WayfindingScreen,
    WayfindingSystem,
)
from app.wayfinding import hours, routing
from app.wayfinding.images import MapImageError, render_display_image
from app.wayfinding.settings import normalize_display_settings

HEX_COLOR = re.compile(r"^#[0-9a-fA-F]{6}$")

# Created with every new system; names per supported language. Amenity
# categories are quick buttons on the display that route to the nearest POI.
DEFAULT_CATEGORIES = [
    ({"da": "Butikker", "en": "Shops"}, "shopping_bag", "#486373", False),
    ({"da": "Mad og drikke", "en": "Food & drink"}, "restaurant", "#c2185b", False),
    ({"da": "Service", "en": "Services"}, "support_agent", "#5e35b1", False),
    ({"da": "Toiletter", "en": "Toilets"}, "wc", "#1e88e5", True),
    ({"da": "Udgange", "en": "Exits"}, "door_open", "#2e7d32", True),
    ({"da": "Information", "en": "Information"}, "info", "#00838f", True),
    ({"da": "Elevatorer", "en": "Elevators"}, "elevator", "#6d4c41", True),
    ({"da": "Parkering", "en": "Parking"}, "local_parking", "#3949ab", True),
    ({"da": "Førstehjælp", "en": "First aid"}, "medical_services", "#d32f2f", True),
]


class SaveError(Exception):
    """The payload is invalid; `errors` is a list of human-readable problems."""

    def __init__(self, errors):
        super().__init__("; ".join(errors))
        self.errors = errors


class ConflictError(Exception):
    """The system was saved by someone else since the client loaded it."""


def file_url(request, field):
    """Absolute URL of a stored file, like DocumentSerializer.file_url."""
    if not field:
        return None
    media_url = getattr(settings, "MEDIA_URL", "")
    if media_url and media_url.startswith("http"):
        return urljoin(media_url, field.name)
    url = field.url
    if request is not None and not url.startswith("http"):
        return request.build_absolute_uri(url)
    return url


def create_system(branch, name, default_language="da"):
    """A new system with the default categories."""
    with transaction.atomic():
        system = WayfindingSystem.objects.create(
            branch=branch,
            name=name,
            default_language=default_language,
            languages=[default_language],
        )
        for position, (names, icon, color, is_amenity) in enumerate(DEFAULT_CATEGORIES):
            WayfindingCategory.objects.create(
                system=system,
                name=names[default_language],
                icon=icon,
                color=color,
                is_amenity=is_amenity,
                position=position,
                translations={
                    language: {"name": text}
                    for language, text in names.items()
                    if language != default_language
                },
            )
    return system


def reference_map_id(system):
    """The reference map (first added) whose rotation offset is always 0."""
    return (
        WayfindingMap.objects.filter(system=system)
        .order_by("id")
        .values_list("id", flat=True)
        .first()
    )


def serialize_map(request, map_):
    return {
        "id": map_.id,
        "name": map_.name,
        "image": map_.image_id,
        "image_url": file_url(request, map_.image.file),
        "display_image_url": file_url(request, map_.display_image)
        or file_url(request, map_.image.file),
        "image_width": map_.image_width,
        "image_height": map_.image_height,
        "level": map_.level,
        "kind": map_.kind,
        "building": map_.building,
        "metres_per_width": map_.metres_per_width,
        "rotation": map_.rotation,
        "walkways": map_.walkways or {"nodes": [], "edges": []},
        "poi_marker": map_.poi_marker,
    }


def serialize_screen(screen):
    display = screen.display
    return {
        "id": screen.id,
        "map": screen.map_id,
        "name": screen.name,
        "x": screen.x,
        "y": screen.y,
        "rotation": screen.rotation,
        "display": screen.display_id,
        "display_name": display.name if display else None,
    }


def serialize_category(category):
    return {
        "id": category.id,
        "name": category.name,
        "icon": category.icon,
        "color": category.color,
        "is_amenity": category.is_amenity,
        "position": category.position,
        "translations": category.translations or {},
    }


def serialize_poi(request, poi):
    return {
        "id": poi.id,
        "map": poi.map_id,
        "name": poi.name,
        "x": poi.x,
        "y": poi.y,
        "entrance_direction": poi.entrance_direction,
        "outline": poi.outline or [],
        "doors": poi.doors or [],
        "marker": poi.marker,
        "category": poi.category_id,
        "icon": poi.icon,
        "logo": poi.logo_id,
        "logo_url": file_url(request, poi.logo.file) if poi.logo else None,
        "description": poi.description,
        "hours_mode": poi.hours_mode,
        "opening_hours": poi.opening_hours or {},
        "opening_hours_note": poi.opening_hours_note,
        "keywords": poi.keywords,
        "translations": poi.translations or {},
    }


def serialize_connector(connector):
    return {
        "id": connector.id,
        "name": connector.name,
        "type": connector.type,
        "direction": connector.direction,
        "base_cost": connector.base_cost,
        "cost_per_level": connector.cost_per_level,
        "step_free": connector.step_free,
        "stops": [
            {"map": stop.map_id, "x": stop.x, "y": stop.y}
            for stop in sorted(connector.stops.all(), key=lambda s: s.map_id)
        ],
    }


def serialize_exception(exception):
    return {
        "id": exception.id,
        "date_from": exception.date_from.isoformat(),
        "date_to": exception.date_to.isoformat(),
        "intervals": exception.intervals or [],
        "label": exception.label,
        "translations": exception.translations or {},
        "applies_to_building_hours": exception.applies_to_building_hours,
        "pois": sorted(poi.id for poi in exception.pois.all()),
    }


def serialize_system(system, request=None):
    """The editor payload for a whole system."""
    maps = list(
        WayfindingMap.objects.filter(system=system)
        .select_related("image")
        .order_by("building", "level", "id")
    )
    screens = WayfindingScreen.objects.filter(map__system=system).select_related(
        "display"
    )
    pois = WayfindingPOI.objects.filter(map__system=system).select_related("logo")
    connectors = FloorConnector.objects.filter(system=system).prefetch_related("stops")
    return {
        "id": system.id,
        "name": system.name,
        "branch": system.branch_id,
        "updated_at": system.updated_at.isoformat(),
        "default_language": system.default_language,
        "languages": system.languages or [system.default_language],
        "supported_languages": list(WAYFINDING_LANGUAGES),
        "timezone": system.timezone,
        "building_hours": system.building_hours or {},
        "display_settings": normalize_display_settings(system.display_settings)[0],
        "logo": system.logo_id,
        "logo_url": file_url(request, system.logo.file) if system.logo else None,
        "reference_map": reference_map_id(system),
        "issue_count": system.issue_count,
        "maps": [serialize_map(request, m) for m in maps],
        "screens": [serialize_screen(s) for s in screens],
        "categories": [
            serialize_category(c)
            for c in WayfindingCategory.objects.filter(system=system)
        ],
        "pois": [serialize_poi(request, p) for p in pois],
        "connectors": [serialize_connector(c) for c in connectors],
        "connector_defaults": routing.CONNECTOR_DEFAULTS,
    }


def snapshot(system):
    """The routing engine's plain-data view of a system."""
    maps = WayfindingMap.objects.filter(system=system).order_by("id")
    return {
        "maps": [
            {
                "id": m.id,
                "level": m.level,
                "width": m.image_width,
                "height": m.image_height,
                "metres_per_width": m.metres_per_width,
                "walkways": m.walkways or {"nodes": [], "edges": []},
            }
            for m in maps
        ],
        "screens": [
            {"id": s.id, "map": s.map_id, "x": s.x, "y": s.y}
            for s in WayfindingScreen.objects.filter(map__system=system).order_by("id")
        ],
        "pois": [
            {
                "id": p.id,
                "map": p.map_id,
                "x": p.x,
                "y": p.y,
                "entrance": p.entrance_direction,
                "doors": p.doors or [],
            }
            for p in WayfindingPOI.objects.filter(map__system=system).order_by("id")
        ],
        "connectors": [
            {
                "id": c.id,
                "type": c.type,
                "direction": c.direction,
                "base_cost": c.base_cost,
                "cost_per_level": c.cost_per_level,
                "stops": [
                    {"map": s.map_id, "x": s.x, "y": s.y}
                    for s in sorted(c.stops.all(), key=lambda s: s.map_id)
                ],
            }
            for c in FloorConnector.objects.filter(system=system)
            .prefetch_related("stops")
            .order_by("id")
        ],
    }


def recompute_routes(system):
    """Rebuild the precomputed route table and issue count."""
    data = snapshot(system)
    system.routes = routing.compute_routes(data)
    system.issue_count = routing.issue_count(routing.analyze(data))
    WayfindingSystem.objects.filter(pk=system.pk).update(
        routes=system.routes, issue_count=system.issue_count
    )


def refresh_display_image(map_):
    """Render the player copy of the map image and store the image size."""
    content, width, height = render_display_image(map_.image)
    if map_.display_image:
        map_.display_image.delete(save=False)
    map_.display_image.save(content.name, content, save=False)
    map_.image_width = width
    map_.image_height = height


# --------------------------------------------------------------------------
# Validation helpers
# --------------------------------------------------------------------------


def _is_number(value):
    return (
        isinstance(value, (int, float))
        and not isinstance(value, bool)
        and math.isfinite(value)
    )


def _is_int(value):
    return isinstance(value, int) and not isinstance(value, bool)


def _text(errors, label, value, max_length, required=True):
    if value is None:
        value = ""
    if not isinstance(value, str):
        errors.append(f"{label} must be text.")
        return ""
    value = value.strip()
    if required and not value:
        errors.append(f"{label} is required.")
    if len(value) > max_length:
        errors.append(f"{label} must be at most {max_length} characters.")
    return value


def _coordinate(errors, label, item):
    for axis in ("x", "y"):
        value = item.get(axis)
        if not _is_number(value) or not 0 <= value <= 1:
            errors.append(f"{label}: {axis} must be a number from 0 to 1.")


# Limits on a place's shape and entrances, so a payload can't grow unbounded.
MAX_OUTLINE_POINTS = 200
MAX_DOORS = 20


def _points(errors, label, value, maximum, minimum=0):
    """A list of normalized {"x", "y"} points, cleaned; [] when invalid."""
    if value in (None, ""):
        return []
    if not isinstance(value, list) or not all(isinstance(p, dict) for p in value):
        errors.append(f"{label} must be a list of points.")
        return []
    if len(value) > maximum:
        errors.append(f"{label} can have at most {maximum} points.")
        return []
    if value and len(value) < minimum:
        errors.append(f"{label} needs at least {minimum} points.")
        return []
    before = len(errors)
    for point in value:
        _coordinate(errors, label, point)
    if len(errors) > before:
        return []
    return [{"x": float(p["x"]), "y": float(p["y"])} for p in value]


def _doors(errors, label, value):
    """A place's entrances: points with an optional facing "direction"."""
    doors = _points(errors, label, value, MAX_DOORS)
    for door, raw in zip(doors, value or []):
        direction = raw.get("direction")
        door["direction"] = (
            None if direction is None else _rotation(errors, label, direction)
        )
    return doors


def _rotation(errors, label, value):
    if not _is_int(value) or not 0 <= value <= 359:
        errors.append(f"{label}: rotation must be a whole number from 0 to 359.")
        return 0
    return value


def _translations(errors, label, value, fields, languages):
    if value in (None, ""):
        return {}
    if not isinstance(value, dict):
        errors.append(f"{label}: translations must be an object.")
        return {}
    result = {}
    for language, texts in value.items():
        if language not in WAYFINDING_LANGUAGES:
            errors.append(f"{label}: unsupported language {language}.")
            continue
        if not isinstance(texts, dict):
            errors.append(f"{label}: translations for {language} must be an object.")
            continue
        cleaned = {}
        for field, max_length in fields.items():
            text = texts.get(field)
            if text in (None, ""):
                continue
            if not isinstance(text, str) or len(text) > max_length:
                errors.append(
                    f"{label}: {language} {field} must be text of at most "
                    f"{max_length} characters."
                )
                continue
            cleaned[field] = text.strip()
        if cleaned:
            result[language] = cleaned
    return result


def _walkways(errors, label, value):
    if value in (None, ""):
        return {"nodes": [], "edges": []}
    if not isinstance(value, dict):
        errors.append(f"{label}: walkways must be an object.")
        return {"nodes": [], "edges": []}
    nodes, edges = [], []
    node_positions = {}
    for node in value.get("nodes") or []:
        if not isinstance(node, dict) or not isinstance(node.get("id"), str):
            errors.append(f"{label}: every walkway node needs a text id.")
            continue
        if node["id"] in node_positions:
            errors.append(f"{label}: duplicate walkway node {node['id']}.")
            continue
        _coordinate(errors, f"{label} node {node['id']}", node)
        node_positions[node["id"]] = (node.get("x"), node.get("y"))
        nodes.append({"id": node["id"], "x": node.get("x"), "y": node.get("y")})
    edge_ids = set()
    for edge in value.get("edges") or []:
        if not isinstance(edge, dict) or not isinstance(edge.get("id"), str):
            errors.append(f"{label}: every walkway edge needs a text id.")
            continue
        if edge["id"] in edge_ids:
            errors.append(f"{label}: duplicate walkway edge {edge['id']}.")
            continue
        edge_ids.add(edge["id"])
        a, b = edge.get("a"), edge.get("b")
        if a not in node_positions or b not in node_positions:
            errors.append(f"{label}: edge {edge['id']} refers to a missing node.")
            continue
        if a == b or node_positions[a] == node_positions[b]:
            errors.append(f"{label}: edge {edge['id']} has no length.")
            continue
        edges.append({"id": edge["id"], "a": a, "b": b})
    return {"nodes": nodes, "edges": edges}


def _unique(errors, label, names):
    seen = set()
    for name in names:
        key = name.casefold()
        if key in seen:
            errors.append(f'{label} "{name}" is used more than once.')
        seen.add(key)


class _Ids:
    """Resolves references that may be real ids or temporary client ids."""

    def __init__(self, existing):
        self.existing = {str(pk): pk for pk in existing}
        self.created = {}

    def is_existing(self, value):
        return value is not None and str(value) in self.existing

    def resolve(self, value):
        key = str(value)
        if key in self.created:
            return self.created[key]
        return self.existing.get(key)


def _organisation_documents(system, ids, label, errors, allowed_types=None):
    """Documents with the given ids from the system's organisation."""
    ids = {i for i in ids if i is not None}
    invalid = [i for i in ids if not _is_int(i)]
    if invalid:
        errors.append(f"{label}: invalid document id.")
    organisation = system.branch.suborganisation.organisation
    documents = {
        d.id: d
        for d in Document.objects.filter(
            id__in=[i for i in ids if _is_int(i)],
            branch__suborganisation__organisation=organisation,
        )
    }
    for document_id in ids:
        if _is_int(document_id) and document_id not in documents:
            errors.append(f"{label}: document {document_id} was not found.")
        elif (
            allowed_types is not None
            and document_id in documents
            and documents[document_id].file_type not in allowed_types
        ):
            errors.append(
                f'{label}: "{documents[document_id].title}" has an unsupported '
                "file type."
            )
    return documents


# --------------------------------------------------------------------------
# Saving
# --------------------------------------------------------------------------


def _park_removed_names(
    system, maps_in, categories_in, connectors_in, map_ids, category_ids, connector_ids
):
    """Rename rows that are about to be removed.

    Names are unique per system, and removed rows are deleted after the new
    ones are written (a category can only go once no POI uses it), so a new
    row reusing a removed row's name would otherwise collide.
    """
    for model, items, ids in (
        (WayfindingMap, maps_in, map_ids),
        (WayfindingCategory, categories_in, category_ids),
        (FloorConnector, connectors_in, connector_ids),
    ):
        kept = {ids.resolve(i.get("id")) for i in items if ids.is_existing(i.get("id"))}
        for row in model.objects.filter(system=system).exclude(id__in=kept):
            model.objects.filter(pk=row.pk).update(name=f"~removed-{row.pk}")


def save_system(system, payload, force=False):
    """Save a whole system from an editor payload.

    Returns {"id_map": {temporary id: real id}}. Raises SaveError for an
    invalid payload and ConflictError if the system changed since the client
    loaded it (unless force is set).
    """
    if not isinstance(payload, dict):
        raise SaveError(["The payload must be an object."])
    if not force and payload.get("updated_at") not in (
        None,
        system.updated_at.isoformat(),
    ):
        raise ConflictError()

    errors = []
    organisation = system.branch.suborganisation.organisation

    # --- System fields ----------------------------------------------------
    name = _text(errors, "Name", payload.get("name", system.name), 255)
    if (
        name
        and WayfindingSystem.objects.filter(branch=system.branch, name__iexact=name)
        .exclude(pk=system.pk)
        .exists()
    ):
        errors.append(f'A wayfinding system named "{name}" already exists.')

    languages = payload.get("languages", system.languages) or []
    default_language = payload.get("default_language", system.default_language)
    if not isinstance(languages, list) or any(
        lang not in WAYFINDING_LANGUAGES for lang in languages
    ):
        errors.append("Unsupported language.")
        languages = [system.default_language]
    if default_language not in WAYFINDING_LANGUAGES:
        errors.append("Unsupported default language.")
    elif default_language not in languages:
        languages = [default_language, *languages]
    languages = list(dict.fromkeys(languages))

    timezone_name = payload.get("timezone", system.timezone)
    try:
        zoneinfo.ZoneInfo(str(timezone_name))
    except (zoneinfo.ZoneInfoNotFoundError, ValueError):
        errors.append(f"Unknown timezone: {timezone_name}.")

    display_settings, settings_errors = normalize_display_settings(
        payload.get("display_settings", system.display_settings)
    )
    errors.extend(f"Display settings: {k}: {v}" for k, v in settings_errors.items())
    color_ids = [c for c in display_settings["colors"].values() if c is not None]
    if color_ids:
        known = set(
            CustomColor.objects.filter(
                id__in=color_ids, organisation=organisation
            ).values_list("id", flat=True)
        )
        if set(color_ids) - known:
            errors.append("Display settings: unknown custom color.")

    building_hours = payload.get("building_hours", system.building_hours) or {}
    errors.extend(f"Building hours: {e}" for e in hours.validate_weekly(building_hours))

    logo_id = payload.get("logo", system.logo_id)

    # --- Collections ------------------------------------------------------
    maps_in = payload.get("maps", [])
    screens_in = payload.get("screens", [])
    categories_in = payload.get("categories", [])
    pois_in = payload.get("pois", [])
    connectors_in = payload.get("connectors", [])
    for label, value in (
        ("maps", maps_in),
        ("screens", screens_in),
        ("categories", categories_in),
        ("pois", pois_in),
        ("connectors", connectors_in),
    ):
        if not isinstance(value, list) or not all(isinstance(i, dict) for i in value):
            raise SaveError([f"{label} must be a list of objects."])

    map_ids = _Ids(
        WayfindingMap.objects.filter(system=system).values_list("id", flat=True)
    )
    category_ids = _Ids(
        WayfindingCategory.objects.filter(system=system).values_list("id", flat=True)
    )
    screen_ids = _Ids(
        WayfindingScreen.objects.filter(map__system=system).values_list("id", flat=True)
    )
    poi_ids = _Ids(
        WayfindingPOI.objects.filter(map__system=system).values_list("id", flat=True)
    )
    connector_ids = _Ids(
        FloorConnector.objects.filter(system=system).values_list("id", flat=True)
    )
    referenced_maps = {str(m.get("id")) for m in maps_in}
    referenced_categories = {str(c.get("id")) for c in categories_in}

    documents = _organisation_documents(
        system,
        [m.get("image") for m in maps_in],
        "Maps",
        errors,
        allowed_types={"png", "jpeg", "WebP", "gif", "svg"},
    )
    logo_documents = _organisation_documents(
        system,
        [logo_id] + [p.get("logo") for p in pois_in],
        "Logos",
        errors,
        allowed_types={"png", "jpeg", "WebP", "gif", "svg"},
    )

    _unique(errors, "Map", [_text([], "", m.get("name"), 255) for m in maps_in])
    for index, item in enumerate(maps_in):
        label = f'Map "{item.get("name") or index + 1}"'
        _text(errors, f"{label} name", item.get("name"), 255)
        if not _is_int(item.get("image")):
            errors.append(f"{label}: an image is required.")
        if not _is_int(item.get("level")) or not -100 <= item.get("level") <= 200:
            errors.append(f"{label}: level must be a whole number.")
        if item.get("kind", "indoor") not in WayfindingMap.Kind.values:
            errors.append(f"{label}: unknown kind.")
        scale = item.get("metres_per_width")
        if scale is not None and (not _is_number(scale) or scale <= 0):
            errors.append(f"{label}: the scale must be a positive number.")
        _rotation(errors, label, item.get("rotation", 0))
        item["_walkways"] = _walkways(errors, label, item.get("walkways"))
        if item.get("poi_marker", WayfindingMarker.PIN) not in WayfindingMarker.values:
            errors.append(f"{label}: unknown place marker.")
        _text(errors, f"{label} building", item.get("building"), 255, required=False)

    _unique(
        errors, "Category", [_text([], "", c.get("name"), 100) for c in categories_in]
    )
    for item in categories_in:
        label = f'Category "{item.get("name")}"'
        _text(errors, f"{label} name", item.get("name"), 100)
        if not HEX_COLOR.match(str(item.get("color", ""))):
            errors.append(f"{label}: the color must look like #RRGGBB.")
        if not _is_int(item.get("position", 0)) or item.get("position", 0) < 0:
            errors.append(f"{label}: position must be a whole number.")
        item["_translations"] = _translations(
            errors, label, item.get("translations"), {"name": 100}, languages
        )

    _unique(errors, "Screen", [_text([], "", s.get("name"), 255) for s in screens_in])
    display_ids = [s.get("display") for s in screens_in if s.get("display") is not None]
    displays = {
        d.id: d
        for d in DisplayWebsite.objects.filter(
            id__in=[d for d in display_ids if _is_int(d)], branch=system.branch
        )
    }
    if len(display_ids) != len(set(map(str, display_ids))):
        errors.append("A display can only stand at one screen marker per system.")
    for item in screens_in:
        label = f'Screen "{item.get("name")}"'
        _text(errors, f"{label} name", item.get("name"), 255)
        if str(item.get("map")) not in referenced_maps:
            errors.append(f"{label}: unknown map.")
        _coordinate(errors, label, item)
        _rotation(errors, label, item.get("rotation", 0))
        display = item.get("display")
        if display is not None and display not in displays:
            errors.append(f"{label}: the display was not found in this branch.")

    names_per_map = {}
    for item in pois_in:
        names_per_map.setdefault(str(item.get("map")), []).append(
            _text([], "", item.get("name"), 255)
        )
    for names in names_per_map.values():
        _unique(errors, "Place", names)
    for item in pois_in:
        label = f'Place "{item.get("name")}"'
        _text(errors, f"{label} name", item.get("name"), 255)
        if str(item.get("map")) not in referenced_maps:
            errors.append(f"{label}: unknown map.")
        if str(item.get("category")) not in referenced_categories:
            errors.append(f"{label}: a category is required.")
        _coordinate(errors, label, item)
        item["_outline"] = _points(
            errors, f"{label}: the outline", item.get("outline"), MAX_OUTLINE_POINTS, 3
        )
        item["_doors"] = _doors(errors, f"{label}: the entrances", item.get("doors"))
        # Entrances replace the entrance direction, so it's dropped then.
        if item["_doors"]:
            item["entrance_direction"] = None
        elif item.get("entrance_direction") is not None:
            _rotation(errors, f"{label} entrance", item["entrance_direction"])
        if item.get("marker") not in (None, "", *WayfindingMarker.values):
            errors.append(f"{label}: unknown marker.")
        _text(errors, f"{label} icon", item.get("icon"), 64, required=False)
        _text(
            errors, f"{label} description", item.get("description"), 255, required=False
        )
        _text(errors, f"{label} keywords", item.get("keywords"), 500, required=False)
        _text(
            errors,
            f"{label} opening hours note",
            item.get("opening_hours_note"),
            255,
            required=False,
        )
        hours_mode = item.get("hours_mode", WayfindingPOI.HoursMode.BUILDING)
        if hours_mode not in WayfindingPOI.HoursMode.values:
            errors.append(f"{label}: unknown opening hours mode.")
        if hours_mode == WayfindingPOI.HoursMode.OWN:
            errors.extend(
                f"{label}: {e}"
                for e in hours.validate_weekly(item.get("opening_hours") or {})
            )
        item["_translations"] = _translations(
            errors,
            label,
            item.get("translations"),
            {
                "name": 255,
                "description": 255,
                "opening_hours_note": 255,
                "keywords": 500,
            },
            languages,
        )

    _unique(
        errors, "Connector", [_text([], "", c.get("name"), 255) for c in connectors_in]
    )
    for item in connectors_in:
        label = f'Connector "{item.get("name")}"'
        _text(errors, f"{label} name", item.get("name"), 255)
        if item.get("type") not in FloorConnector.Type.values:
            errors.append(f"{label}: unknown type.")
        if item.get("direction", "both") not in FloorConnector.Direction.values:
            errors.append(f"{label}: unknown direction.")
        for field in ("base_cost", "cost_per_level"):
            value = item.get(field)
            if value is not None and (not _is_number(value) or value < 0):
                errors.append(f"{label}: {field} must be zero or more.")
        stops = item.get("stops") or []
        if not isinstance(stops, list):
            errors.append(f"{label}: stops must be a list.")
            continue
        stop_maps = [str(stop.get("map")) for stop in stops if isinstance(stop, dict)]
        if len(stop_maps) != len(set(stop_maps)):
            errors.append(f"{label}: at most one stop per map.")
        for stop in stops:
            if (
                not isinstance(stop, dict)
                or str(stop.get("map")) not in referenced_maps
            ):
                errors.append(f"{label}: a stop is on an unknown map.")
                continue
            _coordinate(errors, f"{label} stop", stop)

    if errors:
        raise SaveError(errors)

    # --- Write ------------------------------------------------------------
    try:
        with transaction.atomic():
            _park_removed_names(
                system,
                maps_in,
                categories_in,
                connectors_in,
                map_ids,
                category_ids,
                connector_ids,
            )
            system.name = name
            system.languages = languages
            system.default_language = default_language
            system.timezone = timezone_name
            system.display_settings = display_settings
            system.building_hours = hours.normalize_weekly(building_hours)
            system.logo = logo_documents.get(logo_id) if logo_id else None
            system.save()

            existing_maps = {
                m.id: m for m in WayfindingMap.objects.filter(system=system)
            }
            for item in maps_in:
                map_ = (
                    existing_maps.get(map_ids.resolve(item["id"]))
                    if map_ids.is_existing(item.get("id"))
                    else WayfindingMap(system=system)
                )
                image_changed = map_.pk is None or map_.image_id != item["image"]
                map_.name = item["name"].strip()
                map_.image = documents[item["image"]]
                map_.level = item["level"]
                map_.kind = item.get("kind", "indoor")
                map_.building = (item.get("building") or "").strip()
                map_.metres_per_width = item.get("metres_per_width")
                map_.rotation = item.get("rotation", 0)
                map_.walkways = item["_walkways"]
                map_.poi_marker = item.get("poi_marker", WayfindingMarker.PIN)
                if image_changed or not map_.display_image or not map_.image_width:
                    try:
                        refresh_display_image(map_)
                    except MapImageError as error:
                        raise SaveError([f'Map "{map_.name}": {error}']) from error
                map_.save()
                if not map_ids.is_existing(item.get("id")):
                    map_ids.created[str(item.get("id"))] = map_.id
            kept_maps = {map_ids.resolve(m["id"]) for m in maps_in}

            existing_categories = {
                c.id: c for c in WayfindingCategory.objects.filter(system=system)
            }
            for item in categories_in:
                category = (
                    existing_categories.get(category_ids.resolve(item["id"]))
                    if category_ids.is_existing(item.get("id"))
                    else WayfindingCategory(system=system)
                )
                category.name = item["name"].strip()
                category.icon = (item.get("icon") or "").strip()
                category.color = item["color"]
                category.is_amenity = bool(item.get("is_amenity"))
                category.position = item.get("position", 0)
                category.translations = item["_translations"]
                category.save()
                if not category_ids.is_existing(item.get("id")):
                    category_ids.created[str(item.get("id"))] = category.id

            existing_screens = {
                s.id: s for s in WayfindingScreen.objects.filter(map__system=system)
            }
            # Clear display links first so moving a display between markers
            # doesn't trip over itself.
            WayfindingScreen.objects.filter(map__system=system).update(display=None)
            for item in screens_in:
                screen = (
                    existing_screens.get(screen_ids.resolve(item["id"]))
                    if screen_ids.is_existing(item.get("id"))
                    else WayfindingScreen()
                )
                screen.map_id = map_ids.resolve(item["map"])
                screen.name = item["name"].strip()
                screen.x = float(item["x"])
                screen.y = float(item["y"])
                screen.rotation = item.get("rotation", 0)
                screen.display = displays.get(item.get("display"))
                screen.save()
                if not screen_ids.is_existing(item.get("id")):
                    screen_ids.created[str(item.get("id"))] = screen.id

            existing_pois = {
                p.id: p for p in WayfindingPOI.objects.filter(map__system=system)
            }
            # Removed POIs go first, so renaming a place to the name of a
            # removed one doesn't collide.
            kept_pois = {
                poi_ids.resolve(p["id"])
                for p in pois_in
                if poi_ids.is_existing(p.get("id"))
            }
            WayfindingPOI.objects.filter(map__system=system).exclude(
                id__in=kept_pois
            ).delete()
            for item in pois_in:
                poi = (
                    existing_pois.get(poi_ids.resolve(item["id"]))
                    if poi_ids.is_existing(item.get("id"))
                    else WayfindingPOI()
                )
                poi.map_id = map_ids.resolve(item["map"])
                poi.category_id = category_ids.resolve(item["category"])
                poi.name = item["name"].strip()
                poi.x = float(item["x"])
                poi.y = float(item["y"])
                poi.entrance_direction = item.get("entrance_direction")
                poi.outline = item["_outline"]
                poi.doors = item["_doors"]
                poi.marker = item.get("marker") or ""
                poi.icon = (item.get("icon") or "").strip()
                poi.logo = logo_documents.get(item.get("logo"))
                poi.description = (item.get("description") or "").strip()
                poi.hours_mode = item.get(
                    "hours_mode", WayfindingPOI.HoursMode.BUILDING
                )
                poi.opening_hours = (
                    hours.normalize_weekly(item.get("opening_hours") or {})
                    if poi.hours_mode == WayfindingPOI.HoursMode.OWN
                    else {}
                )
                poi.opening_hours_note = (item.get("opening_hours_note") or "").strip()
                poi.keywords = (item.get("keywords") or "").strip()
                poi.translations = item["_translations"]
                poi.save()
                if not poi_ids.is_existing(item.get("id")):
                    poi_ids.created[str(item.get("id"))] = poi.id

            existing_connectors = {
                c.id: c for c in FloorConnector.objects.filter(system=system)
            }
            kept_connectors = set()
            for item in connectors_in:
                connector = (
                    existing_connectors.get(connector_ids.resolve(item["id"]))
                    if connector_ids.is_existing(item.get("id"))
                    else FloorConnector(system=system)
                )
                defaults = routing.CONNECTOR_DEFAULTS[item["type"]]
                connector.name = item["name"].strip()
                connector.type = item["type"]
                connector.direction = item.get("direction") or defaults["direction"]
                connector.base_cost = (
                    item["base_cost"]
                    if item.get("base_cost") is not None
                    else defaults["base_cost"]
                )
                connector.cost_per_level = (
                    item["cost_per_level"]
                    if item.get("cost_per_level") is not None
                    else defaults["cost_per_level"]
                )
                connector.step_free = (
                    bool(item["step_free"])
                    if item.get("step_free") is not None
                    else defaults["step_free"]
                )
                connector.save()
                kept_connectors.add(connector.id)
                if not connector_ids.is_existing(item.get("id")):
                    connector_ids.created[str(item.get("id"))] = connector.id
                # Stops have no outside references; replace them.
                connector.stops.all().delete()
                for stop in item.get("stops") or []:
                    FloorConnectorStop.objects.create(
                        connector=connector,
                        map_id=map_ids.resolve(stop["map"]),
                        x=float(stop["x"]),
                        y=float(stop["y"]),
                    )

            FloorConnector.objects.filter(system=system).exclude(
                id__in=kept_connectors
            ).delete()
            kept_screens = {screen_ids.resolve(s["id"]) for s in screens_in}
            WayfindingScreen.objects.filter(map__system=system).exclude(
                id__in=kept_screens
            ).delete()
            kept_categories = {category_ids.resolve(c["id"]) for c in categories_in}
            WayfindingCategory.objects.filter(system=system).exclude(
                id__in=kept_categories
            ).delete()
            removed_maps = WayfindingMap.objects.filter(system=system).exclude(
                id__in=kept_maps
            )
            for map_ in removed_maps:
                if map_.display_image:
                    map_.display_image.delete(save=False)
            removed_maps.delete()

            reference = reference_map_id(system)
            if reference is not None:
                WayfindingMap.objects.filter(pk=reference).update(rotation=0)

            recompute_routes(system)
            system.refresh_from_db()
            notify_screens(system)
    except IntegrityError as error:
        raise SaveError([f"The system couldn't be saved: {error}"]) from error

    id_map = {}
    for ids in (map_ids, category_ids, screen_ids, poi_ids, connector_ids):
        id_map.update(ids.created)
    return {"id_map": id_map}


# --------------------------------------------------------------------------
# Listing, duplicating
# --------------------------------------------------------------------------


def system_summaries(branch, request=None):
    """Rows for the manage-wayfinding-systems list."""
    systems = (
        WayfindingSystem.objects.filter(branch=branch)
        .annotate(
            map_count=Count("maps", distinct=True),
            screen_count=Count("maps__screens", distinct=True),
            poi_count=Count("maps__pois", distinct=True),
        )
        .order_by("name")
    )
    first_maps = {}
    for map_ in (
        WayfindingMap.objects.filter(system__branch=branch)
        .select_related("image")
        .order_by("id")
    ):
        first_maps.setdefault(map_.system_id, map_)
    rows = []
    for system in systems:
        first = first_maps.get(system.id)
        thumbnail = None
        if first is not None:
            thumbnail = file_url(request, first.display_image) or file_url(
                request, first.image.file
            )
        rows.append(
            {
                "id": system.id,
                "name": system.name,
                "updated_at": system.updated_at.isoformat(),
                "map_count": system.map_count,
                "screen_count": system.screen_count,
                "poi_count": system.poi_count,
                "issue_count": system.issue_count,
                "thumbnail_url": thumbnail,
            }
        )
    return rows


def unique_copy_name(branch, name):
    candidate = f"{name} (Copy)"
    number = 2
    while WayfindingSystem.objects.filter(branch=branch, name=candidate).exists():
        candidate = f"{name} (Copy {number})"
        number += 1
    return candidate


def duplicate_system(system):
    """A copy of everything except the display links of screen markers."""
    with transaction.atomic():
        copy = WayfindingSystem.objects.create(
            branch=system.branch,
            name=unique_copy_name(system.branch, system.name),
            display_settings=system.display_settings,
            logo=system.logo,
            default_language=system.default_language,
            languages=system.languages,
            timezone=system.timezone,
            building_hours=system.building_hours,
        )
        category_map = {}
        for category in WayfindingCategory.objects.filter(system=system):
            old_id = category.id
            category.pk = None
            category.system = copy
            category.save()
            category_map[old_id] = category.id
        map_map = {}
        for map_ in WayfindingMap.objects.filter(system=system).order_by("id"):
            old_id = map_.id
            map_.pk = None
            map_.system = copy
            if map_.display_image:
                # Give the copy its own display image file, so deleting one
                # system doesn't remove the other's. Forget the original's
                # file first, or rendering the copy would delete it.
                map_.display_image = None
                try:
                    refresh_display_image(map_)
                except MapImageError:
                    map_.display_image = None
            map_.save()
            map_map[old_id] = map_.id
        for screen in WayfindingScreen.objects.filter(map__system=system):
            screen.pk = None
            screen.map_id = map_map[screen.map_id]
            screen.display = None
            screen.save()
        poi_map = {}
        for poi in WayfindingPOI.objects.filter(map__system=system):
            old_id = poi.id
            poi.pk = None
            poi.map_id = map_map[poi.map_id]
            poi.category_id = category_map[poi.category_id]
            poi.save()
            poi_map[old_id] = poi.id
        for exception in WayfindingHoursException.objects.filter(
            system=system
        ).prefetch_related("pois"):
            poi_ids = [poi_map[p.id] for p in exception.pois.all()]
            exception.pk = None
            exception.system = copy
            exception.save()
            exception.pois.set(poi_ids)
        for connector in FloorConnector.objects.filter(system=system).prefetch_related(
            "stops"
        ):
            stops = list(connector.stops.all())
            connector.pk = None
            connector.system = copy
            connector.save()
            for stop in stops:
                FloorConnectorStop.objects.create(
                    connector=connector,
                    map_id=map_map[stop.map_id],
                    x=stop.x,
                    y=stop.y,
                )
        recompute_routes(copy)
    return copy


def notify_screens(system):
    """Tell screens showing the system that its data changed.

    Opening hour exceptions are saved outside the editor, so they must not
    bump updated_at (that would make the open editor's next save a conflict);
    they notify screens through here instead.
    """
    from app.signals import notify_wayfinding_change

    notify_wayfinding_change(system)


def delete_system(system):
    for map_ in WayfindingMap.objects.filter(system=system):
        if map_.display_image:
            map_.display_image.delete(save=False)
    system.delete()


# --------------------------------------------------------------------------
# Player
# --------------------------------------------------------------------------


def _theme(system):
    """Display settings with custom colors and font resolved for the player."""
    from app.models import CustomFont

    display_settings = normalize_display_settings(system.display_settings)[0]
    organisation = system.branch.suborganisation.organisation
    color_ids = [c for c in display_settings["colors"].values() if c is not None]
    hexes = dict(
        CustomColor.objects.filter(
            id__in=color_ids, organisation=organisation
        ).values_list("id", "hex_value")
    )
    font = None
    if display_settings["font"]:
        font = {"family": display_settings["font"], "url": None}
        for custom in CustomFont.objects.filter(organisation=organisation):
            if custom.css_family == display_settings["font"]:
                font["url"] = custom.font_url
                break
    return {
        **display_settings,
        "colors": {
            role: hexes.get(color_id)
            for role, color_id in display_settings["colors"].items()
        },
        "font": font,
    }


def player_payload(system, screen=None, request=None, today=None):
    """Everything a display needs, for one point of view.

    With a screen marker, only the POIs reachable from it are included, with
    their route options. Without one, all POIs are listed and there are no
    routes (WAYFINDING_SPEC.md §7.1).
    """
    from datetime import date, timedelta

    today = today or date.today()
    maps = list(
        WayfindingMap.objects.filter(system=system)
        .select_related("image")
        .order_by("building", "level", "id")
    )
    routes = (system.routes or {}).get(str(screen.id), {}) if screen else {}
    pois = WayfindingPOI.objects.filter(map__system=system).select_related("logo")
    if screen is not None:
        pois = [p for p in pois if str(p.id) in routes]
    exceptions = WayfindingHoursException.objects.filter(
        system=system, date_to__gte=today - timedelta(days=1)
    ).prefetch_related("pois")
    connectors = FloorConnector.objects.filter(system=system).prefetch_related("stops")
    return {
        "system": {
            "id": system.id,
            "name": system.name,
            "updated_at": system.updated_at.isoformat(),
            "default_language": system.default_language,
            "languages": system.languages or [system.default_language],
            "timezone": system.timezone,
            "building_hours": system.building_hours or {},
            "logo_url": file_url(request, system.logo.file) if system.logo else None,
            "reference_map": reference_map_id(system),
            "theme": _theme(system),
        },
        "maps": [
            {
                "id": m.id,
                "name": m.name,
                "level": m.level,
                "kind": m.kind,
                "building": m.building,
                "rotation": m.rotation,
                "image_url": file_url(request, m.display_image)
                or file_url(request, m.image.file),
                "image_width": m.image_width,
                "image_height": m.image_height,
                "metres_per_width": m.metres_per_width,
                "poi_marker": m.poi_marker,
            }
            for m in maps
        ],
        "categories": [
            serialize_category(c)
            for c in WayfindingCategory.objects.filter(system=system)
        ],
        "pois": [
            {
                key: value
                for key, value in serialize_poi(request, p).items()
                if key != "logo"
            }
            for p in pois
        ],
        "connectors": [
            {
                "id": c["id"],
                "name": c["name"],
                "type": c["type"],
                "stops": c["stops"],
            }
            for c in map(serialize_connector, connectors)
        ],
        "exceptions": [serialize_exception(e) for e in exceptions],
        "pov": (
            {
                "id": screen.id,
                "name": screen.name,
                "map": screen.map_id,
                "x": screen.x,
                "y": screen.y,
                "rotation": screen.rotation,
            }
            if screen
            else None
        ),
        "routes": routes,
    }


# --------------------------------------------------------------------------
# Points of view per display group
# --------------------------------------------------------------------------


def _slideshow_ids_of_group_content(group, now):
    """Slideshows that can play on a group: default and scheduled content."""
    from app.models import (
        RecurringScheduledContent,
        ScheduledContent,
        SlideshowPlaylistItem,
    )

    slideshow_ids = set()
    playlist_ids = set()
    if group.default_slideshow_id:
        slideshow_ids.add(group.default_slideshow_id)
    if group.default_playlist_id:
        playlist_ids.add(group.default_playlist_id)
    for content in ScheduledContent.objects.filter(
        display_website_group=group, end_time__gte=now
    ):
        slideshow_ids.add(content.slideshow_id)
        playlist_ids.add(content.playlist_id)
    for content in RecurringScheduledContent.objects.filter(
        display_website_group=group
    ):
        if content.active_until is None or content.active_until >= now.date():
            slideshow_ids.add(content.slideshow_id)
            playlist_ids.add(content.playlist_id)
    playlist_ids.discard(None)
    slideshow_ids.update(
        SlideshowPlaylistItem.objects.filter(
            slideshow_playlist_id__in=playlist_ids
        ).values_list("slideshow_id", flat=True)
    )
    slideshow_ids.discard(None)
    return slideshow_ids


def group_wayfinding_system_ids(group, now=None):
    """Wayfinding systems shown by any content that can play on a group."""
    from django.utils import timezone

    from app.models import SlideshowWayfindingSystem

    now = now or timezone.now()
    ids = set(
        SlideshowWayfindingSystem.objects.filter(
            slideshow_id__in=_slideshow_ids_of_group_content(group, now)
        ).values_list("wayfinding_system_id", flat=True)
    )
    if group.default_wayfinding_system_id:
        ids.add(group.default_wayfinding_system_id)
    return sorted(ids)


def display_group_points_of_view(branch):
    """Data for the display groups' Wayfinding sections (§8.3)."""
    from app.models import DisplayWebsiteGroup

    groups = [
        {"id": group.id, "system_ids": group_wayfinding_system_ids(group)}
        for group in DisplayWebsiteGroup.objects.filter(branch=branch)
    ]
    used = {pk for group in groups for pk in group["system_ids"]}
    systems = []
    for system in WayfindingSystem.objects.filter(id__in=used).order_by("name"):
        maps = list(
            WayfindingMap.objects.filter(system=system).order_by(
                "building", "level", "id"
            )
        )
        systems.append(
            {
                "id": system.id,
                "name": system.name,
                "maps": [{"id": m.id, "name": m.name} for m in maps],
                "screens": [
                    {
                        "id": s.id,
                        "name": s.name,
                        "map": s.map_id,
                        "display": s.display_id,
                    }
                    for s in WayfindingScreen.objects.filter(
                        map__system=system
                    ).order_by("name")
                ],
            }
        )
    return {"groups": groups, "systems": systems}


def assign_points_of_view(group, assignments):
    """Set which screen marker each display in the group stands at.

    assignments: [{"display", "system", "screen" (or None to clear)}]. A
    marker already linked to another display is moved. Raises SaveError.
    """
    errors = []
    if not isinstance(assignments, list):
        raise SaveError(["assignments must be a list."])
    group_displays = set(
        DisplayWebsite.objects.filter(display_website_group=group).values_list(
            "id", flat=True
        )
    )
    allowed_systems = set(group_wayfinding_system_ids(group))
    cleaned = []
    for item in assignments:
        if not isinstance(item, dict):
            errors.append("Every assignment must be an object.")
            continue
        display, system_id, screen_id = (
            item.get("display"),
            item.get("system"),
            item.get("screen"),
        )
        if display not in group_displays:
            errors.append("The display isn't in this group.")
            continue
        if system_id not in allowed_systems:
            errors.append("The wayfinding system isn't used by this group.")
            continue
        screen = None
        if screen_id is not None:
            screen = WayfindingScreen.objects.filter(
                pk=screen_id, map__system_id=system_id
            ).first()
            if screen is None:
                errors.append("The screen marker wasn't found.")
                continue
        cleaned.append((display, system_id, screen))
    if errors:
        raise SaveError(errors)
    changed = set()
    with transaction.atomic():
        for display, system_id, screen in cleaned:
            WayfindingScreen.objects.filter(
                map__system_id=system_id, display_id=display
            ).update(display=None)
            if screen is not None:
                screen.display_id = display
                screen.save(update_fields=["display"])
            changed.add(system_id)
        for system in WayfindingSystem.objects.filter(id__in=changed):
            # Bump the version so an editor open on this system doesn't
            # silently overwrite the new links on its next save.
            system.save(update_fields=["updated_at"])
            notify_screens(system)

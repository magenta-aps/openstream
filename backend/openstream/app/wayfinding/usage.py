"""Where wayfinding systems, and the documents they use, are referenced."""

from app.models import (
    DisplayWebsiteGroup,
    Slideshow,
    SlideshowWayfindingSystem,
    WayfindingMap,
    WayfindingPOI,
    WayfindingSystem,
)

# The content engine's wayfinding element: {"type": "wayfinding",
# "wayfindingSystemId": <id>, ...} inside a slide's "elements".
WAYFINDING_ELEMENT_TYPE = "wayfinding"
WAYFINDING_ELEMENT_FIELD = "wayfindingSystemId"


def wayfinding_system_ids_in_slides(slideshow_data):
    """Ids of the systems used by wayfinding elements in slide data."""
    ids = set()
    if not isinstance(slideshow_data, dict):
        return ids
    for slide in slideshow_data.get("slides") or []:
        if not isinstance(slide, dict):
            continue
        for element in slide.get("elements") or []:
            if (
                isinstance(element, dict)
                and element.get("type") == WAYFINDING_ELEMENT_TYPE
            ):
                value = element.get(WAYFINDING_ELEMENT_FIELD)
                try:
                    ids.add(int(value))
                except (TypeError, ValueError):
                    continue
    return ids


def sync_slideshow_wayfinding_systems(slideshow):
    """Derive Slideshow.wayfinding_systems from the published version.

    Screens show the published version, so that's what decides which systems
    need a point of view per display. Systems from another branch are
    ignored: an element can only show its own branch's systems.
    """
    version = slideshow.published_version
    ids = wayfinding_system_ids_in_slides(version.slideshow_data) if version else set()
    valid = set(
        WayfindingSystem.objects.filter(
            id__in=ids, branch_id=slideshow.branch_id
        ).values_list("id", flat=True)
    )
    SlideshowWayfindingSystem.objects.filter(slideshow=slideshow).exclude(
        wayfinding_system_id__in=valid
    ).delete()
    existing = set(
        SlideshowWayfindingSystem.objects.filter(slideshow=slideshow).values_list(
            "wayfinding_system_id", flat=True
        )
    )
    SlideshowWayfindingSystem.objects.bulk_create(
        SlideshowWayfindingSystem(slideshow=slideshow, wayfinding_system_id=pk)
        for pk in valid - existing
    )


def system_usage(system):
    """Display groups and slideshows that use a system.

    Covers group default content, published slideshows (via the derived
    relation) and the working copies of slideshows in the branch, so a
    system can't disappear from under a draft either.
    """
    groups = [
        {"name": group.name, "detail": ""}
        for group in DisplayWebsiteGroup.objects.filter(
            default_wayfinding_system=system
        ).order_by("name")
    ]
    slideshows = {}
    for link in SlideshowWayfindingSystem.objects.filter(
        wayfinding_system=system
    ).select_related("slideshow"):
        slideshows[link.slideshow_id] = link.slideshow.name
    for slideshow in Slideshow.objects.filter(branch=system.branch).only(
        "id", "name", "slideshow_data"
    ):
        if system.id in wayfinding_system_ids_in_slides(slideshow.slideshow_data):
            slideshows[slideshow.id] = slideshow.name
    return {
        "display_groups": groups,
        "slideshows": [
            {"name": name, "detail": ""}
            for name in sorted(slideshows.values(), key=str.casefold)
        ],
    }


def document_wayfinding_usage(document):
    """Wayfinding systems that use a document as map image or logo.

    Same {"name", "detail"} shape as the slideshow and template usage lists.
    """
    usage = []
    for map_ in WayfindingMap.objects.filter(image=document).select_related("system"):
        usage.append({"name": map_.system.name, "detail": f"Map: {map_.name}"})
    for poi in WayfindingPOI.objects.filter(logo=document).select_related(
        "map__system"
    ):
        usage.append({"name": poi.map.system.name, "detail": f"Logo: {poi.name}"})
    for system in WayfindingSystem.objects.filter(logo=document):
        usage.append({"name": system.name, "detail": "Logo"})
    return usage

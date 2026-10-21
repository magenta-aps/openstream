"""Opening hours: weekly schedules (WAYFINDING_SPEC.md §5.4).

A weekly schedule is {"mon": [["10:00", "20:00"]], ..., "sun": []}: a list of
intervals per day, [] meaning closed. An interval whose end is at or before
its start crosses midnight (22:00-02:00 is open until 02:00 the next morning).
"""

import re

DAYS = ("mon", "tue", "wed", "thu", "fri", "sat", "sun")
MAX_INTERVALS_PER_DAY = 4
TIME = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")


def minutes(value):
    hours, mins = value.split(":")
    return int(hours) * 60 + int(mins)


def validate_intervals(intervals, label):
    """Problems with one day's list of intervals."""
    errors = []
    if not isinstance(intervals, list):
        return [f"{label} must be a list of intervals."]
    if len(intervals) > MAX_INTERVALS_PER_DAY:
        errors.append(f"{label} has more than {MAX_INTERVALS_PER_DAY} intervals.")
    spans = []
    for interval in intervals:
        if (
            not isinstance(interval, (list, tuple))
            or len(interval) != 2
            or not all(isinstance(t, str) and TIME.match(t) for t in interval)
        ):
            errors.append(f'{label}: intervals must look like ["10:00", "18:00"].')
            continue
        start, end = minutes(interval[0]), minutes(interval[1])
        if start == end:
            errors.append(f"{label}: an interval can't start and end at the same time.")
            continue
        # Crossing midnight runs until the end of the day for overlap checks.
        spans.append((start, end if end > start else 24 * 60))
    spans.sort()
    for (_, end_a), (start_b, _) in zip(spans, spans[1:]):
        if start_b < end_a:
            errors.append(f"{label}: intervals overlap.")
            break
    return errors


def validate_weekly(value):
    """Problems with a weekly schedule; empty when it's valid."""
    if value in (None, {}):
        return []
    if not isinstance(value, dict):
        return ["Opening hours must be an object with one entry per weekday."]
    errors = [f"Unknown day: {day}." for day in value if day not in DAYS]
    for day in DAYS:
        errors.extend(validate_intervals(value.get(day, []), day))
    return errors


def normalize_weekly(value):
    """A valid weekly schedule with every day present and sorted intervals."""
    value = value or {}
    if not value:
        return {}
    return {
        day: sorted(
            ([start, end] for start, end in value.get(day, [])),
            key=lambda interval: minutes(interval[0]),
        )
        for day in DAYS
    }


# --------------------------------------------------------------------------
# Exceptions
# --------------------------------------------------------------------------


def clean_exception(system, data, instance=None):
    """Validate an exception payload.

    Returns (cleaned, errors). cleaned holds the model fields plus "pois", a
    list of POI ids from the system. Two exceptions may not list the same POI
    directly on overlapping dates; an exception that applies via the building
    hours may overlap a direct one (the direct one wins).
    """
    from datetime import date

    from app.models import WAYFINDING_LANGUAGES, WayfindingHoursException, WayfindingPOI

    errors = []
    if not isinstance(data, dict):
        return None, ["The exception must be an object."]

    dates = {}
    for field in ("date_from", "date_to"):
        try:
            dates[field] = date.fromisoformat(str(data.get(field)))
        except ValueError:
            errors.append(f"{field} must be a date (YYYY-MM-DD).")
    if len(dates) == 2 and dates["date_to"] < dates["date_from"]:
        errors.append("The end date must not be before the start date.")

    intervals = data.get("intervals") or []
    errors.extend(validate_intervals(intervals, "Special hours"))

    label = data.get("label") or ""
    if not isinstance(label, str) or len(label) > 100:
        errors.append("The label must be text of at most 100 characters.")
        label = ""

    translations = {}
    raw = data.get("translations") or {}
    if not isinstance(raw, dict):
        errors.append("Translations must be an object.")
    else:
        for language, texts in raw.items():
            text = (texts or {}).get("label") if isinstance(texts, dict) else None
            if language not in WAYFINDING_LANGUAGES:
                errors.append(f"Unsupported language: {language}.")
            elif text:
                if not isinstance(text, str) or len(text) > 100:
                    errors.append("Translated labels must be at most 100 characters.")
                else:
                    translations[language] = {"label": text.strip()}

    building = bool(data.get("applies_to_building_hours"))
    poi_ids = data.get("pois") or []
    if not isinstance(poi_ids, list) or not all(
        isinstance(p, int) and not isinstance(p, bool) for p in poi_ids
    ):
        errors.append("pois must be a list of place ids.")
        poi_ids = []
    poi_ids = sorted(set(poi_ids))
    found = set(
        WayfindingPOI.objects.filter(id__in=poi_ids, map__system=system).values_list(
            "id", flat=True
        )
    )
    if found != set(poi_ids):
        errors.append("Some places don't belong to this wayfinding system.")
    if not building and not poi_ids:
        errors.append(
            "Choose the places the exception applies to, or the building hours."
        )

    if not errors and poi_ids:
        overlapping = (
            WayfindingHoursException.objects.filter(
                system=system,
                pois__in=poi_ids,
                date_from__lte=dates["date_to"],
                date_to__gte=dates["date_from"],
            )
            .exclude(pk=getattr(instance, "pk", None))
            .distinct()
        )
        for other in overlapping:
            names = ", ".join(
                other.pois.filter(id__in=poi_ids)
                .order_by("name")
                .values_list("name", flat=True)
            )
            errors.append(
                f'{names}: already has the exception "{other.label or other.date_from}"'
                " on these dates."
            )

    if errors:
        return None, errors
    return {
        "date_from": dates["date_from"],
        "date_to": dates["date_to"],
        "intervals": sorted(
            ([start, end] for start, end in intervals),
            key=lambda interval: minutes(interval[0]),
        ),
        "label": label.strip(),
        "translations": translations,
        "applies_to_building_hours": building,
        "pois": poi_ids,
    }, []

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

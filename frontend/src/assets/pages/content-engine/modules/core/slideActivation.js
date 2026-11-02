// Values are "YYYY-MM-DD" or "YYYY-MM-DDTHH:MM"; both ends are inclusive.
export function oneTimeRange(slide) {
  const start = slide.activationDate
    ? new Date(
        slide.activationDate.includes("T")
          ? slide.activationDate
          : slide.activationDate + "T00:00",
      )
    : null;
  const end = slide.deactivationDate
    ? new Date(
        slide.deactivationDate.includes("T")
          ? slide.deactivationDate + ":59.999"
          : slide.deactivationDate + "T23:59:59.999",
      )
    : null;
  return { start, end };
}

/**
 * Check whether a slide is currently active according to its activation
 * settings (recurring weekly intervals or a one-time date range).
 */
export function isSlideActive(slide) {
  if (!slide.activationEnabled) return true;

  const now = new Date();
  const currentDay = now.getDay(); // 0 = Sunday, 1 = Monday, etc.
  const currentTime =
    now.getHours().toString().padStart(2, "0") +
    ":" +
    now.getMinutes().toString().padStart(2, "0");

  if (slide.recurringActivation && slide.recurringActivation.enabled) {
    // Check recurring activation
    const recurring = slide.recurringActivation;

    // Check if any intervals match the current day and time
    if (!recurring.intervals || recurring.intervals.length === 0) return false;

    for (const interval of recurring.intervals) {
      if (
        interval.day === currentDay &&
        currentTime >= interval.startTime &&
        currentTime <= interval.endTime
      ) {
        return true;
      }
    }

    return false;
  } else {
    const { start, end } = oneTimeRange(slide);
    if (start && now < start) return false;
    if (end && now > end) return false;

    return true;
  }
}

/**
 * Seconds until the next moment any slide becomes active or inactive, or
 * null if no such moment is coming.
 */
export function secondsUntilNextActivationChange(slides) {
  const now = new Date();
  const boundaries = [];

  for (const slide of slides) {
    if (!slide.activationEnabled) continue;

    if (slide.recurringActivation && slide.recurringActivation.enabled) {
      for (const { day, startTime, endTime } of slide.recurringActivation
        .intervals || []) {
        const daysAhead = (day - now.getDay() + 7) % 7;
        for (const [time, offsetMin] of [
          [startTime, 0],
          [endTime, 1], // endTime is inclusive, so it turns off a minute later
        ]) {
          const [h, m] = time.split(":").map(Number);
          for (const week of [0, 7]) {
            const d = new Date(now);
            d.setDate(d.getDate() + daysAhead + week);
            d.setHours(h, m + offsetMin, 0, 0);
            boundaries.push(d);
          }
        }
      }
    } else {
      const { start, end } = oneTimeRange(slide);
      if (start) boundaries.push(start);
      if (end) boundaries.push(new Date(end.getTime() + 1));
    }
  }

  const next = Math.min(...boundaries.filter((d) => d > now));
  return Number.isFinite(next) ? (next - now) / 1000 : null;
}

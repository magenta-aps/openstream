// SPDX-FileCopyrightText: 2026 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only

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
    // Check one-time activation
    now.setHours(0, 0, 0, 0);
    const start = slide.activationDate
      ? new Date(slide.activationDate + "T00:00:00")
      : null;
    const end = slide.deactivationDate
      ? new Date(slide.deactivationDate + "T00:00:00")
      : null;
    if (start && now < start) return false;
    if (end && now > end) return false;

    return true;
  }
}

/**
 * Walking time for a route option (WAYFINDING_SPEC.md §4). Only shown when
 * every map on the route is calibrated; otherwise distances are guesses.
 */

export const WALKING_SPEED = 1.2; // metres per second

// Seconds spent using a connector: a fixed part plus a part per level.
export const CONNECTOR_SECONDS = {
  elevator: { base: 45, perLevel: 5 },
  stairs: { base: 0, perLevel: 15 },
  escalator: { base: 0, perLevel: 20 },
  ramp: { base: 0, perLevel: 15 },
  exit: { base: 0, perLevel: 0 },
};

/** Seconds to walk a route option, or null when it isn't calibrated. */
export function walkingSeconds(option) {
  if (!option || !option.calibrated) return null;
  let seconds = option.distance / WALKING_SPEED;
  for (const leg of option.legs || []) {
    if (!("via" in leg)) continue;
    const time = CONNECTOR_SECONDS[leg.type] || { base: 0, perLevel: 0 };
    seconds += time.base + time.perLevel * Math.abs(leg.levels || 0);
  }
  return seconds;
}

/** Whole minutes, rounded up; 0 means "under a minute". */
export function walkingMinutes(option) {
  const seconds = walkingSeconds(option);
  if (seconds === null) return null;
  return seconds < 60 ? 0 : Math.ceil(seconds / 60);
}

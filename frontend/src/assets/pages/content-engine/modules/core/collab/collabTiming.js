// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only

// Lightweight connect-timeline logger to diagnose slow room joins.
//
// One timeline is created per room join in collabClient.connectRoom and carried
// through initCollab so the whole "connect -> sync -> seed -> materialize ->
// render" sequence shows up as a single labelled breakdown in the console. Each
// mark logs the delta since the previous mark and the total elapsed since the
// connect started, so it's immediately clear which stage is slow.
//
// Always on (cheap: a handful of marks per join). Filter the devtools console by
// "[collab-timing]" to read the timeline.

export function createTimeline(label) {
  // performance.now() is relative to page navigation start, so `start` doubles
  // as "how far into the page's load did the connect begin" — useful when the
  // browser is throttling the WS handshake behind the page's other requests.
  const start = performance.now();
  let last = start;
  const marks = [];
  console.info(
    `[collab-timing] ${label} connect started at ${start.toFixed(0)}ms into page load`,
  );

  return {
    /** Record a stage transition. `extra` is appended for context (e.g. counts). */
    mark(name, extra) {
      const now = performance.now();
      const sinceLast = now - last;
      const sinceStart = now - start;
      last = now;
      marks.push({ name, sinceLast });
      const tail = extra ? ` ${extra}` : "";
      console.info(
        `[collab-timing] ${label} ${name}: +${sinceLast.toFixed(0)}ms ` +
          `(t=${sinceStart.toFixed(0)}ms)${tail}`,
      );
      return now;
    },

    /** Emit a one-line summary of every stage. Call once the room is ready. */
    summary() {
      const total = performance.now() - start;
      const parts = marks.map((m) => `${m.name} ${m.sinceLast.toFixed(0)}ms`);
      console.info(
        `[collab-timing] ${label} TOTAL ${total.toFixed(0)}ms — ${parts.join(", ")}`,
      );
      return total;
    },
  };
}

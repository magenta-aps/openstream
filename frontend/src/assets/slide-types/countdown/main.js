import "./style.scss";
import { getCountdownSegments } from "../../utils/utils";
import { decodeParams } from "../shared/paramSpec.js";
import { countdownSpec } from "../shared/paramSpecs.js";
import { applyTextColor } from "../shared/slideTheme.js";

/** Space kept free around the countdown when scaling it to the element. */
const PADDING = 16;
const MIN_FONT_SIZE = 8;
const MAX_FONT_SIZE = 800;
/** Iterations of the binary search that scales the text to the element. */
const FIT_STEPS = 12;

const config = decodeParams(countdownSpec);

applyTextColor(config.color);

// Either shape, depending on which clock the countdown was configured to
// follow (see countdownSlideType.generateSlide):
//
// - "YYYY-MM-DDTHH:mm" — a bare wall clock, parsed in this screen's own
//   timezone, so screens in different countries reach zero at their own local
//   time.
// - a full ISO instant with a UTC offset — the same moment on every screen.
const targetTime = new Date(config.target).getTime();

// The unit labels are shown in the language chosen for the countdown, not in
// whatever language this page was rendered in — a screen in slideshow-player
// mode is never signed in, and an editor's language is not the audience's.
// Set it before the first gettext() call.
if (config.lang) {
  document.documentElement.lang = config.lang;
}

const countdownEl = document.getElementById("countdown");

/** Layout of the last render, used to only re-scale the text when it changes. */
let lastLayoutKey = null;
let tickInterval = null;

/**
 * Set the size the countdown is drawn at. The stylesheet derives the labels and
 * gaps from the same property, so they follow along.
 * @param {number} size In px.
 */
function setSize(size) {
  countdownEl.style.setProperty("--countdown-size", `${size}px`);
}

/**
 * Scale the countdown so it fills as much of the element as it can without
 * overflowing.
 */
function fitToElement() {
  const maxWidth = document.documentElement.clientWidth - PADDING * 2;
  const maxHeight = document.documentElement.clientHeight - PADDING * 2;
  if (maxWidth <= 0 || maxHeight <= 0) return;

  // Constrain the box itself as well so a long finished message wraps instead
  // of running off the side of the element.
  countdownEl.style.maxWidth = `${maxWidth}px`;
  countdownEl.style.maxHeight = `${maxHeight}px`;

  let low = MIN_FONT_SIZE;
  let high = MAX_FONT_SIZE;
  let best = MIN_FONT_SIZE;

  for (let step = 0; step < FIT_STEPS; step++) {
    const size = (low + high) / 2;
    setSize(size);

    if (
      countdownEl.scrollWidth <= maxWidth &&
      countdownEl.scrollHeight <= maxHeight
    ) {
      best = size;
      low = size;
    } else {
      high = size;
    }
  }

  setSize(best);
}

/**
 * @param {{value: string, label: string}[]} segments
 */
function renderSegments(segments) {
  countdownEl.classList.remove("countdown--finished");
  countdownEl.replaceChildren(
    ...segments.map((segment) => {
      const segmentEl = document.createElement("div");
      segmentEl.className = "countdown-segment";

      const valueEl = document.createElement("span");
      valueEl.className = "countdown-value";
      valueEl.textContent = segment.value;

      const labelEl = document.createElement("span");
      labelEl.className = "countdown-label";
      labelEl.textContent = segment.label;

      segmentEl.append(valueEl, labelEl);
      return segmentEl;
    }),
  );
}

function renderFinishedMessage() {
  countdownEl.classList.add("countdown--finished");
  countdownEl.textContent = config.message;
}

/**
 * Render the current state of the countdown.
 * @returns {boolean} Whether the countdown has finished.
 */
function tick() {
  const remaining = targetTime - Date.now();
  const finished = remaining <= 0;
  let layoutKey;

  if (finished) {
    renderFinishedMessage();
    layoutKey = "finished";
  } else {
    const segments = getCountdownSegments(remaining);
    renderSegments(segments);
    // The label lengths are part of the key: a segment that goes from
    // "01 second" to "00 seconds" keeps its value width but grows its label,
    // which overflows a countdown that was fitted to the width of the element.
    layoutKey = segments
      .map((segment) => `${segment.value.length}:${segment.label.length}`)
      .join("-");
  }

  if (layoutKey !== lastLayoutKey) {
    lastLayoutKey = layoutKey;
    fitToElement();
  }

  return finished;
}

if (!countdownEl) {
  console.error("Countdown element not found");
} else if (Number.isNaN(targetTime)) {
  // A missing or unparseable target is a misconfiguration; leave the widget
  // blank rather than showing an error on a screen.
  console.error("Countdown has no valid target date:", config.target);
} else {
  // Once the finished message is up nothing changes, so stop ticking.
  if (!tick()) {
    tickInterval = setInterval(() => {
      if (tick()) {
        clearInterval(tickInterval);
        tickInterval = null;
      }
    }, 1000);
  }

  window.addEventListener("resize", fitToElement);
}

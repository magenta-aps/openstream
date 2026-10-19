// One way for a slide to say "nothing to show" or "that failed".
//
// There were five. The booking slides rendered a mock booking row containing
// the words "No events"; ddf-events wrote a bootstrap flex utility stack with an
// inline `height: 100vh; color:#333`; the marquee used a bare `<p class=no-events>`;
// dreambroker and dr-streams each pasted a full inline style attribute into an
// outerHTML assignment, three times over between them. Each looked different,
// and none of them followed the slide's theme.
//
// The markup here is styled by `.st-message` in _slideBase.scss, so these read
// as part of whatever theme the slide is set to.

import { escapeHTML } from "../../utils/utils";

/**
 * Render a message into a container, replacing its contents.
 *
 * @param {HTMLElement | null} container Nothing is rendered when this is null,
 *   so callers do not each need a guard.
 * @param {Object} options
 * @param {string} [options.title] Bold first line. Omit for a bare message.
 * @param {string} [options.text] Explanatory second line.
 * @param {"empty"|"error"} [options.kind="empty"] Errors are tinted; an empty
 *   state is deliberately quiet, since it is a normal thing for a display to
 *   show at the end of a day's bookings.
 */
export function renderSlideMessage(
  container,
  { title, text, kind = "empty" } = {},
) {
  if (!container) return;

  const modifier = kind === "error" ? " st-message--error" : "";
  const titleMarkup = title
    ? `<p class="st-message-title">${escapeHTML(title)}</p>`
    : "";
  const textMarkup = text
    ? `<p class="st-message-text">${escapeHTML(text)}</p>`
    : "";

  container.innerHTML = `
    <div class="st-message${modifier}">
      ${titleMarkup}
      ${textMarkup}
    </div>
  `;
}

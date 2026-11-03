/**
 * The panel of the wayfinding display (WAYFINDING_SPEC.md §7.3–§7.6): search,
 * amenity buttons, category tiles, the A–Z directory, the place card and the
 * route steps. Rendered from the view's state on every change.
 */
import { CONNECTOR_ICONS, placeIcon } from "../icons.js";
import {
  LANGUAGE_NAMES,
  localized,
  shortDate,
  weekdayName,
  wgettext,
} from "../i18n.js";
import { weekOverview } from "../hours.js";
import { groupByName, normalize, searchPlaces } from "../search.js";
import { walkingMinutes } from "../walking.js";
import { renderKeyboard } from "./keyboard.js";

function el(tag, className = "", text = null) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== null) node.textContent = text;
  return node;
}

function icon(name) {
  return el("span", "material-symbols-outlined", name);
}

function tapButton(className, content, onTap, label = null) {
  const button = el("button", className);
  button.type = "button";
  button.append(...content);
  if (label) button.setAttribute("aria-label", label);
  button.addEventListener("click", onTap);
  return button;
}

export function formatMinutes(minutes) {
  if (minutes === null || minutes === undefined) return "";
  return minutes
    ? wgettext("%(minutes)s min").replace("%(minutes)s", minutes)
    : wgettext("< 1 min");
}

/** Text and tone for an opening status, or null when there's nothing to say. */
export function statusText(status) {
  switch (status.state) {
    case "open":
      return {
        tone: "open",
        text: wgettext("Open · closes %(time)s").replace(
          "%(time)s",
          status.closesAt,
        ),
      };
    case "closing_soon":
      return {
        tone: "soon",
        text: wgettext("Closes soon · %(time)s").replace(
          "%(time)s",
          status.closesAt,
        ),
      };
    case "always_open":
      return { tone: "open", text: wgettext("Always open") };
    case "closed": {
      const opens = status.opensAt;
      if (status.exception && (!opens || opens.daysAhead > 0)) {
        const label = status.exceptionLabel || status.exception.label;
        return {
          tone: "closed",
          text: label
            ? wgettext("Closed today · %(label)s").replace("%(label)s", label)
            : wgettext("Closed today"),
        };
      }
      if (!opens) return { tone: "closed", text: wgettext("Closed") };
      if (opens.daysAhead === 0) {
        return {
          tone: "closed",
          text: wgettext("Closed · opens %(time)s").replace(
            "%(time)s",
            opens.time,
          ),
        };
      }
      if (opens.daysAhead === 1) {
        return {
          tone: "closed",
          text: wgettext("Closed · opens tomorrow %(time)s").replace(
            "%(time)s",
            opens.time,
          ),
        };
      }
      return {
        tone: "closed",
        text: wgettext("Closed · opens %(day)s %(time)s")
          .replace("%(day)s", weekdayName(opens.weekday))
          .replace("%(time)s", opens.time),
      };
    }
    default:
      return null;
  }
}

function statusBadge(view, poi) {
  const status = view.model.status(poi, view.now());
  if (status.exception) {
    status.exceptionLabel = localized(status.exception, "label", view.lang);
  }
  const info = statusText(status);
  if (!info) return null;
  const badge = el("span", `wfv-status is-${info.tone}`);
  badge.append(
    el("span", "wfv-status-dot"),
    document.createTextNode(info.text),
  );
  return badge;
}

function placeVisual(view, poi) {
  const category = view.model.category(poi.category);
  if (poi.logo_url) {
    const logo = el("img", "wfv-logo");
    logo.src = poi.logo_url;
    logo.alt = "";
    return logo;
  }
  const badge = el("span", "wfv-place-icon");
  badge.style.background = category?.color || "";
  badge.appendChild(icon(placeIcon(poi, category)));
  return badge;
}

/** A row in a list of places; groups of same-named places show their count. */
function placeRow(view, group) {
  const pois = group.pois;
  const poi = view.model.nearest(pois, view.accessible, view.now()) || pois[0];
  const text = el("span", "wfv-row-text");
  text.appendChild(el("span", "wfv-row-name", group.name));
  const details = [];
  if (pois.length > 1) {
    details.push(
      wgettext("%(count)s locations").replace("%(count)s", pois.length),
    );
  } else if (view.model.maps.length > 1) {
    details.push(view.model.map(poi.map)?.name || "");
  }
  const minutes = view.model.minutes(poi, view.accessible);
  if (minutes !== null) details.push(`🚶 ${formatMinutes(minutes)}`);
  if (details.length)
    text.appendChild(el("span", "wfv-row-details", details.join(" · ")));
  const badge = statusBadge(view, poi);
  if (badge) text.appendChild(badge);
  return tapButton(
    "wfv-row",
    [placeVisual(view, poi), text, icon("chevron_right")],
    () => view.goTo(pois.map((p) => p.id)),
  );
}

/** Same-named places grouped, open ones first, then by name. */
function sortedGroups(view, pois) {
  const groups = groupByName(pois, view.lang);
  const now = view.now();
  return groups.sort((a, b) => {
    const openA = a.pois.some((p) => view.model.isOpen(p, now)) ? 0 : 1;
    const openB = b.pois.some((p) => view.model.isOpen(p, now)) ? 0 : 1;
    return openA - openB || a.name.localeCompare(b.name, view.lang);
  });
}

function header(view, title, onBack) {
  const head = el("div", "wfv-subheader");
  head.appendChild(
    tapButton(
      "wfv-back",
      [icon("arrow_back"), document.createTextNode(` ${wgettext("Back")}`)],
      onBack,
    ),
  );
  if (title) head.appendChild(el("h2", "wfv-subtitle", title));
  return head;
}

function searchField(view) {
  const field = tapButton(
    `wfv-search${view.state.keyboard ? " is-active" : ""}`,
    [
      icon("search"),
      el(
        "span",
        view.state.query ? "" : "wfv-placeholder",
        view.state.query || wgettext("Search places…"),
      ),
    ],
    () =>
      view.setState({
        keyboard: true,
        screen: view.state.query ? "results" : view.state.screen,
      }),
  );
  return field;
}

/** A round category icon with the category's name below. */
function categoryButton(view, category, className, onTap) {
  const badge = el("span", "wfv-amenity-icon");
  badge.style.background = category.color;
  badge.appendChild(icon(category.icon || "location_on"));
  return tapButton(
    className,
    [
      badge,
      el("span", "wfv-amenity-label", localized(category, "name", view.lang)),
    ],
    onTap,
  );
}

/**
 * Show at most two rows of buttons, with a peek at the third, and scroll the
 * rest inside the grid. The scroll position survives re-renders, and the
 * selected category is scrolled into view.
 */
function fitButtonGrid(view, grid) {
  const tops = [
    ...new Set([...grid.children].map((button) => button.offsetTop)),
  ].sort((a, b) => a - b);
  if (tops.length <= 2) return;
  const row = tops[1] - tops[0];
  grid.style.maxHeight = `${tops[2] - tops[0] + row * 0.35}px`;
  grid.classList.add("is-scrollable");
  const atEnd = () =>
    grid.classList.toggle(
      "is-at-end",
      grid.scrollTop + grid.clientHeight >= grid.scrollHeight - 1,
    );
  grid.scrollTop = view.state.buttonScroll || 0;
  const active = grid.querySelector(".is-active");
  if (active) {
    const top = active.offsetTop - tops[0];
    if (
      top < grid.scrollTop ||
      top + active.offsetHeight > grid.scrollTop + grid.clientHeight
    ) {
      grid.scrollTop = top;
    }
  }
  atEnd();
  grid.addEventListener("scroll", () => {
    // Kept in the state (not set with setState: nothing to re-render), so
    // the idle reset starts at the top again.
    view.state.buttonScroll = grid.scrollTop;
    atEnd();
  });
}

function renderHome(view, body) {
  // The buttons stay put while the place list scrolls on its own.
  body.classList.add("has-own-scroll");
  // One grid of buttons: amenities route to the nearest place, then the
  // other categories. Below it, every place in those categories, or only
  // the selected category's; tapping it again shows everything again.
  const amenities = view.model.amenities().slice(0, 6);
  const tiles = view.model.tiles();
  const selected =
    tiles.find((c) => String(c.id) === String(view.state.categoryId)) || null;
  if (amenities.length || tiles.length) {
    const grid = el("div", "wfv-amenities");
    for (const category of amenities) {
      grid.appendChild(
        categoryButton(view, category, "wfv-amenity", () =>
          view.routeToNearest(category),
        ),
      );
    }
    for (const category of tiles) {
      const tile = categoryButton(
        view,
        category,
        `wfv-amenity wfv-tile${category === selected ? " is-active" : ""}`,
        () =>
          view.setState({
            categoryId: category === selected ? null : category.id,
          }),
      );
      tile.setAttribute("aria-pressed", String(category === selected));
      grid.appendChild(tile);
    }
    body.appendChild(grid);
    requestAnimationFrame(() => fitButtonGrid(view, grid));
  }
  const shown = selected ? [selected] : tiles;
  const pois = shown.flatMap((category) => view.model.poisIn(category.id));
  if (pois.length) {
    const list = el("div", "wfv-list wfv-tab-list");
    for (const group of sortedGroups(view, pois)) {
      list.appendChild(placeRow(view, group));
    }
    body.appendChild(list);
  }
  body.appendChild(
    tapButton(
      "wfv-directory-link",
      [
        icon("sort_by_alpha"),
        el("span", "", wgettext("A–Z directory")),
        icon("chevron_right"),
      ],
      () => view.setState({ screen: "directory" }),
    ),
  );
}

function renderResults(view, body) {
  const ids = searchPlaces(view.model.searchIndex(view.lang), view.state.query);
  const pois = ids.map((id) => view.model.poi(id)).filter(Boolean);
  if (!pois.length) {
    body.appendChild(
      el(
        "p",
        "wfv-empty",
        wgettext("No places found for “%(query)s”").replace(
          "%(query)s",
          view.state.query.trim(),
        ),
      ),
    );
    renderHome(view, body);
    return;
  }
  // Keep search relevance, but group same-named places.
  const list = el("div", "wfv-list");
  for (const group of groupByName(pois, view.lang))
    list.appendChild(placeRow(view, group));
  body.appendChild(list);
}

function renderCategory(view, body) {
  const category = view.model.category(view.state.categoryId);
  body.appendChild(
    header(view, localized(category, "name", view.lang), () =>
      view.setState({ screen: "home" }),
    ),
  );
  const list = el("div", "wfv-list");
  for (const group of sortedGroups(view, view.model.poisIn(category.id))) {
    list.appendChild(placeRow(view, group));
  }
  body.appendChild(list);
}

function renderDirectory(view, body) {
  body.appendChild(
    header(view, wgettext("A–Z directory"), () =>
      view.setState({ screen: "home" }),
    ),
  );
  const groups = groupByName(view.model.pois, view.lang).sort((a, b) =>
    a.name.localeCompare(b.name, view.lang),
  );
  const letters = el("div", "wfv-letters");
  const list = el("div", "wfv-list");
  const seen = new Set();
  for (const group of groups) {
    const letter = normalize(group.name).charAt(0).toUpperCase() || "#";
    if (!seen.has(letter)) {
      seen.add(letter);
      const anchor = el("div", "wfv-letter", letter);
      anchor.dataset.letter = letter;
      list.appendChild(anchor);
      letters.appendChild(
        tapButton("wfv-letter-button", [document.createTextNode(letter)], () =>
          anchor.scrollIntoView({ behavior: "smooth", block: "start" }),
        ),
      );
    }
    list.appendChild(placeRow(view, group));
  }
  const wrapper = el("div", "wfv-directory");
  wrapper.append(list, letters);
  body.appendChild(wrapper);
}

function hoursDetails(view, poi, { open = false } = {}) {
  const overview = weekOverview(
    poi,
    view.model.system,
    view.model.exceptions,
    view.now(),
  );
  if (!overview) return null;
  const details = el("details", "wfv-hours");
  details.open = open;
  details.appendChild(el("summary", "", wgettext("Opening hours")));
  const table = el("div", "wfv-week");
  for (const day of overview.week) {
    const row = el("div", `wfv-week-row${day.today ? " is-today" : ""}`);
    row.append(
      el("span", "", weekdayName(day.day, view.lang)),
      el(
        "span",
        "",
        day.intervals.length
          ? day.intervals.map(([a, b]) => `${a}–${b}`).join(", ")
          : wgettext("Closed"),
      ),
    );
    table.appendChild(row);
  }
  details.appendChild(table);
  for (const exception of overview.exceptions) {
    const dates =
      exception.date_from === exception.date_to
        ? shortDate(exception.date_from, view.lang)
        : `${shortDate(exception.date_from, view.lang)}–${shortDate(exception.date_to, view.lang)}`;
    const hours = exception.intervals.length
      ? exception.intervals.map(([a, b]) => `${a}–${b}`).join(", ")
      : wgettext("Closed");
    const label = localized(exception, "label", view.lang);
    details.appendChild(
      el(
        "div",
        "wfv-exception",
        `${dates}${label ? ` · ${label}` : ""}: ${hours}`,
      ),
    );
  }
  const note = localized(poi, "opening_hours_note", view.lang);
  if (note) details.appendChild(el("p", "wfv-note", note));
  return details;
}

function renderPlace(view, body) {
  const pois = view.state.poiIds
    .map((id) => view.model.poi(id))
    .filter(Boolean);
  const poi = view.model.nearest(pois, view.accessible, view.now()) || pois[0];
  if (!poi) {
    view.setState({ screen: "home" });
    return;
  }
  body.appendChild(header(view, null, () => view.back()));
  const card = el("div", "wfv-card");
  const top = el("div", "wfv-card-top");
  top.appendChild(placeVisual(view, poi));
  const titles = el("div");
  titles.appendChild(
    el("h2", "wfv-card-title", localized(poi, "name", view.lang)),
  );
  const category = view.model.category(poi.category);
  const subtitle = [localized(category, "name", view.lang)];
  if (view.model.maps.length > 1)
    subtitle.push(view.model.map(poi.map)?.name || "");
  titles.appendChild(
    el("div", "wfv-card-subtitle", subtitle.filter(Boolean).join(" · ")),
  );
  top.appendChild(titles);
  card.appendChild(top);
  const badge = statusBadge(view, poi);
  if (badge) card.appendChild(badge);
  const hours = hoursDetails(view, poi);
  if (hours && poi.hours_mode !== "always_open") card.appendChild(hours);
  const description = localized(poi, "description", view.lang);
  if (description) card.appendChild(el("p", "wfv-description", description));
  const options = view.model.options(poi);
  if (options.length) {
    const option = options[view.model.preferredOption(poi, view.accessible)];
    const minutes = walkingMinutes(option);
    if (minutes !== null) {
      card.appendChild(
        el(
          "div",
          "wfv-walk",
          `🚶 ${formatMinutes(minutes)} · ${Math.round(option.distance)} m`,
        ),
      );
    }
    card.appendChild(
      tapButton(
        "wfv-primary-button",
        [icon("directions_walk"), el("span", "", wgettext("Show route"))],
        () => view.showRoute(poi),
      ),
    );
  } else if (view.model.pov) {
    card.appendChild(
      el(
        "p",
        "wfv-empty",
        wgettext("There is no route to this place from here."),
      ),
    );
  }
  if (pois.length > 1) {
    card.appendChild(el("h3", "wfv-other-title", wgettext("Other locations")));
    for (const other of pois.filter((p) => p !== poi)) {
      card.appendChild(
        placeRow(view, {
          name:
            view.model.map(other.map)?.name ||
            localized(other, "name", view.lang),
          pois: [other],
        }),
      );
    }
  }
  body.appendChild(card);
}

const transitionIcon = (type) => CONNECTOR_ICONS[type] || "swap_vert";

/** The instruction for changing maps through a connector. */
export function transitionText(view, transition) {
  const connector = view.model.connector(transition.via);
  const target = view.model.map(transition.to_map);
  const name = connector?.name || "";
  const floor = target?.name || "";
  switch (transition.type) {
    case "exit":
      return (
        target?.kind === "outdoor"
          ? wgettext("Go out through %(connector)s")
          : wgettext("Go in through %(connector)s")
      ).replace("%(connector)s", name);
    case "stairs":
      return (
        transition.levels > 0
          ? wgettext("Take the stairs up to %(floor)s")
          : wgettext("Take the stairs down to %(floor)s")
      ).replace("%(floor)s", floor);
    case "escalator":
      return (
        transition.levels > 0
          ? wgettext("Take the escalator up to %(floor)s")
          : wgettext("Take the escalator down to %(floor)s")
      ).replace("%(floor)s", floor);
    default:
      return wgettext("Take %(connector)s to %(floor)s")
        .replace("%(connector)s", name)
        .replace("%(floor)s", floor);
  }
}

function optionLabel(option) {
  if (!option.types.length) return wgettext("Route");
  return option.types
    .map(
      (type) =>
        ({
          elevator: wgettext("Elevator"),
          stairs: wgettext("Stairs"),
          escalator: wgettext("Escalator"),
        })[type],
    )
    .join(" + ");
}

function renderRoute(view, body) {
  const poi = view.model.poi(view.state.routePoi);
  const options = view.model.options(poi);
  const option = options[view.state.optionIndex] || options[0];
  body.appendChild(header(view, null, () => view.back()));
  const card = el("div", "wfv-card");
  const top = el("div", "wfv-card-top");
  top.appendChild(placeVisual(view, poi));
  const titles = el("div");
  if (view.state.nearestOf) {
    const category = view.model.category(view.state.nearestOf);
    titles.appendChild(
      el(
        "div",
        "wfv-card-subtitle",
        wgettext("Nearest %(category)s").replace(
          "%(category)s",
          localized(category, "name", view.lang).toLocaleLowerCase(view.lang),
        ),
      ),
    );
  }
  titles.appendChild(
    el("h2", "wfv-card-title", localized(poi, "name", view.lang)),
  );
  top.appendChild(titles);
  card.appendChild(top);
  const badge = statusBadge(view, poi);
  if (badge) card.appendChild(badge);
  // Shown open: the visitor is on their way and wants to know when it's open.
  const hours = hoursDetails(view, poi, { open: true });
  if (hours && poi.hours_mode !== "always_open") card.appendChild(hours);

  if (options.length > 1) {
    const choices = el("div", "wfv-options");
    options.forEach((candidate, index) => {
      const content = candidate.types.map((type) => icon(transitionIcon(type)));
      content.push(el("span", "", optionLabel(candidate)));
      const minutes = walkingMinutes(candidate);
      if (minutes !== null)
        content.push(el("span", "wfv-option-time", formatMinutes(minutes)));
      choices.appendChild(
        tapButton(
          `wfv-option${index === view.state.optionIndex ? " is-active" : ""}`,
          content,
          () => view.chooseOption(index),
        ),
      );
    });
    card.appendChild(choices);
  }

  const minutes = walkingMinutes(option);
  if (minutes !== null) {
    card.appendChild(
      el(
        "div",
        "wfv-walk",
        `🚶 ${formatMinutes(minutes)} · ${Math.round(option.distance)} m`,
      ),
    );
  }

  const steps = el("ol", "wfv-steps");
  const walking = option.legs.filter((leg) => !("via" in leg));
  const transitions = option.legs.filter((leg) => "via" in leg);
  walking.forEach((leg, index) => {
    const step = el(
      "li",
      `wfv-step${index === view.state.legIndex ? " is-active" : ""}`,
    );
    const mapName = view.model.map(leg.map)?.name || "";
    const transition = transitions[index];
    const text = transition
      ? wgettext("Walk to %(connector)s").replace(
          "%(connector)s",
          view.model.connector(transition.via)?.name || "",
        )
      : wgettext("Walk to %(place)s").replace(
          "%(place)s",
          localized(poi, "name", view.lang),
        );
    step.append(el("span", "wfv-step-map", mapName), el("span", "", text));
    step.addEventListener("click", () => view.showLeg(index));
    steps.appendChild(step);
    if (transition) {
      const change = el("li", "wfv-step is-transition");
      change.append(
        icon(transitionIcon(transition.type)),
        el("span", "", transitionText(view, transition)),
      );
      steps.appendChild(change);
    }
  });
  card.appendChild(steps);

  if (walking.length > 1) {
    const stepper = el("div", "wfv-stepper");
    const previous = tapButton(
      "wfv-step-button",
      [icon("chevron_left")],
      () => view.showLeg(view.state.legIndex - 1),
      wgettext("Previous"),
    );
    previous.disabled = view.state.legIndex === 0;
    const next = tapButton(
      "wfv-step-button",
      [icon("chevron_right")],
      () => view.showLeg(view.state.legIndex + 1),
      wgettext("Next"),
    );
    next.disabled = view.state.legIndex === walking.length - 1;
    stepper.append(
      previous,
      el("span", "", `${view.state.legIndex + 1} / ${walking.length}`),
      next,
    );
    card.appendChild(stepper);
  }

  const candidates = view.state.nearestOf
    ? view.model.poisIn(view.state.nearestOf)
    : view.state.alternatives.map((id) => view.model.poi(id)).filter(Boolean);
  const others = candidates
    .filter((p) => p.id !== poi.id && view.model.options(p).length)
    .sort(
      (a, b) =>
        view.model.cost(a, view.accessible) -
        view.model.cost(b, view.accessible),
    );
  if (others.length) {
    card.appendChild(el("h3", "wfv-other-title", wgettext("Other locations")));
    for (const other of others) {
      card.appendChild(
        placeRow(view, {
          name: `${localized(other, "name", view.lang)}${view.model.maps.length > 1 ? ` · ${view.model.map(other.map)?.name}` : ""}`,
          pois: [other],
        }),
      );
    }
  }
  body.appendChild(card);
}

function renderFooter(view, footer) {
  footer.appendChild(
    tapButton(
      "wfv-footer-button",
      [icon("home"), el("span", "", wgettext("Home"))],
      () => view.home(),
    ),
  );
  const spacer = el("span", "wfv-spacer");
  footer.appendChild(spacer);
  const accessible = tapButton(
    `wfv-footer-button${view.accessible ? " is-active" : ""}`,
    [icon("accessible")],
    () => view.toggleAccessible(),
    wgettext("Accessibility mode"),
  );
  accessible.setAttribute("aria-pressed", view.accessible);
  footer.appendChild(accessible);
  const languages = view.model.system.languages || [];
  if (languages.length > 1) {
    for (const lang of languages) {
      const button = tapButton(
        `wfv-language${lang === view.lang ? " is-active" : ""}`,
        [document.createTextNode(LANGUAGE_NAMES[lang] || lang)],
        () => view.setLanguage(lang),
      );
      button.lang = lang;
      footer.appendChild(button);
    }
  }
}

export function renderPanel(view, panel) {
  panel.replaceChildren();
  const head = el("div", "wfv-panel-header");
  if (view.model.system.logo_url) {
    const logo = el("img", "wfv-header-logo");
    logo.src = view.model.system.logo_url;
    logo.alt = "";
    head.appendChild(logo);
  }
  head.appendChild(
    el("h1", "wfv-title", view.model.theme.title || wgettext("Find your way")),
  );
  panel.appendChild(head);
  if (!["place", "route"].includes(view.state.screen))
    panel.appendChild(searchField(view));

  const body = el("div", "wfv-panel-body");
  switch (view.state.screen) {
    case "results":
      renderResults(view, body);
      break;
    case "category":
      renderCategory(view, body);
      break;
    case "directory":
      renderDirectory(view, body);
      break;
    case "place":
      renderPlace(view, body);
      break;
    case "route":
      renderRoute(view, body);
      break;
    default:
      renderHome(view, body);
  }
  panel.appendChild(body);

  if (view.state.keyboard) {
    const keyboard = el("div", "wfv-keyboard");
    renderKeyboard(keyboard, {
      lang: view.lang,
      value: view.state.query,
      onKey: (query) =>
        view.setState({ query, screen: query.trim() ? "results" : "home" }),
      onClose: () => view.setState({ keyboard: false }),
    });
    panel.appendChild(keyboard);
  }

  const footer = el("div", "wfv-footer");
  renderFooter(view, footer);
  panel.appendChild(footer);
}

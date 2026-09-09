// Element locking + presence via Yjs awareness (Phase 4).
//
// Locks are advisory and live ONLY in awareness (never in the persisted doc),
// so they auto-release when a client disconnects. A client "locks" the element
// it currently has selected by publishing its id in awareness; other clients
// see the lock (outline + name badge) and are blocked from selecting it.
//
// This module imports no Yjs — it operates on the awareness handle passed to
// initLocks(), so elementSelector.js can import it unconditionally (it no-ops
// until collab mode initializes it).

import { showToast } from "../../../../../utils/utils.js";
import { gettext } from "../../../../../utils/locales.js";
import { renderHooks } from "../renderHooks.js";
import { store } from "../slideStore.js";

let awareness = null;

// Slide that was active when this client acquired its current lock; used to
// auto-release when the user navigates to another slide.
let lockAcquiredSlideId = null;

// Deterministic, readable color from a string (stable per user name).
//
// The rolling `hash * 31 + char` accumulator alone is not usable as a hue: two
// names that differ only in their last characters end up with hashes that
// differ by about as much, so `% 360` puts them a couple of degrees apart and
// they read as the same color. That is the common case rather than a corner
// one — "user1"/"user2", or two addresses at the same domain. So finish the
// hash with an avalanche mix (MurmurHash3's fmix32), which spreads any
// one-character change across the whole range, and take the hue and a lightness
// band from separate bits of the result.
function colorFromString(str) {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (hash << 5) - hash + str.charCodeAt(i);
    hash |= 0;
  }

  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x85ebca6b);
  hash ^= hash >>> 13;
  hash = Math.imul(hash, 0xc2b2ae35);
  hash ^= hash >>> 16;
  const mixed = hash >>> 0;

  const hue = mixed % 360;
  // Two bands, both dark enough to keep the white initial legible. They give
  // neighbouring hues a second axis to differ on.
  const lightness = (mixed >>> 9) % 2 ? 35 : 47;
  return `hsl(${hue}, 65%, ${lightness}%)`;
}

export function initLocks(awarenessHandle) {
  awareness = awarenessHandle;
  if (!awareness) return;

  const name = localStorage.getItem("username") || gettext("User");
  awareness.setLocalStateField("user", { name, color: colorFromString(name) });

  awareness.on("change", () => {
    enforceLockTiebreak();
    refreshIndicators();
    renderPresence();
  });
  // Fires on every (non-preview) loadSlide, including same-slide re-renders
  // triggered by remote changes — so release only when the slide actually
  // changed, or every remote update would steal this client's own lock.
  document.addEventListener("content-engine:active-slide-changed", (event) => {
    const slideId = event?.detail?.slideId ?? null;
    if (
      awareness?.getLocalState()?.lockedElementId != null &&
      slideId !== lockAcquiredSlideId
    ) {
      renderHooks.deselectElement();
    }
    refreshIndicators();
  });
  // The binding emits this after re-rendering remote changes (which rebuilds
  // element DOM and would otherwise drop lock indicators).
  document.addEventListener("collab:rerendered", refreshIndicators);
  // The elements sidebar rebuilds its rows on a poll timer; re-apply the
  // per-row lock avatars whenever it does.
  document.addEventListener(
    "content-engine:elements-sidebar-rendered",
    refreshIndicators,
  );
  refreshIndicators();
  renderPresence();
}

function initial(name) {
  return (name || "?").trim().charAt(0).toUpperCase();
}

// A colored circle showing a user's initial. Shared by canvas badge, sidebar
// row, and the top-bar presence row.
function makeCircle(name, color, size, tag = "span") {
  const el = document.createElement(tag);
  el.textContent = initial(name);
  el.title = name || "";
  Object.assign(el.style, {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    width: `${size}px`,
    height: `${size}px`,
    borderRadius: "50%",
    background: color,
    color: "#fff",
    font: `bold ${Math.round(size * 0.5)}px sans-serif`,
    flex: "0 0 auto",
    // Reset native button chrome so a button renders as a clean circle.
    padding: "0",
    appearance: "none",
    WebkitAppearance: "none",
  });
  if (tag === "button") el.type = "button";
  return el;
}

// If another client currently holds the lock for elementId, return its user;
// otherwise null.
function lockOwner(elementId) {
  if (!awareness || elementId == null) return null;
  const mine = awareness.clientID;
  for (const [clientId, state] of awareness.getStates()) {
    if (clientId === mine) continue;
    if (
      state?.lockedElementId != null &&
      String(state.lockedElementId) === String(elementId)
    ) {
      return state.user || { name: gettext("another user") };
    }
  }
  return null;
}

// Try to lock elementId for this client. Returns true if acquired (or if collab
// is not active). Returns false if another client holds it, or loses a
// simultaneous race (lowest Yjs clientID wins).
function acquireLock(elementId) {
  if (!awareness || elementId == null) return true;

  // lockOwner() already rejects any element another (already-propagated) client
  // holds, regardless of clientID. The only case left is a true simultaneous
  // claim that hasn't propagated yet, which enforceLockTiebreak resolves on the
  // next awareness change (deselect + toast on the loser). We deliberately do
  // NOT re-run that tiebreak here by publishing-then-nulling: on a lost race
  // that path silently released the lock on the element the user still had
  // selected, leaving it editable with no lock for another client to grab.
  if (lockOwner(elementId)) return false;

  awareness.setLocalStateField("lockedElementId", elementId);
  lockAcquiredSlideId = store.slides?.[store.currentSlideIndex]?.id ?? null;
  return true;
}

// The synchronous scan in acquireLock can't see a simultaneous claim that
// hasn't propagated yet, so both clients may believe they won. Re-validate on
// every awareness change: if another client claims the same element with a
// lower clientID, this client yields (deterministic, same rule on all peers).
function enforceLockTiebreak() {
  if (!awareness) return;
  const myLock = awareness.getLocalState()?.lockedElementId;
  if (myLock == null) return;
  const mine = awareness.clientID;
  for (const [clientId, state] of awareness.getStates()) {
    if (clientId === mine) continue;
    if (
      state?.lockedElementId != null &&
      String(state.lockedElementId) === String(myLock) &&
      clientId < mine
    ) {
      renderHooks.deselectElement();
      releaseLock();
      showToast(
        gettext("This element is being edited by ") +
          (state.user?.name || gettext("another user")),
        "Info",
      );
      return;
    }
  }
}

export function releaseLock() {
  if (!awareness) return;
  awareness.setLocalStateField("lockedElementId", null);
  lockAcquiredSlideId = null;
}

// Guard for edit paths that mutate an element without selecting it first
// (e.g. sidebar visibility toggle, inline rename, position inputs). Returns
// false + toasts when another user holds the element's lock. No-op when
// collab is off. Z-order drag reordering does NOT use this guard — it checks
// isElementLockedByOther directly (see slideElementsSidebar.js).
export function guardElementEdit(elData) {
  if (!awareness || !elData) return true;
  const owner = lockOwner(elData.id);
  if (owner) {
    showToast(
      gettext("This element is being edited by ") + (owner.name || ""),
      "Info",
    );
    return false;
  }
  return true;
}

// Silent counterpart to guardElementEdit (mirrors isSettingsChangeLocked vs
// guardSettingsChange): true if another user holds the element's lock, without
// a toast. For high-frequency handlers (e.g. live `input` events) where a toast
// per keystroke would be noise — pair with guardElementEdit on the commit/blur.
export function isElementLockedByOther(elData) {
  if (!awareness || !elData) return false;
  return Boolean(lockOwner(elData.id));
}

// True if another user holds a lock on any element of `slide`. Used to block
// slide-level operations (delete, reorder) that would destroy or recreate
// elements mid-edit under the lock holder.
export function slideHasLockedElements(slide) {
  if (!awareness || !slide) return false;
  return (slide.elements || []).some((el) => lockOwner(el.id));
}

// Selection guard for elementSelector.js. Blocks + toasts if the element is
// locked by someone else; otherwise acquires the lock. No-op when collab off.
export function acquireSelectionLock(dataObj) {
  if (!awareness || !dataObj) return true;
  const owner = lockOwner(dataObj.id);
  if (owner) {
    showToast(
      gettext("This element is being edited by ") + (owner.name || ""),
      "Info",
    );
    return false;
  }
  return acquireLock(dataObj.id);
}

function clearIndicators() {
  document
    .querySelectorAll(".collab-lock-badge, .collab-sidebar-avatar")
    .forEach((b) => b.remove());
  document.querySelectorAll("[data-collab-locked]").forEach((el) => {
    el.style.outline = "";
    // Restore the pre-lock inline value: selection-blocked elements carry
    // their own pointer-events: none that must survive a lock/release cycle.
    el.style.pointerEvents = el.dataset.collabPrevPointerEvents || "";
    delete el.dataset.collabPrevPointerEvents;
    el.removeAttribute("data-collab-locked");
  });
}

function refreshIndicators() {
  if (!awareness) return;
  clearIndicators();

  const mine = awareness.clientID;
  awareness.getStates().forEach((state, clientId) => {
    if (clientId === mine) return;
    const elId = state?.lockedElementId;
    if (elId == null || !state.user) return;
    const { name, color } = state.user;

    // Elements sidebar row: show who's editing so it's clear before clicking.
    const row = document.querySelector(`[data-el-id="${elId}"]`);
    if (row) {
      const slot = row.querySelector('[data-role="active-icons"]') || row;
      const avatar = makeCircle(name, color, 16);
      avatar.className = "collab-sidebar-avatar";
      slot.prepend(avatar);
    }

    // Canvas element: outline + interaction lockout + corner badge.
    const dom = document.getElementById(`el-${elId}`);
    if (!dom) return;
    dom.setAttribute("data-collab-locked", "true");
    dom.style.outline = `2px solid ${color}`;
    // Block all interaction (click, dblclick-to-edit, drag) while another user
    // holds this element. The badge keeps pointer-events: none too.
    if (dom.dataset.collabPrevPointerEvents === undefined) {
      dom.dataset.collabPrevPointerEvents = dom.style.pointerEvents || "";
    }
    dom.style.pointerEvents = "none";

    const badge = makeCircle(name, color, 20);
    badge.className = "collab-lock-badge";
    // Sit just inside the element's top-left corner: the element has
    // overflow: hidden, so a badge placed above its edge (the natural spot)
    // would be clipped and never render on the canvas.
    Object.assign(badge.style, {
      position: "absolute",
      top: "2px",
      left: "2px",
      pointerEvents: "none",
      zIndex: "9999",
    });
    dom.appendChild(badge);
  });
}

// --- presence: connected-user avatars in the top bar ---

// Show this many individual avatars before collapsing the rest into a "+N"
// overflow bubble that reveals the full list on click.
const MAX_PRESENCE_AVATARS = 2;

// Signature of the currently rendered user set, so we only rebuild the row when
// users actually join/leave — not on every awareness change (lock/selection
// updates fire constantly and would otherwise close the open overflow popover).
let lastPresenceSig = null;

function makePresenceAvatar(name, color) {
  const avatar = makeCircle(name, color, 26);
  avatar.className = "collab-presence-avatar";
  Object.assign(avatar.style, {
    marginLeft: "-6px",
    border: "2px solid #fff",
    boxSizing: "border-box",
  });
  return avatar;
}

// Unique id per panel so the bubble can target it via the native popover API.
let presencePanelSeq = 0;

// Dropdown listing every connected user. Rendered as a native popover so the
// browser promotes it to the top layer — it can never be clipped or hidden
// behind other UI regardless of z-index or ancestor stacking contexts.
function makePresencePanel(entries) {
  const panel = document.createElement("div");
  panel.className = "collab-presence-panel";
  panel.id = `collab-presence-panel-${presencePanelSeq++}`;
  // "auto" gives us free light-dismiss: outside click and Escape close it.
  panel.popover = "auto";
  Object.assign(panel.style, {
    // Top-layer popovers are out of normal flow; anchor explicitly on open.
    position: "fixed",
    inset: "auto",
    margin: "0",
    minWidth: "180px",
    maxHeight: "280px",
    overflowY: "auto",
    background: "#fff",
    border: "1px solid rgba(0, 0, 0, 0.15)",
    borderRadius: "6px",
    boxShadow: "0 4px 12px rgba(0, 0, 0, 0.15)",
    padding: "6px",
  });

  const heading = document.createElement("div");
  heading.textContent = gettext("Connected users");
  Object.assign(heading.style, {
    fontSize: "11px",
    fontWeight: "600",
    textTransform: "uppercase",
    color: "#6c757d",
    padding: "2px 6px 6px",
  });
  panel.appendChild(heading);

  entries.forEach(([name, color]) => {
    const row = document.createElement("div");
    Object.assign(row.style, {
      display: "flex",
      alignItems: "center",
      gap: "8px",
      padding: "4px 6px",
      whiteSpace: "nowrap",
    });
    const label = document.createElement("span");
    label.textContent = name;
    label.style.fontSize = "13px";
    row.appendChild(makeCircle(name, color, 22));
    row.appendChild(label);
    panel.appendChild(row);
  });

  return panel;
}

// The "+N" bubble plus its click-to-open list of all connected users.
function makeOverflowBubble(allEntries, count) {
  const wrapper = document.createElement("span");
  wrapper.className = "collab-presence-overflow";
  Object.assign(wrapper.style, {
    position: "relative",
    display: "inline-flex",
  });

  const bubble = makeCircle("", "#6c757d", 26, "button");
  bubble.textContent = `+${count}`;
  bubble.title = gettext("Show all connected users");
  bubble.className = "collab-presence-avatar collab-presence-more";
  Object.assign(bubble.style, {
    marginLeft: "-6px",
    border: "2px solid #fff",
    boxSizing: "border-box",
    cursor: "pointer",
    fontSize: "11px",
  });

  const panel = makePresencePanel(allEntries);
  bubble.setAttribute("popovertarget", panel.id);
  wrapper.appendChild(bubble);
  wrapper.appendChild(panel);

  // Anchor the panel under the bubble each time it opens. Native popover
  // toggling (open/close/light-dismiss) is handled by the browser via the
  // popovertarget association above. We set the anchor point in "beforetoggle"
  // (before paint, so no flash) and clamp to the viewport in "toggle", once the
  // panel is laid out and offsetWidth is known.
  panel.addEventListener("beforetoggle", (e) => {
    if (e.newState !== "open") return;
    const rect = bubble.getBoundingClientRect();
    panel.style.left = `${rect.left}px`;
    panel.style.top = `${rect.bottom + 6}px`;
  });
  panel.addEventListener("toggle", (e) => {
    if (e.newState !== "open") return;
    const margin = 8;
    const rect = bubble.getBoundingClientRect();
    // Clamp horizontally so the panel never spills off the viewport edge.
    const maxLeft = window.innerWidth - panel.offsetWidth - margin;
    panel.style.left = `${Math.max(margin, Math.min(rect.left, maxLeft))}px`;
  });

  return wrapper;
}

function renderPresence() {
  if (!awareness) return;
  // The container lives in top-menu.hbs; we only populate the avatars here.
  const container = document.getElementById("collab-presence");
  if (!container) return;

  // One avatar per connected user (dedupe by name; multiple tabs collapse).
  const users = new Map();
  awareness.getStates().forEach((state) => {
    const u = state?.user;
    if (u?.name) users.set(u.name, u.color);
  });

  const entries = [...users.entries()];

  // Skip the rebuild (and keep any open popover) when the user set is unchanged.
  const sig = entries.map(([name, color]) => `${name}~${color}`).join("|");
  if (sig === lastPresenceSig) return;
  lastPresenceSig = sig;

  container.innerHTML = "";

  entries
    .slice(0, MAX_PRESENCE_AVATARS)
    .forEach(([name, color]) =>
      container.appendChild(makePresenceAvatar(name, color)),
    );

  const overflow = entries.length - MAX_PRESENCE_AVATARS;
  if (overflow > 0) {
    container.appendChild(makeOverflowBubble(entries, overflow));
  }
}

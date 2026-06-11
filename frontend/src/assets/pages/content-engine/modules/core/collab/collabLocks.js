// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only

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
function colorFromString(str) {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (hash << 5) - hash + str.charCodeAt(i);
    hash |= 0;
  }
  const hue = Math.abs(hash) % 360;
  return `hsl(${hue}, 65%, 45%)`;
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
function makeCircle(name, color, size) {
  const el = document.createElement("span");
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
  });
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
// (sidebar visibility toggle, z-order drag). Returns false + toasts when
// another user holds the element's lock. No-op when collab is off.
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
    Object.assign(badge.style, {
      position: "absolute",
      top: "0",
      left: "0",
      transform: "translate(-25%, -110%)",
      pointerEvents: "none",
      zIndex: "9999",
    });
    dom.appendChild(badge);
  });
}

// --- presence: connected-user avatars in the top bar ---

function ensurePresenceContainer() {
  let c = document.getElementById("collab-presence");
  if (c) return c;
  const bar = document.querySelector(".top-options-container");
  if (!bar) return null;

  // Own section with a separator, placed just before the Add Element button,
  // keeping the normal left-to-right toolbar flow.
  const anchor = document.getElementById("add-elements-container");
  c = document.createElement("div");
  c.id = "collab-presence";
  c.className = "d-flex align-items-center";
  c.style.paddingLeft = "10px";

  const sep = document.createElement("div");
  sep.className = "vr my-2";

  if (anchor) {
    bar.insertBefore(c, anchor);
    bar.insertBefore(sep, anchor);
  } else {
    bar.appendChild(c);
    bar.appendChild(sep);
  }
  return c;
}

function renderPresence() {
  if (!awareness) return;
  const container = ensurePresenceContainer();
  if (!container) return;

  // One avatar per connected user (dedupe by name; multiple tabs collapse).
  const users = new Map();
  awareness.getStates().forEach((state) => {
    const u = state?.user;
    if (u?.name) users.set(u.name, u.color);
  });

  container.innerHTML = "";
  users.forEach((color, name) => {
    const avatar = makeCircle(name, color, 26);
    avatar.className = "collab-presence-avatar";
    Object.assign(avatar.style, {
      marginLeft: "-6px",
      border: "2px solid #fff",
      boxSizing: "border-box",
    });
    container.appendChild(avatar);
  });
}

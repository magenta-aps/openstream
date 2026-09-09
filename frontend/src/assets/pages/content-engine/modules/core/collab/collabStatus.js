// Connection-status banner for collaborative editing. The sidecar is required
// for editing; if the WebSocket drops, y-websocket auto-reconnects and Yjs
// merges buffered edits on reconnect, but the user needs to know their changes
// aren't reaching the server meanwhile. Shows a prominent banner while
// disconnected, hides it once reconnected.
//
// The banner itself is delayed by BANNER_SHOW_DELAY_MS: a normal connect (or a
// brief reconnect blip) resolves within that window, so delaying avoids a
// flash of the banner on every page load. Hiding it, and the inline indicator,
// stay immediate.

import { gettext } from "../../../../../utils/locales.js";

const BANNER_SHOW_DELAY_MS = 2000;

let banner = null;
let bannerShowTimer = null;

function ensureBanner() {
  if (banner) return banner;
  banner = document.createElement("div");
  banner.id = "collab-connection-banner";
  banner.setAttribute("role", "alert");
  banner.textContent = gettext(
    "Disconnected from the editing server — reconnecting… Changes are not being saved.",
  );
  Object.assign(banner.style, {
    position: "absolute",
    top: "0",
    left: "50%",
    transform: "translateX(-50%)",
    background: "#b00020",
    color: "#fff",
    font: "600 13px sans-serif",
    padding: "6px 16px",
    borderRadius: "0 0 6px 6px",
    zIndex: "100000",
    boxShadow: "0 2px 6px rgba(0, 0, 0, 0.2)",
    display: "none",
  });

  const bannerParent = document.querySelector(".preview-column")
    ? document.querySelector(".preview-column")
    : document.body;
  bannerParent.style.position = "relative";
  bannerParent.appendChild(banner);
  return banner;
}

// Update the inline top-menu indicator (replaces the old bare autosave icon).
// Connected -> green dot + "Connected"; disconnected -> red dot + reconnecting.
function setInlineStatus(connected) {
  const text = document.getElementById("autosave-status-text");
  const dot = document.getElementById("autosave-status-dot");
  const subtext = document.getElementById("autosave-subtext");
  if (text) {
    text.textContent = connected
      ? gettext("Connected")
      : gettext("Reconnecting…");
  }
  if (dot) {
    dot.classList.toggle("bg-success", connected);
    dot.classList.toggle("bg-danger", !connected);
  }
  if (subtext) {
    // Autosave only works while connected; reflect that in the subtext rather
    // than leaving a misleading "Autosave On" under a "Reconnecting…" status.
    subtext.textContent = connected
      ? gettext("Autosave On")
      : gettext("Changes not saved");
  }
}

export function initConnectionStatus(provider) {
  const setConnected = (connected) => {
    if (connected) {
      if (bannerShowTimer) {
        clearTimeout(bannerShowTimer);
        bannerShowTimer = null;
      }
      ensureBanner().style.display = "none";
    } else if (!bannerShowTimer && ensureBanner().style.display !== "block") {
      bannerShowTimer = setTimeout(() => {
        bannerShowTimer = null;
        ensureBanner().style.display = "block";
      }, BANNER_SHOW_DELAY_MS);
    }
    setInlineStatus(connected);
  };

  provider.on("status", (e) => setConnected(e.status === "connected"));
  setConnected(provider.wsconnected === true);
}

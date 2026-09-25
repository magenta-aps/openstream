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
//
// A sidecar on another protocol version (a deploy that bumped it, see
// collabProtocol.js) closes the socket with PROTOCOL_MISMATCH_CLOSE_CODE and
// will refuse every retry. The banner then asks for a reload instead, and
// reconnecting stops for good.

import { gettext } from "../../../../../utils/locales.js";
import { PROTOCOL_MISMATCH_CLOSE_CODE } from "./collabProtocol.js";

const BANNER_SHOW_DELAY_MS = 2000;

let banner = null;
let bannerShowTimer = null;
let protocolMismatch = false;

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

function showProtocolMismatch() {
  protocolMismatch = true;
  if (bannerShowTimer) {
    clearTimeout(bannerShowTimer);
    bannerShowTimer = null;
  }
  const el = ensureBanner();
  el.textContent = gettext(
    "A new version of OpenStream is available. Reload the page to keep editing — changes made since the update are not saved.",
  );
  el.style.display = "block";
  setInlineStatus(false);
  // Not "Reconnecting…": nothing retries any more.
  const text = document.getElementById("autosave-status-text");
  if (text) text.textContent = gettext("Reload required");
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
    if (protocolMismatch) return;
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
  // y-websocket emits connection-close before it schedules the reconnect, and
  // that reconnect is a no-op once shouldConnect is false. (disconnect() would
  // re-enter the close handler for the socket still being closed.)
  provider.on("connection-close", (event) => {
    if (event?.code !== PROTOCOL_MISMATCH_CLOSE_CODE) return;
    provider.shouldConnect = false;
    showProtocolMismatch();
  });
  setConnected(provider.wsconnected === true);
}

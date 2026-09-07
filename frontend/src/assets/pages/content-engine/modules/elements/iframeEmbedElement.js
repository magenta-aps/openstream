/************************************************************
 * iframeEmbedElement.js
 *
 * A plain "type a URL, get an iframe" element. This is the browser-native
 * counterpart to the embed-website element (embedWebsiteElement.js), which
 * renders an Electron <webview> and therefore only shows a placeholder
 * outside the native desktop app. This one renders a real <iframe>, so the
 * site is visible in the editor, the preview and every player.
 ************************************************************/
import { store } from "../core/slideStore.js";
import { pushCurrentSlideState } from "../core/undoRedo.js";
import { loadSlide } from "../core/renderSlide.js";
import { selectElement } from "../core/elementSelector.js";
import { getNewZIndex } from "../utils/domUtils.js";
import {
  getDefaultElementSize,
  getCenteredPosition,
} from "../config/gridConfig.js";
import { showToast } from "../../../../utils/utils.js";
import { gettext } from "../../../../utils/locales.js";

// Only http(s) is embeddable; anything else (javascript:, data:, file: …) is
// rejected so a pasted URL can never execute in the editor's own context.
const ALLOWED_PROTOCOLS = ["http:", "https:"];

// A scheme counts as given only when "//" follows it, so that a bare host:port
// ("intranet:8080") is read as a host and not as the scheme "intranet:". The
// dangerous schemes stay rejected either way: "javascript:alert(1)" has no
// "//", so it is prefixed and then fails to parse as a host.
const HAS_SCHEME = /^[a-z][a-z0-9+.-]*:\/\//i;

/**
 * Normalize a user-entered URL: trim it, prefix "https://" when no scheme is
 * given and verify the result is a cross-origin http(s) URL.
 * @param {string} rawUrl - The raw input value
 * @returns {string|null} The normalized URL, or null when it is unusable
 */
export function normalizeIframeUrl(rawUrl) {
  const trimmed = (rawUrl || "").trim();
  if (!trimmed) return null;

  const withProtocol = HAS_SCHEME.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;

  try {
    const parsed = new URL(withProtocol);
    if (!ALLOWED_PROTOCOLS.includes(parsed.protocol)) return null;
    // Our own origin is refused: a same-origin frame is not sandboxed at all
    // (see the sandbox attribute below), and slides travel between users and
    // sub-orgs, so whoever typed the URL is not necessarily whose session
    // renders it.
    if (parsed.origin === window.location.origin) return null;
    return parsed.href;
  } catch {
    return null;
  }
}

function addIframeEmbedElementToSlide() {
  pushCurrentSlideState();
  const defaultSize = getDefaultElementSize("iframeEmbed");
  const centeredPos = getCenteredPosition(
    defaultSize.width,
    defaultSize.height,
  );

  const newIframeEmbed = {
    id: store.newElementId(),
    type: "iframe-embed",
    url: "",
    gridX: defaultSize.x ?? centeredPos.x,
    gridY: defaultSize.y ?? centeredPos.y,
    gridWidth: defaultSize.width,
    gridHeight: defaultSize.height,
    border: false,
    backgroundColor: "transparent",
    zIndex: getNewZIndex(),
    originSlideIndex: store.currentSlideIndex,
    isLocked: false,
    isHidden: false,
  };

  store.slides[store.currentSlideIndex].elements.push(newIframeEmbed);
  loadSlide(store.slides[store.currentSlideIndex]);

  // Re-read the pushed element back out of the store instead of reusing the
  // raw `newIframeEmbed` reference: the push wraps it in the reactive Proxy
  // that drives collab sync/persistence, so URL edits must go through that
  // Proxy.
  const pushedIframeEmbed =
    store.slides[store.currentSlideIndex].elements.at(-1);
  selectElement(
    document.getElementById("el-" + newIframeEmbed.id),
    pushedIframeEmbed,
  );

  // The element starts empty, so put the caret straight in the URL field.
  document.getElementById("iframe-embed-url-input")?.focus();
}

/**
 * Entry point for the "Add Element" menu: add an empty iframe element and let
 * the user type the URL in the toolbar.
 */
export function handleAddIframeEmbed() {
  addIframeEmbedElementToSlide();
}

/** Fill the toolbar's URL field when an iframe element is selected. */
export function setupIframeEmbedToolbar(element) {
  const urlInput = document.getElementById("iframe-embed-url-input");
  if (urlInput) {
    urlInput.value = element.url || "";
  }
}

/** The currently selected element data, if it is an iframe element. */
function getSelectedIframeEmbed() {
  const selection = window.selectedElementForUpdate;
  if (!selection?.element || selection.element.type !== "iframe-embed") {
    return null;
  }
  return selection;
}

/** Read the toolbar input, store the normalized URL and re-render the frame. */
function applyUrlFromToolbar() {
  const selection = getSelectedIframeEmbed();
  if (!selection) {
    showToast(gettext("Please select an element first"), "Warning");
    return;
  }

  const urlInput = document.getElementById("iframe-embed-url-input");
  const rawUrl = (urlInput?.value || "").trim();
  // An empty field clears the URL rather than being an error: that puts the
  // element back in its empty state, which is otherwise only reachable by
  // deleting it and adding a new one. normalizeIframeUrl never returns "" for
  // non-empty input, so "" and null stay distinguishable here.
  const url = rawUrl ? normalizeIframeUrl(rawUrl) : "";
  if (url === null) {
    showToast(gettext("Please enter a valid URL."), "Warning");
    return;
  }

  // Re-rendering an unchanged URL would reload the frame for nothing, and
  // pushing state would leave an undo step that undoes nothing — so the
  // confirmation belongs in here too, where something actually changed.
  if (selection.element.url !== url) {
    pushCurrentSlideState();
    selection.element.url = url;
    _renderIframeEmbed(selection.element, selection.container);
    showToast(
      url
        ? gettext("Website URL updated successfully!")
        : gettext("Website URL removed"),
      "Success",
    );
  }
  if (urlInput) urlInput.value = url;
}

export function initIframeEmbedElement() {
  const urlInput = document.getElementById("iframe-embed-url-input");
  if (urlInput) {
    // Enter in the field is the same as pressing Update, so a URL can be
    // pasted and applied without reaching for the mouse.
    urlInput.addEventListener("keydown", (event) => {
      if (event.key !== "Enter") return;
      event.preventDefault();
      applyUrlFromToolbar();
    });
  }

  document
    .getElementById("update-iframe-embed-btn")
    ?.addEventListener("click", applyUrlFromToolbar);
}

/** The empty-state shown until a URL has been entered. */
function buildIframeEmbedPlaceholder() {
  const placeholder = document.createElement("div");
  placeholder.className =
    "iframe-embed-placeholder d-flex flex-column justify-content-center align-items-center w-100 h-100 text-center";
  placeholder.innerHTML = `
    <span class="material-symbols-outlined">web_asset</span>
    <span class="iframe-embed-placeholder-text">${gettext("Enter a website URL")}</span>
  `;
  return placeholder;
}

// Helper function used by the rendering engine in renderSlide.js.
// isInteractivePlayback is renderSlide's own "not one of the editor modes"
// flag; the empty-state placeholder is authoring help, so it must not reach a
// screen or a preview of one.
export function _renderIframeEmbed(el, container, isInteractivePlayback) {
  // Replace only our own content: everything else in the container is owned by
  // the core rendering logic.
  container
    .querySelectorAll(":scope > iframe, :scope > .iframe-embed-placeholder")
    .forEach((node) => node.remove());

  const url = normalizeIframeUrl(el.url);
  const content = url ? document.createElement("iframe") : null;

  if (content) {
    // allow-same-origin keeps cookies/storage working for the embedded site,
    // which is what most login-gated dashboards need. It is safe only while the
    // framed document is cross-origin: with this flag a document keeps its real
    // origin inside the sandbox, so a same-origin one would reach window.top.
    // normalizeIframeUrl refuses our own origin, but it only ever sees the URL
    // we set, and sandbox flags are inherited across in-frame navigation — a
    // site that 302s to our origin therefore lands a same-origin document here.
    // Acting on that still requires script execution on our own origin, so it
    // is an accepted residual risk; dropping allow-same-origin is the fix if it
    // ever stops being one. Top-level navigation stays blocked either way, so a
    // site cannot hijack the slide.
    content.setAttribute(
      "sandbox",
      "allow-scripts allow-same-origin allow-forms",
    );
    // No "autoplay" in the grant: a cross-origin frame cannot be muted from
    // here, and this element has no volume control (embed-website mutes in the
    // editor and offers a toggle), so granting it would mean audio nobody can
    // turn off, in the editor and on every screen. Needs a mute control first.
    content.setAttribute("allow", "fullscreen; encrypted-media");
    // referrerpolicy is deliberately left at the browser default
    // (strict-origin-when-cross-origin): the embedded site gets our origin,
    // which is what referrer allowlists check, but not the editor URL.
    content.src = url;
    content.style.width = "100%";
    content.style.height = "100%";
    content.style.border = "none";
    // Slides are not interactive surfaces: let clicks through to the element
    // so it stays selectable/draggable in the editor (same as embed-website).
    content.style.pointerEvents = "none";
  }

  const node =
    content || (isInteractivePlayback ? null : buildIframeEmbedPlaceholder());

  // The resize handles are siblings the core rendering logic appends to the
  // container's parent, so our content is simply the container's only child.
  if (node) container.appendChild(node);
}

import MiniSearch from "minisearch";
import * as bootstrap from "bootstrap";
import flagDA from "country-flag-icons/string/3x2/DK";
import flagDE from "country-flag-icons/string/3x2/DE";
import flagEN from "country-flag-icons/string/3x2/GB";
import flagNO from "country-flag-icons/string/3x2/NO";
import flagSV from "country-flag-icons/string/3x2/SE";
import { BASE_URL } from "./constants";
import {
  getLanguageCookie,
  gettext,
  pgettext,
  setLanguageCookie,
} from "./locales";

// country-flag-icons exposes flags as SVG source strings, not as files, so each one
// becomes a data URI for use as an <img> src. encodeURIComponent is required rather
// than cosmetic: the markup contains "#" colour values, which would otherwise be
// read as the start of a URL fragment.
const flagDataUri = (svg) => `data:image/svg+xml,${encodeURIComponent(svg)}`;

// Imported one country at a time so the bundle carries only the five flags we show
// rather than the whole pack. A language is not a country — these are a recognition
// aid beside the language name, not a claim about locale.
const LANGUAGE_FLAGS = {
  da: flagDataUri(flagDA),
  sv: flagDataUri(flagSV),
  en: flagDataUri(flagEN),
  de: flagDataUri(flagDE),
  no: flagDataUri(flagNO),
};

const urlSearchParams = new URLSearchParams(window.location.search);

// Which settings scope this page is running in, injected by the express page
// handler from the URL's settings-area segment (/…/suborg-settings/<page> vs the
// flat organisation-level URL). Pages that exist in both scopes read this instead
// of a query param, so the scope can't drift out of sync with the URL — and can't
// collide with the unrelated ?scope= param the render route uses for template
// sources.
const settingsScope = window.OPENSTREAM_CONTEXT?.scope || "global";

export const isSuborgSettingsScope = settingsScope === "suborg";

// The page's params, seeded from the query string. Note `mode` is not a plain
// mirror of the URL: it is the editor's *current* mode, which the slideshow player
// writes to as it enters and leaves playback (see slideshowPlayer.js), and which
// is seeded from the URL's path below.
export const queryParams = {};
for (const [key, value] of urlSearchParams.entries()) {
  queryParams[key] = value;
}

/**
 * All values for each query parameter, for lists whose entries may contain a
 * comma and therefore cannot be sent as a single comma-joined string.
 * `queryParams` keeps only the last value of a repeated parameter.
 */
export const queryParamsAll = {};
for (const key of urlSearchParams.keys()) {
  queryParamsAll[key] = urlSearchParams.getAll(key);
}

// The page slug, i.e. the last path segment — the settings-area segment
// (global-settings/ | suborg-settings/) sits before it and is read via
// settingsScope above.
const pageSlug =
  window.location.pathname.split("/").filter(Boolean).pop() || "";

// The single-template editor pages: the org/suborg one served from a settings area
// and the org-less global one at its own flat slug (see EDITOR_PAGE in
// manage-templates/main.js). Nothing but the editor is served at these slugs.
const TEMPLATE_EDITOR_PAGES = new Set([
  "edit-template",
  "edit-global-template",
]);

// Template authoring used to be flagged with ?mode=suborg_templates /
// ?mode=template_editor, but the URL already says both: an editor slug is only ever
// the template editor, and a /suborg-settings/ URL is the suborg scope. So the mode
// is seeded from the path here instead of being carried in every link. One place to
// derive it keeps the mode checks throughout the content engine unchanged, and an
// explicit ?mode= still wins — the render (?mode=render) and player
// (?mode=slideshow-player) routes are unaffected.
//
// Only the editor pages get a mode. The other suborg-settings pages (media, tags)
// are in the suborg scope too, but they are not the template editor, and every
// mode check reads "suborg_templates" as "the template editor is open" (they all
// live in the content engine: slideSelector.js, statusBar.js, settingsLockUtils.js,
// contextMenu.js, renderSlide.js, …). Those pages load none of that today, but they
// do share modules with the editor — manage-media-files pulls in mediaModal.js — so
// widening the seeding would arm a check the moment one of them grows a mode branch.
// Those pages branch on isSuborgSettingsScope directly.
if (!queryParams.mode && TEMPLATE_EDITOR_PAGES.has(pageSlug)) {
  queryParams.mode = isSuborgSettingsScope
    ? "suborg_templates"
    : "template_editor";
}

export let token = localStorage.getItem("accessToken");

// The token is copied into a cookie as well as localStorage, because the express
// server renders the parts of a page that depend on who is signed in — the
// username, the branch and suborg names — and a cookie is the only part of the
// request it can read. Every fetch still takes its token from localStorage; this
// copy exists for the render path and nothing else.
const ACCESS_TOKEN_COOKIE = "access_token";

const readCookie = (name) =>
  document.cookie
    .split("; ")
    .find((row) => row.startsWith(`${name}=`))
    ?.slice(name.length + 1);

// The token's claims, decoded without verifying them: this is our own token,
// read only to time things by. base64url has to be converted first.
const tokenClaims = (token) => {
  try {
    const payload = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(payload));
  } catch {
    return {};
  }
};

// Seconds until the token itself expires, so the cookie cannot outlive what it
// carries.
const secondsUntilExpiry = (token) =>
  Math.max(0, (tokenClaims(token).exp ?? 0) - Math.floor(Date.now() / 1000));

export function setAccessTokenCookie(token) {
  const maxAge = secondsUntilExpiry(token);

  if (!maxAge) {
    return;
  }

  // Lax rather than Strict: the cookie has to survive the top-level redirect
  // back from Keycloak, which is the first request we want rendered with a name
  // in it. It authenticates nothing on its own — the API reads the Authorization
  // header, never a cookie.
  const secure = window.location.protocol === "https:" ? ";Secure" : "";
  document.cookie = `${ACCESS_TOKEN_COOKIE}=${token};path=/;max-age=${maxAge};SameSite=Lax${secure}`;
}

/**
 * Drop the access token, both copies of it.
 *
 * One function rather than two calls, because the two copies have to go
 * together and a caller that remembers only the localStorage one leaves a
 * bearer token in a cookie that outlives the app's own decision to stop
 * trusting it — for the token's full lifetime, since that is what sizes the
 * cookie. The render path would keep sending it upstream too: it still decodes
 * as a well-formed JWT with a future `exp`, so nothing rejects it before the
 * request goes out.
 */
export function forgetAccessToken() {
  localStorage.removeItem("accessToken");
  localStorage.removeItem("refreshToken");
  document.cookie = `${ACCESS_TOKEN_COOKIE}=;path=/;max-age=0;SameSite=Lax`;
}

// Sessions that signed in before this cookie existed hold a token in
// localStorage and give the server nothing to read. Write it once here, so their
// next document request can be rendered with their name and branch in it.
if (token && !readCookie(ACCESS_TOKEN_COOKIE)) {
  setAccessTokenCookie(token);
}

// A session ends after the server's inactivity timeout (G16, 60 minutes by
// default). While the user is active, the tokens are traded for fresh ones once
// they are a few minutes old, so only an idle session runs out.
const REFRESH_AFTER_SECONDS = 5 * 60;
let refreshing = false;

async function refreshSession() {
  const refresh = localStorage.getItem("refreshToken");
  const issuedAt = tokenClaims(localStorage.getItem("accessToken")).iat ?? 0;
  if (
    refreshing ||
    !refresh ||
    Date.now() / 1000 - issuedAt < REFRESH_AFTER_SECONDS
  ) {
    return;
  }

  refreshing = true;
  try {
    const response = await fetch(`${BASE_URL}/api/token/refresh/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refresh }),
    });
    // A failure is left alone: the current token stays valid until it expires,
    // and the next activity tries again.
    if (response.ok) {
      const data = await response.json();
      localStorage.setItem("accessToken", data.access);
      localStorage.setItem("refreshToken", data.refresh);
      setAccessTokenCookie(data.access);
    }
  } catch {
    // Offline; the next activity tries again.
  } finally {
    refreshing = false;
    // Also picks up a token another tab refreshed.
    token = localStorage.getItem("accessToken");
  }
}

for (const event of ["pointerdown", "keydown"]) {
  window.addEventListener(event, refreshSession, { passive: true });
}

export const parentOrgID = window.ORG_NAME || "";

export const selectedSubOrgID = window.SUB_ORG || "";

export const selectedBranchID = window.BRANCH || "";

export const myUserId = localStorage.getItem("myUserId") || "";

export async function validateToken() {
  if (queryParams.mode !== "slideshow-player") {
    if (
      !localStorage.getItem("accessToken") &&
      queryParams.mode !== "slideshow-player"
    ) {
      alert("No token found in localStorage");
      signOut();
      return false;
    }

    try {
      const response = await fetch(`${BASE_URL}/api/token/validate/`, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${localStorage.getItem("accessToken")}`,
        },
      });

      if (!response.ok) {
        console.error("Token validation failed:", response.status);
        if (queryParams.mode !== "slideshow-player") {
          alert("Token validation failed, signing out");
          signOut();
        }
        return false;
      }

      const data = await response.json();
      return data.valid;
    } catch (error) {
      console.error("Error validating token:", error);
      if (queryParams.mode !== "slideshow-player") {
        alert("Token validation error, signing out");
        signOut();
      }
      return false;
    }
  }
}

const TOAST_TYPES = {
  Success: {
    bg: "bg-success text-white",
    icon: "check_circle",
    title: "Success",
  },
  Info: { bg: "bg-info text-white", icon: "info", title: "Info" },
  Error: { bg: "bg-danger text-white", icon: "error", title: "Error" },
  Warning: { bg: "bg-warning text-dark", icon: "warning", title: "Warning" },
};

// Bootstrap's own name for the red one, which is what a caller writing the
// markup's language reaches for. Aliased rather than added as a fifth type: it
// is a spelling of Error, not a style of its own.
const TOAST_TYPE_ALIASES = { danger: "Error" };

/**
 * Which of the four types `type` means, whatever case it was written in.
 *
 * The names are capitalised and the lookup used to be exact, so "error",
 * "success" and "danger" all fell through to the Info branch: a failure
 * announced in blue, with the word "Info" on it, which is the one thing a toast
 * exists to get right. Unknown names are still shown as Info — a toast is
 * better than a thrown error in a catch block — but they say so on the console
 * now, the way a missing translation does.
 */
function resolveToastType(type) {
  const requested = String(type).toLowerCase();

  const canonical =
    Object.keys(TOAST_TYPES).find((name) => name.toLowerCase() === requested) ??
    TOAST_TYPE_ALIASES[requested];

  if (!canonical) {
    console.error(`showToast: unknown type "${type}", showing it as Info`);
    return "Info";
  }

  return canonical;
}

export function showToast(message, type = "Info") {
  // 1. Find or create the toast container
  const containerId = "toast-container-main";
  let toastContainer = document.getElementById(containerId);
  if (!toastContainer) {
    toastContainer = document.createElement("div");
    toastContainer.id = containerId;
    toastContainer.className =
      "toast-container position-fixed bottom-0 end-0 p-3";
    document.body.appendChild(toastContainer);
  }

  // 2. Create the toast element dynamically
  const toastEl = document.createElement("div");
  toastEl.className = "toast";
  toastEl.setAttribute("role", "alert");
  toastEl.setAttribute("aria-live", "assertive");
  toastEl.setAttribute("aria-atomic", "true");

  const { bg, icon, title } = TOAST_TYPES[resolveToastType(type)];

  // Note: For translations, you would need a different mechanism
  // than Django's template tags here. This example uses plain text.
  toastEl.innerHTML = `
    <div class="toast-header ${bg}">
      <span class="material-symbols-outlined me-2">${icon}</span>
      <strong class="me-auto">${title}</strong>
      <small>Just now</small>
      <button type="button" class="btn-close" data-bs-dismiss="toast" aria-label="Close"></button>
    </div>
    <div class="toast-body"></div>
  `;
  // textContent: messages interpolate user-provided values (template names).
  toastEl.querySelector(".toast-body").textContent = message;

  // 3. Append the new toast to the container
  toastContainer.appendChild(toastEl);

  // 4. Initialize and show the toast
  const toast = new bootstrap.Toast(toastEl);

  // 5. Add an event listener to remove the element after it's hidden
  toastEl.addEventListener("hidden.bs.toast", () => {
    toastEl.remove(); // This is the "destroy" step
  });

  toast.show();
}

/**
 * Builds one "Slideshows (N)" / "Templates (N)" section for the
 * media-usage popover. Returns null when there's nothing to show.
 *
 * @param {string} label
 * @param {string} icon material-symbols icon name
 * @param {Array<{name: string, detail?: string} | string>} items
 * @param {number} total full count (may exceed items.length)
 * @returns {HTMLElement | null}
 */
function buildUsageSection(label, icon, items, total) {
  if (!total) return null;

  const section = document.createElement("div");
  section.className = "media-usage-section mb-3";

  const heading = document.createElement("div");
  heading.className = "d-flex align-items-center gap-2 fw-semibold mb-1";
  const headingIcon = document.createElement("span");
  headingIcon.className = "material-symbols-outlined";
  headingIcon.style.fontSize = "20px";
  headingIcon.textContent = icon;
  const headingText = document.createElement("span");
  headingText.textContent = `${label} (${total})`;
  heading.append(headingIcon, headingText);
  section.appendChild(heading);

  const list = document.createElement("ul");
  list.className = "list-group list-group-flush";
  list.style.maxHeight = "180px";
  list.style.overflowY = "auto";
  items.forEach((item) => {
    // Items are { name, detail }; tolerate a bare string too.
    const name = typeof item === "string" ? item : item.name;
    const detail = typeof item === "string" ? "" : item.detail;

    const li = document.createElement("li");
    li.className = "list-group-item px-2 py-1 border-0";

    const nameEl = document.createElement("div");
    nameEl.className = "small fw-medium";
    // textContent: names are user-provided, never inject as HTML.
    nameEl.textContent = name;
    li.appendChild(nameEl);

    if (detail) {
      const detailEl = document.createElement("div");
      detailEl.className = "text-muted";
      detailEl.style.fontSize = "0.75rem";
      detailEl.textContent = detail;
      li.appendChild(detailEl);
    }

    list.appendChild(li);
  });

  const remaining = total - items.length;
  if (remaining > 0) {
    const li = document.createElement("li");
    li.className =
      "list-group-item px-2 py-1 border-0 small text-muted fst-italic";
    li.textContent = gettext("…and %(count)s more").replace(
      "%(count)s",
      remaining,
    );
    list.appendChild(li);
  }
  section.appendChild(list);
  return section;
}

/**
 * Show a native (top-layer) popover explaining that a media file can't be
 * deleted because it's still referenced, with a structured list of the
 * slideshows and templates that use it.
 *
 * @param {string} title the media file's title
 * @param {{
 *   slideshows?: Array<{name: string, detail?: string}>, slideshows_total?: number,
 *   templates?: Array<{name: string, detail?: string}>, templates_total?: number,
 *   wayfinding?: Array<{name: string, detail?: string}>, wayfinding_total?: number,
 * }} usage structured usage payload from the 409 response
 */
export function showMediaUsageBlockedPopover(title, usage = {}) {
  const slideshows = usage.slideshows || [];
  const templates = usage.templates || [];
  const wayfinding = usage.wayfinding || [];
  const slideshowsTotal = usage.slideshows_total ?? slideshows.length;
  const templatesTotal = usage.templates_total ?? templates.length;
  const wayfindingTotal = usage.wayfinding_total ?? wayfinding.length;

  const popoverId = "media-usage-blocked-popover";
  let popover = document.getElementById(popoverId);
  if (!popover) {
    popover = document.createElement("div");
    popover.id = popoverId;
    popover.setAttribute("popover", "auto");
    popover.className = "media-usage-popover shadow-lg";
    Object.assign(popover.style, {
      width: "min(420px, 92vw)",
      maxWidth: "92vw",
      padding: "1.25rem",
      border: "none",
      borderRadius: "0.75rem",
      background: "#fff",
      color: "inherit",
    });
    document.body.appendChild(popover);
  }
  popover.innerHTML = "";

  // Header: warning icon, title, close button.
  const header = document.createElement("div");
  header.className = "d-flex align-items-start gap-2 mb-2";

  const headerIcon = document.createElement("span");
  headerIcon.className = "material-symbols-outlined text-warning";
  headerIcon.style.fontSize = "28px";
  headerIcon.textContent = "block";

  const headerText = document.createElement("div");
  headerText.className = "flex-grow-1";
  const headerTitle = document.createElement("div");
  headerTitle.className = "fw-bold";
  headerTitle.textContent = gettext("This file can't be deleted");
  const headerSubtitle = document.createElement("p");
  headerSubtitle.className = "mb-0 text-muted small";
  // title is user-provided: pass it via a function so "$&", "$'" etc. in the
  // title aren't treated as replace() patterns. No HTML escaping needed since
  // this is assigned to textContent.
  headerSubtitle.textContent = gettext(
    '"%(title)s" is still being used. Remove it from the items below first, then try deleting again.',
  ).replace("%(title)s", () => title || "");
  headerText.append(headerTitle, headerSubtitle);

  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "btn-close";
  closeBtn.setAttribute("aria-label", gettext("Close"));
  closeBtn.setAttribute("popovertarget", popoverId);
  closeBtn.setAttribute("popovertargetaction", "hide");

  header.append(headerIcon, headerText, closeBtn);
  popover.appendChild(header);

  const hr = document.createElement("hr");
  hr.className = "my-2";
  popover.appendChild(hr);

  const slideshowSection = buildUsageSection(
    gettext("Slideshows"),
    "slideshow",
    slideshows,
    slideshowsTotal,
  );
  if (slideshowSection) popover.appendChild(slideshowSection);

  const templateSection = buildUsageSection(
    gettext("Templates"),
    "dashboard",
    templates,
    templatesTotal,
  );
  if (templateSection) popover.appendChild(templateSection);

  const wayfindingSection = buildUsageSection(
    gettext("Wayfinding systems"),
    "map",
    wayfinding,
    wayfindingTotal,
  );
  if (wayfindingSection) popover.appendChild(wayfindingSection);

  popover.showPopover();
}

/**
 * Format a byte count as a human-readable size (e.g. "1.4 MB").
 * @param {number | null | undefined} bytes
 * @returns {string | null} null when the size is unknown
 */
function formatFileSize(bytes) {
  if (bytes == null || Number.isNaN(bytes)) return null;
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i += 1;
  }
  return `${value.toFixed(1)} ${units[i]}`;
}

/**
 * Build one "label / value" row for the media-info popover. Skips rows with no
 * value so empty metadata doesn't render.
 *
 * @param {string} label
 * @param {string | null | undefined} value
 * @returns {HTMLElement | null}
 */
function buildInfoRow(label, value) {
  if (value == null || value === "") return null;

  const row = document.createElement("div");
  row.className = "d-flex justify-content-between gap-3 py-1";

  const labelEl = document.createElement("span");
  labelEl.className = "text-muted small flex-shrink-0";
  labelEl.textContent = label;

  const valueEl = document.createElement("span");
  valueEl.className = "small fw-medium text-end text-break";
  // textContent: values are user-/storage-provided, never inject as HTML.
  valueEl.textContent = value;

  row.append(labelEl, valueEl);
  return row;
}

/**
 * Fetch a media file's metadata and show it in a native (top-layer) popover:
 * file name, type, size, upload time and its organisation/suborg/branch.
 *
 * @param {number|string} mediaId the Document id
 * @param {number|string} branchId branch id used for the authorised lookup
 */
export async function showMediaInfoPopover(mediaId, branchId) {
  let info;
  try {
    info = await genericFetch(
      `${BASE_URL}/api/documents/${mediaId}/?info=true&branch_id=${branchId}`,
    );
  } catch (e) {
    showToast(e.error || gettext("Failed to load file info"), "Error");
    return;
  }
  if (!info) return;

  const popoverId = "media-info-popover";
  let popover = document.getElementById(popoverId);
  if (!popover) {
    popover = document.createElement("div");
    popover.id = popoverId;
    popover.setAttribute("popover", "auto");
    popover.className = "media-info-popover shadow-lg";
    Object.assign(popover.style, {
      width: "min(380px, 92vw)",
      maxWidth: "92vw",
      padding: "1.25rem",
      border: "none",
      borderRadius: "0.75rem",
      background: "#fff",
      color: "inherit",
    });
    document.body.appendChild(popover);
  }
  popover.innerHTML = "";

  // Header: info icon, title, close button.
  const header = document.createElement("div");
  header.className = "d-flex align-items-center gap-2 mb-2";

  const headerIcon = document.createElement("span");
  headerIcon.className = "material-symbols-outlined text-primary";
  headerIcon.style.fontSize = "26px";
  headerIcon.textContent = "info";

  const headerTitle = document.createElement("div");
  headerTitle.className = "fw-bold flex-grow-1";
  headerTitle.textContent = info.title || gettext("File information");

  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "btn-close";
  closeBtn.setAttribute("aria-label", gettext("Close"));
  closeBtn.setAttribute("popovertarget", popoverId);
  closeBtn.setAttribute("popovertargetaction", "hide");

  header.append(headerIcon, headerTitle, closeBtn);
  popover.appendChild(header);

  const hr = document.createElement("hr");
  hr.className = "my-2";
  popover.appendChild(hr);

  const uploadedAt = info.uploaded_at
    ? new Date(info.uploaded_at).toLocaleString()
    : null;

  const rows = [
    buildInfoRow(gettext("File name"), info.file_name),
    buildInfoRow(gettext("Type"), info.file_type),
    buildInfoRow(gettext("Size"), formatFileSize(info.file_size)),
    buildInfoRow(gettext("Uploaded"), uploadedAt),
    buildInfoRow(gettext("Organisation"), info.organisation),
    buildInfoRow(gettext("Suborganisation"), info.suborganisation),
    buildInfoRow(gettext("Branch"), info.branch),
  ].filter(Boolean);
  rows.forEach((row) => popover.appendChild(row));

  // "Used in" section — reuses the same renderer as the delete-blocked popover.
  const usage = info.usage || {};
  const slideshows = usage.slideshows || [];
  const templates = usage.templates || [];
  const wayfinding = usage.wayfinding || [];
  const slideshowsTotal = usage.slideshows_total ?? slideshows.length;
  const templatesTotal = usage.templates_total ?? templates.length;
  const wayfindingTotal = usage.wayfinding_total ?? wayfinding.length;

  const usageHr = document.createElement("hr");
  usageHr.className = "my-2";
  popover.appendChild(usageHr);

  const usageHeading = document.createElement("div");
  usageHeading.className = "fw-semibold small mb-2";
  usageHeading.textContent = gettext("Used in");
  popover.appendChild(usageHeading);

  if (!slideshowsTotal && !templatesTotal && !wayfindingTotal) {
    const none = document.createElement("p");
    none.className = "text-muted small fst-italic mb-0";
    none.textContent = gettext(
      "Not used in any slideshows, templates or wayfinding systems.",
    );
    popover.appendChild(none);
  } else {
    const slideshowSection = buildUsageSection(
      gettext("Slideshows"),
      "slideshow",
      slideshows,
      slideshowsTotal,
    );
    if (slideshowSection) popover.appendChild(slideshowSection);

    const templateSection = buildUsageSection(
      gettext("Templates"),
      "dashboard",
      templates,
      templatesTotal,
    );
    if (templateSection) popover.appendChild(templateSection);

    const wayfindingSection = buildUsageSection(
      gettext("Wayfinding systems"),
      "map",
      wayfinding,
      wayfindingTotal,
    );
    if (wayfindingSection) popover.appendChild(wayfindingSection);
  }

  popover.showPopover();
}

export async function signOut() {
  // Fetch signout-tokens
  const signout_params = new URLSearchParams({ org: window.ORG_NAME });
  const signout_api_resp = await fetch(
    `${BASE_URL}/auth/signout/api?${signout_params.toString()}`,
    {
      method: "GET",
      headers: {
        Authorization: `Bearer ${localStorage.getItem("accessToken")}`,
      },
    },
  );

  const resp_data = await signout_api_resp.json();

  // Remove local storage
  forgetAccessToken();

  // API should actually never be set for a logged in user, but we remove it just in case it's there
  localStorage.removeItem("apiKey");

  localStorage.removeItem("parentOrgID");
  localStorage.removeItem("parentOrgName");
  localStorage.removeItem("screenId");
  localStorage.removeItem("selectedBranchID");
  localStorage.removeItem("selectedBranchName");
  localStorage.removeItem("selectedSubOrgID");
  localStorage.removeItem("selectedSubOrgName");
  localStorage.removeItem("username");

  const redirectUrl = new URL(resp_data.redirect_url, window.location.origin);
  window.location.href = redirectUrl.toString();
}

export function initSignOutButton() {
  const signOutBtn = document.getElementById("sign-out-btn");
  if (signOutBtn) {
    signOutBtn.addEventListener("click", signOut);
  }
}

// Open this user's Keycloak account console from the dropdown's "Sign-in &
// security" entry.
//
// The URL is asked for rather than assembled, because only the backend can say
// which realm it belongs to: an organisation *is* a realm, and a user with
// memberships in two of them has one identity, in one realm, which Change
// Organisation can leave them viewing from the other. Pointing them at the
// organisation on screen offered them the sign-in of a realm that has never
// heard of their account. AccountConsoleAPIView reads the realm off their
// stored token, so the request has to carry one — which is why this is a click
// handler and not an href. Sign-out asks for its redirect the same way.
function initSignInSecurityLink() {
  const link = document.getElementById("sign-in-security-link");
  if (!link || !window.ORG_NAME) {
    return;
  }

  link.addEventListener("click", async (event) => {
    // The href stays "#" — there is nothing to navigate to until the answer is
    // back — so the default would scroll to the top of the page behind the
    // still-open menu.
    event.preventDefault();

    const params = new URLSearchParams({
      org: window.ORG_NAME,
      // Keycloak turns this into a link back into OpenStream, so the user
      // returns to the page they left rather than to the console's idea of home.
      return_to: window.location.href,
    });

    try {
      const response = await fetch(`${BASE_URL}/auth/account/?${params}`, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${localStorage.getItem("accessToken")}`,
        },
      });

      if (!response.ok) {
        throw new Error(`Account console request failed: ${response.status}`);
      }

      const { redirect_url } = await response.json();
      window.location.href = redirect_url;
    } catch (error) {
      console.error("Failed to open user settings", error);
      showToast(
        gettext("An error occurred while opening user settings."),
        "danger",
      );
    }
  });
}

// Fill in a flag image, or leave it hidden for a language we have no flag for. The
// markup ships without a src so nothing flashes before this runs.
function showFlag(image, language) {
  const source = LANGUAGE_FLAGS[language];
  if (!image || !source) {
    return;
  }

  image.src = source;
  image.hidden = false;
}

// Mirror the active language onto the collapsed toggle. The name is read back out
// of the option so the summary stays translated by the template rather than needing
// its own copy of every language name. Only the name: the flags stay in the options
// below, where they tell the choices apart.
function summariseLanguage(option) {
  const name = document.getElementById("language-current-name");

  if (name) {
    name.textContent =
      option.querySelector(".language-name")?.textContent.trim() ?? "";
  }
}

// Point the collapse arrow at where it will go, without needing a stylesheet for
// the shared navbar.
function initLanguageArrow() {
  const options = document.getElementById("language-options");
  const arrow = document.getElementById("language-toggle-arrow");
  if (!options || !arrow) {
    return;
  }

  options.addEventListener("show.bs.collapse", () => {
    arrow.textContent = "arrow_drop_up";
  });
  options.addEventListener("hide.bs.collapse", () => {
    arrow.textContent = "arrow_drop_down";
  });
}

// Tick the active language and switch on click. The page renders its strings once
// at load, so applying a change means reloading — acceptable because switching
// language is a rare, deliberate act.
function initLanguageMenu() {
  const options = document.querySelectorAll(".language-option");
  if (!options.length) {
    return;
  }

  const current = getLanguageCookie() || document.documentElement.lang;

  for (const option of options) {
    const language = option.dataset.language;
    showFlag(option.querySelector(".language-flag"), language);

    if (language === current) {
      option.querySelector(".language-check")?.classList.remove("invisible");
      option.setAttribute("aria-current", "true");
      summariseLanguage(option);
      continue;
    }

    option.addEventListener("click", async () => {
      try {
        await genericFetch(
          `${BASE_URL}/api/user-language-preference/`,
          "POST",
          { language_preference: language },
        );
        setLanguageCookie(language);
        window.location.reload();
      } catch (error) {
        console.error("Failed to change language", error);
        showToast(
          gettext("An error occurred while changing language."),
          "Error",
        );
      }
    });
  }

  initLanguageArrow();
}

// The user dropdown is shared navbar furniture rather than any one page's concern,
// so it wires itself up here. Both steps no-op on pages without a navbar.
function initUserDropdown() {
  initSignInSecurityLink();
  initLanguageMenu();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initUserDropdown);
} else {
  initUserDropdown();
}

export function createMiniSearchInstance(fields, options = {}) {
  const {
    idField = "id",
    extractField = MiniSearch.getDefault("extractField"),
  } = options;

  return new MiniSearch({
    fields, // Searchable fields
    idField, // Field to return on successful search matches
    extractField,
    searchOptions: {
      fuzzy: 0.2,
      prefix: true, // More generous searches
    },
  });
}

/**
 * Searches items in a dataset using MiniSearch
 * @param {string} query - The search query
 * @param {Array<Object>} dataset - The dataset to search
 * @param {MiniSearch} miniSearcher - The MiniSearch instance
 * @returns {Array<Object>} - The search results
 */
export function searchItems(query, dataset, miniSearcher) {
  if (!miniSearcher) {
    console.error(
      "You must provide a miniSearch instance suitable for the dataset you're querying",
    );
    return dataset;
  } else if (!dataset || dataset.length === 0) {
    console.error("Trying to search on an empty dataset");
    return [];
  }
  if (query) {
    const results = miniSearcher.search(query);
    // In case the id field is different from the default, compare against that field instead
    const idField = miniSearcher._options.idField || "id";
    // Return the matching items as an array
    const matches = results.map((result) =>
      dataset.find((item) => item[idField] === result.id),
    );
    if (matches.includes(undefined)) {
      console.error(
        "There was an error matching the search results with the provided data set. Returning the original dataset instead",
      );
      return dataset;
    } else {
      return matches;
    }
  } else {
    return dataset;
  }
}

const HTML_ESCAPE_MAP = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

export function escapeHTML(s) {
  if (s == null) return "";
  return String(s).replace(/[&<>"']/g, (char) => HTML_ESCAPE_MAP[char]);
}

/**
 * Separator used to join/split multi-value slide-type config fields (e.g. skipped
 * category titles) in a single query-param string. Shared between the form builder
 * and the display bundle so both stay in sync.
 */
export const SKIP_SEPARATOR = "__OS_SEPARATOR__";

/**
 * Split a SKIP_SEPARATOR-delimited config value into trimmed, non-empty parts.
 * Falls back to the legacy "__" separator for values saved before SKIP_SEPARATOR
 * was introduced. The fallback cannot tell a separator from a literal "__" inside
 * a single value, so use {@link splitSkipValuesStrict} for fields that never had
 * legacy data.
 * @param {string} value
 * @returns {string[]}
 */
export function splitSkipValues(value) {
  const raw = value || "";
  const parts = raw.includes(SKIP_SEPARATOR)
    ? raw.split(SKIP_SEPARATOR)
    : raw.split("__");
  return parts.map((s) => s.trim()).filter(Boolean);
}

/**
 * Strict split for config fields that never had legacy "__" data (e.g. the
 * organizer / booked-by list). Splits only on SKIP_SEPARATOR, avoiding the
 * single-value ambiguity of {@link splitSkipValues}.
 * @param {string} value
 * @returns {string[]}
 */
export function splitSkipValuesStrict(value) {
  return (value || "")
    .split(SKIP_SEPARATOR)
    .map((s) => s.trim())
    .filter(Boolean);
}

export async function genericFetch(
  fetchPath,
  method,
  body,
  headers = { Authorization: `Bearer ${localStorage.getItem("accessToken")}` },
) {
  method = method?.toUpperCase();
  // If the body is formdata we shouldn't touch the content header
  if (
    ["POST", "PUT", "PATCH"].includes(method) &&
    !(body instanceof FormData)
  ) {
    headers["Content-Type"] = "application/json";
  }
  if (body && typeof body !== "string" && !(body instanceof FormData)) {
    body = JSON.stringify(body);
  }

  const result = await fetch(`${fetchPath}`, {
    method,
    headers,
    body,
  });

  if (result.status === 204 || result.status === 205) {
    // No content to parse
    return null;
  }

  const contentType = result.headers.get("content-type") || "";
  const isJson = contentType.includes("application/json");

  if (!result.ok) {
    if (isJson) {
      const errorData = await result.json();
      errorData.status = result.status;
      throw { ...errorData, status: result.status };
    } else {
      throw result;
    }
  }

  if (isJson) {
    const text = await result.text();
    if (!text) return null; // Empty body
    try {
      const data = JSON.parse(text);
      return data;
    } catch (err) {
      console.warn("Failed to parse JSON:", text, err);
      throw new Error(gettext("Invalid JSON response"), { cause: err });
    }
  }

  return result;
}

// Callers pass the authored path ("/dashboard"), but the rendered href carries
// the org/suborg/branch prefix the {{url}} helper added, so match on the end of
// the link's path rather than the whole of it.
export function makeActiveInNav(href) {
  // Compare paths only: callers pass authored links that may carry a query
  // ("/global-templates?template_scope=global"), and pathname has none.
  const target = (href ?? "").split(/[?#]/)[0].replace(/\/+$/, "");
  // An empty path used to match no nav link at all; without this guard every
  // path would end with it and the first link would light up.
  if (!target) return;
  const link = [...document.querySelectorAll(".nav-link")].find((candidate) =>
    candidate.pathname.replace(/\/+$/, "").endsWith(target),
  );
  if (link) {
    link.classList.add("active");
    if (link.parentElement) link.parentElement.classList.add("active");
  }
}

export function promptDelete(
  name,
  callBack,
  redirectModalReject,
  redirectModalConfirm,
) {
  let deleteModalEl = document.querySelector("#deleteConfirmModal");
  if (!deleteModalEl) {
    // Dynamically insert a modal if it's not already found. This way the function can be used anywhere
    document.querySelector("#main-container")?.insertAdjacentHTML(
      "beforeend",
      `
            <div class="modal fade"
                 id="deleteConfirmModal"
                 tabIndex="-1"
                 aria-labelledby="deleteConfirmModalLabel"
                 aria-hidden="true">
                <div class="modal-dialog">
                    <div class="modal-content">
                        <div class="modal-header">
                            <h5 class="modal-title" id="deleteConfirmModalLabel">${gettext("Confirm Delete")}</h5>
                            <button type="button"
                                    class="btn-close"
                                    data-bs-dismiss="modal"
                                    aria-label="${gettext("Close")}"></button>
                        </div>
                        <div class="modal-body"></div>
                        <div class="modal-footer">
                            <button type="button" class="btn btn-secondary" data-bs-dismiss="modal">
                                <i class="material-symbols-outlined">cancel</i> ${gettext("Cancel")}
                            </button>
                            <button type="button" class="btn btn-danger" id="deleteConfirmButton">
                                <i class="material-symbols-outlined">delete</i> ${gettext("Delete")}
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        `,
    );

    deleteModalEl = document.querySelector("#deleteConfirmModal");
    if (!deleteModalEl)
      return console.error(
        "Unable to insert the delete modal. #main-content not found",
      );
  } else {
    deleteModalEl = cloneAndReplaceNode(deleteModalEl); // clean any previous events
  }

  // This function takes care of hiding and reshowing the previous modal, if its provided
  if (redirectModalReject) {
    redirectModalReject.hide();
    // Clean up any previous handlers to avoid multiple triggers
    removeLocalEvent();
    deleteModalEl._reopenListener = () => {
      redirectModalReject.show();
    };
    deleteModalEl.addEventListener(
      "hidden.bs.modal",
      deleteModalEl._reopenListener,
    );
  }
  const deleteConfirmButton = document.getElementById("deleteConfirmButton");
  const bsDeleteModal = bootstrap.Modal.getOrCreateInstance(deleteModalEl);
  const confirmButton = cloneAndReplaceNode(deleteConfirmButton);
  confirmButton.addEventListener("click", async () => {
    if (redirectModalReject) {
      removeLocalEvent();
    }

    bsDeleteModal.hide();
    await callBack();

    if (redirectModalConfirm) {
      redirectModalConfirm.show();
    }
  });

  deleteModalEl.querySelector(".modal-body").innerHTML =
    `${gettext("Are you sure you want to delete")} <strong>${escapeHTML(name)}</strong>? ${gettext("This action cannot be undone.")}`;
  bsDeleteModal.show();

  function removeLocalEvent() {
    deleteModalEl.removeEventListener(
      "hidden.bs.modal",
      deleteModalEl._reopenListener,
    );
  }
}

function cloneAndReplaceNode(oldNode) {
  const newNode = oldNode.cloneNode(true);
  oldNode.replaceWith(newNode);
  return newNode;
}

export function createPageSelector(pageData, updateFunc) {
  const wrapper = document.createElement("div");
  // p-1 border border-primary-subtle rounded - Border classes. Kinda looks better without
  wrapper.className = "d-flex justify-content-between align-items-center mt-2";
  wrapper.innerHTML = `
     <div>
      <small class="text-muted">
        ${(pageData.current_page - 1) * pageData.items_per_page + 1}–
        ${Math.min(pageData.current_page * pageData.items_per_page, pageData.count)}
        ${gettext("of")} ${pageData.count} ${gettext("files")}
      </small>
    </div>
    <nav aria-label="Page navigation">
      <ul class="pagination mb-0">
        <li class="page-item ${pageData.previous ? "" : "disabled"}">
          <button class="page-link" data-value="1">«</button>
        </li>
        <li class="page-item ${pageData.previous ? "" : "disabled"}" id="pagePreNums">
          <button class="page-link" data-value="${pageData.current_page - 1}">‹</button>
        </li>
        <li class="page-item ${pageData.next ? "" : "disabled"}">
          <button class="page-link" data-value="${pageData.current_page + 1}">›</button>
        </li>
        <li class="page-item ${pageData.next ? "" : "disabled"}">
          <button class="page-link" data-value="${pageData.num_pages}">»</button>
        </li>
      </ul>
    </nav>
    `;

  const beforePageNumsElem = wrapper.querySelector("#pagePreNums");
  // Dynamically render up to the previous and next 2 pages as numbered buttons
  for (let i = pageData.current_page + 2; i > pageData.current_page - 2; i--) {
    if (i < 1 || i > pageData.num_pages) continue;
    beforePageNumsElem.insertAdjacentHTML(
      "afterend",
      `
    <li class="page-item">
      <button class="page-link ${i === pageData.current_page ? "active" : ""}" data-value="${i}">
          ${i}
      </button>
    </li>
    `,
    );
  }

  wrapper.querySelectorAll("button").forEach((btn) => {
    const value = btn.dataset.value;

    if (value != pageData.current_page) {
      btn.addEventListener("click", () => {
        updateFunc(btn.dataset.value);
      });
    }
  });
  return wrapper;
}

export function addTagToDisplay(container, tag, callBack) {
  if (!container) {
    console.error("No tag container provided");
    return false;
  }

  // Check if container has the selected-tags-container class for new styling
  const isStreamlined = container.classList.contains("selected-tags-container");

  if (isStreamlined) {
    // Create new styled tag badge
    const tagBadge = document.createElement("div");
    tagBadge.classList.add(
      "border",
      "border-light-gray",
      "d-inline-flex",
      "gap-2",
      "align-items-center",
      "rounded",
      "p-1",
    );
    tagBadge.innerHTML = `
      ${escapeHTML(tag)}
      <button type="button" class="btn p-0" data-id="${escapeHTML(tag)}">
        <span class="material-symbols-outlined">close</span>
      </button>
    `;
    tagBadge
      .querySelector("button")
      .addEventListener("click", () => callBack(tag));
    container.appendChild(tagBadge);
  } else {
    // Original styling for backwards compatibility
    const tagWrapper = document.createElement("div");
    tagWrapper.classList.add("alert", "alert-info", "fw-bold", "m-1");
    tagWrapper.innerHTML = `${escapeHTML(tag)}<button type="button" data-id="${escapeHTML(tag)}" class="btn btn-sm btn-secondary mx-3 material-symbols-outlined">delete</button>`;
    tagWrapper
      .querySelector("button")
      .addEventListener("click", () => callBack(tag));
    container.appendChild(tagWrapper);
  }
}

export function createCheckboxDropdown(
  container,
  buttonText,
  options,
  checkAll = false,
) {
  // Options should be an array of objects with a "value" key and an optional "display" key
  // If no "display" key is provided, the "value" value will be used both as a display and internal input value attribute
  // Display can be replaced with a "name" attribute and "value" can be replaced with "id"

  // Create original dropdown for backwards compatibility
  createOriginalDropdown(container, buttonText, options, checkAll);
}

function createOriginalDropdown(container, buttonText, options, checkAll) {
  const wrapper = document.createElement("div");
  wrapper.className = "dropdown";
  wrapper.innerHTML = `
    <button class="form-select py-2 fs-5 rounded text-black w-100 d-flex justify-content-between align-items-center" type="button" data-bs-toggle="dropdown" aria-expanded="false">
    ${buttonText}
    </button>
    <ul class="dropdown-menu p-2" id="extensionDropdown" style="max-height: 500px; overflow-y: auto;">
     <li class="border-bottom">
      <label class="form-check">
        <input id="toggleAll"  class="form-check-input" type="checkbox"  ${checkAll ? "checked" : ""}  value="all">
        <span class="form-check-label fw-bold">${gettext("Select all")}</span>
      </label>
    </li>
</ul>`;
  const ul = wrapper.querySelector("ul");
  options.forEach((entry) => {
    const displayText = entry.display ?? entry.name ?? entry.value ?? entry.id;
    ul.insertAdjacentHTML(
      "beforeend",
      `
        <li>
      <label class="form-check">
        <input class="form-check-input extension-checkbox" type="checkbox" ${checkAll ? "checked" : ""} value="${escapeHTML(entry.value ?? entry.id)}">
        <span class="form-check-label">${escapeHTML(displayText)}</span>
      </label>
    </li>
    `,
    );
  });
  // Prevent the dropdown from closing if a label is clicked rather than the checkbox
  ul.addEventListener("click", (e) => e.stopPropagation());
  const checkBoxes = wrapper.querySelectorAll(".extension-checkbox");
  const toggleAll = wrapper.querySelector("#toggleAll");
  toggleAll.addEventListener("input", () =>
    checkBoxes.forEach((box) => (box.checked = toggleAll.checked)),
  );

  container.innerHTML = "";
  container.appendChild(wrapper);
}

export function getSelectedExtensions(container) {
  const nodes = container.querySelectorAll(".extension-checkbox");
  return [...nodes]
    .filter((cb) => cb.checked)
    .map((cb) => String(cb.value).trim().toLowerCase());
}

/**
 * Collect the selected tag IDs from the standard tag checkbox dropdown.
 * @returns {number[]} Array of checked tag value IDs.
 */
export function getSelectedTagIds() {
  const tag_ids = [];
  const tagCheckboxes = document.querySelectorAll(
    ".dropdownCheckboxesContainer input[type='checkbox']",
  );
  tagCheckboxes.forEach((cb) => {
    if (cb.checked) {
      tag_ids.push(parseInt(cb.dataset.valueId, 10));
    }
  });
  return tag_ids;
}

export function debounce(func, delay = 500) {
  let timeout;
  return function (...args) {
    clearTimeout(timeout);
    timeout = setTimeout(() => {
      func.apply(this, args);
    }, delay);
  };
}

export function addDebounceEventListenerToElements(nodes, func) {
  nodes.forEach((entry) => entry.addEventListener("input", () => func()));
}

export function setupDeleteConfirmation(
  inputId,
  buttonId,
  errorId,
  textToTypeId,
  confirmationText,
) {
  const inputEl = document.getElementById(inputId);
  const confirmBtn = document.getElementById(buttonId);
  const errorEl = document.getElementById(errorId);
  const textToTypeEl = document.getElementById(textToTypeId);

  if (!inputEl || !confirmBtn || !errorEl || !textToTypeEl) {
    console.error("setupDeleteConfirmation: One or more elements not found", {
      inputId,
      buttonId,
      errorId,
      textToTypeId,
    });
    return;
  }

  // Set the confirmation text
  textToTypeEl.textContent = confirmationText;

  // Reset form state
  inputEl.value = "";
  inputEl.classList.remove("is-valid", "is-invalid");
  errorEl.classList.add("d-none");
  confirmBtn.disabled = true;

  // Validation function
  function validateInput() {
    const userInput = inputEl.value.trim();
    const isValid = userInput === confirmationText;

    if (userInput.length === 0) {
      inputEl.classList.remove("is-valid", "is-invalid");
      errorEl.classList.add("d-none");
    } else if (isValid) {
      inputEl.classList.remove("is-invalid");
      inputEl.classList.add("is-valid");
      errorEl.classList.add("d-none");
    } else {
      inputEl.classList.remove("is-valid");
      inputEl.classList.add("is-invalid");
      errorEl.classList.remove("d-none");
    }

    confirmBtn.disabled = !isValid;
  }

  // Add event listener
  inputEl.addEventListener("input", validateInput);

  // Auto-focus the input
  setTimeout(() => inputEl.focus(), 200);

  // Return a cleanup function
  return function cleanup() {
    inputEl.removeEventListener("input", validateInput);
  };
}

/** Fetches a suborganisation's name by id, or null. */
export async function getSubOrgName(id) {
  if (!id) return null;
  try {
    const res = await genericFetch(
      `${BASE_URL}/api/suborganisations/${id}/name/`,
      "GET",
    );
    return res?.name ?? null;
  } catch (err) {
    console.error("getSuborgName error:", err);
    return null;
  }
}

export function initCollapseLeftSidebarBtn() {
  const collapseBtn = document.getElementById("collapse-left-sidebar-btn");
  const sidebar = document.getElementById("sidebar");
  const pageTitle = document.querySelector(".page-title");
  const sidebarContent = document.getElementById("sidebar-content");
  const goBackBtn = document.getElementById("goBackBtn");

  if (collapseBtn && sidebar) {
    collapseBtn.addEventListener("click", () => {
      if (sidebar) {
        sidebar?.classList.toggle("collapsed");
      }

      if (pageTitle) {
        pageTitle?.classList.toggle("d-none");
      }

      if (sidebarContent) {
        sidebarContent?.classList.toggle("d-none");
      }

      if (goBackBtn) {
        goBackBtn?.classList.toggle("d-none");
      }

      collapseBtn.textContent = sidebar.classList.contains("collapsed")
        ? "chevron_right"
        : "chevron_left";
    });
  }
}

export function createUrl(path, includeSubOrg = false, includeBranch = false) {
  const orgName = window.ORG_NAME;

  if (!orgName) {
    return path;
  }

  const [rawPath = "", rawQuery = ""] = String(path ?? "").split("?");
  const normalizedPath = rawPath.replace(/^\/+/, "");
  const hasTrailingSlash = normalizedPath.endsWith("/");
  const encodedSegments = normalizedPath
    .split("/")
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment));

  const query = rawQuery ? `?${rawQuery}` : "";
  const trailingSlash = hasTrailingSlash ? "/" : "";

  let url = `/${encodeURIComponent(orgName)}`;

  if (includeSubOrg && window.SUB_ORG) {
    url += `/suborg/${encodeURIComponent(window.SUB_ORG)}`;
  }

  if (includeBranch && window.BRANCH) {
    url += `/branch/${encodeURIComponent(window.BRANCH)}`;
  }

  if (encodedSegments.length) {
    url += `/${encodedSegments.join("/")}`;
  }

  return `${url}${trailingSlash}${query}`;
}

export function shouldUseApiKeyInSlideTypeIframe() {
  const parentParams = new URLSearchParams(window.parent.location.search);
  const mode = parentParams.get("mode");
  if (mode === "slideshow-player") {
    console.log("Using API key for slide type iframe in slideshowplayer mode");
    return true;
  } else {
    console.log("using token in editor mode");
    return false;
  }
}

export function greatestCommonDivisor(a, b) {
  const absA = Math.abs(a);
  const absB = Math.abs(b);
  if (absA === 0) return absB;
  if (absB === 0) return absA;
  let x = absA;
  let y = absB;
  while (y !== 0) {
    const remainder = x % y;
    x = y;
    y = remainder;
  }
  return x;
}

/**
 * @description
 * A small interface for Intl.DateTimeFormat, replaces weekday with an capitalized version
 * @param {string} lang
 * @param {Intl.DateTimeFormatOptions} [formatOptions]
 * @param {Date} [date]
 */
export function createFormattedDate(lang, formatOptions, date = new Date()) {
  return new Intl.DateTimeFormat(lang, formatOptions)
    .formatToParts(date)
    .map((part) => {
      let value = part.value;

      if (part.type === "weekday") {
        value = `${value.at(0).toUpperCase()}${value.substring(1)}`;
      }

      return value;
    })
    .join("");
}

/**
 * Format a date's time as a zero-padded "HH:MM:SS" clock string.
 * @param {Date} [date]
 */
export function formatClockTime(date = new Date()) {
  const pad = (value) => String(value).padStart(2, "0");
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

/**
 * Split the time left until a countdown target into labelled display segments.
 * The days segment is left out entirely once less than a day remains, and the
 * remaining units are zero-padded so the widget does not jump around while it
 * counts down. Shared between the countdown form preview and the widget itself.
 * @param {number} remainingMs Milliseconds left; negative values clamp to zero.
 * @param {string} [lang] Language of the unit labels; the page's by default.
 * @returns {{value: string, label: string}[]}
 */
export function getCountdownSegments(
  remainingMs,
  lang = document.documentElement.lang,
) {
  const pad = (value) => String(value).padStart(2, "0");
  const totalSeconds = Math.max(0, Math.floor(remainingMs / 1000));

  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor(totalSeconds / 3600) % 24;
  const minutes = Math.floor(totalSeconds / 60) % 60;
  const seconds = totalSeconds % 60;

  const segments = [];

  // Time units are contextual: "second" and "minute" also read as ordinals
  // ("the second slide") elsewhere in the UI, so they carry a countdown context
  // to keep the duration sense separable.
  if (days > 0) {
    segments.push({
      value: String(days),
      label:
        days === 1
          ? pgettext("countdown", "day", lang)
          : pgettext("countdown", "days", lang),
    });
  }

  segments.push(
    {
      value: pad(hours),
      label:
        hours === 1
          ? pgettext("countdown", "hour", lang)
          : pgettext("countdown", "hours", lang),
    },
    {
      value: pad(minutes),
      label:
        minutes === 1
          ? pgettext("countdown", "minute", lang)
          : pgettext("countdown", "minutes", lang),
    },
    {
      value: pad(seconds),
      label:
        seconds === 1
          ? pgettext("countdown", "second", lang)
          : pgettext("countdown", "seconds", lang),
    },
  );

  return segments;
}

/**
 * Comparator that orders items by their numeric `position` (ascending),
 * falling back to a locale-aware comparison of `name` when positions tie or
 * are missing.
 */
export function comparePositionThenName(a, b) {
  const posA =
    typeof a.position === "number" ? a.position : Number.MAX_SAFE_INTEGER;
  const posB =
    typeof b.position === "number" ? b.position : Number.MAX_SAFE_INTEGER;
  if (posA !== posB) return posA - posB;
  return a.name.localeCompare(b.name);
}

// Per-<input>-type policy for editor keyboard shortcuts. Each row says whether a
// focused control of that type should block the move and delete shortcuts — i.e.
// whether the control consumes those keys itself:
//   - arrows: arrow keys move a caret / step a value / nudge a slider here.
//   - del:    Delete/Backspace edit the field's text here.
// Toggles and buttons (checkbox, radio, …) use neither, so they block nothing —
// that's what lets a settings checkbox holding focus stop swallowing shortcuts.
const INPUT_KEY_RULES = [
  // type              arrows  del
  // Text-entry fields: caret navigation (arrows) + text editing (Delete) both.
  { type: "text", arrows: true, del: true },
  { type: "search", arrows: true, del: true },
  { type: "url", arrows: true, del: true },
  { type: "tel", arrows: true, del: true },
  { type: "email", arrows: true, del: true },
  { type: "password", arrows: true, del: true },
  { type: "number", arrows: true, del: true },
  // Segmented date/time editors: arrows step the focused segment, Delete/
  // Backspace clears it — so both keys belong to the control.
  { type: "date", arrows: true, del: true },
  { type: "time", arrows: true, del: true },
  { type: "datetime-local", arrows: true, del: true },
  { type: "month", arrows: true, del: true },
  { type: "week", arrows: true, del: true },
  // Slider and radio group: arrows adjust/navigate, Delete does nothing.
  { type: "range", arrows: true, del: false },
  { type: "radio", arrows: true, del: false },
  // Activated by space/enter (toggles, buttons, the color swatch, file picker):
  // neither arrows nor Delete do anything, so they must not block shortcuts.
  { type: "checkbox", arrows: false, del: false },
  { type: "color", arrows: false, del: false },
  { type: "button", arrows: false, del: false },
  { type: "submit", arrows: false, del: false },
  { type: "reset", arrows: false, del: false },
  { type: "image", arrows: false, del: false },
  { type: "file", arrows: false, del: false },
];

const INPUT_KEY_RULE_BY_TYPE = new Map(
  INPUT_KEY_RULES.map((rule) => [rule.type, rule]),
);

// <textarea> and contenteditable are full text editors: both keys edit content.
const TEXT_EDITOR_RULE = { arrows: true, del: true };

// <select>: arrows change the selected option; Delete does nothing.
const SELECT_RULE = { arrows: true, del: false };

// Unknown/unlisted <input> types render as a text input per the HTML spec, so
// treat them as text-editing (block both) rather than risk a stray move/delete.
const INPUT_RULE_DEFAULT = TEXT_EDITOR_RULE;

// Non-field targets (canvas, body, …) capture nothing.
const NO_BLOCK_RULE = { arrows: false, del: false };

/**
 * Resolve the key-blocking policy for the currently focused node: which editor
 * shortcuts it consumes and so must not fire on the canvas. <textarea> and
 * contenteditable are text editors; <select> navigates with arrows; <input>
 * uses the per-type table above; anything else blocks nothing.
 */
function resolveKeyRule(node) {
  if (!node) return NO_BLOCK_RULE;
  if (node.isContentEditable) return TEXT_EDITOR_RULE;
  if (node.tagName === "TEXTAREA") return TEXT_EDITOR_RULE;
  if (node.tagName === "SELECT") return SELECT_RULE;
  if (node.tagName === "INPUT") {
    return INPUT_KEY_RULE_BY_TYPE.get(node.type) || INPUT_RULE_DEFAULT;
  }
  return NO_BLOCK_RULE;
}

/** True when `node` consumes arrow keys, so the move shortcut must yield to it. */
export function shouldBlockArrowKeys(node) {
  return resolveKeyRule(node).arrows;
}

/** True when `node` edits text with Delete/Backspace, so the delete shortcut must yield to it. */
export function shouldBlockDelete(node) {
  return resolveKeyRule(node).del;
}

/**
 * Build a kebab (⋮) dropdown holding a row's secondary actions, keeping the
 * actions column narrow. Tables typically live in an overflow:auto scroll
 * wrapper that would clip a normally-positioned menu, so the dropdown is
 * initialised with Popper's fixed strategy to escape it.
 *
 * @param {Array<{icon: string, label: string, iconColor?: string, onClick: () => void}>} items
 * @returns {HTMLElement}
 */
export function buildActionsMenu(items) {
  const wrap = document.createElement("div");
  wrap.className = "dropdown d-inline-block";

  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.className = "btn btn-secondary btn-sm";
  toggle.setAttribute("data-bs-toggle", "dropdown");
  toggle.setAttribute("aria-expanded", "false");
  toggle.innerHTML = '<i class="material-symbols-outlined">more_vert</i>';
  wrap.appendChild(toggle);

  const menu = document.createElement("ul");
  menu.className = "dropdown-menu dropdown-menu-end";
  items.forEach((item) => {
    const li = document.createElement("li");
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "dropdown-item d-flex align-items-center gap-2";
    const colorStyle = item.iconColor
      ? ` style="color: ${item.iconColor}"`
      : "";
    btn.innerHTML = `<i class="material-symbols-outlined"${colorStyle}>${item.icon}</i>${item.label}`;
    btn.addEventListener("click", item.onClick);
    li.appendChild(btn);
    menu.appendChild(li);
  });
  wrap.appendChild(menu);

  new bootstrap.Dropdown(toggle, {
    popperConfig: (defaultConfig) => ({ ...defaultConfig, strategy: "fixed" }),
  });

  return wrap;
}

/**
 * Scroll a table row into view inside its .table-scroll container, offsetting
 * for the sticky header so the row isn't left tucked underneath it. Only scrolls
 * when the row is actually obscured (above the header or below the fold).
 */
export function scrollRowIntoViewBelowHeader(row) {
  const scroller = row.closest(".table-scroll");
  if (!scroller) {
    row.scrollIntoView({ block: "nearest", behavior: "smooth" });
    return;
  }
  const headerHeight = scroller.querySelector("thead")?.offsetHeight ?? 0;
  const rowRect = row.getBoundingClientRect();
  const scrollerRect = scroller.getBoundingClientRect();

  let delta = 0;
  if (rowRect.top < scrollerRect.top + headerHeight) {
    delta = rowRect.top - (scrollerRect.top + headerHeight);
  } else if (rowRect.bottom > scrollerRect.bottom) {
    delta = rowRect.bottom - scrollerRect.bottom;
  }
  if (delta !== 0) scroller.scrollBy({ top: delta, behavior: "smooth" });
}

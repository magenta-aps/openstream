// Landing page at the root URL: choose between signing in through FK
// Adgangsstyring (KOMBIT's Context Handler) and Direct Login, where the user
// picks their organisation from a list. See DESIGN.md, "Entry point and
// sign-in flow".
import "./style.scss";
import { BASE_URL } from "../../utils/constants";
import { gettext } from "../../utils/locales";

// Already signed in: go on to the organisation picker. A stale token is
// harmless here, since select-organisation drops it on a 401 and comes back.
if (localStorage.getItem("accessToken")) {
  window.location.replace("/select-organisation");
}

// The organisation last chosen under Direct Login, offered first next time.
// Only a convenience: storage can be unavailable or cleared, and the list
// works the same without it.
const LAST_ORGANISATION_KEY = "lastSignInOrganisation";

function readLastOrganisation() {
  try {
    return localStorage.getItem(LAST_ORGANISATION_KEY);
  } catch {
    return null;
  }
}

function rememberOrganisation(uriName) {
  try {
    localStorage.setItem(LAST_ORGANISATION_KEY, uriName);
  } catch {
    // Not remembered; the user simply picks again next time.
  }
}

const SIGN_IN_ERRORS = {
  context_handler_no_access: gettext(
    "Your FK Adgangsstyring login gives no access to OpenStream. Ask your municipality to assign you a role.",
  ),
};

const optionsView = document.getElementById("sign-in-options");
const directLoginView = document.getElementById("direct-login");
const searchInput = document.getElementById("organisation-search");
const list = document.getElementById("organisation-list");
const emptyMessage = document.getElementById("organisation-empty");

let organisations = null;

function showSignInError() {
  const code = new URLSearchParams(window.location.search).get("sign_in_error");
  const message = SIGN_IN_ERRORS[code];
  if (!message) return;

  document.getElementById("sign-in-error-text").textContent = message;
  document.getElementById("sign-in-error").classList.remove("d-none");
}

function signInTo(organisation) {
  rememberOrganisation(organisation.uri_name);
  window.location.href = `/${encodeURIComponent(organisation.uri_name)}/sign-in`;
}

function buildOrganisationItem(organisation, isLastUsed) {
  const item = document.createElement("button");
  item.type = "button";
  item.className =
    "list-group-item list-group-item-action d-flex align-items-center organisation-item";

  const icon = document.createElement("span");
  icon.className = "material-symbols-outlined me-3 text-muted";
  icon.textContent = "business";
  item.appendChild(icon);

  const name = document.createElement("span");
  name.className = "flex-grow-1 fw-semibold";
  name.textContent = organisation.name;
  item.appendChild(name);

  if (isLastUsed) {
    const badge = document.createElement("span");
    badge.className = "badge bg-secondary me-2";
    badge.textContent = gettext("Last used");
    item.appendChild(badge);
  }

  const arrow = document.createElement("span");
  arrow.className = "material-symbols-outlined text-muted";
  arrow.textContent = "arrow_forward_ios";
  item.appendChild(arrow);

  item.addEventListener("click", () => signInTo(organisation));
  return item;
}

function renderOrganisations() {
  const query = searchInput.value.trim().toLocaleLowerCase();
  const lastUsed = readLastOrganisation();

  const matches = organisations.filter((organisation) =>
    organisation.name.toLocaleLowerCase().includes(query),
  );

  // The last-used organisation goes first; the rest keep alphabetical order.
  matches.sort(
    (a, b) =>
      (b.uri_name === lastUsed) - (a.uri_name === lastUsed) ||
      a.name.localeCompare(b.name, document.documentElement.lang),
  );

  list.replaceChildren(
    ...matches.map((organisation) =>
      buildOrganisationItem(organisation, organisation.uri_name === lastUsed),
    ),
  );
  emptyMessage.classList.toggle("d-none", matches.length > 0);
}

async function loadOrganisations() {
  const response = await fetch(`${BASE_URL}/auth/signin/organisations/`);
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  return response.json();
}

async function showDirectLogin() {
  optionsView.classList.add("d-none");
  directLoginView.classList.remove("d-none");

  if (organisations === null) {
    try {
      organisations = await loadOrganisations();
    } catch (error) {
      console.error("Failed to load organisations:", error);
      emptyMessage.textContent = gettext(
        "The list of organisations could not be loaded. Please try again.",
      );
      emptyMessage.classList.remove("d-none");
      return;
    }
  }

  renderOrganisations();
  searchInput.focus();
}

function showOptions() {
  directLoginView.classList.add("d-none");
  optionsView.classList.remove("d-none");
}

document.getElementById("context-handler-option").href =
  `${BASE_URL}/auth/signin/context-handler/`;
document
  .getElementById("direct-login-option")
  .addEventListener("click", showDirectLogin);
document
  .getElementById("direct-login-back")
  .addEventListener("click", showOptions);
searchInput.addEventListener("input", () => {
  if (organisations) renderOrganisations();
});

showSignInError();

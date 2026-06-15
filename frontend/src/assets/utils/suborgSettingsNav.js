// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only

// Shared "Suborg Settings" navigation.
//
// The manage-templates, manage-media-files and manage-categories-and-tags pages
// are reused for per-suborganisation settings (reached from the select-sub-org
// screen). In that scope the org-level global-settings navbar is trimmed down to
// just these three pages:
//   - Templates          : the suborg's "<Suborg> - Shared Assets" branch, ?mode=suborg_templates
//   - Media Files         : the same shared-assets branch
//   - Tags & Categories   : suborg-level, no branch
//
// Templates' media and the suborg media library share one branch, identified by
// the is_shared_assets flag (created with the suborganisation, so it always
// exists).

import { getSharedAssetsBranchId } from "./suborgBranches.js";

// Build an org/suborg/branch-prefixed URL for a suborg-settings page.
function suborgUrl(orgName, suborgId, branchId, page, query) {
  let url = `/${encodeURIComponent(orgName)}/suborg/${encodeURIComponent(
    suborgId,
  )}`;
  if (branchId) url += `/branch/${encodeURIComponent(branchId)}`;
  url += `/${page}`;
  if (query) url += `?${query}`;
  return url;
}

/**
 * Trim the global-settings navbar down to the three suborg-settings links and
 * point each at the current suborganisation with the branch it needs. All other
 * links (fonts, store, documentation, …) are hidden.
 *
 * @param {"templates"|"media"|"tags"} active - which link to mark active.
 */
export async function applySuborgSettingsNav(active) {
  const orgName = window.ORG_NAME;
  const suborgId = window.SUB_ORG;
  if (!orgName || !suborgId) return;

  // Both Templates and Media Files operate on the suborg's single shared-assets
  // branch; Tags & Categories is suborg-level and needs no branch.
  const sharedBranchId = await getSharedAssetsBranchId(suborgId);

  // Match each kept link by its page slug and rewrite its href. Order matters
  // only for matching, which is by substring of distinct slugs.
  // scope=suborg marks these as suborg-settings pages so they are distinguished
  // from the global-settings pages, which run in the "Global" suborg's context
  // (window.SUB_ORG is set there too, so presence of a suborg alone isn't enough).
  const linkConfig = {
    templates: {
      match: "manage-templates",
      href: suborgUrl(
        orgName,
        suborgId,
        sharedBranchId,
        "manage-templates",
        "mode=suborg_templates&scope=suborg",
      ),
    },
    tags: {
      match: "manage-categories-and-tags",
      href: suborgUrl(
        orgName,
        suborgId,
        null,
        "manage-categories-and-tags",
        "scope=suborg",
      ),
    },
    media: {
      match: "manage-media-files",
      href: suborgUrl(
        orgName,
        suborgId,
        sharedBranchId,
        "manage-media-files",
        "scope=suborg",
      ),
    },
  };

  // The link elements we keep, recorded by key so we can reorder them below.
  const keptLinks = {};

  document.querySelectorAll(".navbar-nav .nav-link").forEach((link) => {
    const href = link.getAttribute("href") || "";
    const entry = Object.entries(linkConfig).find(([, cfg]) =>
      href.includes(cfg.match),
    );

    if (!entry) {
      // Not one of the three suborg-settings pages -> hide it.
      if (link.parentElement) link.parentElement.style.display = "none";
      return;
    }

    const [key, cfg] = entry;
    link.setAttribute("href", cfg.href);
    // Already org/suborg/branch-prefixed; stop initOrgUrlRouting re-prefixing it.
    link.setAttribute("noSlug", "");
    const isActive = key === active;
    link.classList.toggle("active", isActive);
    if (link.parentElement) {
      link.parentElement.classList.toggle("active", isActive);
    }
    keptLinks[key] = link;
  });

  // Reorder so the navbar matches the order we land in: Templates first, then
  // Tags & Categories, then Media Files (the global navbar lists them in a
  // different order). Re-appending an <li> moves it to the end of the list.
  ["templates", "tags", "media"].forEach((key) => {
    const link = keptLinks[key];
    const item = link?.parentElement;
    if (item?.parentElement) {
      item.parentElement.appendChild(item);
    }
  });
}

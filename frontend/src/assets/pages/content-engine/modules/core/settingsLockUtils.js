// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Shared template-lock helpers.
 *
 * Two lock families share the same 3-tier model and the same parent/own
 * discriminator:
 *  - Element settings: `preventSettingsChanges` + `lockedSettingsSubOrgTemplate`
 *    on each element (see slideElementsSidebar.js).
 *  - Slide settings: `slide.settingsLocks[key] = { locked, ownedBySubOrg }`
 *    (this module), where each key is one Slide Settings control.
 *
 * The discriminator works identically in both: an absent owner flag means the
 * lock was inherited from the parent (global/org) template and is immutable in a
 * suborg template; a set owner flag means this suborg template owns the lock and
 * may remove it. Enforcement is client-side only (accepted threat model).
 */
import { queryParams } from "../../../../utils/utils.js";
import { gettext } from "../../../../utils/locales.js";
import { showToast } from "../../../../utils/utils.js";

// --- Editor mode -------------------------------------------------------------

export function isTemplateEditorMode() {
  return queryParams.mode === "template_editor";
}

export function isSuborgTemplatesMode() {
  return queryParams.mode === "suborg_templates";
}

export function isEditMode() {
  return queryParams.mode === "edit";
}

/** True in either template-authoring mode (where lock controls are shown). */
export function isTemplateAuthoringMode() {
  return isTemplateEditorMode() || isSuborgTemplatesMode();
}

// --- Per-key slide-setting locks --------------------------------------------

export const MOVEMENT_MODES = ["free", "pixels", "grid"];

/** The lock entry for `key`, or null. */
export function getSlideLock(slide, key) {
  return slide?.settingsLocks?.[key] || null;
}

/**
 * Lock inherited from the parent (global/org) template: present in suborg mode
 * with no `ownedBySubOrg` flag. Immutable for the suborg author. Mirrors the
 * element model's `lockedSettingsSubOrgTemplate == null`.
 */
export function hasParentSlideLock(slide, key) {
  const lock = getSlideLock(slide, key);
  if (!isSuborgTemplatesMode() || !lock?.locked) return false;
  return lock.ownedBySubOrg == null;
}

/**
 * Whether the setting `key` is locked for the *current* editor mode:
 * - template_editor: never (the author owns everything),
 * - suborg_templates: only parent-inherited locks bind,
 * - edit: any lock binds.
 * Mirrors isSettingsChangeLocked() in slideElementsSidebar.js.
 */
export function isSlideSettingLocked(slide, key) {
  if (isTemplateEditorMode()) return false;
  if (isSuborgTemplatesMode()) return hasParentSlideLock(slide, key);
  return !!getSlideLock(slide, key)?.locked;
}

/**
 * Guard a slide-setting write. Returns true if allowed; otherwise shows a toast,
 * runs the optional revert callback, and returns false. Mirrors
 * guardSettingsChange() for elements.
 */
export function guardSlideSetting(slide, key, revert) {
  if (!isSlideSettingLocked(slide, key)) return true;
  try {
    showToast(
      gettext("This slide setting is enforced by the template."),
      "Info",
    );
  } catch (err) {
    console.warn("Failed to show toast:", err);
  }
  if (typeof revert === "function") revert();
  return false;
}

/**
 * Set or clear a lock while authoring a template. `locked=false` deletes the
 * entry. In suborg mode a newly-created lock is tagged `ownedBySubOrg` so it can
 * be told apart from parent-inherited locks. Extra fields (e.g. movement-mode
 * `allowed`) are merged into the entry.
 */
export function setSlideLock(slide, key, locked, extra = {}) {
  if (!slide) return;
  if (!locked) {
    if (slide.settingsLocks) delete slide.settingsLocks[key];
    return;
  }
  if (!slide.settingsLocks) slide.settingsLocks = {};
  const entry = { locked: true, ...extra };
  if (isSuborgTemplatesMode()) entry.ownedBySubOrg = true;
  slide.settingsLocks[key] = entry;
}

// --- Allowed movement modes --------------------------------------------------

/** The movement modes an end-user may pick; all three when unrestricted. */
export function getAllowedMovementModes(slide) {
  const lock = getSlideLock(slide, "movementModes");
  if (!lock?.locked || !Array.isArray(lock.allowed) || !lock.allowed.length) {
    return [...MOVEMENT_MODES];
  }
  return lock.allowed.filter((m) => MOVEMENT_MODES.includes(m));
}

export function isMovementModeAllowed(slide, mode) {
  return getAllowedMovementModes(slide).includes(mode);
}

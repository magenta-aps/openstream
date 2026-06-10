// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only
import { queryParams } from "../../../../utils/utils.js";

// "Special save" marks the global-templates editing session
// (?special_save=true). It switches font handling to the global scope
// (fontUtils.js). The save-time asset-id -> URL transform that used to live
// here now runs server-side when a global template is persisted
// (app/views/collab.py, _resolve_global_template_assets).
export const SPECIAL_SAVE_ENABLED =
  queryParams.special_save === "true" || queryParams.special_save === "1";

export function isDirectImageUrl(value) {
  return typeof value === "string" && /^https?:\/\//i.test(value);
}

// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only

// Suborg template support: media operations in the suborg template editor
// run against a dedicated 'suborg_templates' branch, created on demand.

import { BASE_URL } from "../../../../utils/constants.js";
import { templateApiRequest } from "./templateDataManager.js";

/**
 * Check if a 'suborg_templates' branch exists for the suborg, create it if not
 * Returns the branch ID to use for media operations
 */
export async function ensureSuborgTemplatesBranch(suborgIdToUse) {
  try {
    // First, fetch all branches for the suborg to check if 'suborg_templates' exists
    const branches = await templateApiRequest(
      `${BASE_URL}/api/branches/?suborg_id=${suborgIdToUse}`,
      { errorPrefix: "Failed to fetch branches" },
    );

    // Check if 'suborg_templates' branch already exists
    const existingBranch = branches.find(
      (branch) => branch.name.toLowerCase() === "suborg_templates",
    );

    if (existingBranch) {
      return existingBranch.id;
    }

    // If not found, create the branch
    const newBranch = await templateApiRequest(`${BASE_URL}/api/branches/`, {
      method: "POST",
      body: {
        name: "suborg_templates",
        suborg_id: suborgIdToUse,
      },
      errorPrefix: "Failed to create branch",
    });
    return newBranch.id;
  } catch (err) {
    console.error("Error ensuring suborg_templates branch:", err);
    throw err;
  }
}

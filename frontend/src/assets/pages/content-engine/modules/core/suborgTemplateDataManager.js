// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only

// Suborg template support: media operations in the suborg template editor run
// against the suborg's "<Suborg> - Shared Assets" branch (the shared bucket for
// suborg template media and the suborg media library), identified by the
// is_shared_assets flag.

import { BASE_URL } from "../../../../utils/constants.js";
import { templateApiRequest } from "./templateDataManager.js";

/**
 * Resolve the suborg's shared-assets branch id (used for media operations).
 * The branch is created together with the suborganisation, so it should always
 * exist; throws if it cannot be found.
 */
export async function ensureSuborgTemplatesBranch(suborgIdToUse) {
  try {
    const branches = await templateApiRequest(
      `${BASE_URL}/api/branches/?suborg_id=${suborgIdToUse}`,
      { errorPrefix: "Failed to fetch branches" },
    );

    const sharedBranch = branches.find((branch) => branch.is_shared_assets);
    if (sharedBranch) {
      return sharedBranch.id;
    }

    throw new Error(
      `No shared-assets branch found for suborganisation ${suborgIdToUse}`,
    );
  } catch (err) {
    console.error("Error resolving shared-assets branch:", err);
    throw err;
  }
}

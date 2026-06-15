// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only

// Helpers for a suborganisation's single "<Suborg> - Shared Assets" branch.
//
// This branch holds the suborg's shared-template media and its shared media
// library. It is created together with the suborganisation (backend) and is
// identified by the is_shared_assets flag rather than by name, so it survives
// suborg renames.

import { BASE_URL } from "./constants.js";
import { token } from "./utils.js";

// Resolve the id of a suborg's shared-assets branch, or null if it can't be
// found (it is normally created with the suborganisation, so this is rare).
export async function getSharedAssetsBranchId(suborgId) {
  if (!suborgId) return null;
  try {
    const resp = await fetch(
      `${BASE_URL}/api/branches/?suborg_id=${suborgId}`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    if (!resp.ok) return null;
    const branches = await resp.json();
    const shared = branches.find((b) => b.is_shared_assets);
    return shared ? shared.id : null;
  } catch (err) {
    console.error("Error resolving shared-assets branch:", err);
    return null;
  }
}

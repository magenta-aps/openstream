// Helpers for a suborganisation's single "<Suborg> - Shared Assets" branch.
//
// This branch holds the suborg's shared-template media and its shared media
// library. It is created together with the suborganisation (backend) and is
// identified by the is_shared_assets flag rather than by name, so it survives
// suborg renames.

import { BASE_URL } from "./constants.js";
import { gettext } from "./locales.js";
import { token } from "./utils.js";

// The backend auto-generates the shared-assets branch name as
// "<Suborg> - Shared Assets", so the English suffix reaches us verbatim and is
// never editable by the user. Translate just that suffix — the suborg part of
// the name is user-entered and must be shown as typed.
const SHARED_ASSETS_LABEL = "Shared Assets";

// Display name for a branch: identical to branch.name, except that the
// auto-generated "Shared Assets" part is localised.
export function getBranchDisplayName(branch) {
  const name = branch?.name ?? "";
  if (!name.includes(SHARED_ASSETS_LABEL)) return name;
  // gettext() must be called with a plain literal so the string is extractable.
  return name.replaceAll(SHARED_ASSETS_LABEL, gettext("Shared Assets"));
}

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

// The organisation's DDF settings (Global Settings → Integrations).
import { genericFetch, parentOrgID } from "./utils";
import { BASE_URL } from "./constants";

const url = () =>
  `${BASE_URL}/api/ddf/settings/?organisation_id=${encodeURIComponent(parentOrgID)}`;

export const fetchDdfSettings = () => genericFetch(url(), "GET");

export const updateDdfDefaultKommune = (kommune) =>
  genericFetch(url(), "PATCH", { default_kommune: kommune });

/**
 * The organisation's default municipality if it is one of `kommuner`, else "".
 * Never throws: a missing default must not stop a slide form from opening.
 */
export async function getDefaultDdfKommune(kommuner) {
  try {
    const { default_kommune: kommune } = await fetchDdfSettings();
    return kommuner?.[kommune] ? kommune : "";
  } catch (error) {
    console.warn("Could not load the default DDF municipality:", error);
    return "";
  }
}

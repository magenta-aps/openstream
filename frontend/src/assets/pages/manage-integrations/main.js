import {
  validateToken,
  makeActiveInNav,
  initSignOutButton,
  showToast,
} from "../../utils/utils";
import { gettext } from "../../utils/locales";
import {
  fetchDdfSettings,
  updateDdfDefaultKommune,
} from "../../utils/ddfSettings.js";

const select = document.getElementById("ddf-default-kommune");
let saved = "";

select.addEventListener("change", async () => {
  select.disabled = true;
  try {
    ({ default_kommune: saved } = await updateDdfDefaultKommune(select.value));
    showToast(gettext("Default municipality updated"), "Success");
  } catch (error) {
    showToast(
      error?.status === 403
        ? gettext(
            "Only organization admins can change the default municipality.",
          )
        : gettext("Failed to update default municipality."),
      "Error",
    );
  } finally {
    select.value = saved;
    select.disabled = false;
  }
});

document.addEventListener("DOMContentLoaded", async () => {
  initSignOutButton();
  makeActiveInNav("/global-settings/manage-integrations");
  await validateToken();

  try {
    const { kommuner, default_kommune: kommune } = await fetchDdfSettings();
    kommuner.forEach((name) => select.add(new Option(name, name)));
    select.value = saved = kommune;
    select.disabled = false; // stays disabled if loading failed
  } catch (error) {
    console.error(error);
    showToast(gettext("Failed to load DDF settings."), "Error");
  }
});

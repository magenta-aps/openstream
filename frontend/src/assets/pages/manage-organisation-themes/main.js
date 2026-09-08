import "./style.scss";
import {
  validateToken,
  makeActiveInNav,
  initSignOutButton,
} from "../../utils/utils";
import initializeManageThemes from "./modules/manage-themes.js";

document.addEventListener("DOMContentLoaded", async () => {
  initSignOutButton();
  makeActiveInNav("/global-settings/manage-organisation-themes");
  await validateToken();

  initializeManageThemes();
});

import "./style.scss";
import {
  validateToken,
  makeActiveInNav,
  initSignOutButton,
} from "../../utils/utils";
import initializeManageColorScheme from "./modules/color-scheme/manage-color-scheme.js";
import initializeManageFonts from "./modules/fonts/manage-fonts.js";

// Initialize on page load
document.addEventListener("DOMContentLoaded", async () => {
  initSignOutButton();
  makeActiveInNav("/global-settings/manage-fonts-and-color-scheme");
  await validateToken();

  // Initialize color scheme management
  initializeManageColorScheme();

  // Initialize fonts management
  initializeManageFonts();
});

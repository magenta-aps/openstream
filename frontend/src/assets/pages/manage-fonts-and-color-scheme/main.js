import "./style.scss";
import { translateHTML } from "../../utils/locales";
import {
  validateToken,
  makeActiveInNav,
  updateNavbarUsername,
  updateNavbarBranchName,
  initSignOutButton,
  initOrgUrlRouting,
} from "../../utils/utils";
import initializeManageColorScheme from "./modules/color-scheme/manage-color-scheme.js";
import initializeManageFonts from "./modules/fonts/manage-fonts.js";

// Initialize on page load
document.addEventListener("DOMContentLoaded", async () => {
  initSignOutButton();
  translateHTML();
  makeActiveInNav("/global-settings/manage-fonts-and-color-scheme");
  await validateToken();
  updateNavbarBranchName();
  updateNavbarUsername();

  // Initialize color scheme management
  initializeManageColorScheme();

  // Initialize fonts management
  initializeManageFonts();
  initOrgUrlRouting();
});

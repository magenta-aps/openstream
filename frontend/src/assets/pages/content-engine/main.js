// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only
import "./style.scss";
import { translateHTML, gettext } from "../../utils/locales";
import {
  queryParams,
  selectedSubOrgID,
  parentOrgID,
  updateNavbarBranchName,
  updateNavbarUsername,
  makeActiveInNav,
  initSignOutButton,
  initCollapseLeftSidebarBtn,
  initOrgUrlRouting,
} from "../../utils/utils.js";
import { initAddElementMenu } from "./modules/core/addElementMenu.js";
import { initAddSlide } from "./modules/core/addSlide.js";
import { initContextMenu } from "./modules/core/contextMenu.js";
import { initDeleteElement } from "./modules/core/deleteElement.js";
import { initDeselectElement } from "./modules/core/deselectElement.js";
import { initDuplicateElement } from "./modules/core/duplicateElement.js";
import {
  initSlideshowPlayerMode,
  scaleAllSlides,
} from "./modules/core/renderSlide.js";
import { registerRenderHooks } from "./modules/core/renderHooks.js";
import {
  selectElement,
  deselectElement,
  hideElementToolbars,
} from "./modules/core/elementSelector.js";
import { makeDraggable, makeResizable } from "./modules/core/gridResizer.js";
import { updateSlideSelector } from "./modules/core/slideSelector.js";
import { playSlideshow } from "./modules/core/slideshowPlayer.js";
import { addLockIndicatorsToElements } from "./modules/element_formatting/lockElement.js";
import {
  fetchSlideshow,
  initAutoSave,
} from "./modules/core/slideshowDataManager.js";
import { initTemplateEditor } from "./modules/core/templateDataManager.js";
import { buildTemplateListUrl } from "./modules/core/templateEditorNavigation.js";
import { store } from "./modules/core/slideStore.js";
import { COLLAB_ENABLED } from "../../utils/constants.js";
import { initUndoRedo } from "./modules/core/undoRedo.js";
import { initVirtualPreviewResolution } from "./modules/core/virutalPreviewResolution.js";
import "./modules/core/keyboardShortcuts.js";
import { initPersistElement } from "./modules/element_formatting/persistElement.js";
import { initLockElement } from "./modules/element_formatting/lockElement.js";
import "./modules/elements/registerElementRenderers.js";
import { initEmbedWebsite } from "./modules/elements/embedWebsiteElement.js";
import { initHtmlElement } from "./modules/elements/htmlElement.js";
import { addIframe } from "./modules/elements/iframeElement.js";
import { initIframe } from "./modules/slideTypes/frontendSlideTypeModal.js";
import { initImageElement } from "./modules/elements/imageElement.js";
import { initShape } from "./modules/elements/shapeElement.js";
import { initMaskElement } from "./modules/elements/maskElement.js";
import { initTableElement } from "./modules/elements/tableElement.js";
import { initTiptapTextbox } from "./modules/elements/tiptapTextbox.js";
import { initVideoElement } from "./modules/elements/videoElement.js";
import { initPlaceholderElement } from "./modules/elements/placeholderElement.js";
import { initQRCodeElement } from "./modules/elements/qrcodeElement.js";
import { openSaveAsTemplateModal } from "./modules/modals/templatesModal.js";
import {
  initActivationModal,
  openActivationModal,
} from "./modules/modals/activationModal.js";
import { initImageEditorModal } from "./modules/modals/imageEditorModal.js";
import {
  initMediaAlignment,
  initMuteButtons,
} from "./modules/utils/mediaElementUtils.js";
import { initSlideshowPlayer } from "./modules/core/slideshowPlayer.js";
import { exitPlayerMode } from "./modules/core/playerMode.js";
import { fetchAndInitializeFonts } from "./modules/utils/fontUtils.js";
import { fetchTextFormattingSettings } from "../../utils/textFormattingSettings.js";
import { syncGridConfigWithCSS } from "./modules/config/gridConfig.js";
import { initStatusBar } from "./modules/utils/statusBar.js";
import {
  initSlideElementsSidebar,
  initElementSettingsSidebar,
} from "./modules/core/slideElementsSidebar.js";
import { initElementStyleSidebar } from "./modules/core/elementStyleSidebar.js";
import { initZoomController } from "./modules/utils/zoomController.js";
import { initTemplateFilterControls } from "./modules/core/templateFilterControls.js";
import { initGlobalTemplateEditor } from "./modules/core/globalTemplateDataManager.js";
import {
  initGlobalTemplateCreationModal,
  openGlobalTemplateCreationModal,
} from "./modules/modals/globalTemplateCreationModal.js";
import * as bootstrap from "bootstrap";
import { openCreateSuborgTemplateModal } from "./modules/modals/suborgTemplatesModal.js";

await Promise.all([fetchAndInitializeFonts(), fetchTextFormattingSettings()]);
translateHTML();

let activeNavLink = "";

updateNavbarUsername();
updateNavbarBranchName();

// Sync grid configuration with CSS custom properties
syncGridConfigWithCSS();

// Wire renderSlide's interaction hooks before any slide is rendered. This is
// the dependency-inversion seam that keeps renderSlide.js out of import cycles.
registerRenderHooks({
  selectElement,
  deselectElement,
  hideElementToolbars,
  makeDraggable,
  makeResizable,
  updateSlideSelector,
  playSlideshow,
  addLockIndicatorsToElements,
});

// Initialize status bar
initStatusBar();

// Initialize zoom controller
initZoomController();

const initCommonEditorFeatures = () => {
  initTiptapTextbox();
  initUndoRedo();
  initDeleteElement();
  initDeselectElement();
  initImageElement();
  initImageEditorModal();
  initVideoElement();
  initEmbedWebsite();
  initDuplicateElement();
  initVirtualPreviewResolution();
  initContextMenu();
  initIframe();
  initMediaAlignment();
  initMuteButtons();
  initShape();
  initMaskElement();
  initHtmlElement();
  initTableElement();
  initCollapseLeftSidebarBtn();
  // Only initialize activation modal if the modal element exists
  if (document.getElementById("slideActivationModal")) {
    initActivationModal();
  }
  initPersistElement();
  initLockElement();
  initPlaceholderElement();
  initQRCodeElement();
  initAddElementMenu();
};

// Initialize the editor sidebars/controls used by the template editors and
// hide the play / add-slide buttons that don't apply in those modes.
const initTemplateEditorChrome = () => {
  initCommonEditorFeatures();
  // init slide elements sidebar UI
  initSlideElementsSidebar();
  initElementSettingsSidebar();
  initElementStyleSidebar();
  initTemplateFilterControls();

  const playBtn = document.getElementById("playBtn");
  if (playBtn) {
    playBtn.style.display = "none";
    playBtn.className = "d-none";
  }

  const addSlideBtn = document.getElementById("addSlideBtn");
  if (addSlideBtn) {
    addSlideBtn.style.display = "none";
  }
};

// Template list (T4): the all-templates view is a read-only discovery page —
// rows link to per-template editor URLs, where all editing happens. The
// legacy in-list editing flow (HTTP autosave on the open template) is
// retired, so only the list controls are initialized and the canvas becomes
// a non-interactive preview.
const initTemplateListChrome = () => {
  initTemplateFilterControls();
  initCollapseLeftSidebarBtn();

  const playBtn = document.getElementById("playBtn");
  if (playBtn) {
    playBtn.className = "d-none";
  }

  const toolbar = document.getElementById("contentEngineToolbar");
  if (toolbar) {
    toolbar.classList.add("d-none");
  }

  const previewContainer =
    document.querySelector(".preview-column .preview-container") ||
    document.querySelector(".preview-container");
  if (previewContainer) {
    previewContainer.classList.add("pe-none");
  }
};

const disableAspectRatioControls = () => {
  const aspectRatioContainer = document.getElementById(
    "aspect-ratio-container",
  );
  if (aspectRatioContainer) {
    aspectRatioContainer.classList.add("d-none");
  }
};

const renderEditorLoadError = (primaryText, detailText = "") => {
  const previewContainer =
    document.querySelector(".preview-column .preview-container") ||
    document.querySelector(".preview-container");

  if (previewContainer) {
    previewContainer.innerHTML = "";

    const alert = document.createElement("div");
    alert.className = "alert alert-danger text-center mt-5";
    alert.setAttribute("role", "alert");

    const heading = document.createElement("p");
    heading.className = "fw-semibold mb-2";
    heading.textContent = primaryText;
    alert.appendChild(heading);

    const detailMessage = document.createElement("p");
    detailMessage.className = "mb-0 text-muted";
    detailMessage.textContent =
      detailText || gettext("Please refresh the page and try again.");
    alert.appendChild(detailMessage);

    previewContainer.appendChild(alert);
  }

  const toolbar = document.getElementById("contentEngineToolbar");
  if (toolbar) {
    toolbar.classList.add("opacity-50", "pe-none");
    toolbar.setAttribute("aria-disabled", "true");
  }
};

// Single-template mode (T2): show the open template's name and a link back
// to the all-templates list instead of the list-page action buttons.
const renderSingleTemplateChrome = () => {
  const currentSlide = store.slides[store.currentSlideIndex];
  const slideshowNameEl = document.getElementById("slideshow-name");
  if (slideshowNameEl && currentSlide?.name) {
    slideshowNameEl.textContent = currentSlide.name;
  }

  const sectionButtons = document.querySelector(".section-buttons");
  if (!sectionButtons || sectionButtons.querySelector("#backToTemplatesLink")) {
    return;
  }
  const wrapper = document.createElement("div");
  const backLink = document.createElement("a");
  backLink.id = "backToTemplatesLink";
  backLink.className = "btn btn-outline-secondary";
  backLink.href = buildTemplateListUrl();
  backLink.innerHTML = `<i class="material-symbols-outlined" style="vertical-align:middle;">arrow_back</i> ${gettext(
    "All Templates",
  )}`;
  wrapper.appendChild(backLink);
  sectionButtons.appendChild(wrapper);
};

const isGlobalTemplateScope = queryParams.template_scope === "global";

if (isGlobalTemplateScope) {
  initGlobalTemplateCreationModal();
}

if (queryParams.mode === "edit") {
  disableAspectRatioControls();

  activeNavLink = "/manage-content";
  initSlideshowPlayer();
  const navbar = document.getElementById("navbar");
  if (navbar) {
    navbar.style.display = "block";
  }
  // Ensure any player-mode is exited and editor chrome restored
  try {
    exitPlayerMode();
  } catch (e) {
    console.warn("exitPlayerMode failed or no player state:", e);
  }
  let slideshowLoaded = false;

  try {
    if (COLLAB_ENABLED) {
      // Multiplayer: the sidecar owns loading + persistence (no HTTP autosave).
      const { initCollabEditing } = await import(
        "./modules/core/collab/initCollab.js"
      );
      await initCollabEditing(queryParams.id);
    } else {
      await fetchSlideshow(queryParams.id);
      initAutoSave(queryParams.id);
    }
    slideshowLoaded = true;
  } catch (err) {
    console.error(gettext("Failed to initialize slideshow editor:"), err);
    renderEditorLoadError(
      gettext("We couldn't load this slideshow."),
      err && err.message ? err.message : "",
    );
  }

  if (slideshowLoaded) {
    initAddSlide();
    // init slide elements sidebar UI
    initSlideElementsSidebar();
    initElementSettingsSidebar();
    initElementStyleSidebar();
    initCommonEditorFeatures();
  }
}

if (queryParams.mode === "template_editor") {
  activeNavLink = "/manage-templates?mode=template_editor";
  const navbar = document.getElementById("navbar");

  const settingsAndPlayContainer = document.getElementById(
    "settings-and-play-btn-container",
  );
  if (settingsAndPlayContainer) {
    settingsAndPlayContainer.classList.add("d-none");
  }

  if (navbar) {
    navbar.style.display = "block";
  }
  try {
    exitPlayerMode();
  } catch (e) {
    console.warn("exitPlayerMode failed or no player state:", e);
  }

  let initSuccessful;

  if (queryParams.template_id) {
    // Single-template editor: open one template by id (Phase T1/T3).
    const scope = isGlobalTemplateScope ? "global" : "org";
    try {
      if (COLLAB_ENABLED) {
        const { initCollabTemplateEditing } = await import(
          "./modules/core/collab/initCollab.js"
        );
        await initCollabTemplateEditing({
          scope,
          templateId: queryParams.template_id,
        });
      } else {
        const { loadSingleTemplate } = await import(
          "./modules/core/singleTemplateDataManager.js"
        );
        await loadSingleTemplate({
          scope,
          templateId: queryParams.template_id,
        });
      }
      initSuccessful = true;
    } catch (err) {
      console.error(gettext("Error loading template:"), err);
      renderEditorLoadError(
        gettext("We couldn't load this template."),
        err && err.message ? err.message : "",
      );
      initSuccessful = false;
    }
  } else if (isGlobalTemplateScope) {
    const result = await initGlobalTemplateEditor().catch((err) => {
      console.error(gettext("Error initializing global template editor:"), err);
      return false;
    });
    initSuccessful = Boolean(result);
  } else {
    const orgId = selectedSubOrgID || parentOrgID;

    if (orgId) {
      await initTemplateEditor(orgId).catch((err) =>
        console.error(gettext("Error initializing template editor page:"), err),
      );
      initSuccessful = true;
    } else {
      console.error(
        gettext(
          "Organisation ID (selectedSubOrgID or parentOrgID) not found. Cannot initialize template editor.",
        ),
      );
      const previewContainer =
        document.querySelector(".preview-column .preview-container") ||
        document.querySelector(".preview-container");
      if (previewContainer) {
        previewContainer.innerHTML = `<p class="text-danger text-center mt-5">${gettext(
          "Error: Organisation ID is missing. Cannot load template editor.",
        )}</p>`;
      }
      initSuccessful = false;
    }
  }

  if (initSuccessful) {
    if (queryParams.template_id) {
      initTemplateEditorChrome();
    } else {
      initTemplateListChrome();
    }

    const sectionButtons = document.querySelector(".section-buttons");
    if (queryParams.template_id) {
      renderSingleTemplateChrome();
    } else if (isGlobalTemplateScope) {
      if (
        sectionButtons &&
        !sectionButtons.querySelector("#addGlobalTemplateBtn")
      ) {
        const wrapper = document.createElement("div");
        const addGlobalTemplateBtn = document.createElement("button");
        addGlobalTemplateBtn.className = "btn btn-primary";
        addGlobalTemplateBtn.id = "addGlobalTemplateBtn";
        addGlobalTemplateBtn.textContent = `+ ${gettext("Add Global Template")}`;

        addGlobalTemplateBtn.addEventListener("click", () => {
          openGlobalTemplateCreationModal();
        });

        wrapper.appendChild(addGlobalTemplateBtn);
        sectionButtons.appendChild(wrapper);
      }
    } else if (sectionButtons) {
      const addTemplateWrapper = document.createElement("div");
      addTemplateWrapper.innerHTML = `<button class="btn btn-primary" id="addTemplateBtn">+ ${gettext(
        "Add Template",
      )}</button>`;

      const addTemplateButton = addTemplateWrapper.querySelector("button");
      addTemplateButton.addEventListener("click", () => {
        openSaveAsTemplateModal(null, true);
      });

      sectionButtons.appendChild(addTemplateWrapper);
    }

    const addSlideBtnToRemove = document.querySelector("#addSlideBtn");
    if (addSlideBtnToRemove) {
      addSlideBtnToRemove.remove();
    }
  }
}

if (queryParams.mode === "suborg_templates") {
  activeNavLink = "/manage-templates?mode=suborg_templates";
  disableAspectRatioControls();
  const settingsAndPlayBtnContainer = document.getElementById(
    "settings-and-play-btn-container",
  );
  if (settingsAndPlayBtnContainer) {
    settingsAndPlayBtnContainer.classList.add("d-none");
  }
  const navbar = document.getElementById("navbar");
  if (navbar) {
    navbar.style.display = "block";
  }
  try {
    exitPlayerMode();
  } catch (e) {
    console.warn("exitPlayerMode failed or no player state:", e);
  }

  // Customize navbar for suborg templates - hide most nav links
  const navLinks = document.querySelectorAll(".navbar-nav .nav-link");
  navLinks.forEach((link) => {
    const href = link.getAttribute("href");
    if (!href.includes("manage-templates") && !href.includes("documentation")) {
      link.parentElement.style.display = "none";
    }
  });

  const suborgId = window.SUB_ORG;

  if (suborgId) {
    // Fetch and display suborg name
    const { BASE_URL } = await import("../../utils/constants.js");
    const { token } = await import("../../utils/utils.js");

    try {
      const response = await fetch(
        `${BASE_URL}/api/suborganisations/${suborgId}/`,
        {
          headers: { Authorization: `Bearer ${token}` },
        },
      );
      if (response.ok) {
        const suborgData = await response.json();
        // Update the branch switcher to show suborg name instead
        const branchNameEl = document.getElementById("branch-name");
        if (branchNameEl) {
          branchNameEl.innerText = suborgData.name || "SubOrg";
        }
      }
    } catch (err) {
      console.error("Error fetching suborg data:", err);
    }

    if (queryParams.template_id) {
      // Single-template editor: open one suborg template by id (Phase T1/T3).
      try {
        if (COLLAB_ENABLED) {
          const { initCollabTemplateEditing } = await import(
            "./modules/core/collab/initCollab.js"
          );
          await initCollabTemplateEditing({
            scope: "suborg",
            templateId: queryParams.template_id,
            suborgId,
          });
        } else {
          const { loadSingleTemplate } = await import(
            "./modules/core/singleTemplateDataManager.js"
          );
          await loadSingleTemplate({
            scope: "suborg",
            templateId: queryParams.template_id,
            suborgId,
          });
        }
      } catch (err) {
        console.error(gettext("Error loading template:"), err);
        renderEditorLoadError(
          gettext("We couldn't load this template."),
          err && err.message ? err.message : "",
        );
      }
    } else {
      // Import and initialize suborg template editor (all templates)
      const { initSuborgTemplateEditor } = await import(
        "./modules/core/suborgTemplateDataManager.js"
      );

      // Load templates first (this also handles scaling)
      await initSuborgTemplateEditor(suborgId).catch((err) =>
        console.error(
          gettext("Error initializing suborg template editor:"),
          err,
        ),
      );
    }

    if (queryParams.template_id) {
      // Initialize common editor features and hide unnecessary buttons
      initTemplateEditorChrome();
      renderSingleTemplateChrome();
    } else {
      initTemplateListChrome();
      // Add "Create Template from Global" button
      const addTemplateBtn = document.createElement("div");
      addTemplateBtn.innerHTML = `<button class="btn btn-primary" id="addSuborgTemplateBtn">+ ${gettext(
        "Add Template",
      )}</button>`;

      addTemplateBtn.addEventListener("click", () => {
        openCreateSuborgTemplateModal(suborgId);
      });

      const sectionButtons = document.querySelector(".section-buttons");
      if (sectionButtons) {
        sectionButtons.appendChild(addTemplateBtn);
      }
    }
    const addSlideBtnToRemove = document.querySelector("#addSlideBtn");
    if (addSlideBtnToRemove) {
      addSlideBtnToRemove.remove();
    }
  } else {
    console.error(
      gettext(
        "SubOrganisation ID is missing. Cannot initialize suborg template editor.",
      ),
    );
    const previewContainer =
      document.querySelector(".preview-column .preview-container") ||
      document.querySelector(".preview-container");
    if (previewContainer) {
      previewContainer.innerHTML = `<p class="text-danger text-center mt-5">${gettext(
        "Error: SubOrganisation ID is missing. Cannot load template editor.",
      )}</p>`;
    }
  }
}

if (queryParams.mode === "slideshow-player") {
  initSlideshowPlayerMode();
  // Font loading is now handled inside _startSlideshowPlayer to ensure better timing
}

if (
  queryParams.mode !== "template_editor" &&
  queryParams.mode !== "suborg_templates"
) {
  const sideNavLink = document.querySelector('a[href="/manage-content/"]');
  if (sideNavLink) sideNavLink.classList.add("active");
} else if (
  queryParams.mode === "template_editor" ||
  queryParams.mode === "suborg_templates"
) {
  const sideNavLink = document.querySelector(
    'a[href="/edit-slideshow/?mode=template_editor"]',
  );
  if (sideNavLink) sideNavLink.classList.add("active");
}

function generalInit() {
  window.openActivationModal = openActivationModal;

  window.addIframe = addIframe;

  const container =
    document.querySelector(".preview-column .preview-container") ||
    document.querySelector(".preview-container");

  const resizeObserver = new ResizeObserver(() => {
    scaleAllSlides();
  });

  if (container) {
    resizeObserver.observe(container);
  } else {
    console.warn(gettext("Preview container not found for ResizeObserver."));
  }

  setTimeout(() => {
    const tooltipTriggerList = document.querySelectorAll(
      '[data-bs-toggle="tooltip"]',
    );
    window.tooltipList = [...tooltipTriggerList].map(
      (tooltipTriggerEl) => new bootstrap.Tooltip(tooltipTriggerEl),
    );
  }, 2000);
  makeActiveInNav(activeNavLink);
  initOrgUrlRouting();
}

initSignOutButton();
generalInit();

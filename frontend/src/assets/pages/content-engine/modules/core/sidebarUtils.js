// SPDX-FileCopyrightText: 2026 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Shared helpers for the editor sidebars (slide elements / element styling).
 */

/**
 * Runs all registered cleanup functions and resets the cleanup registry.
 * Prevents duplicate listeners from accumulating when a sidebar re-renders
 * on a polling interval.
 */
export function beginRenderLifecycle() {
  if (Array.isArray(window.__popoverCleanupFunctions)) {
    window.__popoverCleanupFunctions.forEach((fn) => {
      try {
        fn();
      } catch (err) {
        console.warn("Popover cleanup error:", err);
      }
    });
  }
  window.__popoverCleanupFunctions = [];
}

/**
 * Registers a cleanup function to be executed when the next render lifecycle begins.
 * Cleanup functions are stored in a global queue and called by `beginRenderLifecycle()`.
 *
 * @param {Function} fn - The cleanup function to register.
 */
function registerCleanup(fn) {
  window.__popoverCleanupFunctions = window.__popoverCleanupFunctions || [];
  window.__popoverCleanupFunctions.push(fn);
}

/**
 * Adds an event listener and registers its removal for the next render cycle.
 */
export function registerListener(target, eventName, handler, options) {
  if (!target) return;
  target.addEventListener(eventName, handler, options);
  registerCleanup(() => {
    try {
      target.removeEventListener(eventName, handler, options);
    } catch (err) {
      console.warn("Failed to remove event listener:", err);
    }
  });
}

/**
 * Wire up a sidebar's collapse button (idempotent per button).
 */
export function attachSidebarToggleHandler(sidebarSelector, options = {}) {
  const sidebar = document.querySelector(sidebarSelector);
  if (!sidebar) return;
  const btn = sidebar.querySelector(".sidebar-collapse-btn");
  if (!btn || btn.__osSidebarToggleAttached) return;
  btn.__osSidebarToggleAttached = true;

  // Left-docked panels collapse toward the left, so their chevrons point the
  // opposite way from the default right-docked sidebars.
  const leftDocked = options.leftDocked === true;
  const expandedIcon = leftDocked ? "chevron_left" : "chevron_right";
  const collapsedIcon = leftDocked ? "chevron_right" : "chevron_left";

  const initIcon = (icon, collapsed) => {
    if (!icon) return;
    if (!icon.classList.contains("material-symbols-outlined")) {
      icon.classList.add("material-symbols-outlined");
    }
    icon.textContent = collapsed ? collapsedIcon : expandedIcon;
  };

  initIcon(
    btn.querySelector(".collapse-icon"),
    sidebar.classList.contains("collapsed"),
  );

  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    const collapsed = sidebar.classList.toggle("collapsed");
    initIcon(btn.querySelector(".collapse-icon"), collapsed);
    btn.setAttribute("aria-pressed", collapsed ? "true" : "false");
  });
}

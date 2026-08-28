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
 * Wire up a sidebar's collapse button by id (idempotent per button). The
 * chevron direction and collapsed-rail layout are handled entirely by CSS
 * off the "collapsed" class — this just toggles it.
 */
export function initSidebarToggle(buttonId) {
  const btn = document.getElementById(buttonId);
  if (!btn || btn.__osSidebarToggleAttached) return;
  btn.__osSidebarToggleAttached = true;

  const sidebar = btn.closest(".slide-right-sidebar");
  if (!sidebar) return;

  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    const collapsed = sidebar.classList.toggle("collapsed");
    btn.setAttribute("aria-pressed", collapsed ? "true" : "false");
  });
}

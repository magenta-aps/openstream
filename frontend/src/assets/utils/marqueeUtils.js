// SPDX-FileCopyrightText: 2026 Magenta ApS <https: //magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only

/** Speed converter from ui range */
const speeds = {
  1: 20,
  2: 40,
  3: 60,
  4: 80,
  5: 100,
  6: 120,
  7: 140,
  8: 160,
  9: 180,
  10: 200,
};

/**
 * @description
 * Wraps a container element in a marquee structure and starts a scrolling animation if the
 * content is taller than the available space. The original container is removed from the DOM
 * and replaced by the marquee wrapper in the same position.
 *
 * @param {HTMLElement} container - The element to wrap. Its children become the marquee content.
 * @param {HTMLElement | null} emptyElement - An optional spacer element inserted between loop iterations. Pass `null` to omit.
 * @param {Object} options
 * @param {"up" | "down"} options.direction - The scroll direction.
 * @param {number} options.speed - Scroll speed in the range 1–10. Values outside this range default to 5.
 * @returns {{ update: function(): void, destroy: function(): void }}
 *   - `update`: Recalculates scroll distance and switches between animated and static mode. Call on resize.
 *   - `destroy`: Removes the marquee wrapper and restores the original container to the DOM. Call before re-rendering.
 */
export function asMarquee(container, emptyElement = null, options) {
  const { direction, speed: speedPrimitive } = options;
  const animateClass = direction === "up" ? "animate-up" : "animate-down";
  const speed = speeds[speedPrimitive] ?? speeds[5];

  // retain original state for switching between seamless and normal
  const originalContainerState = /** @type {HTMLElement} */ (
    container.cloneNode(true)
  );
  // Measure content height while the container is still in the DOM
  const contentHeight = container.scrollHeight;

  const marqueeEl = document.createElement("div");
  marqueeEl.classList.add("marquee");

  // handle placement of marquee and removal of old node
  container.before(marqueeEl);
  container.remove();

  // Measure emptyElement height while in the DOM so CSS is applied
  // When not applied to totalContentHeight it creates a weird jump upon animation reset
  let emptyElementHeight;
  if (emptyElement) {
    marqueeEl.appendChild(emptyElement);
    emptyElementHeight = emptyElement.offsetHeight;
    marqueeEl.removeChild(emptyElement);
  } else {
    // No empty element provided
    emptyElementHeight = 0;
  }

  // Total content height includes the gap element shown between loop iterations
  const totalContentHeight = contentHeight + emptyElementHeight;

  const trackEl = document.createElement("div");
  trackEl.classList.add("track");

  marqueeEl.appendChild(trackEl);

  const update = () => {
    trackEl.innerHTML = "";

    const marqueeHeight = marqueeEl.clientHeight;
    const scrollDistance = Math.max(totalContentHeight, marqueeHeight);

    const scollSpeed = (scrollDistance / speed) * 1000;
    trackEl.style.setProperty("--scroll-distance", `-${scrollDistance}px`);
    trackEl.style.setProperty("--scroll-speed", `${scollSpeed}ms`);

    if (totalContentHeight > marqueeHeight) {
      // marquee animation is active

      const infiniteMarquee = createInfiniteMarquee(
        originalContainerState,
        emptyElement,
      );

      trackEl.classList.add(animateClass);
      trackEl.appendChild(infiniteMarquee);
    } else {
      // marquee animation is not active

      trackEl.classList.remove(animateClass);
      trackEl.appendChild(originalContainerState);
    }
  };

  // initial update to discover which state the marquee should be in
  update();

  const destroy = () => {
    marqueeEl.before(container);
    marqueeEl.remove();
  };

  return { update, destroy };
}

/**
 * @description Attaches a sticky header to a marquee element.
 * @param {HTMLElement} marqueeEl - The marquee wrapper element to attach the sticky header to.
 * @param {Object} [options={}]
 * @param {string} [options.trackSelector=".track"] - CSS selector for the scrolling track element inside `marqueeEl`.
 * @param {string} options.sourceHeaderSelector - CSS selector for the header elements inside the track to observe.
 * @param {function(): HTMLElement} options.createStickyElement - Factory function that creates and returns the sticky header DOM element.
 * @returns {function(): void} A teardown function that cancels the animation loop and disconnects the mutation observer. Call it when the marquee is destroyed.
 */
export function setupStickyHeader(marqueeEl, options = {}) {
  if (!marqueeEl || typeof options !== "object") return;

  const {
    trackSelector = ".track",
    sourceHeaderSelector,
    createStickyElement,
  } = options;

  const trackEl = marqueeEl.querySelector(trackSelector);
  if (
    !trackEl ||
    !sourceHeaderSelector ||
    typeof createStickyElement !== "function"
  ) {
    return;
  }

  const stickyHeader = createStickyElement();
  stickyHeader.style.display = "none";
  marqueeEl.appendChild(stickyHeader);

  let currentText = null;
  let headerElements = [...trackEl.querySelectorAll(sourceHeaderSelector)];
  let rafId; // requestAnimationFrame id

  // Creates observer to watch for when trackEl is rebuilt — Refresh headerElements to avoid causing the sticky header to get stuck
  const observer = new MutationObserver(() => {
    headerElements = [...trackEl.querySelectorAll(sourceHeaderSelector)];
  });
  observer.observe(trackEl, { childList: true });

  const tick = () => {
    const marqueeTop = marqueeEl.getBoundingClientRect().top;
    const stickyHeight = stickyHeader.offsetHeight;

    let currentIndex = -1;
    for (let i = 0; i < headerElements.length; i += 1) {
      if (headerElements[i].getBoundingClientRect().top <= marqueeTop) {
        currentIndex = i;
      }
    }

    const currentEl = currentIndex >= 0 ? headerElements[currentIndex] : null;
    const nextEl =
      currentIndex + 1 < headerElements.length
        ? headerElements[currentIndex + 1]
        : null;
    if (currentEl) {
      const newText = currentEl.textContent;
      if (newText !== currentText) {
        currentText = newText;
        stickyHeader.textContent = newText;
        stickyHeader.style.display = "";
      }

      if (nextEl) {
        const distanceFromTop = nextEl.getBoundingClientRect().top - marqueeTop;
        if (distanceFromTop < stickyHeight) {
          stickyHeader.style.transform = `translateY(${distanceFromTop - stickyHeight}px)`;
        } else {
          stickyHeader.style.transform = "";
        }
      } else {
        stickyHeader.style.transform = "";
      }
    } else {
      stickyHeader.style.display = "none";
      stickyHeader.style.transform = "";
      currentText = null;
    }

    rafId = requestAnimationFrame(tick);
  };

  rafId = requestAnimationFrame(tick);

  return () => {
    cancelAnimationFrame(rafId);
    observer.disconnect();
  };
}

/**
 * @description
 * When the marquee is active, the animation is playing, then this helper function makes it appear seamless.
 * By duplicating the contents of the original container it will create the effect of a inifinite scrolling animation
 * @param {HTMLElement} originalState - original state of the container to create duplicates from
 * @param {HTMLElement} emptyElement - an empty element to create some space between iterations of the animation
 */
function createInfiniteMarquee(originalState, emptyElement = null) {
  const clone = originalState.cloneNode(true);
  if (emptyElement) {
    clone.appendChild(emptyElement);
  }

  [...clone.childNodes]
    .map((element) => element.cloneNode(true))
    .forEach((element) => {
      clone.appendChild(element);
    });

  return clone;
}

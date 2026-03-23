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
 * Takes a given container and wraps it in a marquee structure
 * @param {HTMLElement} container - container to wrap in marquee, retaining it's children
 * @param {HTMLElement} emptyElement - an empty element to create some distance between each iteration of the animation
 * @param {Object} options - options for how the marquee should behave
 * @param {"up" | "down"} options.direction - how fast the marquee should go
 * @param {number} options.speed - how fast the marquee should go from range 1-10, if outside range defaults to 5
 */
export function asMarquee(container, emptyElement, options) {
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
  marqueeEl.appendChild(emptyElement);
  const emptyElementHeight = emptyElement.offsetHeight;
  marqueeEl.removeChild(emptyElement);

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
        scrollDistance,
        totalContentHeight,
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

  return { update };
}

/**
 * @description
 * When the marquee is active, the animation is playing, then this helper function makes it appear seamless.
 * By duplicating the contents of the original container it will create the effect of a inifinite scrolling animation
 * @param {HTMLElement} originalState - original state of the container to create duplicates from
 * @param {HTMLElement} emptyElement - an empty element to create some space between iterations of the animation
 * @param {number} scrollDistance
 * @param {number} firstSectionHeight
 */
function createInfiniteMarquee(
  originalState,
  emptyElement,
  scrollDistance,
  firstSectionHeight,
) {
  const clone = originalState.cloneNode(true);
  clone.appendChild(emptyElement);

  [...clone.childNodes]
    .map((element) => element.cloneNode(true))
    .forEach((element) => {
      clone.appendChild(element);
    });

  return clone;
}

import "./style.scss";
import { formatClockTime } from "../../utils/utils";
import { decodeParams } from "../shared/paramSpec.js";
import { clockSpec } from "../shared/paramSpecs.js";
import { applyTextColor } from "../shared/slideTheme.js";

const config = decodeParams(clockSpec);

applyTextColor(config.color);

document.addEventListener("DOMContentLoaded", function () {
  const clockElement = document.getElementById("clock");

  function updateClock() {
    if (!clockElement) return;
    clockElement.textContent = formatClockTime();
  }

  function fitClock() {
    if (!clockElement) return;

    // Reset to base size to get a stable measurement
    clockElement.style.fontSize = "25px";

    const clockWidth = clockElement.offsetWidth;
    const clockHeight = clockElement.offsetHeight;
    const containerWidth = document.documentElement.clientWidth;
    const containerHeight = document.documentElement.clientHeight;

    const padding = 16;
    const scale = Math.min(
      (containerWidth - padding * 2) / clockWidth,
      (containerHeight - padding * 2) / clockHeight,
    );
    clockElement.style.fontSize = `${25 * scale}px`;
  }

  // Start the clock
  updateClock(); // Initial call to display clock immediately
  fitClock();
  setInterval(updateClock, 1000);
  window.addEventListener("resize", fitClock);
});

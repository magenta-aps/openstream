import { store } from "../core/slideStore.js";
import { renderHooks } from "../core/renderHooks.js";
import { oneTimeRange } from "../core/slideActivation.js";
import { gettext } from "../../../../utils/locales.js";
import * as bootstrap from "bootstrap";

const activationModalElement = document.getElementById("slideActivationModal");

// Only initialize if the modal element exists
if (!activationModalElement) {
  console.warn("Slide activation modal not found - skipping initialization");
}

const activationModal = activationModalElement
  ? new bootstrap.Modal(activationModalElement)
  : null;

const enabledSwitch = document.getElementById("activationEnabledSwitch");
const dateFieldsDiv = document.getElementById("activationDateFields");
const activationDateInput = document.getElementById("activationDateInput");
const deactivationDateInput = document.getElementById("deactivationDateInput");
const activationTimeInput = document.getElementById("activationTimeInput");
const deactivationTimeInput = document.getElementById("deactivationTimeInput");
const saveButton = document.getElementById("saveActivationSettingsBtn");
const slideIndexInput = document.getElementById("activationModalSlideIndex");

// New elements for recurring activation
const oneTimeActivationRadio = document.getElementById("oneTimeActivation");
const recurringActivationRadio = document.getElementById("recurringActivation");
const oneTimeFields = document.getElementById("oneTimeFields");
const recurringFields = document.getElementById("recurringFields");
const intervalsListDiv = document.getElementById("intervalsList");
const addIntervalBtn = document.getElementById("addIntervalBtn");
const newIntervalDay = document.getElementById("newIntervalDay");
const newIntervalStartTime = document.getElementById("newIntervalStartTime");
const newIntervalEndTime = document.getElementById("newIntervalEndTime");

let intervalCounter = 0;

// Day names for display
const dayNames = [
  gettext("Sunday"),
  gettext("Monday"),
  gettext("Tuesday"),
  gettext("Wednesday"),
  gettext("Thursday"),
  gettext("Friday"),
  gettext("Saturday"),
];

// Function to create an interval element (without day name since it will be grouped)
function createIntervalElement(day, startTime, endTime) {
  intervalCounter++;
  const intervalId = `interval_${intervalCounter}`;

  const intervalDiv = document.createElement("div");
  intervalDiv.className =
    "interval-item d-flex justify-content-between align-items-center border rounded bg-white";
  intervalDiv.dataset.intervalId = intervalId;
  intervalDiv.dataset.day = day;
  intervalDiv.dataset.startTime = startTime;
  intervalDiv.dataset.endTime = endTime;

  const displayText = `${startTime} - ${endTime}`;

  intervalDiv.innerHTML = `
    <span class="interval-text">${displayText}</span>
    <button type="button" class="remove-interval" title="Remove interval">
      <span class="material-symbols-outlined" style="font-size: 14px;">close</span>
    </button>
  `;

  // Add event listener for remove button
  const removeBtn = intervalDiv.querySelector(".remove-interval");
  removeBtn.addEventListener("click", () => {
    intervalDiv.remove();
    organizeIntervalsByDay();
  });

  return intervalDiv;
}

// Function to create a day section with header and intervals
function createDaySection(day, intervals) {
  const dayName = dayNames[day];
  const sectionDiv = document.createElement("div");
  sectionDiv.className = "day-section d-flex align-items-start";
  sectionDiv.dataset.day = day;

  sectionDiv.innerHTML = `
    <div class="day-header">${dayName}</div>
    <div class="day-intervals"></div>
  `;

  // Add intervals to this day section
  const intervalsContainer = sectionDiv.querySelector(".day-intervals");
  intervals.forEach((interval) => {
    intervalsContainer.appendChild(interval);
  });

  return sectionDiv;
}

// Function to add a new interval
function addInterval(day, startTime, endTime) {
  const intervalElement = createIntervalElement(day, startTime, endTime);
  intervalsListDiv.appendChild(intervalElement);
  organizeIntervalsByDay();
}

// Function to organize intervals by day with left-aligned day headers
function organizeIntervalsByDay() {
  const intervals = Array.from(
    intervalsListDiv.querySelectorAll(".interval-item"),
  );

  if (intervals.length === 0) {
    intervalsListDiv.innerHTML = "";
    return;
  }

  // Group intervals by day
  const intervalsByDay = {};
  intervals.forEach((interval) => {
    const day = parseInt(interval.dataset.day);
    if (!intervalsByDay[day]) {
      intervalsByDay[day] = [];
    }
    intervalsByDay[day].push(interval);
  });

  // Sort intervals within each day by start time
  Object.keys(intervalsByDay).forEach((day) => {
    intervalsByDay[day].sort((a, b) => {
      return a.dataset.startTime.localeCompare(b.dataset.startTime);
    });
  });

  // Clear the container
  intervalsListDiv.innerHTML = "";

  // Add organized content with day sections
  const sortedDays = Object.keys(intervalsByDay)
    .map((d) => parseInt(d))
    .sort((a, b) => {
      // Monday=1, Sunday=0, so Sunday should come last
      const adjustedA = a === 0 ? 7 : a;
      const adjustedB = b === 0 ? 7 : b;
      return adjustedA - adjustedB;
    });

  sortedDays.forEach((day) => {
    const daySection = createDaySection(day, intervalsByDay[day]);
    intervalsListDiv.appendChild(daySection);
  });
}

// Function to clear all intervals
function clearIntervals() {
  intervalsListDiv.innerHTML = "";
  intervalCounter = 0;
}

// Function to get all intervals data
function getIntervals() {
  const intervals = [];
  const intervalElements = intervalsListDiv.querySelectorAll(".interval-item");

  intervalElements.forEach((element) => {
    intervals.push({
      day: parseInt(element.dataset.day),
      startTime: element.dataset.startTime,
      endTime: element.dataset.endTime,
    });
  });

  return intervals;
}

// Function to open the modal for a specific slide
export function openActivationModal(slideIndex) {
  // Check if modal elements exist
  if (!activationModal || !slideIndexInput) {
    console.warn("Activation modal elements not available");
    return;
  }

  const slide = store.slides[slideIndex];
  if (!slide) return;

  slideIndexInput.value = slideIndex; // Store the index

  // Set initial state from slide data
  enabledSwitch.checked = slide.activationEnabled || false;

  // Check if this slide has recurring activation data
  const hasRecurringData =
    slide.recurringActivation && slide.recurringActivation.enabled;

  if (hasRecurringData) {
    // Set to recurring mode
    recurringActivationRadio.checked = true;
    oneTimeActivationRadio.checked = false;
    oneTimeFields.style.display = "none";
    recurringFields.style.display = "block";
  } else {
    // Set to one-time mode
    oneTimeActivationRadio.checked = true;
    recurringActivationRadio.checked = false;
    oneTimeFields.style.display = "block";
    recurringFields.style.display = "none";
  }

  // Load both modes so nothing is left over from the previously opened slide
  clearIntervals();
  (slide.recurringActivation?.intervals || []).forEach((interval) => {
    addInterval(interval.day, interval.startTime, interval.endTime);
  });
  [activationDateInput.value, activationTimeInput.value = ""] = (
    slide.activationDate || ""
  ).split("T");
  [deactivationDateInput.value, deactivationTimeInput.value = ""] = (
    slide.deactivationDate || ""
  ).split("T");

  // Show/hide date fields based on switch
  dateFieldsDiv.style.display = enabledSwitch.checked ? "block" : "none";

  activationModal.show();
}

// Add this init function if you create it as a separate module
export function initActivationModal() {
  // Only initialize if all required elements exist
  if (!activationModalElement || !enabledSwitch || !saveButton) {
    console.warn(
      "Activation modal elements not found - skipping event listener setup",
    );
    return;
  }

  // Event listener for the toggle switch
  enabledSwitch.addEventListener("change", () => {
    if (dateFieldsDiv) {
      dateFieldsDiv.style.display = enabledSwitch.checked ? "block" : "none";
    }
  });

  // Event listeners for activation type radio buttons
  if (oneTimeActivationRadio) {
    oneTimeActivationRadio.addEventListener("change", () => {
      if (oneTimeActivationRadio.checked && oneTimeFields && recurringFields) {
        oneTimeFields.style.display = "block";
        recurringFields.style.display = "none";
      }
    });
  }

  if (recurringActivationRadio) {
    recurringActivationRadio.addEventListener("change", () => {
      if (
        recurringActivationRadio.checked &&
        oneTimeFields &&
        recurringFields
      ) {
        oneTimeFields.style.display = "none";
        recurringFields.style.display = "block";
      }
    });
  }

  // Event listener for add interval button
  if (addIntervalBtn) {
    addIntervalBtn.addEventListener("click", () => {
      if (!newIntervalDay || !newIntervalStartTime || !newIntervalEndTime)
        return;

      const day = parseInt(newIntervalDay.value);
      const startTime = newIntervalStartTime.value;
      const endTime = newIntervalEndTime.value;

      // Validate inputs
      if (!startTime || !endTime) {
        alert(gettext("Please select both start and end times."));
        return;
      }

      if (startTime >= endTime) {
        alert(gettext("End time must be after start time."));
        return;
      }

      // Add the interval
      addInterval(day, startTime, endTime);

      // Clear inputs
      newIntervalStartTime.value = "";
      newIntervalEndTime.value = "";
    });
  }

  // Event listener for the save button
  saveButton.addEventListener("click", () => {
    if (!slideIndexInput) return;

    const slideIndex = parseInt(slideIndexInput.value, 10);
    if (isNaN(slideIndex) || !store.slides[slideIndex]) return;

    const slide = store.slides[slideIndex];

    // --- Optional: Add to Undo Stack ---
    // pushCurrentSlideState(); // Uncomment if you have initUndoRedo and want this action undoable
    // ---------------------------------

    if (recurringActivationRadio && recurringActivationRadio.checked) {
      // Handle recurring activation
      const intervals = getIntervals();

      // Validate that at least one interval is defined
      if (enabledSwitch.checked && intervals.length === 0) {
        alert(gettext("Please add at least one weekly interval."));
        return;
      }

      slide.recurringActivation = {
        enabled: true,
        intervals: intervals,
      };

      // Clear one-time activation data
      slide.activationDate = null;
      slide.deactivationDate = null;
    } else {
      // Handle one-time activation; stored as "YYYY-MM-DD" or "YYYY-MM-DDTHH:MM"

      // Validate that at least an activation date or deactivation date is provided
      if (
        enabledSwitch.checked &&
        !activationDateInput.value &&
        !deactivationDateInput.value
      ) {
        alert(gettext("Please select an activation or deactivation date."));
        return;
      }

      // Validate that if a time is provided, a date must also be provided
      if (
        enabledSwitch.checked &&
        ((activationTimeInput.value && !activationDateInput.value) ||
          (deactivationTimeInput.value && !deactivationDateInput.value))
      ) {
        alert(gettext("Please select a date for each time."));
        return;
      }
      const withTime = (date, time) =>
        date ? (time ? `${date}T${time}` : date) : null;
      const activationDate = withTime(
        activationDateInput.value,
        activationTimeInput.value,
      );
      const deactivationDate = withTime(
        deactivationDateInput.value,
        deactivationTimeInput.value,
      );
      const { start, end } = oneTimeRange({ activationDate, deactivationDate });
      if (enabledSwitch.checked && start && end && start > end) {
        alert(gettext("Deactivation must be after activation."));
        return;
      }
      slide.activationDate = activationDate;
      slide.deactivationDate = deactivationDate;

      // Clear recurring activation data
      slide.recurringActivation = {
        enabled: false,
        intervals: [],
      };
    }

    slide.activationEnabled = enabledSwitch.checked;
    renderHooks.updateSlideSelector(); // Refresh the slide list UI
    if (activationModal) {
      activationModal.hide();
    }
  });
}

import "./style.scss";
import { BASE_URL } from "../../utils/constants";
import { escapeHTML, formatClockTime } from "../../utils/utils";
import { buildSlideTypeAuthHeaders } from "../shared/slideTypeCommon.js";
import { decodeParams } from "../shared/paramSpec.js";
import { newsfeedWithImageSpec } from "../shared/paramSpecs.js";
import { applyTheme } from "../shared/slideTheme.js";
import { renderSlideMessage } from "../shared/slideMessage.js";

const config = decodeParams(newsfeedWithImageSpec);

applyTheme(config);

// Authentication setup
const headers = buildSlideTypeAuthHeaders();

document.addEventListener("DOMContentLoaded", () => {
  // --- DOM Elements ---
  const clockElement = document.getElementById("clock");
  const weatherElement = document.getElementById("weather");
  const carouselElement = document.getElementById("carouselExample");

  // Set carousel interval
  carouselElement.setAttribute("data-bs-interval", config.storyDuration * 1000);

  // ----- Weather API (Open Meteo for Copenhagen) -----
  if (config.includeWeather) {
    const weatherApiUrl =
      "https://api.open-meteo.com/v1/forecast?latitude=55.6759&longitude=12.5655&current=temperature_2m,precipitation,cloud_cover,relative_humidity_2m&models=dmi_seamless";

    // Helper functions to transform numeric values into descriptive text
    function getPrecipitationText(precip) {
      if (precip < 0.1) return "Ingen regn";
      if (precip < 1) return "Let regn";
      if (precip < 5) return "Regn";
      if (precip < 10) return "Kraftig regn";
      return "Meget kraftig regn";
    }

    function getCloudCoverText(cloudCover) {
      if (cloudCover < 10) return "Klar himmel";
      if (cloudCover < 50) return "Let skyet";
      if (cloudCover < 80) return "Skyet";
      return "Overskyet";
    }

    fetch(weatherApiUrl)
      .then((response) => response.json())
      .then((data) => {
        const current = data.current;
        const temperature = current.temperature_2m;
        const precipitation = current.precipitation;
        const cloudCover = current.cloud_cover;

        const precipitationText = getPrecipitationText(precipitation);
        const cloudCoverText = getCloudCoverText(cloudCover);

        weatherElement.style.display = "block";
        weatherElement.innerHTML = `${temperature}&deg;C | ${precipitationText} | ${cloudCoverText}`;
      })
      .catch((error) => {
        console.error("Error fetching weather data:", error);
        weatherElement.textContent = "Error loading weather.";
        weatherElement.style.display = "block";
      });
  }

  // -------- FETCH AND POPULATE NEWS FROM MULTIPLE FEEDS --------
  const rssProxyAndParser = `${BASE_URL}/api/rss/rss-to-json/`;

  fetch(rssProxyAndParser, {
    method: "GET",
    headers: headers,
  })
    .then((response) => response.json())
    .then((data) => {
      if (data.error) {
        console.error("Error loading feed:", data.error);
        return;
      }

      let slides = "";
      const combinedItems = data.news.flatMap((newsCategory) =>
        newsCategory.items.map((item) => ({
          category: newsCategory.name,
          title: item.title,
          description: item.summary || "",
          link: item.link,
          image: item.image || "",
        })),
      );

      combinedItems.forEach((newsItem, index) => {
        slides += buildStoryMarkup(newsItem, index === 0);
      });

      document.getElementById("carousel-inner").innerHTML = slides;
    })
    .catch((error) => {
      console.error("Error in fetching data:", error);
      const item = document.createElement("div");
      item.className = "carousel-item active";
      renderSlideMessage(item, {
        kind: "error",
        title: "Error Loading News",
        text: "Unable to fetch news content. Please check your connection.",
      });
      document.getElementById("carousel-inner").replaceChildren(item);
    });

  // -------- UPDATE CLOCK --------
  if (config.includeClock) {
    function updateClock() {
      clockElement.textContent = formatClockTime();
    }
    clockElement.style.display = "block";
    updateClock();
    setInterval(updateClock, 1000);
  }
});

/**
 * One story's carousel item. A story with no image gets the full width instead
 * of leaving half the slide empty.
 */
function buildStoryMarkup(newsItem, isActive) {
  const wrapperModifier = newsItem.image ? "" : " content-wrapper--text-only";
  const imageMarkup = newsItem.image
    ? `<div class="image-container">
         <img src="${escapeHTML(newsItem.image)}" alt="News Image">
       </div>`
    : "";

  return `
    <div class="carousel-item${isActive ? " active" : ""}">
      <div class="content-wrapper${wrapperModifier}">
        <div class="text-content">
          <span class="category-badge">${escapeHTML(newsItem.category)}</span>
          <h4 class="news-title">${escapeHTML(newsItem.title)}</h4>
          <p class="news-description">${escapeHTML(newsItem.description)}</p>
        </div>
        ${imageMarkup}
      </div>
    </div>
  `;
}

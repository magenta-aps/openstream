import { escapeHTML } from "../../utils/utils";
import { isEditorPreview } from "../shared/slideTypeCommon.js";
import { decodeParams } from "../shared/paramSpec.js";
import { dreambrokerSpec } from "../shared/paramSpecs.js";

const config = decodeParams(dreambrokerSpec);

document.addEventListener("DOMContentLoaded", function () {
  const videoElement = document.getElementById("fullscreen-video");

  if (!videoElement) {
    console.error("Video element not found");
    return;
  }

  const videoLink = config.video_url;

  if (!videoLink) {
    console.error("No video URL provided");
    videoElement.outerHTML = `
      <div style="display: flex; align-items: center; justify-content: center; height: 100vh; color: white; text-align: center; padding: 20px;">
        <div>
          <h3>No Video URL</h3>
          <p>Please configure a valid Dreambroker video URL.</p>
        </div>
      </div>
    `;
    return;
  }

  // Set video source
  videoElement.src = videoLink;

  // Always silent while being edited, whatever the slide is configured to do.
  videoElement.muted = isEditorPreview() ? true : config.muted;

  // Make the video visible and start playback
  videoElement.style.display = "block";

  // Start playback with error handling
  videoElement.play().catch((error) => {
    console.error("Error playing video:", error);
    videoElement.outerHTML = `
      <div style="display: flex; align-items: center; justify-content: center; height: 100vh; color: white; text-align: center; padding: 20px;">
        <div>
          <h3>Video Playback Error</h3>
          <p>Unable to play the video. Please check the URL and try again.</p>
          <small>URL: ${escapeHTML(videoLink)}</small>
        </div>
      </div>
    `;
  });

  // Handle video errors
  videoElement.addEventListener("error", function (e) {
    console.error("Video error:", e);
    videoElement.outerHTML = `
      <div style="display: flex; align-items: center; justify-content: center; height: 100vh; color: white; text-align: center; padding: 20px;">
        <div>
          <h3>Video Loading Error</h3>
          <p>The video could not be loaded. Please check the URL format.</p>
          <small>URL: ${videoLink}</small>
        </div>
      </div>
    `;
  });
});

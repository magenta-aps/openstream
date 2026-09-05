import "./style.scss";
import { isEditorPreview } from "../shared/slideTypeCommon.js";
import { decodeParams } from "../shared/paramSpec.js";
import { dreambrokerSpec } from "../shared/paramSpecs.js";
import { renderSlideMessage } from "../shared/slideMessage.js";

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
    showVideoMessage(
      "No Video URL",
      "Please configure a valid Dreambroker video URL.",
    );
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
    showVideoMessage(
      "Video Playback Error",
      "Unable to play the video. Please check the URL and try again.",
    );
  });

  // Handle video errors
  videoElement.addEventListener("error", function (e) {
    console.error("Video error:", e);
    showVideoMessage(
      "Video Loading Error",
      "The video could not be loaded. Please check the URL format.",
    );
  });
});

/**
 * Replace the video with a message. The URL is deliberately not shown: it is
 * the one piece of a failed slide a passer-by cannot act on, and these slides
 * run on public displays.
 */
function showVideoMessage(title, text) {
  renderSlideMessage(document.body, { kind: "error", title, text });
}

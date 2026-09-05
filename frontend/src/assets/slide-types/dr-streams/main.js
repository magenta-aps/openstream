import { isEditorPreview } from "../shared/slideTypeCommon.js";
import { decodeParams } from "../shared/paramSpec.js";
import { drStreamsSpec } from "../shared/paramSpecs.js";

const config = decodeParams(drStreamsSpec);

document.addEventListener("DOMContentLoaded", function () {
  const video = document.getElementById("video");

  if (!video) {
    console.error("Video element not found");
    return;
  }

  const channelUrl = config.channel_url;

  // Always silent while being edited, whatever the slide is configured to do.
  video.muted = isEditorPreview() ? true : config.mute;

  // Initialize HLS streaming
  if (window.Hls && window.Hls.isSupported()) {
    const hls = new window.Hls();
    hls.loadSource(channelUrl);
    hls.attachMedia(video);
    hls.on(window.Hls.Events.MANIFEST_PARSED, () => {
      video.play().catch((error) => {
        console.error("Error playing video:", error);
      });
    });

    // Handle HLS errors
    hls.on(window.Hls.Events.ERROR, (event, data) => {
      console.error("HLS Error:", data);
      if (data.fatal) {
        switch (data.type) {
          case window.Hls.ErrorTypes.NETWORK_ERROR:
            console.error("Fatal network error encountered, trying to recover");
            hls.startLoad();
            break;
          case window.Hls.ErrorTypes.MEDIA_ERROR:
            console.error("Fatal media error encountered, trying to recover");
            hls.recoverMediaError();
            break;
          default:
            console.error("Fatal error, cannot recover");
            hls.destroy();
            break;
        }
      }
    });
  } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
    // Fallback for Safari/iOS
    video.src = channelUrl;
    video.addEventListener("loadedmetadata", () => {
      video.play().catch((error) => {
        console.error("Error playing video:", error);
      });
    });
  } else {
    // Browser doesn't support HLS
    console.error("HLS is not supported by this browser");
    video.outerHTML = `
      <div style="display: flex; align-items: center; justify-content: center; height: 100%; color: white; text-align: center; padding: 20px;">
        <div>
          <h3>Video Streaming Not Supported</h3>
          <p>Your browser does not support HLS video streaming.</p>
          <p>Please use a modern browser like Chrome, Firefox, or Safari.</p>
        </div>
      </div>
    `;
  }
});

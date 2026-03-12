const toggleProduction = document.getElementById("toggle-production");
const toggleLocalhost = document.getElementById("toggle-localhost");
const localhostWarning = document.getElementById("localhost-warning");

// Production ruleset is always on — show it as a locked checked state.
toggleProduction.checked = true;

async function syncLocalhostUi(enabled) {
  toggleLocalhost.checked = enabled;
  localhostWarning.classList.toggle("visible", enabled);
}

// Read current ruleset state from Chrome on popup open.
chrome.declarativeNetRequest.getEnabledRulesets(async (enabledIds) => {
  await syncLocalhostUi(enabledIds.includes("ruleset_localhost"));
});

toggleLocalhost.addEventListener("change", async () => {
  const enable = toggleLocalhost.checked;

  await chrome.declarativeNetRequest.updateEnabledRulesets({
    enableRulesetIds:  enable ? ["ruleset_localhost"] : [],
    disableRulesetIds: enable ? [] : ["ruleset_localhost"],
  });

  syncLocalhostUi(enable);
});

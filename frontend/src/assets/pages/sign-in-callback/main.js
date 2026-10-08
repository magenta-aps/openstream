import { createUrl, setAccessTokenCookie } from "../../utils/utils";

const queryParams = new URLSearchParams(window.location.search);
const username = queryParams.get("username");
const access_token = queryParams.get("access");
const refresh_token = queryParams.get("refresh");

// Assigning window.location does not stop the script, and there is no top-level
// return in a module — so the success path is an else rather than a fallthrough.
// Without it a callback arriving without credentials went on to store the string
// "null" as the access token, which reads as present everywhere afterwards.
if (!username || !access_token || !refresh_token) {
  const redirectUrl = new URL(
    `${window.location.origin}/${window.ORG_NAME}`,
    window.location.origin,
  );

  window.location.href = redirectUrl.toString();
} else {
  localStorage.setItem("accessToken", access_token);
  localStorage.setItem("refreshToken", refresh_token);
  localStorage.setItem("username", username);
  // The express server renders the username and the branch/suborg names, and a
  // cookie is the only part of the request it can read them from.
  setAccessTokenCookie(access_token);

  window.location.href = createUrl("select-organisation");
}

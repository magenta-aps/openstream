// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only

import { BACKEND_HOST, FRONTEND_HOST } from "../../utils/constants";
import { getCookie, setCookie } from "../../utils/utils";


// Page logic
// -----------------------------------------------------------------
const cookie_current_access_user = getCookie("access_token")
if (cookie_current_access_user) {
    // Send the client back if they already have a valid access token
    window.location.href = "/?err=" + encodeURI("Access token already exists");
} else {
    const queryParams = new URLSearchParams(window.location.search)
    const authCode = queryParams.get("code")

    // Fetch user information from auth-code
    const params = new URLSearchParams({
        "code": authCode,
        "redirect_uri": FRONTEND_HOST + "/sso-callback",
    })

    const url = new URL(BACKEND_HOST + "/auth/sso/code/?" + params.toString(), window.location.origin);
    const resp = await fetch(url)

    // Handle SSO code response
    if (resp.status !== 200) {
        const resp_data = await resp.json()
        let errMsg = "Internal server error"
        if (typeof resp_data === "object" && "error_description" in resp_data) {
            errMsg = resp_data.error_description
        }

        window.location.href = "/sign-in?err=" + encodeURI(errMsg)
    } else {
        const resp_data = await resp.json()

        // Get user information
        const url_user = new URL(BACKEND_HOST + "/auth/whoami/", window.location.origin);
        const resp_auth_user = await fetch(url_user, {
            headers: {
                "Authorization": `Bearer ${resp_data.access_token}`
            }
        })

        // Handle user fetch response
        if (resp_auth_user.status !== 200) {
            const resp_data = await resp.json()
            let errMsg = "Internal server error"
            if (typeof resp_data === "object" && "error_description" in resp_data) {
                errMsg = resp_data.error_description
            }

            window.location.href = "/sign-in?err=" + encodeURI(errMsg)
        } else {
            const auth_user = await resp_auth_user.json()
            setCookie("access_token", resp_data.access_token, { ttl: resp_data.expires_in })
            setCookie("refresh_token", resp_data.refresh_token, { ttl: resp_data.refresh_expires_in })
            // OBS: We use access_token's expiration for authenticated user cookie
            setCookie("auth_user", JSON.stringify(auth_user), { ttl: resp_data.expires_in })

            // Finally, redirect to "success"-page
            window.location.href = "/"
        }
    }
}


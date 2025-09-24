// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only

import { authGetAccessToken } from "../../utils/utils";

const auth_access_token = await authGetAccessToken()
if (auth_access_token) {
    window.location.href = "/select-organisation";
} else {
    window.location.href = "/sign-in";
}
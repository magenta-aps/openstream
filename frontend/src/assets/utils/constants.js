// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only

const ctx = window.OPENSTREAM_CONTEXT;

if (!ctx?.baseUrl) throw new Error("OPENSTREAM_CONTEXT.baseUrl is not set");
if (!ctx?.pollingUrl)
  throw new Error("OPENSTREAM_CONTEXT.pollingUrl is not set");

export const BASE_URL = ctx.baseUrl;
export const POLLING_URL = ctx.pollingUrl;

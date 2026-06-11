// SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
// SPDX-License-Identifier: AGPL-3.0-only

// All HTTP calls from the sidecar to Django live here.
//   - authorizeConnection: per-WebSocket-join check, with the END USER's JWT.
//   - loadFromDjango / persistToDjango: service-to-service seed & write-back,
//     authenticated with the shared COLLAB_SERVER_API_KEY (X-COLLAB-KEY).

const DJANGO_BASE_URL = (
  process.env.DJANGO_BASE_URL || "http://openstream:8000"
).replace(/\/$/, "");
const COLLAB_SERVER_API_KEY = process.env.COLLAB_SERVER_API_KEY || "";

export function hasServiceKey() {
  return Boolean(COLLAB_SERVER_API_KEY);
}

// Ask Django whether this user may edit this slideshow in this branch.
// Returns the user payload on success, or null on any denial/error.
export async function authorizeConnection({ token, slideshowId, branchId }) {
  if (!token || !branchId) return null;
  const url =
    `${DJANGO_BASE_URL}/api/collab/authorize/` +
    `?slideshow_id=${encodeURIComponent(slideshowId)}` +
    `&branch_id=${encodeURIComponent(branchId)}`;
  try {
    const resp = await fetch(url, {
      method: "GET",
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!resp.ok) {
      console.info(
        `[collab] authorize denied (status ${resp.status}) slideshow=${slideshowId} branch=${branchId}`,
      );
      return null;
    }
    const data = await resp.json();
    return data.authorized ? data.user || {} : null;
  } catch (err) {
    console.error("[collab] authorize request failed:", err.message);
    return null;
  }
}

// Fetch a slideshow's content to seed a fresh Y.Doc. Returns the JSON payload
// ({ slides, preview_width, preview_height, name, mode }) or null on failure.
export async function loadFromDjango(slideshowId) {
  const url = `${DJANGO_BASE_URL}/api/collab/load/${slideshowId}/`;
  try {
    const resp = await fetch(url, {
      headers: { "X-COLLAB-KEY": COLLAB_SERVER_API_KEY },
    });
    if (!resp.ok) {
      console.error(`[collab] load failed for ${slideshowId}: ${resp.status}`);
      return null;
    }
    return await resp.json();
  } catch (err) {
    console.error(`[collab] load request failed for ${slideshowId}:`, err.message);
    return null;
  }
}

// Write a slideshow's content back to Django. Throws on failure so the caller
// can keep the document dirty and retry.
export async function persistToDjango(slideshowId, payload) {
  const url = `${DJANGO_BASE_URL}/api/collab/persist/${slideshowId}/`;
  const resp = await fetch(url, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      "X-COLLAB-KEY": COLLAB_SERVER_API_KEY,
    },
    body: JSON.stringify(payload),
  });
  if (!resp.ok) {
    const txt = await resp.text().catch(() => "");
    throw new Error(`persist ${slideshowId} failed: ${resp.status} ${txt}`);
  }
  return resp.json();
}

// --- slide templates (org / global / suborg) ---

async function authorizeTemplate({ token, scope, templateId }) {
  if (!token || !scope || !templateId) return null;
  const url =
    `${DJANGO_BASE_URL}/api/collab/authorize-template/` +
    `?scope=${encodeURIComponent(scope)}` +
    `&template_id=${encodeURIComponent(templateId)}`;
  try {
    const resp = await fetch(url, {
      method: "GET",
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!resp.ok) {
      console.info(
        `[collab] authorize denied (status ${resp.status}) template=${scope}:${templateId}`,
      );
      return null;
    }
    const data = await resp.json();
    return data.authorized ? data.user || {} : null;
  } catch (err) {
    console.error("[collab] template authorize request failed:", err.message);
    return null;
  }
}

async function loadTemplate(scope, templateId) {
  const url = `${DJANGO_BASE_URL}/api/collab/load-template/${scope}/${templateId}/`;
  try {
    const resp = await fetch(url, {
      headers: { "X-COLLAB-KEY": COLLAB_SERVER_API_KEY },
    });
    if (!resp.ok) {
      console.error(
        `[collab] load failed for template ${scope}:${templateId}: ${resp.status}`,
      );
      return null;
    }
    return await resp.json();
  } catch (err) {
    console.error(
      `[collab] load request failed for template ${scope}:${templateId}:`,
      err.message,
    );
    return null;
  }
}

async function persistTemplate(scope, templateId, payload) {
  const url = `${DJANGO_BASE_URL}/api/collab/persist-template/${scope}/${templateId}/`;
  const resp = await fetch(url, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      "X-COLLAB-KEY": COLLAB_SERVER_API_KEY,
    },
    body: JSON.stringify(payload),
  });
  if (!resp.ok) {
    const txt = await resp.text().catch(() => "");
    throw new Error(
      `persist template ${scope}:${templateId} failed: ${resp.status} ${txt}`,
    );
  }
  return resp.json();
}

// --- room-type dispatchers (room = { type, id, scope? }) ---

export async function authorizeRoom(room, { token, branchId }) {
  if (room.type === "template") {
    return authorizeTemplate({ token, scope: room.scope, templateId: room.id });
  }
  return authorizeConnection({ token, slideshowId: room.id, branchId });
}

export async function loadDoc(room) {
  if (room.type === "template") return loadTemplate(room.scope, room.id);
  return loadFromDjango(room.id);
}

// materialized = { slides, preview_width, preview_height, name }
// `name` / `aspect_ratio` are deliberately NOT sent: they are REST-owned
// metadata the binding never writes into the doc, and echoing the seeded
// values back would revert renames done over REST during the session.
export async function persistDoc(room, materialized) {
  if (room.type === "template") {
    const payload = { slides: materialized.slides };
    if (materialized.preview_width != null)
      payload.preview_width = materialized.preview_width;
    if (materialized.preview_height != null)
      payload.preview_height = materialized.preview_height;
    return persistTemplate(room.scope, room.id, payload);
  }
  const payload = { slideshow_data: { slides: materialized.slides } };
  if (materialized.preview_width != null)
    payload.preview_width = materialized.preview_width;
  if (materialized.preview_height != null)
    payload.preview_height = materialized.preview_height;
  return persistToDjango(room.id, payload);
}

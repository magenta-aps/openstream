import { describe, expect, it } from "vitest";
import * as Y from "yjs";

import { observeValue } from "../../../../../../src/assets/pages/content-engine/modules/core/persistedStateObserver.js";
import {
  LOCAL_ORIGIN,
  materializeYDoc,
  reconcileSlidesArray,
} from "../../../../../../src/assets/pages/content-engine/modules/core/collab/collabYjs.js";

// A doc holding one slide with one table element, plus a second doc standing in
// for the collab server, which only learns what the editor's doc sends it.
function setupDocs() {
  const ydoc = new Y.Doc();
  const server = new Y.Doc();
  ydoc.on("update", (update) => Y.applyUpdate(server, update));

  const yslide = new Y.Map();
  ydoc.getArray("slides").push([yslide]);
  yslide.set("id", "s1");
  yslide.set("position", 0);
  const yelements = new Y.Array();
  yslide.set("elements", yelements);
  const ytable = new Y.Map();
  yelements.push([ytable]);
  ytable.set("id", "t1");
  ytable.set("type", "table");
  ytable.set("data", [
    ["Header 1", "Header 2"],
    ["a", "b"],
  ]);

  return { ydoc, server, ytable };
}

// What collabBinding's pushLocalToY does with the store.
function push(ydoc, slides) {
  ydoc.transact(() => {
    reconcileSlidesArray(ydoc, JSON.parse(JSON.stringify(slides)), {});
  }, LOCAL_ORIGIN);
}

describe("materializeYDoc", () => {
  // materializeYDoc must return a deep copy. If the editor's data shared
  // objects with the Y.Doc, an in-place edit (e.g. typing in a table cell)
  // would change the doc silently: Yjs sends no update, and the later diff
  // finds nothing to push, so the edit is never synced or saved.
  it("returns values that do not share objects with the doc", () => {
    const { ydoc, ytable } = setupDocs();
    const table = materializeYDoc(ydoc).slides[0].elements[0];

    table.data[1][0] = "changed";

    expect(ytable.get("data")[1][0]).toBe("a");
  });

  it("lets an in-place table cell edit reach the server", () => {
    const { ydoc, server } = setupDocs();
    // The editor loads the store from the doc, as on page load.
    const slides = observeValue(materializeYDoc(ydoc).slides);

    // Exactly what tableElement's updateCellData does on blur.
    slides[0].elements[0].data[1][0] = "Edited text";
    push(ydoc, slides);

    const serverTable = server.getArray("slides").toJSON()[0].elements[0];
    expect(serverTable.data[1][0]).toBe("Edited text");
  });
});

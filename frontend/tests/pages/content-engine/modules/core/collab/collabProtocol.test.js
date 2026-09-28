import { readFileSync } from "node:fs";
import { URL as NodeURL, fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import {
  collabHttpBase,
  collabWsBase,
} from "../../../../../../src/assets/pages/content-engine/modules/core/collab/collabProtocol.js";

// The frontend and the collab sidecar each hard-code COLLAB_PROTOCOL_VERSION,
// because each image must carry its own: the point of the version is that a
// tab running an old bundle keeps sending the old one. They build from
// separate Docker contexts, so a shared file can't reach both, and this test is
// what keeps the two constants from drifting apart. It reads the sidecar's
// source rather than importing it, since importing main.js starts the server.

// A path, not a URL object: under jsdom the global URL is jsdom's, which
// node:fs rejects.
const SIDECAR_MAIN = fileURLToPath(
  new NodeURL("../../../../../../../collab-server/main.js", import.meta.url),
);

function sidecarProtocolVersion() {
  const source = readFileSync(SIDECAR_MAIN, "utf8");
  const match = source.match(/^const COLLAB_PROTOCOL_VERSION = (\d+);$/m);
  if (!match) {
    throw new Error(
      `COLLAB_PROTOCOL_VERSION not found in ${SIDECAR_MAIN}; ` +
        "update this test if the declaration moved or changed shape",
    );
  }
  return Number(match[1]);
}

describe("collab protocol version", () => {
  it("matches the version the collab sidecar accepts", () => {
    const version = sidecarProtocolVersion();

    expect(collabWsBase()).toMatch(new RegExp(`/v${version}$`));
    expect(collabHttpBase()).toMatch(new RegExp(`/v${version}$`));
  });
});

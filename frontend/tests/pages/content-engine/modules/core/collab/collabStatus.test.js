import { afterEach, describe, expect, it, vi } from "vitest";
import { WebSocket, WebSocketServer } from "ws";
import { WebsocketProvider } from "y-websocket";
import * as Y from "yjs";

import {
  collabHttpBase,
  collabWsBase,
} from "../../../../../../src/assets/pages/content-engine/modules/core/collab/collabProtocol.js";

// Runs a real y-websocket provider against a server that closes every
// connection with `closeCode`, because the behaviour under test is the
// library's: its close handler emits connection-close and only then schedules
// the reconnect, which is what lets initConnectionStatus cancel it.

let server;
let provider;

afterEach(async () => {
  provider?.destroy();
  provider = null;
  await new Promise((resolve) => server?.close(resolve) ?? resolve());
  server = null;
  document.body.innerHTML = "";
});

async function connectAgainstClosingServer(closeCode) {
  server = new WebSocketServer({ port: 0 });
  await new Promise((resolve) => server.once("listening", resolve));
  let connections = 0;
  server.on("connection", (conn) => {
    connections += 1;
    conn.close(closeCode, "test");
  });

  document.body.innerHTML = '<span id="autosave-status-text"></span>';
  // Module state (the mismatch flag, the banner) must not leak between tests.
  vi.resetModules();
  const { initConnectionStatus } = await import(
    "../../../../../../src/assets/pages/content-engine/modules/core/collab/collabStatus.js"
  );

  provider = new WebsocketProvider(
    `ws://127.0.0.1:${server.address().port}/v2`,
    "slideshow:1",
    new Y.Doc(),
    { WebSocketPolyfill: WebSocket, disableBc: true },
  );
  initConnectionStatus(provider);

  // Long enough for y-websocket's first few reconnects (100ms, 200ms, ...).
  await new Promise((resolve) => setTimeout(resolve, 700));
  return { connections };
}

describe("collab protocol mismatch", () => {
  it("stops reconnecting and asks for a reload", async () => {
    const result = await connectAgainstClosingServer(4426);

    expect(result.connections).toBe(1);
    expect(provider.shouldConnect).toBe(false);
    expect(
      document.getElementById("collab-connection-banner").textContent,
    ).toContain("Reload the page");
    expect(document.getElementById("autosave-status-text").textContent).toBe(
      "Reload required",
    );
  });

  it("keeps reconnecting after any other close", async () => {
    const result = await connectAgainstClosingServer(1000);

    expect(result.connections).toBeGreaterThan(1);
    expect(provider.shouldConnect).toBe(true);
  });
});

describe("collab connect on a protocol mismatch", () => {
  it("rejects at once with the reload message", async () => {
    server = new WebSocketServer({ port: 0 });
    await new Promise((resolve) => server.once("listening", resolve));
    server.on("connection", (conn) => conn.close(4426, "protocol-mismatch"));
    const url = `ws://127.0.0.1:${server.address().port}/v2`;

    vi.resetModules();
    // connectRoom builds its provider with the global WebSocket; use the same
    // ws client as the tests above rather than jsdom's.
    vi.stubGlobal("WebSocket", WebSocket);
    const protocolPath =
      "../../../../../../src/assets/pages/content-engine/modules/core/collab/collabProtocol.js";
    const actual = await vi.importActual(protocolPath);
    vi.doMock(protocolPath, () => ({ ...actual, collabWsBase: () => url }));
    // The /healthz probe connectRoom fires alongside the connect.
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve()),
    );
    const { connectCollab } = await import(
      "../../../../../../src/assets/pages/content-engine/modules/core/collab/collabClient.js"
    );

    // Well inside connectTimeoutMs (100s): the 4426 close rejects it at once.
    const started = Date.now();
    await expect(connectCollab(1)).rejects.toThrow("Reload the page");
    expect(Date.now() - started).toBeLessThan(2000);
    vi.doUnmock(protocolPath);
  });
});

describe("collab URLs", () => {
  it("carry the protocol version in the path", () => {
    expect(collabWsBase()).toBe("ws://collab.test/v2");
    expect(collabHttpBase()).toBe("http://collab.test/v2");
  });
});

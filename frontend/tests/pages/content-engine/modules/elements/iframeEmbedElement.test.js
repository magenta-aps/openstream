import { describe, expect, it } from "vitest";

import { normalizeIframeUrl } from "../../../../../src/assets/pages/content-engine/modules/elements/iframeEmbedElement.js";

// normalizeIframeUrl is the only guard on what ends up in an <iframe src> that
// renders in the editor, in previews and on every screen. The frame carries
// sandbox="allow-scripts allow-same-origin", which is only safe while this
// function refuses our own origin, so the rejections below are load-bearing.

describe("normalizeIframeUrl", () => {
  it("prefixes a bare host with https", () => {
    expect(normalizeIframeUrl("example.com")).toBe("https://example.com/");
    expect(normalizeIframeUrl("www.example.com/a?b=c")).toBe(
      "https://www.example.com/a?b=c",
    );
  });

  it("keeps a host:port intact instead of reading the port as a scheme", () => {
    // The colon in "intranet:8080" is a port, not a scheme separator — an
    // internal dashboard on a port is a normal thing to embed.
    expect(normalizeIframeUrl("intranet:8080")).toBe("https://intranet:8080/");
    expect(normalizeIframeUrl("example.com:8080")).toBe(
      "https://example.com:8080/",
    );
    expect(normalizeIframeUrl("192.168.1.50:8080")).toBe(
      "https://192.168.1.50:8080/",
    );
  });

  it("passes http and https through, trimmed", () => {
    expect(normalizeIframeUrl("  https://ok.dk/x  ")).toBe("https://ok.dk/x");
    expect(normalizeIframeUrl("HTTP://X.DK/a")).toBe("http://x.dk/a");
  });

  it("rejects every scheme that is not http(s)", () => {
    // These must not survive: the first two would execute in the page's own
    // context if they ever reached an iframe src.
    expect(normalizeIframeUrl("javascript:alert(1)")).toBeNull();
    expect(
      normalizeIframeUrl("JavaScript://example.com%0aalert(1)"),
    ).toBeNull();
    expect(normalizeIframeUrl("data:text/html,<script>x</script>")).toBeNull();
    expect(normalizeIframeUrl("file:///etc/passwd")).toBeNull();
    expect(normalizeIframeUrl("blob:https://x.dk/1")).toBeNull();
    expect(normalizeIframeUrl("vbscript:msgbox(1)")).toBeNull();
  });

  it("rejects our own origin, which the sandbox cannot contain", () => {
    const origin = window.location.origin;
    expect(normalizeIframeUrl(origin)).toBeNull();
    expect(
      normalizeIframeUrl(`${origin}/edit-content?id=1&mode=edit`),
    ).toBeNull();
  });

  it("returns null for empty and nullish input", () => {
    expect(normalizeIframeUrl("")).toBeNull();
    expect(normalizeIframeUrl("   ")).toBeNull();
    expect(normalizeIframeUrl(null)).toBeNull();
    expect(normalizeIframeUrl(undefined)).toBeNull();
  });
});

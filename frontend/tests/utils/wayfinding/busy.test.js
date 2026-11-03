import { afterEach, describe, expect, it, vi } from "vitest";
import {
  isBusy,
  requestReload,
  resetBusy,
  setBusy,
} from "../../../src/assets/utils/wayfinding/busy.js";

afterEach(() => {
  resetBusy();
  vi.useRealTimers();
});

describe("deferred reloads", () => {
  it("reloads at once when nothing is busy", () => {
    const reload = vi.fn();
    requestReload({ reload });
    expect(reload).toHaveBeenCalledOnce();
  });

  it("waits until the wayfinding view is idle", () => {
    const reload = vi.fn();
    setBusy("player", true);
    requestReload({ reload });
    expect(reload).not.toHaveBeenCalled();
    setBusy("player", false);
    expect(reload).toHaveBeenCalledOnce();
    expect(isBusy()).toBe(false);
  });

  it("waits for every busy view", () => {
    const reload = vi.fn();
    setBusy("a", true);
    setBusy("b", true);
    requestReload({ reload });
    setBusy("a", false);
    expect(reload).not.toHaveBeenCalled();
    setBusy("b", false);
    expect(reload).toHaveBeenCalledOnce();
  });

  it("gives up waiting after the maximum time", () => {
    vi.useFakeTimers();
    const reload = vi.fn();
    setBusy("player", true);
    requestReload({ reload, maxWaitMs: 1000 });
    vi.advanceTimersByTime(999);
    expect(reload).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(reload).toHaveBeenCalledOnce();
  });

  it("never delays emergencies", () => {
    const reload = vi.fn();
    setBusy("player", true);
    requestReload({ reload, urgent: true });
    expect(reload).toHaveBeenCalledOnce();
  });

  it("asks only once while waiting", () => {
    const first = vi.fn();
    const second = vi.fn();
    setBusy("player", true);
    requestReload({ reload: first });
    requestReload({ reload: second });
    setBusy("player", false);
    expect(first).toHaveBeenCalledOnce();
    expect(second).not.toHaveBeenCalled();
  });
});

describe("wayfinding player helpers", async () => {
  const { rememberActiveContent, rememberedActiveContent, wayfindingItem } =
    await import("../../../src/assets/utils/wayfinding/player.js");

  it("finds the wayfinding item in active content", () => {
    const item = { id: 3, wayfinding_system: { id: 3, name: "Mall" } };
    expect(wayfindingItem({ items: [item] })).toBe(item);
    expect(wayfindingItem({ items: [{ slideshow: {} }] })).toBe(null);
  });

  it("remembers only wayfinding content for offline starts", () => {
    rememberActiveContent(9, { items: [{ slideshow: {} }] });
    expect(rememberedActiveContent(9)).toBe(null);
    const content = { items: [{ wayfinding_system: { id: 1 } }] };
    rememberActiveContent(9, content);
    expect(rememberedActiveContent(9)).toEqual(content);
  });
});

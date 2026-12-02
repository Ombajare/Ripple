// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { recordTap, getCurrentSession } from "../src/analytics.js";

describe("Task F5 PIN — synchronous localStorage write on tap and background time counting", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("pins that recordTap() synchronously writes localStorage and background time counts toward session length", () => {
    const setItemSpy = vi.spyOn(Storage.prototype, "setItem");

    recordTap();
    // Bug 1 pinned: recordTap synchronously writes localStorage
    expect(setItemSpy).toHaveBeenCalled();

    // Bug 2 pinned: advancing time while document is hidden still marks reached_2_minutes = true
    Object.defineProperty(document, "hidden", { value: true, configurable: true });
    document.dispatchEvent(new window.Event("visibilitychange"));
    vi.advanceTimersByTime(130_000);
    expect(getCurrentSession().reached_2_minutes).toBe(true);
  });
});

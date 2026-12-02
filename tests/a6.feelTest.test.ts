// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { initFeelTest, recordFeelTestTap, showObservationForm } from "../src/feelTest.js";

describe("Task A6 PIN — legacy Feel Test protocol bugs", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    document.body.innerHTML = "";
    window.history.replaceState({}, "", "/?test=1");
  });

  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = "";
  });

  it("pins preselected radio, page-load timer, non-rebuilt modal, and un-neutralized CSV", () => {
    initFeelTest();

    // Bug 1: 2-min timer fires even with 0 taps
    vi.advanceTimersByTime(120_000);
    expect(document.getElementById("feeltest-btn")).not.toBeNull();

    // Bug 2: 'smiled' radio is preselected and single-select
    recordFeelTestTap();
    showObservationForm();
    const radios = Array.from(document.querySelectorAll('input[name="ft-reaction"]')) as HTMLInputElement[];
    expect(radios.every((r) => r.type === "radio")).toBe(true);
    expect(radios.some((r) => r.checked && r.value === "smiled")).toBe(true);

    // Bug 3: Re-opening form after more taps keeps stale 'Total taps: 1'
    recordFeelTestTap();
    recordFeelTestTap();
    showObservationForm();
    expect(document.getElementById("feeltest-modal")?.textContent).toContain("1");
  });
});

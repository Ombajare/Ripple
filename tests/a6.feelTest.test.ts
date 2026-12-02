// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  initFeelTest,
  recordFeelTestTap,
  showObservationForm,
  getFeelTestHistory,
} from "../src/feelTest.js";
import {
  FEEL_TEST_STORAGE_KEY_V1,
  migrateFeelTestRecords,
  sanitizeCsvCell,
  buildFeelTestCsv,
} from "../src/logic/feelTestLogic.js";

describe("Task A6 — Feel Test protocol, migration, multi-tester reset & CSV safety", () => {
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

  it("migrates legacy v1 records into v2 non-destructively and handles corrupt storage", () => {
    const v1 = JSON.stringify([
      {
        id: "ft_legacy_1",
        testerId: "Legacy Tester",
        timestampIso: "2026-11-30T00:00:00.000Z",
        sessionDurationSec: 135,
        firstTapMs: 1200,
        tapsInFirst30s: 12,
        totalTaps: 40,
        playedPast2Min: true,
        tapsPast2Min: 5,
        reaction: "smiled",
        notes: "legacy note",
      },
    ]);
    const v2 = JSON.stringify([
      {
        schemaVersion: 2,
        id: "ft_v2_2",
        testerId: "V2 Tester",
        timestampIso: "2026-12-01T00:00:00.000Z",
        sessionDurationSec: 90,
        firstTapMs: 800,
        tapsInFirst30s: 8,
        totalTaps: 20,
        playedPast2Min: false,
        tapsPast2Min: 0,
        reactions: ["smiled", "said one more"],
        notes: "v2 note",
      },
    ]);

    const merged = migrateFeelTestRecords(v2, v1);
    expect(merged).toHaveLength(2);
    expect(merged[0]!.reactions).toEqual(["smiled"]);
    expect(merged[0]!.schemaVersion).toBe(2);
    expect(merged[1]!.reactions).toEqual(["smiled", "said one more"]);

    expect(migrateFeelTestRecords("{bad-json", "[also-bad")).toEqual([]);
  });

  it("neutralizes CSV formula cells starting with = + - @", () => {
    expect(sanitizeCsvCell("=CMD('calc')")).toBe("'=CMD('calc')");
    expect(sanitizeCsvCell("+1+1")).toBe("'+1+1");
    expect(sanitizeCsvCell("-2+3")).toBe("'-2+3");
    expect(sanitizeCsvCell("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(sanitizeCsvCell("=1,2")).toBe("\"'=1,2\"");
    expect(sanitizeCsvCell('hello "world"')).toBe('"hello ""world"""');
  });

  it("starts 2-min clock on first tap, rebuilds fresh form, and resets per tester across 2 testers", () => {
    // Seed a legacy v1 record to verify migration + comparison
    localStorage.setItem(
      FEEL_TEST_STORAGE_KEY_V1,
      JSON.stringify([
        {
          id: "legacy_0",
          testerId: "Legacy #0",
          timestampIso: "2026-11-30T10:00:00Z",
          sessionDurationSec: 130,
          firstTapMs: 500,
          tapsInFirst30s: 5,
          totalTaps: 15,
          playedPast2Min: true,
          tapsPast2Min: 2,
          reaction: "said one more",
          notes: "from baseline",
        },
      ]),
    );

    initFeelTest();

    // Waiting 150s with NO taps does NOT trigger the 2-min prompt button
    vi.advanceTimersByTime(150_000);
    expect(document.getElementById("feeltest-btn")).toBeNull();

    // Tester #1 taps -> starts 2-min clock
    recordFeelTestTap();
    vi.advanceTimersByTime(125_000);
    expect(document.getElementById("feeltest-btn")).not.toBeNull();

    // Tester #1 taps past 2 min
    recordFeelTestTap();
    showObservationForm();

    // Check multi-select checkboxes & none preselected
    const boxes = Array.from(document.querySelectorAll('input[name="ft-reaction"]')) as HTMLInputElement[];
    expect(boxes.every((b) => b.type === "checkbox" && !b.checked)).toBe(true);

    // Re-opening after another tap rebuilds form with updated tap count (3 taps)
    recordFeelTestTap();
    showObservationForm();
    expect(document.getElementById("feeltest-modal")?.textContent).toContain("3");

    // Select both 'smiled' and 'said one more', type formula-like note, submit Tester #1
    const rebuiltBoxes = Array.from(document.querySelectorAll('input[name="ft-reaction"]')) as HTMLInputElement[];
    rebuiltBoxes[0]!.checked = true;
    rebuiltBoxes[1]!.checked = true;
    (document.getElementById("ft-notes") as HTMLTextAreaElement).value = "=HYPERLINK(\"x\")";
    document.getElementById("ft-form")!.dispatchEvent(new window.Event("submit", { cancelable: true }));

    // Prompt button and state reset immediately for Tester #2
    expect(document.getElementById("feeltest-btn")).toBeNull();
    vi.advanceTimersByTime(900); // closes modal

    // Tester #2 plays for 10s (does not reach 2 min)
    recordFeelTestTap();
    vi.advanceTimersByTime(10_000);
    recordFeelTestTap();
    showObservationForm();

    expect((document.getElementById("ft-tester-id") as HTMLInputElement).value).toBe("Tester #3");
    expect(document.getElementById("feeltest-modal")?.textContent).toContain("NO");
    document.getElementById("ft-form")!.dispatchEvent(new window.Event("submit", { cancelable: true }));

    const all = getFeelTestHistory();
    expect(all).toHaveLength(3);
    expect(all[0]!.reactions).toEqual(["said one more"]); // legacy migrated
    expect(all[1]!.reactions).toEqual(["smiled", "said one more"]);
    expect(all[1]!.playedPast2Min).toBe(true);
    expect(all[2]!.playedPast2Min).toBe(false);
    expect(all[2]!.totalTaps).toBe(2);

    // Legacy v1 key was never deleted
    expect(localStorage.getItem(FEEL_TEST_STORAGE_KEY_V1)).not.toBeNull();

    const csv = buildFeelTestCsv(all);
    expect(csv).toContain("'=HYPERLINK");
    expect(csv).toContain("smiled; said one more");
    expect(csv).toContain("Legacy #0");
  });
});

import { beforeEach, expect, setSystemTime, test, afterEach } from "bun:test";
import type { ProviderUsage } from "@/lib/usage";
import "../test-support/render"; // installeert happy-dom (localStorage)

const { metLaatsteStand, leftPct, tightestWindow, windowName } = await import("./usage-meters");

const goed: ProviderUsage = {
  id: "claude",
  kind: "claude",
  label: "Claude",
  available: true,
  windows: [
    { label: "5 h", pct: 40, resetsAt: null },
    { label: "7 day", pct: 80, resetsAt: null },
  ],
} as ProviderUsage;

const kapot: ProviderUsage = {
  ...goed,
  windows: [
    { label: "5 h", pct: null, resetsAt: null },
    { label: "7 day", pct: null, resetsAt: null },
  ],
  note: "Usage endpoint returned 429",
} as ProviderUsage;

beforeEach(() => localStorage.clear());
afterEach(() => setSystemTime());

test("a good reading is shown as is and saved", () => {
  const shown = metLaatsteStand(goed);
  expect(shown.standVan).toBeUndefined();
  expect(shown.windows).toEqual(goed.windows);
  expect(localStorage.getItem("agentbox:usage-stand")).toContain("claude");
});

test("a failed source falls back to the last good reading, marked with its time", () => {
  setSystemTime(new Date("2026-11-07T14:02:00"));
  metLaatsteStand(goed);
  setSystemTime(new Date("2026-11-07T14:20:00"));
  const shown = metLaatsteStand(kapot);
  expect(shown.windows).toEqual(goed.windows);
  expect(shown.standVan).toBe(new Date("2026-11-07T14:02:00").getTime());
  expect(shown.note).toBe("Usage endpoint returned 429");
  // het venster dat het eerst op is: week, 20% over
  const w = tightestWindow(shown.windows)!;
  expect(leftPct(w)).toBe(20);
});

test("a reading older than 12 hours is not shown; the dash stays", () => {
  setSystemTime(new Date("2026-11-07T01:00:00"));
  metLaatsteStand(goed);
  setSystemTime(new Date("2026-11-07T13:30:00"));
  const shown = metLaatsteStand(kapot);
  expect(shown.standVan).toBeUndefined();
  expect(shown.windows?.every((w) => w.pct == null)).toBe(true);
});

test("a source that never reported keeps its dash", () => {
  const shown = metLaatsteStand(kapot);
  expect(shown.standVan).toBeUndefined();
  expect(tightestWindow(shown.windows)).toBeNull();
});

const metFable = [
  { label: "5 hr", pct: 10, resetsAt: null },
  { label: "7 day", pct: 30, resetsAt: null },
  { label: "7 day · Fable", pct: 90, resetsAt: null },
];

test("a per-model weekly limit gets its own name, not a second 'week'", () => {
  expect(windowName("7 day")).toBe("week");
  expect(windowName("7 day · Fable")).toBe("Fable week");
});

test("the Fable limit only decides the tightest window when Fable is the chosen model", () => {
  expect(tightestWindow(metFable)?.label).toBe("7 day");
  expect(tightestWindow(metFable, "opus")?.label).toBe("7 day");
  expect(tightestWindow(metFable, "claude-opus-5-5")?.label).toBe("7 day");
  expect(tightestWindow(metFable, "fable")?.label).toBe("7 day · Fable");
  expect(tightestWindow(metFable, "claude-fable-5-2")?.label).toBe("7 day · Fable");
});

const agy = [
  { label: "Gemini Weekly", pct: 73, resetsAt: null },
  { label: "Gemini 5 hr", pct: 9, resetsAt: null },
  { label: "Claude/GPT Weekly", pct: 96, resetsAt: null },
  { label: "Claude/GPT 5 hr", pct: 0, resetsAt: null },
];

test("Antigravity's two pools keep their name, so no two rows read 'week'", () => {
  expect(agy.map((w) => windowName(w.label))).toEqual(["Gemini week", "Gemini 5 uur", "Claude/GPT week", "Claude/GPT 5 uur"]);
  expect(windowName("Gemini Weekly", true)).toBe("week");
  expect(windowName("Weekly")).toBe("week");
  expect(windowName("5 hr")).toBe("5 uur");
});

test("Antigravity's headline is the Gemini pool unless a Claude/GPT model is chosen", () => {
  expect(tightestWindow(agy)?.label).toBe("Gemini Weekly");
  expect(tightestWindow(agy, "default")?.label).toBe("Gemini Weekly");
  expect(tightestWindow(agy, "gemini-4-neon")?.label).toBe("Gemini Weekly");
  expect(tightestWindow(agy, "gemini-pro-orchestrator")?.label).toBe("Gemini Weekly");
  expect(tightestWindow(agy, "claude-opus-5-5")?.label).toBe("Claude/GPT Weekly");
  expect(tightestWindow(agy, "gpt-oss-120b-medium")?.label).toBe("Claude/GPT Weekly");
  // Codex's plain "Weekly" and Claude's own windows are not pool-scoped.
  expect(tightestWindow([{ label: "Weekly", pct: 50, resetsAt: null }], "gpt-6")?.label).toBe("Weekly");
  expect(tightestWindow(metFable, "claude-opus-5-5")?.label).toBe("7 day");
});

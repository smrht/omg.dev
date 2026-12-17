import { describe, expect, test } from "bun:test";

import { memoryPressureAttribution, readMemoryPressureAttribution } from "./agentbox-pressure-attribution.ts";

const NOW = 1_800_000_000_000;
const sessions = [
  { tmuxName: "lfg-0acc4a", title: "Upgrade naar het 500-dollar-abonnement", sessionId: "5a250719" },
  { tmuxName: "lfg-ba1e21", title: "Modeltest W56", sessionId: "2320111c" },
];

function state(over: Record<string, unknown> = {}): string {
  return JSON.stringify({
    version: 1,
    measuredAtEpochMs: NOW - 10_000,
    agentsPressureAttribution: {
      qualified: true,
      source: "agents-children",
      attributedChildren: [{ name: "lfg-agent-lfg-0acc4a.service", identity: 1 }],
    },
    ...over,
  });
}

describe("memoryPressureAttribution", () => {
  test("names the chat the governor attributed the pressure to", () => {
    expect(memoryPressureAttribution(state(), sessions, NOW)).toEqual({
      scope: "sessions",
      sessions: [{
        unit: "lfg-agent-lfg-0acc4a.service",
        title: "Upgrade naar het 500-dollar-abonnement",
        sessionId: "5a250719",
      }],
    });
  });

  test("keeps the unit when no live session matches it", () => {
    const out = memoryPressureAttribution(state(), [], NOW);
    expect(out?.sessions).toEqual([{ unit: "lfg-agent-lfg-0acc4a.service", title: null, sessionId: null }]);
  });

  test("no attribution unless the governor qualified it", () => {
    const text = state({ agentsPressureAttribution: { qualified: false, reason: "no-pressured-child" } });
    expect(memoryPressureAttribution(text, sessions, NOW)).toBeNull();
    expect(memoryPressureAttribution(state({ agentsPressureAttribution: undefined }), sessions, NOW)).toBeNull();
  });

  test("stale, future-dated or malformed state falls back to the raw reading", () => {
    expect(memoryPressureAttribution(state({ measuredAtEpochMs: NOW - 46_000 }), sessions, NOW)).toBeNull();
    expect(memoryPressureAttribution(state({ measuredAtEpochMs: NOW + 6_000 }), sessions, NOW)).toBeNull();
    expect(memoryPressureAttribution(state({ measuredAtEpochMs: "x" }), sessions, NOW)).toBeNull();
    expect(memoryPressureAttribution("{not json", sessions, NOW)).toBeNull();
    expect(memoryPressureAttribution("null", sessions, NOW)).toBeNull();
  });

  test("ignores units that are not chat units and caps the list", () => {
    const children = [
      { name: "agent-build-29de.service" },
      { name: "../../etc/passwd" },
      { name: 7 },
      ...Array.from({ length: 8 }, (_, i) => ({ name: `lfg-agent-lfg-${i}.service` })),
      { name: "lfg-agent-lfg-0.service" },
    ];
    const text = state({ agentsPressureAttribution: { qualified: true, attributedChildren: children } });
    const out = memoryPressureAttribution(text, sessions, NOW);
    expect(out?.sessions.map((s) => s.unit)).toEqual([0, 1, 2, 3, 4].map((i) => `lfg-agent-lfg-${i}.service`));
    const none = state({ agentsPressureAttribution: { qualified: true, attributedChildren: [children[0]] } });
    expect(memoryPressureAttribution(none, sessions, NOW)).toBeNull();
  });
});

describe("readMemoryPressureAttribution", () => {
  test("unconfigured or unreadable state file gives no attribution", () => {
    expect(readMemoryPressureAttribution(sessions, { env: {} })).toBeNull();
    expect(readMemoryPressureAttribution(sessions, { stateFile: "/nonexistent/resource-policy.json" })).toBeNull();
  });
});

import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  clearActiveAutoSessionsForTest,
  getActiveAutoSession,
  listActiveAutoSessions,
  registerActiveAutoSession,
  resolveSubagentParentTarget,
  unregisterActiveAutoSession,
} from "./active-sessions.ts";

afterEach(() => {
  clearActiveAutoSessionsForTest();
});

describe("active headless auto sessions", () => {
  test("registers, resolves, lists, and unregisters an active auto-* run", () => {
    const id = "auto-11a9a595-2ff4-4d90-9f38-3e4c829ceffe";
    expect(getActiveAutoSession(id)).toBeUndefined();

    registerActiveAutoSession({
      sessionId: id,
      agentId: "phemex-trading-council-dagelijks",
      cwd: "/home/agent/phemex",
      agent: "antigravity",
      startedAt: 1796592000000,
    });

    expect(getActiveAutoSession(id)).toEqual({
      sessionId: id,
      agentId: "phemex-trading-council-dagelijks",
      cwd: "/home/agent/phemex",
      agent: "antigravity",
      startedAt: 1796592000000,
    });
    expect(listActiveAutoSessions()).toHaveLength(1);

    unregisterActiveAutoSession(id);
    expect(getActiveAutoSession(id)).toBeUndefined();
    expect(listActiveAutoSessions()).toHaveLength(0);
  });

  test("resolveSubagentParentTarget accepts live sessions and active auto-* runs, and rejects stale/unknown ids", () => {
    const liveRows = [
      { sessionId: "4de7aa05-c856-4b4f-91eb-3dcc1f1ab57b", nativeSessionId: "native-1" },
    ];
    const autoId = "auto-22b0b606-3aa5-4e01-8a49-4f5d930df001";

    expect(resolveSubagentParentTarget(undefined, liveRows)).toEqual({ kind: "none" });
    expect(resolveSubagentParentTarget("4de7aa05-c856-4b4f-91eb-3dcc1f1ab57b", liveRows)).toEqual({
      kind: "live",
      parent: liveRows[0],
    });
    expect(resolveSubagentParentTarget("native-1", liveRows)).toEqual({
      kind: "live",
      parent: liveRows[0],
    });

    // Unregistered auto-* id must still be rejected (404).
    expect(resolveSubagentParentTarget(autoId, liveRows)).toEqual({ kind: "missing" });

    registerActiveAutoSession({
      sessionId: autoId,
      agentId: "phemex-trading-council-dagelijks",
      cwd: "/home/agent/phemex",
      agent: "antigravity",
      startedAt: 1796592000000,
    });

    const resolved = resolveSubagentParentTarget(autoId, liveRows);
    expect(resolved.kind).toBe("auto");
    if (resolved.kind === "auto") {
      expect(resolved.autoParent.agentId).toBe("phemex-trading-council-dagelijks");
      expect(resolved.autoParent.cwd).toBe("/home/agent/phemex");
    }

    // After the run finishes and unregisters, stale auto-* id is rejected again.
    unregisterActiveAutoSession(autoId);
    expect(resolveSubagentParentTarget(autoId, liveRows)).toEqual({ kind: "missing" });
  });

  test("keeps isolation anchor in runner.ts and wires sessionId through antigravity-oneshot and serve.ts", () => {
    const srcRoot = join(import.meta.dir, "..");
    const runner = readFileSync(join(srcRoot, "auto", "runner.ts"), "utf8");
    const oneshot = readFileSync(join(srcRoot, "agents", "backends", "antigravity-oneshot.ts"), "utf8");
    const serve = readFileSync(join(srcRoot, "commands", "serve.ts"), "utf8");

    expect(runner).toContain("await isolatedAutoBackend(agent, prompt, cwd, onLog)");
    expect(runner).toContain("registerActiveAutoSession(");
    expect(runner).toContain("unregisterActiveAutoSession(autoSessionId)");
    expect(runner).toContain("sessionId: runSessionId");
    expect(oneshot).toContain("opts.sessionId?.trim()");
    expect(serve).toContain("resolveSubagentParentTarget(parentId, liveRows)");
  });
});

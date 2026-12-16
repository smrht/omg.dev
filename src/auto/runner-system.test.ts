import { describe, expect, test } from "bun:test";
import { buildSystem, CODEX_USAGE_LIMIT_BACKUP_MODEL, isCodexUsageLimitError } from "./runner.ts";

describe("buildSystem", () => {
  test("a read-only agent is framed as read-only and is never told to act", () => {
    const s = buildSystem([]);
    expect(s).toContain("You have read-only tools (Read, Grep, Glob, WebSearch, WebFetch)");
    expect(s).not.toContain("you can ACT");
    expect(s).toContain('{"findings": []}');
  });

  test("an agent granted acting tools is told it has them and reports finished work", () => {
    const s = buildSystem(["Bash", "Skill"]);
    expect(s).toContain("Bash, Skill — so you can ACT");
    expect(s).toContain('never file "someone should do X"');
    expect(s).toContain("report it as ONE low-severity finding whose title says what you did");
    expect(s).toContain('{"findings": []}');
  });

  test("a quiet acting agent is told finished work and no-ops are not findings", () => {
    const s = buildSystem(["Bash"], true);
    expect(s).toContain("you can ACT");
    expect(s).toContain("Work you completed and a valid no-op are NOT findings");
    expect(s).not.toContain("report it as ONE low-severity finding");
    expect(buildSystem(["Bash"], false)).toContain("report it as ONE low-severity finding");
  });

  test("read-only grants do not flip the agent into acting mode", () => {
    expect(buildSystem(["Read", "Grep"])).not.toContain("you can ACT");
  });
});

describe("codex usage-limit backup to zcode glm-5.4", () => {
  test("matches both straight and typographic Codex usage-limit messages", () => {
    expect(CODEX_USAGE_LIMIT_BACKUP_MODEL).toBe("zaiplan/glm-5.4");
    expect(isCodexUsageLimitError(new Error("You’ve hit your usage limit. Visit https://chatgpt.com/settings/usage to purchase more credits or try again at Dec 19th, 2026 6:00 AM."))).toBe(true);
    expect(isCodexUsageLimitError(new Error("You've hit your usage limit"))).toBe(true);
    expect(isCodexUsageLimitError(new Error("codex error: usage_limit_exceeded"))).toBe(true);
    expect(isCodexUsageLimitError(new Error("network timeout"))).toBe(false);
  });
});

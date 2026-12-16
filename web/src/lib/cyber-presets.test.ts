import { expect, test } from "bun:test";
import { daybreakPreset, isCyberLaunch, mythosModel, sortGptNewestFirst } from "./cyber-presets";

const catalog = {
  models: {
    "codex-aisdk": ["gpt-6-sol", "gpt-6-luna", "gpt-5.6-sol", "gpt-6.3-astra", "gpt-6.2-astra", "gpt-6.1-sol"],
    aisdk: ["fable", "claude-haiku-5-5", "claude-sonnet-5-5", "opus", "claude-mythos-5-2"],
  },
  modelCapabilities: {
    "codex-aisdk": {
      "gpt-6-sol": { cyberAccessPrograms: ["standard", "daybreakBlue"] },
      "gpt-6-luna": { cyberAccessPrograms: ["standard", "daybreakBlue"] },
      "gpt-5.6-sol": { cyberAccessPrograms: ["standard", "daybreakBlue"] },
      "gpt-6.3-astra": { cyberAccessPrograms: ["standard"] },
    },
  },
};

test("GPT-modellen staan nieuwste versie eerst, binnen een versie in catalogusvolgorde", () => {
  expect(sortGptNewestFirst([...catalog.models["codex-aisdk"], "opencode/kimi"])).toEqual([
    "gpt-6.3-astra", "gpt-6.2-astra", "gpt-6.1-sol", "gpt-6-sol", "gpt-6-luna", "gpt-5.6-sol", "opencode/kimi",
  ]);
});

test("Daybreak kiest het nieuwste model dat Blue biedt", () => {
  expect(daybreakPreset(catalog, { agent: "aisdk", model: "opus" })).toEqual({
    agent: "codex-aisdk", model: "gpt-6-sol", program: "daybreakBlue",
  });
});

test("Daybreak blijft op het huidige model als dat Blue al biedt", () => {
  expect(daybreakPreset(catalog, { agent: "codex-aisdk", model: "gpt-5.6-sol" })?.model).toBe("gpt-5.6-sol");
  expect(daybreakPreset(catalog, { agent: "codex-aisdk", model: "gpt-6.3-astra" })?.model).toBe("gpt-6-sol");
});

test("geen knop als de catalogus geen Daybreak of Mythos aanbiedt", () => {
  expect(daybreakPreset({ models: catalog.models, modelCapabilities: {} })).toBeNull();
  expect(mythosModel({ models: { aisdk: ["fable", "opus"] } })).toBeNull();
  expect(mythosModel(catalog)).toBe("claude-mythos-5-2");
});

test("een start via een snelknop telt als cyberstart", () => {
  expect(isCyberLaunch("claude-mythos-5-2", null)).toBe(true);
  expect(isCyberLaunch("gpt-6-sol", "daybreakBlue")).toBe(true);
  expect(isCyberLaunch("gpt-6-sol", "standard")).toBe(false);
  expect(isCyberLaunch("opus", undefined)).toBe(false);
});

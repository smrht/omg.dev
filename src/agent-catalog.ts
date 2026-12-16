import { OMG_DEFAULT_MODEL, OMG_MODELS, OMG_THINKING_LEVELS_BY_MODEL, omgThinkingLevels } from "./omg-models.ts";
export { OMG_MODELS } from "./omg-models.ts";

import type { Agent } from "./agents/registry.ts";
import type { AutoAgent } from "./auto/store.ts";
import type { CodingAgentInfo, CodingAgentKind } from "./coding-agents.ts";
import { readModelDiscoveryCacheSync, DEVIN_FUSION_UID_RE, type CodexModelCapabilities } from "./model-discovery.ts";
export type { CodexModelCapabilities, CyberAccessProgram } from "./model-discovery.ts";
import { CODEX_MUSE_MODELS, museSubscriptionKey } from "./agents/backends/codex-muse.ts";
import { PI_AUTH_PROVIDER_IDS } from "./pi-auth.ts";
import type { Session } from "./sessions.ts";

export type SkillCatalogItem = {
  name: string;
  trigger: string;
  description: string;
  /**
   * Up to 4000 characters of the skill's body, used to match a query against
   * the prose and not just the name. OPTIONAL because it stays server-side:
   * the index holds it, /api/skills strips it, and full-text matching happens
   * in searchSkillCatalog(). Shipping it was 354 KB of the catalog's 414 KB —
   * 102 KB of the 117 KB that crossed the wire even after compression — so
   * that one `.includes()` could run in the browser.
   */
  keywords?: string;
  source: "codex" | "claude" | "agent";
  path: string;
};

// Pinned full ids exist because the short aliases float. `opus`, `fable`,
// `sonnet` and `haiku` each resolve to the newest release of their family
// (verified 2026-09-24 against Claude Code: `--model <alias>` reported
// modelUsage for claude-opus-5-5, claude-fable-5-1, claude-sonnet-5 and
// claude-haiku-4-5-20251001). `claude-opus-5-5` and `claude-fable-5-1` are the
// only way to stay on those releases on purpose, and the only entries that
// name the version in the picker. Claude Code before 2.1.280 rejects
// `claude-opus-5-5` with "does not support this model; version 2.1.280 or
// newer is required", so a stale CLI must take the alias instead.
//
// Release dates are `created_at` from Anthropic's GET /v1/models, read
// 2026-09-24. They only order the picker, newest first. Add a row when a new
// pinned id joins the list; an alias takes the newest date in its family.
const CLAUDE_RELEASES: Record<string, string> = {
  "claude-fable-5-2": "2026-11-09",
  "claude-haiku-5-5": "2026-10-07",
  "claude-sonnet-5-5": "2026-09-28",
  "claude-opus-5-5": "2026-09-21",
  "claude-fable-5-1": "2026-08-28",
  "claude-opus-5": "2026-07-24",
  "claude-sonnet-5": "2026-06-29",
  "claude-fable-5": "2026-06-07",
  "claude-opus-4-8": "2026-05-28",
  "claude-haiku-4-5-20251001": "2025-10-15",
};

// 09-11-2026: Anthropic's model catalog (provider_alias_targets, read on
// claude 2.1.321) moves `fable` to claude-fable-5-2; not measured with a
// prompt to save Fable usage. Earlier note:
// What each bare alias resolves to today (measured 2026-10-07 on claude
// 2.1.293 with `claude -p --model <alias>`: sonnet -> claude-sonnet-5-5,
// haiku -> claude-haiku-5-5). An alias sorts on the release it
// actually lands on, not on the newest pin in its family: `sonnet` still lands
// on Sonnet 5 while the Sonnet 5.5 rollout runs, so it must not jump above
// Opus 5.5 just because claude-sonnet-5-5 is pinned.
const CLAUDE_ALIAS_TARGETS: Record<string, string> = {
  opus: "claude-opus-5-5",
  fable: "claude-fable-5-2",
  sonnet: "claude-sonnet-5-5",
  haiku: "claude-haiku-5-5",
};

function claudeReleaseDate(model: string): string | null {
  if (CLAUDE_RELEASES[model]) return CLAUDE_RELEASES[model];
  if (!/^(opus|fable|sonnet|haiku)$/.test(model)) return null;
  const target = CLAUDE_ALIAS_TARGETS[model];
  if (target && CLAUDE_RELEASES[target]) return CLAUDE_RELEASES[target];
  const family = Object.keys(CLAUDE_RELEASES).filter((id) => id.startsWith(`claude-${model}-`));
  return family.map((id) => CLAUDE_RELEASES[id]!).sort().at(-1) ?? null;
}

/**
 * Newest release first. A tie keeps list order, so a pinned id listed before
 * its alias stays above it. Ids without a known date keep their place after
 * the dated ones.
 */
export function sortClaudeModelsByRelease(models: readonly string[]): string[] {
  return models
    .map((model, index) => ({ model, index, date: claudeReleaseDate(model) ?? "" }))
    .sort((a, b) => (a.date === b.date ? a.index - b.index : a.date < b.date ? 1 : -1))
    .map((item) => item.model);
}

// Agentbox: one row per family alias, plus `claude-sonnet-5-5` (28-09-2026).
// Claude Code 2.1.284 knows Sonnet 5.5, but Anthropic's server-side model
// config still resolves `sonnet` to Sonnet 5, so the pin is the only way to
// reach 5.5 from the picker. When `claude -p --model sonnet` reports
// claude-sonnet-5-5, drop the pin and bump CLAUDE_ALIAS_LABELS.sonnet instead.
// The picker shows the release via CLAUDE_ALIAS_LABELS / claudeModelLabel.
//
// 07-10-2026 (Sam): Haiku 5.5 is out and the picker shows only the current
// releases. Sonnet 5 and Haiku 4.5 are gone; Sonnet 5.5 and Haiku 5.5 are
// pinned ids because the web bundle labels the bare `sonnet`/`haiku` aliases
// "Sonnet 5"/"Haiku 4.5" (CLAUDE_ALIAS_LABELS in packages/protocol), and a
// pinned id gets its label from the id itself without a web rebuild.
// `opus` and `fable` stay aliases: favourites are stored per model id.
export const CLAUDE_MODELS: string[] = sortClaudeModelsByRelease([
  "claude-sonnet-5-5",
  "opus",
  "fable",
  "claude-haiku-5-5",
  // Mythos 5.2 via het Cyber Verification Program (Defense Access, 16-12-2026).
  // Gemeten met `claude -p --model claude-mythos-5-2`: modelUsage meldt het id
  // zelf. Geen alias: `--model mythos` geeft een fout. Zonder releasedatum
  // blijft de rij onderaan staan.
  "claude-mythos-5-2",
]);
export const CODEX_MODELS: string[] = [
  "gpt-6.1-sol",
  "gpt-6-astra",
  "gpt-6-sol",
  "gpt-6-luna",
  "gpt-5.6-sol",
  "gpt-5.6-terra",
  "gpt-5.6-luna",
  "gpt-5.5",
  "gpt-5.4",
  "gpt-5.4-mini",
  "gpt-5.3-codex-spark",
];
// The Agent SDK takes the same model strings as the CLI, aliases or full ids
// (see claude-ai-sdk.ts, which passes this straight to query({ model })), so
// `claude-fable-5-1` and `claude-opus-5-5` are carried here for the same
// reasons as CLAUDE_MODELS.
export const AISDK_MODELS: string[] = [...CLAUDE_MODELS];
export const CODEX_AISDK_MODELS: string[] = [
  "gpt-6.1-sol",
  "gpt-6-astra",
  "gpt-6-sol",
  "gpt-6-luna",
  "gpt-5.6-sol",
  "gpt-5.6-terra",
  "gpt-5.6-luna",
  "gpt-5.5",
  "gpt-5.4",
  "gpt-5.4-mini",
  "gpt-5.3-codex-spark",
];
export const GROK_MODELS: string[] = ["grok-4.7", "grok-4.7-build-fast", "grok-4.6", "grok-4.5"];
export const CURSOR_MODELS: string[] = [
  "auto",
  "composer-2.5",
  "gpt-5",
  "gpt-5.5",
  "claude-opus-4.8",
  "gemini-3.1-pro",
  "grok-4.7",
];
// fx routes every model through Vercel AI Gateway, so its ids are the
// gateway's `provider/model` strings, not a private vocabulary. The list is a
// curated slice of `session/new` -> configOptions.model; "auto" keeps whatever
// model the user configured in ~/.fx/settings.json.
export const FX_MODELS: string[] = [
  "auto",
  "anthropic/claude-opus-5",
  "anthropic/claude-sonnet-5",
  "openai/gpt-5.6-sol",
  "openai/gpt-5.5",
  "spacexai/grok-4.7",
  "moonshotai/kimi-k3",
  "zai/glm-5.2",
];
export const DEEPSEEK_MODELS: string[] = ["deepseek-v4-flash", "deepseek-v4-pro"];
// Devin resolves the same fuzzy model names as its interactive CLI, and
// "adaptive" is Cognition's router that picks per task. The list is the stable
// vocabulary; `devin models list --format json` can widen it later via model
// discovery.
export const DEVIN_MODELS: string[] = ["adaptive", "swe", "opus", "gpt", "sonnet", "gemini", "codex"];
// Fallback until model discovery has run `agy models` (model-discovery.ts),
// which lists the signed-in Google plan's models and replaces this list.
// "default" keeps the account's own choice while discovery has not answered.
// A chosen id is matched against the ACP session's model option values.
export const ANTIGRAVITY_MODELS: string[] = ["default"];
// Static fallback until model discovery (GET api.meta.ai/muse-code/models, the
// document the CLI itself reads) has answered; discovery is authoritative and
// is how a newly released muse-spark shows up. The server-side default is the
// `-contributor` twin ("content may be used for product improvement"), so
// neither that twin nor "auto" (= that server default) is ever offered; omg
// always names the plain model. The default is whatever discovery lists
// first (newest release), see defaultModelForCatalogItem.
export const MUSE_MODELS: string[] = ["muse-spark-1.2"];
export const HERMES_MODELS: string[] = [
  "nousresearch/hermes-4-405b",
  "nousresearch/hermes-4-70b",
  "nousresearch/hermes-3-llama-3.1-405b",
];
// pi resolves the Claude aliases the same way the claude CLI does (fuzzy/glob
// match against its own Anthropic model catalog via the proxy), so reuse the
// same alias set as claude/aisdk rather than pi's raw model ids. deepseek is
// the one model the free plan is entitled to (no Claude model clears its
// minPlan) — pi-session.ts merges it into pi's Anthropic provider config as a
// custom model id so it resolves like the aliases above instead of erroring.
//
// Models from pi's other providers carry a `<providerId>/` prefix that
// pi-session.ts strips back into `--provider`/`--model`. They are only offered
// once that provider is signed in — see accessibleModelsForAgent below — so an
// unconnected user still sees exactly the Anthropic list pi has always had.
export const PI_CODEX_MODELS: string[] = [
  "openai-codex/gpt-5.6-sol",
  "openai-codex/gpt-5.6-terra",
  "openai-codex/gpt-5.6-luna",
  "openai-codex/gpt-5.5",
  "openai-codex/gpt-5.4",
];
export const PI_OPENCODE_MODELS: string[] = [
  "opencode/claude-opus-4-8",
  "opencode/claude-sonnet-5",
  "opencode/gpt-5.6-sol",
  "opencode/kimi-k2.7-code",
  "opencode/minimax-m3",
  "opencode/nemotron-3.5-lightning-free",
];
export const PI_MODELS: string[] = [
  "fable",
  "opus",
  "sonnet",
  "haiku",
  "deepseek/deepseek-v4-flash",
  ...PI_CODEX_MODELS,
  ...PI_OPENCODE_MODELS,
];
// Live `opencode models` discovery is authoritative and owns this list once the
// catalog cache exists. Until then — a first boot, an offline box, or a failed
// discovery run — the picker renders this fallback verbatim, and an anonymous
// account is filtered down to the `-free` entries. A single-entry fallback
// therefore looked like "OpenCode only offers one free model" to every brand
// new user who opened the picker inside the first refresh window, so seed it
// with the full credential-free Zen set instead of one representative id.
// deepseek-v4-flash-free led this list and was the default until 2026-09-05,
// when OpenCode Zen started answering every call to it with
// `UnknownError: Unexpected server error` and dropped it from `opencode
// models`. nemotron-3.5-lightning-free is on the live free list and answers.
// Free OpenCode Zen models known to answer, best first. Discovery on a box
// returns whatever subset Zen advertises to that box (a fresh omg.dev Computer
// on 2026-09-05 saw deepseek-v4-flash-free, hy3-free, mimo-v2.5-free,
// nemotron-3-ultra-free and north-mini-code-free; this machine saw a different
// set), so the anonymous default is the first of these that discovery offers.
export const PREFERRED_FREE_OPENCODE_MODELS: readonly string[] = [
  "opencode/nemotron-3.5-lightning-free",
  "opencode/mimo-v2.5-free",
  "opencode/ling-3.0-flash-fin-free",
  "opencode/nemotron-3-ultra-free",
];
// Models Zen still advertises but no longer serves. Never offered, never the
// default. deepseek-v4-flash-free: every call fails with
// `UnknownError: Unexpected server error` since 2026-09-05.
export const RETIRED_OPENCODE_MODELS: ReadonlySet<string> = new Set([
  "opencode/deepseek-v4-flash-free",
]);
export const OPENCODE_MODELS: string[] = [
  "opencode/nemotron-3.5-lightning-free",
  "opencode/laguna-s-2.1-free",
  "opencode/ling-3.0-tiny-free",
  "opencode/longcat-2.0-free",
  "opencode/mimo-v2.5-free",
  "opencode/nemotron-3-ultra-free",
  "opencode/north-mini-code-free",
];
export const JCODE_MODELS: string[] = ["auto"];
export const COPILOT_MODELS: string[] = [
  "claude-sonnet-4.5",
  "claude-sonnet-4",
  "gpt-5",
  "grok-4.7",
];

export const AUTO_AGENT_BACKENDS = [
  "aisdk",
  "codex-aisdk",
  "grok",
  "cursor",
  "fx",
  "muse",
  "opencode",
  "antigravity",
  "omg",
] as const;
export type AutoAgentBackend = (typeof AUTO_AGENT_BACKENDS)[number];
const MODEL_CATALOG_KEYS: CodingAgentKind[] = [
  "claude",
  "aisdk",
  "codex",
  "codex-aisdk",
  "grok",
  "cursor",
  "fx",
  "muse",
  "deepseek",
  "devin",
  "antigravity",
  "opencode",
  "omg",
  "jcode",
  "pi",
  "copilot",
  "zcode",
];

// ZCode on the agentbox runs Sam's Z.ai Coding Plan through the personal
// provider "zaiplan" (~/.zcode/v2/provider_config.json); the harness selects
// the model per session. Levels map to ZCode's reasoningLevel option.
export const ZCODE_MODELS = ["zaiplan/glm-5.3-flash", "zaiplan/glm-5.4", "zaiplan/glm-5.3"] as const;
export const ZCODE_THINKING_LEVELS = ["low", "high", "max"] as const;

export const CODEX_THINKING_LEVELS = ["none", "minimal", "low", "medium", "high", "xhigh"] as const;
export const CLAUDE_THINKING_LEVELS = ["low", "medium", "high", "xhigh", "max"] as const;
/**
 * What grok's CLI accepts for Grok 4.6 and 4.7. Grok 4.5 still rejects
 * `xhigh` with a hard exit:
 *
 *   --effort/--reasoning-effort: unknown effort level 'xhigh'; use one of: high, medium, low
 *
 * Offer xhigh only on models that take it — see thinkingLevelsForAgent.
 * Verified 2026-09-21 against grok 0.2.97 (`grok models` cache + a live
 * `--effort xhigh` probe).
 */
export const GROK_THINKING_LEVELS = ["low", "medium", "high", "xhigh"] as const;
export const GROK_THINKING_LEVELS_NO_XHIGH = ["low", "medium", "high"] as const;
/**
 * What pi's CLI lists in `pi --help`. pi differs from grok twice over: it warns
 * and carries on at its own default rather than exiting, so a mismatch is a
 * setting that silently never applies; and it has a real "off" and "minimal"
 * that the Claude vocabulary has to collapse.
 */
export const PI_THINKING_LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh"] as const;
// Jcode exposes the same /effort vocabulary as Claude. The managed REPL uses
// that command both before the first prompt and for live session changes.
export const JCODE_THINKING_LEVELS = ["low", "medium", "high", "xhigh", "max"] as const;
// Muse's reasoningEffort vocabulary, changeable live per turn over MSP.
export const MUSE_THINKING_LEVELS = ["none", "minimal", "low", "medium", "high", "xhigh", "ultra"] as const;
// Antigravity's ACP "Thinking level" session option: Low, Medium, High, Extra,
// Max. "xhigh" maps to Extra when the harness selects the option value.
export const ANTIGRAVITY_THINKING_LEVELS = ["low", "medium", "high", "xhigh", "max"] as const;
export type ModelCatalogItem = {
  key: CodingAgentKind;
  label: string;
  defaultModel: string;
  models: string[];
  thinkingLevels: string[];
  /** Model-specific levels for providers whose variants differ per model. */
  thinkingLevelsByModel?: Record<string, string[]>;
  /**
   * Discovered per-model capability metadata (reasoning efforts, cyber
   * access programs) for the codex-family providers. Absent when discovery
   * carried none — never statically seeded, so the picker advertises only
   * what the connected account's live catalog offered.
   */
  modelCapabilities?: Record<string, CodexModelCapabilities>;
  session: boolean;
  auto: boolean;
  visible?: boolean;
  configured?: boolean;
};

const LABELS: Record<CodingAgentKind, string> = {
  claude: "claude",
  aisdk: "claude",
  codex: "codex",
  "codex-aisdk": "codex",
  opencode: "opencode",
  omg: "omg agent",
  jcode: "jcode",
  grok: "grok",
  cursor: "cursor",
  fx: "fx",
  muse: "muse",
  deepseek: "deepseek",
  devin: "devin",
  antigravity: "antigravity",
  hermes: "hermes",
  pi: "pi",
  copilot: "copilot",
  zcode: "zcode",
};

export const MODEL_OPTIONS: Record<CodingAgentKind, { defaultModel: string; models: readonly string[] }> = {
  claude: { defaultModel: "claude-sonnet-5-5", models: CLAUDE_MODELS },
  aisdk: { defaultModel: "opus", models: AISDK_MODELS },
  codex: { defaultModel: "gpt-5.6-sol", models: CODEX_MODELS },
  "codex-aisdk": { defaultModel: "gpt-5.6-sol", models: CODEX_AISDK_MODELS },
  grok: { defaultModel: "grok-4.7", models: GROK_MODELS },
  cursor: { defaultModel: "auto", models: CURSOR_MODELS },
  fx: { defaultModel: "auto", models: FX_MODELS },
  muse: { defaultModel: "muse-spark-1.2", models: MUSE_MODELS },
  deepseek: { defaultModel: "deepseek-v4-flash", models: DEEPSEEK_MODELS },
  devin: { defaultModel: "adaptive", models: DEVIN_MODELS },
  antigravity: { defaultModel: "default", models: ANTIGRAVITY_MODELS },
  hermes: { defaultModel: "nousresearch/hermes-4-405b", models: HERMES_MODELS },
  opencode: { defaultModel: "opencode/nemotron-3.5-lightning-free", models: OPENCODE_MODELS },
  omg: { defaultModel: OMG_DEFAULT_MODEL, models: OMG_MODELS },
  jcode: { defaultModel: "auto", models: JCODE_MODELS },
  pi: { defaultModel: "sonnet", models: PI_MODELS },
  copilot: { defaultModel: "claude-sonnet-4.5", models: COPILOT_MODELS },
  zcode: { defaultModel: "zaiplan/glm-5.3-flash", models: ZCODE_MODELS },
};

function mergeModels(...sets: Array<readonly string[] | undefined>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const set of sets) {
    for (const model of set ?? []) {
      if (!model || seen.has(model)) continue;
      seen.add(model);
      out.push(model);
    }
  }
  return out;
}

export function discoveredModelsOrFallback(
  fallback: readonly string[] | undefined,
  provider?: { ok: boolean; models: readonly string[] },
): string[] {
  return mergeModels(provider?.ok && provider.models.length ? provider.models : fallback);
}

const DEVIN_LEVEL_ORDER = ["none", "minimal", "low", "medium", "high", "xhigh", "max"];

/**
 * Fast varianten heten per familie anders: Claude plakt `-fast` achter het
 * niveau (claude-opus-5-high-fast), GPT gebruikt `-priority`
 * (gpt-5-6-sol-high-priority). Discovery kent de raw uids, dus hier exact
 * resolvren; zonder discovery blind de documenterde conventie.
 */
export function devinModelSupportsFast(model?: string | null): boolean {
  if (!model || model === "adaptive") return false;
  const variants = readModelDiscoveryCacheSync()?.providers?.devin?.variants?.[model];
  if (!variants?.length) return /^(claude-opus-5|claude-opus-4\.8|gpt-6-astra|gpt-5\.6-|gpt-5\.5|gpt-5\.4|gpt-5\.3-codex)/.test(model);
  return variants.some((uid) => /-(fast|priority)$/.test(uid));
}

/**
 * Picker id of one Fusion combo: "fusion:<lead>+<sidekick>" (short form from
 * discovery) or the older "fusion-<lead>-sidekick-<sidekick>"; neither carries a level.
 */
const DEVIN_FUSION_COMBO_RE = /^fusion-(.+)-sidekick-(.+)$/;
const DEVIN_FUSION_SHORT_RE = /^fusion:.+\+.+$/;

/** A Fusion uid that already carries its level (and maybe fast) is complete. */
export function isDevinFusionUid(model?: string | null): boolean {
  return !!model && DEVIN_FUSION_UID_RE.test(model);
}

export function isDevinFusionCombo(model?: string | null): boolean {
  if (!model) return false;
  if (DEVIN_FUSION_SHORT_RE.test(model)) return true;
  return DEVIN_FUSION_COMBO_RE.test(model) && !DEVIN_FUSION_UID_RE.test(model);
}

/** Lead + sidekick of a combo id: from its discovered variants, else from the long id. */
function devinFusionParts(model: string, variants: string[]): { lead: string; sidekick: string } | null {
  for (const uid of variants) {
    const match = uid.match(DEVIN_FUSION_UID_RE);
    if (match) return { lead: match[1]!, sidekick: match[4]!.replace(/-priority$/, "") };
  }
  const match = model.match(DEVIN_FUSION_COMBO_RE);
  return match ? { lead: match[1]!, sidekick: match[2]! } : null;
}

/**
 * Fusion uids carry the level in the middle (fusion-<lead>-<level>[-fast]-
 * sidekick-<sidekick>[-priority]), so the plain suffix rule does not apply.
 * Without an explicit level Devin's own default (medium) is used; fast picks
 * the discovered uid whose lead carries -fast/-priority.
 */
export function composeDevinFusionModel(
  model: string,
  thinkingLevel?: string,
  fastMode?: boolean,
): string {
  const devin = readModelDiscoveryCacheSync()?.providers?.devin;
  const variants = devin?.variants?.[model] ?? [];
  const parts = devinFusionParts(model, variants);
  if (!parts) return model;
  const { lead, sidekick } = parts;
  const levels = devin?.thinkingLevelsByModel?.[model] ?? [];
  const level = thinkingLevel ?? (levels.includes("medium") || !levels.length ? "medium" : levels[0]!);
  const plain = `fusion-${lead}-${level}-sidekick-${sidekick}`;
  if (!fastMode) return plain;
  const fastPrefix = new RegExp(`^fusion-${lead}-${level}-(fast|priority)-sidekick-`);
  return variants.find((uid) => fastPrefix.test(uid)) ?? `fusion-${lead}-${level}-fast-sidekick-${sidekick}`;
}

export function composeDevinModel(
  model: string,
  thinkingLevel?: string,
  fastMode?: boolean,
): string {
  if (model === "adaptive") return model;
  if (isDevinFusionCombo(model)) return composeDevinFusionModel(model, thinkingLevel, fastMode);
  // Already a complete Fusion uid (a resumed session, or the harness re-entering
  // with the composed model): never stack a second level on it.
  if (isDevinFusionUid(model)) return model;
  const norm = model.replace(/\./g, "-");
  if (!thinkingLevel && !fastMode) return model;
  const variants = readModelDiscoveryCacheSync()?.providers?.devin?.variants?.[model] ?? [];
  const level = thinkingLevel ? `${norm}-${thinkingLevel}` : norm;
  if (fastMode) {
    return (
      variants.find((uid) => uid === `${level}-fast`) ??
      variants.find((uid) => uid === `${level}-priority`) ??
      `${level}-fast`
    );
  }
  return variants.includes(level) ? level : `${model}-${thinkingLevel}`;
}
const CURSOR_THINKING_LEVELS = ["low", "medium", "high", "xhigh", "max"] as const;
const CURSOR_LEVEL_ALIASES: Record<string, string> = {
  "extra-high": "xhigh",
  xhigh: "xhigh",
  max: "max",
  high: "high",
  medium: "medium",
  low: "low",
  minimal: "minimal",
  none: "none",
};

type CursorVariant = {
  raw: string;
  base: string;
  level?: string;
  fast: boolean;
};

function parseCursorVariant(raw: string): CursorVariant {
  let base = raw;
  let fast = false;
  let level: string | undefined;

  const stripFast = () => {
    if (base.endsWith("-fast")) {
      base = base.slice(0, -"-fast".length);
      fast = true;
    }
  };
  const stripLevel = () => {
    const thinkingFirst = base.match(/-thinking-(none|minimal|low|medium|high|xhigh|max)$/);
    if (thinkingFirst) {
      level = CURSOR_LEVEL_ALIASES[thinkingFirst[1]];
      base = base.slice(0, -thinkingFirst[0].length);
      return true;
    }
    const thinkingLast = base.match(/-(none|minimal|low|medium|high|xhigh|max)-thinking$/);
    if (thinkingLast) {
      level = CURSOR_LEVEL_ALIASES[thinkingLast[1]];
      base = base.slice(0, -thinkingLast[0].length);
      return true;
    }
    const extraHigh = base.match(/-extra-high$/);
    if (extraHigh) {
      level = "xhigh";
      base = base.slice(0, -extraHigh[0].length);
      return true;
    }
    const plain = base.match(/-(none|minimal|low|medium|high|xhigh|max)$/);
    if (plain) {
      level = CURSOR_LEVEL_ALIASES[plain[1]];
      base = base.slice(0, -plain[0].length);
      return true;
    }
    return false;
  };

  stripFast();
  stripLevel();
  stripFast();
  base = base.replace(/^claude-opus-(\d+)\.(\d+)$/, "claude-opus-$1-$2");
  return { raw, base, level, fast };
}

function numberParts(value: string): number[] {
  return (value.match(/\d+(?:\.\d+)*/g) ?? [])
    .flatMap((part) => part.split(".").map((item) => parseInt(item, 10)))
    .filter((item) => Number.isFinite(item));
}

function compareModelVersion(a: string, b: string): number {
  const av = numberParts(a);
  const bv = numberParts(b);
  const n = Math.max(av.length, bv.length);
  for (let i = 0; i < n; i++) {
    const diff = (av[i] ?? -1) - (bv[i] ?? -1);
    if (diff) return diff;
  }
  return a.localeCompare(b);
}

function latest(items: string[]): string | undefined {
  return [...new Set(items)].sort((a, b) => compareModelVersion(b, a))[0];
}

function addLatest(out: string[], candidates: string[]) {
  const picked = latest(candidates);
  if (picked && !out.includes(picked)) out.push(picked);
}

export function curateCursorModels(models: string[]): string[] {
  const variants = models.map(parseCursorVariant);
  const bases = [...new Set(variants.map((item) => item.base))];
  const out: string[] = [];
  const add = (model: string | undefined) => {
    if (model && bases.includes(model) && !out.includes(model)) out.push(model);
  };

  add("auto");
  addLatest(out, bases.filter((m) => /^gpt-\d/.test(m) && !m.includes("codex") && !/-(mini|nano)$/.test(m)));
  addLatest(out, bases.filter((m) => /^gpt-\d/.test(m) && m.includes("codex") && !m.includes("mini")));
  addLatest(out, bases.filter((m) => /^gpt-\d/.test(m) && m.includes("mini")));
  // Cursor prefixes its own Grok builds (`cursor-grok-4.6-high-fast`), so an
  // anchored /^grok-/ silently dropped every Grok model from the picker when
  // Cursor renamed them — discovery kept returning 14 variants and curation
  // threw them all away. Match both spellings.
  addLatest(out, bases.filter((m) => /^(?:cursor-)?grok-\d/.test(m)));
  addLatest(out, bases.filter((m) => /^claude-fable/.test(m)));
  addLatest(out, bases.filter((m) => /claude.*sonnet/.test(m)));
  addLatest(out, bases.filter((m) => /claude.*opus/.test(m)));
  addLatest(out, bases.filter((m) => /^gemini-.*pro/.test(m)));
  addLatest(out, bases.filter((m) => /^kimi-.*code/.test(m) || /^kimi-k/.test(m)));
  addLatest(out, bases.filter((m) => /^glm-\d/.test(m)));
  addLatest(out, bases.filter((m) => /^composer-\d/.test(m)));

  for (const fallback of ["gpt-5.5", "claude-opus-4-8", "gemini-3.1-pro", "composer-2.5"]) add(fallback);
  return out.length ? out : models;
}

function opencodeFamily(model: string): string | null {
  const id = model.split("/").pop() ?? model;
  if (/deepseek-v\d/i.test(id)) return id.includes("flash") ? "deepseek-flash" : "deepseek-pro";
  if (/^glm-\d/i.test(id)) return "glm";
  if (/kimi-k/i.test(id)) return id.includes("code") ? "kimi-code" : "kimi";
  if (/qwen3.*max/i.test(id)) return "qwen-max";
  if (/qwen3.*plus/i.test(id)) return "qwen-plus";
  if (/minimax-m/i.test(id)) return "minimax";
  if (/mimo-v/i.test(id)) return id.includes("pro") ? "mimo-pro" : "mimo";
  if (/fugu-ultra/i.test(id)) return "fugu-ultra";
  if (/fugu$/i.test(id)) return "fugu";
  return null;
}

export function curateOpenCodeModels(
  models: string[],
  connectedProviderIds: readonly string[] = [],
): string[] {
  const out: string[] = [];
  // OpenCode publishes credential-free models in its live catalog. Keep these
  // dynamic instead of pinning one release in LFG: anonymous installs can then
  // follow provider additions/removals without an LFG release.
  const free = models.filter((model) => /^opencode\/.+-free$/.test(model) && !RETIRED_OPENCODE_MODELS.has(model));
  // ChatGPT subscription models (openai/*, present when opencode is logged in
  // via ChatGPT Plus/Pro OAuth) lead the picker. Mirror the codex harness
  // preference order, then stay future-proof by surfacing the newest release
  // of each plain gpt family OpenAI adds to the catalog.
  const openai = models.filter((model) => /^openai\/gpt-\d/.test(model));
  if (openai.length) {
    const available = new Set(openai.map((model) => model.slice("openai/".length)));
    for (const id of CODEX_MODELS) if (available.has(id)) out.push(`openai/${id}`);
    addLatest(out, openai.filter((model) => /^openai\/gpt-\d+(?:\.\d+)?$/.test(model)));
    addLatest(out, openai.filter((model) => /^openai\/gpt-\d+(?:\.\d+)?-mini$/.test(model)));
    addLatest(out, openai.filter((model) => /codex|spark/.test(model) && !model.endsWith("-fast")));
  }
  for (const model of free) if (!out.includes(model)) out.push(model);
  const preferred = models.filter((model) =>
    /^(opencode-go|fugu|sakana)\//.test(model) ||
    /^novita-ai\/(deepseek|moonshotai|qwen|zai-org|minimax|minimaxai|xiaomimimo)\//.test(model),
  );
  const byFamily = new Map<string, string[]>();
  for (const model of preferred) {
    const family = opencodeFamily(model);
    if (!family) continue;
    byFamily.set(family, [...(byFamily.get(family) ?? []), model]);
  }
  const order = [
    "deepseek-pro",
    "deepseek-flash",
    "glm",
    "kimi-code",
    "kimi",
    "qwen-max",
    "qwen-plus",
    "minimax",
    "mimo-pro",
    "fugu-ultra",
    "fugu",
  ];
  for (const family of order) addLatest(out, byFamily.get(family) ?? []);
  const connected = new Set(connectedProviderIds);
  for (const model of models) {
    const provider = model.slice(0, model.indexOf("/"));
    if (connected.has(provider) && !out.includes(model)) out.push(model);
  }
  return out.length ? out : models.slice(0, 16);
}

export function curateCodexModels(models: string[]): string[] {
  const out: string[] = [];
  const add = (model: string) => {
    if (models.includes(model) && !out.includes(model)) out.push(model);
  };

  // Codex' remote catalog can lag an account rollout: this box could launch
  // Astra while `codex debug models` still omitted it. Keep only entitlement-
  // proven local overrides ahead of discovery; removed legacy models remain
  // governed by the authoritative remote list.
  for (const model of CODEX_MODELS) {
    if (model === "gpt-6-astra") out.push(model);
    else add(model);
  }
  addLatest(out, models.filter((m) => /^gpt-\d/.test(m) && !m.includes("codex") && !m.includes("mini")));
  addLatest(out, models.filter((m) => /^gpt-\d/.test(m) && m.includes("mini")));
  addLatest(out, models.filter((m) => /^gpt-\d/.test(m) && m.includes("codex") && !m.includes("spark")));
  addLatest(out, models.filter((m) => m.includes("spark")));
  for (const fallback of CODEX_MODELS) if (!out.includes(fallback) && models.includes(fallback)) out.push(fallback);
  // Discovery is authoritative for what the account can run, and the parser
  // has already dropped `visibility: "hide"` entries — what reaches this point
  // is exactly what Codex' own picker shows. Two real drops came from relying
  // on the family filters above alone: `gpt-daybreak-blue-latest` carries no
  // version digits, so /^gpt-\d/ never matched it; and a release that ships
  // two families at one version (gpt-6.1-sol + gpt-6.1-luna) lost all but the
  // localeCompare winner of addLatest. Keep the remaining discovered slugs in
  // discovery order instead of deleting them.
  for (const model of models) if (!out.includes(model)) out.push(model);
  return out.length ? out : models;
}

/**
 * Muse Spark on the Codex harness (codex-muse.ts). `codex debug models` never
 * lists Meta's models, so they are appended after the OpenAI catalog — and only
 * while a Muse subscription credential is on the box, so the picker never
 * offers a model that would fail at launch.
 */
export function withCodexMuseModels(models: string[], museAvailable: boolean): string[] {
  if (!museAvailable) return models;
  const out = [...models];
  for (const model of CODEX_MUSE_MODELS) if (!out.includes(model)) out.push(model);
  return out;
}

function curateGrokModels(models: string[]): string[] {
  const out: string[] = [];
  const add = (model: string) => {
    if (models.includes(model) && !out.includes(model)) out.push(model);
  };

  for (const model of GROK_MODELS) add(model);
  addLatest(out, models.filter((m) => /^grok-\d/.test(m)));
  addLatest(out, models.filter((m) => /^grok-composer/.test(m)));
  addLatest(out, models.filter((m) => /^grok-build/.test(m)));
  for (const model of models) add(model);
  return out.length ? out : models;
}

/**
 * `fx models --json` returns the whole AI Gateway catalog — 228 ids on a plain
 * account, most of them non-coding models. Dumping that into a picker is worse
 * than useless, so lead with the curated slice, then keep the rest reachable
 * behind it in the order the gateway listed them.
 */
function curateFxModels(models: string[]): string[] {
  const out: string[] = [];
  const add = (model: string) => {
    if (models.includes(model) && !out.includes(model)) out.push(model);
  };

  for (const model of FX_MODELS) add(model);
  for (const model of models) add(model);
  return out.length ? out : models;
}

// Discovery already drops the contributor twins; this also guards a stale
// cache or a hand-typed id so the picker never carries one.
function curateMuseModels(models: string[]): string[] {
  const out = models.filter((model) => model !== "auto" && !model.endsWith("-contributor"));
  return out.length ? out : [...MUSE_MODELS];
}

function curateModels(
  agent: CodingAgentKind,
  models: string[],
  connectedProviderIds: readonly string[] = [],
): string[] {
  if (agent === "cursor") return curateCursorModels(models);
  if (agent === "opencode") return curateOpenCodeModels(models, connectedProviderIds);
  if (agent === "codex") return curateCodexModels(models);
  if (agent === "codex-aisdk") return withCodexMuseModels(curateCodexModels(models), Boolean(museSubscriptionKey()));
  if (agent === "grok") return curateGrokModels(models);
  if (agent === "fx") return curateFxModels(models);
  if (agent === "muse") return curateMuseModels(models);
  return models;
}

export function rawModelsForAgent(agent: CodingAgentKind): string[] {
  if (agent === "omg") return [...OMG_MODELS];
  const fallback = MODEL_OPTIONS[agent]?.models;
  const provider = readModelDiscoveryCacheSync()?.providers?.[agent];
  // A successful harness query is authoritative. Unioning it with the static
  // fallback kept removed providers (notably opencode-go) selectable forever,
  // even after the installed CLI said those providers did not exist.
  return discoveredModelsOrFallback(fallback, provider);
}

export function modelsForAgent(
  agent: CodingAgentKind,
  connectedProviderIds: readonly string[] = [],
): string[] {
  return curateModels(agent, rawModelsForAgent(agent), connectedProviderIds);
}

export function resolveModelForAgent(
  agent: CodingAgentKind,
  model: string | undefined,
  thinkingLevel?: string,
): string | undefined {
  if (!model) return undefined;
  if (agent !== "cursor" || model === "auto") return model;
  const raw = rawModelsForAgent("cursor");
  if (raw.includes(model)) return model;
  const requestedLevel = thinkingLevel ? CURSOR_LEVEL_ALIASES[thinkingLevel] ?? thinkingLevel : undefined;
  const variants = raw.map(parseCursorVariant).filter((item) => item.base === model);
  if (!variants.length) return model;
  const score = (item: CursorVariant) => {
    let value = item.fast ? 0 : 4;
    if (requestedLevel && item.level === requestedLevel) value += 100;
    if (!requestedLevel && !item.level) value += 80;
    if (!requestedLevel && item.level === "high") value += 60;
    if (requestedLevel === "xhigh" && item.level === "xhigh") value += 20;
    if (requestedLevel === "xhigh" && item.level === "max") value += 12;
    // Mirror of the above. Without it, asking for "max" on a family that stops
    // at xhigh (every cursor-grok build) matched nothing, left all variants tied
    // on 4, and handed back whichever the catalog happened to list first — which
    // is `-low`, the quietest possible downgrade of an explicit max request.
    if (requestedLevel === "max" && item.level === "xhigh") value += 12;
    if (requestedLevel === "high" && item.level === "medium") value += 8;
    if (!item.level) value += 2;
    return value;
  };
  return [...variants].sort((a, b) => score(b) - score(a))[0]?.raw ?? model;
}

export function thinkingLevelsForAgent(
  agent: string,
  model?: string,
): readonly string[] | null {
  if (agent === "opencode") {
    const variants = readModelDiscoveryCacheSync()?.providers?.opencode?.variants ?? {};
    if (model) return variants[model] ?? null;
    const levels = [...new Set(Object.values(variants).flat())];
    return levels.length ? levels : null;
  }
  // Devin expresses thinking level as a variant suffix on the family slug, so
  // the allowed vocabulary is the selected family's own variant set (from
  // discovery). Without a model, the union across discovered families.
  if (agent === "devin") {
    const levelsByModel =
      readModelDiscoveryCacheSync()?.providers?.devin?.thinkingLevelsByModel ?? {};
    if (model) {
      const levels = levelsByModel[model];
      if (levels?.length) return levels;
      // Unknown model (adaptive, private slugs): the router/CLI picks its own
      // level, so no vocabulary to validate against.
      return null;
    }
    const levels = [...new Set(Object.values(levelsByModel).flat())];
    return levels.length
      ? [...levels].sort(
          (a, b) =>
            DEVIN_LEVEL_ORDER.indexOf(a) - DEVIN_LEVEL_ORDER.indexOf(b),
        )
      : null;
  }
  // Hosted models differ per model: OpenRouter honours reasoning_effort for
  // some and has no control for others. See OMG_THINKING_LEVELS_BY_MODEL.
  if (agent === "omg") {
    if (model) return omgThinkingLevels(model);
    const levels = [...new Set(Object.values(OMG_THINKING_LEVELS_BY_MODEL).flat())];
    return levels.length ? levels : null;
  }
  if (agent === "claude" || agent === "aisdk") return CLAUDE_THINKING_LEVELS;
  // grok and pi drive their own CLIs with narrower vocabularies; offering more
  // hands the user a level that either kills the session or does nothing.
  if (agent === "grok") {
    // grok-4.5 is the last Grok Build id that still rejects xhigh with a hard
    // exit. 4.6 and 4.7 (and the 4.7 fast variant) accept it.
    if (model === "grok-4.5") return GROK_THINKING_LEVELS_NO_XHIGH;
    return GROK_THINKING_LEVELS;
  }
  if (agent === "pi") return PI_THINKING_LEVELS;
  if (agent === "jcode") return JCODE_THINKING_LEVELS;
  if (agent === "zcode") return ZCODE_THINKING_LEVELS;
  if (agent === "codex" || agent === "codex-aisdk") return CODEX_THINKING_LEVELS;
  if (agent === "cursor") return CURSOR_THINKING_LEVELS;
  if (agent === "muse") return MUSE_THINKING_LEVELS;
  if (agent === "antigravity") {
    // Discovery (`agy models`) lists the level each model's plan actually
    // offers. Offering the full Google vocabulary made the picker hand out
    // Extra and Max to plans whose models stop at High, which agy then refuses
    // to apply and the session silently runs on the account default.
    const variants = readModelDiscoveryCacheSync()?.providers?.antigravity?.variants;
    if (variants) return antigravityLevelsFor(variants, model);
    return ANTIGRAVITY_THINKING_LEVELS;
  }
  return null;
}

/**
 * The levels one Antigravity model offers, from discovery's per-model `variants`.
 * "default" carries the plan-default family's levels for the model that names no
 * family yet. An observed empty list (`[]`) means the account offered no
 * Thinking option for that model: hide the knob rather than fall back. A model
 * id outside the cache is unobserved, so it offers nothing either.
 */
export function antigravityLevelsFor(
  variants: Record<string, string[]>,
  model?: string,
): readonly string[] | null {
  if (model) return variants[model] ?? null;
  const union = [...new Set(Object.values(variants).flat())];
  return union.length ? union : null;
}

/**
 * Agents whose "connected" state means A PERSON SIGNED THIS BOX IN, which is
 * what the hosted-visitor guard is really asking about.
 *
 * `opencode` belongs here, and leaving it out was a real bug. Someone who pays
 * for OpenCode Go and uses nothing else connected their key, saw
 * `opencode-go: connected`, and still got the free Zen tier forever — because
 * this set decided the box was anonymous. The paid models they were being
 * billed for never appeared. It looked like a stale catalog and was not: the
 * catalog had all 23, and this gate dropped them.
 *
 * It hid behind the fact that most boxes have Claude or Codex signed in too,
 * so the gate passed for the wrong reason and the bug only showed on a box
 * with OpenCode alone.
 *
 * This does NOT weaken the second gate. `openCodeConnectedFrom` still decides
 * whether OpenCode itself can reach a paid provider, so a Claude account
 * cannot unlock opencode-go/* on a box OpenCode was never signed into — see
 * the test that pins exactly that.
 */
const ACCOUNT_OWNED_AGENT_KEYS = new Set<CodingAgentKind>([
  "claude",
  "aisdk",
  "codex",
  "codex-aisdk",
  "opencode",
]);

/** Prefixes that gate a pi model behind a sign-in, from pi-auth's provider list. */
const PI_GATED_PROVIDER_IDS = new Set<string>(PI_AUTH_PROVIDER_IDS);

export function hasConnectedModelAccount(codingAgents: CodingAgentInfo[]): boolean {
  return codingAgents.some(
    (agent) =>
      ACCOUNT_OWNED_AGENT_KEYS.has(agent.key) &&
      agent.status.accountConnected === true,
  );
}

/**
 * pi's connected providers, as the coding-agent status reports them. Passed
 * separately from `accountConnected` because pi is the one agent where "signed
 * in" is per provider rather than one account for the whole kind.
 */
export type PiProviderState = { id: string; connected: boolean };

function piProvidersFrom(codingAgents: CodingAgentInfo[]): PiProviderState[] {
  return codingAgents.find((agent) => agent.key === "pi")?.status.providers ?? [];
}

/**
 * Whether OpenCode itself holds a credential on this box.
 *
 * Separate from `hasConnectedModelAccount` on purpose. That one answers "is
 * this box's owner signed in anywhere", which is the hosted-visitor guard; it
 * says nothing about whether `opencode` can reach a paid provider. Gating the
 * OpenCode picker on it alone meant connecting a *Claude* account unlocked the
 * whole OpenCode catalog — openai/* and opencode-go/* included — on a box whose
 * OpenCode had never been signed into, so every one of those models was offered
 * and then failed at launch, while the free Zen models it could actually run
 * were pushed off the list.
 */
function openCodeConnectedFrom(codingAgents: CodingAgentInfo[]): boolean {
  return codingAgents.find((agent) => agent.key === "opencode")?.status.accountConnected === true;
}

function openCodeProvidersFrom(codingAgents: CodingAgentInfo[]): string[] {
  return (codingAgents.find((agent) => agent.key === "opencode")?.status.providers ?? [])
    .filter((provider) => provider.connected)
    .map((provider) => provider.id);
}

/** Models the current user can honestly launch from the picker. */
export function accessibleModelsForAgent(
  key: CodingAgentKind,
  models: string[],
  accountConnected: boolean,
  piProviders: readonly PiProviderState[] = [],
  openCodeConnected = false,
): string[] {
  if (key === "pi") {
    // Every pi model belongs to a provider: a `<providerId>/` prefix names it,
    // and everything else — including Anthropic's own slashed custom ids like
    // deepseek/deepseek-v4-flash — belongs to Anthropic. Offer a model only
    // when its provider is signed in, or picking pi after connecting just
    // ChatGPT would default to `sonnet` and launch against Anthropic with no
    // Anthropic credential at all.
    const connected = new Set(piProviders.filter((p) => p.connected).map((p) => p.id));
    const reachable = models.filter((model) => {
      const slash = model.indexOf("/");
      const prefix = slash > 0 ? model.slice(0, slash) : null;
      if (prefix && PI_GATED_PROVIDER_IDS.has(prefix)) return connected.has(prefix);
      return connected.has("anthropic");
    });
    // With nothing connected pi is already reported as unconfigured and gets
    // filtered out of the composer; show its default list rather than an empty
    // picker for the surfaces that render it anyway.
    return reachable.length ? reachable : models.filter((model) => !model.includes("/"));
  }
  if (key !== "opencode") return models;
  // Both gates have to pass. The account gate keeps a hosted box anonymous
  // until its owner signs in; the OpenCode gate keeps us from advertising
  // providers this box has no credential for. A cached catalog outlives the
  // credential that produced it, so the second one is not implied by the first.
  if (accountConnected && openCodeConnected) return models;
  const anonymous = models.filter((model) => /^opencode\/.+-free$/.test(model));
  return anonymous.length ? anonymous : [...OPENCODE_MODELS];
}

export function defaultModelForCatalogItem(
  key: CodingAgentKind,
  models: string[],
  /** True only when the full OpenCode catalog is on offer — see the gates above. */
  fullOpenCodeCatalog: boolean,
): string {
  if (key === "opencode" && !fullOpenCodeCatalog) {
    // Discovery lists the free tier in catalog order, and that order put a
    // retired model in front of every anonymous box. Launch the best free
    // model discovery offers; the first free entry is only the fallback for
    // a catalog that carries none of the preferred ones.
    const preferred = PREFERRED_FREE_OPENCODE_MODELS.find((model) => models.includes(model));
    if (preferred) return preferred;
    const free = models.find((model) => /^opencode\/.+-free$/.test(model) && !RETIRED_OPENCODE_MODELS.has(model));
    if (free) return free;
  }
  // Muse: discovery lists the catalog newest release first, and the newest
  // muse-spark is the one to launch — never a pinned id that ages.
  if (key === "muse") return models[0] ?? MODEL_OPTIONS.muse.defaultModel;
  return models.includes(MODEL_OPTIONS[key].defaultModel)
    ? MODEL_OPTIONS[key].defaultModel
    : models[0] ?? MODEL_OPTIONS[key].defaultModel;
}

/** Resolve the current default from the same catalog the picker renders. */
export function defaultModelForAgent(
  key: CodingAgentKind,
  codingAgents: CodingAgentInfo[] = [],
): string {
  const accountConnected = hasConnectedModelAccount(codingAgents);
  const openCodeConnected = openCodeConnectedFrom(codingAgents);
  const openCodeProviders = openCodeProvidersFrom(codingAgents);
  return defaultModelForCatalogItem(
    key,
    accessibleModelsForAgent(
      key,
      modelsForAgent(key, key === "opencode" ? openCodeProviders : []),
      accountConnected,
      piProvidersFrom(codingAgents),
      openCodeConnected,
    ),
    accountConnected && openCodeConnected,
  );
}

export function listModelCatalog(codingAgents: CodingAgentInfo[] = []): ModelCatalogItem[] {
  const configured = new Map(codingAgents.map((agent) => [agent.key, agent]));
  const accountConnected = hasConnectedModelAccount(codingAgents);
  const openCodeConnected = openCodeConnectedFrom(codingAgents);
  const openCodeProviders = openCodeProvidersFrom(codingAgents);
  const piProviders = piProvidersFrom(codingAgents);
  return MODEL_CATALOG_KEYS.map((key) => {
    const status = configured.get(key);
    const models = accessibleModelsForAgent(
      key,
      modelsForAgent(key, key === "opencode" ? openCodeProviders : []),
      accountConnected,
      piProviders,
      openCodeConnected,
    );
    // Codex-family capability metadata rides along verbatim from discovery
    // (codex-aisdk is mirrored from codex at refresh time). No entry when the
    // cache carries none: the picker then advertises no cyber program.
    const modelCapabilities =
      key === "codex" || key === "codex-aisdk"
        ? readModelDiscoveryCacheSync()?.providers?.[key]?.modelCapabilities
        : undefined;
    // Devin's levels come from discovery (the family's variant suffixes),
    // keyed by the exact model id the picker shows.
    const devinLevels = key === "devin"
      ? readModelDiscoveryCacheSync()?.providers?.devin?.thinkingLevelsByModel
      : undefined;
    // Hosted omg models carry their own per-model vocabulary (0.6.82).
    const perModelLevels = key === "opencode" || key === "omg" || key === "grok" || key === "antigravity";
    const thinkingLevelsByModel = perModelLevels
      ? Object.fromEntries(
          models.flatMap((model) => {
            const levels = thinkingLevelsForAgent(key, model);
            // Antigravity records an observed empty list too: it is a real
            // answer ("no knob"). The other per-model agents keep their old
            // rule, which drops anything empty.
            return levels && (levels.length || key === "antigravity")
              ? [[model, [...levels]] as [string, string[]]]
              : [];
          }),
        )
      : key === "devin"
        ? devinLevels
        : undefined;
    const thinkingLevels = perModelLevels
      ? [...new Set(Object.values(thinkingLevelsByModel ?? {}).flat())]
      : key === "devin"
        ? ["none", "low", "medium", "high", "xhigh", "max"]
        : [...(thinkingLevelsForAgent(key) ?? [])];
    return {
      key,
      label: LABELS[key],
      defaultModel: defaultModelForCatalogItem(key, models, accountConnected && openCodeConnected),
      models,
      thinkingLevels,
      ...(thinkingLevelsByModel && Object.keys(thinkingLevelsByModel).length
        ? { thinkingLevelsByModel }
        : {}),
      ...(modelCapabilities && Object.keys(modelCapabilities).length
        ? { modelCapabilities }
        : {}),
      session: key !== "claude" && key !== "codex",
      auto: (AUTO_AGENT_BACKENDS as readonly string[]).includes(key),
      visible: status?.visible,
      configured: status?.status.configured,
    };
  });
}

export type AgentBrowserTree = {
  models: ModelCatalogItem[];
  skills: SkillCatalogItem[];
  insightAgents: Array<{
    name: string;
    title: string;
    enabled: boolean;
    inputs: string[];
    skills: string[];
    path: string;
  }>;
  autoAgents: Array<{
    id: string;
    name: string;
    enabled: boolean;
    backend: AutoAgentBackend;
    model?: string;
    schedule: string;
    cwd?: string;
    skills: string[];
    lastRunAt?: number;
  }>;
  runtimeSessions: Array<{
    sessionId: string;
    nativeSessionId?: string | null;
    title: string;
    agent: string;
    model?: string | null;
    project: string;
    parentSessionId?: string | null;
    parentNativeSessionId?: string | null;
    parentAgent?: string | null;
    spawnedBy?: string | null;
    busy?: boolean;
  }>;
  groups: {
    providers: Array<{
      key: string;
      label: string;
      defaultModel: string;
      models: string[];
      autoAgents: string[];
      insightAgents: string[];
    }>;
    skills: Array<{
      trigger: string;
      source: string;
      autoAgents: string[];
      insightAgents: string[];
    }>;
    runtimeParents: Array<{
      parentSessionId: string;
      children: string[];
    }>;
  };
};

function skillRefs(text: string, skills: SkillCatalogItem[]): string[] {
  const refs = new Set<string>();
  for (const skill of skills) {
    const escaped = skill.trigger.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (new RegExp(`\\$${escaped}(?=\\s|$|[.,;:)\\]])`).test(text)) refs.add(skill.trigger);
  }
  return [...refs].sort((a, b) => a.localeCompare(b));
}

export function buildAgentBrowserTree(input: {
  skills: SkillCatalogItem[];
  insightAgents: Agent[];
  autoAgents: AutoAgent[];
  codingAgents?: CodingAgentInfo[];
  sessions?: Session[];
}): AgentBrowserTree {
  const models = listModelCatalog(input.codingAgents);
  const insightAgents = input.insightAgents.map((agent) => ({
    name: agent.name,
    title: agent.frontmatter.title ?? agent.name,
    enabled: agent.frontmatter.enabled !== false,
    inputs: (agent.frontmatter.inputs ?? []).map((item) => item.kind),
    skills: skillRefs(agent.raw, input.skills),
    path: agent.filePath,
  }));
  const autoAgents = input.autoAgents.map((agent) => ({
    id: agent.id,
    name: agent.name,
    enabled: agent.enabled,
    backend: (agent.agent ?? "aisdk") as AutoAgentBackend,
    model: agent.model,
    schedule: agent.schedule,
    cwd: agent.cwd,
    skills: skillRefs(agent.prompt, input.skills),
    lastRunAt: agent.lastRunAt,
  }));
  const runtimeSessions = (input.sessions ?? [])
    .filter((session) => !!session.sessionId)
    .map((session) => ({
      sessionId: session.sessionId!,
      nativeSessionId: session.nativeSessionId,
      title: session.title,
      agent: session.agent,
      model: session.model,
      project: session.project,
      parentSessionId: session.parentSessionId,
      parentNativeSessionId: session.parentNativeSessionId,
      parentAgent: session.parentAgent,
      spawnedBy: session.spawnedBy,
      busy: session.busy,
    }));
  const childrenByParent = new Map<string, string[]>();
  for (const session of runtimeSessions) {
    const parent = session.parentSessionId ?? session.parentNativeSessionId;
    if (!parent) continue;
    childrenByParent.set(parent, [...(childrenByParent.get(parent) ?? []), session.sessionId]);
  }
  return {
    models,
    skills: input.skills,
    insightAgents,
    autoAgents,
    runtimeSessions,
    groups: {
      providers: models.map((model) => ({
        key: model.key,
        label: model.label,
        defaultModel: model.defaultModel,
        models: model.models,
        autoAgents: autoAgents
          .filter((agent) => agent.backend === model.key)
          .map((agent) => agent.id),
        insightAgents: insightAgents
          .filter((agent) => agent.title.toLowerCase().includes(model.label.toLowerCase()))
          .map((agent) => agent.name),
      })),
      skills: input.skills.map((skill) => ({
        trigger: skill.trigger,
        source: skill.source,
        autoAgents: autoAgents
          .filter((agent) => agent.skills.includes(skill.trigger))
          .map((agent) => agent.id),
        insightAgents: insightAgents
          .filter((agent) => agent.skills.includes(skill.trigger))
          .map((agent) => agent.name),
      })),
      runtimeParents: [...childrenByParent.entries()].map(([parentSessionId, children]) => ({
        parentSessionId,
        children,
      })),
    },
  };
}

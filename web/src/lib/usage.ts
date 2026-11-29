/**
 * Client for the usage API.
 *
 * The server exposes each usage source separately — one entry per connected
 * Claude account, plus one per other provider — so the UI never blocks the fast
 * sources behind the slow ones. `useUsageFeed` fetches the (network-free)
 * directory first, then every source in parallel, publishing each as it lands.
 * `useProviderUsage` pulls a single source for surfaces that only show one ring.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/lib/omg-client";

export type UsageWindow = {
  label: string;
  pct: number | null;
  resetsAt: number | null;
};

/**
 * The model a window is scoped to, or null for an account-wide window. Claude
 * reports a separate weekly allowance per premium model as "7 day · Fable".
 * Read from the label because both usage folds rebuild windows by label.
 */
export function windowModel(label: string): string | null {
  const match = /^7 day · (.+)$/i.exec(label.trim());
  return match ? match[1]!.trim() : null;
}

/**
 * The quota pool a window belongs to, or null when the source has one pool.
 * Antigravity reports two: "Gemini Weekly" / "Gemini 5 hr" for its own models
 * and "Claude/GPT Weekly" / "Claude/GPT 5 hr" for the third-party ones.
 */
export function windowGroup(label: string): string | null {
  const match = /^(.+) (?:weekly|5 hr)$/i.exec(label.trim());
  return match ? match[1]!.trim() : null;
}

const THIRD_PARTY = /claude|gpt|opus|sonnet/i;

/** True when a model- or pool-scoped window counts for the selected model id or label. */
export function windowAppliesToModel(label: string, model?: string | null): boolean {
  const group = windowGroup(label);
  if (group) {
    // Antigravity work runs on Gemini unless a Claude/GPT model is chosen, so
    // each pool only counts for its own models. Without a model: the Gemini pool.
    return THIRD_PARTY.test(group) === Boolean(model && THIRD_PARTY.test(model));
  }
  const scoped = windowModel(label);
  if (!scoped) return true;
  return Boolean(model && model.toLowerCase().includes(scoped.toLowerCase()));
}

export type UsageProviderRef = {
  /** Stable per-source id — "codex", or "claude:<accountId>". */
  id: string;
  /** Provider family, which is what maps to an agent icon. */
  kind: string;
  label: string;
  accountId?: string;
  accountLabel?: string;
  accountNumber?: number;
};

export type RateLimitResetCredit = {
  id: string | null;
  resetType: string | null;
  status: string | null;
  grantedAt: number | null;
  expiresAt: number | null;
  title: string | null;
  description: string | null;
};

export type RateLimitResetCredits = {
  availableCount: number;
  /** null means the provider supplied a count but no per-credit expiry rows. */
  credits: RateLimitResetCredit[] | null;
};

export type ProviderUsage = UsageProviderRef & {
  available: boolean;
  plan?: string | null;
  note?: string;
  windows?: UsageWindow[];
  resetCredits?: RateLimitResetCredits;
};

/**
 * Fold several accounts of one provider family into a single usage reading.
 *
 * Percentages are NOT additive: two accounts at 50% have used half of the pair's
 * combined capacity, not all of it. So the fold is a MEAN — with every account
 * on the same plan, `sum(pct) / n` is exactly "how much of everything you own is
 * spent", which is the number a fleet view is actually asking for. (Anthropic's
 * usage API reports a utilization percentage and no quota size, so accounts on
 * different plan tiers get weighted equally; that is the one case where this
 * reads slightly off, and there is no data available to correct it.)
 *
 * Three details that would each quietly corrupt the total:
 *  - Windows are matched by LABEL, never by index — an account that failed
 *    mid-flight has no windows at all, and pairing "5 hr" against "7 day" would
 *    be silent nonsense.
 *  - Only accounts that actually reported count toward the denominator.
 *    Averaging in an expired token as 0% would read as free headroom, which is
 *    the most dangerous possible direction to be wrong in.
 *  - Reset times are not averaged — a mean of two clock times is meaningless.
 *    The fleet resets when its SOONEST window resets.
 */
export function mergeProviderUsage(
  members: (ProviderUsage | null)[],
  base: UsageProviderRef,
): ProviderUsage {
  const live = members.filter(
    (m): m is ProviderUsage => m != null && m.available && (m.windows?.length ?? 0) > 0,
  );
  if (!live.length) {
    const note = members.find((m) => m?.note)?.note;
    return { ...base, available: false, ...(note ? { note } : {}) };
  }

  const byLabel = new Map<string, { sum: number; n: number; resetsAt: number | null }>();
  const order: string[] = [];
  for (const member of live) {
    for (const window of member.windows ?? []) {
      let slot = byLabel.get(window.label);
      if (!slot) {
        slot = { sum: 0, n: 0, resetsAt: null };
        byLabel.set(window.label, slot);
        order.push(window.label);
      }
      if (typeof window.pct === "number" && Number.isFinite(window.pct)) {
        // Clamp per account before folding, matching how the server ranks
        // accounts — one over-100 reading must not drag the whole mean up.
        slot.sum += Math.max(0, Math.min(100, window.pct));
        slot.n += 1;
      }
      if (window.resetsAt != null && (slot.resetsAt == null || window.resetsAt < slot.resetsAt)) {
        slot.resetsAt = window.resetsAt;
      }
    }
  }

  const windows: UsageWindow[] = order.map((label) => {
    const slot = byLabel.get(label)!;
    return {
      label,
      pct: slot.n ? slot.sum / slot.n : null,
      resetsAt: slot.resetsAt,
    };
  });

  // "2 of 3 accounts" beats silently averaging fewer than the user can see.
  const missing = members.length - live.length;
  return {
    ...base,
    available: true,
    windows,
    ...(missing > 0
      ? { note: `${live.length} of ${members.length} accounts reporting` }
      : {}),
  };
}

function providerPath(id: string, force: boolean): string {
  return `/api/usage/${encodeURIComponent(id)}${force ? "?force=1" : ""}`;
}

const PROVIDER_CACHE_TTL_MS = 30_000;
const providerCache = new Map<string, { at: number; data: ProviderUsage }>();
const providerInflight = new Map<string, Promise<ProviderUsage>>();

export async function fetchProviderUsage(
  id: string,
  force = false,
): Promise<ProviderUsage> {
  if (!force) {
    const hit = providerCache.get(id);
    if (hit && Date.now() - hit.at < PROVIDER_CACHE_TTL_MS) return hit.data;
    const pending = providerInflight.get(id);
    if (pending) return pending;
  }
  const run = api<{ provider: ProviderUsage }>(providerPath(id, force))
    .then((payload) => {
      providerCache.set(id, { at: Date.now(), data: payload.provider });
      return payload.provider;
    })
    .finally(() => {
      if (providerInflight.get(id) === run) providerInflight.delete(id);
    });
  providerInflight.set(id, run);
  return run;
}

export type ResetConsumeOutcome =
  | "reset"
  | "nothingToReset"
  | "noCredit"
  | "alreadyRedeemed"
  | "cooldown"
  | "unavailable";

/** Redeem one banked reset. Claude sources go through claude.ai; the rest is Codex. */
export async function consumeBankedReset(
  creditId: string,
  idempotencyKey: string,
  source: { kind: string; id: string } = { kind: "codex", id: "codex" },
): Promise<{ outcome: ResetConsumeOutcome; provider: ProviderUsage }> {
  const claude = source.kind === "claude";
  return api(claude ? "/api/usage/claude/reset-credit" : "/api/usage/codex/reset-credit", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(
      claude ? { providerId: source.id, creditId, idempotencyKey } : { creditId, idempotencyKey },
    ),
  });
}

// The directory is derived from local files only, but it's still a round-trip,
// and the composer asks for it every time it opens. A short memo keeps opening
// the composer free while staying current enough to notice a new account.
const DIRECTORY_TTL_MS = 20_000;
let directoryCache: { at: number; refs: UsageProviderRef[] } | null = null;
let directoryInflight: Promise<UsageProviderRef[]> | null = null;

export async function fetchUsageProviders(force = false): Promise<UsageProviderRef[]> {
  if (!force) {
    if (directoryCache && Date.now() - directoryCache.at < DIRECTORY_TTL_MS)
      return directoryCache.refs;
    if (directoryInflight) return directoryInflight;
  }
  const run = api<{ providers: UsageProviderRef[] }>("/api/usage/providers")
    .then((payload) => {
      const refs = payload.providers ?? [];
      directoryCache = { at: Date.now(), refs };
      return refs;
    })
    .finally(() => {
      if (directoryInflight === run) directoryInflight = null;
    });
  directoryInflight = run;
  return run;
}

/** Forget the memoized directory — call after adding or removing an account. */
export function invalidateUsageProviders(): void {
  directoryCache = null;
}

/**
 * Which usage provider family backs a given agent kind. The ai-sdk variants
 * share the underlying provider account with their CLI counterpart.
 */
export function usageProviderKind(agent: string): string {
  if (agent === "aisdk") return "claude";
  if (agent === "codex-aisdk") return "codex";
  return agent;
}

/** The source that should back a composer showing `agent` on `accountId`. */
export function matchUsageProvider<T extends UsageProviderRef>(
  refs: T[],
  agent: string,
  accountId?: string | null,
): T | null {
  return matchUsageProviders(refs, agent, accountId)[0] ?? null;
}

/**
 * The usage sources behind a composer selection.
 *
 * A pinned account resolves to that source. An account-less selection normally
 * keeps the historical first-source behavior, but callers can request every
 * source in the family for an Auto / combined account selection.
 */
export function matchUsageProviders<T extends UsageProviderRef>(
  refs: T[],
  agent: string,
  accountId?: string | null,
  combineAccounts = false,
): T[] {
  const kind = usageProviderKind(agent);
  const ofKind = refs.filter((ref) => ref.kind === kind);
  if (!ofKind.length) return [];
  if (accountId) {
    const exact = ofKind.find((ref) => ref.accountId === accountId);
    if (exact) return [exact];
  }
  return combineAccounts ? ofKind : ofKind.slice(0, 1);
}

export type UsageFeed = {
  /** Known sources, in display order — available before any usage resolves. */
  refs: UsageProviderRef[] | null;
  /** Resolved usage, in ref order. Grows as individual sources land. */
  providers: ProviderUsage[];
  /** True until every source has answered (or failed). */
  loading: boolean;
  /** True while a refresh is in flight, even with results already on screen. */
  refreshing: boolean;
  error: string | null;
  refresh: () => void;
};

/**
 * Every usage source, resolved independently. `enabled: false` keeps the hook
 * inert so a closed overlay costs nothing.
 */
export function useUsageFeed({
  enabled = true,
  refreshMs = 0,
}: { enabled?: boolean; refreshMs?: number } = {}): UsageFeed {
  const [refs, setRefs] = useState<UsageProviderRef[] | null>(null);
  const [resolved, setResolved] = useState<Record<string, ProviderUsage>>({});
  const [pending, setPending] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [settled, setSettled] = useState(false);
  // Only the newest load may write state — a refresh landing after a slower
  // earlier one must not resurrect its results.
  const generation = useRef(0);

  const load = useCallback(
    async (force: boolean) => {
      const gen = ++generation.current;
      setPending((n) => n + 1);
      try {
        // agentbox: verboden Muse en niet-gebruikte Grok niet onnodig op elke boot pollen (~3,6 s winst).
        const directory = (await fetchUsageProviders(force)).filter((ref) => ref.kind !== "muse");
        if (generation.current !== gen) return;
        setRefs(directory);
        setError(null);
        // Drop entries for sources that no longer exist (a removed account).
        const live = new Set(directory.map((ref) => ref.id));
        setResolved((current) =>
          Object.fromEntries(Object.entries(current).filter(([id]) => live.has(id))),
        );
        await Promise.all(
          directory.map(async (ref) => {
            try {
              const provider = await fetchProviderUsage(ref.id, force);
              if (generation.current !== gen) return;
              // Publish each source the moment it lands rather than waiting for
              // the slowest one, so fast providers paint immediately.
              setResolved((current) => ({ ...current, [ref.id]: provider }));
            } catch {
              if (generation.current !== gen) return;
              setResolved((current) => ({
                ...current,
                [ref.id]: { ...ref, available: false, note: "Couldn't read usage" },
              }));
            }
          }),
        );
      } catch (e) {
        if (generation.current !== gen) return;
        setError(e instanceof Error ? e.message : "Couldn't load usage");
      } finally {
        if (generation.current === gen) setSettled(true);
        setPending((n) => n - 1);
      }
    },
    [],
  );

  useEffect(() => {
    if (!enabled) return;
    void load(false);
  }, [enabled, load]);

  useEffect(() => {
    if (!enabled || !refreshMs) return;
    const timer = window.setInterval(() => void load(false), refreshMs);
    return () => window.clearInterval(timer);
  }, [enabled, load, refreshMs]);

  const providers = useMemo(
    () =>
      (refs ?? [])
        .map((ref) => resolved[ref.id])
        .filter((provider): provider is ProviderUsage => Boolean(provider)),
    [refs, resolved],
  );

  const refresh = useCallback(() => void load(true), [load]);

  return {
    refs,
    providers,
    loading: !settled && !error,
    refreshing: pending > 0,
    error,
    refresh,
  };
}

/**
 * A single source, for surfaces that show one ring (the composer). Resolves the
 * id from the agent + Claude account so switching accounts re-reads that
 * account's own limits.
 */
export function useProviderUsage({
  agent,
  accountId,
  combineAccounts = false,
  enabled = true,
}: {
  agent: string;
  accountId?: string | null;
  combineAccounts?: boolean;
  enabled?: boolean;
}): { usage: ProviderUsage | null; loading: boolean } {
  const [usage, setUsage] = useState<ProviderUsage | null>(null);
  const [loading, setLoading] = useState(false);
  const generation = useRef(0);

  useEffect(() => {
    if (!enabled) {
      setUsage(null);
      return;
    }
    const gen = ++generation.current;
    setUsage(null);
    setLoading(true);
    void (async () => {
      try {
        const refs = await fetchUsageProviders();
        if (generation.current !== gen) return;
        const matches = matchUsageProviders(refs, agent, accountId, combineAccounts);
        if (!matches.length) {
          setUsage(null);
          return;
        }
        const provider =
          matches.length === 1
            ? await fetchProviderUsage(matches[0].id)
            : mergeProviderUsage(
                await Promise.all(
                  matches.map(async (ref) => {
                    try {
                      return await fetchProviderUsage(ref.id);
                    } catch {
                      return { ...ref, available: false, note: "Couldn't read usage" };
                    }
                  }),
                ),
                {
                  id: `${usageProviderKind(agent)}:all`,
                  kind: usageProviderKind(agent),
                  label: usageProviderKind(agent).replace(/^./, (letter) => letter.toUpperCase()),
                },
              );
        if (generation.current !== gen) return;
        setUsage(provider);
      } catch {
        if (generation.current === gen) setUsage(null);
      } finally {
        if (generation.current === gen) setLoading(false);
      }
    })();
  }, [agent, accountId, combineAccounts, enabled]);

  return { usage, loading };
}

/**
 * agentbox: limieten als "hoeveel heb ik nog over", per agent.
 *
 * The API reports `pct` as percent USED (see mergeProviderUsage in lib/usage).
 * Everything here shows what is LEFT: 100 - pct. A window that reported no
 * number (`pct: null`) shows a dash, never "100% over"; reading a missing
 * number as free headroom is the dangerous direction to be wrong in.
 */
import { cn } from "@/lib/utils";
import { agentIconSrc } from "@/lib/session-ui";
import { useEffect, useState } from "react";
import { useUsageFeed, windowAppliesToModel, windowGroup, windowModel, type ProviderUsage, type UsageWindow } from "@/lib/usage";

export type GpuSessionSummary = {
  name: string;
  gpu: string;
  shape?: string;
};

export type GpuStatus = {
  checked_at: string | null;
  balance: number | null;
  rate_per_hr: number;
  active_count: number;
  sessions: GpuSessionSummary[];
  hours_left_current?: number | null;
  hours_left_l4?: number | null;
  hours_left_t4?: number | null;
  today_sessions?: number;
  today_duration_s?: number;
  today_estimated_units?: number;
  today_measured_units?: number | null;
};

const GPU_STAND_KEY = "agentbox:gpu-status-stand";
const GPU_REF_UNITS = 3000;

export type ApiCreditsProvider = {
  id: string;
  kind: string;
  label: string;
  org: string;
  monthly_grant_usd: number;
  spent_usd: number;
  remaining_usd: number;
  pct_used: number;
  pct_left: number;
  budget_guard_usd: number;
  rollover: boolean;
  resets_at: number | null;
  expires_at: number | null;
  status: "active" | "claimed_needs_key" | "claimed_needs_prepay" | string;
  source: string;
  ledger_calls_cycle?: number;
  note?: string;
};

export type ApiCreditsStatus = {
  available?: boolean;
  checked_at: string | null;
  checked_at_ms?: number;
  total_grant_usd: number;
  total_spent_usd: number;
  total_remaining_usd: number;
  total_pct_left: number;
  active_count: number;
  providers: ApiCreditsProvider[];
};

const API_CREDITS_STAND_KEY = "agentbox:api-credits-stand";

function leesApiCreditsStand(): ApiCreditsStatus | null {
  try {
    const raw = JSON.parse(localStorage.getItem(API_CREDITS_STAND_KEY) || "null") as { data?: ApiCreditsStatus; at?: number } | null;
    if (raw?.data && typeof raw.at === "number" && Date.now() - raw.at < STAND_MAX_MS) {
      return raw.data;
    }
  } catch { /* privé */ }
  return null;
}

export function useApiCredits(enabled: boolean): { data: ApiCreditsStatus | null; refreshing: boolean; refresh: () => void } {
  const [data, setData] = useState<ApiCreditsStatus | null>(() => leesApiCreditsStand());
  const [refreshing, setRefreshing] = useState(false);

  const load = async (force = false) => {
    if (force) setRefreshing(true);
    try {
      const res = await fetch(`/api/usage/api-credits${force ? "?force=1" : ""}`, { cache: "no-store" });
      if (!res.ok) return;
      const json = (await res.json()) as ApiCreditsStatus;
      if (json && Array.isArray(json.providers) && json.providers.length > 0) {
        setData(json);
        try { localStorage.setItem(API_CREDITS_STAND_KEY, JSON.stringify({ data: json, at: Date.now() })); } catch { /* privé */ }
      }
    } catch { /* stil */ } finally {
      if (force) setRefreshing(false);
    }
  };

  useEffect(() => {
    if (!enabled) return;
    void load(false);
    const timer = window.setInterval(() => { if (!document.hidden) void load(false); }, 60_000);
    return () => { window.clearInterval(timer); };
  }, [enabled]);

  return { data, refreshing, refresh: () => { void load(true); } };
}

function formatUsd(v: number): string {
  const opts = Math.abs(v - Math.round(v)) < 0.005
    ? { minimumFractionDigits: 0, maximumFractionDigits: 0 }
    : { minimumFractionDigits: 2, maximumFractionDigits: 2 };
  return `$${v.toLocaleString("nl-NL", opts)}`;
}

function formatDateShort(ms: number | null): string {
  if (!ms) return "";
  const d = new Date(ms);
  return d.toLocaleDateString("nl-NL", { day: "numeric", month: "short" });
}

function apiCreditStatusBadge(status: string): { label: string; cls: string } {
  if (status === "active") return { label: "actief", cls: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400" };
  if (status === "claimed_needs_key") return { label: "key nodig", cls: "bg-amber-500/15 text-amber-700 dark:text-amber-400" };
  if (status === "claimed_needs_prepay") return { label: "prepay nodig", cls: "bg-amber-500/15 text-amber-700 dark:text-amber-400" };
  return { label: status, cls: "bg-secondary text-muted-foreground" };
}

function ApiCoinsIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={cn("text-muted-foreground", className)}
    >
      <circle cx="12" cy="12" r="9" />
      <path d="M14.8 9a2.5 2.5 0 0 0-2.3-1.5h-1a2 2 0 0 0 0 4h1a2 2 0 0 1 0 4h-1A2.5 2.5 0 0 1 9.2 14" />
      <path d="M12 6v1.5M12 16.5V18" />
    </svg>
  );
}

/** Volledige kaart voor de /usage-pagina met maandelijks gratis API-credits per provider. */
export function ApiCreditsSection() {
  const { data, refreshing, refresh } = useApiCredits(true);
  if (!data || !data.providers.length) return null;
  return (
    <section className="space-y-2" data-agentbox-api-credits-section>
      <div className="flex items-center justify-between px-4">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          API credits · {formatUsd(data.total_remaining_usd)} / {formatUsd(data.total_grant_usd)} over
        </h2>
        <button
          type="button"
          onClick={refresh}
          disabled={refreshing}
          className="text-xs text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50"
        >
          {refreshing ? "Verversen…" : "Ververs"}
        </button>
      </div>
      <div className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card/40">
        {data.providers.map((p) => {
          const badge = apiCreditStatusBadge(p.status);
          const expiryLabel = p.rollover
            ? (p.expires_at ? `geldig t/m ${formatDateShort(p.expires_at)}` : "")
            : (p.expires_at ? `vervalt ${formatDateShort(p.expires_at)}` : "");
          return (
            <div key={p.id} className="flex flex-col gap-2 px-4 py-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span className="flex size-7 items-center justify-center rounded-[7px] border border-border bg-background">
                    <img src={agentIconSrc(p.kind)} alt="" className="size-4" />
                  </span>
                  <span className="text-sm font-medium">{p.label}</span>
                  <span className={cn("rounded-full px-2 py-0.5 text-[10px] font-medium", badge.cls)}>
                    {badge.label}
                  </span>
                </div>
                <span className="text-xs font-medium tabular-nums text-foreground">
                  {formatUsd(p.remaining_usd)} / {formatUsd(p.monthly_grant_usd)}
                </span>
              </div>
              <div className="space-y-1.5 pl-10">
                <MeterBar left={p.pct_left} />
                <div className="flex flex-wrap items-baseline justify-between gap-2 text-[11px] text-muted-foreground">
                  <span>
                    {formatUsd(p.spent_usd)} gebruikt · guard op {formatUsd(p.budget_guard_usd)}
                  </span>
                  {expiryLabel ? <span>{expiryLabel}</span> : null}
                </div>
                {p.note ? <p className="text-[11px] text-muted-foreground/80">{p.note}</p> : null}
              </div>
            </div>
          );
        })}
      </div>
      <p className="px-4 text-xs text-muted-foreground">
        Maandelijkse gratis API-credits uit je abonnementen (elke 15 min ververst via{" "}
        <code className="rounded bg-muted px-1 font-mono text-[10px]">api-credits</code>, harde stop op 90% zodat er nooit eigen geld wordt afgeschreven).
      </p>
    </section>
  );
}

export function gpuBalancePct(balance: number | null): number | null {
  if (balance == null || !Number.isFinite(balance)) return null;
  return Math.max(0, Math.min(100, (balance / GPU_REF_UNITS) * 100));
}

function leesGpuStand(): { data: GpuStatus; at: number } | null {
  try {
    const raw = JSON.parse(localStorage.getItem(GPU_STAND_KEY) || "null") as { data?: GpuStatus; at?: number } | null;
    if (raw?.data && typeof raw.at === "number" && Date.now() - raw.at < STAND_MAX_MS) {
      return { data: raw.data, at: raw.at };
    }
  } catch { /* privé */ }
  return null;
}

function normalizeGpuPayload(raw: Record<string, unknown>): GpuStatus | null {
  if (raw && typeof raw === "object" && "live" in raw && raw.live && typeof raw.live === "object") {
    const live = raw.live as Record<string, unknown>;
    const today = (raw.today as Record<string, unknown> | undefined) ?? {};
    return {
      checked_at: typeof live.checked_at === "string" ? live.checked_at : null,
      balance: typeof live.balance === "number" ? live.balance : null,
      rate_per_hr: typeof live.rate_per_hr === "number" ? live.rate_per_hr : 0,
      active_count: typeof live.active_count === "number" ? live.active_count : 0,
      sessions: Array.isArray(live.sessions) ? (live.sessions as GpuSessionSummary[]) : [],
      hours_left_current: typeof live.hours_left_current === "number" ? live.hours_left_current : null,
      hours_left_l4: typeof live.hours_left_l4 === "number" ? live.hours_left_l4 : null,
      hours_left_t4: typeof live.hours_left_t4 === "number" ? live.hours_left_t4 : null,
      today_sessions: typeof today.sessions === "number" ? today.sessions : undefined,
      today_duration_s: typeof today.duration_s === "number" ? today.duration_s : undefined,
      today_estimated_units: typeof today.estimated_units === "number" ? today.estimated_units : undefined,
      today_measured_units: typeof today.measured_units === "number" ? today.measured_units : null,
    };
  }
  if (raw && typeof raw === "object" && "balance" in raw) {
    return {
      checked_at: typeof raw.checked_at === "string" ? raw.checked_at : null,
      balance: typeof raw.balance === "number" ? raw.balance : null,
      rate_per_hr: typeof raw.rate_per_hr === "number" ? raw.rate_per_hr : 0,
      active_count: typeof raw.active_count === "number" ? raw.active_count : 0,
      sessions: Array.isArray(raw.sessions) ? (raw.sessions as GpuSessionSummary[]) : [],
      hours_left_current: typeof raw.hours_left_current === "number" ? raw.hours_left_current : null,
      hours_left_l4: typeof raw.hours_left_l4 === "number" ? raw.hours_left_l4 : null,
      hours_left_t4: typeof raw.hours_left_t4 === "number" ? raw.hours_left_t4 : null,
      today_sessions: typeof raw.today_sessions === "number" ? raw.today_sessions : undefined,
      today_duration_s: typeof raw.today_duration_s === "number" ? raw.today_duration_s : undefined,
      today_estimated_units: typeof raw.today_estimated_units === "number" ? raw.today_estimated_units : undefined,
      today_measured_units: typeof raw.today_measured_units === "number" ? raw.today_measured_units : null,
    };
  }
  return null;
}

function useGpuStatus(enabled: boolean): GpuStatus | null {
  const [gpu, setGpu] = useState<GpuStatus | null>(() => leesGpuStand()?.data ?? null);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    async function load() {
      for (const url of ["/_ext/agentbox-runs/links/gpu-status.json", "/gpu-usage/api/usage"]) {
        try {
          const res = await fetch(url, { cache: "no-store" });
          if (!res.ok) continue;
          const json = (await res.json()) as Record<string, unknown>;
          const parsed = normalizeGpuPayload(json);
          if (parsed && parsed.balance != null) {
            if (alive) setGpu(parsed);
            try { localStorage.setItem(GPU_STAND_KEY, JSON.stringify({ data: parsed, at: Date.now() })); } catch { /* privé */ }
            return;
          }
        } catch { /* probeer volgende bron */ }
      }
    }
    void load();
    const timer = window.setInterval(() => { if (!document.hidden) void load(); }, 60_000);
    return () => { alive = false; window.clearInterval(timer); };
  }, [enabled]);
  return gpu;
}

function GpuChipIcon({ active, className }: { active?: boolean; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={cn(active ? "text-emerald-600 dark:text-emerald-400" : "text-muted-foreground", className)}
    >
      <rect x="6" y="6" width="12" height="12" rx="2" />
      <rect x="9.5" y="9.5" width="5" height="5" rx="0.5" fill="currentColor" stroke="none" />
      <path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4" />
    </svg>
  );
}

function formatUnitsCompact(v: number): string {
  return Math.round(v).toLocaleString("nl-NL");
}

function formatUnitsDecimal(v: number): string {
  return v.toLocaleString("nl-NL", { minimumFractionDigits: 1, maximumFractionDigits: 2 });
}

/**
 * Laatste goede stand per bron. Anthropic's usage-endpoint geeft geregeld 429;
 * dan is een cijfer van een kwartier oud (gedempt, met tijd) beter dan niets.
 * Een bron die nooit een cijfer gaf blijft "—".
 */
type Stand = { windows: UsageWindow[]; at: number };
const STAND_KEY = "agentbox:usage-stand";
const STAND_MAX_MS = 12 * 60 * 60_000;
function leesStanden(): Record<string, Stand> {
  try { return JSON.parse(localStorage.getItem(STAND_KEY) || "{}") as Record<string, Stand>; } catch { return {}; }
}
export type ShownUsage = ProviderUsage & { standVan?: number };
export function metLaatsteStand(p: ProviderUsage): ShownUsage {
  const standen = leesStanden();
  const heeftCijfer = p.available && (p.windows ?? []).some((w) => w.pct != null);
  if (heeftCijfer) {
    standen[p.id] = { windows: p.windows!, at: Date.now() };
    try { localStorage.setItem(STAND_KEY, JSON.stringify(standen)); } catch { /* vol of privé */ }
    return p;
  }
  const oud = standen[p.id];
  if (oud && Date.now() - oud.at < STAND_MAX_MS) {
    return { ...p, available: true, windows: oud.windows, standVan: oud.at, note: p.note };
  }
  return p;
}
export function standTijd(at: number): string {
  const d = new Date(at);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export function leftPct(w: UsageWindow): number | null {
  if (w.pct == null || !Number.isFinite(w.pct)) return null;
  return Math.max(0, Math.min(100, 100 - w.pct));
}

export function windowName(label: string, kort = false): string {
  // Antigravity heeft twee potjes (Gemini en Claude/GPT): de naam van het potje
  // blijft erbij, anders staan er twee keer "week" en "5 uur" onder elkaar.
  const group = windowGroup(label);
  if (group) {
    const venster = windowName(label.trim().slice(group.length + 1));
    return kort ? venster : `${group} ${venster}`;
  }
  // Een limiet per model ("7 day · Fable") is geen tweede weekregel.
  const model = windowModel(label);
  if (model) return `${model} week`;
  const l = label.toLowerCase();
  if (/^5\s*h|5 hr|5-hour|session/.test(l)) return "5 uur";
  if (/7\s*d|week/.test(l)) return "week";
  if (/opus/.test(l)) return "Opus week";
  if (/sonnet/.test(l)) return "Sonnet week";
  if (/month|maand/.test(l)) return "maand";
  if (/day|dag/.test(l)) return "dag";
  return label;
}

const DAGEN = ["zo", "ma", "di", "wo", "do", "vr", "za"];

export function resetText(ms: number | null): string {
  if (!ms) return "";
  const diff = ms - Date.now();
  if (diff <= 0) return "reset nu";
  const mins = Math.round(diff / 60000);
  if (mins < 60) return `reset over ${mins} min`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `reset over ${hrs} u`;
  const d = new Date(ms);
  return `reset ${DAGEN[d.getDay()]} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/**
 * The window that runs out first: the one that decides whether you can work.
 * A limit for one model (Fable) only counts when that model is the one chosen;
 * with Opus selected a spent Fable allowance stops nothing.
 */
export function tightestWindow(windows: UsageWindow[] | undefined, model?: string | null): UsageWindow | null {
  let best: UsageWindow | null = null;
  for (const w of windows ?? []) {
    if (!windowAppliesToModel(w.label, model)) continue;
    const left = leftPct(w);
    if (left == null) continue;
    if (!best || left < (leftPct(best) ?? 101)) best = w;
  }
  return best;
}

export function leftTone(left: number | null): string {
  if (left == null) return "bg-muted-foreground/30";
  if (left <= 10) return "bg-destructive";
  if (left <= 25) return "bg-primary";
  return "bg-foreground/55";
}

function leftTextTone(left: number | null): string {
  if (left == null) return "text-muted-foreground";
  if (left <= 10) return "text-destructive";
  if (left <= 25) return "text-primary";
  return "text-foreground";
}

export function providerName(p: ProviderUsage, all: ProviderUsage[]): string {
  const sameKind = all.filter((x) => x.kind === p.kind).length;
  if (sameKind > 1 && p.accountLabel) return p.accountLabel;
  return p.label;
}

/** Only sources that actually report a limit; Cursor/Grok/omg without login and OpenCode's token stats drop out. */
export function meterProviders(providers: ProviderUsage[]): ProviderUsage[] {
  return providers.filter((p) => p.available && (p.windows ?? []).length > 0);
}

export function MeterBar({ left, className }: { left: number | null; className?: string }) {
  return (
    <span className={cn("ab-meter block h-1.5 overflow-hidden rounded-full bg-foreground/[0.09]", className)}>
      <span
        className={cn("ab-meter-fill block h-full rounded-full", leftTone(left))}
        style={{ width: `${left ?? 0}%` }}
      />
    </span>
  );
}

/** One limit window: name, bar, "20% over", reset. Used in the popover and the mobile sheet. */
export function UsageWindowRow({ w }: { w: UsageWindow }) {
  const left = leftPct(w);
  return (
    <div className="space-y-1">
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="text-muted-foreground">{windowName(w.label)}</span>
        <span className={cn("tabular-nums font-medium", leftTextTone(left))}>
          {left == null ? "geen cijfer" : `${Math.round(left)}% over`}
        </span>
      </div>
      <MeterBar left={left} />
      {w.resetsAt ? <div className="text-[11px] text-muted-foreground/80">{resetText(w.resetsAt)}</div> : null}
    </div>
  );
}

/**
 * Rail footer: every agent with a limit on one line. The number is what is left
 * of the window that runs out first; the full breakdown opens on click.
 */
export function RailUsageMeters({ collapsed, onOpenGpu }: { collapsed?: boolean; onOpenGpu?: () => void }) {
  const [open, setOpen] = useState(false);
  const { refs, providers, loading } = useUsageFeed({ enabled: !collapsed, refreshMs: 5 * 60_000 });
  const gpu = useGpuStatus(!collapsed);
  const { data: apiCredits } = useApiCredits(!collapsed);
  if (collapsed) return null;
  // Claude en Codex blijven altijd staan: nog bezig = "…", geen cijfer = "—".
  // Een bron die stil wegvalt leest als "niks aan de hand".
  const byId = new Map(providers.map((p) => [p.id, p]));
  const KERN = new Set(["claude", "codex", "antigravity"]);
  const rows: ProviderUsage[] = [];
  for (const ref of refs ?? []) {
    if (ref.kind === "muse") continue;
    const raw = byId.get(ref.id);
    const p = raw ? metLaatsteStand(raw) : undefined;
    if (p && p.available && tightestWindow(p.windows) != null) rows.push(p);
    else if (KERN.has(ref.kind)) rows.push(p ?? { ...ref, available: false, note: "laden" });
  }
  const gpuPct = gpu ? gpuBalancePct(gpu.balance) : null;
  const gpuActive = (gpu?.active_count ?? 0) > 0;
  if (!rows.length && !gpu && !apiCredits) {
    return loading ? (
      <div className="ab-usage-voet px-3 py-2 text-[11px] text-muted-foreground">Limieten laden…</div>
    ) : null;
  }
  return (
    <div className="ab-usage-voet shrink-0 border-t border-border/60">
    <button
      type="button"
      onClick={() => setOpen((v) => !v)}
      aria-expanded={open}
      title={open ? "Inklappen" : "Per venster bekijken"}
      data-agentbox-usage
      className="block w-full space-y-1.5 px-3 py-2.5 text-left transition-colors hover:bg-muted/50 focus-visible:outline-2 focus-visible:outline-primary"
    >
      {rows.map((p) => {
        const w = tightestWindow(p.windows);
        const left = w ? leftPct(w) : null;
        const bezig = !byId.has(p.id);
        const standVan = (p as ShownUsage).standVan;
        return (
          <span key={p.id} className={cn("block", standVan && "opacity-75")}>
          <span className="flex items-center gap-2 text-xs" title={standVan ? `Stand van ${standTijd(standVan)}; ${p.note ?? "de bron geeft nu geen cijfer"}` : !p.windows?.length ? (p.note ?? "geen limietcijfers") : (p.windows ?? []).map((x) => `${windowName(x.label)}: ${leftPct(x) == null ? "geen cijfer" : `${Math.round(leftPct(x)!)}% over`}${x.resetsAt ? `, ${resetText(x.resetsAt)}` : ""}`).join("\n")}>
            <img src={agentIconSrc(p.kind)} alt="" className="size-3.5 shrink-0" />
            <span className="w-16 shrink-0 truncate text-muted-foreground">{providerName(p, rows)}</span>
            <MeterBar left={left} className="min-w-0 flex-1" />
            <span className={cn("w-[4.5rem] shrink-0 text-right tabular-nums", leftTextTone(left))}>
              {bezig ? "…" : left == null ? "—" : `${Math.round(left)}%`}
              {standVan ? <span className="sr-only"> (stand van {standTijd(standVan)})</span> : null}
              {w ? <span className="ml-1 text-[10px] text-muted-foreground">{standVan ? standTijd(standVan) : windowName(w.label, true)}</span> : null}
            </span>
          </span>
          </span>
        );
      })}
      {gpu ? (
        <span className="block" data-agentbox-gpu-usage>
          <span
            className="flex items-center gap-2 text-xs"
            title={
              `Colab GPU: ${gpu.balance != null ? `${formatUnitsDecimal(gpu.balance)} u` : "onbekend"}` +
              (gpuActive ? ` · ${gpu.active_count} actief (${formatUnitsDecimal(gpu.rate_per_hr)} u/u)` : " · stil") +
              (gpu.hours_left_l4 != null ? ` · ~${formatUnitsCompact(gpu.hours_left_l4)} u L4 over` : "")
            }
          >
            <GpuChipIcon active={gpuActive} className="size-3.5 shrink-0" />
            <span className="w-16 shrink-0 truncate text-muted-foreground">Colab GPU</span>
            <span className="ab-meter block h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-foreground/[0.09]">
              <span
                className={cn(
                  "ab-meter-fill block h-full rounded-full",
                  gpuActive ? "bg-emerald-600 dark:bg-emerald-400" : leftTone(gpuPct),
                )}
                style={{ width: `${gpuPct ?? 0}%` }}
              />
            </span>
            <span className={cn("w-[4.5rem] shrink-0 text-right tabular-nums", gpuActive ? "text-emerald-700 dark:text-emerald-400 font-medium" : leftTextTone(gpuPct))}>
              {gpu.balance == null ? "—" : formatUnitsCompact(gpu.balance)}
              <span className={cn("ml-1 text-[10px]", gpuActive ? "text-emerald-700/90 dark:text-emerald-400/90" : "text-muted-foreground")}>
                {gpuActive ? `${gpu.active_count} GPU` : "u"}
              </span>
            </span>
          </span>
        </span>
      ) : null}
      {apiCredits ? (
        <span className="block" data-agentbox-api-credits-usage>
          <span
            className="flex items-center gap-2 text-xs"
            title={apiCredits.providers.map((p) => `${p.label}: ${formatUsd(p.remaining_usd)} / ${formatUsd(p.monthly_grant_usd)} over (${apiCreditStatusBadge(p.status).label})`).join("\n")}
          >
            <ApiCoinsIcon className="size-3.5 shrink-0" />
            <span className="w-16 shrink-0 truncate text-muted-foreground">API credits</span>
            <MeterBar left={apiCredits.total_pct_left} className="min-w-0 flex-1" />
            <span className={cn("w-[4.5rem] shrink-0 text-right tabular-nums", leftTextTone(apiCredits.total_pct_left))}>
              {formatUsd(Math.round(apiCredits.total_remaining_usd))}
              <span className="ml-1 text-[10px] text-muted-foreground">{apiCredits.active_count}/{apiCredits.providers.length}</span>
            </span>
          </span>
        </span>
      ) : null}
    </button>
    {open ? (
      <div className="max-h-72 space-y-3 overflow-y-auto px-3 pb-3 [scrollbar-width:thin]">
        {rows.filter((p) => (p.windows ?? []).length).map((p) => (
          <div key={p.id} className={cn("space-y-2", (p as ShownUsage).standVan && "opacity-75")}>
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-foreground">
              <img src={agentIconSrc(p.kind)} alt="" className="size-3" />
              {providerName(p, rows)}
              {(p as ShownUsage).standVan ? <span className="font-normal text-muted-foreground">stand van {standTijd((p as ShownUsage).standVan!)}</span> : null}
            </div>
            {(p.windows ?? []).map((x) => <UsageWindowRow key={x.label} w={x} />)}
          </div>
        ))}
        {gpu ? (
          <div className="space-y-1.5 border-t border-border/50 pt-2.5">
            <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-foreground">
              <span className="flex items-center gap-1.5">
                <GpuChipIcon active={gpuActive} className="size-3" />
                Colab GPU
              </span>
              {onOpenGpu ? (
                <button
                  type="button"
                  onClick={() => { setOpen(false); onOpenGpu(); }}
                  className="text-[11px] font-normal text-muted-foreground hover:text-foreground hover:underline"
                >
                  Overzicht ↗
                </button>
              ) : (
                <a
                  href="/gpu-usage/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[11px] font-normal text-muted-foreground hover:text-foreground hover:underline"
                >
                  Overzicht ↗
                </a>
              )}
            </div>
            <div className="space-y-1 text-xs">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-muted-foreground">Saldo</span>
                <span className="tabular-nums font-medium text-foreground">
                  {gpu.balance != null ? `${formatUnitsDecimal(gpu.balance)} u` : "—"}
                  {gpu.hours_left_l4 != null ? <span className="ml-1 text-[10px] font-normal text-muted-foreground">(~{formatUnitsCompact(gpu.hours_left_l4)} u L4)</span> : null}
                </span>
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-muted-foreground">Actief</span>
                <span className={cn("tabular-nums font-medium", gpuActive ? "text-emerald-700 dark:text-emerald-400" : "text-muted-foreground")}>
                  {gpuActive ? `${gpu.active_count} GPU · ${formatUnitsDecimal(gpu.rate_per_hr)} u/u` : "Stil"}
                </span>
              </div>
              {gpuActive && gpu.sessions.length ? (
                <div className="truncate text-[11px] text-muted-foreground">
                  {gpu.sessions.map((s) => `${s.name} (${s.gpu})`).join(", ")}
                </div>
              ) : null}
              {typeof gpu.today_sessions === "number" ? (
                <div className="flex items-baseline justify-between gap-2 text-[11px] text-muted-foreground">
                  <span>Vandaag</span>
                  <span className="tabular-nums">
                    {gpu.today_measured_units && gpu.today_measured_units > 0
                      ? `${formatUnitsDecimal(gpu.today_measured_units)} u gemeten`
                      : `~${formatUnitsDecimal(gpu.today_estimated_units ?? 0)} u`}
                    {` · ${gpu.today_sessions} sessies`}
                  </span>
                </div>
              ) : null}
            </div>
          </div>
        ) : null}
        {apiCredits ? (
          <div className="space-y-1.5 border-t border-border/50 pt-2.5">
            <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-foreground">
              <span className="flex items-center gap-1.5">
                <ApiCoinsIcon className="size-3" />
                API credits
              </span>
              <span className="tabular-nums font-normal text-muted-foreground">
                {formatUsd(apiCredits.total_remaining_usd)} / {formatUsd(apiCredits.total_grant_usd)}
              </span>
            </div>
            <div className="space-y-2">
              {apiCredits.providers.map((p) => {
                const badge = apiCreditStatusBadge(p.status);
                return (
                  <div key={p.id} className="space-y-1">
                    <div className="flex items-baseline justify-between gap-2 text-xs">
                      <span className="flex items-center gap-1.5 text-muted-foreground">
                        <img src={agentIconSrc(p.kind)} alt="" className="size-3" />
                        {p.label}
                      </span>
                      <span className="tabular-nums font-medium text-foreground">
                        {formatUsd(p.remaining_usd)}
                        <span className="ml-1 text-[10px] font-normal text-muted-foreground">/{formatUsd(p.monthly_grant_usd)}</span>
                      </span>
                    </div>
                    <MeterBar left={p.pct_left} />
                    <div className="flex items-baseline justify-between gap-2 text-[10px] text-muted-foreground/80">
                      <span>{badge.label}</span>
                      <span>{p.expires_at ? `${p.rollover ? "t/m" : "vervalt"} ${formatDateShort(p.expires_at)}` : ""}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}
      </div>
    ) : null}
    </div>
  );
}

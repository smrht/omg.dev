// De twee snelknoppen in de composer: Daybreak (Codex) en Mythos (Claude).
// Eén tik zet agent, model en programma; nog een tik zet de knop weer uit.
import { ShieldCheck, Sunrise } from "lucide-react";
import { cn } from "@/lib/utils";

export type CyberPresetPill = {
  /** Naam van het model dat de knop kiest, voor de uitleg bij de knop. */
  modelLabel: string;
  active: boolean;
  onToggle: () => void;
};

export function CyberPresetPills({
  daybreak,
  mythos,
  flat = false,
  disabled = false,
  className,
}: {
  /** Null zolang het account geen Daybreak-model aanbiedt: dan geen knop. */
  daybreak: CyberPresetPill | null;
  /** Null zolang Claude geen Mythos-model aanbiedt: dan geen knop. */
  mythos: CyberPresetPill | null;
  flat?: boolean;
  disabled?: boolean;
  className?: string;
}) {
  if (!daybreak && !mythos) return null;
  const base =
    "relative inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-xs font-semibold outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none disabled:opacity-50 max-md:h-10 max-md:px-3.5";
  const rest = (active: boolean) => (flat && !active ? "text-muted-foreground" : "bg-muted text-muted-foreground");
  return (
    <div className={cn("flex items-center gap-1.5", className)} data-testid="cyber-presets">
      {daybreak ? (
        <button
          type="button"
          disabled={disabled}
          aria-pressed={daybreak.active}
          title={
            daybreak.active
              ? "Daybreak staat aan voor deze chat. Tik om het uit te zetten."
              : `Start in Codex op ${daybreak.modelLabel} met Daybreak Blue aan.`
          }
          onClick={daybreak.onToggle}
          data-testid="cyber-preset-daybreak"
          className={cn(
            base,
            rest(daybreak.active),
            daybreak.active &&
              "bg-emerald-500/14 text-emerald-800 ring-1 ring-inset ring-emerald-500/40 dark:text-emerald-200",
          )}
        >
          <Sunrise className={cn("size-3.5", daybreak.active && "text-emerald-500")} aria-hidden="true" />
          <span>Daybreak</span>
        </button>
      ) : null}
      {mythos ? (
        <button
          type="button"
          disabled={disabled}
          aria-pressed={mythos.active}
          title={
            mythos.active
              ? `Deze chat start op ${mythos.modelLabel}. Tik om terug te gaan naar je gewone Claude-model.`
              : `Start in Claude op ${mythos.modelLabel}.`
          }
          onClick={mythos.onToggle}
          data-testid="cyber-preset-mythos"
          className={cn(
            base,
            rest(mythos.active),
            mythos.active && "bg-primary/12 text-foreground ring-1 ring-inset ring-primary/45",
          )}
        >
          <ShieldCheck className={cn("size-3.5", mythos.active && "text-primary")} aria-hidden="true" />
          <span>Mythos</span>
        </button>
      ) : null}
    </div>
  );
}

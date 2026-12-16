// Snelknoppen "Daybreak" en "Mythos" in de composer.
//
// Een knop is een preset bovenop de gewone composer-keuzes (agent, model,
// Daybreak-programma), geen eigen modus: of hij aanstaat wordt afgeleid uit
// wat de composer op dat moment gekozen heeft. Wat een knop kiest komt uit de
// live catalogus, zodat er geen knop staat voor iets wat het account nu niet
// aanbiedt.
import { createContext } from "react";
import {
  DAYBREAK_SESSION_AGENT,
  cyberAccessProgramsFor,
  isNonstandardProgram,
  type CyberAccessProgram,
  type DaybreakCatalogLike,
} from "./session-daybreak";

export const MYTHOS_AGENT = "aisdk";
const MYTHOS_PREFIX = "claude-mythos-";

type CatalogWithModels = DaybreakCatalogLike & {
  models?: Record<string, readonly string[] | undefined>;
};

/** "gpt-6.3-astra" -> 6.3; alles wat geen GPT-id is -> null. */
function gptVersion(model: string): number | null {
  const match = /^gpt-(\d+(?:\.\d+)?)(?:-|$)/i.exec(model.trim());
  return match ? Number(match[1]) : null;
}

/**
 * Nieuwste GPT-versie eerst; binnen één versie blijft de volgorde van de
 * catalogus staan. Ids zonder GPT-versie houden hun plek achteraan.
 */
export function sortGptNewestFirst(models: readonly string[]): string[] {
  return models
    .map((model, index) => ({ model, index, version: gptVersion(model) }))
    .sort((a, b) => {
      if (a.version === b.version) return a.index - b.index;
      if (a.version == null) return 1;
      if (b.version == null) return -1;
      return b.version - a.version;
    })
    .map((item) => item.model);
}

export type DaybreakPreset = { agent: typeof DAYBREAK_SESSION_AGENT; model: string; program: CyberAccessProgram };

/**
 * Het model en programma dat de Daybreak-knop kiest. Blijft op het huidige
 * model als dat Daybreak al biedt; anders het nieuwste model dat het biedt.
 * Null zolang geen enkel model een Daybreak-programma aanbiedt.
 */
export function daybreakPreset(
  catalog: CatalogWithModels | null | undefined,
  current?: { agent?: string | null; model?: string | null },
): DaybreakPreset | null {
  const models = catalog?.models?.[DAYBREAK_SESSION_AGENT] ?? [];
  const programFor = (model: string): CyberAccessProgram | null => {
    const offered = cyberAccessProgramsFor(catalog, DAYBREAK_SESSION_AGENT, model).filter(isNonstandardProgram);
    return offered.includes("daybreakBlue") ? "daybreakBlue" : (offered[0] ?? null);
  };
  const candidates = [
    ...(current?.agent === DAYBREAK_SESSION_AGENT && current.model ? [current.model] : []),
    ...sortGptNewestFirst(models),
  ];
  for (const model of candidates) {
    const program = programFor(model);
    if (program) return { agent: DAYBREAK_SESSION_AGENT, model, program };
  }
  return null;
}

/** Het Mythos-model dat de Claude-agent aanbiedt, nieuwste eerst; anders null. */
export function mythosModel(catalog: CatalogWithModels | null | undefined): string | null {
  const models = (catalog?.models?.[MYTHOS_AGENT] ?? []).filter(isMythosModel);
  return [...models].sort().at(-1) ?? null;
}

export function isMythosModel(model: string | null | undefined): boolean {
  return !!model && model.startsWith(MYTHOS_PREFIX);
}

/**
 * Een start via een snelknop. Zo'n start mag niet de onthouden standaard van
 * de agent worden: anders opent elke volgende gewone chat op het cybermodel.
 */
export function isCyberLaunch(model: string | null | undefined, program: string | null | undefined): boolean {
  return isMythosModel(model) || isNonstandardProgram(program ?? "");
}

/** Kort label achter een modelrij in de kiezer, bijvoorbeeld "Daybreak". */
export const ModelRowTagContext = createContext<((model: string) => string | undefined) | null>(null);

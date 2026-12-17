// Who is behind the memory-pressure number (Agentbox, 17-12-2026).
//
// The performance panel shows raw host PSI. One process that outgrows the
// memory.high of its own chat unit is throttled there, cannot reach memory.max,
// and crawls for minutes: host PSI reads 50-80% while the host has 11 GB free.
// The resource governor already decides, strictly, when host pressure is local
// to chat units (agentsPressureAttribution in its state file). This module only
// passes that verdict to the panel, with the chat titles, so the number comes
// with its cause. It never changes the number: the panel shows "some avg10",
// the governor judges on "full avg10", and mixing them into one value would
// make both unreadable.
//
// Missing, stale or malformed state means "no attribution": the panel then
// shows the raw reading exactly as before.

import { readFileSync } from "node:fs";

import {
  AGENTBOX_RESOURCE_STATE_ENV,
  AGENTBOX_STATE_FUTURE_TOLERANCE_MS,
  AGENTBOX_STATE_MAX_AGE_MS,
} from "./agentbox-resource-admission.ts";

export type PressureAttributedSession = {
  /** systemd unit the governor named, e.g. lfg-agent-lfg-0acc4a.service. */
  unit: string;
  /** Chat title when the unit belongs to a live session, else null. */
  title: string | null;
  sessionId: string | null;
};

export type MemoryPressureAttribution = {
  /** Always "sessions": host pressure is local to these chat units. */
  scope: "sessions";
  sessions: PressureAttributedSession[];
} | null;

type SessionLike = { tmuxName?: string | null; title?: string | null; sessionId?: string | null };

const UNIT_RE = /^lfg-agent-(.+)\.service$/;
const MAX_UNITS = 5;

/** Pure: governor state text + live sessions -> attribution, or null. */
export function memoryPressureAttribution(
  stateText: string,
  sessions: readonly SessionLike[],
  nowMs: number,
): MemoryPressureAttribution {
  let state: unknown;
  try {
    state = JSON.parse(stateText);
  } catch {
    return null;
  }
  if (!state || typeof state !== "object") return null;
  const record = state as Record<string, unknown>;
  const measured = record.measuredAtEpochMs;
  if (typeof measured !== "number" || !Number.isFinite(measured)) return null;
  if (nowMs - measured > AGENTBOX_STATE_MAX_AGE_MS) return null;
  if (measured - nowMs > AGENTBOX_STATE_FUTURE_TOLERANCE_MS) return null;
  const verdict = record.agentsPressureAttribution;
  if (!verdict || typeof verdict !== "object") return null;
  const v = verdict as Record<string, unknown>;
  if (v.qualified !== true || !Array.isArray(v.attributedChildren)) return null;
  const units: string[] = [];
  for (const child of v.attributedChildren) {
    const name = child && typeof child === "object" ? (child as Record<string, unknown>).name : null;
    if (typeof name === "string" && UNIT_RE.test(name) && !units.includes(name)) units.push(name);
  }
  if (units.length === 0) return null;
  const byTmux = new Map<string, SessionLike>();
  for (const s of sessions) if (s.tmuxName) byTmux.set(s.tmuxName, s);
  return {
    scope: "sessions",
    sessions: units.slice(0, MAX_UNITS).map((unit) => {
      const s = byTmux.get(UNIT_RE.exec(unit)![1]!);
      const title = typeof s?.title === "string" && s.title.trim() ? s.title.trim().slice(0, 80) : null;
      return { unit, title, sessionId: s?.sessionId ?? null };
    }),
  };
}

export function readMemoryPressureAttribution(
  sessions: readonly SessionLike[],
  options?: { env?: Record<string, string | undefined>; stateFile?: string; nowMs?: number },
): MemoryPressureAttribution {
  const env = options?.env ?? process.env;
  const file = options?.stateFile ?? env[AGENTBOX_RESOURCE_STATE_ENV];
  if (!file || file.trim() === "") return null;
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    return null;
  }
  return memoryPressureAttribution(text, sessions, options?.nowMs ?? Date.now());
}

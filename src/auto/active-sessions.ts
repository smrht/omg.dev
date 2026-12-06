/**
 * In-memory registry of currently running headless auto-agent runs.
 *
 * Headless auto agents (e.g. `antigravity-oneshot.ts`) are not listed in
 * `listSessions()`, so without this registry `POST /api/sessions/new` rejects
 * their `omg_create_subagent` calls with `404 parent session not found`.
 *
 * Each entry is registered right before `isolatedAutoBackend()` starts and
 * removed in `finally` as soon as the worker exits or times out, so stale or
 * fabricated `auto-*` ids are still rejected with 404.
 */
export interface ActiveAutoSession {
  sessionId: string;
  agentId: string;
  cwd: string;
  agent: string;
  startedAt: number;
}

const activeAutoSessions = new Map<string, ActiveAutoSession>();

export function registerActiveAutoSession(session: ActiveAutoSession): void {
  const id = session.sessionId.trim();
  if (!id) return;
  activeAutoSessions.set(id, { ...session, sessionId: id });
}

export function unregisterActiveAutoSession(sessionId: string): void {
  const id = sessionId.trim();
  if (!id) return;
  activeAutoSessions.delete(id);
}

export function getActiveAutoSession(sessionId: string): ActiveAutoSession | undefined {
  const id = sessionId.trim();
  if (!id) return undefined;
  return activeAutoSessions.get(id);
}

export function listActiveAutoSessions(): ActiveAutoSession[] {
  return [...activeAutoSessions.values()];
}

export function clearActiveAutoSessionsForTest(): void {
  activeAutoSessions.clear();
}

export type ParentLookupResult<T extends { sessionId?: string | null; nativeSessionId?: string | null }> =
  | { kind: "none" }
  | { kind: "live"; parent: T }
  | { kind: "auto"; autoParent: ActiveAutoSession }
  | { kind: "missing" };

/**
 * Resolve the parent of a newly requested subagent against live sessions first,
 * then against currently running headless auto-agent runs.
 */
export function resolveSubagentParentTarget<
  T extends { sessionId?: string | null; nativeSessionId?: string | null },
>(
  parentId: string | undefined,
  liveRows: readonly T[],
  lookupAuto: (id: string) => ActiveAutoSession | undefined = getActiveAutoSession,
): ParentLookupResult<T> {
  if (!parentId) return { kind: "none" };
  const live = liveRows.find((s) => s.sessionId === parentId || s.nativeSessionId === parentId);
  if (live) return { kind: "live", parent: live };
  const autoParent = lookupAuto(parentId);
  if (autoParent) return { kind: "auto", autoParent };
  return { kind: "missing" };
}

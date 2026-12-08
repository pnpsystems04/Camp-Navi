import type { ActiveSession, AlertNotification } from "../../types";

export interface VisitorLedgerRecord {
  id: string; session_id: string | null; full_name: string | null; purpose: string | null;
  status: string; gate_code: string; destination_name: string | null;
  submitted_at: string | null; activated_at: string | null; checked_out_at: string | null; created_at: string;
}
export interface VisitorLedgerEntry {
  key: string; visitId: string | null; sessionId: string | null; name: string;
  record?: VisitorLedgerRecord; session?: ActiveSession; events: AlertNotification[]; updatedAt: string;
}

/** Enrich only visitors present in the shared, date-scoped activity pages. */
export function visitorLedgerForActivity(records: readonly VisitorLedgerRecord[], sessions: readonly ActiveSession[], events: readonly AlertNotification[]): VisitorLedgerEntry[] {
  const sessionIds = new Set(events.map(event => event.sessionId).filter(Boolean));
  const scopedSessions = sessions.filter(session => sessionIds.has(session.sessionId));
  const visitIds = new Set(scopedSessions.map(session => session.visitorVisitId).filter(Boolean));
  return visitorLedgerEntries(records.filter(record => (record.session_id && sessionIds.has(record.session_id)) || visitIds.has(record.id)), scopedSessions, events)
    .filter(entry => entry.events.length > 0)
    .map(entry => ({ ...entry, updatedAt: entry.events.reduce((latest, event) => Date.parse(event.timestamp) > Date.parse(latest) ? event.timestamp : latest, entry.events[0].timestamp) }));
}

/** Join only stored visit/session identities. Equal names never establish identity. */
export function visitorLedgerEntries(records: readonly VisitorLedgerRecord[], sessions: readonly ActiveSession[], events: readonly AlertNotification[]): VisitorLedgerEntry[] {
  const entries: VisitorLedgerEntry[] = [], visits = new Map<string, VisitorLedgerEntry>(), bySession = new Map<string, VisitorLedgerEntry>();
  const add = (visitId: string | null, sessionId: string | null, name: string, updatedAt: string) => {
    const entry: VisitorLedgerEntry = { key: visitId ? `visit:${visitId}` : `session:${sessionId}`, visitId, sessionId, name, events: [], updatedAt };
    entries.push(entry);
    if (visitId) visits.set(visitId, entry);
    if (sessionId) bySession.set(sessionId, entry);
    return entry;
  };
  for (const record of records) {
    const entry = add(record.id, record.session_id, record.full_name || "Unnamed visitor", record.checked_out_at || record.activated_at || record.submitted_at || record.created_at);
    entry.record = record;
  }
  for (const session of sessions) {
    const linked = session.visitorVisitId ? visits.get(session.visitorVisitId) : undefined;
    const entry = (linked && (!linked.sessionId || linked.sessionId === session.sessionId) ? linked : undefined) || bySession.get(session.sessionId)
      || add(linked ? null : session.visitorVisitId || null, session.sessionId, session.userName, session.lastActive);
    entry.session = session;
    // A conflicting stored session must never receive another visit's events.
    if (!entry.sessionId || entry.sessionId === session.sessionId) {
      entry.sessionId = session.sessionId;
      bySession.set(session.sessionId, entry);
    }
    if (Date.parse(session.lastActive) > Date.parse(entry.updatedAt)) entry.updatedAt = session.lastActive;
  }
  for (const event of events) {
    if (!event.sessionId) continue;
    const entry = bySession.get(event.sessionId) || add(null, event.sessionId, event.userName, event.timestamp);
    entry.events.push(event);
    if (Date.parse(event.timestamp) > Date.parse(entry.updatedAt)) entry.updatedAt = event.timestamp;
  }
  return entries.sort((a,b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt) || a.key.localeCompare(b.key));
}

export function visitorEvents(sessionId: string | null, saved: readonly AlertNotification[], live: readonly AlertNotification[]): AlertNotification[] {
  if (!sessionId) return [];
  const matches = [...saved, ...live].filter(event => event.sessionId === sessionId);
  return [...new Map(matches.map(event => [event.id, event])).values()]
    .sort((a,b) => Date.parse(b.timestamp) - Date.parse(a.timestamp) || b.id.localeCompare(a.id));
}

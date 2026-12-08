import type { VisitorLedgerRecord } from "../features/live/visitorLedger";

async function getDatabaseClient() {
  const { typedSupabase } = await import("./supabase");
  return typedSupabase;
}

const ledgerFields = "id, session_id, full_name, purpose, status, gate_code, destination_name, submitted_at, activated_at, checked_out_at, created_at";

export async function loadVisitorLedgerRecords(
  sessionIds: string[],
  visitIds: string[],
  signal: AbortSignal,
): Promise<VisitorLedgerRecord[]> {
  const typedSupabase = await getDatabaseClient();
  const lookups = [["session_id", sessionIds], ["id", visitIds]] as const;
  const requests = lookups.flatMap(([column, ids]) => {
    const pages = [];
    for (let offset = 0; offset < ids.length; offset += 100) {
      pages.push(typedSupabase.from("visitor_visits").select(ledgerFields)
        .in(column, ids.slice(offset, offset + 100))
        .in("status", ["submitted", "active", "checked_out", "expired"]).abortSignal(signal));
    }
    return pages;
  });
  const pages = await Promise.all(requests);
  const records = new Map<string, VisitorLedgerRecord>();
  for (const { data, error } of pages) {
    if (error) throw new Error("Visitor registration details could not be loaded. Refresh to try again.");
    for (const record of data ?? []) records.set(record.id, record);
  }
  return [...records.values()];
}

export async function findVisitorVisitId(sessionId: string): Promise<string | null> {
  const typedSupabase = await getDatabaseClient();
  const { data, error } = await typedSupabase.from("visitor_visits").select("id")
    .eq("session_id", sessionId).maybeSingle();
  if (error) throw new Error("Unable to find the submitted visit for this session.");
  return data?.id ?? null;
}

export interface IncomingVisitor {
  id: string;
  name: string;
  purpose: string;
  destinationName?: string | null;
  destinationId?: string | null;
  createdAt: string;
  unread: boolean;
}
export interface VisitorInbox {
  items: IncomingVisitor[];
  unreadCount: number;
  expectedCount?: number;
}
export async function loadVisitorInbox(
  before?: IncomingVisitor,
): Promise<VisitorInbox> {
  const typedSupabase = await getDatabaseClient();
  const { data, error } = await typedSupabase.rpc(
    "staff_visitor_inbox_v1",
    before ? { p_before: before.createdAt, p_before_id: before.id } : {},
  );
  if (error)
    throw new Error("Incoming visitors could not be loaded. Try refreshing.");
  const value = data as unknown as VisitorInbox;
  if (
    !value ||
    !Array.isArray(value.items) ||
    !Number.isSafeInteger(value.unreadCount) ||
    value.unreadCount < 0 ||
    (value.expectedCount !== undefined &&
      (!Number.isSafeInteger(value.expectedCount) || value.expectedCount < 0)) ||
    !value.items.every(
      (item) =>
        typeof item.id === "string" &&
        typeof item.name === "string" &&
        typeof item.purpose === "string" &&
        (item.destinationName == null || typeof item.destinationName === "string") &&
        (item.destinationId == null || typeof item.destinationId === "string") &&
        typeof item.unread === "boolean" &&
        Number.isFinite(Date.parse(item.createdAt)),
    )
  )
    throw new Error("The visitor list was incomplete. Try refreshing.");
  return value;
}
export async function markVisitorRead(id: string): Promise<void> {
  const typedSupabase = await getDatabaseClient();
  const { error } = await typedSupabase.rpc("mark_visitor_arrival_read_v1", {
    p_visit_id: id,
  });
  if (error)
    throw new Error(
      "The notification could not be marked as read. Refresh to retry.",
    );
}

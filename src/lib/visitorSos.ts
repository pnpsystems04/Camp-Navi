async function getSupabase() {
  const { typedSupabase } = await import("./supabase");
  return typedSupabase;
}

export interface VisitorSos {
  id: string;
  visitId?: string | null;
  sessionId?: string | null;
  visitor: string | null;
  purpose?: string | null;
  gate: string;
  createdAt: string;
  latitude: number | null;
  longitude: number | null;
  locatedAt: string | null;
  acknowledgedAt: string | null;
  destinationPlaceId?: string | null;
  destinationName?: string | null;
  nearestPlaceId?: string | null;
  nearestFacilityName?: string | null;
}

export type SosUnitKind = "health_service" | "destination" | "nearest" | "gate";
export type SosGroupStatus = "queued" | "acknowledged" | "skipped" | "unavailable";
export type SosSkipReason =
  | "stale_gps"
  | "missing_gps"
  | "no_destination"
  | "no_active_map"
  | "no_eligible_responders";

export const SOS_UNIT_ORDER: readonly SosUnitKind[] = [
  "health_service",
  "destination",
  "nearest",
  "gate",
];

export interface VisitorSosGroupOutcome {
  kind: SosUnitKind;
  status: SosGroupStatus;
  recipientCount: number;
  reason: SosSkipReason | null;
}

export interface VisitorSosDispatchResult {
  id: string;
  destinationName: string | null;
  nearestFacilityName: string | null;
  gate: string | null;
  deduplicated: boolean;
  totalRecipients: number;
  groups: VisitorSosGroupOutcome[];
}

export interface VisitorSosDispatchSummary {
  coveredCount: number;
  acknowledgedCount: number;
  totalGroups: number;
  partial: boolean;
  headerLabel: string;
  reasons: string[];
  summaryText: string;
}

export interface VisitorSosUnit {
  kind: SosUnitKind;
  label: string;
  detail: string;
}

const VALID_STATUSES = new Set<SosGroupStatus>(["queued", "acknowledged", "skipped", "unavailable"]);
const VALID_REASONS = new Set<SosSkipReason>([
  "stale_gps",
  "missing_gps",
  "no_destination",
  "no_active_map",
  "no_eligible_responders",
]);

const GROUP_DISPLAY_NAMES: Record<SosUnitKind, string> = {
  health_service: "PNP Health Service",
  destination: "Destination lobby",
  nearest: "Nearby building lobby",
  gate: "Gate 2 duty officers",
};

const SOS_SEND_FAILED_ERROR = "SOS could not be sent. Try again or alert a nearby staff member.";

export function parseVisitorSosDispatchResult(data: unknown): VisitorSosDispatchResult {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error(SOS_SEND_FAILED_ERROR);
  }
  const payload = data as Record<string, unknown>;
  if (
    typeof payload.id !== "string"
    || !payload.id.trim()
    || typeof payload.deduplicated !== "boolean"
    || typeof payload.totalRecipients !== "number"
    || !Number.isSafeInteger(payload.totalRecipients)
    || payload.totalRecipients < 1
    || !Array.isArray(payload.groups)
  ) {
    throw new Error(SOS_SEND_FAILED_ERROR);
  }

  const byKind = new Map<SosUnitKind, VisitorSosGroupOutcome>();
  for (const item of payload.groups) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new Error(SOS_SEND_FAILED_ERROR);
    }
    const raw = item as Record<string, unknown>;
    const kind = raw.kind as SosUnitKind;
    const status = raw.status as SosGroupStatus;
    const recipientCount = raw.recipientCount;
    const reason = raw.reason === undefined ? null : (raw.reason as SosSkipReason | null);

    if (
      !SOS_UNIT_ORDER.includes(kind)
      || byKind.has(kind)
      || !VALID_STATUSES.has(status)
      || typeof recipientCount !== "number"
      || !Number.isSafeInteger(recipientCount)
      || recipientCount < 0
      || (reason !== null && !VALID_REASONS.has(reason))
    ) {
      throw new Error(SOS_SEND_FAILED_ERROR);
    }

    if ((status === "queued" || status === "acknowledged") && (recipientCount < 1 || reason !== null)) {
      throw new Error(SOS_SEND_FAILED_ERROR);
    }
    if ((status === "skipped" || status === "unavailable") && (recipientCount !== 0 || reason === null)) {
      throw new Error(SOS_SEND_FAILED_ERROR);
    }

    byKind.set(kind, { kind, status, recipientCount, reason });
  }

  if (byKind.size !== SOS_UNIT_ORDER.length) {
    throw new Error(SOS_SEND_FAILED_ERROR);
  }

  return {
    id: payload.id,
    destinationName: typeof payload.destinationName === "string" ? payload.destinationName : null,
    nearestFacilityName: typeof payload.nearestFacilityName === "string" ? payload.nearestFacilityName : null,
    gate: typeof payload.gate === "string" ? payload.gate : null,
    deduplicated: payload.deduplicated,
    totalRecipients: payload.totalRecipients,
    groups: SOS_UNIT_ORDER.map((kind) => byKind.get(kind)!),
  };
}

export function sosSkipReasonMessage(kind: SosUnitKind, reason: SosSkipReason | null): string | null {
  if (!reason) return null;
  switch (reason) {
    case "stale_gps":
      return "Nearby responders could not be selected because your GPS location is outdated.";
    case "missing_gps":
      return "Nearby responders could not be selected because no GPS location was available.";
    case "no_destination":
      return "Destination responders were skipped because no destination was registered.";
    case "no_active_map":
      return "Nearby responders were skipped because the campus map is unavailable.";
    case "no_eligible_responders":
      return `${GROUP_DISPLAY_NAMES[kind]} has no active responders assigned.`;
  }
}

export function summarizeSosDispatch(result: VisitorSosDispatchResult): VisitorSosDispatchSummary {
  const totalGroups = result.groups.length;
  const coveredCount = result.groups.filter(
    (group) => group.status === "queued" || group.status === "acknowledged",
  ).length;
  const acknowledgedCount = result.groups.filter((group) => group.status === "acknowledged").length;
  const partial = coveredCount < totalGroups;
  const headerLabel = acknowledgedCount === totalGroups
    ? `All ${totalGroups} response groups acknowledged`
    : coveredCount === totalGroups
      ? `Queued for all ${totalGroups} response groups`
      : `Queued for ${coveredCount} of ${totalGroups} response groups`;
  const reasons = result.groups
    .filter((group) => group.status === "skipped" || group.status === "unavailable")
    .map((group) => sosSkipReasonMessage(group.kind, group.reason))
    .filter((message): message is string => Boolean(message));
  const baseSummary = coveredCount === totalGroups
    ? `SOS queued for all ${totalGroups} response groups.`
    : `SOS queued for ${coveredCount} of ${totalGroups} response groups.`;
  const summaryText = reasons.length ? `${baseSummary} ${reasons.join(" ")}` : baseSummary;

  return {
    coveredCount,
    acknowledgedCount,
    totalGroups,
    partial,
    headerLabel,
    reasons,
    summaryText,
  };
}

export function buildSosRecipientUnits(context: {
  destinationName?: string | null;
  nearestFacilityName?: string | null;
  gateCode?: string | null;
}): VisitorSosUnit[] {
  const destination = context.destinationName?.trim();
  const nearest = context.nearestFacilityName?.trim();
  const gate = context.gateCode?.trim() || "Gate 2";
  return [
    {
      kind: "health_service",
      label: "PNP Health Service",
      detail: "General Hospital · Medical response",
    },
    {
      kind: "destination",
      label: destination || "Registered destination",
      detail: "Facility going to",
    },
    {
      kind: "nearest",
      label: nearest || "Nearest campus building",
      detail: "Facility near / from",
    },
    {
      kind: "gate",
      label: "Gate 2 Duty Officers",
      detail: `Perimeter security · ${gate}`,
    },
  ];
}

export async function sendVisitorSos(visitId: string): Promise<VisitorSosDispatchResult> {
  const typedSupabase = await getSupabase();
  const { data, error } = await typedSupabase.rpc("send_visitor_sos_v1", { p_visit_id: visitId });
  if (error) throw new Error(SOS_SEND_FAILED_ERROR);
  return parseVisitorSosDispatchResult(data);
}

export async function loadVisitorSos(history: boolean, before?: VisitorSos) {
  const typedSupabase = await getSupabase();
  const { data, error } = await typedSupabase.rpc("list_visitor_sos_v1", {
    p_history: history,
    ...(before ? { p_before: before.createdAt, p_before_id: before.id } : {}),
  });
  if (error || !Array.isArray(data)) throw new Error("SOS notifications are unavailable. Try again.");
  return data as unknown as VisitorSos[];
}

export async function acknowledgeVisitorSos(id: string) {
  const typedSupabase = await getSupabase();
  const { error } = await typedSupabase.rpc("acknowledge_visitor_sos_v1", { p_sos_id: id });
  if (error) throw new Error("Acknowledgement could not be saved. Try again.");
}

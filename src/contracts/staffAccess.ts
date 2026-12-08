export type StaffRole = "admin" | "editor" | "gate_officer" | "lobby_officer";
export type AuthIdentity =
  | { app_metadata?: Record<string, unknown>; banned_until?: string | null }
  | null
  | undefined;

export function getDirectoryStaffRole(user: AuthIdentity): StaffRole | null {
  const role = user?.app_metadata?.role;
  return role === "admin" || role === "editor" || role === "gate_officer" || role === "lobby_officer"
    ? role
    : null;
}

export function isStaffUserArchived(
  user: AuthIdentity,
  nowMs = Date.now(),
): boolean {
  if (!user) return false;
  if (user.app_metadata?.archived === true) return true;
  const bannedUntil = user.banned_until;
  if (typeof bannedUntil === "string" && bannedUntil.trim()) {
    const parsed = Date.parse(bannedUntil);
    if (Number.isFinite(parsed) && parsed > nowMs) return true;
  }
  return false;
}

export function staffRole(user: AuthIdentity): StaffRole | null {
  if (isStaffUserArchived(user)) return null;
  return getDirectoryStaffRole(user);
}
export const isStaffUser = (user: AuthIdentity): boolean =>
  staffRole(user) !== null;
export const canEditMaps = (user: AuthIdentity): boolean => {
  const role = staffRole(user);
  return role === "admin" || role === "editor";
};
export const staffRoleLabel = (role: StaffRole | null): string =>
  role === "gate_officer"
    ? "Gate officer"
    : role === "lobby_officer"
      ? "Lobby officer"
      : role === "editor"
        ? "Editor"
        : role === "admin"
          ? "Admin"
          : "Staff";

export function canAccessVisitorArrivals(role: StaffRole | null): boolean {
  return role === "admin" || role === "gate_officer" || role === "lobby_officer";
}

export function canViewAnalyticsArrivals(role: StaffRole | null): boolean {
  return role === "admin";
}

export function canOpenStaffView(user: AuthIdentity, view: string): boolean {
  const role = staffRole(user);
  if (!role) return false;
  if (view === "builder") return role === "admin" || role === "editor";
  if (view === "visitors") return canAccessVisitorArrivals(role);
  return ["map", "activity", "simulator", "profile"].includes(view);
}

export interface ExpectedVisitorsMetric {
  count?: number;
  status: "loading" | "ready" | "unavailable";
}

export interface VisitorMapArrivalMetric extends ExpectedVisitorsMetric {
  label: "Expected visitors" | "Unread arrivals";
}

export function canViewExpectedVisitors(role: StaffRole | null): boolean {
  return role === "lobby_officer";
}

export function buildExpectedVisitorsMetric(
  role: StaffRole | null,
  inbox: { unreadCount?: number; expectedCount?: number } | null,
  error: string | null,
): ExpectedVisitorsMetric | undefined {
  if (!canViewExpectedVisitors(role)) return undefined;
  const count = inbox?.expectedCount;
  return {
    count,
    status: count !== undefined ? "ready" : error || inbox ? "unavailable" : "loading",
  };
}

export function buildVisitorMapArrivalMetric(
  role: StaffRole | null,
  inbox: { unreadCount: number; expectedCount?: number } | null,
  error: string | null,
): VisitorMapArrivalMetric | null {
  if (!canAccessVisitorArrivals(role)) return null;
  const expected = buildExpectedVisitorsMetric(role, inbox, error);
  if (expected) {
    return {
      label: "Expected visitors",
      count: expected.count,
      status: expected.status,
    };
  }
  return {
    label: "Unread arrivals",
    count: inbox?.unreadCount,
    status: inbox !== null ? "ready" : error ? "unavailable" : "loading",
  };
}

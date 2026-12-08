import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../src/contracts/database.types";
import type { CivilianVisitorActivation } from "../src/contracts/visitorSession";

/** The caller supplies the authenticated identity, never a visitor ID from a URL. */
export async function findRecoverableVisitorSession(
  db: SupabaseClient<Database>, userId: string,
): Promise<CivilianVisitorActivation | null> {
  const { data: visit, error: visitError } = await db.from("visitor_visits")
    .select("id, anonymous_user_id, full_name, session_id, gate_code, destination_facility_id, destination_name, destination_place_id, navigation_release_id")
    .eq("anonymous_user_id", userId).eq("status", "active").maybeSingle();
  if (visitError) throw visitError;
  if (!visit?.session_id || (!visit.destination_facility_id && !visit.destination_place_id)) return null;
  const { data: session, error: sessionError } = await db.from("active_sessions")
    .select("session_id, user_id, visitor_visit_id, is_geofenced, is_in_restricted_zone, current_zone_id, map_canvas_id, map_version")
    .eq("session_id", visit.session_id).eq("user_id", userId).eq("visitor_visit_id", visit.id)
    .eq("status", "active").gt("expires_at", new Date().toISOString()).maybeSingle();
  if (sessionError) throw sessionError;
  if (!session || (!session.map_canvas_id && !visit.navigation_release_id) || !session.map_version) return null;
  return {
    userName: visit.full_name || "Civilian visitor", userId,
    visitorVisitId: visit.id, sessionId: session.session_id, gateCode: visit.gate_code,
    destinationKey: visit.destination_place_id || `facility:${visit.destination_facility_id}`,
    destinationName: visit.destination_name ?? undefined,
    safety: {
      is_within_geofence: session.is_geofenced,
      is_in_restricted_zone: session.is_in_restricted_zone,
      zone_id: session.current_zone_id, map_canvas_id: session.map_canvas_id || `navigation:${visit.navigation_release_id}`, map_version: session.map_version,
    },
  };
}

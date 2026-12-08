import type { CampRoadblock } from "../contracts/runtimeOperations";
import { parseNetwork } from "../features/network/graph";
import { solveClientNavigationRoute } from "../features/network/clientRouteSolver";
import type { Coordinate, NavigationNetwork, NetworkRoute, TravelMode } from "../features/network/types";

export const NETWORK_CHANGED_EVENT = "campnavi:navigation-network-changed";
export interface RpcClient { rpc(name: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }> }

const messages: Record<string, string> = {
  NETWORK_UNAVAILABLE: "The Camp Crame navigation network is not available yet.",
  NETWORK_CHANGED: "The map changed. Refresh the map and calculate the route again.",
  NO_AVAILABLE_ROUTE: "No available route reaches this entrance. Check its paths and access settings.",
  START_OFF_NETWORK: "Your GPS location cannot be matched to an open walkway. Move to an open area and retry.",
  DESTINATION_UNAVAILABLE: "This building is not available for visitor navigation.",
  CHOOSE_DESTINATION: "Choose a destination first.",
  ADMIN_REQUIRED: "Sign in as an administrator or map editor to edit or test a draft.",
  PUBLIC_DESTINATION_REQUIRED: "Place at least one public building and connect its entrance before making the network available.",
  REVIEW_REQUIRED: "Record the field and access review before making this draft available.",
  RESTRICTED_PATH: "A public path touches a restricted area. Close or redraw it before publication.",
  PUBLIC_PATH_DISCONNECTED: "An open public path is disconnected from Gate 2.",
  VERSION_CONFLICT: "This map version was changed in another session. Save a new version to keep your edits, or reopen the cloud version.",
  VERSION_NOT_FOUND: "This map version is unavailable for your account. Refresh the version list.",
  VERSION_ARCHIVED: "Restore this archived map version before opening, editing, or publishing it.",
  VERSION_NOT_ARCHIVED: "This map version is not archived. Refresh the version list.",
  ACTIVE_VERSION_CANNOT_ARCHIVE: "Publish another map version before archiving the map currently used by visitors.",
  VERSION_EDIT_FORBIDDEN: "Only the map owner and invited collaborators can edit this version. Ask its owner for access.",
  VERSION_OWNER_REQUIRED: "Only the map owner can manage collaborators or this version's lifecycle.",
  INVALID_COLLABORATOR: "Enter the registered email of another administrator or editor.",
  ACCESS_REQUEST_NOT_PENDING: "This access request was already reviewed. Refresh the requests before continuing.",
  PUBLICATION_NOT_CONFIRMED: "The server did not confirm publication. The current visitor map is unchanged.",
  INVALID_VERSION_NAME: "Give the map version a name between 1 and 120 characters.",
};
async function invoke(name: string, args: Record<string, unknown>, client?: RpcClient): Promise<unknown> {
  // Runtime response validation is kept at this seam; new RPCs can be used
  // before the generated provider-wide schema is refreshed.
  const database: RpcClient = client ?? (await import("./supabase")).supabase as unknown as RpcClient;
  const { data, error } = await database.rpc(name, args);
  if (error) {
    if (error.code === "PGRST202" || error.code === "42883") throw new Error("Navigation network setup is not installed on the server. Keep a device backup and ask the administrator to apply the navigation migration.");
    const code = Object.keys(messages).find((item) => error.message.includes(item));
    if (code === "NETWORK_CHANGED" && typeof window !== "undefined") window.dispatchEvent(new Event(NETWORK_CHANGED_EVENT));
    if (code) throw new Error(messages[code]);
    if (error.message.includes("ENTRANCE_UNREACHABLE")) throw new Error(error.message.replace("ENTRANCE_UNREACHABLE:", "No path from Gate 2 reaches"));
    throw new Error("The navigation service could not complete this action. Your device draft is unchanged. Try again.");
  }
  return data;
}
const isRecord = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);

export interface NavigationMapVersion {
  id: string; name: string; revision: number; savedAt: string;
  owner?: { id: string; name: string };
  lastEditedBy?: { id: string; name: string } | null;
  access?: "owner" | "editor" | "viewer";
  pendingRequests?: number;
  archivedAt?: string | null;
  publication?: { networkId: string; revision: number; publishedAt: string; active: boolean } | null;
  summary?: { buildings: number; paths: number; entrances: number };
  preview?: { paths: Coordinate[][]; buildings: Coordinate[] };
}
const versionId = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
const releaseId = (value: unknown): value is string => typeof value === "string" && /^[1-9][0-9]*$/.test(value);
const timestamp = (value: unknown): value is string => typeof value === "string" && Number.isFinite(Date.parse(value));
function mapVersion(value: unknown): NavigationMapVersion {
  if (!isRecord(value) || !versionId(value.id) || typeof value.name !== "string" || !value.name.trim()
    || value.name.length > 120 || typeof value.revision !== "number" || !Number.isSafeInteger(value.revision) || value.revision < 1
    || typeof value.savedAt !== "string" || !Number.isFinite(Date.parse(value.savedAt))) throw new Error("The server returned an invalid map version.");
  const parsed: NavigationMapVersion = { id: value.id, name: value.name, revision: value.revision, savedAt: value.savedAt };
  for (const key of ["owner", "lastEditedBy"] as const) {
    const person = value[key];
    if (key === "lastEditedBy" && person === null) { parsed.lastEditedBy = null; continue; }
    if (person === undefined) continue;
    if (!isRecord(person) || !versionId(person.id) || typeof person.name !== "string" || !person.name.trim()) throw new Error("The server returned invalid map attribution.");
    parsed[key] = { id: person.id, name: person.name };
  }
  if (value.access !== undefined) {
    if (value.access !== "owner" && value.access !== "editor" && value.access !== "viewer") throw new Error("The server returned invalid map permissions.");
    parsed.access = value.access;
  }
  if (value.pendingRequests !== undefined) {
    if (typeof value.pendingRequests !== "number" || !Number.isSafeInteger(value.pendingRequests) || value.pendingRequests < 0) throw new Error("The server returned an invalid access request count.");
    parsed.pendingRequests = value.pendingRequests;
  }
  if (value.archivedAt !== undefined) {
    if (value.archivedAt === null) parsed.archivedAt = null;
    else if (timestamp(value.archivedAt)) parsed.archivedAt = value.archivedAt;
    else throw new Error("The server returned an invalid map archive status.");
  }
  if (value.publication !== undefined) {
    const publication = value.publication;
    if (publication === null) parsed.publication = null;
    else {
      if (!isRecord(publication) || !releaseId(publication.networkId) || typeof publication.revision !== "number"
        || !Number.isSafeInteger(publication.revision) || publication.revision < 1 || publication.revision > parsed.revision
        || !timestamp(publication.publishedAt) || typeof publication.active !== "boolean" || (parsed.archivedAt && publication.active)) {
        throw new Error("The server returned an invalid map publication status.");
      }
      parsed.publication = { networkId: publication.networkId, revision: publication.revision, publishedAt: publication.publishedAt, active: publication.active };
    }
  }
  if (value.summary !== undefined) {
    const summary = value.summary;
    if (!isRecord(summary) || ![summary.buildings, summary.paths, summary.entrances].every(count => typeof count === "number" && Number.isSafeInteger(count) && count >= 0)) throw new Error("The server returned invalid map counts.");
    parsed.summary = summary as unknown as NonNullable<NavigationMapVersion["summary"]>;
  }
  if (value.preview !== undefined) {
    const preview = value.preview;
    const coordinate = (point: unknown): point is Coordinate => Array.isArray(point) && point.length === 2 && point.every(value => typeof value === "number" && Number.isFinite(value)) && Math.abs(point[0]) <= 180 && Math.abs(point[1]) <= 90;
    if (!isRecord(preview) || !Array.isArray(preview.paths) || preview.paths.length > 120 || !preview.paths.every(path => Array.isArray(path) && path.length <= 1000 && path.every(coordinate))
      || !Array.isArray(preview.buildings) || preview.buildings.length > 120 || !preview.buildings.every(coordinate)) throw new Error("The server returned an invalid map preview.");
    parsed.preview = preview as unknown as NonNullable<NavigationMapVersion["preview"]>;
  }
  return parsed;
}
export async function listNavigationMapVersions(client?: RpcClient): Promise<NavigationMapVersion[]> {
  const data = await invoke("list_navigation_map_versions_v1", {}, client);
  if (!Array.isArray(data)) throw new Error("The server returned an invalid map version list.");
  const versions = data.map(mapVersion);
  if (new Set(versions.map(version => version.id)).size !== versions.length) throw new Error("The server returned duplicate map versions.");
  return versions;
}
export interface NavigationMapActivity {
  id: string; mapId: string; mapName: string; revision: number;
  action: "created" | "saved" | "archived" | "restored" | "baseline";
  editorId: string | null; editorName: string; occurredAt: string;
}
export interface MapActivityPage { items: NavigationMapActivity[]; hasMore: boolean; nextCursor: string | null }
export async function listNavigationMapActivity(before: string | null = null, client?: RpcClient): Promise<MapActivityPage> {
  if (before !== null && !releaseId(before)) throw new Error("Choose a valid activity page.");
  const data = await invoke("list_navigation_map_activity_v1", { p_before_id: before, p_limit: 20 }, client);
  if (!isRecord(data) || !Array.isArray(data.items) || data.items.length > 20 || typeof data.hasMore !== "boolean"
    || (data.nextCursor !== null && !releaseId(data.nextCursor))) throw new Error("The server returned invalid map activity.");
  const items = data.items.map((item): NavigationMapActivity => {
    if (!isRecord(item) || !releaseId(item.id) || !versionId(item.mapId) || typeof item.mapName !== "string" || !item.mapName.trim()
      || typeof item.revision !== "number" || !Number.isSafeInteger(item.revision) || item.revision < 1
      || !["created", "saved", "archived", "restored", "baseline"].includes(String(item.action))
      || (item.editorId !== null && !versionId(item.editorId)) || typeof item.editorName !== "string" || !item.editorName.trim()
      || !timestamp(item.occurredAt)) throw new Error("The server returned invalid map activity.");
    return item as unknown as NavigationMapActivity;
  });
  if (items.some((item,index) => (before !== null && BigInt(item.id) >= BigInt(before)) || (index > 0 && BigInt(item.id) >= BigInt(items[index-1].id)))
    || (data.hasMore ? !items.length || data.nextCursor !== items.at(-1)?.id : data.nextCursor !== null)) throw new Error("The server returned invalid map activity pagination.");
  return { items, hasMore: data.hasMore, nextCursor: data.nextCursor as string | null };
}
export async function getNavigationMapVersion(id: string, client?: RpcClient): Promise<NavigationMapVersion & { network: NavigationNetwork }> {
  if (!versionId(id)) throw new Error("Choose a valid saved map version.");
  const data = await invoke("get_navigation_map_version_v1", { p_id: id }, client);
  const version = mapVersion(data);
  if (version.id !== id || !isRecord(data)) throw new Error("The server returned a different map version.");
  if (version.archivedAt) throw new Error(messages.VERSION_ARCHIVED);
  return { ...version, network: parseNetwork(data.network) };
}
export async function previewNavigationMapVersion(id: string, client?: RpcClient): Promise<NavigationMapVersion & { network: NavigationNetwork }> {
  if (!versionId(id)) throw new Error("Choose a valid saved map version.");
  const data = await invoke("get_navigation_map_version_v1", { p_id: id }, client);
  if (!isRecord(data) || data.id !== id) throw new Error("The server returned a different map version.");
  return { ...mapVersion(data), network: parseNetwork(data.network) };
}

export interface MapCollaborator { id: string; name: string; email: string }
function collaborators(value: unknown): MapCollaborator[] {
  if (!Array.isArray(value) || !value.every(person => isRecord(person) && versionId(person.id) && typeof person.name === "string" && typeof person.email === "string")) throw new Error("The server returned an invalid collaborator list.");
  return value as MapCollaborator[];
}
export async function listMapCollaborators(id: string, client?: RpcClient): Promise<MapCollaborator[]> {
  if (!versionId(id)) throw new Error("Choose a valid saved map version.");
  return collaborators(await invoke("list_navigation_map_collaborators_v1", { p_id: id }, client));
}
export async function setMapCollaborator(id: string, email: string, enabled: boolean, client?: RpcClient): Promise<MapCollaborator[]> {
  if (!versionId(id) || !email.trim() || email.length > 254) throw new Error(messages.INVALID_COLLABORATOR);
  const normalized = email.trim().toLowerCase();
  const saved = collaborators(await invoke("set_navigation_map_collaborator_v1", { p_id: id, p_email: normalized, p_enabled: enabled }, client));
  if (saved.some(person => person.email.toLowerCase() === normalized) !== enabled) throw new Error("The server did not confirm the collaborator change.");
  return saved;
}
export type MapAccessRequestStatus = "none" | "pending" | "approved" | "declined";
export interface MapAccessRequest extends MapCollaborator { requestedAt: string }
function accessRequestStatus(value: unknown): MapAccessRequestStatus {
  if (!isRecord(value) || typeof value.status !== "string" || !["none", "pending", "approved", "declined"].includes(value.status)) throw new Error("The server returned an invalid access request status.");
  return value.status as MapAccessRequestStatus;
}
function accessRequests(value: unknown): MapAccessRequest[] {
  const people = collaborators(value);
  if (!people.every(person => timestamp((person as MapAccessRequest).requestedAt)) || new Set(people.map(person => person.id)).size !== people.length) throw new Error("The server returned an invalid access request list.");
  return people as MapAccessRequest[];
}
export async function getMapAccessRequest(id: string, client?: RpcClient): Promise<MapAccessRequestStatus> {
  if (!versionId(id)) throw new Error("Choose a valid saved map version.");
  return accessRequestStatus(await invoke("get_navigation_map_access_request_v1", { p_id: id }, client));
}
export async function requestMapAccess(id: string, client?: RpcClient): Promise<MapAccessRequestStatus> {
  if (!versionId(id)) throw new Error("Choose a valid saved map version.");
  const status = accessRequestStatus(await invoke("request_navigation_map_access_v1", { p_id: id }, client));
  if (status !== "pending" && status !== "approved") throw new Error("The server did not confirm your access request.");
  return status;
}
export async function listMapAccessRequests(id: string, client?: RpcClient): Promise<MapAccessRequest[]> {
  if (!versionId(id)) throw new Error("Choose a valid saved map version.");
  return accessRequests(await invoke("list_navigation_map_access_requests_v1", { p_id: id }, client));
}
export async function decideMapAccessRequest(id: string, requesterId: string, approve: boolean, client?: RpcClient): Promise<{ requests: MapAccessRequest[]; collaborators: MapCollaborator[] }> {
  if (!versionId(id) || !versionId(requesterId)) throw new Error("Choose a valid map and access request.");
  const data = await invoke("decide_navigation_map_access_request_v1", { p_id: id, p_requester: requesterId, p_approve: approve }, client);
  if (!isRecord(data)) throw new Error("The server did not confirm the access decision.");
  const result = { requests: accessRequests(data.requests), collaborators: collaborators(data.collaborators) };
  if (result.requests.some(person => person.id === requesterId) || (approve && !result.collaborators.some(person => person.id === requesterId))) throw new Error("The server did not confirm the access decision.");
  return result;
}
export async function saveNavigationMapVersion(input: { id?: string; name: string; revision?: number; network: NavigationNetwork }, client?: RpcClient): Promise<NavigationMapVersion> {
  const name = input.name.trim();
  if (!name || name.length > 120) throw new Error(messages.INVALID_VERSION_NAME);
  if (input.id !== undefined && (!versionId(input.id) || !Number.isSafeInteger(input.revision) || input.revision! < 1)) throw new Error("Reopen this map version before saving, or save as a new version.");
  const data = await invoke("save_navigation_map_version_v1", { p_id: input.id ?? null, p_name: name,
    p_network: parseNetwork(input.network), p_expected_revision: input.id ? input.revision ?? null : null }, client);
  const saved = mapVersion(data);
  if ((input.id && saved.id !== input.id) || saved.name !== name || saved.archivedAt || saved.revision !== (input.id ? (input.revision ?? 0) + 1 : 1)) throw new Error("The server did not confirm this map version save.");
  return saved;
}

type SavedMapVersionIdentity = Pick<NavigationMapVersion, "id" | "revision">;
function assertSavedMapVersion(version: SavedMapVersionIdentity): void {
  if (!versionId(version.id) || !Number.isSafeInteger(version.revision) || version.revision < 1) {
    throw new Error("Reopen this map version before changing it, or refresh the version list.");
  }
}
async function setMapVersionArchived(version: SavedMapVersionIdentity, archived: boolean, client?: RpcClient): Promise<NavigationMapVersion> {
  assertSavedMapVersion(version);
  const data = await invoke(archived ? "archive_navigation_map_version_v1" : "restore_navigation_map_version_v1",
    { p_id: version.id, p_expected_revision: version.revision }, client);
  const saved = mapVersion(data);
  if (saved.id !== version.id || saved.revision !== version.revision + 1
    || (archived ? !saved.archivedAt : saved.archivedAt !== null)) throw new Error("The server did not confirm this map version archive change.");
  return saved;
}
export function archiveNavigationMapVersion(version: SavedMapVersionIdentity, client?: RpcClient): Promise<NavigationMapVersion> {
  return setMapVersionArchived(version, true, client);
}
export function restoreNavigationMapVersion(version: SavedMapVersionIdentity, client?: RpcClient): Promise<NavigationMapVersion> {
  return setMapVersionArchived(version, false, client);
}
export interface NavigationMapPublicationResult { networkId: string; versionId: string; revision: number; publishedAt: string }
/** Publish the saved server revision through the existing review and routing guards. */
export async function publishNavigationMapVersion(version: SavedMapVersionIdentity, client?: RpcClient): Promise<NavigationMapPublicationResult> {
  assertSavedMapVersion(version);
  const data = await invoke("publish_navigation_map_version_v1", { p_id: version.id, p_expected_revision: version.revision }, client);
  if (!isRecord(data) || data.versionId !== version.id || data.revision !== version.revision || !releaseId(data.networkId)
    || !timestamp(data.publishedAt)) throw new Error("The server did not confirm this map version publication.");
  return { networkId: data.networkId, versionId: data.versionId, revision: data.revision, publishedAt: data.publishedAt };
}
export interface NavigationPublication {
  networkId: string; versionId: string | null; versionName: string | null; revision: number | null; publishedAt: string;
}
/** Shared live metadata is visible to admins; other owners' draft geometry stays private. */
export async function getNavigationPublication(client?: RpcClient): Promise<NavigationPublication | null> {
  const data = await invoke("get_navigation_publication_v1", {}, client);
  if (data === null) return null;
  if (!isRecord(data) || !releaseId(data.networkId) || !timestamp(data.publishedAt)) throw new Error("The server returned an invalid visitor map publication.");
  if (data.versionId === null) {
    if (data.versionName !== null || data.revision !== null) throw new Error("The server returned an invalid visitor map publication.");
    return { networkId: data.networkId, versionId: null, versionName: null, revision: null, publishedAt: data.publishedAt };
  }
  if (!versionId(data.versionId) || typeof data.versionName !== "string" || !data.versionName.trim() || data.versionName.length > 120
    || typeof data.revision !== "number" || !Number.isSafeInteger(data.revision) || data.revision < 1) throw new Error("The server returned an invalid visitor map publication.");
  return { networkId: data.networkId, versionId: data.versionId, versionName: data.versionName, revision: data.revision, publishedAt: data.publishedAt };
}

export async function loadNavigationNetwork(draft = false, client?: RpcClient): Promise<{ network: NavigationNetwork; networkId: string | null; savedAt: string; mapVersion?: NavigationMapVersion } | null> {
  const data = await invoke("get_navigation_network_v1", { p_draft: draft }, client);
  if (data === null) return null;
  if (!isRecord(data) || typeof data.savedAt !== "string" || !(data.networkId === null || typeof data.networkId === "string")) throw new Error("The server returned an invalid navigation network.");
  const version = draft && data.mapVersion != null ? mapVersion(data.mapVersion) : undefined;
  if (version?.archivedAt) throw new Error(messages.VERSION_ARCHIVED);
  return { network: parseNetwork(data.network), networkId: typeof data.networkId === "string" ? data.networkId : null, savedAt: data.savedAt,
    ...(version ? { mapVersion: version } : {}) };
}
export async function saveNavigationNetwork(network: NavigationNetwork, client?: RpcClient): Promise<string> {
  const data = await invoke("save_navigation_network_v1", { p_network: parseNetwork(network) }, client);
  if (!isRecord(data) || typeof data.savedAt !== "string") throw new Error("The server did not confirm the save.");
  return data.savedAt;
}
export async function activateNavigationNetwork(network: NavigationNetwork, client?: RpcClient): Promise<string> {
  const parsed = parseNetwork(network);
  const sourceDerived = parsed.edges.some((edge) => edge.sourceUrl || /^(campus-|starter-|osm-way-)/.test(edge.id));
  if (parsed.review?.status === "proposed" || (sourceDerived && parsed.review?.status !== "verified")) throw new Error("Record the field and access review before making this draft available.");
  if (parsed.review || parsed.restrictedAreas?.length || sourceDerived) {
    const policy = await invoke("navigation_network_policy_v1", {}, client);
    if (!isRecord(policy) || typeof policy.version !== "number" || !Number.isInteger(policy.version) || policy.version < 3) throw new Error("Install the navigation review and visibility migration and source review guard before publishing this network.");
  }
  if (parsed.edges.some(edge => edge.modes) || parsed.entrances.some(entrance => entrance.modes)) {
    const policy = await invoke("navigation_network_policy_v1", {}, client);
    if (!isRecord(policy) || typeof policy.version !== "number" || policy.version < 4) throw new Error("Install the walking and vehicle routing migration before publishing travel permissions.");
  }
  const { reference: _privateImage, ...geometry } = parsed;
  const data = await invoke("activate_navigation_network_v1", { p_network: geometry }, client);
  if (!isRecord(data) || typeof data.networkId !== "string") throw new Error("The server did not confirm activation.");
  return data.networkId;
}

export async function calculateNetworkRoute(input: {
  roadblocks?: readonly CampRoadblock[];
  travelMode?: TravelMode;
  destinations: string[];
  network?: NavigationNetwork;
  networkId?: string | null;
  startNode?: string;
  startPoint?: Coordinate;
}, client?: RpcClient): Promise<NetworkRoute> {
  // Local draft tests remain responsive; live routes use the current server policy.
  if (!client && input.network && !input.networkId) {
    return solveClientNavigationRoute({
      network: input.network,
      destinations: input.destinations,
      startNode: input.startNode,
      startPoint: input.startPoint,
      networkId: input.networkId,
      travelMode: input.travelMode,
      roadblocks: input.roadblocks,
    });
  }

  // A supplied RPC client and every live route share the same request validation.
  const { reference: _privateImage, ...geometry } = input.network ?? {};
  const data = await invoke(input.travelMode ? "calculate_navigation_route_v2" : "calculate_navigation_route_v1", {
    ...(input.travelMode ? { p_travel_mode: input.travelMode } : {}),
    p_destinations: input.destinations, p_start_node: input.startNode ?? null,
    p_start_point: input.startPoint ?? null, p_draft: input.network && !input.networkId ? geometry : null,
    p_expected_network_id: input.networkId ?? null,
  }, client);
  const point = (value: unknown): value is Coordinate => Array.isArray(value) && value.length === 2 && value.every((v) => typeof v === "number" && Number.isFinite(v)) && Math.abs(value[0]) <= 180 && Math.abs(value[1]) <= 90;
  if (!isRecord(data) || !["found", "already_there"].includes(String(data.status)) || typeof data.distanceM !== "number" || !Number.isFinite(data.distanceM) || data.distanceM < 0
    || !(data.networkId === null || typeof data.networkId === "string") || (input.networkId && data.networkId !== input.networkId)
    || (input.travelMode && data.travelMode !== input.travelMode)
    || !Array.isArray(data.coordinates) || !data.coordinates.length || !data.coordinates.every(point)
    || !Array.isArray(data.edgeIds) || !data.edgeIds.every((id) => typeof id === "string")
    || JSON.stringify(data.stops) !== JSON.stringify(input.destinations) || !Array.isArray(data.legs) || data.legs.length !== input.destinations.length
    || !data.legs.every((leg, i) => isRecord(leg) && leg.placeId === input.destinations[i] && typeof leg.distanceM === "number" && Number.isFinite(leg.distanceM) && leg.distanceM >= 0 && Array.isArray(leg.coordinates) && leg.coordinates.every(point))) throw new Error("The route response did not match this request. Run the route again.");
  return data as unknown as NetworkRoute;
}

import { checkNetwork, distanceMeters, reachableNodes } from "./graph";
import { pointInPolygon } from "./networkGeometry";
import { solveClientNavigationRoute } from "./clientRouteSolver";
import { draftRouteNetwork } from "./networkReview";
import { networkForTravelMode, travelModes } from "./travelMode";
import type { Coordinate, NavigationNetwork, TravelMode } from "./types";

export type FindingSeverity = "error" | "warning" | "info";
export interface PublicationFinding {
  id: string; severity: FindingSeverity;
  category: "version" | "connectivity" | "access" | "security" | "data" | "change";
  message: string; targetId?: string; point?: Coordinate;
}
export interface RestrictedZoneInput {
  id: string;
  name?: string;
  coordinates: Coordinate[];
}
export interface PublicationContext {
  /** Owner of an active saved version, or an unsaved draft the owner will save on publish. */
  canPublish: boolean; archived: boolean; newerRevision: boolean; lifecycleReady: boolean;
  /** Public network visitors use now, when known. */
  live?: NavigationNetwork | null;
  /** Active restricted zones enforced by the server from the published map canvas. */
  externalRestrictedAreas?: readonly RestrictedZoneInput[];
}
export interface PublicationValidation {
  findings: PublicationFinding[]; blocking: boolean;
  coverage: Partial<Record<TravelMode, { routable: number; total: number }>>;
}

const ENTRANCE_DISTANCE_WARNING_M = 40;
const label = (place: { code: string; name: string }) => place.code || place.name;

/** Automatic publication checks. The server repeats its own guards; this only explains and blocks early. */
export function validatePublication(network: NavigationNetwork, context: PublicationContext): PublicationValidation {
  const findings: PublicationFinding[] = [];
  const add = (finding: PublicationFinding) => findings.push(finding);
  const nodePoint = new Map(network.nodes.map(node => [node.id, node.point]));
  const externalZones = context.externalRestrictedAreas ?? [];
  const zones = [...(network.restrictedAreas ?? []), ...externalZones];
  const checkGraph: NavigationNetwork = externalZones.length
    ? { ...network, restrictedAreas: zones.map(zone => ({ id: zone.id, coordinates: zone.coordinates })) }
    : network;
  const publicPlaces = network.places.filter(place => place.access === "public" && place.point);
  const publicIds = new Set(publicPlaces.map(place => place.id));
  const approved = network.entrances.filter(entrance => entrance.approved && publicIds.has(entrance.placeId));

  // E1 version state
  if (!context.lifecycleReady) add({ id: "version-setup", severity: "error", category: "version", message: "Publication needs the map version lifecycle migration on the server." });
  if (context.archived) add({ id: "version-archived", severity: "error", category: "version", message: "This version is archived. Restore it before publishing." });
  if (context.newerRevision) add({ id: "version-newer", severity: "error", category: "version", message: "A newer revision of this map was saved elsewhere. Reopen it before publishing." });
  if (!context.canPublish) add({ id: "version-owner", severity: "error", category: "version", message: "Only the map owner can publish this version." });

  // E2 destinations exist
  if (!approved.length) add({ id: "no-destinations", severity: "error", category: "data", message: "Place at least one public building and give it an approved entrance." });

  // E3/E4/E5 structural errors (deduplicated/grouped), W4 unplaced buildings
  const disconnectedEdges: Array<{ id: string; point?: Coordinate }> = [];
  const restrictedEdges: Array<{ id: string; point?: Coordinate }> = [];
  for (const issue of checkNetwork(checkGraph)) {
    const place = network.places.find(item => item.id === issue.id);
    const edge = network.edges.find(item => item.id === issue.id);
    const point = place?.point ?? edge?.coordinates[0] ?? nodePoint.get(issue.id);
    if (issue.kind === "warning") {
      if (/place this building/i.test(issue.message)) {
        add({ id: `unplaced-${issue.id}`, severity: "warning", category: "data", message: issue.message, targetId: issue.id });
      }
      continue;
    }
    if (/entrance is not reachable from Gate 2/i.test(issue.message)) continue;
    if (/disconnected from Gate 2/i.test(issue.message)) {
      disconnectedEdges.push({ id: issue.id, point });
    } else if (/touches a restricted area/i.test(issue.message)) {
      restrictedEdges.push({ id: issue.id, point });
    } else if (/add a visitor entrance/i.test(issue.message)) {
      add({ id: `missing-entrance-${issue.id}`, severity: "error", category: "data", message: issue.message, targetId: issue.id, ...(point ? { point } : {}) });
    } else {
      add({ id: "no-open-paths", severity: "error", category: "connectivity", message: issue.message, targetId: issue.id, ...(point ? { point } : {}) });
    }
  }
  if (disconnectedEdges.length) {
    add({
      id: "disconnected-paths",
      severity: "error",
      category: "connectivity",
      message: `${disconnectedEdges.length} open public path ${disconnectedEdges.length === 1 ? "segment is" : "segments are"} disconnected from Gate 2.`,
      targetId: disconnectedEdges[0].id,
      ...(disconnectedEdges[0].point ? { point: disconnectedEdges[0].point } : {}),
    });
  }
  if (restrictedEdges.length) {
    add({
      id: "restricted-paths",
      severity: "error",
      category: "security",
      message: restrictedEdges.length === 1
        ? "A public path touches a restricted area. Close or redraw it."
        : `${restrictedEdges.length} public paths touch a restricted area. Close or redraw them.`,
      targetId: restrictedEdges[0].id,
      ...(restrictedEdges[0].point ? { point: restrictedEdges[0].point } : {}),
    });
  }

  // E6/E7 automatic route to every destination (deduplicated per building), W1 return route warnings
  const overallReached = reachableNodes(checkGraph);
  const routable = draftRouteNetwork(checkGraph);
  const coverage: PublicationValidation["coverage"] = {};
  const failedModes = new Map<string, TravelMode[]>();
  const noReturnByMode = new Map<TravelMode, Array<{ place: (typeof publicPlaces)[number]; point?: Coordinate }>>();

  for (const mode of ["walk", "vehicle"] as TravelMode[]) {
    const modeEntrances = approved.filter(entrance => travelModes(entrance).includes(mode));
    const destinations = [...new Set(modeEntrances.map(entrance => entrance.placeId))];
    if (!destinations.length) continue;
    let reached = 0;
    for (const placeId of destinations) {
      try {
        solveClientNavigationRoute({ network: routable, destinations: [placeId], travelMode: mode });
        reached++;
      } catch {
        const list = failedModes.get(placeId) ?? [];
        list.push(mode);
        failedModes.set(placeId, list);
      }
    }
    coverage[mode] = { routable: reached, total: destinations.length };

    const permitted = networkForTravelMode(checkGraph, mode);
    const forward = reachableNodes(permitted);
    const seenPlaces = new Set<string>();
    const noReturn: Array<{ place: (typeof publicPlaces)[number]; point?: Coordinate }> = [];
    for (const entrance of modeEntrances) {
      if (seenPlaces.has(entrance.placeId)) continue;
      if (!forward.has(entrance.nodeId) || reachableNodes(permitted, entrance.nodeId).has(network.entryNodeId)) continue;
      seenPlaces.add(entrance.placeId);
      const place = publicPlaces.find(item => item.id === entrance.placeId)!;
      noReturn.push({ place, point: nodePoint.get(entrance.nodeId) });
    }
    if (noReturn.length) noReturnByMode.set(mode, noReturn);
  }

  for (const [placeId, modes] of failedModes) {
    const place = publicPlaces.find(item => item.id === placeId)!;
    const message = modes.length === 2
      ? `${label(place)} cannot be reached from Gate 2 (walk and vehicle).`
      : modes[0] === "walk"
        ? `${label(place)} cannot be reached from Gate 2 by walking.`
        : `${label(place)} cannot be reached from Gate 2 by vehicle.`;
    add({ id: `route-unreachable-${placeId}`, severity: "error", category: "connectivity", message, targetId: placeId, point: place.point! });
  }

  for (const entrance of approved) {
    if (failedModes.has(entrance.placeId) || overallReached.has(entrance.nodeId)) continue;
    const place = publicPlaces.find(item => item.id === entrance.placeId)!;
    add({
      id: `unreachable-entrance-${entrance.id}`,
      severity: "error",
      category: "connectivity",
      message: `${label(place)}: an approved entrance is disconnected from Gate 2.`,
      targetId: place.id,
      point: nodePoint.get(entrance.nodeId) ?? place.point!,
    });
  }

  for (const [mode, entries] of noReturnByMode) {
    const word = mode === "walk" ? "Walking" : "Vehicle";
    const modeLabel = mode === "walk" ? "walking" : "vehicle";
    if (entries.length <= 3) {
      for (const entry of entries) {
        add({
          id: `return-${mode}-${entry.place.id}`,
          severity: "warning",
          category: "connectivity",
          message: `${word} visitors can reach ${label(entry.place)} but have no allowed return route to Gate 2.`,
          targetId: entry.place.id,
          ...(entry.point ? { point: entry.point } : {}),
        });
      }
    } else {
      add({
        id: `return-${mode}-many`,
        severity: "warning",
        category: "connectivity",
        message: `${entries.length} ${modeLabel} destinations have no allowed return route to Gate 2. Check one-way roads leading back to Gate 2.`,
        targetId: entries[0].place.id,
        ...(entries[0].point ? { point: entries[0].point } : {}),
      });
    }
  }

  // E8 destinations inside restricted areas
  if (zones.length) {
    for (const place of publicPlaces) if (zones.some(zone => pointInPolygon(place.point!, zone.coordinates)))
      add({ id: `restricted-place-${place.id}`, severity: "error", category: "security", message: `${label(place)} is public but sits inside a restricted area.`, targetId: place.id, point: place.point! });
    for (const entrance of approved) {
      const point = nodePoint.get(entrance.nodeId);
      if (point && zones.some(zone => pointInPolygon(point, zone.coordinates)))
        add({ id: `restricted-entrance-${entrance.id}`, severity: "error", category: "security", message: `${entrance.name} is an approved public entrance inside a restricted area.`, targetId: entrance.placeId, point });
    }
  }

  // W2 unverified proposed entrances (grouped)
  const proposed = approved.filter(entrance => /proposed|verify/i.test(entrance.name));
  if (proposed.length) add({ id: "proposed-entrances", severity: "warning", category: "access", message: `${proposed.length} approved entrance${proposed.length === 1 ? " is" : "s are"} still named as proposed or unverified. Confirm the physical doorways.`, targetId: proposed[0].placeId, point: nodePoint.get(proposed[0].nodeId) });

  // W3 entrance far from its building
  for (const entrance of approved) {
    const place = publicPlaces.find(item => item.id === entrance.placeId)!;
    const point = nodePoint.get(entrance.nodeId);
    if (point && distanceMeters(point, place.point!) > ENTRANCE_DISTANCE_WARNING_M)
      add({ id: `far-${entrance.id}`, severity: "warning", category: "data", message: `${label(place)} entrance is ${Math.round(distanceMeters(point, place.point!))} m from the building pin.`, targetId: place.id, point });
  }

  // W5 public dead ends (grouped)
  const degree = new Map<string, number>();
  for (const edge of network.edges) if (edge.open && edge.access === "public") for (const id of [edge.source, edge.target]) degree.set(id, (degree.get(id) ?? 0) + 1);
  const anchors = new Set([network.entryNodeId, ...network.entrances.map(entrance => entrance.nodeId)]);
  const deadEnds = [...degree].filter(([id, count]) => count === 1 && !anchors.has(id)).map(([id]) => id);
  if (deadEnds.length) add({ id: "dead-ends", severity: "warning", category: "data", message: `${deadEnds.length} public path${deadEnds.length === 1 ? " ends" : "s end"} without reaching an entrance or Gate 2.`, point: nodePoint.get(deadEnds[0]) });

  // I1 visitor-facing changes, I2 private content
  if (context.live) {
    const before = new Set(context.live.places.map(place => place.id));
    const added = publicPlaces.filter(place => !before.has(place.id)).length;
    const removed = context.live.places.filter(place => !publicIds.has(place.id));
    add({ id: "change-destinations", severity: "info", category: "change", message: `Compared with the live visitor map: ${added} destination${added === 1 ? "" : "s"} added, ${removed.length} removed.` });
    if (removed.length) add({ id: "change-removed", severity: "warning", category: "change", message: `Visitors will lose ${removed.length} destination${removed.length === 1 ? "" : "s"}: ${removed.slice(0, 5).map(label).join(", ")}${removed.length > 5 ? "…" : ""}.` });
  }
  const hidden = network.places.length - publicPlaces.length;
  if (network.reference || hidden) add({ id: "private-content", severity: "info", category: "change", message: `Not shown to visitors: ${[network.reference ? "the tracing image" : "", hidden ? `${hidden} non-public or unplaced building${hidden === 1 ? "" : "s"}` : ""].filter(Boolean).join(" and ")}.` });

  return { findings, blocking: findings.some(finding => finding.severity === "error"), coverage };
}

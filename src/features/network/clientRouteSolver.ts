import { distanceMeters, edgeLength, projectToSegment, publicNetwork } from "./graph";
import type { Coordinate, NavigationNetwork, NetworkEdge, NetworkNode, NetworkRoute, TravelMode } from "./types";
import type { CampRoadblock } from "../../contracts/runtimeOperations";
import { avoidRoadblocks } from "./roadblockRouting";
import { networkForTravelMode } from "./travelMode";

export interface ClientRouteOptions {
  roadblocks?: readonly CampRoadblock[];
  travelMode?: TravelMode;
  network: NavigationNetwork;
  destinations: string[];
  startNode?: string;
  startPoint?: Coordinate;
  networkId?: string | null;
}

interface GraphLink {
  targetNodeId: string;
  edgeId: string;
  cost: number;
  coordinates: Coordinate[];
}

interface ShortestPathLeg {
  distanceM: number;
  coordinates: Coordinate[];
  edgeIds: string[];
  endNodeId: string;
}

class SimpleMinHeap<T> {
  private items: Array<{ key: number; value: T }> = [];

  push(key: number, value: T) {
    this.items.push({ key, value });
    this.bubbleUp(this.items.length - 1);
  }

  pop(): T | undefined {
    if (this.items.length === 0) return undefined;
    const top = this.items[0].value;
    const bottom = this.items.pop()!;
    if (this.items.length > 0) {
      this.items[0] = bottom;
      this.bubbleDown(0);
    }
    return top;
  }

  get size(): number {
    return this.items.length;
  }

  private bubbleUp(index: number) {
    while (index > 0) {
      const parent = (index - 1) >> 1;
      if (this.items[index].key >= this.items[parent].key) break;
      const temp = this.items[index];
      this.items[index] = this.items[parent];
      this.items[parent] = temp;
      index = parent;
    }
  }

  private bubbleDown(index: number) {
    const length = this.items.length;
    while (true) {
      let smallest = index;
      const left = (index << 1) + 1;
      const right = left + 1;
      if (left < length && this.items[left].key < this.items[smallest].key) {
        smallest = left;
      }
      if (right < length && this.items[right].key < this.items[smallest].key) {
        smallest = right;
      }
      if (smallest === index) break;
      const temp = this.items[index];
      this.items[index] = this.items[smallest];
      this.items[smallest] = temp;
      index = smallest;
    }
  }
}

function coordinatesEqual(a: Coordinate, b: Coordinate, tolerance = 0.0000001): boolean {
  return Math.abs(a[0] - b[0]) <= tolerance && Math.abs(a[1] - b[1]) <= tolerance;
}

/**
 * Runs Dijkstra shortest-path solver on a filtered network graph.
 */
function solveDijkstraLeg(
  network: NavigationNetwork,
  startNodeId: string,
  endNodeId: string,
): ShortestPathLeg | null {
  const nodeMap = new Map<string, NetworkNode>();
  for (const node of network.nodes) {
    nodeMap.set(node.id, node);
  }

  const startNode = nodeMap.get(startNodeId);
  const endNode = nodeMap.get(endNodeId);
  if (!startNode || !endNode) return null;

  if (startNodeId === endNodeId) {
    return {
      distanceM: 0,
      coordinates: [startNode.point],
      edgeIds: [],
      endNodeId,
    };
  }

  // Build adjacency list for open public edges
  const adjacency = new Map<string, GraphLink[]>();
  for (const edge of network.edges) {
    if (!edge.open || edge.access !== "public") continue;
    const length = edgeLength(edge.coordinates);
    if (length <= 0) continue;

    if (edge.direction !== "reverse") {
      const links = adjacency.get(edge.source) ?? [];
      links.push({
        targetNodeId: edge.target,
        edgeId: edge.id,
        cost: length,
        coordinates: edge.coordinates,
      });
      adjacency.set(edge.source, links);
    }

    if (edge.direction !== "forward") {
      const links = adjacency.get(edge.target) ?? [];
      links.push({
        targetNodeId: edge.source,
        edgeId: edge.id,
        cost: length,
        coordinates: [...edge.coordinates].reverse(),
      });
      adjacency.set(edge.target, links);
    }
  }

  const distances = new Map<string, number>();
  const predecessors = new Map<
    string,
    { fromNodeId: string; edgeId: string; coordinates: Coordinate[]; cost: number }
  >();

  const heap = new SimpleMinHeap<{ nodeId: string; dist: number }>();
  distances.set(startNodeId, 0);
  heap.push(0, { nodeId: startNodeId, dist: 0 });

  while (heap.size > 0) {
    const current = heap.pop()!;
    if (current.dist > (distances.get(current.nodeId) ?? Number.POSITIVE_INFINITY)) {
      continue;
    }

    if (current.nodeId === endNodeId) {
      break;
    }

    const links = adjacency.get(current.nodeId) ?? [];
    for (const link of links) {
      const nextDistance = current.dist + link.cost;
      const currentBest = distances.get(link.targetNodeId) ?? Number.POSITIVE_INFINITY;
      if (nextDistance < currentBest) {
        distances.set(link.targetNodeId, nextDistance);
        predecessors.set(link.targetNodeId, {
          fromNodeId: current.nodeId,
          edgeId: link.edgeId,
          coordinates: link.coordinates,
          cost: link.cost,
        });
        heap.push(nextDistance, { nodeId: link.targetNodeId, dist: nextDistance });
      }
    }
  }

  if (!predecessors.has(endNodeId)) {
    return null;
  }

  // Reconstruct path from endNodeId backwards to startNodeId
  const pathEdges: Array<{ edgeId: string; coordinates: Coordinate[]; cost: number }> = [];
  let curr = endNodeId;
  while (curr !== startNodeId) {
    const step = predecessors.get(curr)!;
    pathEdges.unshift(step);
    curr = step.fromNodeId;
  }

  // Stitch coordinates together, removing consecutive duplicate points
  const mergedCoordinates: Coordinate[] = [];
  const edgeIds: string[] = [];
  let totalMeters = 0;

  for (const step of pathEdges) {
    edgeIds.push(step.edgeId);
    totalMeters += step.cost;
    for (const point of step.coordinates) {
      if (
        mergedCoordinates.length === 0
        || !coordinatesEqual(mergedCoordinates[mergedCoordinates.length - 1], point)
      ) {
        mergedCoordinates.push(point);
      }
    }
  }

  return {
    distanceM: totalMeters,
    coordinates: mergedCoordinates,
    edgeIds,
    endNodeId,
  };
}

/**
 * Client-side Dijkstra route calculator.
 * Matches authoritative PostGIS calculate_navigation_route_v1 behavior.
 */
export function solveClientNavigationRoute(options: ClientRouteOptions): NetworkRoute {
  const { destinations, startNode, startPoint, networkId } = options;

  if (!Array.isArray(destinations) || destinations.length < 1 || destinations.length > 20) {
    throw new Error("Choose a destination first.");
  }

  let workingNetwork: NavigationNetwork = avoidRoadblocks(networkForTravelMode(publicNetwork(options.network), options.travelMode ?? "walk"), options.roadblocks ?? []);
  let currentNodeId = startNode ?? workingNetwork.entryNodeId;

  // Handle GPS start point projection
  if (startPoint) {
    let nearestEdge: NetworkEdge | null = null;
    let nearestSegment = 0;
    let nearestFraction = 0;
    let bestDistance = Number.POSITIVE_INFINITY;
    let nearestProjectedPoint: Coordinate = startPoint;

    for (const edge of workingNetwork.edges) {
      if (!edge.open || edge.access !== "public") continue;
      for (let i = 1; i < edge.coordinates.length; i++) {
        const projection = projectToSegment(startPoint, edge.coordinates[i - 1], edge.coordinates[i]);
        if (projection.distance < bestDistance) {
          bestDistance = projection.distance;
          nearestEdge = edge;
          nearestSegment = i - 1;
          nearestFraction = projection.fraction;
          nearestProjectedPoint = projection.point;
        }
      }
    }

    if (!nearestEdge || bestDistance > 3) {
      throw new Error(options.travelMode === "vehicle" ? "Your GPS location cannot be matched to a permitted vehicle road. Move to a mapped road and retry." : "Your GPS location cannot be matched to an open walkway. Move to an open area and retry.");
    }

    if (nearestSegment === 0 && nearestFraction < 0.000001) {
      currentNodeId = nearestEdge.source;
    } else if (nearestSegment === nearestEdge.coordinates.length - 2 && nearestFraction > 0.999999) {
      currentNodeId = nearestEdge.target;
    } else {
      // Split the nearest edge at the projected point
      const gpsNodeId = `gps_${crypto.randomUUID().replace(/-/g, "")}`;
      currentNodeId = gpsNodeId;

      const newGpsNode: NetworkNode = { id: gpsNodeId, point: nearestProjectedPoint };
      const leftCoords = [...nearestEdge.coordinates.slice(0, nearestSegment + 1), nearestProjectedPoint];
      const rightCoords = [nearestProjectedPoint, ...nearestEdge.coordinates.slice(nearestSegment + 1)];

      const leftEdge: NetworkEdge = {
        ...nearestEdge,
        id: `${gpsNodeId}_a`,
        target: gpsNodeId,
        coordinates: leftCoords,
      };

      const rightEdge: NetworkEdge = {
        ...nearestEdge,
        id: `${gpsNodeId}_b`,
        source: gpsNodeId,
        coordinates: rightCoords,
      };

      workingNetwork = {
        ...workingNetwork,
        nodes: [...workingNetwork.nodes, newGpsNode],
        edges: workingNetwork.edges.filter((e) => e.id !== nearestEdge!.id).concat([leftEdge, rightEdge]),
      };
    }
  }

  const allLegs: Array<{ placeId: string; distanceM: number; coordinates: Coordinate[] }> = [];
  const allCoordinates: Coordinate[] = [];
  const allEdgeIds: string[] = [];
  let totalDistanceM = 0;

  for (const destination of destinations) {
    let bestLeg: ShortestPathLeg | null = null;
    let bestEntranceNodeId: string | null = null;

    if (destination === "@gate") {
      bestLeg = solveDijkstraLeg(workingNetwork, currentNodeId, workingNetwork.entryNodeId);
      bestEntranceNodeId = workingNetwork.entryNodeId;
    } else {
      const place = workingNetwork.places.find(
        (p) => p.id === destination && p.access === "public" && p.point !== null,
      );
      if (!place) {
        throw new Error("This building is not available for visitor navigation.");
      }

      const approvedEntrances = workingNetwork.entrances.filter(
        (e) => e.placeId === destination && e.approved,
      );

      for (const entrance of approvedEntrances) {
        const leg = solveDijkstraLeg(workingNetwork, currentNodeId, entrance.nodeId);
        if (leg && (!bestLeg || leg.distanceM < bestLeg.distanceM)) {
          bestLeg = leg;
          bestEntranceNodeId = entrance.nodeId;
        }
      }
    }

    if (!bestLeg || bestEntranceNodeId === null) {
      throw new Error("No available route reaches this entrance. Check its paths and access settings.");
    }

    allLegs.push({
      placeId: destination,
      distanceM: Math.round(bestLeg.distanceM * 100) / 100,
      coordinates: bestLeg.coordinates,
    });

    for (const point of bestLeg.coordinates) {
      if (
        allCoordinates.length === 0
        || !coordinatesEqual(allCoordinates[allCoordinates.length - 1], point)
      ) {
        allCoordinates.push(point);
      }
    }

    allEdgeIds.push(...bestLeg.edgeIds);
    totalDistanceM += bestLeg.distanceM;
    currentNodeId = bestEntranceNodeId;
  }

  return {
    travelMode: options.travelMode ?? "walk",
    status: totalDistanceM === 0 ? "already_there" : "found",
    networkId: networkId ?? null,
    distanceM: Math.round(totalDistanceM * 100) / 100,
    coordinates: allCoordinates,
    edgeIds: allEdgeIds,
    stops: [...destinations],
    legs: allLegs,
  };
}

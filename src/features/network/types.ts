export type Coordinate = [longitude: number, latitude: number];
export type NetworkView = "2d" | "satellite" | "3d" | "satellite-3d";
export type Access = "public" | "personnel" | "restricted";
export type TravelMode = "walk" | "vehicle";
export type PathType = "road" | "footway" | "crossing" | "steps";
export interface NetworkNode { id: string; point: Coordinate }
export interface NetworkEdge {
  id: string;
  source: string;
  target: string;
  coordinates: Coordinate[];
  access: Access;
  open: boolean;
  direction: "both" | "forward" | "reverse";
  modes?: TravelMode[];
  pathType?: PathType;
  vehicleDirection?: "both" | "forward" | "reverse";
  name?: string;
  sourceUrl?: string;
}
export interface NetworkPlace {
  id: string;
  name: string;
  code: string;
  aliases: string[];
  point: Coordinate | null;
  footprint?: Coordinate[];
  height?: number;
  access: Access;
}
export interface NetworkEntrance {
  id: string;
  placeId: string;
  nodeId: string;
  name: string;
  approved: boolean;
  modes?: TravelMode[];
}
export interface NetworkReference {
  image: string;
  corners: [Coordinate, Coordinate, Coordinate, Coordinate];
  opacity: number;
}
export interface NavigationNetwork {
  version: 1;
  name: string;
  entryNodeId: string;
  nodes: NetworkNode[];
  edges: NetworkEdge[];
  places: NetworkPlace[];
  entrances: NetworkEntrance[];
  reference?: NetworkReference;
  review?: NetworkReview;
  restrictedAreas?: Array<{ id: string; coordinates: Coordinate[] }>;
}
export interface NetworkReview {
  status: "proposed" | "verified";
  source: string;
  note: string;
  reviewedBy?: string;
  reviewedAt?: string;
}
export interface NetworkRoute {
  travelMode?: TravelMode;
  status: "found" | "already_there";
  networkId: string | null;
  distanceM: number;
  coordinates: Coordinate[];
  edgeIds: string[];
  stops: string[];
  legs: Array<{ placeId: string; distanceM: number; coordinates: Coordinate[] }>;
}
export interface NetworkIssue { id: string; message: string; kind: "error" | "warning" }
export type NetworkSelection = { kind: "place" | "node" | "edge"; id: string } | null;

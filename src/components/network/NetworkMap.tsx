import { useEffect, useMemo, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import type { ExpressionSpecification, GeoJSONSource, Map as LibreMap } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import type { Feature, FeatureCollection, Geometry } from "geojson";
import { Crosshair } from "lucide-react";
import { ROADBLOCK_ICON_HTML } from "../../features/map/roadblockIcon";
import { CAMP_CRAME_CENTER, CAMP_CRAME_GEOFENCE_POLYGON, CAMP_CRAME_CANVAS_BOUNDS } from "../../data";
import type { Coordinate, NavigationNetwork, NetworkRoute, NetworkSelection, NetworkView } from "../../features/network/types";
import { getReferenceBuildingLabels, groupReferenceBuildingLabels } from "../../features/network/referenceBuildingLabels";
import { placeBuildingLabel, placeReferenceLabel, type ScreenRect } from "../../features/network/referenceLabelPlacement";
import { OPENSTREETMAP_ATTRIBUTION, OPENSTREETMAP_TILE_URL } from "../map/mapTiles";
import { splitRouteProgress } from "../../features/navigation/networkGuidance";
import { nearestPathAtPoint } from "../../features/network/pathSelection";
import { nodesAlongStroke, pathsAlongStroke, simplifyPathStroke, type StrokePoint } from "../../features/network/pathGesture";
import type { NetworkVisitorMarker } from "../../features/network/visitorMarkers";
import type { CampRoadblock } from "../../contracts/runtimeOperations";
import { isRestrictedCondoPlace, publicNetwork } from "../../features/network/graph";
import { routeMidpoint } from "../../features/network/routeMidpoint";
import { networkMapFeatures, networkPlaceVisible, type MapAudience, type MapCameraRequest } from "../../features/network/mapPresentation";
import { networkViewOptions } from "../../features/network/viewMode";
import { visitorLabelPlan } from "../../features/network/visitorLabels";
import "maplibre-gl/dist/maplibre-gl.css";
import "./network.css";

// Vite rebases prebundled ESM files. Pin the worker as a bundled local asset
// rather than relying on MapLibre's relative worker URL inside that bundle.
maplibregl.setWorkerUrl(workerUrl);

export { default as NetworkViewPicker } from "./NetworkViewPicker";

const empty: FeatureCollection = { type: "FeatureCollection", features: [] };
const noDrawing: Coordinate[] = [];
const noVisitors: NetworkVisitorMarker[] = [];
const noRoadblocks: CampRoadblock[] = [];
function feature(geometry: Geometry, properties: Record<string, unknown>): Feature { return { type: "Feature", geometry, properties }; }
function rectanglesOverlap(a: DOMRect, b: DOMRect): boolean { return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top; }
function routePadding(map: LibreMap) {
  const height = map.getContainer().clientHeight, width = map.getContainer().clientWidth;
  const legend = map.getContainer().parentElement?.querySelector(".network-route-legend");
  const side = Math.min(65, width * 0.12);
  const toolbarHeight = map.getContainer().closest(".civilian-map-area")?.querySelector(".civilian-topbar")?.getBoundingClientRect().height ?? 0;
  return { top: Math.min(Math.max(65, toolbarHeight + 28), height * 0.4), left: side, right: side, bottom: Math.min(height * 0.6, (legend?.getBoundingClientRect().height ?? 60) + 90) };
}

export default function NetworkMap({ network: sourceNetwork, view, route, drawing: authoredDrawing = noDrawing, selection, selectedEdgeIds, selectedNodeIds, looseNodeIds, editing: allowEditing = false, dark = false, currentPosition, positionAccuracy, matchedPosition, progressM = 0, locate,
  routePreviewSummary = null, onClick, onMoveNode, onPointer, onDrawPath, onErasePaths, onEraseItems, interaction = "select", showReferenceNames = false, focusedReferenceId, visitors = noVisitors, onSelectVisitor, showRestrictedAreas = false, roadblocks = noRoadblocks,
  audience = "network", cameraRequest, heading, onHeadingInterrupted, visiblePlaceIds, positionSource = "device", showFacilities = true, roadblockPlacement, roadblockPendingStart, onSelectRoadblock,
}: {
  network: NavigationNetwork; view: NetworkView; route: NetworkRoute | null; drawing?: Coordinate[];
  selection?: NetworkSelection; selectedEdgeIds?: readonly string[]; selectedNodeIds?: readonly string[]; looseNodeIds?: readonly string[]; editing?: boolean; dark?: boolean; currentPosition?: Coordinate; locate?: Coordinate | null;
  positionAccuracy?: number | null; matchedPosition?: Coordinate; progressM?: number;
  positionSource?: "device" | "simulated";
  interaction?: string; onClick?: (point: Coordinate, selection: NetworkSelection, modifiers?: { shiftKey: boolean }) => void;
  showReferenceNames?: boolean;
  showFacilities?: boolean;
  roadblockPlacement?: { id: string; point: Coordinate; endPoint?: Coordinate; onMove: (point: Coordinate) => void; onMoveEnd?: (point: Coordinate) => void };
  roadblockPendingStart?: Coordinate | null;
  onSelectRoadblock?: (id: string) => void;
  focusedReferenceId?: string | null;
  audience?: MapAudience; cameraRequest?: MapCameraRequest;
  visiblePlaceIds?: readonly string[];
  routePreviewSummary?: { minutes: number; distanceM: number } | null;
  heading?: number | null; onHeadingInterrupted?: () => void;
  visitors?: NetworkVisitorMarker[]; onSelectVisitor?: (id: string) => void; showRestrictedAreas?: boolean; roadblocks?: CampRoadblock[];
  onMoveNode?: (id: string, point: Coordinate) => void; onPointer?: (point: Coordinate) => void;
  onDrawPath?: (points: Coordinate[]) => void; onErasePaths?: (ids: string[]) => void; onEraseItems?: (items: { edgeIds: string[]; nodeIds: string[] }) => void;
}) {
  const network = useMemo(() => audience === "visitor" ? publicNetwork(sourceNetwork) : sourceNetwork, [sourceNetwork, audience]);
  const editing = allowEditing && audience === "network", drawing = audience === "visitor" ? noDrawing : authoredDrawing;
  const container = useRef<HTMLDivElement>(null), mapRef = useRef<LibreMap | null>(null);
  const handlers = useRef({ onClick, onMoveNode, onPointer, onDrawPath, onErasePaths, onEraseItems, onSelectVisitor, onHeadingInterrupted, interaction, editing, network, visiblePlaceIds, looseNodeIds });
  handlers.current = { onClick, onMoveNode, onPointer, onDrawPath, onErasePaths, onEraseItems, onSelectVisitor, onHeadingInterrupted, interaction, editing, network, visiblePlaceIds, looseNodeIds };
  const [ready, setReady] = useState(false), [error, setError] = useState<string | null>(null);
  const [strokePreview, setStrokePreview] = useState<Coordinate[]>([]), [erasePreview, setErasePreview] = useState<string[]>([]), [erasePreviewNodes, setErasePreviewNodes] = useState<string[]>([]);
  const suppressGestureClickUntil = useRef(0);
  const labels = useRef<maplibregl.Marker[]>([]), routePreviewMarker = useRef<maplibregl.Marker | null>(null);
  const roadblockHandleFocused = useRef<"start" | "end" | null>(null);
  const labelPosition = useRef(currentPosition);
  labelPosition.current = currentPosition;
  const headingRef = useRef(heading);
  headingRef.current = heading;
  useEffect(() => {
    if (!container.current) return;
    let map: LibreMap;
    try {
      map = new maplibregl.Map({ container: container.current, center: [CAMP_CRAME_CENTER[1], CAMP_CRAME_CENTER[0]], zoom: 16.8, maxZoom: 20, minZoom: 14,
        maxBounds: [[121.048, 14.602], [121.059, 14.614]], attributionControl: audience === "visitor" ? false : { compact: true }, touchPitch: true, touchZoomRotate: true,
        style: { version: 8, sources: {}, layers: [{ id: "background", type: "background", paint: { "background-color": "#e6ecef" } }] } });
    } catch { setError("The map needs WebGL. Enable hardware acceleration or use a supported browser."); return; }
    mapRef.current = map;
    map.addControl(new maplibregl.NavigationControl({ showCompass: audience !== "visitor" }), "bottom-right");
    map.addControl(new maplibregl.ScaleControl({ unit: "metric" }), "bottom-left");
    if (audience === "visitor") {
      map.addControl(new maplibregl.AttributionControl({ compact: true }), "bottom-left");
      // MapLibre initially expands credits when the first source becomes available.
      // Collapse that first display only; subsequent taps retain the native toggle.
      map.on("sourcedata", function collapseInitialCredits() {
        const credits = map.getContainer().querySelector<HTMLDetailsElement>(".maplibregl-ctrl-attrib:not(.maplibregl-attrib-empty)");
        if (!credits) return;
        credits.classList.remove("maplibregl-compact-show");
        credits.open = false;
        map.off("sourcedata", collapseInitialCredits);
      });
    }
    map.on("load", () => {
      const arrow = new Uint8Array(16 * 16 * 4);
      for (let y = 2; y < 14; y++) for (let x = 3; x < 14; x++) if (Math.abs(y - 8) <= (13 - x) * 0.65 && x >= 5) { const p = (y * 16 + x) * 4; arrow[p] = arrow[p + 1] = arrow[p + 2] = arrow[p + 3] = 255; }
      map.addImage("route-arrow", { width: 16, height: 16, data: arrow });
      map.addSource("route", { type: "geojson", data: empty });
      map.addSource("position", { type: "geojson", data: empty });
      map.addSource("roadblocks", { type: "geojson", data: empty });
      map.addSource("street", { type: "raster", tiles: [`${window.location.origin}${OPENSTREETMAP_TILE_URL}`], tileSize: 256, maxzoom: 19, attribution: OPENSTREETMAP_ATTRIBUTION });
      map.addLayer({ id: "street", type: "raster", source: "street" });
      map.addSource("satellite", { type: "raster", tiles: [`${window.location.origin}/tiles/satellite/{z}/{x}/{y}.jpg`], tileSize: 256, maxzoom: 19, attribution: "© Esri, Maxar, Earthstar Geographics" });
      map.addLayer({ id: "satellite", type: "raster", source: "satellite", layout: { visibility: "none" } });
      map.addSource("camp", { type: "geojson", data: { type: "FeatureCollection", features: [feature({ type: "Polygon", coordinates: [[...CAMP_CRAME_GEOFENCE_POLYGON.map(([lat,lng]) => [lng,lat]), [CAMP_CRAME_GEOFENCE_POLYGON[0][1],CAMP_CRAME_GEOFENCE_POLYGON[0][0]]]] }, {})] } });
      map.addLayer({ id: "camp-boundary", type: "line", source: "camp", layout: { visibility: audience === "visitor" ? "none" : "visible" }, paint: { "line-color": "#5076a1", "line-width": 2, "line-dasharray": [3,3] } });
      map.addSource("plan", { type: "image", url: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==", coordinates: [[121.05,14.61],[121.056,14.61],[121.056,14.605],[121.05,14.605]] });
      map.addLayer({ id: "plan", type: "raster", source: "plan", paint: { "raster-opacity": 0 } });
      map.addSource("network", { type: "geojson", data: empty, attribution: audience === "visitor" ? OPENSTREETMAP_ATTRIBUTION : `Starter geometry: ${OPENSTREETMAP_ATTRIBUTION}` });
      map.addSource("drawing", { type: "geojson", data: empty });
      map.addSource("erase-preview", { type: "geojson", data: empty });
      map.addLayer({ id: "footprints", type: "fill", source: "network", filter: ["==",["get","kind"],"footprint"], paint: { "fill-color": ["case",["get","selected"],"#f7cf71","#c6d7e5"], "fill-opacity": 0.9 } });
      map.addLayer({ id: "footprint-outline", type: "line", source: "network", filter: ["==",["get","kind"],"footprint"], paint: { "line-color": "#58728b", "line-width": 1.8 } });
      map.addLayer({ id: "buildings-3d", type: "fill-extrusion", source: "network", filter: ["==",["get","kind"],"footprint"], layout: { visibility: "none" }, paint: { "fill-extrusion-color": ["case",["get","selected"],"#edb94e","#a9c1d5"], "fill-extrusion-height": ["get","height"], "fill-extrusion-opacity": 0.9 } });
      map.addLayer({ id: "restricted-areas", type: "fill", source: "network", filter: ["==", ["get", "kind"], "restricted-area"], paint: { "fill-color": "#b42342", "fill-opacity": 0.22 } });
      map.addLayer({ id: "roadblocks", type: "fill", source: "roadblocks", paint: { "fill-color": "#e11d48", "fill-opacity": 0.25, "fill-outline-color": "#be123c" } });
      map.addLayer({ id: "paths-casing", type: "line", source: "network", filter: ["==",["get","kind"],"edge"], paint: { "line-color": "#fff", "line-width": ["interpolate",["linear"],["zoom"],16,4,19,9] } });
      map.addLayer({ id: "paths", type: "line", source: "network", filter: ["==",["get","kind"],"edge"], paint: { "line-color": ["case",["get","selected"],"#c68012",["!",["get","open"]],"#be3454",["!=",["get","access"],"public"],"#a34f61",["get","proposed"],"#ad7527","#16805d"], "line-width": ["interpolate",["linear"],["zoom"],16,2,19,4] } });
      map.addLayer({ id: "path-hit", type: "line", source: "network", filter: ["==",["get","kind"],"edge"], paint: { "line-opacity": 0, "line-width": 18 } });
      map.addLayer({ id: "pedestrian-crossing-casing", type: "line", source: "network", minzoom: 17, filter: ["all", ["==", ["get", "kind"], "edge"], ["==", ["get", "pathType"], "crossing"]], paint: { "line-color": "#26374a", "line-width": 8 } });
      map.addLayer({ id: "pedestrian-crossings", type: "line", source: "network", minzoom: 17, filter: ["all", ["==", ["get", "kind"], "edge"], ["==", ["get", "pathType"], "crossing"]], paint: { "line-color": "#fff", "line-width": 7, "line-dasharray": [0.4, 0.4] } });
      map.addLayer({ id: "route-casing", type: "line", source: "route", filter: ["==",["get","kind"],"route"], paint: { "line-color": "#fff", "line-width": 12 } });
      map.addLayer({ id: "route-completed", type: "line", source: "route", filter: ["==",["get","kind"],"completed"], paint: { "line-color": "#64748b", "line-width": 5, "line-dasharray": [2, 1] } });
      map.addLayer({ id: "route", type: "line", source: "route", filter: ["==",["get","kind"],"route"], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#0369d9", "line-width": 7 } });
      map.addLayer({ id: "route-arrows", type: "symbol", source: "route", filter: ["==",["get","kind"],"route"], layout: { "symbol-placement": "line", "symbol-spacing": 80, "icon-image": "route-arrow", "icon-allow-overlap": true, "icon-rotation-alignment": "map", "icon-pitch-alignment": "map" } });
      map.addLayer({ id: "route-endpoints", type: "circle", source: "route", filter: ["in", ["get", "kind"], ["literal", ["route-start", "route-end"]]], paint: { "circle-radius": 8, "circle-color": ["case", ["==", ["get", "kind"], "route-end"], "#0369d9", "#fff"], "circle-stroke-color": "#082f6b", "circle-stroke-width": 3 } });
      map.addLayer({ id: "junctions", type: "circle", source: "network", minzoom: 18, filter: ["all",["==",["get","kind"],"node"],["!",["get","selected"]]], paint: { "circle-radius": 4, "circle-color": "#fff", "circle-stroke-color": "#17684f", "circle-stroke-width": 1.5 } });
      map.addLayer({ id: "nodes", type: "circle", source: "network", filter: ["any",["in",["get","kind"],["literal",["gate","entrance"]]],["all",["==",["get","kind"],"node"],["get","selected"]]], paint: { "circle-radius": ["interpolate",["linear"],["zoom"],16,["case",["==",["get","kind"],"gate"],10,["get","selected"],6,3],19,["case",["==",["get","kind"],"gate"],10,6]], "circle-color": ["case",["get","selected"],"#d58a10",["==",["get","kind"],"node"],"#fff","#047857"], "circle-stroke-color": "#17684f", "circle-stroke-width": 1.5 } });
      map.addLayer({ id: "places", type: "circle", source: "network", filter: ["==",["get","kind"],"place"], paint: { "circle-radius": ["case",["get","selected"],8,5], "circle-color": ["case",["get","selected"],"#cf8916","#475c9c"], "circle-stroke-color": "#fff", "circle-stroke-width": 1.5 } });
      map.addLayer({ id: "position-accuracy", type: "fill", source: "position", filter: ["==", ["get", "kind"], "accuracy"], paint: { "fill-color": "#0284c7", "fill-opacity": 0.12 } });
      map.addLayer({ id: "position", type: "circle", source: "position", filter: ["==",["get","kind"],"position"], paint: { "circle-radius": 8, "circle-color": "#0284c7", "circle-stroke-color": "#fff", "circle-stroke-width": 3 } });
      map.addLayer({ id: "matched-position", type: "circle", source: "position", filter: ["==", ["get", "kind"], "matched"], paint: { "circle-radius": 5, "circle-color": "#fff", "circle-stroke-color": "#087f5b", "circle-stroke-width": 3 } });
      map.addLayer({ id: "drawing", type: "line", source: "drawing", filter: ["==",["geometry-type"],"LineString"], paint: { "line-color": "#b66c10", "line-width": 4, "line-dasharray": [2,2] } });
      map.addLayer({ id: "drawing-points", type: "circle", source: "drawing", filter: ["==",["geometry-type"],"Point"], paint: { "circle-color": "#d99625", "circle-radius": 5, "circle-stroke-color": "#fff", "circle-stroke-width": 2 } });
      map.addLayer({ id: "selected-path-casing", type: "line", source: "network", filter: ["all", ["==", ["get", "kind"], "edge"], ["get", "selected"]], paint: { "line-color": "#fff", "line-width": 10 } });
      map.addLayer({ id: "selected-path", type: "line", source: "network", filter: ["all", ["==", ["get", "kind"], "edge"], ["get", "selected"]], paint: { "line-color": "#7c3aed", "line-width": 6 } });
      map.addLayer({ id: "erase-preview", type: "line", source: "erase-preview", filter: ["==", ["geometry-type"], "LineString"], paint: { "line-color": "#dc264c", "line-width": 9, "line-opacity": 0.85 } });
      map.addLayer({ id: "erase-preview-nodes", type: "circle", source: "erase-preview", filter: ["==", ["geometry-type"], "Point"], paint: { "circle-color": "#dc264c", "circle-radius": 7, "circle-stroke-color": "#fff", "circle-stroke-width": 2 } });
      map.addLayer({ id: "roadblock-path-casing", type: "line", source: "roadblocks", filter: ["==", ["geometry-type"], "LineString"], paint: { "line-color": "#fff", "line-width": 10 } });
      map.addLayer({ id: "roadblock-paths", type: "line", source: "roadblocks", filter: ["==", ["geometry-type"], "LineString"], paint: { "line-color": "#be123c", "line-width": 6, "line-dasharray": [2, 1] } });
      map.fitBounds([[CAMP_CRAME_CANVAS_BOUNDS.southWest[1],CAMP_CRAME_CANVAS_BOUNDS.southWest[0]],[CAMP_CRAME_CANVAS_BOUNDS.northEast[1],CAMP_CRAME_CANVAS_BOUNDS.northEast[0]]],{ padding: 30, duration: 0 });
      setReady(true);
    });
    let drag: { id: string; point: Coordinate } | null = null;
    let suppressClick = false;
    const hit = (point: maplibregl.Point): NetworkSelection => {
      if (handlers.current.interaction === "remove-path") {
        const nodeCandidates = map.queryRenderedFeatures([[point.x - 12, point.y - 12], [point.x + 12, point.y + 12]], { layers: ["nodes", "junctions"] });
        let closestNodeId: string | null = null;
        let closestDistance = Infinity;
        for (const candidate of nodeCandidates) {
          const id = candidate.properties?.id ? String(candidate.properties.id) : "";
          const geometry = candidate.geometry;
          if (!id || geometry.type !== "Point") continue;
          const pixel = map.project(geometry.coordinates as Coordinate);
          const distance = Math.hypot(pixel.x - point.x, pixel.y - point.y);
          if (distance <= 14 && distance < closestDistance) {
            closestDistance = distance;
            closestNodeId = id;
          }
        }
        if (closestNodeId) return { kind: "node", id: closestNodeId };
        const tolerance = 14;
        const candidates = map.queryRenderedFeatures([[point.x - tolerance, point.y - tolerance], [point.x + tolerance, point.y + tolerance]], { layers: ["path-hit"] });
        const ids = new Set(candidates.map((item) => String(item.properties.id)));
        const id = nearestPathAtPoint(handlers.current.network.edges.filter((edge) => ids.has(edge.id)), [point.x, point.y], (coordinate) => { const pixel = map.project(coordinate); return [pixel.x, pixel.y]; }, tolerance);
        return id ? { kind: "edge", id } : null;
      }
      const features = map.queryRenderedFeatures(point, { layers: ["places","nodes","junctions","path-hit","footprints"] })
        .filter((item) => !["place", "footprint"].includes(item.properties?.kind) || networkPlaceVisible(String(item.properties.id), audience, handlers.current.visiblePlaceIds))
        .filter((item) => audience !== "visitor" || item.properties?.kind !== "place" || item.properties.selected || map.getZoom() > 17.2);
      const found = features[0];
      if (!found?.properties?.id) return null;
      return { id: String(found.properties.id), kind: found.properties.kind === "edge" ? "edge" : ["node","gate","entrance"].includes(found.properties.kind) ? "node" : "place" };
    };
    map.on("click", (event) => {
      if (performance.now() < suppressGestureClickUntil.current) return;
      if (suppressClick) { suppressClick = false; return; }
      if (map.getLayer("places")) handlers.current.onClick?.([event.lngLat.lng,event.lngLat.lat], hit(event.point), { shiftKey: event.originalEvent.shiftKey });
    });
    map.on("mousedown", (event) => {
      if (event.originalEvent.button !== 0 || event.originalEvent.shiftKey || !handlers.current.editing || handlers.current.interaction !== "select" || !map.getLayer("places")) return;
      const target = hit(event.point);
      if (target?.kind === "node") { drag = { id: target.id, point: [event.lngLat.lng,event.lngLat.lat] }; map.dragPan.disable(); }
    });
    map.on("mousemove", (event) => {
      const point: Coordinate = [event.lngLat.lng,event.lngLat.lat];
      handlers.current.onPointer?.(point);
      if (drag) { drag.point = point; suppressClick = true; }
    });
    const finishDrag = () => {
      if (!drag) return;
      if (suppressClick) { handlers.current.onMoveNode?.(drag.id,drag.point); suppressGestureClickUntil.current = performance.now() + 250; }
      drag = null; suppressClick = false; map.dragPan.enable();
    };
    map.on("mouseup", finishDrag); map.on("mouseout", finishDrag);
    map.on("rotatestart", (event) => { if (event.originalEvent) handlers.current.onHeadingInterrupted?.(); });
    map.on("error", (event) => { if (event.error?.message?.includes("WebGL")) setError("The map could not initialize WebGL. Check browser graphics support."); });
    const resize = new ResizeObserver(() => map.resize()); resize.observe(container.current);
    return () => { resize.disconnect(); labels.current.forEach((marker) => marker.remove()); map.remove(); mapRef.current = null; };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || !editing || !["path", "remove-path"].includes(interaction)) return;
    const erase = interaction === "remove-path";
    if (erase ? !(onEraseItems || onErasePaths) : !onDrawPath) return;
    const canvas = map.getCanvas();
    const panEnabled = map.dragPan.isEnabled(), zoomEnabled = map.touchZoomRotate.isEnabled();
    const doubleClickEnabled = map.doubleClickZoom.isEnabled(), boxZoomEnabled = map.boxZoom.isEnabled();
    map.dragPan.disable(); map.touchZoomRotate.disable(); map.doubleClickZoom.disable(); map.boxZoom.disable();
    let active: { pointerId: number; points: StrokePoint[]; ids: Set<string>; nodeIds: Set<string>; moved: boolean } | null = null;
    const project = (point: Coordinate): [number, number] => { const pixel = map.project(point); return [pixel.x, pixel.y]; };
    const pointAt = (event: PointerEvent): StrokePoint => {
      const bounds = canvas.getBoundingClientRect();
      const screen: [number, number] = [event.clientX - bounds.left, event.clientY - bounds.top];
      const coordinate = map.unproject(screen);
      return { screen, coordinate: [coordinate.lng, coordinate.lat] };
    };
    const clear = () => { active = null; setStrokePreview([]); setErasePreview([]); setErasePreviewNodes([]); };
    const cancel = () => { if (active?.moved) suppressGestureClickUntil.current = performance.now() + 250; clear(); };
    const down = (event: PointerEvent) => {
      if (!event.isPrimary) { cancel(); return; }
      if (event.button !== 0 || active || event.target !== canvas) return;
      active = { pointerId: event.pointerId, points: [pointAt(event)], ids: new Set(), nodeIds: new Set(), moved: false };
    };
    const move = (event: PointerEvent) => {
      if (!active || event.pointerId !== active.pointerId) return;
      const next = pointAt(event), first = active.points[0], last = active.points[active.points.length - 1];
      if (!active.moved && Math.hypot(next.screen[0] - first.screen[0], next.screen[1] - first.screen[1]) < 5) return;
      active.moved = true;
      event.preventDefault();
      if (erase) {
        pathsAlongStroke(handlers.current.network.edges, last.screen, next.screen, project).forEach(id => active!.ids.add(id));
        setErasePreview([...active.ids]);
        if (map.getZoom() >= 18 && handlers.current.looseNodeIds?.length) {
          const loose = new Set(handlers.current.looseNodeIds);
          const looseNodes = handlers.current.network.nodes.filter(node => loose.has(node.id));
          nodesAlongStroke(looseNodes, last.screen, next.screen, project, 14).forEach(id => active!.nodeIds.add(id));
          setErasePreviewNodes([...active.nodeIds]);
        }
      }
      // Bound geometry size; the release always keeps the exact endpoint.
      if (active.points.length < 999 && Math.hypot(next.screen[0] - last.screen[0], next.screen[1] - last.screen[1]) >= 3) active.points.push(next);
      if (!erase) setStrokePreview(simplifyPathStroke([...active.points, next]));
    };
    const up = (event: PointerEvent) => {
      if (!active || event.pointerId !== active.pointerId) return;
      const bounds = canvas.getBoundingClientRect();
      if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) { cancel(); return; }
      move(event);
      const stroke = active;
      if (stroke.moved) {
        suppressGestureClickUntil.current = performance.now() + 250;
        if (erase) {
          if (stroke.ids.size || stroke.nodeIds.size) {
            if (handlers.current.onEraseItems) handlers.current.onEraseItems({ edgeIds: [...stroke.ids], nodeIds: [...stroke.nodeIds] });
            else if (stroke.ids.size) handlers.current.onErasePaths?.([...stroke.ids]);
          }
        }
        else handlers.current.onDrawPath?.(simplifyPathStroke([...stroke.points, pointAt(event)]));
      }
      clear();
    };
    const keydown = (event: KeyboardEvent) => { if (event.key === "Escape") cancel(); };
    canvas.addEventListener("pointerdown", down);
    window.addEventListener("pointermove", move, { passive: false });
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel); window.addEventListener("blur", cancel); window.addEventListener("keydown", keydown);
    return () => {
      cancel();
      canvas.removeEventListener("pointerdown", down); window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel); window.removeEventListener("blur", cancel); window.removeEventListener("keydown", keydown);
      if (panEnabled) map.dragPan.enable(); if (zoomEnabled) map.touchZoomRotate.enable();
      if (doubleClickEnabled) map.doubleClickZoom.enable(); if (boxZoomEnabled) map.boxZoom.enable();
    };
  }, [ready, editing, interaction, Boolean(onDrawPath), Boolean(onErasePaths || onEraseItems)]);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const paths = new Set(erasePreview);
    const nodeIds = new Set(erasePreviewNodes);
    (map.getSource("erase-preview") as GeoJSONSource)?.setData({
      type: "FeatureCollection",
      features: [
        ...network.edges.filter(edge => paths.has(edge.id)).map(edge => feature({ type: "LineString", coordinates: edge.coordinates }, {})),
        ...network.nodes.filter(node => nodeIds.has(node.id)).map(node => feature({ type: "Point", coordinates: node.point }, {})),
      ],
    });
  }, [ready, erasePreview, erasePreviewNodes, network.edges, network.nodes]);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const { satellite, tilted } = networkViewOptions(view);
    map.setLayoutProperty("street","visibility",satellite ? "none" : "visible");
    map.setLayoutProperty("satellite","visibility",satellite ? "visible" : "none");
    map.setPaintProperty("background","background-color",dark ? "#0d1828" : "#e6ecef");
    map.setLayoutProperty("buildings-3d","visibility",tilted ? "visible" : "none");
    const reference = network.reference;
    if (reference && editing) {
      (map.getSource("plan") as maplibregl.ImageSource).updateImage({ url: reference.image, coordinates: reference.corners });
      map.setPaintProperty("plan","raster-opacity",satellite ? Math.min(reference.opacity,0.5) : reference.opacity);
    } else map.setPaintProperty("plan","raster-opacity",0);
  }, [ready, view, dark, network.reference, editing]);
  // Camera gestures stay independent of the selected presentation and theme.
  useEffect(() => {
    const map = mapRef.current; if (!ready || !map || audience === "visitor") return;
    const { tilted } = networkViewOptions(view);
    map.easeTo({ pitch: tilted ? 55 : 0, bearing: tilted ? -15 : 0, duration: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 350 });
  }, [ready, view, audience]);
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || audience !== "visitor" || heading == null || !Number.isFinite(heading)) return;
    map.rotateTo(heading, { duration: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 100 });
  }, [ready, audience, heading]);
  useEffect(() => {
    const map = mapRef.current; if (!ready || !map) return;
    const visitor = audience === "visitor";
    const visitorSatellite = visitor && networkViewOptions(view).satellite;
    map.setLayoutProperty("camp-boundary", "visibility", visitor ? "none" : "visible");
    map.setPaintProperty("paths", "line-color", visitorSatellite ? "#e2e8f0" : visitor ? "#819d95" : ["case",["get","selected"],"#c68012",["!",["get","open"]],"#be3454",["!=",["get","access"],"public"],"#a34f61",["get","proposed"],"#ad7527","#16805d"]);
    map.setPaintProperty("paths", "line-opacity", visitorSatellite ? 0.75 : visitor ? 0.5 : 1);
    map.setPaintProperty("paths", "line-width", visitorSatellite ? ["interpolate",["linear"],["zoom"],16,2.8,19,5] : ["interpolate",["linear"],["zoom"],16,2,19,4]);
    map.setPaintProperty("paths-casing", "line-color", visitorSatellite ? "#0f172a" : "#fff");
    map.setPaintProperty("paths-casing", "line-opacity", visitorSatellite ? 0.55 : visitor ? 0 : 1);
    map.setPaintProperty("paths-casing", "line-width", visitorSatellite ? ["interpolate",["linear"],["zoom"],16,5,19,10] : ["interpolate",["linear"],["zoom"],16,4,19,9]);
    map.setPaintProperty("route-casing", "line-color", visitorSatellite ? "#082f6b" : "#fff");
    map.setPaintProperty("route-casing", "line-width", visitorSatellite ? 11 : 12);
    map.setPaintProperty("route", "line-color", visitorSatellite ? "#2563eb" : "#0369d9");
    const placeOpacity: number | ExpressionSpecification = visitor ? ["interpolate", ["linear"], ["zoom"], 17.2, ["case", ["get", "selected"], 1, 0], 17.8, ["case", ["get", "selected"], 1, 0.8], 19, 1] : 1;
    map.setPaintProperty("places", "circle-opacity", placeOpacity);
    map.setPaintProperty("places", "circle-stroke-opacity", placeOpacity);
  }, [ready, audience, view]);

  useEffect(() => {
    const map = mapRef.current; if (!ready || !map) return;
    routePreviewMarker.current?.remove();
    routePreviewMarker.current = null;
    if (audience !== "visitor" || !route || !routePreviewSummary || !Number.isFinite(routePreviewSummary.minutes) || !Number.isFinite(routePreviewSummary.distanceM)) return;
    const point = routeMidpoint(route.coordinates);
    if (!point) return;
    const markerElement = document.createElement("div");
    markerElement.className = "network-route-preview-marker";
    markerElement.dataset.mapOcclusion = "";
    markerElement.setAttribute("aria-hidden", "true");
    const element = document.createElement("div");
    element.className = "network-route-preview-callout";
    const time = document.createElement("strong");
    time.textContent = `Walk · ${routePreviewSummary.minutes} min`;
    const distance = document.createElement("span");
    distance.textContent = `${Math.max(0, Math.round(routePreviewSummary.distanceM))} m`;
    element.append(time, distance);
    markerElement.append(element);
    const marker = new maplibregl.Marker({ element: markerElement, anchor: "bottom", offset: [0, -14], pitchAlignment: "viewport", rotationAlignment: "viewport" }).setLngLat(point).addTo(map);
    routePreviewMarker.current = marker;
    const container = map.getContainer(), host = container.closest(".civilian-map-area"), viewport = container.closest(".civilian-navigation");
    const updateVisibility = () => {
      const bounds = markerElement.getBoundingClientRect(), mapBounds = container.getBoundingClientRect();
      let obscured = !bounds.width || !bounds.height || bounds.left < mapBounds.left || bounds.right > mapBounds.right || bounds.top < mapBounds.top || bounds.bottom > mapBounds.bottom;
      const overlays = host?.querySelectorAll<HTMLElement>(".civilian-topbar, .civilian-map-popover, .civilian-facility-search, .civilian-map-control-group, .maplibregl-ctrl, .network-fit-route, .network-route-legend") ?? [];
      for (const overlay of overlays) {
        const overlayBounds = overlay.getBoundingClientRect();
        if (overlayBounds.width && overlayBounds.height && getComputedStyle(overlay).visibility !== "hidden" && getComputedStyle(overlay).display !== "none" && rectanglesOverlap(bounds, overlayBounds)) { obscured = true; break; }
      }
      if (!obscured && viewport) {
        const sheet = viewport.querySelector<HTMLElement>("#civilian_directions_sheet"), sheetBounds = sheet?.getBoundingClientRect();
        if (sheetBounds?.width && sheetBounds.height && getComputedStyle(sheet!).visibility !== "hidden" && rectanglesOverlap(bounds, sheetBounds)) obscured = true;
      }
      markerElement.dataset.obscured = String(obscured);
    };
    let visibilityFrame = window.requestAnimationFrame(updateVisibility);
    const scheduleVisibility = () => { window.cancelAnimationFrame(visibilityFrame); visibilityFrame = window.requestAnimationFrame(updateVisibility); };
    map.on("render", scheduleVisibility); map.on("resize", scheduleVisibility);
    const viewportObserver = viewport ? new MutationObserver(scheduleVisibility) : null;
    viewportObserver?.observe(viewport!, { attributes: true, attributeFilter: ["data-open-panel", "data-directions-expanded"], childList: true, subtree: true });
    const resizeObserver = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(scheduleVisibility);
    const topbar = viewport?.querySelector<HTMLElement>(".civilian-topbar"), directionsSheet = viewport?.querySelector<HTMLElement>("#civilian_directions_sheet");
    if (topbar) resizeObserver?.observe(topbar);
    if (directionsSheet) resizeObserver?.observe(directionsSheet);
    return () => {
      window.cancelAnimationFrame(visibilityFrame);
      map.off("render", scheduleVisibility); map.off("resize", scheduleVisibility);
      viewportObserver?.disconnect(); resizeObserver?.disconnect();
      marker.remove();
      if (routePreviewMarker.current === marker) routePreviewMarker.current = null;
    };
  }, [ready, audience, route, routePreviewSummary]);

  useEffect(() => {
    const map = mapRef.current; if (!ready || !map) return;
    const selected = (kind: string,id: string) => selection?.kind === kind && selection.id === id;
    const features = networkMapFeatures(network, selection, editing, showRestrictedAreas, audience, visiblePlaceIds, showFacilities, selectedEdgeIds, selectedNodeIds);
    (map.getSource("network") as GeoJSONSource).setData({ type: "FeatureCollection", features });
    labels.current.forEach((marker) => marker.remove());
    const namedPlaces = groupReferenceBuildingLabels(network.places.filter((place) => (audience === "visitor" || showFacilities) && place.point && (audience === "network" || !isRestrictedCondoPlace(place)) && networkPlaceVisible(place.id, audience, visiblePlaceIds) && (showReferenceNames || !editing || selected("place", place.id))).map((place) => ({ id: place.id, name: place.name, point: place.point!, aliases: place.aliases })), selection?.kind === "place" ? selection.id : undefined);
    labels.current = namedPlaces.map((place) => {
      const label = document.createElement("span"); label.className = "network-map-label"; label.dataset.placeId = place.id;
      label.dataset.selected = String(selected("place", place.id));
      label.textContent = audience === "visitor" ? place.name : place.displayName;
      label.title = audience === "visitor" ? place.name : `${place.displayName}${place.sharedCount > 1 ? " · Shared source location; search the directory for every office name" : ""}`;
      return new maplibregl.Marker({ element: label, anchor: "center" }).setLngLat(place.point).addTo(map);
    });
    const entry = network.nodes.find((node) => node.id === network.entryNodeId);
    if (entry) { const label = document.createElement("span"); label.className = "network-map-label network-gate-label"; label.textContent = "Gate 2"; labels.current.push(new maplibregl.Marker({ element: label, anchor: "top", offset: [0,12] }).setLngLat(entry.point).addTo(map)); }
    const authoredLabels = [...labels.current].sort((a, b) => Number(b.getElement().classList.contains("network-gate-label")) - Number(a.getElement().classList.contains("network-gate-label")));
    const references = groupReferenceBuildingLabels(getReferenceBuildingLabels(network.places, focusedReferenceId), focusedReferenceId);
    const referenceLabels = showReferenceNames && audience === "network" ? references.map((reference) => {
      const label = document.createElement("span"); label.className = "network-map-label network-map-reference-label";
      label.dataset.referenceId = reference.id;
      label.dataset.focused = String(reference.id === focusedReferenceId);
      label.setAttribute("role", "img"); label.setAttribute("aria-label", `${reference.displayName} · Facility reference`);
      label.title = `${reference.displayName} · Google Maps reference; verify location on site`;
      label.textContent = reference.displayName;
      if (reference.sharedCount > 1) {
        label.title += ` · ${reference.sharedCount} names share this map point; search the facility list to locate one`;
      }
      const marker = new maplibregl.Marker({ element: label, anchor: "center", pitchAlignment: "viewport", rotationAlignment: "viewport" }).setLngLat(reference.point).addTo(map);
      return marker;
    }) : [];
    labels.current.push(...referenceLabels);
    const updateReferenceLabels = () => {
      const canvas = map.getCanvas().getBoundingClientRect();
      const occupied: ScreenRect[] = [];
      const host = map.getContainer().closest(audience === "monitor" ? ".network-visitor-map, .roadblock-map" : ".civilian-map-area, .network-canvas, .roadblock-map") ?? map.getContainer().parentElement;
      const controls = host?.querySelectorAll(".network-instruction, .network-fit, .network-fit-route, .network-route-legend, .network-inspector-toggle, .network-3d-note, .maplibregl-ctrl, [data-map-occlusion], .network-monitor-empty, .network-monitor-key, .network-live-visitor");
      controls?.forEach((control) => {
        const closedMenu = control.closest("details:not([open])"), bounds = control.getBoundingClientRect();
        if ((!closedMenu || closedMenu === control) && bounds.width > 0 && bounds.height > 0 && getComputedStyle(control).visibility !== "hidden") occupied.push(bounds);
      });
      if (audience === "visitor") {
        const sheet = map.getContainer().closest(".civilian-navigation")?.querySelector("#civilian_directions_sheet");
        if (sheet) occupied.push(sheet.getBoundingClientRect());
      }
      const focused = referenceLabels.find(marker => marker.getElement().dataset.focused === "true");
      const focusedPoint = focused ? map.project(focused.getLngLat()) : null;
      const reservedFocus = focused && focusedPoint ? placeBuildingLabel({ x: canvas.left + focusedPoint.x, y: canvas.top + focusedPoint.y }, { width: focused.getElement().offsetWidth, height: focused.getElement().offsetHeight }, canvas, occupied) : null;
      let ordered = authoredLabels, contextLimit = Infinity, contextCount = 0;
      if (audience === "monitor") {
        const center = map.project(map.getCenter());
        ordered = [...authoredLabels].sort((a, b) => {
          const gate = Number(b.getElement().classList.contains("network-gate-label")) - Number(a.getElement().classList.contains("network-gate-label"));
          const ap = map.project(a.getLngLat()), bp = map.project(b.getLngLat());
          return gate || Math.hypot(ap.x - center.x, ap.y - center.y) - Math.hypot(bp.x - center.x, bp.y - center.y);
        });
      }
      if (audience === "visitor") {
        const position = labelPosition.current, projectedPosition = position ? map.project(position) : null;
        const positionInView = projectedPosition && projectedPosition.x >= 0 && projectedPosition.x <= canvas.width && projectedPosition.y >= 0 && projectedPosition.y <= canvas.height;
        const plan = visitorLabelPlan(authoredLabels.map((marker) => ({ marker, id: marker.getElement().dataset.placeId ?? "@gate",
          point: [marker.getLngLat().lng, marker.getLngLat().lat] as Coordinate, gate: marker.getElement().classList.contains("network-gate-label"),
          selected: marker.getElement().dataset.selected === "true" })), { zoom: map.getZoom(), width: canvas.width, height: canvas.height,
          center: [map.getCenter().lng, map.getCenter().lat], position: positionInView ? position : undefined });
        ordered = plan.ordered.map(({ marker }) => marker); contextLimit = plan.contextLimit;
        for (const marker of authoredLabels) marker.getElement().style.visibility = "hidden";
      }
      for (const marker of ordered) {
        const element = marker.getElement(), size = { width: element.offsetWidth, height: element.offsetHeight };
        const projected = map.project(marker.getLngLat()), x = canvas.left + projected.x, y = canvas.top + projected.y;
        const pin = { left: x - 6, right: x + 6, top: y - 6, bottom: y + 6 };
        const prominent = element.classList.contains("network-gate-label") || (selection?.kind === "place" && element.dataset.placeId === selection.id);
        if (audience === "visitor" && !prominent && contextCount >= contextLimit) continue;
        const obstacles = reservedFocus ? [...occupied, reservedFocus] : occupied;
        const gate = element.classList.contains("network-gate-label");
        const bounds = gate ? placeReferenceLabel(pin, size, canvas, obstacles)?.bounds : placeBuildingLabel({ x, y }, size, canvas, obstacles);
        const visible = Boolean(bounds);
        element.style.visibility = visible ? "visible" : "hidden";
        if (bounds) {
          if (gate) {
            const offset: [number, number] = [bounds.left + size.width / 2 - x, bounds.top - y];
            const previous = marker.getOffset();
            if (Math.abs(previous.x - offset[0]) > 0.5 || Math.abs(previous.y - offset[1]) > 0.5) marker.setOffset(offset);
          }
          occupied.push(bounds);
          if (!prominent) contextCount++;
        }
      }
      for (const marker of referenceLabels) {
        const element = marker.getElement(), point = map.project(marker.getLngLat());
        const bounds = placeBuildingLabel({ x: canvas.left + point.x, y: canvas.top + point.y }, { width: element.offsetWidth, height: element.offsetHeight }, canvas, occupied);
        element.style.visibility = bounds ? "visible" : "hidden";
        if (bounds) occupied.push(bounds);
      }
    };
    // Marker transforms settle in MapLibre's render task, after the move event.
    // Measure after a frame as well as on render so fresh labels appear at once.
    const labelFrame = requestAnimationFrame(updateReferenceLabels);
    map.on("render", updateReferenceLabels); map.on("resize", updateReferenceLabels);
    return () => { cancelAnimationFrame(labelFrame); map.off("render", updateReferenceLabels); map.off("resize", updateReferenceLabels); };
  }, [ready, network, selection, selectedEdgeIds, selectedNodeIds, editing, showReferenceNames, focusedReferenceId, showRestrictedAreas, audience, visiblePlaceIds, showFacilities]);
  useEffect(() => {
    const map = mapRef.current; if (!ready || !map) return;
    const markers = visitors.map((visitor) => {
      const element = document.createElement("button");
      element.type = "button"; element.className = "network-live-visitor"; element.dataset.state = visitor.state;
      element.dataset.freshness = visitor.freshness;
      element.dataset.stationary = String(visitor.stationarySince !== null);
      const report = visitor.reportedAt ? new Date(visitor.reportedAt).toLocaleString("en-PH", { timeZone: "Asia/Manila" }) : "GPS report time unavailable";
      const gpsStatus = visitor.stationarySince ? "Stationary within 20 metres for at least 5 minutes" : visitor.freshness === "fresh" ? "Active GPS" : "Last known location (awaiting GPS update)";
      const area = visitor.state === "restricted" ? "Restricted area" : visitor.state === "outside" ? "Outside campus" : "Inside campus";
      const description = `${visitor.name} · ${area} · ${gpsStatus} · ${report}`;
      element.setAttribute("aria-label", `Visitor: ${description}`);
      element.title = description;
      element.addEventListener("click", (event) => { event.stopPropagation(); handlers.current.onSelectVisitor?.(visitor.id); });
      return new maplibregl.Marker({ element }).setLngLat(visitor.point).addTo(map);
    });
    return () => { markers.forEach((marker) => marker.remove()); };
  }, [ready, visitors]);
  useEffect(() => {
    const map = mapRef.current; if (!ready || !map || (!roadblockPlacement && !roadblockPendingStart)) return;
    const handles: Array<{ which: "start" | "end"; element: HTMLButtonElement; marker: maplibregl.Marker }> = [];
    let pendingMarker: maplibregl.Marker | null = null;
    if (roadblockPendingStart) {
      const badge = document.createElement("div");
      badge.className = "network-roadblock-handle network-roadblock-point-a";
      badge.setAttribute("aria-label", "Roadblock start Point A");
      badge.textContent = "A";
      pendingMarker = new maplibregl.Marker({ element: badge, anchor: "center" }).setLngLat(roadblockPendingStart).addTo(map);
    }
    const attachHandle = (which: "start" | "end", coord: Coordinate, badgeLabel: string | null, ariaLabel: string, moveHandler: (point: Coordinate) => void) => {
      const element = document.createElement("button");
      element.type = "button";
      element.className = "network-roadblock-handle";
      element.dataset.endpoint = which;
      element.innerHTML = badgeLabel ? `${ROADBLOCK_ICON_HTML}<span class="network-roadblock-badge">${badgeLabel}</span>` : ROADBLOCK_ICON_HTML;
      element.setAttribute("aria-label", ariaLabel);
      element.addEventListener("click", event => event.stopPropagation());
      element.addEventListener("keydown", event => {
        if (!["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key)) return;
        event.preventDefault(); event.stopPropagation();
        const step = event.shiftKey ? 0.00005 : 0.00001;
        moveHandler([coord[0] + (event.key === "ArrowRight" ? step : event.key === "ArrowLeft" ? -step : 0), coord[1] + (event.key === "ArrowUp" ? step : event.key === "ArrowDown" ? -step : 0)]);
      });
      const marker = new maplibregl.Marker({ element, draggable: true }).setLngLat(coord).addTo(map);
      if (roadblockHandleFocused.current === which) element.focus({ preventScroll: true });
      marker.on("dragend", () => { const next = marker.getLngLat(); moveHandler([next.lng, next.lat]); });
      handles.push({ which, element, marker });
    };
    if (roadblockPlacement) {
      const { point, endPoint, onMove, onMoveEnd } = roadblockPlacement;
      const dual = Boolean(endPoint && onMoveEnd);
      attachHandle("start", point, dual ? "A" : null, dual ? "Roadblock start Point A. Drag along path, or use arrow keys." : "Roadblock position. Drag to another path, or use arrow keys.", onMove);
      if (endPoint && onMoveEnd) attachHandle("end", endPoint, "B", "Roadblock end Point B. Drag along path, or use arrow keys.", onMoveEnd);
    }
    return () => {
      const focused = handles.find(item => document.activeElement === item.element);
      roadblockHandleFocused.current = focused ? focused.which : null;
      handles.forEach(item => item.marker.remove());
      pendingMarker?.remove();
    };
  }, [ready, roadblockPlacement, roadblockPendingStart]);
  useEffect(() => {
    const map = mapRef.current; if (!ready || !map) return;
    const markers = roadblocks.filter(block => block.id !== roadblockPlacement?.id).map(block => {
      const element = document.createElement("button"); element.type = "button"; element.className = "network-roadblock-pin";
      element.innerHTML = ROADBLOCK_ICON_HTML;
      element.setAttribute("aria-label", `${block.id.startsWith("draft-") ? "Draft roadblock" : "Roadblock"}: ${block.locationName}${onSelectRoadblock ? ". Select to edit or remove." : ""}`);
      element.title = `${block.title} · ${block.locationName}`;
      element.addEventListener("click", event => { event.stopPropagation(); onSelectRoadblock?.(block.id); });
      return new maplibregl.Marker({ element, anchor: "center" }).setLngLat([block.center[1], block.center[0]]).addTo(map);
    });
    return () => markers.forEach(marker => marker.remove());
  }, [ready, roadblocks, roadblockPlacement?.id, onSelectRoadblock]);
  useEffect(() => {
    const map = mapRef.current; if (!ready || !map) return;
    (map.getSource("roadblocks") as GeoJSONSource).setData({ type: "FeatureCollection", features: roadblocks.map((block) => {
      if (block.path) return feature({ type: "LineString", coordinates: block.path }, { id: block.id, name: block.title });
      const [lat, lng] = block.center;
      const ring: Coordinate[] = Array.from({ length: 33 }, (_, i) => { const angle = i * Math.PI / 16; return [lng + Math.cos(angle) * block.radiusMeters / (111320 * Math.cos(lat * Math.PI / 180)), lat + Math.sin(angle) * block.radiusMeters / 111320]; });
      return feature({ type: "Polygon", coordinates: [ring] }, { id: block.id, name: block.title });
    }) });
  }, [ready, roadblocks]);
  useEffect(() => {
    const map = mapRef.current; if (!ready || !map) return;
    const features: Feature[] = [];
    if (route && route.coordinates.length) {
      const parts = splitRouteProgress(route.coordinates, progressM);
      if (parts.remaining.length > 1) features.push(feature({ type: "LineString", coordinates: parts.remaining }, { kind: "route" }));
      if (progressM > 0 && parts.completed.length > 1) features.push(feature({ type: "LineString", coordinates: parts.completed }, { kind: "completed" }));
      features.push(feature({ type: "Point", coordinates: route.coordinates[0] }, { kind: "route-start" }), feature({ type: "Point", coordinates: route.coordinates.at(-1)! }, { kind: "route-end" }));
    }
    (map.getSource("route") as GeoJSONSource).setData({ type: "FeatureCollection", features });
  }, [ready, route, progressM]);
  useEffect(() => {
    const map = mapRef.current; if (!ready || !map) return;
    const features: Feature[] = [];
    if (currentPosition && currentPosition.every(Number.isFinite)) {
      features.push(feature({ type: "Point", coordinates: currentPosition }, { kind: "position" }));
      if (positionAccuracy != null && Number.isFinite(positionAccuracy) && positionAccuracy > 0 && positionAccuracy <= 1000) {
        const ring: Coordinate[] = Array.from({ length: 33 }, (_, i) => { const angle = i * Math.PI / 16; return [currentPosition[0] + Math.cos(angle) * positionAccuracy / (111320 * Math.cos(currentPosition[1] * Math.PI / 180)), currentPosition[1] + Math.sin(angle) * positionAccuracy / 111320]; });
        features.unshift(feature({ type: "Polygon", coordinates: [ring] }, { kind: "accuracy" }));
      }
    }
    if (matchedPosition) features.push(feature({ type: "Point", coordinates: matchedPosition }, { kind: "matched" }));
    (map.getSource("position") as GeoJSONSource).setData({ type: "FeatureCollection", features });
  }, [ready, currentPosition, positionAccuracy, matchedPosition]);
  useEffect(() => {
    const map = mapRef.current; if (!ready || !map) return;
    (map.getSource("drawing") as GeoJSONSource).setData({ type: "FeatureCollection", features: [
      ...((strokePreview.length ? strokePreview : drawing).length > 1 ? [feature({ type: "LineString", coordinates: strokePreview.length ? strokePreview : drawing }, {})] : []),
      ...(strokePreview.length ? [strokePreview[0], strokePreview[strokePreview.length - 1]] : drawing).map((point) => feature({ type: "Point", coordinates: point }, {})),
    ] });
  }, [ready, drawing, strokePreview]);
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !locate || !map) return;
    let offsetY = 0;
    if (handlers.current.interaction === "remove-path") {
      const host = map.getContainer().closest(".civilian-map-area, .network-canvas") ?? map.getContainer().parentElement;
      const top = host?.querySelector(".network-instruction")?.getBoundingClientRect().height ?? 0;
      const bottom = host?.querySelector(".network-route-legend")?.getBoundingClientRect().height ?? 0;
      offsetY = Math.max(0, Math.min(map.getContainer().clientHeight * 0.25, (top - bottom) / 2));
    }
    map.easeTo({ center: locate, zoom: 18.5, offset: [0, offsetY], duration: 300 });
  }, [ready,locate]);
  useEffect(() => {
    if (!ready || !route || route.coordinates.length < 2) return;
    const bounds = route.coordinates.reduce((bounds, point) => bounds.extend(point),new maplibregl.LngLatBounds(route.coordinates[0],route.coordinates[0]));
    if (mapRef.current) mapRef.current.fitBounds(bounds,{ padding: routePadding(mapRef.current), maxZoom: 19, duration: 300, bearing: audience === "visitor" ? headingRef.current ?? mapRef.current.getBearing() : 0 });
  }, [ready,route]);
  const fitRoute = () => {
    if (!route?.coordinates.length) return;
    if (mapRef.current) mapRef.current.fitBounds(route.coordinates.reduce((bounds, point) => bounds.extend(point), new maplibregl.LngLatBounds(route.coordinates[0], route.coordinates[0])), { padding: routePadding(mapRef.current), maxZoom: 19, bearing: audience === "visitor" ? headingRef.current ?? mapRef.current.getBearing() : 0 });
  };
  useEffect(() => {
    const map = mapRef.current; if (!ready || !map || !cameraRequest) return;
    if (cameraRequest.kind === "route") fitRoute();
    else if (cameraRequest.kind === "north") map.rotateTo(0, { duration: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 250 });
    else map.fitBounds([[CAMP_CRAME_CANVAS_BOUNDS.southWest[1],CAMP_CRAME_CANVAS_BOUNDS.southWest[0]],[CAMP_CRAME_CANVAS_BOUNDS.northEast[1],CAMP_CRAME_CANVAS_BOUNDS.northEast[0]]], { padding: 25, bearing: audience === "visitor" ? headingRef.current ?? map.getBearing() : 0 });
  }, [ready, cameraRequest]);
  return <div className="network-map-wrap" data-map-view={view} data-map-audience={audience} data-map-interaction={editing || interaction === "roadblock" ? interaction : "pan"}><div ref={container} className="network-map" role="region" aria-label={editing ? "Camp Crame path editing map" : "Camp Crame navigation map"} />
    {audience !== "visitor" && <button type="button" className="network-fit" aria-label="Show whole campus" title="Show whole campus · reset zoom and center on Camp Crame" onClick={() => mapRef.current?.fitBounds([[CAMP_CRAME_CANVAS_BOUNDS.southWest[1],CAMP_CRAME_CANVAS_BOUNDS.southWest[0]],[CAMP_CRAME_CANVAS_BOUNDS.northEast[1],CAMP_CRAME_CANVAS_BOUNDS.northEast[0]]],{ padding: 25 })}><Crosshair size={19} /></button>}
    {(erasePreview.length > 0 || erasePreviewNodes.length > 0) && (
      <div className="network-gesture-status" role="status">
        {[
          erasePreview.length > 0 ? `${erasePreview.length} path segment${erasePreview.length === 1 ? "" : "s"}` : "",
          erasePreviewNodes.length > 0 ? `${erasePreviewNodes.length} node${erasePreviewNodes.length === 1 ? "" : "s"}` : "",
        ].filter(Boolean).join(" and ")} highlighted for removal. Release to erase · Escape to cancel.
      </div>
    )}
    {strokePreview.length > 0 && <div className="network-gesture-status" role="status">Release to add this path · Escape to cancel.</div>}
    {route && <button type="button" className="network-fit-route network-button" onClick={fitRoute}>Fit route</button>}
    {audience === "network" && network.edges.length > 0 && <div className="network-route-legend"><span>{positionSource === "simulated" ? "Paths in simulation" : network.review?.status === "proposed" ? "Proposed paths · review required" : "Mapped paths"}</span>{network.edges.some((edge) => !edge.open) && <small>Red paths: closed for routing</small>}{route && <strong>Blue arrows: selected route · filled end: entrance</strong>}{currentPosition && <small>{positionSource === "simulated" ? "Blue dot: simulated observation" : "Blue dot: device estimate · green ring: last accepted path match"}</small>}</div>}
    {audience === "network" && networkViewOptions(view).tilted && <span className="network-3d-note">Tilted view · authored building heights are illustrative</span>}
    {error && <p role="alert" className="network-map-error">{error}</p>}
  </div>;
}

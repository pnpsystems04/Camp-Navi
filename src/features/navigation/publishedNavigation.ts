import type { CivilianActiveMapLayoutV1 } from "../../contracts/mapLayoutV1";
import { CAMP_AMENITIES, CAMP_DEPARTMENTS, CAMP_GATES } from "../../data";
import { geoJsonPointToLeaflet, type LeafletLatLng } from "../map/coordinates";

export interface CivilianDestinationOption {
  /** Stable selection identity. Published destinations always use facility ID. */
  key: string;
  facilityId: number | null;
  kind: "facility" | "civilian_gate";
  source: "published" | "demo";
  name: string;
  code: string;
  description?: string;
  floorInfo?: string;
  contactNumber?: string;
  position: LeafletLatLng;
  entranceLocationId: number | null;
  entranceName: string | null;
  operatingHours?: string;
  accessLevel?: "public" | "restricted" | "personnel";
  isOpenNow?: boolean;
  category?: string;
}

export function checkFacilityOpenStatus(
  hours?: string | null,
  referenceDate: Date = new Date(),
): { isOpen: boolean; label: string } {
  if (!hours) {
    return { isOpen: true, label: "08:00 - 17:00 · Mon-Fri" };
  }
  if (hours.toLowerCase().includes("24/7")) {
    return { isOpen: true, label: "Open 24/7" };
  }

  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Manila",
    hour: "numeric",
    minute: "numeric",
    hour12: false,
    weekday: "short",
  });
  const parts = formatter.formatToParts(referenceDate);
  const weekday = parts.find((p) => p.type === "weekday")?.value ?? "Mon";
  const hour = Number.parseInt(parts.find((p) => p.type === "hour")?.value ?? "12", 10);
  const minute = Number.parseInt(parts.find((p) => p.type === "minute")?.value ?? "0", 10);
  const currentMinute = hour * 60 + minute;

  const isWeekend = weekday === "Sat" || weekday === "Sun";
  if (isWeekend && !hours.toLowerCase().includes("sat") && !hours.toLowerCase().includes("sun")) {
    return { isOpen: false, label: "Closed · Weekends" };
  }

  const openMinute = 8 * 60;
  const closeMinute = 17 * 60;
  const isOpen = currentMinute >= openMinute && currentMinute < closeMinute;

  return {
    isOpen,
    label: isOpen ? "Open · Closes 5:00 PM" : "Closed · Opens 8:00 AM",
  };
}

export interface CivilianGateOption {
  id: number | string;
  name: string;
  code: string;
  position: LeafletLatLng;
  source: "published" | "demo";
}

export type NavigationCatalogSource = "loading" | "published" | "empty" | "error" | "demo";

export interface NavigationCatalog {
  source: NavigationCatalogSource;
  destinations: CivilianDestinationOption[];
  message: string;
}

export function publishedDestinations(
  layout: CivilianActiveMapLayoutV1,
): CivilianDestinationOption[] {
  return layout.destinations.map((destination) => {
    const hoursStr = destination.operating_hours
      ? `${destination.operating_hours.open_time} - ${destination.operating_hours.close_time} · ${destination.operating_hours.days}`
      : undefined;
    const status = hoursStr ? checkFacilityOpenStatus(hoursStr) : undefined;

    return {
      key: `facility:${destination.facility_id}`,
      facilityId: destination.facility_id,
      kind: "facility",
      source: "published",
      name: destination.facility_name,
      code: destination.facility_code ?? "FACILITY",
      position: geoJsonPointToLeaflet(destination.entrance_geojson.coordinates),
      entranceLocationId: destination.entrance_location_id,
      entranceName: destination.entrance_name,
      ...(hoursStr ? { operatingHours: hoursStr } : {}),
      ...(destination.access_level ? { accessLevel: destination.access_level } : {}),
      ...(status !== undefined ? { isOpenNow: status.isOpen } : {}),
    };
  });
}

export function demoDestinations(): CivilianDestinationOption[] {
  const departments: CivilianDestinationOption[] = CAMP_DEPARTMENTS.map((department) => {
    const hoursStr = department.operatingHours ?? "08:00 - 17:00 · Mon-Fri";
    const status = checkFacilityOpenStatus(hoursStr);

    return {
      key: `demo:${department.id}`,
      facilityId: null,
      kind: "facility",
      source: "demo",
      name: department.name,
      code: department.code,
      description: department.description,
      floorInfo: department.floorInfo,
      contactNumber: department.contactNumber,
      position: [department.latitude, department.longitude],
      entranceLocationId: null,
      entranceName: null,
      operatingHours: hoursStr,
      accessLevel: department.accessLevel ?? "public",
      isOpenNow: status.isOpen,
      category: department.code === "HS" ? "clinic" : undefined,
    };
  });

  const amenities: CivilianDestinationOption[] = CAMP_AMENITIES.map((amenity) => ({
    key: `amenity:${amenity.id}`,
    facilityId: null,
    kind: "facility",
    source: "demo",
    name: amenity.name,
    code: amenity.code,
    description: amenity.description,
    position: [amenity.latitude, amenity.longitude],
    entranceLocationId: null,
    entranceName: null,
    operatingHours: "24/7 Access",
    accessLevel: "public",
    isOpenNow: true,
    category: amenity.category,
  }));

  return [...departments, ...amenities];
}

export function createNavigationCatalog(
  layout: CivilianActiveMapLayoutV1 | null,
  status: "loading" | "ready" | "empty" | "error",
  allowDemoFallback = false,
): NavigationCatalog {
  if (layout) {
    const destinations = publishedDestinations(layout);
    return {
      source: "published",
      destinations,
      message: destinations.length > 0
        ? `Using published map ${layout.name} · version ${layout.version}.`
        : "The published map has no facilities with an approved civilian entrance yet.",
    };
  }

  if (status === "loading") {
    return {
      source: "loading",
      destinations: [],
      message: "Loading the latest published Camp Crame map…",
    };
  }

  if (allowDemoFallback) {
    return {
      source: "demo",
      destinations: demoDestinations(),
      message: "Development demo — these sample facilities are not the published campus map.",
    };
  }

  return {
    source: status === "error" ? "error" : "empty",
    destinations: [],
    message: status === "error"
      ? "The published campus map is unavailable. Retry loading it or ask gate personnel for assistance."
      : "No published campus map is available. Ask gate personnel for assistance; navigation is unavailable.",
  };
}

export function findApprovedCivilianGate(
  layout: CivilianActiveMapLayoutV1 | null,
): CivilianGateOption | null {
  if (!layout || layout.approved_civilian_gate_id === null) return null;
  const gate = layout.locations.find(
    (location) =>
      location.properties.id === layout.approved_civilian_gate_id
      && location.properties.is_approved_civilian_gate,
  );
  if (!gate) return null;
  return {
    id: gate.properties.id,
    name: gate.properties.name,
    code: gate.properties.code ?? "CIVILIAN_GATE",
    position: geoJsonPointToLeaflet(gate.geometry.coordinates),
    source: "published",
  };
}

export function demoCivilianGate(): CivilianGateOption {
  const gate = CAMP_GATES.find((candidate) => candidate.code === "GATE_BONI_2")
    ?? CAMP_GATES[0];
  return {
    id: gate.id,
    name: gate.name,
    code: gate.code,
    position: [gate.latitude, gate.longitude],
    source: "demo",
  };
}

export function resolveCivilianGate(
  layout: CivilianActiveMapLayoutV1 | null,
  allowDemoFallback = false,
): CivilianGateOption | null {
  // An existing published map is authoritative even if its gate is missing.
  // Sample gate coordinates are never a recovery path for a real visit.
  return findApprovedCivilianGate(layout)
    ?? (!layout && allowDemoFallback ? demoCivilianGate() : null);
}

export function civilianGateDestination(
  gate: CivilianGateOption,
): CivilianDestinationOption {
  return {
    key: `gate:${gate.id}`,
    facilityId: null,
    kind: "civilian_gate",
    source: gate.source,
    name: "Gate 2 – Civilian Entrance/Exit",
    code: gate.code,
    description: "The only authorized civilian entrance and exit. Select Directions for a safe walking route to Gate 2.",
    position: gate.position,
    entranceLocationId: null,
    entranceName: "Approved civilian entrance and exit",
  };
}

export function filterCivilianDestinations(
  destinations: CivilianDestinationOption[],
  query: string,
): CivilianDestinationOption[] {
  const normalized = query.trim().toLocaleLowerCase();
  if (!normalized) return destinations;
  return destinations.filter((destination) =>
    destination.name.toLocaleLowerCase().includes(normalized)
    || destination.code.toLocaleLowerCase().includes(normalized)
    || destination.entranceName?.toLocaleLowerCase().includes(normalized)
    || destination.description?.toLocaleLowerCase().includes(normalized)
  );
}

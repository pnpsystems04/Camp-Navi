import type {
  CampDepartment,
  CampGate,
  RuntimeCampConfig,
  RuntimeRestrictedZone,
} from "../src/contracts/runtimeOperations";

/**
 * Server-owned operational fallbacks. Supabase remains the source of truth for
 * dynamic facility data; these values keep the legacy configuration endpoint
 * available while a database is temporarily unavailable.
 */
export const FALLBACK_CAMP_CENTER: [number, number] = [14.607923, 121.053434];

export const FALLBACK_GEOFENCE_POLYGON: [number, number][] = [
  [14.609657, 121.050085],
  [14.610760, 121.054872],
  [14.606704, 121.056697],
  [14.604571, 121.052081],
];

export const FALLBACK_GATES: CampGate[] = [
  {
    id: "gate_1",
    name: "Gate 1 (Personnel Gate)",
    code: "GATE_EDSA_1",
    latitude: 14.609198,
    longitude: 121.055585,
    description: "Personnel-only gate. Not available for civilian entry.",
  },
  {
    id: "gate_2",
    name: "Gate 2 (Civilian Gate)",
    code: "GATE_BONI_2",
    latitude: 14.610426,
    longitude: 121.053093,
    description: "The only authorized civilian entrance.",
  },
  {
    id: "gate_3",
    name: "Gate 3 (Personnel Gate)",
    code: "GATE_EAST_3",
    latitude: 14.609822,
    longitude: 121.050735,
    description: "Personnel-only gate. Not available for civilian entry.",
  },
  {
    id: "gate_4",
    name: "Gate 4 (Delivery Only / Closed)",
    code: "GATE_DELIVERY_4",
    latitude: 14.607113,
    longitude: 121.051089,
    description: "Closed to general entry and reserved for authorized deliveries.",
  },
];

export const FALLBACK_DEPARTMENTS: CampDepartment[] = [
  {
    id: "dept_nhq",
    name: "National Headquarters (NHQ)",
    code: "NHQ",
    description: "Main command structure, Chief PNP Office, and administrative headquarters.",
    latitude: 14.6185,
    longitude: 121.0515,
    contactNumber: "+63 (02) 8723-0401",
    floorInfo: "Main Building, 1st to 4th Floors",
  },
  {
    id: "dept_cidg",
    name: "Criminal Investigation and Detection Group (CIDG)",
    code: "CIDG",
    description: "Primary investigative arm of the PNP responsible for tracking high-profile cases.",
    latitude: 14.62,
    longitude: 121.0498,
    contactNumber: "+63 (02) 8723-0401 local 5301",
    floorInfo: "CIDG Building, West Quadrant",
  },
  {
    id: "dept_csg",
    name: "Civil Security Group (CSG)",
    code: "CSG",
    description: "Handles licensing for firearms, explosives, and private security agencies.",
    latitude: 14.6201,
    longitude: 121.0528,
    contactNumber: "+63 (02) 8723-0401 local 4210",
    floorInfo: "CSG Annex Building, North-East Sector",
  },
  {
    id: "dept_hss",
    name: "Headquarters Support Service (HSS)",
    code: "HSS",
    description: "Provides security, maintenance, and logistics support inside the camp.",
    latitude: 14.6175,
    longitude: 121.0495,
    contactNumber: "+63 (02) 8723-0401 local 3311",
    floorInfo: "HSS Command Post, West Sector",
  },
  {
    id: "dept_pcrg",
    name: "Police Community Relations Group (PCRG)",
    code: "PCRG",
    description: "Coordinates public information, community activities, and civilian relations.",
    latitude: 14.6155,
    longitude: 121.05,
    contactNumber: "+63 (02) 8723-0401 local 3405",
    floorInfo: "PCRG Hall, South Sector",
  },
  {
    id: "dept_hs",
    name: "PNP Health Service & General Hospital",
    code: "HS",
    description: "Medical center and administrative hub for PNP health benefits and checkups.",
    latitude: 14.617,
    longitude: 121.0532,
    contactNumber: "+63 (02) 8723-0401 local 3101",
    floorInfo: "General Hospital Building, East Sector",
  },
  {
    id: "dept_ces",
    name: "Communications and Electronics Service (CES)",
    code: "CES",
    description: "Manages radio, signal systems, and internal information technology networks.",
    latitude: 14.618,
    longitude: 121.0524,
    contactNumber: "+63 (02) 8723-0401 local 3241",
    floorInfo: "CES Building, East-Center",
  },
  {
    id: "dept_ls",
    name: "PNP Legal Service",
    code: "LS",
    description: "Provides advice, litigation, and counseling for active personnel and operations.",
    latitude: 14.6162,
    longitude: 121.0508,
    contactNumber: "+63 (02) 8723-0401 local 3501",
    floorInfo: "Legal Service Bldg, South-Center",
  },
];

export const FALLBACK_RESTRICTED_ZONES: RuntimeRestrictedZone[] = [];

export function createFallbackCampConfig(): RuntimeCampConfig {
  return {
    campCenter: [...FALLBACK_CAMP_CENTER] as [number, number],
    geofencePolygon: FALLBACK_GEOFENCE_POLYGON.map((point) => [...point] as [number, number]),
    gates: FALLBACK_GATES.map((gate) => ({ ...gate })),
    departments: FALLBACK_DEPARTMENTS.map((department) => ({ ...department })),
    restrictedZones: FALLBACK_RESTRICTED_ZONES.map((zone) => ({
      ...zone,
      polygon: zone.polygon.map((point) => [...point] as [number, number]),
    })),
  };
}

export function findFallbackGate(code: string): CampGate | null {
  const gate = FALLBACK_GATES.find((candidate) => candidate.code === code);
  return gate ? { ...gate } : null;
}

export function defaultFallbackGate(): CampGate {
  return findFallbackGate("GATE_BONI_2") || { ...FALLBACK_GATES[0] };
}

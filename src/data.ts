import { Department, RestrictedZone, Gate, CampusAmenity } from "./types";

export const CAMP_AMENITIES: CampusAmenity[] = [
  {
    id: "amenity_cr_gym",
    name: "Public Restrooms (Gymnasium)",
    code: "CR-GYM",
    category: "restroom",
    description: "Male & Female Public Comfort Rooms near PNP Gymnasium",
    latitude: 14.6086,
    longitude: 121.0536,
  },
  {
    id: "amenity_cr_nhq",
    name: "Public Restrooms (NHQ Ground)",
    code: "CR-NHQ",
    category: "restroom",
    description: "Civilian comfort rooms at National Headquarters Ground Floor",
    latitude: 14.6089,
    longitude: 121.0519,
  },
  {
    id: "amenity_atm_landbank",
    name: "Landbank ATM Center",
    code: "ATM-LB",
    category: "atm",
    description: "24/7 Landbank Automated Teller Machine",
    latitude: 14.6075,
    longitude: 121.0528,
  },
  {
    id: "amenity_atm_psbank",
    name: "PSBank ATM Machine",
    code: "ATM-PSB",
    category: "atm",
    description: "PSBank Automated Teller Machine near Multi-Purpose Center",
    latitude: 14.6072,
    longitude: 121.0526,
  },
  {
    id: "amenity_water_oval",
    name: "Potable Water Refill Station (Oval)",
    code: "H2O-OVAL",
    category: "water",
    description: "Clean drinking water refilling station at the Transformation Oval",
    latitude: 14.6077,
    longitude: 121.0532,
  },
  {
    id: "amenity_mess_hall",
    name: "Officers & Civilian Mess Hall / Canteen",
    code: "CANTEEN",
    category: "canteen",
    description: "Food court, snacks, and meal concessions",
    latitude: 14.6074,
    longitude: 121.0538,
  },
  {
    id: "amenity_parking_civ",
    name: "Civilian Visitor Parking Lot",
    code: "PARK-CIV",
    category: "parking",
    description: "Designated visitor parking slots near Gate 2",
    latitude: 14.6101,
    longitude: 121.0533,
  },
  {
    id: "amenity_clinic_er",
    name: "PNP Hospital Emergency Clinic",
    code: "CLINIC-ER",
    category: "clinic",
    description: "First aid, emergency triage, and medical clinic",
    latitude: 14.6081,
    longitude: 121.0546,
  },
];

export const CAMP_CRAME_CORNERS = {
  northEast: [14.610760, 121.054872] as [number, number],
  northWest: [14.609657, 121.050085] as [number, number],
  southWest: [14.604571, 121.052081] as [number, number],
  southEast: [14.606704, 121.056697] as [number, number],
};

// Geographic envelope used by Leaflet ImageOverlay. The four-point polygon
// below remains the authoritative boundary inside this envelope.
export const CAMP_CRAME_CANVAS_BOUNDS = {
  southWest: [14.604571, 121.050085] as [number, number],
  northEast: [14.610760, 121.056697] as [number, number],
};

export const CAMP_CRAME_CENTER: [number, number] = [14.607923, 121.053434];

// Supplied footprint ordered clockwise: NW → NE → SE → SW.
export const CAMP_CRAME_GEOFENCE_POLYGON: [number, number][] = [
  CAMP_CRAME_CORNERS.northWest,
  CAMP_CRAME_CORNERS.northEast,
  CAMP_CRAME_CORNERS.southEast,
  CAMP_CRAME_CORNERS.southWest,
];

// Predefined Gates where physical QR codes are located
export const CAMP_GATES: Gate[] = [
  {
    id: "gate_1",
    name: "Gate 1 (Personnel Gate)",
    code: "GATE_EDSA_1",
    latitude: 14.609198,
    longitude: 121.055585,
    description: "Personnel-only gate. Not available for civilian entry."
  },
  {
    id: "gate_2",
    name: "Gate 2 (Civilian Gate)",
    code: "GATE_BONI_2",
    latitude: 14.610426,
    longitude: 121.053093,
    description: "The only authorized civilian entrance."
  },
  {
    id: "gate_3",
    name: "Gate 3 (Personnel Gate)",
    code: "GATE_EAST_3",
    latitude: 14.609822,
    longitude: 121.050735,
    description: "Personnel-only gate. Not available for civilian entry."
  },
  {
    id: "gate_4",
    name: "Gate 4 (Delivery Only / Closed)",
    code: "GATE_DELIVERY_4",
    latitude: 14.607113,
    longitude: 121.051089,
    description: "Closed to general entry and reserved for authorized deliveries."
  }
];

// Key Departments inside Camp Crame
export const CAMP_DEPARTMENTS: Department[] = [
  {
    id: "dept_nhq",
    name: "National Headquarters (NHQ)",
    code: "NHQ",
    description: "Main command structure, Chief PNP Office, and administrative headquarters.",
    latitude: 14.6185,
    longitude: 121.0515,
    contactNumber: "+63 (02) 8723-0401",
    floorInfo: "Main Building, 1st to 4th Floors",
    operatingHours: "08:00 - 17:00 · Mon-Fri",
    accessLevel: "restricted"
  },
  {
    id: "dept_cidg",
    name: "Criminal Investigation and Detection Group (CIDG)",
    code: "CIDG",
    description: "Primary investigative arm of the PNP responsible for tracking high-profile cases.",
    latitude: 14.6200,
    longitude: 121.0498,
    contactNumber: "+63 (02) 8723-0401 local 5301",
    floorInfo: "CIDG Building, West Quadrant",
    operatingHours: "08:00 - 17:00 · Mon-Fri",
    accessLevel: "restricted"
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
    operatingHours: "08:00 - 17:00 · Mon-Fri",
    accessLevel: "public"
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
    operatingHours: "08:00 - 17:00 · Mon-Fri",
    accessLevel: "personnel"
  },
  {
    id: "dept_pcrg",
    name: "Police Community Relations Group (PCRG)",
    code: "PCRG",
    description: "Coordinates public information, community activities, and civilian relations.",
    latitude: 14.6155,
    longitude: 121.0500,
    contactNumber: "+63 (02) 8723-0401 local 3405",
    floorInfo: "PCRG Hall, South Sector",
    operatingHours: "08:00 - 17:00 · Mon-Fri",
    accessLevel: "public"
  },
  {
    id: "dept_hs",
    name: "PNP Health Service & General Hospital",
    code: "HS",
    description: "Medical center and administrative hub for PNP health benefits and checkups.",
    latitude: 14.6170,
    longitude: 121.0532,
    contactNumber: "+63 (02) 8723-0401 local 3101",
    floorInfo: "General Hospital Building, East Sector",
    operatingHours: "24/7 Emergency · 08:00 - 17:00 Clinic",
    accessLevel: "public"
  },
  {
    id: "dept_ces",
    name: "Communications and Electronics Service (CES)",
    code: "CES",
    description: "Manages radio, signal systems, and internal information technology networks.",
    latitude: 14.6180,
    longitude: 121.0524,
    contactNumber: "+63 (02) 8723-0401 local 3241",
    floorInfo: "CES Building, East-Center",
    operatingHours: "08:00 - 17:00 · Mon-Fri",
    accessLevel: "personnel"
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
    operatingHours: "08:00 - 17:00 · Mon-Fri",
    accessLevel: "public"
  }
];

// Restricted Zones where unauthorized civilians are strictly prohibited (highlighted on map)
export const RESTRICTED_ZONES: RestrictedZone[] = [
  {
    id: "zone_custodial",
    name: "PNP Custodial Center (RESTRICTED)",
    polygon: [
      [14.6068, 121.0520],
      [14.6068, 121.0534],
      [14.6056, 121.0534],
      [14.6056, 121.0520],
    ],
    description: "Maximum security custodial detention facility. Unauthorized civilian access strictly prohibited.",
    severity: "critical",
  },
  {
    id: "zone_nhq_chief",
    name: "NHQ Command & Chief PNP Quarters (RESTRICTED)",
    polygon: [
      [14.6098, 121.0512],
      [14.6098, 121.0524],
      [14.6086, 121.0524],
      [14.6086, 121.0512],
    ],
    description: "Executive command structure and tactical operations center. High security clearance required.",
    severity: "high",
  },
  {
    id: "zone_armory",
    name: "Logistics Armory & Ordnance Depot (RESTRICTED)",
    polygon: [
      [14.6062, 121.0542],
      [14.6062, 121.0554],
      [14.6052, 121.0554],
      [14.6052, 121.0542],
    ],
    description: "Munitions storage and tactical weapons depot. Restricted to certified ordnance personnel.",
    severity: "critical",
  },
];

/**
 * Ray-casting algorithm to determine if a point [lat, lng] falls inside a polygon geofence.
 * Incorporates a buffer margin (default approx 15 meters) to account for mobile GPS fluctuations.
 */
export function isPointInPolygon(point: [number, number], polygon: [number, number][], bufferDegrees: number = 0.00015): boolean {
  const x = point[0];
  const y = point[1];

  // Quick bounding box check with buffer
  let minX = polygon[0][0], maxX = polygon[0][0];
  let minY = polygon[0][1], maxY = polygon[0][1];
  for (let i = 1; i < polygon.length; i++) {
    const q = polygon[i];
    minX = Math.min(minX, q[0]);
    maxX = Math.max(maxX, q[0]);
    minY = Math.min(minY, q[1]);
    maxY = Math.max(maxY, q[1]);
  }

  // If outside bounding box with buffer, return false
  if (x < minX - bufferDegrees || x > maxX + bufferDegrees || y < minY - bufferDegrees || y > maxY + bufferDegrees) {
    return false;
  }

  // Inside or very close to bounding box, run the ray-casting algorithm on the expanded polygon
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i][0], yi = polygon[i][1];
    const xj = polygon[j][0], yj = polygon[j][1];

    const intersect = ((yi > y) !== (yj > y))
        && (x < (xj - xi) * (y - yi) / (yj - yi) + xi);
    if (intersect) inside = !inside;
  }

  // If ray-casting matches inside, return true
  if (inside) return true;

  // Let's do a fallback distance-to-closest-edge calculation to see if we are within the bufferDegrees limit
  for (let i = 0; i < polygon.length; i++) {
    const p1 = polygon[i];
    const p2 = polygon[(i + 1) % polygon.length];
    
    // Distance from point to line segment p1-p2
    const d = getDistanceToSegment(x, y, p1[0], p1[1], p2[0], p2[1]);
    if (d < bufferDegrees) {
      return true;
    }
  }

  return false;
}

// Distance from point (x,y) to line segment (x1,y1)-(x2,y2) in degrees
function getDistanceToSegment(x: number, y: number, x1: number, y1: number, x2: number, y2: number): number {
  const A = x - x1;
  const B = y - y1;
  const C = x2 - x1;
  const D = y2 - y1;

  const dot = A * C + B * D;
  const lenSq = C * C + D * D;
  let param = -1;
  if (lenSq !== 0) param = dot / lenSq;

  let xx, yy;
  if (param < 0) {
    xx = x1;
    yy = y1;
  } else if (param > 1) {
    xx = x2;
    yy = y2;
  } else {
    xx = x1 + param * C;
    yy = y1 + param * D;
  }

  const dx = x - xx;
  const dy = y - yy;
  return Math.sqrt(dx * dx + dy * dy);
}

/**
 * Calculates distance in meters between two coordinates using Haversine formula
 */
export function getHaversineDistance(coords1: [number, number], coords2: [number, number]): number {
  const R = 6371000; // Earth's radius in meters
  const lat1 = coords1[0] * Math.PI / 180;
  const lat2 = coords2[0] * Math.PI / 180;
  const dLat = (coords2[0] - coords1[0]) * Math.PI / 180;
  const dLng = (coords2[1] - coords1[1]) * Math.PI / 180;

  const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
            Math.cos(lat1) * Math.cos(lat2) *
            Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

import type { Coordinate, NetworkPlace } from "./types";
import { ADDITIONAL_REFERENCE_FACILITIES } from "./referenceFacilityCatalogue";

export interface ReferenceBuildingLabel {
  id: string;
  name: string;
  point: Coordinate;
  aliases: string[];
  sourceUrl?: string;
  context?: "perimeter";
}

// Public Google Maps place listings checked on 20 October 2026.
// Sources: docs/BUILDING_NAME_REFERENCE_2026-10-20.md. These are orientation
// labels, not surveyed footprints, approved entrances, or navigation places.
// Additional screenshot facilities checked on 21 October 2026 are documented there too.
export const REFERENCE_BUILDING_LABELS: readonly ReferenceBuildingLabel[] = [
  { id: "nhq", name: "Philippine National Police Headquarters", point: [121.0532093, 14.6090923], aliases: ["NHQ", "Philippine National Police National Headquarters"] },
  { id: "st-joseph", name: "Saint Joseph Pro-Cathedral", point: [121.0532333, 14.6084244], aliases: ["St Joseph", "Saint Joseph Pro-Cathedral, Camp Crame"] },
  { id: "pnp-gym", name: "PNP Gym", point: [121.0545437, 14.6075565], aliases: ["Gym", "PNP Gymnasium"] },
  { id: "hospital", name: "PNP-Camp Crame General Hospital", point: [121.0525607, 14.6098344], aliases: ["PNP General Hospital", "PNP Hospital"] },
  { id: "grandstand", name: "PNP Grandstand", point: [121.055107, 14.6082101], aliases: ["Grand Stand", "Grandstand"] },
  { id: "pio", name: "Public Information Office PNP Camp Crame", point: [121.0545057, 14.6089897], aliases: ["PIO", "Public Information Office"] },
  { id: "mortuary", name: "PNP Mortuary", point: [121.0537312, 14.6086428], aliases: ["Mortuary"] },
  { id: "ncr-cidg", name: "NCR CIDG, Camp Crame Quezon City", point: [121.0526264, 14.6084744], aliases: ["NCR CIDG"] },
  { id: "rss", name: "PNP RSS", point: [121.0520301, 14.6084674], aliases: ["RSS"] },
  { id: "itg", name: "PNP ITG", point: [121.0521568, 14.607857], aliases: ["ITG"] },
  { id: "forensic", name: "PNP Forensic Group NHQ", point: [121.0531227, 14.6076688], aliases: ["PNP Forensic Group", "Forensic Group"] },
  { id: "akg", name: "PNP - Anti Kidnapping Group (AKG)", point: [121.0524531, 14.6076435], aliases: ["AKG", "Anti-Kidnapping Group"] },
  { id: "di-clearance", name: "DI Clearance", point: [121.0532657, 14.6078801], aliases: ["Directorate for Intelligence Clearance"] },
  { id: "crime-laboratory", name: "PNP Crime Laboratory", point: [121.0532407, 14.6073754], aliases: ["Crime Laboratory", "Crime Lab"] },
  { id: "firearms-identification", name: "Firearms Identification", point: [121.0532676, 14.6074845], aliases: ["Firearms Identification Division"] },
  { id: "st-isidore", name: "St. Isidore Neuro-Psychiatric & Drug Testing Center", point: [121.052926, 14.608563], aliases: ["St Isidore", "Saint Isidore"] },
  { id: "dna-laboratory", name: "PNP DNA Laboratory", point: [121.0531937, 14.6080459], aliases: ["PNP DNA Laboratory - Crime Laboratory Group", "DNA Laboratory"] },
  ...ADDITIONAL_REFERENCE_FACILITIES,
];

const normalized = (name: string) => name.toLocaleLowerCase("en").replace(/[^\p{L}\p{N}]+/gu, "");
const officeName = /^(?:Office\b|Administrative\b|Administration\b|Assistant\b|Asst\b|Chief\b|Executive\b|Accounting\b|Budget\b|Maintenance\b|Supply\b|General Supply\b|Organization Development\b|Personnel Management\b|Counter Intelligence\b|Foreign Liaison\b|Operations Plans\b|Operation Division\b|Commanding Officer\b|Family Juvenile\b|Presidential Protection\b)/i;

/** A placed, authored name takes priority over the corresponding reference. */
export function getReferenceBuildingLabels(places: readonly NetworkPlace[], focusedId?: string | null): readonly ReferenceBuildingLabel[] {
  const authoredNames = new Set(places.filter((place) => place.point).flatMap((place) => [place.name, place.code, ...place.aliases]).map(normalized));
  return REFERENCE_BUILDING_LABELS.filter((label) => label.id === focusedId || ![label.name, ...label.aliases].some((name) => authoredNames.has(normalized(name))));
}

/** Shared Google office points get one pin; every original name stays searchable. */
export function groupReferenceBuildingLabels(labels: readonly ReferenceBuildingLabel[], focusedId?: string | null) {
  const groups = new Map<string, ReferenceBuildingLabel[]>();
  for (const label of labels) {
    const key = label.point.map((value) => value.toFixed(5)).join(",");
    const group = groups.get(key) ?? [];
    group.push(label); groups.set(key, group);
  }
  return [...groups.values()].map((group) => {
    const focused = group.find((label) => label.id === focusedId);
    const representative = focused ?? group.find((label) => !officeName.test(label.name)) ?? group[0];
    return { ...representative, sharedCount: group.length,
      // A shared listing coordinate is not evidence that the first name owns the physical site.
      displayName: group.length > 1 && !focused ? `Shared listing location (${group.length} names)` : representative.name };
  }).sort((a, b) => Number(b.id === focusedId) - Number(a.id === focusedId)
    || Number(officeName.test(a.name)) - Number(officeName.test(b.name)));
}

/** Search all reference names and office aliases without adding anything to the network. */
export function searchReferenceBuildingLabels(query: string): readonly ReferenceBuildingLabel[] {
  const term = normalized(query.trim());
  const rank = (label: ReferenceBuildingLabel): number => {
    const name = normalized(label.name), aliases = label.aliases.map(normalized);
    if (!term || name === term) return 0;
    if (aliases.includes(term)) return 1;
    if (name.includes(term)) return 2;
    return aliases.some((alias) => alias.includes(term)) ? 3 : 4;
  };
  return REFERENCE_BUILDING_LABELS.filter((label) => rank(label) < 4)
    .sort((a, b) => rank(a) - rank(b) || Number(officeName.test(a.name)) - Number(officeName.test(b.name)) || a.name.localeCompare(b.name));
}

import type {
  FacilityCongestionInfo,
  FacilityCongestionReport,
} from "../src/contracts/runtimeOperations";

export const STANDARD_CAMP_FACILITIES: Array<{
  code: string;
  name: string;
  facilityId: number;
}> = [
  { code: "OSS", name: "PNP One-Stop Shop (Licensing & Clearances)", facilityId: 101 },
  { code: "FEO", name: "Firearms and Explosives Office", facilityId: 102 },
  { code: "SOSIA", name: "Security Agency Supervisory Office (SOSIA)", facilityId: 103 },
  { code: "PNP_HOSPITAL", name: "PNP General Hospital / Health Service", facilityId: 104 },
  { code: "HSS", name: "Headquarters Support Service (Visitor Processing)", facilityId: 105 },
  { code: "DIDM", name: "Directorate for Investigation & Detective Mgmt", facilityId: 106 },
  { code: "LSS", name: "Logistics Support Service", facilityId: 107 },
  { code: "MPC_GYM", name: "PNP Multi-Purpose Center & Gymnasium", facilityId: 108 },
  { code: "DPRM", name: "Directorate for Personnel & Records Management", facilityId: 109 },
];

export function computeCongestionLevel(activeCount: number): {
  level: "light" | "moderate" | "high";
  label: string;
  estimatedWaitMinutes: number;
} {
  if (activeCount >= 25) {
    return {
      level: "high",
      label: "High Volume — Long Queue",
      estimatedWaitMinutes: 45 + Math.min(activeCount, 60),
    };
  }
  if (activeCount >= 10) {
    return {
      level: "moderate",
      label: "Moderate Queue",
      estimatedWaitMinutes: 15 + (activeCount - 10),
    };
  }
  return {
    level: "light",
    label: "Light Foot Traffic",
    estimatedWaitMinutes: Math.max(3, activeCount * 2),
  };
}

export function buildFacilityCongestionReport(
  areaCounts: Array<{ code: string; name: string; activeCount: number }> = [],
): FacilityCongestionReport {
  const countsByCode = new Map<string, number>();
  const countsByName = new Map<string, number>();

  for (const item of areaCounts) {
    if (item.code) countsByCode.set(item.code.toLowerCase(), item.activeCount);
    if (item.name) countsByName.set(item.name.toLowerCase(), item.activeCount);
  }

  const facilities: FacilityCongestionInfo[] = STANDARD_CAMP_FACILITIES.map((fac) => {
    const codeMatch = countsByCode.get(fac.code.toLowerCase());
    const nameMatch = countsByName.get(fac.name.toLowerCase());
    const count = codeMatch ?? nameMatch ?? 0;
    const { level, label, estimatedWaitMinutes } = computeCongestionLevel(count);

    return {
      facilityId: fac.facilityId,
      name: fac.name,
      code: fac.code,
      activeCount: count,
      level,
      label,
      estimatedWaitMinutes,
    };
  });

  return {
    asOf: new Date().toISOString(),
    facilities,
  };
}

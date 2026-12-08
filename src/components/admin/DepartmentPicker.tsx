import { useMemo } from "react";
import { CAMP_DEPARTMENTS } from "../../data";
import { CRAME_CAMPUS_DATA } from "../../features/network/crameCampusData";
import { isRestrictedCondoPlace } from "../../features/network/graph";
import { REFERENCE_BUILDING_LABELS } from "../../features/network/referenceBuildingLabels";
import SearchablePicker from "../SearchablePicker";

const campusDepartments = [
  ...REFERENCE_BUILDING_LABELS.filter(item => item.context !== "perimeter").map(item => ({ name: item.name, code: item.aliases[0] })),
  ...CRAME_CAMPUS_DATA.places,
  ...CAMP_DEPARTMENTS,
];

export function departmentPickerOptions(facilities?: readonly { name: string; code?: string }[]) {
  return [...new Map(
    [...campusDepartments, ...(facilities ?? [])]
      .filter(item => !isRestrictedCondoPlace(item))
      .map(item => [item.name.trim().toLowerCase(), item]),
  ).values()].sort((a, b) => a.name.localeCompare(b.name))
    .map(({ name, code }) => ({ key: name, name, code }));
}

export default function DepartmentPicker({ value, facilities, onChange }: {
  value: string;
  facilities?: readonly { name: string; code?: string }[];
  onChange: (value: string) => void;
}) {
  const options = useMemo(() => departmentPickerOptions(facilities), [facilities]);

  return <SearchablePicker label="Department" listLabel="Departments" placeholder="Search departments or facilities"
    clearLabel="Clear department" emptyMessage="No departments match your search."
    value={value} options={options} onChange={onChange} />;
}

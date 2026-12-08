import { Globe, MousePointer2, Save } from "lucide-react";

export type InspectorSection = "edit" | "save" | "publish";

export default function NetworkInspectorNavigation({ section, onChange }: {
  section: InspectorSection; onChange: (section: InspectorSection) => void;
}) {
  return <nav className="network-inspector-navigation" aria-label="Map details sections">
    {([["edit", "Edit map", MousePointer2], ["save", "Save map", Save], ["publish", "Publish", Globe]] as const).map(([id, label, Icon]) =>
      <button key={id} type="button" aria-pressed={section === id} aria-controls={`network-inspector-${id}`} onClick={() => onChange(id)}>
        <Icon size={18} aria-hidden="true" />{label}
      </button>)}
  </nav>;
}

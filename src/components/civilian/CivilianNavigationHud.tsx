import type { ReactNode, Ref } from "react";
import { Banknote, Building2, Car, CornerUpLeft, CornerUpRight, Flag, MapPin, Navigation, RotateCcw, Search, Stethoscope, Users, X } from "lucide-react";
import type { TravelMode } from "../../features/network/types";
import type { CivilianHud } from "../../features/navigation/civilianHud";
import { civilianCategories } from "../../features/navigation/civilianNetwork";

const categoryIcons = { Gates: Flag, Admin: Building2, Medical: Stethoscope, Parking: Car, Restrooms: Users, ATMs: Banknote };
const maneuverIcons = { start: Navigation, continue: Navigation, left: CornerUpLeft, right: CornerUpRight, uturn: RotateCcw, stop: MapPin, arrival: MapPin };

export function CivilianCategoryChips({ selected, onChange }: { selected: string | null; onChange: (value: string | null) => void }) {
  return <div className="flex flex-wrap gap-2 px-3 pb-2" role="group" aria-label="Facility categories">
    <button type="button" aria-label="All facility categories" aria-pressed={selected === null} className="civilian-category-chip flex min-h-11 shrink-0 items-center rounded-full px-3 text-xs font-semibold" onClick={() => onChange(null)}>All</button>
    {civilianCategories.map(name => {
      const Icon = categoryIcons[name];
      return <button type="button" key={name} aria-pressed={selected === name} className="civilian-category-chip flex min-h-11 shrink-0 items-center gap-2 whitespace-nowrap rounded-full px-3 text-left text-xs font-semibold" onClick={() => onChange(selected === name ? null : name)}><Icon size={16} className="shrink-0" aria-hidden="true" />{name}</button>;
    })}
  </div>;
}

export default function CivilianNavigationHud({ travelMode = "walk", hud, actions, onSearch, searchTrigger, onClear, onRetry }: {
  travelMode?: TravelMode; hud: Exclude<CivilianHud, { mode: "explore" }>; actions: ReactNode; onSearch: () => void; searchTrigger: Ref<HTMLButtonElement>;
  onClear: () => void; onRetry: () => void;
}) {
  if (hud.mode === "preview") return <section aria-label={travelMode === "vehicle" ? "Vehicle route preview" : "Walking route preview"} className="civilian-hud-preview civilian-glass-navbar rounded-2xl">
    <div className="civilian-hud-preview-header">
      <div className="civilian-hud-preview-copy min-w-0 flex-1">
        <p className="civilian-hud-preview-origin"><span>From </span>{hud.origin}</p>
        <h1 className="civilian-hud-preview-destination">{hud.destination}</h1>
      </div>
      <button type="button" ref={searchTrigger} id="civilian_search_trigger" className="civilian-map-action" aria-label="Change destination" onClick={onSearch}><Search size={20} aria-hidden="true" /></button>
      <button type="button" className="civilian-map-action civilian-clear-route" aria-label="Clear route" onClick={onClear}><X size={20} aria-hidden="true" /></button>
      {actions}
    </div>
  </section>;
  const Icon = maneuverIcons[hud.paused ? "start" : hud.maneuver?.kind ?? "start"];
  return <section aria-label={hud.paused ? "Guidance paused" : hud.arrived ? "Destination arrival" : travelMode === "vehicle" ? "Live vehicle guidance" : "Live walking guidance"} className={`civilian-maneuver-banner rounded-2xl ${hud.paused ? "civilian-guidance-paused" : ""}`}>
    <div className="civilian-maneuver-main">
      <div className="civilian-maneuver-distance">
        <Icon size={28} className="shrink-0" aria-hidden="true" />
        <p className={`${hud.paused || hud.arrived ? "text-sm" : "text-2xl"} font-extrabold tabular-nums`}>{hud.paused ? "Guidance paused" : hud.arrived ? "Arrived" : `${hud.distanceM} m`}</p>
      </div>
      <div className="civilian-maneuver-copy">
        <h1 className="min-w-0 flex-1 break-words text-base leading-snug">{hud.paused ?? hud.maneuver?.instruction ?? (hud.arrived ? `You have reached ${hud.destination}.` : "Confirming your position at the mapped entrance.")}</h1>
        {actions}
      </div>
    </div>
    {!hud.paused && hud.following && <p className="civilian-maneuver-following px-4 py-2 text-sm">Then: {hud.following}</p>}
    {hud.paused && <div className="civilian-maneuver-following flex flex-wrap items-center gap-x-4 px-4"><button type="button" className="civilian-hud-text-action" onClick={onRetry}>Retry guidance</button></div>}
  </section>;
}

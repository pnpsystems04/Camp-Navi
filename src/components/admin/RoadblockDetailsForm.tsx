import type { CampRoadblock } from "../../contracts/runtimeOperations";

const dateInput = (iso: string) => new Date(Date.parse(iso) + 8 * 3600_000).toISOString().slice(0, 16);

export default function RoadblockDetailsForm({ draft, saving, loading, onChange, onSave, onCancel, onRemove, onCloseFullStreet }: {
  draft: CampRoadblock; saving: boolean; loading: boolean; onChange: (draft: CampRoadblock) => void;
  onSave: () => void; onCancel: () => void; onRemove?: () => void; onCloseFullStreet?: () => void;
}) {
  return <form onSubmit={event => { event.preventDefault(); onSave(); }} className="space-y-3">
    <h3 className="font-bold">{draft.id.startsWith("draft-") ? "New roadblock" : "Edit roadblock"}</h3>
    <div className="roadblock-selected-path">
      <p><strong>Selected path</strong></p>
      <span>{draft.locationName}</span>
      {onCloseFullStreet && draft.path && <button type="button" className="network-button mt-1" disabled={saving || loading} onClick={onCloseFullStreet}>Expand to full street</button>}
    </div>
    <label>Reason<select value={draft.reason} disabled={saving} onChange={event => onChange({ ...draft, reason: event.target.value as CampRoadblock["reason"], title: `${event.target.value[0].toUpperCase()}${event.target.value.slice(1)} roadblock` })}>{["maintenance", "ceremony", "motorcade", "tactical"].map(reason => <option key={reason} value={reason}>{reason}</option>)}</select></label>
    <label>Expires (Asia/Manila)<input type="datetime-local" required value={dateInput(draft.expiresAt)} disabled={saving} onChange={event => {
      const time = Date.parse(`${event.target.value}+08:00`);
      if (Number.isFinite(time)) onChange({ ...draft, expiresAt: new Date(time).toISOString() });
    }} /></label>
    <label>Visitor notice<textarea maxLength={1000} value={draft.description} disabled={saving} onChange={event => onChange({ ...draft, description: event.target.value })} /></label>
    <label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={draft.isActive} disabled={saving} onChange={event => onChange({ ...draft, isActive: event.target.checked, startsAt: event.target.checked ? new Date().toISOString() : draft.startsAt })} />Active after saving</label>
    <p className="text-xs">This path segment will be closed to routing. Maximum duration: seven days.</p>
    <div className="flex flex-wrap gap-2"><button className="network-button roadblock-save" type="submit" disabled={saving || loading}>{saving ? "Saving…" : "Save roadblock"}</button><button type="button" className="network-button" disabled={saving} onClick={onCancel}>Cancel</button>{onRemove && <button type="button" className="network-button danger" disabled={saving || loading} onClick={onRemove}>Remove roadblock</button>}</div>
  </form>;
}

import { useEffect, useId, useRef } from "react";
import { FilePlus2, X } from "lucide-react";

export default function NetworkVersionNameDialog({ name, source, onName, onCreate, onClose }: {
  name: string; source: string; onName: (name: string) => void; onCreate: () => void; onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null), input = useRef<HTMLInputElement>(null), title = useId();
  useEffect(() => {
    const element = dialog.current;
    element?.showModal(); input.current?.focus(); input.current?.select();
    return () => element?.close();
  }, []);
  return <dialog ref={dialog} className="network-dialog" aria-labelledby={title} onCancel={event => { event.preventDefault(); onClose(); }}>
    <div className="network-dialog-head">
      <span className="network-dialog-icon" data-tone="teal" aria-hidden="true"><FilePlus2 size={18} /></span>
      <div className="network-dialog-title-group">
        <h3 id={title}>Name map version</h3>
        <p className="network-dialog-subtitle">{source}</p>
      </div>
      <button type="button" className="network-dialog-close" aria-label="Close dialog" onClick={onClose}><X size={16} /></button>
    </div>
    <form onSubmit={event => { event.preventDefault(); if (name.trim()) onCreate(); }}>
      <div className="network-dialog-body">
        <label className="network-dialog-field">New version name
          <input ref={input} value={name} required maxLength={120} onChange={event => onName(event.currentTarget.value)} />
        </label>
      </div>
      <div className="network-dialog-footer">
        <button type="button" className="network-button" onClick={onClose}>Cancel</button>
        <button type="submit" className="network-button primary" disabled={!name.trim()}>Create version</button>
      </div>
    </form>
  </dialog>;
}

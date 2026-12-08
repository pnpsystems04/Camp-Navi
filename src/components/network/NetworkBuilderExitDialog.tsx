import { useEffect, useId, useRef } from "react";
import { AlertTriangle, X } from "lucide-react";

export default function NetworkBuilderExitDialog({ unfinishedDrawing, onStay, onExit }: {
  unfinishedDrawing: boolean; onStay: () => void; onExit: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId(), descriptionId = useId();
  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    return () => { element?.close(); if (previous?.isConnected) previous.focus(); };
  }, []);
  return <dialog ref={dialog} className="network-dialog" aria-labelledby={titleId} aria-describedby={descriptionId}
    onCancel={event => { event.preventDefault(); onStay(); }}>
    <div className="network-dialog-head">
      <span className="network-dialog-icon" data-tone="amber" aria-hidden="true"><AlertTriangle size={18} /></span>
      <div className="network-dialog-title-group">
        <h3 id={titleId}>Exit the map editor?</h3>
        <p className="network-dialog-subtitle">Unsaved changes stay on this device only until saved to cloud.</p>
      </div>
      <button type="button" className="network-dialog-close" aria-label="Keep editing" onClick={onStay}><X size={16} /></button>
    </div>
    <div className="network-dialog-body">
      <p id={descriptionId}>Your changes have not been saved to the cloud. Keep editing to save your work, or return to Map management without saving.</p>
      {unfinishedDrawing && (
        <div className="network-dialog-callout" data-tone="amber" role="status">
          Your unfinished drawing will be cleared if you exit now.
        </div>
      )}
    </div>
    <div className="network-dialog-footer">
      <button type="button" className="network-button danger-outline" onClick={onExit}>Exit without saving</button>
      <button type="button" className="network-button primary" autoFocus onClick={onStay}>Keep editing</button>
    </div>
  </dialog>;
}

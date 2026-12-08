import { useEffect, useRef, type ReactNode, type Ref } from "react";
import { ArrowLeft, CircleHelp, Download, Ellipsis, Eye, Layers, Loader2, Save, Tags } from "lucide-react";
import type { NetworkView } from "../../features/network/types";
import NetworkViewPicker from "./NetworkViewPicker";

interface Props {
  name: string; view: NetworkView; drawing: boolean; canSave: boolean; saving: boolean;
  saveStatus?: string;
  saveStatusTone?: "saved" | "dirty" | "muted";
  travelModePicker?: ReactNode;
  showNames: boolean; showReference: boolean; referenceTrigger: Ref<HTMLElement>;
  onView: (view: NetworkView) => void; onNames: () => void; onReference: () => void;
  onPreview: () => void; onOpen: () => void; onSave: () => void; onHelp: () => void;
  onExitEditor?: () => void; exitDisabled?: boolean;
}

export default function NetworkBuilderHeader(props: Props) {
  const header = useRef<HTMLElement>(null);
  useEffect(() => {
    const close = (event: PointerEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent && event.key !== "Escape") return;
      for (const menu of header.current?.querySelectorAll<HTMLDetailsElement>("details[open]") ?? []) {
        if (event instanceof KeyboardEvent || !menu.contains(event.target as Node)) {
          menu.open = false;
          if (event instanceof KeyboardEvent) {
            event.preventDefault(); event.stopPropagation();
            menu.querySelector("summary")?.focus();
          }
        }
      }
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => { document.removeEventListener("pointerdown", close); document.removeEventListener("keydown", close); };
  }, []);
  const command = (action: () => void) => () => {
    header.current?.querySelectorAll<HTMLDetailsElement>("details[open]").forEach(menu => { menu.open = false; });
    action();
  };
  return <header ref={header} className="network-header">
    <div className="network-header-left">
      {props.onExitEditor && <>
        <button className="network-button network-header-exit-icon" type="button" disabled={props.exitDisabled} aria-label="Exit editor" title="Exit editor" onClick={props.onExitEditor}><ArrowLeft size={16} aria-hidden="true" /></button>
        <span className="network-header-divider" aria-hidden="true" />
      </>}
      <div className="network-header-identity">
        <h2 title={props.name}><b className="network-map-title">Map Builder</b><span className="network-header-version-name"> · {props.name}</span></h2>
        {props.saveStatus && <p className="network-header-save-status" data-status={props.saveStatusTone ?? "muted"}>{props.saveStatus}</p>}
      </div>
    </div>
    {props.travelModePicker ? (
      <div className="network-header-layer">
        <span className="network-header-layer-label">Edit layer</span>
        {props.travelModePicker}
      </div>
    ) : (
      <div className="network-header-wide-view"><NetworkViewPicker view={props.view} disabled={props.drawing} onChange={props.onView} /></div>
    )}
    <details className="network-header-menu network-header-small-view">
      <summary className="network-button" aria-label="Map view options"><Layers size={16} aria-hidden="true" /><span>View</span></summary>
      <div className="network-header-popover"><NetworkViewPicker view={props.view} mapLabel="2D" disabled={props.drawing} onChange={props.onView} /></div>
    </details>
    <div className="network-header-actions">
      <div className="network-header-quick-actions">
        <button className="network-button network-label-toggle" type="button" aria-pressed={props.showNames} title="Toggle facility names on map" onClick={props.onNames}><Tags size={15} aria-hidden="true" />Names</button>
        <button className="network-button" type="button" title="Open draft visitor view" onClick={props.onPreview}><Eye size={15} aria-hidden="true" />Preview</button>
        <button className="network-button" type="button" disabled={!props.canSave} title="Open map management and versions" onClick={props.onOpen}><Download size={15} aria-hidden="true" />Versions</button>
      </div>
      <details className="network-header-menu">
        <summary ref={props.referenceTrigger} className="network-button" aria-label="More builder actions" title="More builder actions"><Ellipsis size={17} aria-hidden="true" /><span className="network-header-more-label">More</span></summary>
        <div className="network-header-popover" role="group" aria-label="Builder actions">
          <button className="network-button network-label-toggle" type="button" aria-pressed={props.showNames} onClick={props.onNames}><Tags size={16} aria-hidden="true" />Facility names</button>
          <button className="network-button network-label-toggle" type="button" aria-pressed={props.showReference} onClick={command(props.onReference)}>Google Maps reference</button>
          <button className="network-button" type="button" onClick={command(props.onPreview)}><Eye size={16} />Visitor view</button>
          <button className="network-button" type="button" disabled={!props.canSave} onClick={command(props.onOpen)}><Download size={16} />Map management</button>
          <button className="network-button" type="button" onClick={command(props.onHelp)}><CircleHelp size={16} />Builder help</button>
          {props.onExitEditor && <button className="network-button" type="button" disabled={props.exitDisabled} onClick={command(props.onExitEditor)}><ArrowLeft size={16} aria-hidden="true" />Exit editor</button>}
        </div>
      </details>
      <button className="network-button primary network-header-save" type="button" disabled={!props.canSave} onClick={props.onSave} aria-label="Save network">{props.saving ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <Save size={15} aria-hidden="true" />}<span>Save</span></button>
    </div>
  </header>;
}

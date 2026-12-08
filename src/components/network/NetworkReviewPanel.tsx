import { useEffect, useMemo, useRef, useState } from "react";
import { Map as MapIcon, X } from "lucide-react";
import type { Coordinate, NavigationNetwork } from "../../features/network/types";
import { CAMPUS_CONNECTION_GAPS, CAMPUS_COUNTS, CAMPUS_DESCRIPTION, hasCrameCampusNetwork } from "../../features/network/crameCampusNetwork";
import { reachableNodes } from "../../features/network/graph";

export default function NetworkReviewPanel({ network, onLoad, onInspect }: {
  network: NavigationNetwork; onLoad: () => void; onInspect?: (point: Coordinate) => void;
}) {
  const [showPreview, setShowPreview] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (showPreview) dialog.current?.showModal(); else dialog.current?.close(); }, [showPreview]);
  const loaded = hasCrameCampusNetwork(network);
  const reached = useMemo(() => reachableNodes(network), [network]);
  const connected = network.places.filter((place) => place.point && place.access === "public" && network.entrances.some((entrance) => entrance.placeId === place.id && entrance.approved && reached.has(entrance.nodeId))).length;
  return <section className="network-section network-starter" aria-label="Starter network and field review">
    <h3>{loaded ? "Campus paths and facilities" : "Connect the full campus"}</h3>
    <p className="network-muted">{loaded ? `${network.edges.length} mapped path segments. ${connected} ${network.review?.status === "proposed" ? "catalogue destinations" : "public destinations"} currently have a path from Gate 2${network.review?.status === "proposed" ? " for draft tests" : ""}. Verify physical entrances and pedestrian permission before publication.` : CAMPUS_DESCRIPTION}</p>
    {!loaded && <button type="button" className="network-button" onClick={() => setShowPreview(true)}>Preview full campus network</button>}
    <dialog ref={dialog} className="network-dialog network-starter-dialog" onCancel={() => setShowPreview(false)} aria-labelledby="starter-preview-title">
      <div className="network-dialog-head">
        <span className="network-dialog-icon" data-tone="teal" aria-hidden="true"><MapIcon size={18} /></span>
        <div className="network-dialog-title-group">
          <h3 id="starter-preview-title">Expand to the full campus draft?</h3>
          <p className="network-dialog-subtitle">Import proposed Camp Crame starter geometry into your current draft.</p>
        </div>
        <button type="button" className="network-dialog-close" aria-label="Close dialog" onClick={() => setShowPreview(false)}><X size={16} /></button>
      </div>
      <div className="network-dialog-body">
        <p>{CAMPUS_DESCRIPTION}</p>
        <ul className="network-dialog-facts">
          <li>Connects {CAMPUS_COUNTS.connectedReferences} facility and office references to Gate 2 for draft route testing. Shared map coordinates do not certify a shared physical entrance. Some source roads are marked private.</li>
          <li>{CAMPUS_COUNTS.perimeterReferences} perimeter references stay outside this boundary. The oval inner loop and EDSA footbridge fragment stay closed until a physical campus connection is verified.</li>
          <li>Your existing work stays in the draft. Undo removes this import. Nothing is saved or made available to visitors automatically.</li>
        </ul>
      </div>
      <div className="network-dialog-footer"><button type="button" className="network-button" onClick={() => setShowPreview(false)}>Cancel</button><button type="button" className="network-button primary" onClick={() => { onLoad(); setShowPreview(false); }}>Add campus paths to draft</button></div>
    </dialog>
    {loaded && <details><summary>Coverage and connection gaps</summary><p className="network-muted">Original source snapshot: {CAMPUS_COUNTS.connectedReferences} of {CAMPUS_COUNTS.references} catalogue names have proposed path access at {CAMPUS_COUNTS.groupedLocations} grouped listing locations. This is not a count of verified buildings or doors. The three perimeter references remain searchable in the facility list. Current connectivity is counted above.</p>{CAMPUS_CONNECTION_GAPS.map((gap) => <div key={gap.name}><strong>{gap.name}</strong><p className="network-muted">{gap.note}</p>{onInspect && <button type="button" className="network-button" onClick={() => onInspect(gap.point)}>Inspect {gap.name}</button>}</div>)}</details>}
    <p role="status" className={network.review?.status !== "verified" ? "network-review-warning" : "network-muted"}>{network.review?.status === "verified" ? `Field review recorded ${network.review.reviewedAt?.slice(0, 10)}` : "Proposed draft · not available to visitors"}</p>
    {network.review?.note && <p className="network-muted">{network.review.note}</p>}
  </section>;
}

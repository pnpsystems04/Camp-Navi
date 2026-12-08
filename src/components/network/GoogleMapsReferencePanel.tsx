import { useEffect, useRef } from "react";
import { ExternalLink, X } from "lucide-react";
import { CAMP_GOOGLE_SATELLITE_EMBED, CAMP_GOOGLE_SATELLITE_REFERENCE } from "../../features/network/reference";

/** Independent, read-only reference. No network geometry or device GPS is sent. */
export default function GoogleMapsReferencePanel({ onClose }: { onClose: () => void }) {
  const closeButton = useRef<HTMLButtonElement>(null);
  useEffect(() => { closeButton.current?.focus(); }, []);

  return <aside className="network-google-reference" aria-label="Google satellite reference" onKeyDown={(event) => {
    if (event.key === "Escape") { event.preventDefault(); onClose(); }
  }}>
    <header className="network-google-reference-header">
      <div><h3>Google satellite reference</h3><p>Pan and zoom to identify buildings. Draw on the Camp Navi map.</p></div>
      <button ref={closeButton} className="network-icon" type="button" aria-label="Close Google reference" onClick={onClose}><X size={20} aria-hidden="true" /></button>
    </header>
    <iframe src={CAMP_GOOGLE_SATELLITE_EMBED} title="Google Maps satellite reference for Camp Crame" referrerPolicy="strict-origin-when-cross-origin" allowFullScreen />
    <footer><span>Independent reference view</span><a className="network-button" href={CAMP_GOOGLE_SATELLITE_REFERENCE} target="_blank" rel="noopener noreferrer"><ExternalLink size={15} aria-hidden="true" />Open full map</a></footer>
  </aside>;
}

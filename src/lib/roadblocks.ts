import type { CampRoadblock } from "../contracts/runtimeOperations";
import { parseRoadblockInput, type RoadblockInput } from "../contracts/roadblocks";
import { parseRoadblockPayload } from "../features/navigation/civilianOperations";

export function notifyRoadblocksChanged() {
  window.dispatchEvent(new Event("campnavi:roadblocks-changed"));
  if (typeof BroadcastChannel !== "undefined") {
    const channel = new BroadcastChannel("campnavi-roadblocks"); channel.postMessage("changed"); channel.close();
  }
}

export async function saveRoadblockDraft(
  fetchAsAdmin: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>,
  input: RoadblockInput, existing?: Pick<CampRoadblock, "id" | "revision">,
): Promise<CampRoadblock> {
  const body = parseRoadblockInput(input);
  const response = await fetchAsAdmin(existing ? `/api/admin/roadblocks/${encodeURIComponent(existing.id)}` : "/api/admin/roadblocks", {
    method: existing ? "PUT" : "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...body, ...(existing ? { revision: existing.revision } : {}) }),
  });
  if (response.status === 409) throw new Error("This roadblock changed in another window. Reload before saving again.");
  if (response.status === 503) throw new Error("Saved roadblocks are unavailable. Ask the administrator to check the database migration and connection.");
  if (!response.ok) throw new Error("Unable to confirm the save. Reload roadblocks before retrying.");
  const data = await response.json();
  const saved = parseRoadblockPayload({ roadblocks: [data?.roadblock] })[0];
  if (!saved || !saved.revision || (existing && (saved.id !== existing.id || saved.revision <= (existing.revision ?? 0)))
    || JSON.stringify(parseRoadblockInput(saved)) !== JSON.stringify(body)) throw new Error("The server did not confirm the roadblock details. Reload before retrying.");
  return saved;
}

/** Confirm each save separately so a failed batch can retain only unsaved changes. */
export async function saveRoadblockDrafts(
  fetchAsAdmin: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>,
  drafts: CampRoadblock[], onSaved: (draft: CampRoadblock, saved: CampRoadblock) => void,
): Promise<void> {
  const inputs = drafts.map(draft => {
    if (!draft.path) throw new Error("Select a mapped path before saving this roadblock.");
    return parseRoadblockInput(draft);
  });
  for (let index = 0; index < drafts.length; index++) {
    const draft = drafts[index];
    const saved = await saveRoadblockDraft(fetchAsAdmin, inputs[index], draft.id.startsWith("draft-") ? undefined : draft);
    onSaved(draft, saved);
  }
}

export async function saveTacticalRoadblock(
  fetchAsAdmin: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>,
  id: string,
  active: boolean,
): Promise<CampRoadblock[]> {
  const response = await fetchAsAdmin(`/api/admin/roadblocks/${encodeURIComponent(id)}/toggle`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ active }),
  });
  if (!response.ok) throw new Error("Unable to save roadblock status. Try again.");
  const data = await response.json();
  if (!Array.isArray(data?.roadblocks) || !data.roadblocks.some((item: CampRoadblock) => item.id === id && item.isActive === active)) {
    throw new Error("The server did not confirm the roadblock change. Refresh and try again.");
  }
  return data.roadblocks;
}

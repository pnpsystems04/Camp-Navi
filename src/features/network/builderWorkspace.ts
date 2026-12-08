import { withCampusTravelModes } from "./campusTravelModes";
import { parseNetwork } from "./graph";
import type { BuilderSaveState } from "./establishedMap";
import type { NavigationNetwork } from "./types";

type MapVersion = NonNullable<BuilderSaveState["mapVersion"]>;
const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);

/** JSONB may reorder object keys. Array order still belongs to the authored graph. */
export function networkContentIdentity(network: NavigationNetwork): string {
  function ordered(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(ordered);
    if (!record(value)) return value;
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, ordered(value[key])]));
  }
  return JSON.stringify(ordered(network));
}

export function normalizeBuilderNetwork(network: NavigationNetwork): NavigationNetwork {
  return withCampusTravelModes(parseNetwork(network));
}

/** Compatibility upgrades establish the editing baseline but do not imply a cloud save. */
export function builderWorkspaceBaseline(source: NavigationNetwork, saved: Pick<BuilderSaveState, "cloud" | "mapVersion" | "versionName"> = { cloud: false }): { network: NavigationNetwork; saveState: BuilderSaveState } {
  const network = normalizeBuilderNetwork(source), identity = networkContentIdentity(network);
  const cloudIdentity = saved.cloud ? networkContentIdentity(source) : undefined;
  return { network, saveState: { identity, cloud: Boolean(saved.cloud && cloudIdentity === identity),
    ...(cloudIdentity ? { cloudIdentity } : {}),
    ...(saved.mapVersion ? { mapVersion: { ...saved.mapVersion } } : {}),
    versionName: saved.versionName ?? saved.mapVersion?.name ?? "Current map" } };
}

/** Accept previous JSON.stringify baselines without treating key order as an edit. */
export function builderBaselineIdentity(identity: string): string {
  return identity ? networkContentIdentity(normalizeBuilderNetwork(parseNetwork(JSON.parse(identity)))) : "";
}

export interface DeviceBuilderDraft {
  schema: 2;
  ownerId: string;
  updatedAt: string | null;
  network: NavigationNetwork;
  saveState: BuilderSaveState;
  legacy?: boolean;
}

function readMapVersion(value: unknown): MapVersion | undefined {
  if (value === undefined) return;
  if (!record(value) || typeof value.id !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value.id)
    || typeof value.name !== "string" || !value.name.trim() || value.name.length > 120
    || typeof value.revision !== "number" || !Number.isSafeInteger(value.revision) || value.revision < 1
    || typeof value.savedAt !== "string" || !Number.isFinite(Date.parse(value.savedAt))) throw new Error("The device draft has invalid map version details.");
  return { id: value.id, name: value.name, revision: value.revision, savedAt: value.savedAt };
}

function readSaveState(value: unknown, network: NavigationNetwork): BuilderSaveState {
  if (!record(value) || typeof value.identity !== "string" || typeof value.cloud !== "boolean"
    || (value.cloudIdentity !== undefined && typeof value.cloudIdentity !== "string")
    || (value.versionName !== undefined && (typeof value.versionName !== "string" || value.versionName.length > 120))) throw new Error("The device draft has invalid save details.");
  const identity = builderBaselineIdentity(value.identity);
  const cloudIdentity = typeof value.cloudIdentity === "string" && value.cloudIdentity
    ? networkContentIdentity(parseNetwork(JSON.parse(value.cloudIdentity))) : value.cloud && identity ? identity : undefined;
  const mapVersion = readMapVersion(value.mapVersion);
  return { identity, cloud: Boolean(value.cloud && cloudIdentity === networkContentIdentity(network)),
    ...(cloudIdentity ? { cloudIdentity } : {}), ...(mapVersion ? { mapVersion } : {}),
    versionName: typeof value.versionName === "string" ? value.versionName : mapVersion?.name ?? "Current map" };
}

/** The caller reads only the owner-scoped storage key; envelopes also verify ownership. */
export function parseDeviceDraft(value: unknown, ownerId: string): DeviceBuilderDraft {
  if (!ownerId) throw new Error("Sign in before recovering a device draft.");
  if (record(value) && value.version === 1) {
    const baseline = builderWorkspaceBaseline(parseNetwork(value));
    return { schema: 2, ownerId, updatedAt: null, network: baseline.network,
      saveState: { ...baseline.saveState, versionName: "Recovered map" }, legacy: true };
  }
  if (!record(value) || value.schema !== 2 || value.ownerId !== ownerId || typeof value.updatedAt !== "string"
    || !Number.isFinite(Date.parse(value.updatedAt))) throw new Error("This device draft does not belong to the current administrator or is invalid.");
  const network = normalizeBuilderNetwork(parseNetwork(value.network));
  return { schema: 2, ownerId, updatedAt: value.updatedAt, network, saveState: readSaveState(value.saveState, network) };
}

/** Autosaving recovery preserves the cloud revision and the original unsaved baseline. */
export function createDeviceDraft(network: NavigationNetwork, saveState: BuilderSaveState, ownerId: string, now = new Date()): DeviceBuilderDraft {
  return parseDeviceDraft({ schema: 2, ownerId, updatedAt: now.toISOString(), network, saveState }, ownerId);
}

/** Offer recovery explicitly. A timestamp never silently replaces another map version. */
export function hasRecoverableDeviceDraft(device: DeviceBuilderDraft, network: NavigationNetwork, saveState: BuilderSaveState): boolean {
  if (networkContentIdentity(device.network) !== networkContentIdentity(normalizeBuilderNetwork(network))) return true;
  // Legacy files have no version identity. Equal geometry needs no duplicate recovery offer.
  if (device.legacy) return false;
  return (device.saveState.versionName ?? device.saveState.mapVersion?.name ?? "Current map").trim()
      !== (saveState.versionName ?? saveState.mapVersion?.name ?? "Current map").trim()
    || device.saveState.mapVersion?.id !== saveState.mapVersion?.id
    || device.saveState.mapVersion?.revision !== saveState.mapVersion?.revision;
}

import type { NavigationMapVersion } from "../../lib/navigationNetwork";

/** A version must be explicitly opened this visit and server-listed with editing access. */
export function canEditBuilderVersion(userId: string | null, currentId: string | undefined, versions: readonly NavigationMapVersion[], openedVersionId: string | undefined): boolean {
  if (!userId || !currentId || openedVersionId !== currentId) return false;
  const version = versions.find(item => item.id === currentId);
  return Boolean(version && !version.archivedAt && (version.access === "editor" || (version.access === "owner" && version.owner?.id === userId)));
}

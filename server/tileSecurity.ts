/**
 * Geographic bounding and coordinate calculation for proxied basemap tiles.
 * Restricts tile fetches to PNP Camp Crame and immediate surroundings to prevent SSRF and DoS abuse.
 */

export function lonToTileX(lon: number, zoom: number): number {
  return Math.floor(((lon + 180) / 360) * (1 << zoom));
}

export function latToTileY(lat: number, zoom: number): number {
  const rad = (lat * Math.PI) / 180;
  return Math.floor(
    ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * (1 << zoom),
  );
}

export function isTileInCampBounds(z: number, x: number, y: number): boolean {
  if (![z, x, y].every(Number.isSafeInteger)) return false;
  if (z < 12 || z > 20) return false;
  // Bounding box for Camp Crame and immediate vicinity with buffer margin
  const minX = lonToTileX(121.0400, z) - 1;
  const maxX = lonToTileX(121.0650, z) + 1;
  const minY = latToTileY(14.6200, z) - 1;
  const maxY = latToTileY(14.5950, z) + 1;
  return x >= minX && x <= maxX && y >= minY && y <= maxY;
}

export function parseTileCoordinates(z: string, x: string, y: string): { z: number; x: number; y: number } | null {
  if (![z, x, y].every(value => /^(0|[1-9]\d*)$/.test(value) && value.length <= 7)) return null;
  const coordinates = { z: Number(z), x: Number(x), y: Number(y) };
  if (coordinates.z > 20 || coordinates.x >= 2 ** coordinates.z || coordinates.y >= 2 ** coordinates.z) return null;
  return coordinates;
}

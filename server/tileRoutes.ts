import type { Express } from "express";
import { isTileInCampBounds, parseTileCoordinates } from "./tileSecurity";

export function registerTileRoutes(app: Express, fetchUpstream: typeof fetch = fetch): void {
  interface CachedTile {
    buffer: Buffer;
    contentType: string;
    cachedAt: number;
  }

  const tileCache = new Map<string, CachedTile>();
  const MAX_CACHED_TILES = 1000;
  const TILE_CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

  app.get("/tiles/:z/:x/:y.png", async (request, response) => {
    const coordinates = parseTileCoordinates(request.params.z, request.params.x, request.params.y);
    if (!coordinates) return response.status(400).end();
    const { z, x, y } = coordinates;

    if (!isTileInCampBounds(z, x, y)) {
      return response.status(404).end();
    }

    const cacheKey = `${z}/${x}/${y}`;
    const now = Date.now();
    const cached = tileCache.get(cacheKey);

    if (cached && (now - cached.cachedAt) < TILE_CACHE_TTL_MS) {
      response.setHeader("Content-Type", cached.contentType);
      response.setHeader("Cache-Control", "public, max-age=604800, stale-while-revalidate=86400");
      return response.send(cached.buffer);
    }

    try {
      const upstream = await fetchUpstream(`https://tile.openstreetmap.org/${z}/${x}/${y}.png`, {
        headers: {
          "User-Agent": "CampNaviPNP/1.0 (Philippine National Police - Camp Crame; contact: admin@campnavi.pnp.gov.ph)",
        },
        signal: AbortSignal.timeout(5000),
      });

      let buffer: Buffer;
      let contentType = "image/png";

      if (!upstream.ok) {
        const fallback = await fetchUpstream(
          `https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/${z}/${y}/${x}`,
          { signal: AbortSignal.timeout(5000) },
        );
        if (!fallback.ok) return response.status(fallback.status).end();
        buffer = Buffer.from(await fallback.arrayBuffer());
        contentType = "image/jpeg";
      } else {
        buffer = Buffer.from(await upstream.arrayBuffer());
      }

      // Evict oldest entry if cache capacity is reached
      if (tileCache.size >= MAX_CACHED_TILES) {
        const oldestKey = tileCache.keys().next().value;
        if (oldestKey) tileCache.delete(oldestKey);
      }

      tileCache.set(cacheKey, { buffer, contentType, cachedAt: now });

      response.setHeader("Content-Type", contentType);
      response.setHeader("Cache-Control", "public, max-age=604800, stale-while-revalidate=86400");
      return response.send(buffer);
    } catch {
      return response.status(502).end();
    }
  });

  app.get(["/tiles/satellite/:z/:x/:y.jpg", "/tiles/satellite/:z/:x/:y.png", "/tiles/satellite/:z/:x/:y"], async (request, response) => {
    const coordinates = parseTileCoordinates(request.params.z, request.params.x, request.params.y);
    if (!coordinates) return response.status(400).end();
    const { z, x, y } = coordinates;

    if (!isTileInCampBounds(z, x, y)) {
      return response.status(404).end();
    }

    const cacheKey = `sat/${z}/${x}/${y}`;
    const now = Date.now();
    const cached = tileCache.get(cacheKey);

    if (cached && (now - cached.cachedAt) < TILE_CACHE_TTL_MS) {
      response.setHeader("Content-Type", cached.contentType);
      response.setHeader("Cache-Control", "public, max-age=604800, stale-while-revalidate=86400");
      return response.send(cached.buffer);
    }

    try {
      const upstream = await fetchUpstream(
        `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`,
        {
          headers: {
            "User-Agent": "CampNaviPNP/1.0 (Philippine National Police - Camp Crame; contact: admin@campnavi.pnp.gov.ph)",
          },
          signal: AbortSignal.timeout(5000),
        },
      );

      if (!upstream.ok) {
        return response.status(upstream.status).end();
      }

      const buffer = Buffer.from(await upstream.arrayBuffer());
      const contentType = "image/jpeg";

      if (tileCache.size >= MAX_CACHED_TILES) {
        const oldestKey = tileCache.keys().next().value;
        if (oldestKey) tileCache.delete(oldestKey);
      }

      tileCache.set(cacheKey, { buffer, contentType, cachedAt: now });

      response.setHeader("Content-Type", contentType);
      response.setHeader("Cache-Control", "public, max-age=604800, stale-while-revalidate=86400");
      return response.send(buffer);
    } catch {
      return response.status(502).end();
    }
  });

}

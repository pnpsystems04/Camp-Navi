# Camp Crame path source fixture

`camp-crame-paths-2026-10-21.json` retains the 146 OpenStreetMap highway ways with at least one point inside the application's configured Camp Crame boundary, from the map API response fetched on 21 October 2026. Entries retain source way/node IDs, coordinates, and tags. Ways outside the perimeter were removed; no coordinates were moved or traced from a third-party basemap.

Source: <https://www.openstreetmap.org/api/0.6/map?bbox=121.0501,14.6045,121.0567,14.6108>.

© [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). Source data and derived road geometry are available under the [Open Database License (ODbL)](https://opendatacommons.org/licenses/odbl/1-0/). The application's existing facility-name catalogue is a separate input; it is not submitted to OpenStreetMap.

Rebuild the proposed snapshot with:

```sh
node --import tsx scripts/generate-crame-campus-network.ts
```

The generator retains the existing six-destination seed and its stable IDs, imports eligible source segments inside the configured perimeter, and attaches interior facility references to candidate path points. It excludes `foot=no`, `access=no`, and highway areas. Pedestrian direction follows `oneway:foot` when present; vehicle one-way tags alone do not define pedestrian direction. Different OSM nodes are not joined merely because their coordinates coincide. The disconnected oval loop and clipped footbridge remain closed for routing.

The result is a proposal for review. Road centerlines do not certify sidewalks, crossings, public access, restricted-area clearance, or physical doorways. A reference-to-path offset is recorded in the generated coverage data rather than drawing a straight route through a building. The three references outside the current boundary stay in the reference catalogue.

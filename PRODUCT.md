# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users and purpose

Camp-Navi helps authorized civilian visitors find approved public facilities at Camp Crame, reach the correct entrance over a permitted outdoor walking route, and complete the existing visit process. Administrators maintain the geographic network and use authorized visitor-monitoring tools.

The intended journey is check-in, destination selection, travel-mode selection, guidance, arrival, return through the approved civilian gate, and confirmed checkout. Visitor screens and administrator records must agree about the visit status.

## Scope and authority

- Gate 2 is the configured civilian starting and return point. Its location and operational permission require authorized field confirmation.
- Public destinations, entrances, pedestrian paths, crossings, access settings, and restrictions require approved content.
- The system supports outdoor walking and vehicle guidance on permitted authored roads. Visitors choose Walk or Vehicle in Directions before route calculation. Indoor floors, detailed imagery acquisition, and additional public gates require separate approved scope.
- [PROJECT_DELIVERY_PLAN.md](docs/PROJECT_DELIVERY_PLAN.md) is the active roadmap. [DESIGN.md](DESIGN.md) records visual and interaction rules.
- Technical records preserve evidence and source limitations; they do not create a competing task order.

## Current application

The administrator dashboard uses the MapLibre network builder. The administrator visitor map, visitor preview, public campus map, and signed-in civilian screen share its network presentation.

The builder supports places, entrances, junctions, paths, footprints, access and closure settings, undo/redo, reference labels, a Google Maps reference panel, route tests, review, backups, cloud drafts, and explicit visitor availability. Working state survives administrator screen changes.

Development visitor previews can use the working network. Production civilians receive its published public version. A missing or failed published-network read shows an availability message.

Visitor navigation provides facility search, category filtering, ordered stops, GPS-based current-location route planning, route instructions, progress, phone-direction alignment, and return routing. Civilians cannot choose a starting point on the map. Exit Now routes from current GPS to the configured approved civilian exit (Gate 2); it does not end the visit or stop location updates. Navigation does not expose visitor checkout. A fresh approximate GPS reading can plan an estimated route from a nearby mapped path without qualifying for live progress or arrival. Denied, missing, stale or ambiguous GPS requires permission/retry or a better observation. Gate 2 is the civilian entrance and return destination, not a selectable default origin. Live routes use the server policy; draft route tests can use the local solver.

The campus proposal contains 519 nodes, 560 segments, and 168 proposed facility-access associations at 95 grouped listing locations. These are source-derived proposal counts. They do not establish verified buildings, doors, pedestrian permission, or complete campus coverage. Thirteen segments in two unresolved features remain closed.

## Visitor lifecycle and administration

Registration, identity/session ownership, QR access, location telemetry, safety notices, protected profile access, checkout, and retention remain part of the visitor-management system.

The administrator monitoring map emphasizes civilian GPS dots, with distinct recent, older and undated positions. Selecting a dot opens that visitor's details. Facility context starts enabled, uses small names without facility dots or label cards, and can be hidden with Facilities. Names sit above saved outlines, or above mapped points when outlines are absent, and hide when they conflict with labels, GPS targets, known outlines or map controls. Tilted volumes receive extra clearance. Raster tiles contain background building shapes that cannot participate in these collision checks; reviewed outlines remain necessary for precise placement. Map-authoring paths are hidden. Reported positions remain estimates. Administrators can place, drag, edit and clear temporary roadblock circles with a radius and Philippine-time expiry. Draft placement has no operational effect until the server confirms Save. Database-backed roadblocks require the saved-roadblocks migration; no shared deployment is implied. Active closures warn and pause intersecting civilian guidance rather than promising automatic detours.

Administrator Analytics & Activity Stream is one module with selected-date totals, a current live overview, visitor records, and the event log. Loaded visits and session activity appear in a paginated visitor list. Visit/session IDs establish identity links. The activity modal scopes retained events to the selected session. Protected profile media requires its separate audited action.

Analytics & Activity Stream owns Export current snapshot: all session records and activity events currently loaded in the dashboard, across dates. Session rows describe last activity or session creation, not invented check-ins. Reports and filenames use Philippine time (Asia/Manila). The snapshot is not the filtered visitor list or a complete visit history. Sidebar export shortcuts are removed.

The combined module's event log includes retained and live authorized events, deduplicates IDs, and uses Philippine calendar days and timestamps. Historical events do not acquire invented live positions. Export filtered activity includes loaded events matching the selected date, search and category. Administrators can load older records before exporting more.

Live-operation source errors must not produce fabricated success. Arrival at an office, return routing, ending directions, and completing checkout have different meanings.

## Public data and safety

- Public maps exclude restricted and personnel-only geometry and private authoring metadata.
- Display filtering supplements server/database access controls; it does not replace them.
- Unreviewed source proposals stay out of operational publication. Review evidence, the exact cloud save, validation, and current route tests are separate requirements.
- Stale, inaccurate, simulated, or fallback positions cannot establish physical arrival. Raw location and accepted path matches remain distinct.
- Temporary-roadblock advisories and database-backed closure saving are implemented locally. The saved-roadblocks migration still requires authorized deployment; server-enforced automatic detours remain delivery work.
- SOS opens help and lets visitors with an active visit notify gate officers and up to three lobby accounts near the latest recent visitor location. Gate and lobby staff acknowledge their own notifications in the dashboard. Exit Now starts guarded navigation to Gate 2. Navigation controls never complete visitor checkout or end the live session.
- Stored visitor data follows approved retention periods. Checkout is not a promise that every historical record or media object is immediately erased.
- Facility access, hours, aliases, and entrance descriptions require approved content.

## Mobile experience

The civilian screen uses translucent frosted-glass surfaces with plain route summaries rather than compartment grids. Search and primary actions use 44px targets; the lower-right map controls use the requested compact 36px targets. Search, Directions, More and SOS help share one expanded-panel state. One view button switches between street mapping (2D) and satellite imagery labeled 3D, according to the existing naming decision. These labels do not promise photorealistic models.

GPS, zoom, view, and phone-direction controls occupy the right-side stack. Compass following begins after a tap, requests permission when needed, stops after manual rotation, and restores north-up on a second tap. Heading changes do not establish location.

Facility names have no background boxes. Zoom, proximity, and selection control label density. The selected destination remains identifiable. The dashed campus outline is hidden for civilians and retained for administrators.

## Evidence and release limits

Development builds provide an isolated [GPS Field Simulator](docs/GPS_SIMULATOR_ACCEPTANCE_2026-10-29.md) at `/dev/gps-simulator`. It combines the real civilian guidance screen with synthetic test paths, simulated observations, bounded replay and a local admin preview. Simulation provenance stays explicit. It uses a separate admin authorization check without mounting live visitor telemetry, and does not create hosted visitor/session/alert/checkout records. Synthetic arrival is a test result; operational arrival still requires usable device observations. Production builds exclude this screen and its entry link.

Software, source data, hosted deployment, and field acceptance have separate evidence. The latest retained network audit is [the 22 October record](docs/CAMP_CRAME_INTERRUPTED_WORK_AUDIT_2026-10-22.md). It records local PostGIS checks and still-open hosted policy and physical-review requirements.

Known correctness work, the initial release inventory, current verification, and pilot criteria belong in the delivery plan. Historical claims and test counts must not be presented as new measurements.


## Staff access and visitor admission

Admins manage staff accounts, maintain maps, and use GPS Simulator. Map ownership and collaboration govern edits. Gate and lobby officers use Visitor Map, Analytics & Activity Stream, and a simulator-only Map Builder page. Their simulator uses the published visitor map. Officers can change only their own roadblocks. Admins can manage all roadblocks. Roadblocks identify their creator and last editor.

Admins assign stable authored facility IDs to lobby officers. Incoming visitors in Analytics & Activity Stream lists names and purposes for the officer's assigned facilities. Selecting a name or an authorized GPS marker opens the audited profile with private, expiring ID and face-photo links. Gate officers can inspect activated visitor profiles from the campus map. Admins have oversight across facilities.

Civilian registration follows consent, visit details, camera-only ID front/back and face capture, then review. Local OCR suggests text for review; face landmarks guide head turns and a blink. Neither is proof of ID authenticity, guaranteed liveness, or automatic identity matching. Unsupported cameras/models require retry or staff assistance rather than an upload or motion-only bypass.

Successful activation atomically consumes the QR reservation, creates the GPS session, links the visit, and records one durable arrival notification. Assigned lobby officers receive an unread count with realtime refresh and reconnect/polling recovery. A reviewed, published visitor network is required for real admission; development preview never creates a live visit.

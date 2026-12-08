---
name: Camp-Navi campus map
description: Mobile visitor guidance and administrator network authoring.
colors:
  route: "#0ea5e9"
  route-dark: "#22d3ee"
  route-satellite: "#2563eb"
  route-casing: "#082f6b"
  path-satellite: "#e2e8f0"
  path-casing: "#0f172a"
  route-roadblock: "#e11d48"
  facility: "#4f46e5"
  entrance: "#059669"
  gate: "#047857"
  selection: "#b45309"
  selection-dark: "#fbbf24"
  focus: "#f59e0b"
  surface: "#ffffff"
  surface-dark: "#121214"
spacing:
  icon-target: "44px"
  map-control-target: "36px"
  control-gap: "6px"
---

# Camp-Navi design rules

## Purpose and current surface

Help a visitor identify an approved office, understand the next walking action, recognize the correct entrance, and finish the visit. Give administrators a clear map workspace and trustworthy records.

The current geographic renderer is MapLibre GL. Current product scope is in [PRODUCT.md](PRODUCT.md), and delivery priorities are in [the delivery plan](docs/PROJECT_DELIVERY_PLAN.md).

## Civilian map

- Keep the map visible around a compact search row.
- Use the established translucent frosted-glass surfaces, blur, borders, and light/dark themes.
- Use translucent blurred glass on search, menus and the directions sheet, with a faint decorative edge and a soft offset shadow. Keep route estimates as plain text within the glass surface. Do not use Bento compartments, metric tiles, solid metric strips or repeated card outlines. Keep decorative surface edges separate from necessary control boundaries and focus indicators: functional indicators reach 3:1 against adjacent surfaces, while body and secondary text reach 4.5:1 in both themes.
- Search, Directions, More and SOS help share one expanded-panel state. Opening one closes the others.
- Use a mobile bottom sheet and desktop directions rail. Scroll long content inside its bounded region.
- Keep GPS, zoom, view, and phone-direction controls in the right-side stack with compact 36px targets and 17px icons, as requested in the civilian-map annotations. Search, menus, help and primary actions retain 44px targets. Keep the side-stack dimensions separate from the larger action token.
- Map-provider credits start collapsed behind a 36px information button at the lower left, above the scale and collapsed phone drawer, beside the desktop directions rail and clear of the right-side controls. Preserve the native disclosure toggle, provider text and source links when opened; switching map backgrounds must keep the corresponding credits available.
- The civilian view button switches directly between 2D street mapping and satellite imagery labeled 3D. Its label names the next view.
- Two-finger tilt/rotation and deliberate camera browsing remain usable. Theme/background changes preserve camera state.
- Phone-direction following starts by user action. Manual rotation stops it; a second tap returns north-up.
- Keep whole-campus fitting, theme, Exit Now and SOS in More. Travel-mode selection belongs in Directions, never above the map. SOS opens a glass help panel without changing the current route. Show Send SOS for live visits and report when the alert has been queued or could not be sent. Exit Now requests a guarded route from fresh current GPS to Gate 2 and preserves the active visitor session. Civilian navigation has no Leave Camp or checkout action. SOS help also directs visitors to nearby PNP personnel or a staffed post. Escape/Close restores More focus. Session-recovery notices must not cover More or SOS help.
- Keep GPS uncertainty and unavailable-route messages readable and actionable. Fresh approximate observations can recenter the map, show their uncertainty radius and plan an estimated route from a nearby open public path. Display the offset to the mapped start; never draw an unverified connector across unmapped land. Ambiguous paths require map confirmation. Live progress still requires accuracy of 25 m or better, an open-walkway match and existing arrival confirmation. Weak-location feedback reports the received accuracy; Retry requests an uncached observation.
- My location requests an uncached device estimate while the high-accuracy watcher continues refining it, with a 30-second acquisition timeout. Repeated taps share the pending request. A transient provider failure retains the last actual coordinates, accuracy and acquisition time while guidance and visitor-location writes pause; a late one-shot timeout cannot replace a newer fresh watch result. Failed requests return no coordinate rather than the gate anchor. A repeated observation can settle a request without renewing its timestamp or confirming movement.

### Civilian top HUD

- Explore shows one search bar with More and an optional clear-query control. Opening search shows one shared dropdown containing category pills and results; there is no separate filter button or filter-panel state. Categories are All, Gates, Admin, Medical, Parking, Restrooms and ATMs, wrapping into visible rows without horizontal scrolling. Retired category selections fall back to All. Short screens scroll the dropdown vertically so categories and results remain reachable. Typing and category selection filter the same result list. The selected pill and search placeholder identify the category; All or a second tap on the selected category resets it. Search and category filters apply together to public results and app-owned pins/labels; Gate 2, selected destination and planned stops retain their map context. Filtering never changes routing geometry or provider basemap labels. Escape or Close dismisses the dropdown without immediately reopening it, and keyboard focus returns to the search field or route-search trigger.
- Category choices use glass pills inside the shared search dropdown, with whole, single-line labels and a clear selected fill. Search, results, and map-control groups have no internal separator lines. On phones, Route Preview places the origin beside the 44px action controls and gives the full destination a separate row across the header width. Desktop keeps the origin and destination together beside the controls. Long names wrap naturally. Active Guidance groups distance/icon and instruction through proximity on one translucent emerald banner; the following step shares that surface. Keep semantic route, guidance, warning, and exit colors on data and state. Press feedback uses tone changes rather than scaling.
- Search uses one focus outline around the complete search row. The input is a named combobox with arrow-key result navigation, Enter selection, and Escape dismissal. Keep result context above a separately scrolling list, use location and forward icons for selection, and show a useful empty state with Reset search. Preserve every matching public destination and full facility names; do not recreate quick-destination cards.
- Route Preview shows the actual origin and full destination in the top HUD. Its Clear route X is red in both themes. Header search is the sole Change destination action in Preview; Active Guidance retains that action in More because its banner has no search control. The collapsed mobile drawer owns the total walking estimate at 72 metres per minute and GO. Loading, unavailable routes, and pending GPS have readable states with retry/cancel actions. Expanded Directions retains full route details, route-policy captions and recovery controls.
- Civilian route previews use the user's current reported GPS position. Selecting another facility or returning to Gate 2 refreshes that origin. Gate 2 remains an entrance and return destination; there is no Gate 2 origin shortcut or manual map-start selection. GPS accuracy above 25 m does not block route planning. Estimated previews show uncertainty and the mapped start separately from the raw position. Pending, denied, stale or ambiguous GPS offers permission guidance and Retry; ambiguity waits for a better GPS observation rather than letting a civilian choose a path. Refresh GPS location requests a device observation. With a selected destination and an idle GPS origin, GO can request location before a route exists. A queued live start retains an available estimated preview, offers Cancel start, and activates only after a fresh matched device observation and its current route are ready without a known closure conflict. Superseded responses cannot satisfy newer requests. Require an explicit Walk or Vehicle choice in Directions before calculating a route. Use only paths and entrances permitted for that mode; unavailable routes remain unavailable.
- Step-by-step directions use recorded street names from the route where available, including straight street changes and turns that stay on the same street. Unnamed or proposed connectors keep generic walkway instructions. Civilian navigation has no voice guidance.
- Active guidance uses an emerald maneuver banner with a turn icon, distance, existing instruction, and the following step when available. Stale, weak, simulated, unmatched, outside-boundary, blocked, or unavailable guidance shows a paused state without live turn distances. Do not announce every distance change to screen readers.
- Overview pauses guidance and returns to Preview. Search temporarily replaces the top HUD and restores its previous mode on dismissal. Keep More and session notices accessible. Escape restores focus to the search or More trigger.
- Arrival uses the existing repeated-fix rules, including routes already at their entrance. Confirming arrival and clearing/ending directions never complete visitor checkout. Preserve the separate visit-exit flow.
- Keep full destination names readable with wrapping in the compact route column, 44px primary-action targets, light/dark surfaces, and map-control space on short landscape screens. Group Locate, view, and compass in Explore/Preview; show Overview in Active Guidance. Keep visitor zoom controls beside the group.
- Strengthen visitor satellite pathway and route contrast with line casing. Show a route-anchored walking time/distance callout only for a ready Route Preview while its marker stays within the visible map and clear of overlapping controls or panels. Keep the 72 metres/minute estimate and the existing route geometry.

### Visitor bottom drawer — Phase 4

- Explore has no bottom drawer or desktop directions rail. Destination discovery uses top search, which replaces the redundant quick-destination cards and frees their map space. Directions appear after a destination is selected. Map controls sit near the lower edge while exploring, with safe-area clearance.
- A ready collapsed mobile Route Preview drawer is one 60px glass row: a small logo, selected destination, inline walking minutes/distance and a separate 44px GO control. Do not repeat the origin or a generic route/demo caption in the peek. GO uses the existing fresh-device-GPS and current-route gate. Pending starts expose retry/cancel; route failure and closure states retain the larger recovery layout.
- The collapsed mobile Active drawer shows remaining walking distance/time and an estimated arrival clock in Asia/Manila only while the current route has fresh, matched, tracking GPS guidance. Use the existing 72 metres/minute estimate. Paused guidance suppresses live trip estimates; arrival appears only after the existing accepted-fix confirmation.
- Drawers group the expand control and primary action in one row with space between them. Ready previews integrate the tabular walking estimate into that row; active trips retain their inline minutes/distance sentence and arrival caption. Recovery messages/buttons replace unavailable estimates; paused guidance never retains a live estimate. Ready Preview uses a 60px peek and moves map controls down with 8px clearance, including in short landscape. Active/recovery peeks retain 118px phone and 104px short-landscape space. Explore stays free of an idle drawer or quick-destination cards.
- Show one End Route action for each visible drawer state and reuse the existing confirmation. Ending directions or confirming arrival never completes visitor checkout. Keep the Overview map control in place.
- The desktop Directions rail keeps mode-specific estimates, GO/recovery controls, and one End Route action in its narrow layout. Expanded details repeat the active trip summary and preserve route recovery.
- Expanded Directions presents a compact walking-mode summary, a unified origin/destination group, one Start walk action before guidance, and a separate instructions region. Use spacing between these sections and soft fills for origin choices and the start summary; do not frame every group or add decorative horizontal rules. Do not show nonfunctional drag handles, a duplicate single-stop card, a second Start action, or civilian response-time telemetry. Keep multiple-stop management and recovery available. Use explicit min/m units in the narrow rail and wrap long destination names.
- End Route confirmation uses readable text, 44px controls, bounded scrolling on short screens, and the existing focus trap/restoration. Explain that ending directions does not check the visitor out of camp.
- Preserve 44px primary-action targets, the requested 36px map controls, safe-area insets, map-control clearance, keyboard focus, light/dark themes, and collision-aware map callout behavior at phone, short-landscape, and desktop sizes.

## Geographic identity and labels

Blue/cyan emphasizes routes; indigo identifies facilities; emerald identifies entrances/gates; amber marks selection and focus. Written labels and symbols accompany state colors.

Civilian facility names use text with a contrast outline and no background boxes. Strengthen the outline over satellite imagery. Reveal names selectively by zoom and proximity. Selection preserves the full destination identity.

Hide the dashed campus boundary, authoring junctions, entrance-edit handles, restricted layers, source notes, and draft counts from civilian presentation. Administrator maps retain the tools and context needed for authoring.

Do not show the redundant “Follow the blue walking route” badge on civilian maps. Preserve the blue route, directional arrows and useful preview estimate callout. Administrator map legends remain available.

Map backgrounds can contain provider labels that application-owned label rules cannot remove. Satellite imagery is context, not proof of a doorway or permission.

## Administrator workspace

Analytics & Activity Stream and Profile share the palette and spacing in `admin-workspace.css`. Use a blue-gray canvas, full-width navy-to-teal workspace headers with module icons and decorative route artwork, indigo primary actions, 16px card corners, and 10px control corners. Hide the header artwork on narrow screens. Profile keeps a compact identity card with Staff accounts immediately below it.

Map Builder Management uses a clean surface, teal primary actions, and a compact toolbar. Keep the existing saved-map card dimensions and responsive grid while applying the management design to card details and controls.

Pair event colors with labels or icons. Teal marks check-ins, blue marks check-out event badges, amber marks safety notices, and red marks critical events. The daily Check-outs metric uses a red icon. Analytics & Activity Stream has one navigation entry, one date selector, and one daily summary. Keep selected-date totals distinct from Live now, which shows current visitor activity, gate traffic, and facility areas regardless of the selected date. Visitor records and the event log follow below. Gate charts show measured counts and distinguish zero traffic from unavailable data.

Saved map cards wrap into three columns on desktop, two on intermediate screens, and one on phones. Additional maps form rows below and scroll vertically; do not use a sideways carousel or browse arrows. Keep desktop scrolling within the gallery shelf and retain Activity history alongside it; narrower layouts place history below the cards.

The visitor monitoring map prioritizes civilian location dots, not authoring geometry or reference-facility labels. Keep the campus basemap, boundary, gate and operational closures as context. Facilities are an optional overlay. Recent GPS, older/undated positions and safety states have readable labels; old GPS never becomes fresh through a connection heartbeat. Checked-out and expired visitors have no dot. Selecting a dot uses the existing visitor-detail action, and an empty map explains that locations appear only after valid reports.

Tactical Roadblocks opens a bounded map/editor with click/tap placement, a draggable 44px handle, keyboard arrow movement, radius, expiry in Asia/Manila, and explicit Save/Cancel. Drafts remain visibly unsaved; Cancel restores saved geometry. Database failures and edit conflicts remain visible without reporting success. Maintain modal focus and opener restoration. Active saved circles appear in civilian closure warnings and pause conflicting guidance; do not claim automatic detours or confirmed delivery to every device.

Use one builder header row: network name, background/Tilt controls, Save, and More. Narrow headers expose background/Tilt under View. Secondary reference, preview, saved-network, label, and help actions remain discoverable through More.

The floating drawing toolbar, dominant map, and details panel support explicit selection and editing. On phones, drawing tools use a vertical rail. Drawing actions expose Finish, Undo point, and Cancel. Phone drawing can collapse details. Selecting or locating a feature must not delete it.

Map/Satellite selects the administrator background; Tilt independently changes camera pitch and authored building volumes. Flat editing preserves the selected background.

The sidebar toggle is a compact icon beside the brand, and the signed-in account appears at the bottom.

## Visitor records and activity

Show one visitor list with bounded pagination. Match visits and sessions by IDs. A visitor modal contains details and that session's activity, with filters and persistent pagination controls.

Keep modal focus contained and restore focus to the opener on close. Long names/messages wrap. Activity tables can scroll horizontally on narrow screens without overflowing the page.

Display event times in Asia/Manila. Empty, loading, failed-history, partial-history, and retry states must remain explicit. Protected profile viewing is a distinct audited action.

## Accessibility and behavior

GPS Simulator is an admin sidebar module, including mobile and collapsed navigation. It takes a detached snapshot of the current Map Builder network, including unsaved edits; it never falls back to fixture routes when that network is unavailable. Network changes reset replay state. Public routes retain their actual geometry, directions, closures and approved entrances; local restricted-area checks use that snapshot's zones. Positions and events remain simulated and never enter live visitor records or checkout. Replay exports are tied to the network fingerprint. The isolated development URL retains its synthetic fixture for regression checks. Both versions keep persistent simulation labels, separate Civilian/Admin preview/Controls views, 44px targets, both themes and bounded scrolling.

- Preserve visible keyboard focus, named controls, modal focus boundaries, and Escape dismissal.
- Use readable system fonts and avoid clipped destination identity.
- Respect reduced-motion preferences and phone safe areas.
- Test narrow phones, short landscape layouts, desktop, both themes, and long content.
- Preserve existing marker and route geometry when adjusting presentation.
- Keep saved drafts, device recovery, route tests, review, and visitor publication states distinct.
- Show success only when the responsible service confirms it.

Real-phone readability, heading accuracy, GPS behavior, and field usability require recorded device checks.

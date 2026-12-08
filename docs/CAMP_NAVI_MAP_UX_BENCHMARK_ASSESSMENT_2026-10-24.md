# Camp-Navi: What to Adopt from the Google Maps and Apple Maps Benchmark

**Date:** 24 October 2026  
**Status:** Assessment and recommendations only. This document does not authorize implementation or certify operational readiness.  
**Scope:** One Markdown document. Application code, existing documents, map data, visitor records, and configuration are unchanged by this review.

## 1. My assessment

The benchmark provides useful design ideas, especially keeping the map visible, making search results easy to understand, and reducing the amount visitors must read while walking. Its strongest contribution is the focus on helping a person understand where to go next.

However, several statements labeled “Direct Mandate” should be treated as suggestions to evaluate. Camp-Navi does not need every capability of a citywide mapping service. More map features would not necessarily make an approved visitor journey easier.

**My recommendation: improve the journey from finding an approved office to reaching its correct entrance and finishing the visit. Build on the compact mobile interface already in place.**

If we select only three product improvements for the next increment, I would choose:

1. A small, live **next-turn card** that remains useful with Directions collapsed.
2. A clear **destination and approved-entrance summary** using verified information.
3. **Better search recovery** for abbreviations, unfamiliar names, and unsuccessful searches.

Camera behavior, error messages, and readability should support those three improvements. They do not require a new mapping provider or a replacement interface.

## 2. The purpose every recommendation must serve

Camp-Navi helps an authorized civilian visitor find a public destination, follow an approved outdoor walking route, and complete the existing visit process. Administrators maintain the public facility inventory, entrances, paths, restrictions, publication decisions, and authorized visitor-monitoring workflows.

In plain language, the system should help a visitor answer:

1. “Am I going to the correct office?”
2. “Where am I starting from?”
3. “Which approved path and entrance should I use?”
4. “What should I do next if something goes wrong?”
5. “How do I return and finish my visit?”

An attractive aerial image cannot answer those questions by itself. Correct entrances, understandable directions, and trustworthy status messages are more valuable than adding visual detail everywhere.

The existing Gate 2 configuration is the current civilian starting and return point. This assessment does not approve Gate 1, additional gates, vehicle access, or additional destination permissions. Existing visit/session ownership and server-controlled route decisions remain authoritative.

**About the scenarios below:** They illustrate interface behavior. Office names assume inclusion in the approved public inventory. Sample directions, distances, entrance descriptions, and landmarks are not verified instructions for moving around Camp Crame.

## 3. Where the supplied benchmark needs correction or qualification

| Benchmark statement or approach | Assessment for Camp-Navi |
|---|---|
| Treat the observations as an exhaustive comparison | The supplied text does not include the actual screenshots, recordings, browser versions, or repeatable test steps. Treat its observations as reported findings, not independently reproduced results. This review did not repeat a live Google/Apple comparison. |
| Compare both platforms at Camp Crame | The listed centers differ: Google uses `14.6086958, 121.053469`; Apple uses `14.610000, 120.990000`. Those points are approximately **6.8 km apart**. Unless the camera was subsequently moved to the same place, imagery and local-coverage conclusions are not a controlled comparison. |
| Apple fails to recenter after search | This may describe the author's test session. It does not establish a universal or current Apple Maps defect. The useful Camp-Navi requirement is that selecting a result should give clear visual confirmation. |
| A 10 m map scale proves sub-meter imagery | A scale bar describes distance on the displayed map. It does not establish image resolution, capture date, doorway location, or permission to walk somewhere. |
| Camp-Navi requires sharper aerial imagery | No evidence in the report establishes this as a prerequisite. Use existing imagery as context and prioritize approved entrances and paths. Aerial detail cannot confirm that an apparent doorway is a public entrance. |
| Use high-contrast label pills over satellite imagery | This conflicts with the user's decision to remove label boxes. Keep text labels with a contrast outline and reveal them selectively as visitors zoom or select a destination. |
| Show Gate 1/2 and warn about named restricted areas | Gate and access policy must come from approved Camp-Navi records. Public guidance should not add personnel gates, restricted-zone names, or restricted polygons simply because another map displays them. |
| Always call `flyTo()` at zoom 18 for 1.2 seconds | Specify the outcome, not one animation recipe. Sometimes the visitor needs to see the whole route; sometimes the entrance. Preserve user control and reduced-motion preferences. |
| Replace the current visitor UI using the referenced component paths | The active authored-network screen is `src/components/civilian/CivilianNetworkScreen.tsx`, composed with `CivilianNavigationView.tsx` and `NetworkMap.tsx`. The named older top-level files are not a sufficient implementation map. |

Apple's 2024 announcement establishes that its web product launched in beta; it is not evidence that the supplied feature list or regional availability remains current. There is no need to settle which provider is “better” to choose useful Camp-Navi behaviors. [Apple's web Maps launch announcement](https://www.apple.com/newsroom/2024/07/apple-maps-on-the-web-launches-in-beta/)

## 4. What Camp-Navi already has

These statuses describe the current local source and recent work in this project. They do not establish hosted deployment or field approval.

| Capability | Current position | What is still useful to improve |
|---|---|---|
| Compact mobile search, glass surfaces, desktop rail, mobile Directions sheet | Already present | Refine the existing layout rather than replace it. |
| One expanded panel at a time | Search, Directions, and More share one open state | Preserve this rule for future details or guidance panels. |
| Selecting a search result affects the map | Selection plans the route and requests route framing | Improve context and entrance visibility; do not describe all camera movement as missing. |
| Facility-name density | App-owned labels appear according to zoom, proximity, and selection; label boxes are removed | Verify readability on real phones and preserve a quiet overview. |
| Two map backgrounds | One button switches between 2D street mapping and satellite imagery labeled 3D, following the user's choice | Keep the single toggle; do not restore a three-option view popup. The 3D label does not promise photorealistic building models. |
| Phone-direction alignment | A dedicated arrow button follows compass heading; manual rotation stops following | Real-phone sensor accuracy still needs physical verification. Heading alignment rotates the map; it does not establish the user's location or continuously follow their position. |
| Route instructions, optional voice, progress, and arrival logic | Already present in the navigation code | Surface the immediate next action more clearly while the main sheet is collapsed. |
| Name/code search and facility categories | Already present | Broader approved aliases, better ranking, and clearer no-results recovery remain useful. The active civilian filter currently searches the destination name and code. |
| Multiple stops | Adding/removing stops and ordered route planning already exist | Reordering is a separate improvement, not a reason to rebuild itinerary planning. |
| GPS quality, roadblock advisories, route failure, and return to Gate 2 | Existing handling is present | Make the resulting visitor actions clearer. Do not replace these checks with decorative warnings. |
| Public projection and map review/publication controls | Existing protections are present | Preserve them and complete applicable field/deployment acceptance before operational claims. |
| Dashed campus outline | Hidden for civilians; retained for administrators | Keep this decision. Hiding an outline does not remove geofencing. |

There is also a practical limit to “removing clutter”: Camp-Navi can control its own labels and markers. Words already printed inside a street-map image cannot be individually hidden by changing the facility-label rules. A cleaner background would be a separate presentation/content decision.

## 5. Recommended improvements, explained through visitor scenarios

### 1. Show one immediate instruction while walking

**Priority:** High. **Current status:** Guidance calculations exist; a dedicated compact next-action display is the improvement.

**What to implement:** During active navigation, make the collapsed Directions area show the next turn, approximate distance to that turn, and estimated walking time remaining. Keep the full instruction list inside the expanded sheet. Reuse the existing route and progress calculations.

**How this helps:** The visitor can glance at one instruction instead of opening a large panel and working out which numbered step applies now.

**Scenario:** A visitor walking toward an approved office sees “Turn right in about 30 m.” After the turn, the card changes to the next instruction. The route remains visible above it.

**Keep it aligned:** Label Gate 2 planning as a route preview when live location is unavailable. Do not show precise live countdowns or announce arrival from a planned route alone. Pause live guidance when the existing location checks cannot confidently place the visitor.

**How to judge success:** With the main sheet collapsed, the visitor can identify the next action without opening another popup. Displayed progress comes from accepted location observations, not an animation.

### 2. Help visitors recognize the correct entrance

**Priority:** High, subject to verified content. **Current status:** Destinations already link to approved entrance records; clearer presentation is useful.

**What to implement:** Add a short destination summary within the existing sheet: full office name, familiar abbreviation, approved entrance name, and a short verified approach description when one is available. A reviewed landmark description may be more useful than more aerial detail. A public-facing entrance photo is optional later, only if approved and maintainable.

**How this helps:** Reaching the correct building is not always the same as reaching the door a visitor may use.

**Scenario:** A visitor arrives beside the correct building but sees several doors. The summary identifies the approved visitor entrance using a verified landmark, helping them avoid circling the building.

**Keep it aligned:** Do not invent entrance names, office hours, landmarks, or public access from satellite imagery. Missing details should remain unavailable until reviewed. Do not add a separate permanent information card over the map.

**How to judge success:** The route ends at the approved entrance record, and the summary identifies that same entrance. An administrator can trace the information to a current reviewed source.

### 3. Make search forgiving without making it indiscriminate

**Priority:** High. **Current status:** Name/code matching exists; broader recovery is a refinement.

**What to implement:** Match approved abbreviations and aliases, rank exact matches ahead of loose matches, and explain how to recover from no results. Show the full office name beside a short code when ambiguity is possible. Offer suggestions for confirmation rather than silently choosing a different office.

**How this helps:** Visitors often know an abbreviation or an old office name rather than the exact directory wording.

**Scenario:** A visitor types “CSG.” The result shows the approved full name. Another visitor types a familiar alternate name and gets a suggestion for the same reviewed record. If nothing matches, the screen offers “Try the office name or abbreviation” and access to the existing categories.

**Keep it aligned:** Search only the permitted public destination set. Do not import a third-party place into the route network automatically. “Near me” should mean reachable through approved paths, not just closest in a straight line. When GPS is unavailable, do not call results “near you.”

**How to judge success:** Common approved names and abbreviations find the correct record; ambiguous searches remain a visitor choice; unsuccessful searches provide a useful next step.

### 4. Make the map move according to the visitor's intention

**Priority:** High refinement. **Current status:** Route framing already exists.

**What to implement:** Frame the whole planned route after destination selection, show entrance detail when requested or relevant, and retain an explicit way to return to the route after exploring. Account for the search row, bottom sheet, and map controls when positioning the important content.

**How this helps:** Visitors see why the selected place matters without losing the starting point or having the destination hidden under a panel.

**Scenario:** A visitor selects an office far from Gate 2. The map shows both the start and destination with their connecting route. Near the destination, an intentional entrance-detail action can show a closer view. Typing each search letter does not repeatedly move the map.

**Keep it aligned:** Preserve the current background and intentional camera direction. Manual browsing should remain possible. Do not force a fixed zoom or long animation for every action. The heading button should continue to mean phone-direction alignment, rather than acquiring unrelated location or routing behavior.

**How to judge success:** The route and selected entrance remain understandable at small phone sizes, with no surprise camera jumps while the visitor types or explores.

### 5. Give the existing bottom sheet a useful middle state

**Priority:** Medium, after the compact guidance content is settled. **Current status:** A collapsed/expanded sheet already exists.

**What to implement:** If phone testing confirms the need, add a summary height between the existing compact and expanded states. Use the compact state for immediate guidance, the middle state for the destination and main action, and the expanded state for the complete steps and stop editing. Keep a button alternative to dragging.

**How this helps:** Visitors can read a little more without giving up nearly the whole map.

**Scenario:** A visitor briefly expands the destination summary to check the entrance name, then returns to compact guidance with one tap. They do not need to open a second panel.

**Keep it aligned:** This is a refinement of the current sheet, not a replacement drawer library or a new row of tabs. Opening Search or More must still close the expanded Directions content. The phone keyboard and landscape orientation must not trap the close control.

**How to judge success:** Each height has a distinct purpose, the map stays usable, and visitors can operate the sheet without knowing a drag gesture.

### 6. Explain uncertainty and closures with an action the visitor can take

**Priority:** High before relying on live guidance. **Current status:** Quality checks, errors, and roadblock handling exist.

**What to implement:** Refine existing messages so they explain the situation and next action: a weak location reading, denied permission, a closed path, or a failed route calculation should not look like the same error. Offer existing actions such as retrying, explicitly planning from Gate 2, recalculating, or asking gate personnel for help.

**How this helps:** The visitor knows what the system can currently tell them and what to do next.

**Scenario:** GPS briefly places a visitor between nearby paths. The interface pauses confident live instructions instead of telling them to turn immediately. In a separate closure case, the interface requests a new approved route and only says the route is updated after receiving a successful result.

**Keep it aligned:** Do not silently change a GPS start to Gate 2. Do not draw a shortcut when no approved route is available. Use general visitor messages such as “This path is unavailable”; do not expose restricted-zone geometry or sensitive site names to explain the restriction. A heading reading is not evidence of a valid GPS position.

**How to judge success:** Visitors can distinguish a preview from live guidance, unavailable data from a successful update, and a closure from a temporary location problem.

### 7. Make return, arrival, and checkout mean different things

**Priority:** High for clarity in the visitor journey. **Current status:** Return routing and existing visit/session flows already exist.

**What to implement:** Review the wording around arriving at an office, returning to Gate 2, ending navigation, SOS/Exit, and completing checkout. Reuse the existing actions and lifecycle. Make each result explicit.

**How this helps:** Visitors understand whether they have finished a walking route or actually completed their visit.

**Scenario:** After finishing at an office, a visitor chooses the existing return-to-gate action. Arriving near the gate does not, by itself, claim that the authorized checkout process has completed. Confirmation follows the established visit flow.

**Keep it aligned:** The current SOS/Exit action plans a route toward Gate 2; this is not proof of emergency dispatch, a call to police, or an alert being sent. Explain the actual action. Add contact or assistance behavior only through a separately approved, verified operational process.

**How to judge success:** A visitor can explain the difference between “I reached the office,” “I ended directions,” “I am returning to the gate,” and “My visit has been checked out.”

### 8. Keep the glass design readable and responsive outdoors

**Priority:** High supporting work. **Current status:** Glass surfaces, light/dark styling, and 44px map buttons already exist.

**What to implement:** Test the current surfaces against both bright and dark map backgrounds, long office names, larger text, and lower-end phones. Adjust surface opacity and text contrast where needed. Keep the map controls consistent, the route visually prominent, and unnecessary background detail quiet. Respect reduced-motion settings and avoid unnecessary rendering work.

**How this helps:** A screen that looks elegant indoors must still be readable outside, with one hand, while the visitor is paying attention to their surroundings.

**Scenario:** An older visitor using larger text can read the destination and tap the direction button without hitting Zoom. Another visitor on a slower phone can use the normal map without loading a more demanding visual mode first.

**Keep it aligned:** Retain the user's glass design and text-only facility labels. Improve readability through measured contrast and surface treatment rather than restoring label boxes or adding another visible theme selector. Preserve the existing 44×44px button target. W3C describes this size in its enhanced target-size guidance; its normal-text contrast guidance specifies 4.5:1, with exceptions for large text and other defined cases. These are verification references, not a claim that Camp-Navi has passed an accessibility audit. [Target-size guidance](https://www.w3.org/WAI/WCAG22/Understanding/target-size-enhanced.html), [text-contrast guidance](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html)

**How to judge success:** Core actions remain legible and reachable on representative phones, including landscape, enlarged text, and demanding map backgrounds. Performance findings come from real devices rather than desktop build timings.

## 6. Useful later additions, if visitor testing shows a need

| Possible addition | How it helps and a scenario | Conditions and priority |
|---|---|---|
| Reorder approved stops | A visitor permitted to visit two offices can change which one comes first. Provide accessible Move up/Move down actions instead of requiring precise dragging. | Medium/later. Preserve existing stop limits and visit permissions; recalculate through the same approved routing service. Adding/removing stops already exists. |
| Recover after an interruption | After switching apps or refreshing, a visitor can resume their intended destination rather than start the search again. | Medium/later. Restore only permitted context within the established session rules. Revalidate the route and closures before resuming live guidance. Do not introduce a separate store of visitor identity or precise GPS history. This does not mean full offline navigation. |
| External directions to the approved entry point | A first-time visitor outside the camp can open their familiar mapping app to reach the verified civilian checkpoint, then use Camp-Navi for the approved internal walk. | Optional and outside the first increment. Link only to the approved gate, not an internal shortcut. Do not include visitor/session details in the outgoing link. Google documents cross-platform Maps URLs, so a simple handoff need not require replacing Camp-Navi's renderer. [Google Maps URL documentation](https://developers.google.com/maps/documentation/urls/get-started) |

## 7. Ideas to reject or defer from the benchmark

| Idea | Why it does not currently fit | Practical scenario |
|---|---|---|
| Car, motorcycle, transit, and bicycle routing inside the civilian screen | These introduce different access rules and routing needs. The current visitor flow is walking-focused. | A visitor sees a car mode and assumes a pedestrian entrance permits a vehicle. Additional modes would create a misleading choice without an approved operational scope. |
| More public gate choices | A visible gate is not necessarily an approved civilian gate. | A third-party map shows a nearer gate, but Camp-Navi must not direct a civilian there without approved access records. |
| Named restricted-zone warnings and red-zone overlays for civilians | Visitors need an approved route and clear action, rather than an operational map of restrictions. | “Path unavailable; use the updated route” can guide a visitor without naming a sensitive facility beside it. |
| Dense institution labels everywhere | This reverses the user's decision to reduce map clutter. A directory should be complete without placing every name on the overview. | A visitor zoomed out to find Gate 2 loses the route behind dozens of office names. Keep search complete and the map selective. |
| Restore white label boxes or label pills | The user explicitly requested text-only facility labels. | Several nearby names become overlapping cards again. Use the existing contrast outlines and selective display instead. |
| Restore Satellite/Vector/Dark segmented controls and extra shortcuts as a main feature | The user chose a direct two-view toggle and gesture-based tilt. Desktop shortcuts do not address the primary mobile problem. | A visitor needs the next turn but instead gets another row of map settings. Keep settings compact. |
| Require sub-meter imagery, Street View, or photorealistic 3D | These add cost, content review, maintenance, and performance work without proving a better authorized route. | A very sharp photograph shows a door that visitors cannot use. A verified entrance record solves the actual problem. |
| Full offline routing with apparently current restrictions | An old route may no longer reflect a closure or permission change. This requires a separately designed data-freshness policy. | A downloaded route directs someone toward a newly closed path. Start with clear connection failure and controlled recovery instead. |
| Copy a provider's complete visual identity or add another map engine | Camp-Navi already has an established design and a shared MapLibre renderer. | A redesign spends effort recreating another application's controls while the visitor still cannot identify the correct entrance. Borrow useful behavior and keep the current system. |

## 8. Suggested order of work

These are reference recommendations. The [current delivery plan](PROJECT_DELIVERY_PLAN.md) owns implementation priorities and acceptance.

### Foundation: keep the map trustworthy

Retain the existing public-data filtering, reviewed map publication, approved entrance links, route authority, visit lifecycle, and configured gate policy. Complete applicable field and deployment acceptance before calling a local preview operationally approved. This is an existing requirement, not a new feature to build from this report.

### First increment: make the next action obvious

Start with the next-turn card, the destination/entrance summary using available verified content, and search recovery. Refine route framing as part of those flows. Check failure and exit wording alongside this work so the screen never promises more than the system has established.

### Second increment: reduce effort after observing real visitors

Use phone testing to decide whether a middle sheet height, stop reordering, or interruption recovery is worth adding. Improve readability and performance throughout, rather than making them a final cosmetic pass.

### Defer expansion until there is a demonstrated operational need

Do not expand into more travel modes, public gate options, full offline routing, detailed imagery acquisition, or a new mapping provider simply to match a benchmark checklist.

## 9. How to tell whether an improvement helped

Use representative visitors and phones to test these tasks. The outcomes below are proposed acceptance criteria, not measured results from this review.

| Visitor task | Evidence of an improvement |
|---|---|
| Find an office using its common approved abbreviation | The visitor identifies the correct full-name result without needing staff to explain the directory wording. |
| Select a destination | The start, route, and destination are understandable; important content is not hidden by a panel. |
| Walk a route with Directions collapsed | The next relevant instruction is available without reopening the entire directions list. |
| Find the public entrance | The summary and route endpoint identify the same approved entrance. |
| Browse or rotate the map | Manual control remains usable, and the visitor can deliberately return to route framing or phone-direction alignment. |
| Deny GPS or motion access | The application explains the resulting limitation and offers a real available action. It does not fabricate location or heading. |
| Encounter a closure or failed route | The application does not show success until an approved replacement is returned; unavailable routes stay unavailable. |
| Open Search, Directions, or More | Only one expanded panel is visible; the map is not buried beneath stacked modules. |
| Finish the visit | Office arrival, return routing, and actual checkout are not confused with one another. |

Collect simple measures: wrong destination selections, requests for help, missed turns, entrance confusion, and successful task completion. Compare with the current interface before claiming a change is better. Visual similarity to Google or Apple is not the success measure.

## 10. Evidence and implementation context

This assessment combines the supplied benchmark, the user's decisions in this chat, current local source inspection, and existing product/acceptance records. Recommendations are professional judgments based on those inputs. No new Google/Apple live comparison, on-site survey, user study, deployment check, or physical-device compass test was performed for this document.

Recent user decisions take precedence over historical design descriptions that still mention boxed labels, visible civilian perimeter lines, or older view controls. Existing acceptance records describe the state at their recorded dates and should not be read as proof of current hosted status.

Key local references:

- [Supplied benchmark](<C:/Users/Mark Vasquez/.codex/attachments/b7a4c3c7-cccb-4924-b3ae-9e1f1b2fe8e0/Pasted text.txt>) — reported comparison and proposed features.
- [PRODUCT.md](<C:/Users/Mark Vasquez/Documents/OJT/PNP SYSTEM/Camp-Navi/PRODUCT.md>) — purpose, audiences, current capability notes, and publication constraints.
- [DESIGN.md](<C:/Users/Mark Vasquez/Documents/OJT/PNP SYSTEM/Camp-Navi/DESIGN.md>) — current dated civilian-control and label decisions; older sections are historical.
- [CivilianNetworkScreen.tsx](<C:/Users/Mark Vasquez/Documents/OJT/PNP SYSTEM/Camp-Navi/src/components/civilian/CivilianNetworkScreen.tsx>) and [CivilianNavigationView.tsx](<C:/Users/Mark Vasquez/Documents/OJT/PNP SYSTEM/Camp-Navi/src/components/civilian/CivilianNavigationView.tsx>) — active screen composition, panel state, route selection, and controls.
- [CivilianDirectionsSheet.tsx](<C:/Users/Mark Vasquez/Documents/OJT/PNP SYSTEM/Camp-Navi/src/components/civilian/CivilianDirectionsSheet.tsx>) — current instructions, stops, arrival, return, and route actions.
- [civilianNetwork.ts](<C:/Users/Mark Vasquez/Documents/OJT/PNP SYSTEM/Camp-Navi/src/features/navigation/civilianNetwork.ts>) — destination conversion, name/code filtering, and categories.
- [useNetworkNavigation.ts](<C:/Users/Mark Vasquez/Documents/OJT/PNP SYSTEM/Camp-Navi/src/hooks/useNetworkNavigation.ts>) and [networkGuidance.ts](<C:/Users/Mark Vasquez/Documents/OJT/PNP SYSTEM/Camp-Navi/src/features/navigation/networkGuidance.ts>) — route planning, next maneuvers, GPS quality, progress, and arrival rules.
- [NetworkMap.tsx](<C:/Users/Mark Vasquez/Documents/OJT/PNP SYSTEM/Camp-Navi/src/components/network/NetworkMap.tsx>) and [graph.ts](<C:/Users/Mark Vasquez/Documents/OJT/PNP SYSTEM/Camp-Navi/src/features/network/graph.ts>) — shared rendering, camera behavior, and public projection.
- [Current product purpose](../PRODUCT.md) and [walkway/GPS acceptance record](<C:/Users/Mark Vasquez/Documents/OJT/PNP SYSTEM/Camp-Navi/docs/CAMP_CRAME_WALKWAY_GPS_ACCEPTANCE_2026-10-21.md>) — purpose and operational acceptance boundaries, with their dated limitations.

**Recommended direction:** Spend the next increment making approved destinations, immediate walking instructions, and recovery actions easier to understand. Keep the current mobile design, and let observed visitor needs determine any later expansion.

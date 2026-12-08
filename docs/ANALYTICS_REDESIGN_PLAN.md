# Implementation Plan: Camp-Navi Analytics Redesign (Plan Only)

![Reference Design — Camp-Navi · Analytics & live activity](C:/Users/Mark Vasquez/.gemini/antigravity/brain/3b23ff55-ac6d-495f-a05a-ba81e8e455b4/figma-05-admin-analytics.png)

## 1. Scope & Objective
Redesign the **Admin Analytics & Live Activity module (`viewMode === "activity"`)** to match the clean white surface hierarchy, KPI card layout, facility capacity bars, and audit-table styling of **`Camp-Navi · Analytics & live activity` (Figma frame `25:262`)**, while keeping **100% of real `Camp-Navi` backend data and `tests/frontend/activity-stream.test.ts` DOM contracts intact**.

---

## 2. Radical Honesty: Reference Image vs. Real Codebase & Test Contracts

> [!IMPORTANT]
> **Strict Real-Codebase & Test-Suite Binding**: `tests/frontend/activity-stream.test.ts` enforces specific DOM element ordering, accessibility labels, and real daily summary metrics. The table below locks in how each reference design element maps to real `Camp-Navi` code without introducing dead placeholders or breaking tests.

| Reference Design Element (`25:262`) | Real `Camp-Navi` Codebase Source & Test Contract | Locked Adaptation Strategy |
| :--- | :--- | :--- |
| **Clean Top Header (`Analytics` + Subtitle)** | [LiveActivityStream.tsx](file:///c:/Users/Mark%20Vasquez/Documents/OJT/PNP%20SYSTEM/Camp-Navi/src/components/admin/LiveActivityStream.tsx#L73) & [AdminWorkspaceHeader.tsx](file:///c:/Users/Mark%20Vasquez/Documents/OJT/PNP%20SYSTEM/Camp-Navi/src/components/admin/AdminWorkspaceHeader.tsx) | Replace the dark-blue decorative SVG banner with the clean light/dark surface header (`<h1 id="activity_stream_title">Analytics</h1>` + subtitle `Live visitor telemetry, facility occupancy, and campus audit trail`) |
| **Date Picker (`Selected date`) + `Export current snapshot` CTA** | [LiveActivityStream.tsx](file:///c:/Users/Mark%20Vasquez/Documents/OJT/PNP%20SYSTEM/Camp-Navi/src/components/admin/LiveActivityStream.tsx#L77-L94) (`#activity-selected-date-title`, `#admin_activity_date`, `onExportSnapshot`) | **Test Order Guardrail**: `activity-stream.test.ts` asserts `Live now` appears in DOM before `Daily activity totals` and `id="activity-selected-date-title"` appears before `Recent visitor arrivals`. Keep exact DOM order and style the Date + Snapshot bar cleanly above the Daily Summary strip |
| **`LIVE NOW` 3-Card Strip (`Active campus visitors`, `Outside boundary`, `Route notices`)** | [AdminLiveAnalytics.tsx](file:///c:/Users/Mark%20Vasquez/Documents/OJT/PNP%20SYSTEM/Camp-Navi/src/components/admin/AdminLiveAnalytics.tsx#L11-L34) | Redesign into the white container card with `Live now` header + `● Live` pill badge and 3 distinct tinted KPI cards (`teal` for `Active campus visitors`, `blue/emerald` for `Outside boundary`, `amber` for `Route notices`) with large `3xl` numbers on top and detail text below |
| **`Campus Facility Areas` Capacity List** | [AdminLiveAnalytics.tsx](file:///c:/Users/Mark%20Vasquez/Documents/OJT/PNP%20SYSTEM/Camp-Navi/src/components/admin/AdminLiveAnalytics.tsx#L36-L58) (`facilityAreas`) | Render inside the `Live now` card below the 3 KPI tiles whenever `facilityAreas.length > 0` (preserving the test rule that `Campus Facility Areas` is hidden when `facilityAreas` is empty) with building icon, code, active count, and green progress bar (`.admin-meter`) |
| **Middle Daily Summary Strip** | [ActivityDailySummary.tsx](file:///c:/Users/Mark%20Vasquez/Documents/OJT/PNP%20SYSTEM/Camp-Navi/src/components/admin/ActivityDailySummary.tsx) (`aria-label="Daily activity totals"`) | **Do NOT port fake `Peak Simultaneous Occupancy — Not available` or `Average Transit Time — Not available` placeholders**. Instead, style `ActivityDailySummary` as the unified horizontal metric strip showing the real backend totals: **`Check-ins`** (`teal`), **`Check-outs`** (`rose`), **`Safety events`** (`amber`), and role-based **`Expected visitors`** (`blue`) |
| **`Recent visitor arrivals` Panel** | [VisitorArrivalNotifications.tsx](file:///c:/Users/Mark%20Vasquez/Documents/OJT/PNP%20SYSTEM/Camp-Navi/src/components/admin/VisitorArrivalNotifications.tsx#L50-L108) (`RecentVisitorArrivals`) | Style the arrivals card, search input (`Search visitor, purpose, or destination`), `All departments` select (`aria-label="Filter by destination department"`), `Refresh` button, and `AnalyticsRecordTable` (`Visitor`, `Destination`, `Purpose`, `Check-in time`, `View profile`) to match the clean card aesthetic while keeping all table columns required by `activity-stream.test.ts` |
| **`Activity` Audit Trail Card & Table** | [LiveActivityStream.tsx](file:///c:/Users/Mark%20Vasquez/Documents/OJT/PNP%20SYSTEM/Camp-Navi/src/components/admin/LiveActivityStream.tsx#L98-L147) & [AnalyticsRecordTable.tsx](file:///c:/Users/Mark%20Vasquez/Documents/OJT/PNP%20SYSTEM/Camp-Navi/src/components/admin/AnalyticsRecordTable.tsx) | Align `Activity` heading (`#admin-activity-title`) with inline `● Today · live feed` badge; style the filter row (`#admin_logs_search_input`, `#admin_log_category_select`, `Refresh`, `Export filtered activity` teal-outlined button); add initials avatar pill next to visitor names in the `Visitor` column; style `Locate live` as a clean teal action link/button |

---

## 3. Files to Modify (When Ready to Execute)

```mermaid
flowchart LR
  A1["Step 1: AdminLiveAnalytics.tsx\n'Live now' + ● Live Badge +\n3 Tinted KPI Cards + Facility Capacity Rows"] --> A2["Step 2: ActivityDailySummary.tsx\nHorizontal Metric Strip Styling for\nCheck-ins, Check-outs, Safety & Expected"]
  A2 --> A3["Step 3: LiveActivityStream.tsx &\nVisitorArrivalNotifications.tsx\nClean Header, Filter Toolbar, Initials Badges & Table Polish"]
  A3 --> A4["Step 4: admin-workspace.css & qa-verify\nScoped Analytics Styles +\nnpm run lint && npm test && npm run build"]
```

1. **[src/components/admin/AdminLiveAnalytics.tsx](file:///c:/Users/Mark%20Vasquez/Documents/OJT/PNP%20SYSTEM/Camp-Navi/src/components/admin/AdminLiveAnalytics.tsx)**
   - Wrap the `Live now` KPI tiles and `Campus Facility Areas` inside a unified clean card (`admin-surface`), adding the `● Live` pill in the header.
   - Restyle the 3 metric items from horizontal rows into the 3-column KPI cards shown in `Camp-Navi · Analytics & live activity` (label + status icon on top, large `text-3xl font-black` metric in middle, muted subtitle at bottom).
   - Format `Campus Facility Areas` rows with `Building2` icon, facility name + code, active visitor count, and green capacity progress bar.

2. **[src/components/admin/ActivityDailySummary.tsx](file:///c:/Users/Mark%20Vasquez/Documents/OJT/PNP%20SYSTEM/Camp-Navi/src/components/admin/ActivityDailySummary.tsx)**
   - Style the daily totals container (`aria-label="Daily activity totals"`) after the horizontal 3-column/4-column summary strip in `25:262` while keeping `Check-ins` (`data-tone="teal"`), `Check-outs` (`data-tone="rose"`), `Safety events` (`data-tone="amber"`), and conditional `Expected visitors` (`data-tone="blue"`).

3. **[src/components/admin/LiveActivityStream.tsx](file:///c:/Users/Mark%20Vasquez/Documents/OJT/PNP%20SYSTEM/Camp-Navi/src/components/admin/LiveActivityStream.tsx) & [src/components/admin/VisitorArrivalNotifications.tsx](file:///c:/Users/Mark%20Vasquez/Documents/OJT/PNP%20SYSTEM/Camp-Navi/src/components/admin/VisitorArrivalNotifications.tsx)**
   - Update the `Analytics` page header to the clean flat surface style with subtitle.
   - Style the `Selected date` picker + `Export current snapshot` bar and `Activity` header (`id="admin-activity-title"` with inline `Today · live feed` pill).
   - Add the circular initials badge (`session/visitor` initials) beside the visitor name in the `Visitor` column of `AnalyticsRecordTable` while keeping the `<button aria-haspopup="dialog">` text intact for `activity-stream.test.ts`.
   - Preserve exact DOM order (`Live now` -> `Selected date` & `Daily activity totals` -> `Recent visitor arrivals` -> `Activity`) so all assertions in `tests/frontend/activity-stream.test.ts` pass without modification.

4. **[src/components/admin/admin-workspace.css](file:///c:/Users/Mark%20Vasquez/Documents/OJT/PNP%20SYSTEM/Camp-Navi/src/components/admin/admin-workspace.css)**
   - Add scoped CSS rules for the redesigned `Live now` KPI cards, horizontal daily summary strip, teal-accented export buttons, and clean table rows in both light and dark modes.

---

## 4. Verification Protocol (`qa-verify`)
1. `npm run lint` — Zero TypeScript compilation errors (`tsc --noEmit`).
2. `npm test` — Verify `tests/frontend/activity-stream.test.ts` and all 60+ test files pass 100%.
3. `npm run build` — Verify production bundling succeeds cleanly.

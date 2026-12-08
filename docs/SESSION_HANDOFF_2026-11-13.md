# Camp-Navi session handoff

13 November 2026, Asia/Manila

## Resume from this workspace

- Workspace `C:\Users\Mark Vasquez\Documents\OJT\PNP SYSTEM\Camp-Navi`.
- Branch `Admin_v2` is at `6ebf212`, the merge of PR #69. It matches the local `origin/Admin_v2` tracking ref.
- The Department filter and Expected visitors feature span seven modified tracked files and one untracked migration. Review `git status --short --branch` and `git diff` before resuming. Include the untracked [Expected visitors migration](../supabase/migrations/20261113090524_lobby_expected_visitors.sql) when committing the feature.
- The previous local browser preview used `http://localhost:5174/`.

## Merged in PR #69

- **Visitor Map Tracker.** The six toolbar controls have equal widths and heights at each breakpoint. **Notification** opens **Notification History**. **Map view** offers **2D**, **Satellite**, and **Tilt**.
- **Analytics summary.** The standalone **Entrance Gate Traffic** panel and **All events** tile were removed. **Campus Facility Areas** appears when areas are configured. **Activity** displays the full event count and shows loaded and filtered counts when they differ.
- **Activity timeline.** Visitor records and events appear in one timeline, including events without a linked visit. Staff can search by visitor, purpose, destination, event details, or time and filter by event type. Selecting a visitor opens visit details and history. Opening the protected profile requires a separate audited action. The filtered CSV covers matching loaded events across all pages. **Export current snapshot** covers the broader loaded snapshot.
- **Recent visitor arrivals.** The panel appears above **Activity** and below **Live now** and the daily totals for admins and Lobby Officers, including when there are zero unread arrivals. It shows the 50 most recent authorized arrivals and provides search, refresh, and profile access. Read arrivals stay visible. Unread arrivals show **New**.
- **Table layout.** Recent visitor arrivals and Activity follow the Personnel Directory’s padded cards, search toolbars, rounded frames, and shaded space below short lists. Keep headers across the top and one record per row, as the user requested. All three tables use white captions and headers in light mode, theme-appropriate dark surfaces, and subtle column dividers. Both Analytics tables show 10 matching records per page, with **Previous** and **Next** appearing at 11.

## Local changes

- **Department filter.** Recent visitor arrivals derives options from the destinations in the recent authorized results and matches on the saved facility ID. It combines with text search and resets pagination to page 1. Access follows the Lobby Officer’s facility assignments. The staff profile’s free-text Department field has no role in access decisions.
- **Expected visitors.** Lobby Officers see a fourth tile beside **Safety events**. It counts checked-in visitors with active, unexpired visits to assigned facilities. The destination is saved at completed check-in. The count is independent of the selected Analytics date, arrivals filters, and read state. Visitors remain counted through physical arrival at the facility and drop out on checkout or expiry. The visible page polls the inbox every 15 seconds and also refreshes on Realtime arrival inserts.
- **RPC compatibility.** The migration extends `staff_visitor_inbox_v1` with `destinationId` and a first-page `expectedCount` for Lobby Officers. It reuses `private.can_read_visitor_v1` to scope arrivals and the count. The client accepts the older RPC shape. With that shape, the filter has no destination options and the tile shows **Count unavailable**.

| Area | Files |
| --- | --- |
| Analytics | [AdminDashboard](../src/components/AdminDashboard.tsx), [Recent visitor arrivals](../src/components/admin/VisitorArrivalNotifications.tsx), [Daily summary](../src/components/admin/ActivityDailySummary.tsx), [Activity timeline](../src/components/admin/LiveActivityStream.tsx) |
| RPC contract | [staffVisitors](../src/lib/staffVisitors.ts), [Expected visitors migration](../supabase/migrations/20261113090524_lobby_expected_visitors.sql) |
| Regression coverage | [Staff visitors SQL](../tests/backend/staff-visitors-sql.test.ts), [Activity Stream](../tests/frontend/activity-stream.test.ts) |

## Verification

- Fresh handoff checks passed `npm run lint`, `npm test -- --test-concurrency=2` with localhost access (**591 passed, zero failures or skips**), `npm run build`, and `git diff --check`. The sandboxed test attempt failed on localhost fixtures. Vite reported its existing large-chunk and mixed-import warnings.
- The implementation session’s synthetic browser fixture verified department filtering, combined text search, and tile rendering. Its local database fixture verified one expected visitor for an assigned Lobby Officer, zero for an unrelated officer, and a drop to zero after checkout with the arrival still in history.

## Pending hosted rollout

1. Identify the isolated staging project or branch and confirm it has a reviewed active visitor map. The earlier read-only preflight found one connected Supabase project without a staging branch or active visitor map release. Recheck the target state and ledger before applying SQL. The [migration history](../supabase/migrations/README.md) maps some hosted prerequisite versions to different local timestamps.
2. Reconcile the pending migration bodies with the target and apply missing changes in this order. The staff arrival destination migration also replaces `staff_visitor_inbox_v1`, so it goes before Expected visitors when both are needed.
   - [Visitor lifecycle consistency](../supabase/migrations/20261111090000_visitor_visit_lifecycle_consistency.sql)
   - [Visitor SOS notifications](../supabase/migrations/20261111100000_visitor_sos_notifications.sql)
   - [Staff arrival destination](../supabase/migrations/20261111110000_staff_arrival_destination.sql)
   - [Expected visitors](../supabase/migrations/20261113090524_lobby_expected_visitors.sql)
3. In staging, check in a synthetic visitor to a facility assigned to one disposable Lobby Officer. Confirm that officer sees the arrival and the count increase, and that an officer assigned elsewhere sees neither. Exercise the Department filter with a matching text query and mark the arrival read. Confirm read state leaves the count intact. Close the visit and verify the count returns to zero after refresh or polling while the historical arrival remains.
4. Record staging results before proceeding with production rollout and smoke testing. Hosted migrations and staging acceptance are still pending for this feature.

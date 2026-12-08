# Camp-Navi

Camp-Navi is an outdoor wayfinding and visitor-management web application for Camp Crame. Authorized civilian visitors find public facilities, follow approved walking routes, and complete their visit. Administrators maintain the network and review visitor activity.

## Current project references

- [Product purpose and scope](PRODUCT.md)
- [Current delivery plan](docs/PROJECT_DELIVERY_PLAN.md) — the active task order and release criteria
- [Design rules](DESIGN.md)
- [Engineering instructions](AGENTS.md)
- [Database migration order](supabase/migrations/README.md)
- [Campus source evidence](docs/CAMP_CRAME_CAMPUS_PATH_NETWORK_2026-10-21.md)

Technical evidence records describe their dated observations. Their historical test counts and deployment observations are not current release approval.

## Local setup

Use Node.js and npm. Install the locked dependencies:

    npm ci

Configure a local environment using [.env.example](.env.example). Keep server credentials out of frontend variables. Start the application:

    npm run dev

Use the local URL printed by the server. The Express server serves the Vite development application and API. A production build uses:

    npm run build
    npm start

The application uses React, TypeScript, Tailwind CSS, MapLibre GL, Express, WebSocket, and Supabase/PostGIS.

## Application entry points

- The landing page provides visitor and administrator entry.
- /scan opens visitor onboarding. Real visits require the configured identity, registration, QR/session, and backend services.
- /camp-map opens the published public network.
- Map Builder is inside the administrator dashboard. Its current component is src/components/network/NetworkMapBuilder.tsx.
- Signed-in visitor navigation uses src/components/civilian/CivilianNetworkScreen.tsx through the existing visit/session wrapper.

Development previews can use the working network. Operational civilian navigation uses the published public network and server-authoritative routing. An unavailable map must show an honest recovery state.

## Administrator authoring

Sign in through Supabase Auth with the administrator role in trusted app metadata. Work in the current network builder, review facility and entrance access, connect paths, save the cloud draft, test routes, and explicitly make an eligible network available to visitors.

Every account with the trusted `app_metadata.role = "admin"` can list, create, and edit staff accounts in **Profile → Personnel directory**. The server verifies the caller with Supabase Auth for each request. Admins edit their own personal details in Profile. Existing accounts with the legacy Superadmin flag already have the Admin role and can continue signing in.

For one-off provisioning, use `npm run admin:create` with the server-only `ADMIN_PROVISIONING_ENABLED=true`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD` environment variables. Keep the password out of source control. The legacy demo sign-in name `superadmindemo` resolves to `superadmindemo@campnavi.local`. Other accounts use their full email address. Existing passwords are preserved unless `ADMIN_RESET_PASSWORD=true` is explicitly set.

Gate and lobby officers use Visitor Map, Analytics & Activity Stream, and the GPS Simulator under Map Builder. Their simulator uses the published visitor map. The Personnel directory, map gallery, and editor require the Admin role.

Device recovery, portable JSON exports, cloud saves, and visitor publication have distinct meanings. Existing drafts must not be replaced by a proposal without the explicit import/expansion workflow.

Map versions are visible to every signed-in administrator. Cards show the owner, last editor, and the current account's access. Owners and invited collaborators can save edits; other admins open a separate view-only preview. Owners manage collaborators by registered admin email and retain publishing, archive, and restore permissions. Saving uses revision checks, so a conflicting edit must be refreshed or saved as a separate version. The database enforces these permissions independently of the UI.

Map Builder stays in the version gallery until a saved version has verified editing access. Create a named version successfully or open a version you own or collaborate on to enter the editor; an unnamed local draft cannot unlock it. Viewers can request editing access from the map preview. Owners review pending requests in Collaborators, with a pending count on their version cards. Requests grant no permission until approval, and duplicate pending requests are combined. Check access in the preview, then close it to refresh the gallery after approval. Requests are stored inside the existing Supabase project and do not send email or use a paid notification service.

Operational administrator and civilian maps start in satellite view. Map Builder and its saved-map previews start in 2D; background and tilt controls remain available.

Activity Stream and Analytics share a selected Philippine calendar date and a daily summary of retained events. Activity Stream lists visitors linked to the loaded events for that date and keeps the event log below the visitor table. Select a visitor's name or GPS marker to open the submitted credentials when your role has access. Event search and filters affect the event log and its export. The daily totals count all pages. Live occupancy and notices show the current snapshot. New and edited administrator accounts use a modal form.

### Admin password recovery by email OTP

Select **Forgot password?** in the admin sign-in card, enter the account's registered email, verify its six-digit recovery code, and choose a new password. This is password recovery, not MFA on ordinary sign-ins. Admin accounts are eligible. The recovery endpoints never create an account or return an admin access/refresh token to the browser.

Recovery opens a focused panel with six visual code slots backed by one native input. The first complete entry verifies automatically; after a failure, use **Verify code again** to retry intentionally. Full-code paste, leading zeros, native autofill hints, keyboard focus, server retry delays, and reduced-motion preferences are preserved. WebOTP/SMS access is not used for this email flow.

Before enabling operational email delivery:

Deployment budget: use only the existing Supabase plan and a free SMTP allowance or an existing mailbox's SMTP service. Do not purchase a domain, enable paid overages, or upgrade a service for this feature. Stop at the free sender's quota; confirm its limits before configuring it.

1. Configure a custom SMTP sender in Supabase **Authentication → Email → SMTP Settings**. The default sender is restricted to project-team addresses and is for testing.
2. In **Authentication → Email → Templates → Reset Password**, paste `supabase/templates/admin-password-recovery.html` as the email body, and in **Authentication → Email → Templates → Reauthentication**, paste `supabase/templates/staff-reauthentication.html`. Both use `{{ .Token }}` instead of `{{ .ConfirmationURL }}`; keep recovery and verification links out of these templates so password resets and in-profile password changes on Vercel or production always deliver a six-digit OTP code rather than a redirect link. These templates are project-wide and affect all password-recovery and reauthentication emails.
3. Configure email OTP length to **6** and email OTP expiry to **600 seconds**. Check other email-auth flows before changing these project-wide settings. The server independently expires an initiated recovery after 10 minutes and its verified reset authorization after five minutes.
4. Give every operational admin a real, controlled mailbox. `admin@campnavi.local` and `superadmindemo@campnavi.local` cannot receive mail. The demo alias is still tied to its original address; updating that account's email requires updating the alias mapping too.

The server exposes POST `/api/admin/password-recovery/request`, `/verify`, `/reset`, and `/cancel`. It uses an HttpOnly, SameSite=Strict cookie (Secure in production), rotates it after verification, limits sends per IP/email, and permits five code attempts per recovery. Verification uses a separate Supabase client per attempt; the shared service client never adopts a recovery user's session. Password updates recheck the current trusted admin role and email, and consume the authorization once successful. Responses and logs exclude codes, passwords, and Supabase sessions.

Recovery state and rate limits are process-local, matching the existing single-server deployment: restarts expire pending recoveries. Use one server or sticky routing; a multi-replica deployment needs a shared store and shared throttling before enabling this flow. Successful resets request global Supabase session revocation; refresh sessions are revoked, but already-issued access JWTs can remain valid until their expiry. This feature does not claim immediate invalidation of those JWTs. Test actual inbox delivery and confirm old-password rejection/new-password sign-in with a designated test account before rollout.

### Admin email changes

**Your profile → Change email** uses Supabase Auth to send a verification code to the current and proposed addresses. The account and directory show the new address after Supabase confirms the change. Keep **Secure email change** enabled and install `supabase/templates/staff-email-change.html` as the **Change email address** template. Use the same six-digit OTP settings and SMTP delivery as password recovery. Verify both inboxes using a designated staff test account before rollout. Accounts with `@campnavi.local` addresses require an administrator to assign a deliverable email before they can use self-service verification.

The generated campus network is a proposal from retained source data. It does not certify pedestrian permission or physical entrances. Authorized field review is required before operational publication.

## Backend and operational configuration

Follow the migration README for the recovered baseline and ordered forward migrations. The schema bootstrap is for a fresh database; it must not be replayed over a populated deployment.

Civilian onboarding uses Supabase Anonymous Sign-Ins and bounded visitor sessions. Configure the providers and secrets described by the environment example and operational records. Real telemetry uses device fixes; a gate fallback is not a live visitor position.

The server publishes sanitized live-feed data to authorized administrators. Run the process-local retention scheduler on one designated long-lived server. Stored visits and media follow the approved retention policy.

The admin map marks a visitor **Stationary** after continuing GPS observations stay within 20 metres of the same anchor for at least 5 minutes. Moving outside that radius, a GPS-report gap over 150 seconds, or leaving the live feed resets the observation window. Old or missing GPS reports never imply stationary movement. This indicator uses one in-memory anchor per live visitor while the server observes the admin feed; server restarts and new server instances require a new observation window. It adds no database history or paid service.

## GIS source and local verification tools

The retained source snapshot and attribution are documented in [scripts/fixtures/README.md](scripts/fixtures/README.md). Rebuild the proposed campus snapshot with:

    node --import tsx scripts/generate-crame-campus-network.ts

Local PostGIS tooling is available through docker:up, docker:wait, and docker:down. Confirm its target before running database verification tools. Maintained scripts include navigation/PostGIS verification, load testing, and backup/restore rehearsal.

## Required checks

    npm run lint
    npm test
    npm run build

Source and automated checks do not replace hosted access-policy verification or physical-phone field acceptance. The current delivery plan records those remaining requirements.

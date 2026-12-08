# Development map presentation deployment — 2026-10-15

## Authority and scope

The user confirmed `campNaviProject` (`gzfugtvtxoqerfauurod`) is development,
authorized map testing and requested the presentation API repair. The connected
Supabase integration verified this exact project was `ACTIVE_HEALTHY` before
writes. Production, visitor data, runtime secrets and Storage objects were not
changed. No bootstrap, reset, ledger repair or broad migration push was run.

## Preflight and dependency decision

The remote ledger contained 16 migrations through Cycle 7. Cycles 9–11 and the
presentation/alignment columns were absent. The existing V1 read/create/validate,
publish/activate/rollback functions were present. Map tables have RLS; administrator
policies use `app_metadata`, with SELECT and UPDATE policies. The published-canvas
trigger compares every field except `is_active`, protecting added metadata too.

The earlier visitor-access, two-role normalization and restricted-zone-lockdown
migration names are absent from this ledger. They were not silently replayed:
they change visitor/session behavior and are not SQL dependencies of Cycles 9–11.
The current restricted-zone SELECT policy already requires authenticated admin
`app_metadata`; no civilian read policy was found. These observations do not
certify full operations/privacy readiness. Review those missing migrations and
actual grants in Phase 9 before deploying the updated visitor server to production.

The historical README's blanket prerequisite was narrowed for this development
API repair after checking actual objects and policies. It is not a waiver of the
later security/session deployment gates.

## Applied forward migrations

Each existing local SQL body was applied through the authorized migration tool.
Supabase assigned execution-time versions; local migration filenames were kept.

| Local version / migration | Recorded remote version |
|---|---|
| `20261012000000_cycle_9_map_presentation` | `20261015030954` |
| `20261013000000_cycle_10_admin_builder_presentation` | `20261015031000` |
| `20261014000000_cycle_11_campus_alignment` | `20261015031451` |

The first Cycle 11 request returned an expired integration request-state error.
The ledger and catalog confirmed it had not applied. One normal retry succeeded;
the final ledger contains exactly one entry for each of the three migrations.

Local SHA-256 at deployment:

```text
Cycle 9   7743F10931003786B94B47534F6BECB9AAF60BE54012EBD100BA4B14C645D800
Cycle 10  A3C32C87C7F984DC58AF7C4798210874C91852E3DFF86AB01B1AD408F0D75449
Cycle 11  C3B8D1D43C6175434649DA48A187A66FFCD224C92AD072E79E8D66B32873E070
```

Do not blindly run `db push`: reconcile this documented version mapping and the
older Cycle 6/7 mapping first. Do not rename files or mark unapplied SQL as applied
to hide differences. Recovery is to retain the additive columns and use the prior
frontend; no column deletion, map reset or destructive contraction is required.
The fingerprints below are change-detection evidence, not a full backup.

## Real verification

- Public and server HTTP calls to `get_active_map_layout_with_presentation_v1`
  return 200; both pass the actual civilian DTO parser, with version 70, standard
  presentation and three destinations. The admin presentation read returns 200
  and passes the actual admin DTO parser. Version 70 correctly has no optional
  calibration; no synthetic calibration was attached to it.
- Presentation and alignment constraints are validated. All added functions are
  SECURITY INVOKER with a fixed empty search path. Anonymous callers can execute
  the public read, not administrator read/create RPCs.
- [Rollback-only development acceptance](../verification/map_presentation_development_acceptance.sql)
  runs the current reference factory's GeoJSON against real deployed functions,
  PostGIS/pgRouting and RLS. All nine grouped checks pass: metadata validation,
  rejection of a civilian's user-editable admin claim, anonymous RPC grants,
  authenticated-admin calibrated save/readback, legacy metadata inheritance,
  inactive publication/topology, published immutability, anonymous active read
  with six destinations, and exact original-payload restoration through rollback.
- Role/claim simulation is SQL authorization evidence, not an actual browser
  login. The test reuses an existing storage-path reference and does not test an
  upload. Publication and activation occur only inside the rolled-back transaction;
  no other client sees a committed active-version change.
- The first persistence attempt exposed `23514`: ordinary facility label points
  incorrectly carried `facility_building_code`, while the deployed
  `locations_facility_entrance_link_check` permits building links only on entrance
  points. The reference factory was corrected, without relaxing the constraint.
  Its updated regression assertion failed before the fix and passes afterward.
- After rollback: active version 70; eight published canvases and one preexisting
  draft; zero persisted acceptance canvases. Sequences may advance despite rollback.
  Legacy public payload MD5 remains `8e1f4dfe8ec520b99a6c50c7f516556d`.
  All prior canvas metadata, excluding the two additive columns, retains MD5
  `f9ff82c5f6102ea4c4fbbbfb6df65a01`.
- Security and performance advisors have identical findings before and after:
  33 security findings and 39 performance findings, with zero new findings.
  Existing warnings are not certified safe or cleared by this repair. Review
  [anonymous-executable definer functions](https://supabase.com/docs/guides/database/database-linter?lint=0028_anon_security_definer_function_executable),
  [authenticated-executable definer functions](https://supabase.com/docs/guides/database/database-linter?lint=0029_authenticated_security_definer_function_executable),
  [anonymous-policy warnings](https://supabase.com/docs/guides/database/database-advisors?queryGroups=lint&lint=0012_auth_allow_anonymous_sign_ins),
  [leaked-password protection](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection),
  [foreign-key indexes](https://supabase.com/docs/guides/database/database-linter?lint=0001_unindexed_foreign_keys)
  and [RLS initialization](https://supabase.com/docs/guides/database/database-linter?lint=0003_auth_rls_initplan)
  in the operational review. No access control was weakened to quiet advisors.

Local verification after the reference correction: TypeScript and frontend/server
production builds pass. The full regression suite has 227 tests: 225 pass in the
sandbox, and two health-route tests encounter loopback `EACCES`; both pass in an
approved isolated rerun. The five reference tests pass again after the final test
typing adjustment. Production assets contain no reference dataset markers.
Whitespace checks pass; existing mixed-import/chunk-size build warnings remain.

## Remaining acceptance

The actual developer-facing reference loader remains available in Map Builder's
More menu. No reference PNG upload or persistent reference draft was performed
by the agent. Browser observation remains denied by the normal origin gate.
All Phase 7/8 browser cases remain Not run, including actual upload/save controls,
layout, focus, mobile rendering and network recovery. Phase 9 and production
rollout remain pending; technical SQL proof does not close those UI cases.

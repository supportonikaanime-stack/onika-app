# OnikaAnime rebuild

## Product scope
Rebuild all existing user-facing areas: home, catalog/search/filters, anime details, seasons/episodes, playback, continue watching/history, profile, library, schedule, shop/inventory/equipment, XP/achievements, friends/community/comments, notifications, and settings.

## Target architecture
- Next.js App Router, React, TypeScript, Node.js 22+.
- Feature-oriented modules with typed domain boundaries.
- Supabase Auth for identity; server-only database access for privileged operations.
- Existing API compatibility maintained during migration; new endpoints are versioned.
- Responsive dark anime-first UI based on the supplied OnikaAnime reference, with accessible keyboard/focus states and mobile-first player controls.

## Migration safety
- Keep the current production frontend and API intact during development.
- No destructive schema changes to production.
- Create additive, reversible SQL migrations; verify row counts and foreign-key relationships before and after backfill.
- Preserve auth user IDs and all profile, inventory, XP, social, library, and playback records.
- Switch traffic only after smoke, integration, and cross-device tests pass; keep rollback path.

## Delivery sequence
1. Inventory current UI routes, API contracts, database schema, RLS policies, and external dependencies.
2. Establish typed app shell, design tokens, navigation, auth/session boundary, and CI.
3. Implement catalog/details/player and robust playback progress sync.
4. Implement profile/library/shop/XP/social/schedule/notifications/settings.
5. Add data migration, security audit, E2E tests, and staged deployment.

## Acceptance criteria
- Existing accounts can sign in without account recreation.
- A playback position saved on one device appears on another and never regresses due to stale writes.
- Every feature has loading, empty, and error states.
- RLS and server authorization prevent cross-user reads/writes.
- No production data is dropped during migration.

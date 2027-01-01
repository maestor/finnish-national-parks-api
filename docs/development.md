# Development Notes

## Local Workflow

Current local workflow:

```sh
npm install
npm run db:migrate
npm run import:parks
npm run import:special-parks
npm run import:special-parks -- <special-park-slug> [<special-park-slug> ...]
npm run park:move-visits -- (--from <source-slug> | --visit-id <visit-id>) --to <target-slug> [--dry-run]
npm run park:logo -- <park-slug>
npm run db:backup
npm run db:verify-backup -- <local-backup.db>
npm run verify
npm run dev
```

`npm run dev` and `npm run start` use the local Node server entrypoint at `src/local-server.ts`.
The Vercel deployment entrypoint is `src/index.ts`, which default-exports the Hono app and keeps a direct `hono` import so Vercel can auto-detect the project as Hono.
Do not add direct `hono` imports to `src/app.ts` or other non-entry modules just for types or helpers. Vercel can mis-detect those files as the entrypoint, then fail deployment because they do not default-export the runnable server.
The deployment guardrail test for this lives in `tests/integration/vercel-entry.integration.test.ts`. Keep it updated whenever the runtime entry shape changes.

## Coding Conventions

Use [Clean Code for TypeScript](../.agents/skills/clean-code-typescript/SKILL.md) when writing, refactoring, or reviewing TypeScript. Start at a real call site, make domain intent clear in names and types, and keep reads, writes, and failure handling visible. Reuse the project's Zod schemas where they validate external inputs, and preserve the [API contract](#api-contract) and behavior callers rely on during local refactors.

## Runtime Requirements

- Node.js 26.x. GitHub Actions uses the same `.nvmrc` as local development.

## Backfill Park Featured Images

Run against the database configured by `DATABASE_URL` and, for Turso, `DATABASE_AUTH_TOKEN`. All migrations must already be applied; the command reports pending migrations without applying them, including in preview mode.

```sh
npm run park:backfill-featured-images -- --dry-run
npm run park:backfill-featured-images
```

The preview lists the parks and image IDs that would be selected without changing data. The normal command fills only parks with no stored featured-image selection and at least one photo from a published visit. It chooses the first photo in the admin picker's order: visit date descending, visit ID descending, image display order ascending, then image ID ascending. Newer visits without photos do not prevent an older photo from being selected. Hidden parks are eligible as in admin editing; their public visibility stays unchanged. Existing selections are preserved even when their source visit has since been withdrawn.

The backfill reads image metadata only, requires no storage credentials, and saves all selections with one public visit-data version bump in a transaction. A failure rolls back the entire write. Reruns skip filled parks and leave the cache version unchanged when no parks need a cover.

The output lists affected slugs. After applying, expire those frontend `public-park:{slug}` caches using the UI's authenticated public-cache revalidation flow with `parkSlug` and `expireImmediately: true` to show the photos immediately. The command updates API ETags but does not call the UI or clear its caches itself.

## Additional Visit Areas and Trails

Migration `0057_visit_additional_locations.sql` copies each nonblank visit
`route` value to one `additionalAreas` entry. It preserves punctuation and
includes draft and published visits. The existing linked assignments stay
attached. The normal migration runner performs the backfill once.

Visit create and update requests accept ordered `additionalAreas` and
`additionalTrails` arrays. Each accepts up to 50 names of up to 80 characters.
The API trims names and preserves the first occurrence of duplicates. Omit a
list to leave it untouched on update or send an empty array to clear it. These
names are stored with the visit and do not create catalog entries or map
associations. Visit reads, including itinerary and timeline projections, expose
both lists. Review shares keep the values in their saved snapshots.

The deprecated `route` property mirrors the first additional area for older
clients. A legacy write can change that first name while keeping the rest.
Apply the migration and deploy the API before the UI. Expire the frontend
`home-summary`, `public-visits`, `public-park-details`, and
`public-trip-details` tags when rolling out the UI.

## Merge Linked Trails

Use this maintainer command for two OSM-backed linked trails representing one route. Set `DATABASE_URL` and optional `DATABASE_AUTH_TOKEN` deliberately, apply migration `0051_trail_merges.sql` separately, and back up the intended database before applying. The command checks all pending migrations and never applies them, even during preview.

```sh
npm run trails:merge -- --from osm-relation-1730725 --to osm-relation-10745415 --dry-run
npm run trails:merge -- --from osm-relation-1730725 --to osm-relation-10745415

npm run trails:merge -- --from osm-relation-10766319 --to osm-relation-11924473 --name "Storträskin reitti" --dry-run
```

Preview changes nothing. Review the destination name/slug, contributing OSM relations, moved/shared visit-link counts, extra pinned areas, combined unique mapped-line length and cache slugs. Omit `--dry-run` to apply. Without `--name`, the destination keeps its name and slug; with it, the same normalization as ordinary park editing generates a slug (`Storträskin reitti` → `stortraskin-reitti`). A collision with any other retained catalog row aborts the whole transaction; no numeric suffix is invented. The destination ID stays unchanged.

Both inputs must be active OSM-backed area members sharing an effective active parent area. Hidden standalone pages (`removed=true`) are normal for linked trails. Direct source-owned park visits, explicit destination exclusions of source areas, and invalid/degenerate line geometry block the merge. LIPAS, mixed-source, standalone and [selected snapshot](importing.md#selected-linked-trails) merges are not supported.

Apply combines the original map lines without inventing connections. Coincident lines are measured once; the result is not an ordered itinerary distance. The first merge replaces component-reported length with the measured combined length; later administrator length edits (including clearing it) survive source refresh and additional merges. Memberships from both trails are pinned on the destination before visit assignments move. Draft and published assignments transfer, shared assignments collapse, and all unrelated assignments, visit rows, free-text route descriptions, photos and trip associations remain intact.

The original source row remains inactive and hidden with its OSM identity. The destination name and slug survive OSM refreshes. An unmerged source can later join an existing destination group; a group cannot itself be absorbed. Repeating the same request, including its original destination slug after renaming, is a no-op through merge audit metadata; this does not create public URL redirects. A different name or a request slug reassigned to another row is rejected. Use the ordinary editor for later name changes. There is no automatic unmerge; recovery requires a reviewed backup.

After applying, immediately use the UI's full cache clear or authenticated public-cache revalidation for **every printed slug**, including parent areas and old/new destination slugs. The command bumps the API public-data version but does not contact the UI or invalidate its Next.js caches. Offline storage policy is unchanged. See [OSM refresh behavior](importing.md#merged-osm-trail-refresh).

## Security And Sustainability Baseline

- Route naming is not the auth policy. Catalog and visit `GET` data is public from an end-user perspective when accessed through the Reissuvihko UI, but the backend remains a separate API boundary: frontend-facing `/api/*` routes generally require the server-side API key outside localhost when `API_KEY` is configured, including `GET /api/year-review/shares/:shareId` for server-rendered share pages.
- `GET /health`, `GET /openapi.json`, `GET /assets/logos/*`, and `GET /assets/media/*` are the anonymous backend reads today. `/auth/*` is anonymous login control flow, not anonymous data access. The public UI can expose catalog and visit data without login because it calls the backend through its server-side API-key boundary. Do not describe other backend routes as anonymously public unless middleware and tests prove that policy.
- Do not expose the shared `API_KEY` in browser-delivered code.
- All write routes and `/api/admin/parks/*` management reads require an admin session and private/no-store responses.
- When adding or changing an env var, update `src/env.ts`, `.env.example`, `README.md`, and the relevant docs in the same change.
- Treat direct uploads as a storage-cost surface: enforce size and content-type limits against the actual stored object, not only the client request.
- Planner request limits count the actual request stream before OpenAPI JSON validation. Storage reads use explicit byte ceilings and finite deadlines; callers must pass an appropriate bound instead of reading unbounded object bodies.
- Keep browser uploads staged and server-finalized: decode with a bounded pixel budget, normalize orientation and metadata, and publish distinct full/thumbnail objects. Do not treat browser preprocessing or a declared MIME type as a trust boundary.
- Prefer owned data and cached verification over new live third-party request-path dependencies.
- For high-risk production changes, check available recovery points in Turso. A manual `npm run db:backup` downloads a fresh replica and uses the Turso sync quota.
- Use `npm run db:verify-backup -- <local-backup.db>` to test that a downloaded backup restores into a temporary local database without reading production configuration. The complete drill and outstanding operator controls are in [docs/recovery.md](./recovery.md).
- Keep the current hardening priorities in [docs/security.md](./security.md).

## Resource Baseline

Run `npm run test -- tests/integration/resource-baseline.integration.test.ts` to reproduce the
deterministic O4 baseline. The test seeds 20 synthetic parks, a 20-visit trip, and a 13-image
gallery, finalizes deterministic generated images through the direct completion path, and measures
public JSON bytes, ETag-hit query counts, gallery-page query counts, and persisted derivative bytes
through the real Hono boundary. The first detailed fixture currently measures 772,939 B full and
67,259 B thumbnail output; the test asserts the real 2,560 px / 480 px dimension bounds and a
150 KiB thumbnail ceiling. The absolute budgets live next to the fixture; a deliberately reused
full image fails the derivative assertion. Browser request and transfer measurements require an
authorized production-mode runtime and are tracked separately from this CI gate.

## Branch And PR Workflow

- Plans and prototypes confined to the shared, untracked Reissuvihko Plans vault do not enter the Git workflow: leave the current branch unchanged, even on `main`, and review the artifacts directly.
- Create a dedicated branch for repository changes, including tracked documentation or agent instructions: `feature/<name>`, `bugfix/<name>`, `chore/<name>`, `docs/<name>`, etc.
- If you are currently on `main`, create or switch to the correct work branch before editing repository files, running write-capable fixers against the repository, or staging changes.
- Before the review pause on implementation work, finish the focused verification needed for the touched behavior, including closing obvious branch-coverage gaps in new routes, upload flows, and other conditional workflows. Save the full `npm run verify` gate for after user acceptance, but do not treat that final run as the first time uncovered branches are discovered.
- After the review pause, treat a brief approval such as `done`, `looks good`, or `approved` as permission to continue the remaining PR-ready workflow steps unless the user explicitly asks to stop before verify, commit, or push.
- Push the branch and provide a compare link and PR notes for a pull request against `main`. The user creates the PR; agents never open or submit it.
- Ensure focused verification is complete before requesting review, then run and pass `npm run verify` after user acceptance and before the PR-ready handoff.
- User review and explicit acceptance are required before merging.
- Do not push directly to `main`.

### Paired UI/API changes

- The companion frontend repository is [finnish-national-parks-ui](https://github.com/maestor/finnish-national-parks-ui). Keep the backend contract source, generated OpenAPI, runtime handlers, and integration tests aligned here before updating frontend consumers.
- For breaking changes, coordinate API and UI promotion and expire affected frontend caches after deployment. API ETags validate upstream responses, while Next.js cache expiry is owned by the UI.
- For cross-repository work, use matching branch suffixes but separate Git histories, commits, and pull requests. Run focused checks during implementation, pause for review, then run `npm run verify` after acceptance in each affected repository. Cross-link dependent pull requests and document merge order.

## Environment

Copy `.env.example` to `.env` and adjust as needed:

```sh
cp .env.example .env
```

The `.env` file is loaded automatically on startup — no manual `export` needed.

Available variables:

```sh
API_KEY=your-local-dev-key
DATABASE_URL=file:./data/local.db
DATABASE_AUTH_TOKEN=
PORT=3004
PUBLIC_API_BASE_URL=

# Google OAuth (optional — only needed for control-panel login)
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
GOOGLE_REDIRECT_URI=
AUTH_JWT_SECRET=change-me-to-a-long-random-string
AUTH_COOKIE_NAME=__session
LOCAL_AGENT_AUTH_ENABLED=false
FRONTEND_URL=http://localhost:4300

# Geoapify trip planner (optional — only needed when testing the route planner backend)
GEOAPIFY_API_KEY=

# Cloudflare R2 (optional — needed for visit images, trip-stop images, and park media)
# The bucket can stay private. PUBLIC_API_BASE_URL enables stable public media URLs
# through this API; local development falls back to presigned read URLs.
R2_BUCKET_NAME=
R2_ENDPOINT=
R2_ACCESS_KEY_ID=
R2_SECRET_ACCESS_KEY=
MEMORY_STORAGE=false
```

All variables are optional for local development — sensible defaults are built in. `API_KEY` is only required if you want to test authenticated access locally; localhost requests bypass auth even when it is set.
The importer's LIPAS source URL and supported type-code list are internal configuration rather than `.env` settings.

OAuth routes (`/auth/google*`) are available when `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `AUTH_JWT_SECRET` are all provided.
`GOOGLE_REDIRECT_URI` is optional and only needed when the public OAuth callback is exposed through a frontend proxy or rewrite instead of the API domain itself.
`GET /auth/google` accepts optional `returnTo` (up to 2,048 characters) for a public path on `FRONTEND_URL`, including query and fragment. The API owns its ten-minute `__oauth_return` cookie and validates it again at callback, so direct API callbacks and frontend-proxied callbacks both redirect immediately to that page after normal Google-token and database-allowlist verification. A login without a return path clears a previous destination and ends at canonical `/hallinta`; errors keep the existing login-error redirect. The UI normalizes legacy public paths before forwarding them. Deploy this additive API contract before the matching UI change, then regenerate the UI API types. Local API/UI ports share the `localhost` cookie host; deployments with separate hosts need the configured frontend callback so OAuth cookies stay on the callback host.
For AI-agent work against a local admin UI, set `LOCAL_AGENT_AUTH_ENABLED=true` in the local API, then open `http://localhost:4300/auth/dev-login` through the paired UI. The backend creates a normal 24-hour admin session for a synthetic local identity and redirects to `/hallinta`; no admin row or Google account is created. The endpoint is loopback-only, the local server binds to `127.0.0.1`, and Vercel rejects the setting. Enable it only when the local API is connected to a development database that is safe for agent edits.
`POST /api/trip-planner/suggestions`, `POST /api/trip-planner/search`, and `POST /api/trip-planner/nearby` are available whenever the app boots with a database, but all three return `503` until `GEOAPIFY_API_KEY` is configured. `GET /api/trips/slug/:slug/route` also depends on that key when a trip has enough stored waypoints to build a route.
Keep `GEOAPIFY_API_KEY` server-side only. The browser-facing UI should go through the frontend server proxy and the existing backend API-key boundary.
Trip planner request admission and provider reservations are separate shared libSQL/Turso controls. Suggestions allow 30 requests per client per minute, route and nearby searches allow 5 requests per client per minute, and a provider-wide daily ceiling is configured with `GEOAPIFY_DAILY_REQUEST_LIMIT` (default 3,000 credits). Every uncached or new in-flight Geoapify attempt reserves its conservative work-unit cost immediately before the upstream request; cache hits and in-flight followers reserve nothing. Public trip reads do not consume the per-client request bucket, but cold route construction is still bounded by the provider ceiling. Requests over the 16 KiB planner JSON body limit return `413`; exhausted budgets return `429` with `Retry-After`. The UI proxy counts streamed bytes before buffering and supplies the API with a server-issued opaque planner client ID.
For the current trip-planner search heuristics, start-zone behavior, and tuning definitions, see [docs/trip-planner.md](./trip-planner.md).

Turso/Vercel deployment variables should use the same names where possible:

```sh
DATABASE_URL=libsql://...
DATABASE_AUTH_TOKEN=...
```

Vercel guardrails in this repo:

- `API_KEY` is required on Vercel so API routes are not exposed accidentally.
- `DATABASE_URL` cannot use the local `file:` default on Vercel.
- `MEMORY_STORAGE=true` is rejected on Vercel because it is ephemeral.
- If Google OAuth is enabled on Vercel, `FRONTEND_URL` cannot point at localhost.
- If `GOOGLE_REDIRECT_URI` is set on Vercel, it cannot point at localhost.

The local SQLite/libSQL file and `.env` itself should not be committed.

## Importer Workflow

The importer should:

- Fetch LIPAS sports sites with type codes `103,106,109,110,111,112,4403,4404,4405`.
- Keep only records where `status` is `active`.
- Import new matching LIPAS rows automatically when they appear upstream.
- Import newly discovered parks as removed by default so they stay hidden until an admin explicitly enables them.
- Support `npm run import:parks -- --dry-run` for no-write previews of what the next import would add.
- Print the newly added catalog rows after each import run so changes stay visible without halting the sync.
- Upsert catalog rows by `lipasId`. When a configured special park transfers to its active LIPAS source, replace the source ID in the same transaction while keeping the catalog row and its public name, slug and marker. The import rolls back if both source IDs already exist.
- Upsert normalized catalog types in a dedicated `park_types` table.
- Retain source-active supported trails at any length. Link each area covering at least 10% of measured route length, and preserve administrator length edits. Special-import trails can declare an initial parent. See [trail–area reconciliation](./importing.md#trailarea-reconciliation) and [long trail reimports](./importing.md#long-trails).
- Keep effective or formerly linked trails out of standalone public destinations. Manual inclusion/exclusion overrides survive recomputation, and existing visit history requires an explicit preservation decision before a new conversion.
- Recompute links after LIPAS and special-area imports; use the preview, geometry report, and cache-expiry procedure in [Importing Guide](./importing.md#trailarea-reconciliation).
- Preserve personal visit history during catalog re-imports.
- Preserve manually authored `parks.description` across both LIPAS and special-park imports; this nullable Markdown text has no imported baseline and starts empty for new records.
- Preserve any manually set `parks.removed` flags during catalog re-imports.
- Preserve admin-managed edits to `name`, `slug`, `location_label`, `postal_office`, `postal_code`, `area_km2`, `establishment_year`, `park_url`, and `display_type_name` during catalog re-imports while still refreshing the imported baseline for those fields.
- Refresh destination `parkUrl` values from `https://www.luontoon.fi/resources/sitemap/fi.xml` when the official sitemap contains a matching base destination URL.
- Derive slug, marker point, and bounding box from imported data.
- Store boundary GeoJSON for detail/map-boundary usage.
- Exclude contact email, phone number, and comment text.
- Update import metadata so catalog ETags change when imported catalog data changes.
- Keep non-LIPAS-managed catalog rows outside the normal LIPAS deactivation pass.

The current implementation no longer blocks on raw active-count drift. It imports matching rows, adds newly discovered rows as removed by default, and reports which catalog rows were newly added during the run. Use `npm run import:parks -- --dry-run` when you want the same preview without persisting any catalog or import-run changes.
If a destination cannot be matched from the official Luontoon sitemap, the importer falls back to the normalized LIPAS `www` value for that row.

### Manual Catalog Imports

This repo also supports curated special imports for non-LIPAS parks:

```sh
npm run import:special-parks
```

That command:

- imports curated official geometry into the existing `parks` table
- stores curated rows under the same normalized catalog types used elsewhere in the API, including curated display labels where needed
- marks the rows as not managed by the LIPAS cleanup step, so later `npm run import:parks` executions do not deactivate them

For faster local iteration when adding only a few curated parks, pass one or more special-park slugs after `--`:

```sh
npm run import:special-parks -- loviisan-alakaupunki turunmaan-kalkkilouhokset
```

For the reproducible contributor workflow for curated special imports, source-family selection, and when to prefer local `special://...` GeoJSON, see [docs/importing.md](./importing.md).

### Park Logos

Downloaded source logo PNG files can live under `data/logos/` and stay local because the repository ignores `data/`.

To attach one logo to one existing park row:

```sh
npm run park:logo -- <park-slug>
```

That command:

- loads the current `.env` automatically
- uses `DATABASE_URL` and `DATABASE_AUTH_TOKEN` to target either local SQLite or remote Turso
- first looks for a park-specific `data/logos/<park-slug>.png`
- if no park-specific file exists and the park has a `displayTypeName`, falls back to `data/logos/display-types/<normalized-display-type>.png`
- uploads park-specific files to `logos/<park-slug>.png`
- uploads shared display-type files once to `logos/display-types/<normalized-display-type>.png` and then reuses that same key for every matching park
- stores the logo key plus a logo timestamp on the matching park row so catalog ETags and logo URLs change together

When `PUBLIC_API_BASE_URL` is set, catalog APIs return stable park logo URLs like
`https://api.example.com/assets/logos/<slug>.png?v=<logoUpdatedAt>&policy=2`. Public
visit, trip-stop, trip, review, and park-map payloads likewise use stable URLs under
`https://api.example.com/assets/media/...`. The anonymous asset routes
redirect to a fresh seven-day presigned R2 GET URL, but their
redirect is reusable for only one day. The policy component changes when redirect
caching rules change, so clients with the earlier year-long redirect discover the
corrected URL. The bucket can therefore stay private without a redirect outliving
its target signature. Media redirects are resolved only for currently public database
rows and use `private, no-store`; hidden media returns `404`. Without
`PUBLIC_API_BASE_URL`, local APIs fall back to presigned URLs directly.

## Database

The repository owns the database schema through:

- [src/db/schema.ts](../src/db/schema.ts)
- [src/db/migrations/0000_init.sql](../src/db/migrations/0000_init.sql)

Current table groups:

- catalog types
- imported park catalog rows
- personal visit records
- visit images
- import run metadata
- admin allowlist (`admins`)

Personal data must not be removed by catalog synchronization.
Catalog rows marked with `parks.removed = 1` are intentionally hidden from park APIs and should stay removed across future imports.

### Admin Allowlist

The `admins` table stores an allowed Google email, the explicitly provisioned stable Google `sub`, and the `super_admin` boolean for control-panel access. It contains `email`, nullable `google_sub`, `super_admin` (default `0`), `created_at`, and `updated_at` — names and pictures are not persisted. A row with a null `google_sub` is intentionally not sufficient for normal login after migration `0030_admin_google_sub.sql`.

Super admins can use `GET /api/admin/admins`, `PATCH /api/admin/admins/:id`, and `DELETE /api/admin/admins/:id` to list, change, or remove other admin rows. A super admin cannot change or remove their own row. Removing a row blocks future login; existing stateless sessions expire normally. The same super-admin check protects `POST /api/admin/invitations`.

Migration `0031_admin_invitations.sql` stores only invitation token hashes and migration `0032_admin_super_admin.sql` adds the role flag. Invitations are 30-minute, single-use links; acceptance verifies a signed Google ID token with `email_verified === true`, requires an exact email match, then binds an existing email-only row or inserts a new admin before creating the regular session. The API does not look up Google accounts before acceptance.

For emergency or bootstrap-only operator access, an admin can still be added manually:

```sh
sqlite3 data/local.db "INSERT INTO admins (email, google_sub, super_admin, created_at, updated_at) VALUES ('admin@example.com', '<confirmed-google-sub>', 1, datetime('now'), datetime('now'));"
```

After migration `0032`, promote the first already-enrolled admin with `UPDATE admins SET super_admin = 1, updated_at = datetime('now') WHERE email = 'admin@example.com';`. Keep at least one independently controlled super admin account.

For an existing admin, prefer the invitation flow so the account holder completes Google sign-in themselves. If manual enrollment is unavoidable, independently confirm the Google account and set only that account's stable `sub` in the database. Do not auto-enroll a subject from an email-only match, and do not copy the real identifier into tickets or logs.

Local development should use a file database. Production should target Turso with the same Drizzle schema and libSQL client path.

### Manual Turso Backup

When `.env` points `DATABASE_URL` at a remote Turso/libSQL database and includes `DATABASE_AUTH_TOKEN`, you can pull a local backup into this workspace with:

```sh
npm run db:backup
```

Backups are written to `data/backups/` with a timestamped filename and are not committed because the repo already ignores `data/`.

You can append a short label when you want to mark why the backup was taken:

```sh
npm run db:backup -- before-import
```

## API Contract

- Visit writes accept optional `trailIds` (positive IDs, at most 500; duplicates deduplicated). Only effective trails of the visit's own park may be attached; omission preserves assignments on PATCH and `[]` clears them. Responses include lightweight `trails` (`id`, `name`, `slug`), with the contract optional during cached-response rollout. Assignment writes and validation are transactional and leave `route`, coordinates, trip stop order and route-cache rules unchanged. `GET /api/admin/parks/:slug/visit-trails` returns private/no-store choices, including effective membership independently of map geometry; standalone trails return an empty list.
- Visit-trail assignments use cascade cleanup on visit deletion and database guards against unlinking used memberships or moving a visit to a park without those trails. Saving assignments pins their memberships with an inclusion override so LIPAS/OSM geometry reconciliation cannot remove them. `DELETE /api/admin/parks/:slug/trails/:trailId` returns private/no-store `409` with `code: TRAIL_HAS_VISITS` and blocking visit IDs/dates for this park, covering both drafts and published visits. Detach every blocking assignment before retrying. API migration/deployment precedes UI rollout; immediately expire public park detail caches on rollout and after assignment edits.

Park-area membership is created by catalog imports or an admin action. Use the private
`/api/admin/parks/:slug/subareas` and `/subarea-candidates` reads and
`PUT`, `DELETE` or `PATCH /api/admin/parks/:slug/subareas/:areaId`. PATCH
requires `{ "isRestStop": boolean }` and changes only the membership's
Taukopaikka designation, including when visits reference it. Active areas can
belong to one main park and can occupy one role at a time. The API reports
blocking draft and published visits in a private `409` response. Membership
suppresses standalone publication. On unlink, the saved visibility preference
applies again. Imports preserve that preference and existing membership. An
admin unlink excludes that area from automatic linking until an admin links
it again. Source retirement keeps historical assignments.

Visit writes accept optional `areaIds`. Omitting the field preserves existing
assignments and sending an empty array clears them. New assignments require
active members of the visit's main park. Assignments and visit writes share a
transaction, and SQLite guards protect membership, direct visits and visit
moves. Visit deletion cascades to assignments. Public and admin visits,
timeline, home, trip and newly generated reviews use lightweight `areas`
references. Published review snapshots retain their saved references until
refreshed or republished.

The boundary-enabled park response includes `linkedAreas` polygons, formatted
addresses, sizes in square kilometres, official URLs and `isRestStop` for active
members. Regular areas sort before rest stops, then by name and ID. These fields
contribute to the parent ETag. Older cached responses can omit the
address, size and URL. Admin edits to these fields revalidate the parent's park
detail. Linked subareas are excluded from
standalone detail, weather, protected media, the catalog, map, search results,
home counts, and trip-planner candidates. The combined search index lists
active linked area names under the public parent. Admin detail returns the
parent as `mainPark` in a private response, and the admin visibility response
lists active linked areas under `linkedAreas`. The visit choices request also
returns linked areas so saved inactive selections remain detachable. Deploy
migrations 0054 and 0055 and the additive API before the UI. Expire the relevant parent,
member, visit and trip caches through authenticated UI revalidation after
membership, assignment or name changes.

The API uses Zod schemas as the contract source of truth. `GET /openapi.json` serves
OpenAPI 3.1.2 through Hono's `doc31()` generator so the published schemas use
OpenAPI 3.1 semantics, including JSON Schema null types and tuple items.

Key route behavior:

- `GET /api/parks` is optimized for map/list views and omits boundary geometry.
- `GET /api/map-summary` pairs `lastVisitId` with `visitedSummary.lastVisitedOn`. Both are null without a published visit. Latest means greatest visit date, with the highest visit ID breaking same-day ties.
- `GET /api/parks/search` returns a minimal visible-park payload for search and autocomplete flows.
- `GET /api/search` returns lightweight visible-park search rows with required `visited` flags, unique `trailNames` from active trails with effective links to each place, and every published trip with unique visible park slugs from its published visits plus public stop display names. Any published visit makes a visible park visited, including visits assigned to draft trips; draft visits and hidden catalog rows do not contribute trip links, and draft trips do not contribute search rows. The API-key-only route returns the same public projection with or without a session and uses `Cache-Control: no-store` so a new read reflects publication changes. Deploy the additive API before the UI consumer. The existing park-search endpoint remains unchanged.
- `GET /api/admin/parks/:slug/areas` returns effective linked areas for a trail, including areas without public pages, as a private admin read; it does not expose excluded links.
- `GET /api/admin/parks/visibility` returns lightweight visible and removed parks in one private admin response. The `linkedTrails` array includes active, unabsorbed trails with effective links to active areas, including area-only trails. Each trail lists its linked area names and slugs. The removed array also includes active former area members that can return to standalone visibility after their last link is removed.
- `GET /api/admin/parks/:slug/visibility` reads one park's standalone admin visibility. It returns `{ visibility: 'visible' | 'hidden' | null }`, where `null` means standalone controls are unavailable, including for unknown slugs. The response requires an admin session and uses `private, no-store`.
- `GET /api/parks?type=hiking-area` filters by normalized catalog type slug.
- `GET /api/parks?category=hiking-and-wilderness-areas` filters by the derived `Erämaa-/retkeilyalue` category while preserving each park's imported `type`.
- `GET /api/parks?category=trails-and-routes` filters by a derived API category while preserving the original imported `type` in responses.
- `GET /api/parks/:slug?includeBoundary=true` returns the stored boundary GeoJSON and effective linked trails. Each trail includes its own `parkUrl`, or `null` when unset. Older cached responses can omit this field. The linked trail data contributes to the detail ETag, so URL edits invalidate the parent detail validator.
- `GET /api/trips/slug/:slug/visits/:visitId/images` verifies that the visit belongs to the requested trip and its parent park is visible, then returns only that visit's ordered image page. It is private/no-store, defaults to 12 images, accepts at most 24, and never builds a trip route or returns notes/history.
- `GET /api/trips/slug/:slug/stops/:stopId/images` verifies that the stop belongs to the requested trip, then returns only that stop's ordered image page. It is private/no-store and defaults to 12 images with a maximum of 24.
- `GET /api/parks/:slug` still hides removed parks publicly, but returns removed-park detail to a request carrying a valid admin session cookie when OAuth is enabled.
- `GET /api/parks/:slug/weather` uses park detail's API-key and park visibility rules, including the existing session fallback for hidden parks. It queries FMI's latest surface observations around the stored marker and HARMONIE at the marker. A successful response may contain both products, either one, or `{}`. The endpoint is private/no-store independently of the catalog cache. See [Park weather](#park-weather) for refresh and quota behavior.
- Park list, detail, removed, and map summary responses expose both the source `type` and a derived `category`.
- Park list, detail, and map summary responses expose `hasMagnet: boolean`, with imported `national-park` rows defaulting to `true`.
- Park list, detail, removed, and map summary responses expose `logo: { key, updatedAt, url } | null` when one has been linked to the park.
- Park responses expose raw `locationLabel`, `postalCode`, and `postalOffice` fields from the database, plus a derived `address` string for display use.
- `GET /api/home-summary` returns total and seasonal visits, type/category catalog progress, combined `magnetProgress`, and required nullable `latestTrip` / `latestStandaloneVisit` / `featuredVisit` / `featuredPark` previews. Latest trip uses the archive projection and dated-first start-date ordering; standalone visits sort by visit date, creation time and ID descending and have no public trip association (including published visits assigned to draft trips). Previews expose only selected bounded 240-code-point excerpts with complete ATX/Setext Markdown headings removed before truncation and stable full-image URLs/dimensions, never hidden trip metadata, route geometry or galleries. Visit previews include the nullable stored route detail. Standalone media uses display order then image ID, with an image count. Magnets count distinct visited visible national parks plus other `hasMagnet` places.
- `GET /api/admin/home-featured-visit` returns the saved nullable `visitId` and lightweight eligible visit candidates (ID, park name/slug, date), ordered by date, creation time and ID descending. Admin-session-protected `PATCH` accepts `{ visitId: positive integer | null }`, validates published status and visible park inside the save transaction, stores the singleton selection in migration `0042_home_featured_visit.sql`, and bumps the public data version. Unavailable selections return 422. `featuredVisit` reuses the bounded visit preview and ordered first full image; it may belong to any trip and exposes no trip metadata. Draft/hidden selections resolve to null; deleting the visit clears the foreign key. Deploy API/migration before UI and immediately expire the UI home cache on rollout and after saves. Admin reads/writes stay private/no-store; offline behavior is unchanged.
- `GET /api/admin/home-featured-park` returns the saved nullable `parkSlug` and name-sorted lightweight candidates (name, slug, published visit count). Only visible parks with at least two published visits are eligible, including visits assigned to trips. Admin-session-protected `PATCH` accepts `{ parkSlug: nonempty string | null }`, validates eligibility inside the transaction, stores a singleton park foreign key in migration `0045_home_featured_park.sql`, and bumps the public data version. Ineligible selections return 422. `featuredPark` contains name/slug, type/display type, nullable founding year/area, the published visit count, a bounded Markdown-heading-free description excerpt, and the existing selected park cover with stable full-image URL/dimensions. It never loads galleries or geometry. Hidden parks or selections falling below two published visits resolve to null while remaining clearable in admin; deleting the park clears the foreign key. Home ETags use representation v4. Deploy migration/API before UI and immediately expire its `home-summary` cache on rollout and saves. Responses stay private/no-store; offline behavior is unchanged.
- `GET /api/map-summary` returns lightweight park map data plus per-park visited summaries. Park `markerPoint` values use the effective stored marker, including admin overrides.
- `GET /api/visits-timeline` returns lightweight published visit metadata with required nullable `featuredImage: { url, fullUrl? }`. The thumbnail and full-size source for cached card resizing both reference the first image ordered by `displayOrder`, then image ID; no selected slot or migration is needed. One set-based image projection uses the visit image order index, without galleries, per-visit database calls, storage reads or presigning when the stable public media resolver is configured. Draft visits and hidden parks are excluded before resolving media; published visits in draft trips keep their cover without exposing the trip. Reorder/delete automatically changes the cover and existing visit-data version/ETag invalidation applies. Timeline ETags use response version `v7` for the additional cover URL. Merge API before UI and immediately expire the UI's `public-visits` cache during rollout.
- `GET /api/trips` returns named trips with derived `dateRange`, `visitCount`, persisted `slug`, optional `startingPoint`, and the same shared-cache behavior as the other public summary datasets. The `dateRange` expands to include qualifying trip stops as well as park visits.
- `GET /api/trips/archive?limit=12&cursor=<opaque-cursor>` returns a private/no-store cursor-paginated card projection. It defaults to 12 items, caps requests at 24, orders by derived start date descending with missing dates last, then `createdAt` and `id` descending, and signs only the explicitly selected, currently visible cover source. The opaque cursor contains the keyset boundary and a version marker; it is validated before the repository query.
- Park featured-image selection stores one visit-image foreign key per park, deleted automatically with its photo or park. Admin-session-protected `GET/PATCH /api/admin/parks/{slug}/featured-image` accepts a nullable `{ source: "visit-image", imageId }`, validates that the image still belongs to a published visit at that park inside the save transaction, and bumps the public visit-data version. `GET /api/admin/parks/{slug}/images` returns thumbnails in stable visit-date/visit-ID descending and image-order/image-ID ascending pages (default 48, max 100). All admin responses are private/no-store. The settings GET also returns `hasImages` from a bounded existence query without presigning or loading a gallery, letting the editor omit the entire featured-image section when no eligible images exist. Draft visit images are excluded from candidate pages and saved-cover resolution, and draft selections are rejected with 422; public park detail exposes required nullable `featuredImage` only for a published visit at that visible park, using stable media URLs. The park detail ETag includes the visit-data version so cover selection, deletion and publication changes cannot retain an old photo. Missing storage resolves public covers to null. Park renames preserve selections by park ID. Deploy migration/API before UI and immediately expire frontend public park caches on rollout and after saves; offline behavior is unchanged.
- Admin trip featured-image routes use a separate private slot so editing the cover cannot submit unsaved trip text. Candidates are paginated across visit and stop images, use composite source identities, and return fresh signed URLs; the public trip field is nullable and review snapshots freeze image keys rather than expiring URLs.
- `GET /api/trips/slug/:slug` returns one page-ready trip detail payload by public slug, including derived `imageCount` / `stopCount`, itinerary visit park `markerPoint` / `typeLabel` / per-visit `imageCount` and linked `trails`, trip-stop image counts, and an initial route state with `available`. The admin trip preview includes the same visit trail projection. Visit itinerary entries now include `excludeFromRoute: boolean` and optional `location: { lat, lon } | null`; when `location` is present, the public trip itinerary `park.markerPoint` and route-building waypoint use that visit-specific point instead of the park default marker. Route waypoints are deliberately omitted from this public itinerary, but their existence can make `route.available` true. It never calls the trip planner and uses `private, no-store`.
- `GET /api/trips/slug/:slug/route` loads or builds the route separately. A durable fingerprint cache reuses unchanged routes and is invalidated by route-affecting starting-point, visit, stop, or route-waypoint changes; descriptive labels and image changes do not invalidate it. Private route-waypoint coordinates participate in the planner input in order, while hidden-waypoint failures are returned without exposing the hidden leg's `routeFailure` details. Missing prerequisites return a successful empty state with `available: false`, and planner failures remain in the `200` response's route error state. The response uses `private, no-store`.
- `GET /api/trips/:id` returns one trip with a merged itinerary ordered by `tripStopOrder`, combining park visits, non-park trip stops, and admin-only route waypoints for trip editing and route-printing UIs. Trip stops expose their own `visitedOn` date, optional custom `displayName`, plus `images: VisitImage[]`; route waypoints expose only a labeled coordinate and order, with no dates, notes, or images. Visit entries expose `excludeFromRoute: boolean` plus optional `location: { lat, lon } | null` for admin route control. This detail route uses `private, no-store`.
- `GET /api/visits-timeline` returns the lightweight visits timeline dataset for the public `/kaynnit` screen, including `imageCount`, `trip: { id, name, slug } | null`, `tripStopOrder: number | null`, and a resolved park `typeLabel`. The response also includes linked `trails: { id, name, slug }[]` for each visit, loaded in one batched lookup. The field is optional in OpenAPI for compatibility with cached responses.
- `GET /api/date-range-review/preview?name=<name>&startDate=<yyyy-mm-dd>&endDate=<yyyy-mm-dd>` returns an admin-session-protected generated preview for one named date-range review. The backend derives the story automatically from existing visit timeline and trip data, limits ranges to 184 days, requires at least 3 visits in-range, and emits intro, photo-highlight, optional new-national-parks, optional revisited-parks, per-trip summary cards with their included park visits, and an optional trailing `other-visits` card for any remaining in-range visits not already covered elsewhere in the story. If another published share already uses the same overview name for a different date range, the endpoint returns `409` instead of reusing that name automatically.
- `POST /api/date-range-review/publish` snapshots the current named date-range review into one published share token keyed by the normalized overview name and returns the token plus the intended frontend share path. If another published share already uses the same overview name for a different period, the endpoint returns `409`.
- `DELETE /api/date-range-review/publish?name=<name>` removes the currently published share snapshot for one named date-range review.
- `GET /api/admin/date-range-review/shares` returns an admin-session-protected listing of all published date-range-review shares with their share ids, overview metadata, public share URLs, and story summary counts for admin management UIs.
- `PATCH /api/admin/date-range-review/shares/{shareId}` refreshes or edits one published date-range-review share in place for admin management while preserving its existing `shareId` and public frontend path. It accepts the same `name`, `startDate`, and `endDate` payload shape as publish, regenerates the story snapshot, and returns `409` if another published share already owns the requested overview name.
- `DELETE /api/admin/date-range-review/shares/{shareId}` removes one published date-range-review share directly by share id and returns `404` when that exact share no longer exists.
- `GET /api/date-range-review/shares/{shareId}` returns the published named date-range-review snapshot for trusted API-key callers such as the frontend share page. The snapshot can include optional visit-based `featuredImage` assets for photo-highlight, `new-parks`, `revisited-parks`, and `trip-summary` cards; `trip-summary` cards also list their included park visits, and the story can end with an `other-visits` card for still-unmentioned visits. The stored share freezes only stable image keys and dimensions, while each read resolves stable application `fullUrl` and `thumbUrl` values and uses `private, no-store` so refresh, unpublish, and missing-share state are read from the origin.
- `GET /api/year-review/{year}/preview` returns an admin-session-protected generated preview for one year-review story. The backend derives the story automatically from existing visit timeline and trip data rather than requiring per-card authoring.
- Year and date-range review visit references, park moments, and date-range trip/other visit lists include optional `trails` (`id`, `name`, `slug`) from stored visit assignments. Generation uses one batched lookup for the public timeline; no external trail reads are added. New snapshots freeze the assigned names/slugs, while old snapshots may omit the field and stay readable. Refresh or republish existing shares to capture trails. Deploy the API before the matching UI; no migration, cache-policy, or offline-storage change is required.
- Year-review `summary.tripCount` counts distinct published trips with at least one public visit in the requested year; repeated visits on one trip count once, and a trip spanning years counts in each year with a visit. Unassigned visits, draft trips, and trips without a visit that year do not increase it. New previews/snapshots always include the count, including zero. The contract remains optional for older frozen snapshots, which require refresh/republish to gain the total; consumers must not infer zero from absence. Deploy the API before the UI; no migration or cache/offline change is needed.
- Year reviews include `story.visitMap` with empty arrays for years without visits. Each published visit in narrative order references its primary catalog destination by zero-based index and includes the visit month and day. Share readers can see all destination names, catalog markers and visit dates. No live location lookup runs on share reads.
- `POST /api/year-review/{year}/publish` snapshots the current generated year review into one published share token for that year and returns the token plus the intended frontend share path.
- `DELETE /api/year-review/{year}/publish` removes the currently published share snapshot for that year.
- `GET /api/year-review/shares/{shareId}` returns the published year-review snapshot for trusted API-key callers such as the frontend share page. The snapshot can now include optional visit-based `featuredImage` assets for milestone, photo-highlight, trip-highlight, and `new-parks` cards; the stored share freezes only stable image keys and dimensions, while each read resolves stable application `fullUrl` and `thumbUrl` values and uses `private, no-store` so refresh, unpublish, and missing-share state are read from the origin.
- `POST /api/trip-planner/suggestions` returns up to three Geoapify-backed place suggestions with labels and coordinates for origin/destination selection, scoped to Finland, Sweden, and Norway.
- `POST /api/trip-planner/search` first resolves exact known park and trail names from the local catalog, falls back to Geoapify geocoding scoped to Finland, Sweden, and Norway only for unmatched free-text endpoints, fetches a real Geoapify driving route, filters visible parks by a configurable corridor distance, and returns list-ready results with visited summaries plus a map-ready route `LineString`, backend-provided route and park bounding boxes, and top-level `maxDistanceKm` / `defaultDistanceKm` filter metadata. On longer trips, the first 30 km from the origin uses a stricter start-zone filter so dense departure areas do not flood the list. Route failures return `422` with failed-leg details instead of a silent success payload.
- `POST /api/trip-planner/nearby` first resolves exact known park and trail names from the local catalog, falls back to Geoapify geocoding scoped to Finland, Sweden, and Norway only for unmatched free-text origins, and returns list-ready results with visited summaries plus a backend-provided `searchArea` bounding box and top-level `maxDistanceKm` / `defaultDistanceKm` filter metadata for map rendering without route geometry.
- `GET /api/parks/:slug/visits` returns visit history plus a visited summary for one visible park.
- `GET /api/visits` returns flat visit resources with their parent park reference, `trip: { id, name, slug } | null`, `excludeFromRoute: boolean`, and optional `location: { lat, lon } | null`.
- `GET /api/visits/:id` returns one published visit at a visible park with `trip: { id, name, slug } | null`, `excludeFromRoute: boolean`, and optional `location: { lat, lon } | null`. A published visit assigned to a draft trip remains public as an individual visit; the private trip reference and order are omitted until the trip is published. Draft visits and visits at hidden parks return `404`.
- `GET /api/admin/visits` and `/api/admin/visits/:id` return private no-store admin projections with stored publication status and trip status. `GET /api/admin/parks/:slug/visits` returns one park's published and draft visits for the authenticated park-page view. `GET /api/admin/trips` and `/api/admin/trips/:id` include drafts and remain admin-session protected.
- Trips and visits have independent `status: "draft" | "published"` values. New API creates default to `draft`. PATCH preserves status when omitted. Only published visits can be newly added to trips; changing an already-assigned visit's own status does not remove it. Trips can publish while attached visits remain drafts; draft visits are omitted from public trip content until their own status changes. Deleting a trip detaches visits without changing their status.
- Public visits require their own published status and a visible park, regardless of the assigned trip's status. When that trip is a draft, its relationship is omitted from public visit projections; publishing the trip makes the relationship visible. Public trips require published status. Visit status filters visit timelines, home/map aggregates, review generation, trip itineraries, routes, and visit media redirects. Previously published review snapshots remain independent frozen content; admins refresh or unpublish them separately.
- `GET /api/admin/trips/:id/preview`, `/preview/route`, `/preview/visits/:visitId/images`, and `/preview/stops/:stopId/images` provide authenticated private no-store projections for saved preview content. Route geometry cache entries are keyed by trip and coordinate fingerprint, so preview reuses matching public geometry while retaining a separate result whenever its draft-inclusive waypoints differ.
- Catalog, home summary, map summary, trip list, and visits timeline routes emit deterministic `ETag` headers and support `304 Not Modified`.
- Home summary, map summary, trip list, and visits timeline routes use `private, no-store` headers so CDNs cannot retain stale publication state. They retain ETags and expose a visit-data `version` / `updatedAt` signal that changes on trip create/update/delete, trip-stop create/update/delete, trip-stop image upload/delete/reorder, visit create/update/delete, and visit image upload/delete/reorder. Catalog-only reads keep their existing cache policy.
- Home validators include catalog count/import/update metadata and the public data version. Matching conditional requests validate the lightweight seed before projecting memories.
- Home and archive selected covers require a published visit at a visible park still assigned to the selected published trip, or a stop belonging to that trip. The runtime supplies `publicMediaUrl`; media reads do not presign, access R2, or invoke routing providers while building the summary.
- Direct catalog imports require explicit frontend cache invalidation for affected pages. See [the UI deployment guide](https://github.com/maestor/finnish-national-parks-ui/blob/main/docs/DEPLOYMENT.md#public-rendering-cache) for authenticated revalidation.
- The trip archive is intentionally excluded from shared caching; trip writes still revalidate the frontend archive page.
- Visit and management routes use `private, no-store`.
- Trip planner suggestion, route-search, and nearby-origin routes all use `private, no-store` and keep the provider key server-side.
- All write routes and both admin park visibility endpoints require a valid admin session cookie. `GET /api/admin/admins`, `PATCH /api/admin/admins/:id`, `DELETE /api/admin/admins/:id`, and `POST /api/admin/invitations` additionally require a super-admin session.
- `PATCH /api/parks/:slug` updates the admin-editable park fields, including `hasMagnet`, optional nullable Markdown `description` (maximum 5,000 characters), and optional nullable `markerPoint`, and auto-generates a slug from `name` when no explicit `slug` is provided. Setting `markerPoint` to `null` clears an override and restores the imported/default marker. Description-only updates are accepted; omission preserves it, `null` or whitespace clears it, and outer trimming preserves internal Markdown/newlines. Description is returned only by park detail, including authenticated hidden-park reads; lists and summaries remain unchanged. UI saves immediately expire the affected `public-park:{slug}` cache through authenticated revalidation.
- `PATCH /api/parks/:slug/removed` toggles whether a park is hidden from catalog and visit responses.
- `POST /api/trips`, `PATCH /api/trips/:id`, and `DELETE /api/trips/:id` are admin-session write routes for named trips. Trip create/update accepts optional `slug` and optional nullable `startingPoint`, and otherwise derives the slug from `name`.
- `POST /api/trips/:id/stops`, `PATCH /api/trip-stops/:id`, and `DELETE /api/trip-stops/:id` are admin-session write routes for non-park trip stops. Stops use the same labeled coordinate shape as trip `startingPoint`, require their own `visitedOn` date, carry an optional custom `displayName` plus an optional note, and participate in the same shared `tripStopOrder` sequence as park visits.
- `POST /api/trips/:id/route-waypoints`, `PATCH /api/trip-route-waypoints/:id`, and `DELETE /api/trip-route-waypoints/:id` are admin-session write routes for private `Reittivalinta` records. They use the same labeled coordinate shape as trip stops, participate in the shared visit/stop/waypoint `tripStopOrder` sequence, and invalidate the public route cache when their coordinate, order, creation, or deletion changes.
- Trip-stop writes require the trip to already contain at least one visit, and the stop `visitedOn` date may be at most one day before the first trip visit or one day after the last trip visit so outbound and return-day stops can widen the trip date range.
- `POST /api/trip-stops/:id/images/upload-url`, `POST /api/trip-stops/:id/images/complete`, `POST /api/trip-stops/:id/images`, `DELETE /api/trip-stops/:tripStopId/images/:imageId`, and `PATCH /api/trip-stops/:id/images/reorder` are admin-session write routes for trip-stop images. Each trip stop can keep up to 6 images.
- `POST /api/parks/:slug/visits` and `PATCH /api/visits/:id` accept `tripId`, with `null` clearing an existing trip assignment, plus optional `tripStopOrder` for explicit stop ordering inside a named trip and optional `excludeFromRoute` when a visit should remain visible without participating in route generation.
- Timeline and visit list responses expose `tripStopOrder`, and same-day visits from the same trip use that field to preserve the real stop sequence instead of sorting by entry creation time.
- Auth routes (`/auth/*`) bypass API key authentication so the OAuth flow can complete without a bearer token.
- `GET /health`, `GET /openapi.json`, `GET /assets/logos/*`, and `GET /assets/media/*` are the anonymous backend read endpoints.
- `/auth/*` routes are anonymous control-flow endpoints for login, not anonymous data endpoints.
- All `/api/*` endpoints currently require the API key outside localhost unless they use admin-session auth instead.
- Image routes are only registered when R2 credentials (or `MEMORY_STORAGE=true`) are configured.
- Localhost-style server uploads still use `POST /api/visits/:id/images`, which accepts multipart/form-data, resizes images with Sharp, and stores derived JPEGs in R2 or memory storage.
- Localhost-style server uploads also support `POST /api/trip-stops/:id/images`, which uses the same Sharp-based processing path and enforces the 6-image trip-stop cap.
- Deployed clients should use the Vercel-safe direct flow instead: `POST /api/visits/:id/images/upload-url`, upload the file to the returned presigned `PUT` URL, then call `POST /api/visits/:id/images/complete`. Repeating completion with the same key returns the already-created image with `200`; a first completion returns `201`.
- Trip-stop images use the same Vercel-safe direct flow: `POST /api/trip-stops/:id/images/upload-url`, upload the file to the returned presigned `PUT` URL, then call `POST /api/trip-stops/:id/images/complete`. The same key is idempotent, and atomic completion admission preserves the six-image limit even when multiple upload URLs are outstanding.
- The direct flow stores the uploaded object temporarily, then completion validates and processes it into separate immutable JPEG full-size and thumbnail assets. Durable completion claims ensure concurrent retries publish only one derivative pair, while the temporary source remains eligible for delayed cleanup.
- Public image and map response fields use stable application URLs under `/assets/media/*`; that route checks current database visibility and redirects to a fresh presigned R2 target while keeping the bucket private. Admin and private image responses continue to use time-limited presigned URLs.

## Park weather

The API contacts only `https://opendata.fmi.fi/wfs` for two bounded requests per cold marker. Observation readings come from the closest reporting station within 30 km. Temperature and wind expire after 30 minutes, and the previous hour's rain expires after 75 minutes. FMI observation rain uses −1 for dry and zero for trace. Forecasts use zero for dry and the first four strictly future, distinct three-hour clock markers in Europe/Helsinki. Wind direction is optional, in degrees clockwise from north, and accompanies wind speed from the same station and observation time or forecast slot. Temperature readings may include the optional FMI `FeelsLike` value in degrees Celsius from the same station and timestamp or forecast slot. Forecast slots may also carry the optional FMI `WeatherSymbol3` condition code. Timestamps in the API are UTC. The UI credits Ilmatieteen laitos under CC BY 4.0 and shows the station and distance when observations are available. [FMI open data licence](https://en.ilmatieteenlaitos.fi/open-data-licence)

Each warm API instance shares a bounded cache and in-flight requests by marker and product. Observations refresh after ten minutes and forecasts after one hour. Provider failures back off for one minute per marker and product. Previously successful coverage can be reused for up to three hours while the API continues to enforce measurement age and forecast valid times. The frontend keeps weather out of offline storage and drops expired readings from the open page.

One continuously requested marker on a warm instance costs up to 168 FMI calls in 24 hours. Fifty such markers cost 8,400 calls. Shared database reservations use dedicated FMI keys in the existing request-window table and cap all instances together at 9,000 calls per UTC day and 250 per aligned five minutes. Even a rolling window spanning two aligned windows stays under FMI's 20,000 per day and 600 per five minutes. Cold instances and evictions still spend reservations. Before rollout, compare expected distinct markers and cold starts with those budgets and repeat a small live check at Ruotsinkylä, Rosala and Saana. No new migration is required. Deploy the API before the UI. [FMI service limits](https://en.ilmatieteenlaitos.fi/open-data-manual-fmi-wfs-services)

## Deployment Direction

The production target is Vercel Functions plus Turso. This repository uses Vercel's Hono zero-config deployment shape through `src/index.ts`, including the direct `hono` import Vercel looks for in a recognized entry file.
This is intentionally a narrow contract: `src/index.ts` is the one place that should advertise Hono to Vercel, while `src/app.ts` stays framework-agnostic enough to avoid entrypoint mis-detection.

`package.json` pins Vercel to Node.js 26.x. Vercel invokes TypeScript 7 with a temporary config outside the checkout that extends `tsconfig.json`. Keep `typeRoots` relative to the repository config so the compiler can resolve the explicitly listed Node and Vitest types during deployment.

### Vercel Deployment Checklist

1. Create a Turso database for the deployed environment and copy its `libsql://...` URL plus auth token.
2. In GitHub, create a `production` environment for this repository.
3. Store these GitHub environment secrets for the `Production Migration` workflow:
   - `DATABASE_URL`
   - `DATABASE_AUTH_TOKEN`
4. In Vercel, create a new project from this repository.
5. Keep the framework/build settings on auto-detect unless you have a repo-specific reason to override them.
6. Set at least these environment variables in Vercel:
   - `API_KEY`
   - `DATABASE_URL`
   - `DATABASE_AUTH_TOKEN`
7. If you will use Google OAuth for a frontend control panel, also set:
   - `GOOGLE_CLIENT_ID`
   - `GOOGLE_CLIENT_SECRET`
   - `GOOGLE_REDIRECT_URI` only when `/auth/*` is served through a frontend proxy or rewrite
   - `AUTH_JWT_SECRET`
   - `AUTH_COOKIE_NAME`
   - `FRONTEND_URL`
8. If you will use visit image uploads or park logo uploads, also set the R2 variables:
   - `R2_BUCKET_NAME`
   - `R2_ENDPOINT`
   - `R2_ACCESS_KEY_ID`
   - `R2_SECRET_ACCESS_KEY`
9. Frontends deployed against Vercel should call the direct upload endpoints instead of posting image bytes to `POST /api/visits/:id/images`.
10. Add the deployed Google OAuth callback URL to Google OAuth credentials if auth is enabled:
   - For direct API deployments only: `https://<your-api-domain>/auth/google/callback`
   - Reissuvihko production via the frontend proxy: `https://www.reissuvihko.net/auth/google/callback`
   - If you use `GOOGLE_REDIRECT_URI`, it must exactly match the URI registered in Google Cloud.
11. Start the login flow through the same public domain that owns the callback URI so the OAuth state/session cookies stay on the correct host.
12. In Vercel project settings, add a Deployment Check that requires the GitHub check `Migrate production database` before promoting production deployments.
13. Merge changes to `main` to let GitHub Actions back up and migrate the production Turso database before Vercel promotes the new production build.
14. Bootstrap catalog data after the first schema migration. Subsequent catalog data merges use the [scoped production imports](./importing.md#production-imports-after-merges).
15. Verify `GET /health`, `GET /openapi.json`, and one real catalog endpoint on the deployed URL.

### Production Data Operations

Vercel only serves the HTTP API. Production schema migrations belong in the GitHub Actions `Production Migration` workflow that runs on pushes to `main`. The `Weekly LIPAS Import` workflow refreshes the catalog on Mondays at 09:43 Finland time and opens a review issue mentioning `@maestor` only when new parks are found. Curated catalog imports run after relevant merges. See [production imports after merges](./importing.md#production-imports-after-merges) for triggers and cache refresh, and [weekly LIPAS automation](./importing.md#weekly-lipas-automation) for notification retries, permissions and setup requirements.

When the workflow finds unapplied SQL migration files, it backs up production before running `npm run db:migrate`. Park data imports skip replica backups to conserve Turso sync quota. See the [recovery drill](./recovery.md) for recovery options. Keep the manual commands below as the fallback path for recovery, first-time setup, or exceptional maintenance:

```sh
DATABASE_URL=libsql://... DATABASE_AUTH_TOKEN=... npm run db:migrate
DATABASE_URL=libsql://... DATABASE_AUTH_TOKEN=... npm run import:parks
```

Run those from your machine or CI with the production credentials when you intentionally need to bypass or recover around the GitHub workflow.

## System reports and architecture

Apply additive migration `0061_performance.sql` through Production Migration before releasing the UI. The API stores a unique numeric run key, UTC timestamp, strict typed JSON sample set and immutable summary together in one transaction. One scheduled run represents a daily observation. Manual and isolated runs remain separate. Matching replays are safe and conflicting replays fail. At most 100 detailed payloads older than 90 days and 100 summaries older than 365 days are pruned per successful insert. Preserve these tables on rollback.

Use `node --import tsx src/cli/performance.ts check FILE` for local validation. Only the API writer uses `write FILE` with the intended database. The report version fixes allowable scenarios, phases, units and measurement protocol. Budget 1 linearly scores LCP, action, CLS, first byte and transfer size with weights 30/25/15/15/15. Three complete repetitions on each pilot page and 14 prior comparable scheduled UTC dates are required. The writer freezes scores per device. The dashboard hides stale scores after 48 hours. Leave PERFORMANCE_SCORING_ENABLED=false until reviewing pilot budgets. Enable it independently of dispatch to display calibrated scores. A regression requires a 20 percent increase plus the absolute floor on two comparable observations. The raw p95 requires a selected scenario, profile and phase, at least 40 samples and at most 90 days. Never combine overlapping database work with wall time.

### Trusted workflow rollout

Keep the schedule off until a manual dry run succeeds. Confirm the browser targets `https://www.reissuvihko.net` and the API probe targets `https://reissuvihko-api.vercel.app`, and configure repository variable `PERFORMANCE_UI_SHA` with the reviewed 40-character UI commit on main. Use a contents-read token scoped to that repository in `PERFORMANCE_UI_READ` only if checkout needs it. Configure the production environment with the backend `API_KEY` and existing database secrets. Keep production approvals and main-only environment restrictions in place. The browser job has no API or database credentials. Probe output and browser output pass through fixed job outputs to the validating writer. The 15-minute browser ceiling, 160-request navigation limit and throttle stop bound load. Inspect the manual summary before enabling persistence and setting `PERFORMANCE_DAILY=true` for 04:17 UTC. Deployment revisions are unknown unless measured directly. Do not equate the runner revision with either deployment.

Optional reruns require a dedicated API runtime `PERFORMANCE_DISPATCH_TOKEN` scoped to Actions write on this repository only. Review permissions before enabling. The fixed main workflow accepts a queue timestamp. Database writes for starting and finishing the run serialize with production operations. A pending attempt expires after 20 minutes and the cooldown is 30 minutes. Disable dispatch by removing the token, disable the schedule by clearing the variable, and disable the workflow for incident response. Inspect stale results and retry through the protected workflow. Never replay a different payload over an existing run key.

### Architecture evidence

Run `npm run architecture:check` offline. The generator creates an in-memory OpenAPI projection and inspects Drizzle tables and foreign keys. It fingerprints scoped access, import, media, documentation and workflow inputs. Treat new operations as an access-review prompt. The API owns the imported-catalogue and private-media decisions. Coordinate Finnish wording and revision changes with the UI. Update `architecture.json`, mark a decision reviewed only when reasoning was checked, and run `npm run architecture:refresh` to regenerate the reviewed baseline and packaged inventory. Keep superseded decisions linked to their successors. Verification compares without writing. The Vercel entry imports the server inventory directly. Selected versions come from the packaged lockfile. Snapshot time records module initialization and never updates review dates.

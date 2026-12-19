# Shared configuration

This `admin` branch owns the Prisma schema at `prisma/schema.prisma`. Keep all
model changes here, including fields used only by the viewer app. The `main`
branch generates its local schema from this file before development and builds.
Publish schema changes on `admin` before building `main` without a sibling
admin checkout.

The ignored `.env` file in this checkout is the source for shared **local**
environment values. It is not committed because it contains secrets. The viewer
app's `npm run config:sync` copies these values into its generated `.env` and
applies its ignored `.env.app.local` overrides. Put app-specific values such as
`DATABASE_URL` and Bunny settings in that override file. Edit shared local
values here, then run `npm run config:sync` in the viewer app (or start/build it).

Hosted builds cannot read this ignored `.env`. Configure secrets in each
deployment's environment settings. `NEXTAUTH_URL` must match each deployment's
own URL; set it as an app-specific override when running both apps locally on
different origins.

The Vercel CLI project is `flixo-admin`. `.vercelignore` excludes local env
files from source uploads; set production variables in Vercel.

## Bunny migration from the admin

Open **Video Hosting** (`/admin/video-hosting`) in Flixo Studio. The page copies
all videos returned by the current library's inventory, not just published
catalogue entries. It then verifies destination encoding, the signed HLS
playlist, and source/destination duration before switching the app's links.

One-time deployment setup:

1. Deploy the updated admin and viewer together. The admin branch owns the
   three new Prisma models; the viewer's existing config sync copies them.
   Both deployments must use the same MongoDB database.
2. Set the same strong, persistent `BUNNY_CONFIG_ENCRYPTION_KEY` in both
   deployments, then restart/redeploy once. Keep a backup of this key: rotating
   it without re-encrypting the saved credentials makes them unreadable. Existing
   deployments with matching `NEXTAUTH_SECRET` (or `NEXTAUTH_JWT_SECRET`) can use
   that as the fallback, but a dedicated shared key is recommended.
3. Run `npx prisma generate` in the admin and viewer, or use their normal build
   scripts. Run `npx prisma db push` from the admin to create the migration-item
   index. MongoDB transactions require a replica set (MongoDB Atlas provides
   this). No SQL migration is involved.

For each transfer:

1. Create the destination Bunny account/library yourself. In that library,
   enable **Keep original files** before importing. The tool does not create
   accounts or configure Bunny billing/security/encoding settings.
2. Finish all existing uploads before starting. Enter the destination library
   ID, **library** API key, `*.b-cdn.net` hostname, and CDN token authentication
   key (blank only when token authentication is disabled).
3. Click **Transfer & Switch**. Catalogue mutations are locked during the
   migration. Existing viewer playback continues against the old library.
4. Keep the page open to advance one saved step per request. Bunny performs
   accepted imports/encodes independently; closing the page stops new steps.
   Reopening it resumes automatically. Pause affects this browser tab's worker.
5. Address per-video errors and use **Retry failed steps**. The saved GUID
   mapping and unique import titles recover interrupted imports without
   deliberately submitting duplicates. An import with an uncertain outcome is
   searched for rather than blindly re-submitted; inspect Bunny or cancel and
   start a new run if it never appears. Cancellation leaves both libraries and
   any imported copies intact.
6. After every video is verified, catalogue URLs and encrypted active
   credentials switch in one database transaction. Movies, series, episodes,
   trailers, extras, Bunny-hosted artwork references, and watch-progress
   thumbnails are updated; content IDs and watch times are preserved. Future
   uploads, URL signing, and episode/season deletion use the database settings
   immediately, even if the original environment variables still point at the
   old library. Refresh existing viewer pages to fetch the new links.

The original file must still be accessible in the source CDN. If it is absent,
MP4 fallback is used only when explicitly allowed, starting with the highest
available supported resolution. This re-encodes compressed content. If neither
original nor MP4 exists, restore the original video before migrating; a stored
HLS playlist alone is not accepted as an upload source. Access restrictions
must permit the server probes and Bunny's remote fetch. The tool accepts Bunny
CDN hostnames rather than custom domains, to keep probes away from arbitrary
or internal servers.

This is a video-file and Flixo catalogue migration. Bunny analytics,
collections, separately uploaded captions, custom thumbnails, DRM settings,
and provider-specific metadata are not cloned. Bunny-hosted artwork references
use the new generated default thumbnail. Generated outputs follow the
destination library's encoding settings. The old library is never deleted.

Tests (no provider credentials or live transfers needed):

```sh
node --test tests/*.test.cjs
npm run lint
```

## Automatic server drafts and upload recovery

New movies/series and edits are saved in MongoDB `AdminDraft` records scoped to
an authenticated admin and editor. There is no expiry before publication.
Writes are debounced by 800 ms, with a checkpoint at most every five seconds
while upload progress changes continuously. The UI shows save failures; keep the
page open and retry when the server cannot save. Revision checks prevent an old
tab from overwriting a newer draft. The old local draft is imported once only
when no server draft exists; subsequent persistence is server-only.

**Publish Movie** and **Publish Series** flush the latest draft before applying
it to the live catalogue. Episode/season additions on the series editor are
staged, including bulk uploads. Use **Add to Draft** in an upload panel before
publishing the series. Publishing runs in a database transaction and records a
receipt, so retrying a request with a lost response does not create duplicate
movies, series, or episodes. Queued uploads that have not been added to the
parent draft block publication. Explicitly confirmed deletions still remove
published episodes/seasons immediately.

`AdminUpload` stores a file fingerprint, Bunny video GUID, TUS resource URL, and
completion marker on the server. The TUS client does not use browser fingerprint
storage. After a refresh, completed bulk uploads remain linked. Reselect an
unfinished original file with the same filename, size, and modification time;
the server returns its original upload session with renewed upload credentials,
and Bunny supplies the current byte offset. Browser File handles and video
bytes cannot be restored from JSON; the source file must still be available
locally. No video file is cached in MongoDB.

Deploy/restart the admin after regenerating Prisma for the new `AdminDraft` and
`AdminUpload` models. The viewer schema continues to be generated from the
admin's canonical schema. The library migration also rewrites unpublished
draft video IDs and completed upload checkpoints when switching libraries.


### Same-origin upload relay

Browser uploads now send 2 MiB chunks to the authenticated admin route
`/api/admin/tus/[videoId]`. The server streams each chunk to Bunny with fresh
credentials, rather than buffering a whole video. TUS creation locations are
checkpointed on the server before the browser receives success; subsequent
HEAD/PATCH requests reuse that resource. Authentication, ownership, fixed Bunny
upstream URLs, and a chunk-size limit protect the relay. This routes upload
traffic through the admin deployment, which must permit streaming API requests.

Transient connection errors retry with increasing delays, including temporary
offline periods, and the UI displays the retry state. Bulk uploads requeue when
the browser reports that connectivity has returned. Reauthorization reads the
actual Bunny byte offset so progress is not reset to zero after a refresh. The
Bunny library dashboard may still show zero storage bytes while a resumable
upload is incomplete; the TUS `Upload-Offset` is the authoritative checkpoint.

## Automatic catalogue fetching

Movie and series details, catalogue lists, and region lists use a shared SWR
policy: revalidate on focus/reconnect/mounting stale data and every 15 seconds
while visible and online. Viewer search/category/favourite catalogue results
use the same policy. Random billboard picks retain their existing stability.

Save Changes updates an editor in place with SWR and refreshes related catalogue
caches. It no longer reloads the entire series page or leaves the movie editor.
The server-draft hook accepts the published baseline and resumes automatic draft
saving for the next edit. Background catalogue fetches update pristine forms
but cannot replace pending edits or a saved, unpublished server draft.

## Studio audience analytics

See [Audience analytics: parameters, formulas, and retention policy](docs/AUDIENCE_ANALYTICS.md) for the complete calculation specification and examples.

The studio overview and `/admin/analytics` use an admin-only `/api/admin/analytics` endpoint. Reports revalidate on focus/reconnect and every 30 seconds while visible. They show all-time measurements, not invented daily trends. Views are qualified **unique viewer × title** starts (not playback sessions); profiles count separately. Watch hours are summed actual playback deltas, including rewatches, and never use seek position as elapsed viewing time. All recorded time contributes to hours; at least 120 seconds qualifies a viewer/title for retention (short movies qualify at half the runtime).

Dropped viewers are an inactivity **snapshot**, never a permanent flag. Defaults: movies 7 days; series 14 days. Report controls allow 3/7/14/30/60/90 days independently. A viewer is dropped only after meaningful viewing, incomplete content and the full inactivity window. Any positive playback delta on any episode resets the series window. Completion requires reaching 95% of a movie, or every currently published episode; completed milestones survive rewatches and resume resets. Newly published episodes store `publishedAt` and restart the series grace period. Ordinary metadata edits do not extend it. Legacy episodes without publication dates use the series creation date.

`WatchEngagement` persists each viewer/asset's actual time, maximum percentage, completion milestone and last actual playback independently of `WatchProgress`. Resume-card deletion does not delete these analytics. Surviving legacy progress is used until that viewer/asset has a durable record, then it is superseded without double-counting. Already deleted legacy history and historical completions overwritten before this recorder existed cannot be reconstructed. The viewer deployment must include the new recorder for durable collection; deploy the admin's canonical Prisma schema to both applications. No historical start/session counts are inferred from `updatedAt`.

The new model has a deterministic primary key and indexes on movie/series plus last playback time. On a database that has not received the canonical schema indexes, apply the additive schema with `prisma db push` after reviewing its output; never force acceptance of destructive changes. Raw viewer IDs are not exposed by the analytics API. Changing the inactivity controls recalculates the report and does not mutate viewing records.

## Authentication origins and logout

`NEXTAUTH_URL` must name this application, not the other app or an old Vercel alias:

| Application | Local URL | Production URL |
| --- | --- | --- |
| Viewer | `http://localhost:3000` | `https://flixo-ott.vercel.app` |
| Admin | `http://localhost:3001` | `https://flixo-admin.vercel.app` |

Use the matching origin for any `NEXTAUTH_URL_INTERNAL` override as well. Provider callback URLs are under that app's `/api/auth/callback/<provider>` path. Vercel environment updates take effect on a new deployment. Keep OAuth-provider registrations aligned with the production callback URL.

Both logout controls await NextAuth session termination with automatic redirects disabled, then navigate to `/auth` on the browser's current origin. The viewer clears its selected profile only after sign-out succeeds. Failed sign-out retains the current page/selection and offers a retry. Server redirect callbacks accept only URLs on the configured origin and reject stale aliases, external hosts, credentials in URLs, and unsafe schemes. An invalid callback falls back to the current app's `/auth` page.

The viewer config-sync script keeps its local auth URL independent of the admin's port. Put local viewer overrides in `.env.app.local`; `.env` is generated. Authentication secrets remain private and are not part of the report or client code. Regression tests are in `tests/authRedirect.test.cjs`.

## Creating movies and series

The Movies and Series catalogue headers always provide an Add action, including when the catalogue is populated. Both creation pages use the app's glass theme with section navigation, a desktop artwork preview, required-item checklist, and a persistent Publish action. The checklist is also available as a compact disclosure on smaller screens.

Required movie setup is title, synopsis, genre, runtime, region, a completed feature upload, and landscape artwork. The movie trailer and portrait poster are optional. Required series setup is title, synopsis, genre, region, a completed trailer upload, and at least one complete episode; its landscape artwork and poster are optional. These distinctions follow the existing API validations.

Credits, release facts, language information, and extras are collapsed until opened. Invalid native fields reopen their disclosure so the validation target is visible. Series seasons and episodes can be collapsed without unmounting their upload controls. Switching episode entry modes keeps both panels mounted so an active upload is not cancelled. Existing server-draft scopes, debounce, upload-session recovery, and publish checkpoints remain in use. The readiness checklist summarizes required assets; the existing checkpoint flush remains the final guard against publishing during an active upload or with unmapped queued files.

### Temporary video upload staging

See [VIDEO_UPLOADS.md](docs/VIDEO_UPLOADS.md) for B2 setup, the 10 GB routing rule, independent drafts, upload states, recovery, and scheduled cleanup. Upload settings are server-only in the admin application.

## Docker and Render

See [RENDER_DEPLOYMENT.md](docs/RENDER_DEPLOYMENT.md) for tested Linux image builds, one private Docker Hub repository with admin/app tags, Render setup, runtime secrets, and upload-bandwidth configuration. Build and push helpers are in `scripts/`; pushing is a separate explicit command.

### TMDB cast and crew import

Set `TMDB_API_READ_ACCESS_TOKEN` in the admin `.env` and Render admin Environment.
Use the **API Read Access Token** from https://www.themoviedb.org/settings/api (not the shorter API key). Restart after adding it. The credential stays server-side.

In any movie or series metadata editor, use **Import cast & key crew**, search a title, check its year, and select a result. Imported people enter the existing cast list; key crew roles appear in the character/role field. Missing director/writer text fields are filled too. Existing nonempty values are preserved. Imports remain drafts until you publish/save. No image is fabricated when TMDB has no portrait.

The viewer About page contains the TMDB credit notice. Add an approved TMDB logo from https://www.themoviedb.org/about/logos-attribution before public use. Noncommercial use requires attribution; revenue-generating use requires a commercial agreement.

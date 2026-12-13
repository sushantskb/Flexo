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

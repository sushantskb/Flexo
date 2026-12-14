# Video uploads and independent catalogue drafts

## Routing and limits

**Direct upload is the default** for all new video uploads, including movie features, trailers, individual episodes, and bulk episode panels. It sends the file straight to the video server through the resumable relay. Keep the browser open during a direct upload.

**Background transfer is an explicit experimental option.** When selected, files of **10,000,000,000 bytes or less** use the private Backblaze B2 staging bucket and resumable multipart uploads. This is decimal 10 GB, not 10 GiB. Larger files bypass staging even when Background transfer was selected. Background transfer adds an extra upload/download and may take longer than direct upload; acceptance by the server does not guarantee a short processing queue.

An existing staged upload keeps its original route on reload. “Switch to direct upload” first asks for the original local file and verifies its fingerprint. Only then does the server stop the old remote import, remove its checkpoint, delete the temporary source, and release its reservation. The browser starts a new direct upload. Completed temporary bytes cannot be reused by the direct upload, and the local file must remain available. The title, artwork, metadata, and other videos in the draft are preserved. A ready video cannot be discarded by this switch.

The 10 GB staging allowance is shared by all admin users and tabs. MongoDB transactions reserve each file's full size before staging starts. If there is insufficient room, the browser waits and retries instead of silently exceeding the allowance. Only app-managed uploads in the dedicated staging bucket are accounted for: keep that bucket exclusive to this application, and account separately for other buckets, retained versions, transfer/API charges, and the provider's account-wide free allowance.

Parts are 64 MiB. Uploaded parts are listed from storage, rather than trusted from the browser. Completion verifies their numbers, sizes, and the finished object's size before server import. The browser requests a fresh signed URL for each part; storage credentials remain on the server.

## Upload stages

- **Preparing / waiting for space**: keep the browser open.
- **Uploading to temporary storage**: browser-to-storage transfer; keep the browser open and the Mac awake. Pause/Resume controls retain the current file while the tab stays open and reuse completed parts. After reopening the browser, select the original file to resume. A partly uploaded part may need to be sent again; completed parts are preserved.
- **Preparing server transfer**: the object is stored, but handoff has not yet been acknowledged.
- **Transferring to the video server**: remote URL import has been accepted; the admin shows “Safe to close.” The provider performs the download independently of this application and the browser.
- **Queued for video processing**: the video server has accepted the job and is waiting to process it. Its bar is indeterminate; this is not a failed or restarted temporary upload.
- **Processing on the video server**: transcoding is underway. Import byte progress is not available; its bar is indeterminate. Processing progress, when available, comes from the server.
- **Video ready**: the ready video ID is attached to the editor. The temporary object's **specific version** is deleted, and its capacity reservation is released exactly once.

Direct uploads over 10 GB require the browser to remain open until finished. Closing a tab cannot make the initial upload from a local disk continue in the cloud.

The movie feature, movie/series trailer, extras, and individual episode controls use the same uploader. Series bulk upload uses the same transfer engine and runs at most two file workflows at a time per panel. Independent movie/series tabs can upload concurrently.

## Recovery and cleanup

`StagedUpload` persists ownership, draft scope, upload slot, file fingerprint, multipart upload ID, object version, import intent, video ID, state, and an encrypted snapshot of the active video-library credentials. The public upload status contains no credentials or signed download URLs.

Video imports use a unique job marker. Submission intent is recorded before making the provider request. If the response is lost, status checks search for that marker; they do not automatically submit duplicate imports. A rejected or failed processing attempt retains the source for an explicit retry.

Reopening a movie/series draft restores each upload slot and resumes polling server transfers. Bulk uploads restore their job IDs from the saved bulk panel. File handles cannot survive closing a browser: incomplete local-to-storage/direct uploads require selecting the original local file again. Discarding an incomplete temporary upload aborts its multipart session and releases capacity.

Active browsers poll every five seconds. `/api/admin/staging/maintenance` independently reconciles server transfers and cleanup. `vercel.json` schedules this once daily, compatible with the daily cron restriction on Vercel Hobby. A deployment with a more frequent authenticated scheduler can invoke the same endpoint more frequently. The remote video transfer continues without this scheduler; the scheduler updates local status and deletes completed temporary copies while all browsers are closed. Consequently, unattended cleanup may take up to a day with the included schedule.

Abandoned partial temporary uploads expire after 24 hours without activity. Before expiry, maintenance checks for a completed object whose completion response was lost. Failed imports retain their source until explicitly retried or discarded. A source is never deleted merely because an import was accepted.

## Configuration

Server-only environment variables in the admin project:

```dotenv
B2_BUCKET_NAME=flixo-upload-staging
B2_ENDPOINT=https://s3.us-east-005.backblazeb2.com
B2_ACCESS_KEY_ID=
B2_SECRET_ACCESS_KEY=
CRON_SECRET=
```

`CRON_SECRET` must be a long random value. Vercel sends it as `Authorization: Bearer <CRON_SECRET>` for cron requests. Add these environment variables to the deployment before deploying this flow. Local `.env` values are not automatically sent to Vercel.

The bucket must be private, Object Lock disabled, with an application key restricted to this bucket that can read, write, list parts, and delete file versions. Browser CORS must allow PUT, GET and HEAD for the exact admin origins, allow the signed request headers, and expose ETag. The local bucket has been configured for:

- `http://localhost:3000`
- `http://localhost:3001`
- `https://flixo-admin.vercel.app`

New preview/custom domains require additional explicit CORS origins. Credentials are kept in the Git-ignored admin `.env`; the viewer does not need B2 access.

Prisma's canonical schema is in the admin project. Run `npx prisma db push` and `npx prisma generate` when installing this change in another environment. Restart an already running dev server if it retains the previous Prisma client. No destructive schema reset is needed.

## Independent drafts and publishing

An existing default draft remains available at the normal add URL. “Start new” opens a separate blank editor with a UUID in its URL, e.g. `/admin/add-movies?draft=<uuid>`. Each editor has a separate owner-scoped server draft, upload slots, child bulk panel, and publication receipt. “Saved drafts” lists unfinished editors, including staged uploads that started before a form autosave.

Autosaves remain debounced at 800 ms with a five-second maximum checkpoint interval during continuous changes. Opening a new editor does not clear or overwrite another draft. Reopening the **same draft** in two tabs still uses revision conflict protection.

Publishing checks the exact draft scope, waits for unfinished transfers, and relocates completed upload records to the new catalogue ID. This prevents starting another title from reusing an already published title's feature upload. Existing title editors continue to use their existing catalogue-ID scopes.

Pending temporary transfers block a video-library migration. Ready upload references are remapped along with the catalogue when a library migration finishes.

Provider names are omitted from upload labels, progress, and error messages. This is presentation, not a way to conceal a network provider from browser developer tools.

## Verification

Automated tests cover the exact size threshold, shared quota contention, owner isolation, resumable multipart validation, lost import acknowledgements, failure retention, cancellation, independent draft scopes, publication isolation, and the existing upload/migration workflows. A real private-bucket upload and video-server URL import are also exercised separately using a small generated verification clip; test objects, videos, and drafts are removed afterwards.

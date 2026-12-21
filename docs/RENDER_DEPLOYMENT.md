# Deploy both Flixo applications to Render from one private Docker repository

## Images: latest only

Keep the two checkouts beside each other:

```text
Flexo/
  Flexo-admin/  # admin application, canonical Prisma schema and deployment helpers
  Flexo-app/    # viewer application
```

Use exactly two moving tags in the same private Docker Hub repository:

| Image                                     | Render service |
| ----------------------------------------- | -------------- |
| `docker.io/flixottt/flixo:admin-latest` | Admin          |
| `docker.io/flixottt/flixo:app-latest`   | Viewer         |

No dated tags are created. Both applications cannot share a single bare `:latest` tag because they are different images; each role has its own `-latest` tag in the one private repository. GitHub retains the source-code history.

Both Dockerfiles use Node 22, Debian/OpenSSL and a non-root runtime user. The admin uses Next.js standalone output; the viewer runs its custom Next.js/Socket.IO server with `node server.cjs`. They listen on port `10000` at `0.0.0.0` and target Render's `linux/amd64` platform.

Dockerfile-specific ignore files exclude credentials, Git metadata, host dependencies, local Next.js output and isolated `.next-*` test builds. Both images build against `Flexo-admin/prisma/schema.prisma`.

## Recommended update command: rebuild and push

Start Docker Desktop and wait until `docker info` succeeds.

From **inside Flexo-admin**, run:

```sh
docker login
node scripts/push-docker-images.mjs flixottt/flixo
```

If your terminal is in the shared **Flexo** directory instead, use:

```sh
docker login
node Flexo-admin/scripts/push-docker-images.mjs flixottt/flixo
```

The push helper always rebuilds both applications from the current workspace before publishing either image. It targets `linux/amd64`, waits for both builds to succeed, verifies both local image references, and pushes only:

```text
flixottt/flixo:admin-latest
flixottt/flixo:app-latest
```

Wait until **both pushes succeed** before deploying in Render. A push or build failure exits with an error. The helper uses your existing Docker login; it does not log in or store a token.

Do not add `--tag` or a date: dated tags are no longer supported. You do not need to run a separate build command before the recommended push command.

## Configure Render once

Create two Web Services using **Existing Image**, or edit the Image URL of the existing image-backed services:

1. Admin image: `docker.io/flixottt/flixo:admin-latest`.
2. Viewer image: `docker.io/flixottt/flixo:app-latest`.
3. Select the same Docker Hub registry credential for both services.
4. Set the health check path to `/api/health` and configure the runtime variables below.
5. Keep the viewer Docker command at its image default, `node server.cjs`.

Remove any old dated tag or fixed `@sha256:...` digest from each service's configured Image URL. A service pinned to an older reference will keep deploying that image even if you push `app-latest`.

After each successful push, select **Manual Deploy → Deploy latest reference** on **both** services. Pushing to Docker Hub does not automatically deploy an image-backed service. Wait for the new deployment to become **Live**, then refresh the site.

The example `deploy/render.example.yaml` already uses `admin-latest` and `app-latest`. Replace its username placeholder and configure the shared registry credential before using it.

Official reference: https://render.com/docs/deploying-an-image

## Build without pushing (optional)

From inside **Flexo-admin**:

```sh
node scripts/build-docker-images.mjs --repository flixottt/flixo
```

Or from the shared **Flexo** directory:

```sh
node Flexo-admin/scripts/build-docker-images.mjs --repository flixottt/flixo
```

This only builds and loads the two latest images locally. It never pushes. The recommended push helper will still rebuild before publishing, using Docker's cache for unchanged layers.

Only these public browser values are read from each checkout's environment files and passed as build arguments:

```dotenv
NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME=
NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET=
```

Shell environment values override the files. The viewer's `.env.app.local` values override its other local values. Changing a `NEXT_PUBLIC_*` value requires rebuilding. Database credentials, authentication secrets, video keys and Cloudinary API secrets are not passed as build arguments.

## Runtime environment

Copy the existing production values privately into Render. Do not upload local `.env` files to Docker Hub or commit them.

| Variable                        | Admin       | Viewer     | Value                                                                 |
| ------------------------------- | ----------- | ---------- | --------------------------------------------------------------------- |
| `DATABASE_URL`                | Yes         | Yes        | Same existing MongoDB database                                        |
| `NEXTAUTH_URL`                | Yes         | Yes        | **Each service's own public HTTPS URL**                         |
| `NEXTAUTH_SECRET`             | Yes         | Yes        | Preserve the existing secret                                          |
| `NEXTAUTH_JWT_SECRET`         | Yes         | Yes        | Preserve the existing JWT secret                                      |
| `BUNNY_CONFIG_ENCRYPTION_KEY` | Yes         | Yes        | Preserve the existing shared encryption key                           |
| `BUNNY_LIBRARY_ID`            | Yes         | Yes        | Current video-library fallback configuration                          |
| `BUNNY_API_KEY`               | Yes         | Yes        | Current library API key                                               |
| `BUNNY_HOSTNAME`              | Yes         | Yes        | Current video CDN hostname                                            |
| `BUNNY_CDN_TOKEN_KEY`         | Yes         | Yes        | Current playback-token key, if enabled                                |
| `VIDEO_UPLOAD_TRANSPORT`      | `browser` | Not needed | Video bytes bypass Render; only authorization/checkpoints use the app |
| `CRON_SECRET`                 | Yes         | Not needed | Existing secret for optional upload maintenance                       |

Do not generate a new encryption key during the move: database-stored video settings were encrypted with the previous key. If the installation previously used an auth secret as the encryption fallback, keep that original value consistent. Copy the existing production values rather than redacted values from exported deployment metadata.

Render sets `PORT` automatically; the images also default to `10000`. Do not set `HOSTNAME` to the public domain—it must remain `0.0.0.0` inside the container.

Remove any stale `NEXTAUTH_URL_INTERNAL` override, or update it deliberately. Do not copy an old Vercel/localhost origin into `NEXTAUTH_URL`.

For OAuth, add/update callbacks for each actual service URL:

```text
https://YOUR_ADMIN_SERVICE.onrender.com/api/auth/callback/google
https://YOUR_VIEWER_SERVICE.onrender.com/api/auth/callback/google
https://YOUR_ADMIN_SERVICE.onrender.com/api/auth/callback/github
https://YOUR_VIEWER_SERVICE.onrender.com/api/auth/callback/github
```

Set the corresponding `GOOGLE_ID`, `GOOGLE_SECRET`, `GITHUB_ID`, and `GITHUB_SECRET` in the appropriate service if those providers are used. GitHub OAuth apps have a single configured callback URL; use credentials registered for the corresponding service. Credentials login continues to use the existing database.

For viewer avatar uploads, also copy `CLOUDINARY_API_KEY` and `CLOUDINARY_API_SECRET`. Keep the public Cloudinary values consistent with the values used to build the image.

For email flows, copy `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, and `SMTP_FROM` if using the existing SMTP transport. **Render Free blocks outbound SMTP ports 25, 465 and 587**, so that SMTP configuration alone will not restore email on Free. Email on Free needs an HTTPS email provider integration; alternatively use a service tier permitting the configured SMTP transport. The Docker image does not change the application's email transport.

If using the experimental temporary-storage route, copy `B2_BUCKET_NAME`, `B2_ENDPOINT`, `B2_ACCESS_KEY_ID`, and `B2_SECRET_ACCESS_KEY` to admin. Add the actual Render admin origin to the bucket's CORS rules. Direct browser-to-video uploads do not require B2.

MongoDB Atlas network access must allow the Render services' outbound IPs. Keep the existing database, user records, catalogue and encryption key; no data export/import is required. `/api/health` checks HTTP liveness, not database credentials. Verify login and catalogue loading after deployment.

## Avoid repeating the transfer-limit problem

The original direct uploader used `/api/admin/tus/...` as a video-byte relay. Large movie uploads through that route consume hosting-provider traffic even though the videos ultimately live elsewhere.

`VIDEO_UPLOAD_TRANSPORT=browser` tells the admin to return scoped, expiring TUS credentials and send chunks **directly from the browser to the video server**. The full library API key remains server-only. Server-side ownership checks still protect creation and checkpoint persistence; completed parts/session locations remain saved for resume. Set it in Render admin's environment before uploading large files. Existing deployments default to `relay` unless explicitly configured, preserving their current behavior.

Do not proxy viewer video playback through Render either. The existing playback URLs already point to the video CDN. Application APIs and HTML still use Render bandwidth, and Render Free can suspend services for excessive service-initiated traffic. Migration is not an unlimited-bandwidth entitlement.

## Background upload maintenance on Render

Vercel's `vercel.json` cron schedule does **not** run on Render. Direct uploads do not need a cron job. For temporary-storage cleanup/status reconciliation while no admin browser is open, configure an external authenticated scheduler against:

```text
GET https://YOUR_ADMIN_SERVICE.onrender.com/api/admin/staging/maintenance
Authorization: Bearer YOUR_CRON_SECRET
```

Or create an optional Render Cron Job using the same admin image with this command:

```sh
node scripts/run-upload-maintenance.mjs
```

Set `UPLOAD_MAINTENANCE_URL` to the complete endpoint above and `CRON_SECRET` to the admin secret. Render Cron Jobs are separately billed; the example Blueprint does not create one. Accepted remote video imports continue independently while the app sleeps, but local status/temporary cleanup waits for polling or maintenance.

## Free-tier behavior

Render Free services sleep after 15 minutes without incoming traffic. The workspace shares 750 free running instance hours per calendar month across all free web services; two services running continuously would exceed that allowance. Outbound bandwidth limits also apply. Keep the database and uploaded assets in their existing external services; container-local storage is ephemeral.

Official limits: https://render.com/docs/free

## Updates and rollback

Use the recommended push command above for every update, then choose **Deploy latest reference** on both Render services. Their Image URLs stay unchanged.

If a deployment still shows old code:

1. Check that both builds and both pushes completed successfully.
2. Check that Render is configured for the matching `admin-latest` or `app-latest` image in `flixottt/flixo`.
3. Deploy the latest reference and wait for the new deployment to become Live.
4. Confirm you are opening the matching admin or viewer URL.

The push helper rebuilds first to prevent republishing stale local images. A GitHub push alone does not rebuild Docker Hub images.

After both Render services are live on their latest tags, remove obsolete dated tags from the Docker Hub repository's Tags page. Keep only `admin-latest` and `app-latest`. The scripts do not delete existing registry tags.

For rollback, check out the desired code version from GitHub, rebuild and push using the same command, then deploy the latest reference again. Since only moving tags are retained, an older Docker image may no longer be available for Render's image rollback. Database/schema changes are separate from source-code rollback; these scripts do not reset or migrate the database at startup.

## Publish-ready email notifications

Set admin runtime variables `BREVO_API_KEY`, `BREVO_SENDER_NAME`, and `BREVO_SENDER_EMAIL`. The sender must be verified in Brevo. Emails go to `sushantsrk2001@gmail.com`. The server checks the required draft fields and all linked video statuses before sending. A database notification receipt prevents repeat sends for the same draft generation and set of videos. Imports and drafts remain private until manually published.

To receive notifications after closing the browser, schedule an authenticated GET every 2–5 minutes to `https://YOUR_ADMIN_SERVICE.onrender.com/api/admin/staging/maintenance`, with header `Authorization: Bearer YOUR_CRON_SECRET`. Use an external scheduler or the optional Render cron command documented above. Setting environment variables alone does not start a background scheduler. Video-status polling also checks notifications while an admin page is open. A notification failure is retried by maintenance and does not break upload status.

Rebuild the admin Docker image after schema/code changes; Prisma generates the new PublishNotification model during the build. MongoDB creates its collection on first use; no reset is needed. Restart the local admin after regenerating Prisma.

### Publish directly from a readiness email

New readiness emails include a 24-hour link to `/publish-email`. The token lives in the URL fragment and only its SHA-256 digest is stored in MongoDB. The confirmation page asks for the draft owner's existing admin password; five failed submissions lock the link. No action occurs on GET or email previews. The link is bound to the owner, draft ID, generation and revision; changing a draft invalidates it. Publishing rechecks video readiness and uses the normal publish handlers (including the migration and draft revision guards). Successful publishing consumes the link. Existing published-title edits are excluded. Set admin `NEXTAUTH_URL` to its public HTTPS origin. Previous emails won't gain this button; only new readiness emails include it. Rebuild/redeploy admin for the new Prisma model. No passwords are sent by email or stored in the link.

## Watch parties (viewer)

The viewer starts with `node server.cjs` to serve Next.js and Socket.IO on one Render port. Its Dockerfile packages the full Next build and dependencies; the admin still uses standalone output. Rebuild the viewer image and manually redeploy. Keep one viewer instance for this first version. MongoDB stores `WatchParty` snapshots; live presence/broadcasts belong to the current instance. No new environment credentials or realtime SaaS account are required. See `Flexo-app/docs/WATCH_PARTIES.md` for usage and limits. CDN delivery still adds traffic for each viewer; trial credits do not provide unlimited free streaming.

### Optional watch-party audio calls

Add `STREAM_API_KEY` and `STREAM_API_SECRET` from your Stream **Video app** to the viewer service's Render environment. These are runtime settings; keep the secret server-only. For local development, put them in `Flexo-app/.env.app.local`, which is preserved when `.env` regenerates. Rebuild/push the viewer image and deploy its latest reference to install the SDK and audio controls.

Voice connects only after **Join voice**; microphones start muted. The first voice connection configures a private audio-only call type. Each signed-in friend must join the watch room before joining its voice call. Stream usage allowances and billing apply separately from Bunny bandwidth. See `Flexo-app/docs/WATCH_PARTIES.md` for behavior and limits.

# Deploy both Flixo applications to Render from one private Docker repository

## Layout and images

Keep both checkouts next to each other when building:

```text
Flexo/
  Flexo-admin/  # admin branch; canonical Prisma schema and deployment helpers
  Flexo-app/    # main branch; viewer application
```

The two applications are separate images and Render Web Services, but share **one** Docker Hub repository:

| Image                                    | Render service               |
| ---------------------------------------- | ---------------------------- |
| `YOUR_USERNAME/flixo:admin-2026-12-16` | Admin                        |
| `YOUR_USERNAME/flixo:app-2026-12-16`   | Viewer                       |
| `YOUR_USERNAME/flixo:admin-latest`     | Optional moving admin alias  |
| `YOUR_USERNAME/flixo:app-latest`       | Optional moving viewer alias |

A Docker repository can contain both images under different tags. Create only one repository named `flixo` in Docker Hub and select **Private** before the first push. Both services use the same read-only Docker Hub registry credential in Render.

The images use Node 22, Debian/OpenSSL, Next.js standalone output, a non-root runtime user, and port `10000` bound to `0.0.0.0`. They target `linux/amd64`, which Render requires. Each Dockerfile has a matching Dockerfile-specific ignore file: neither local `.env` files, Git metadata, host `node_modules`, nor host `.next` artifacts enter the build context. Runtime credentials are not required to build the image and are not baked into its layers.

Both builds copy `Flexo-admin/prisma/schema.prisma`. The viewer build explicitly skips local env synchronization and never fetches a schema from Git. This removes the dependency on a sibling checkout or Git credentials inside the running container.

## Build locally

From `/Users/apple/Development/Personal/Flexo`:

```sh
node Flexo-admin/scripts/build-docker-images.mjs --repository flixo --tag 2026-12-16
```

This builds and loads both images into local Docker. It does **not** log in or push. On an Apple Silicon Mac it builds AMD64 images via Docker's emulation, so the first build can take longer than native builds.

Only these public browser values are read from each checkout's local environment files and passed as build arguments:

```dotenv
NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME=
NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET=
```

Shell environment values override the files. The viewer's `.env.app.local` values override its other local values. These are public browser configuration, not Cloudinary API credentials. Changing a `NEXT_PUBLIC_*` value requires rebuilding the affected image. Database passwords, authentication secrets, video keys, B2 keys and Cloudinary API secrets are never passed as build arguments.

For a manual build, supply the two public arguments explicitly:

```sh
docker buildx build --platform linux/amd64 --load \
  --file Flexo-admin/Dockerfile \
  --build-arg NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME \
  --build-arg NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET \
  --tag flixo:admin-2026-12-16 .

docker buildx build --platform linux/amd64 --load \
  --file Flexo-app/Dockerfile \
  --build-arg NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME \
  --build-arg NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET \
  --tag flixo:app-2026-12-16 .
```

The shared parent directory is the Docker build context for both commands.

## Log in and push

After creating your single private `flixo` repository:

```sh
docker login
node Flexo-admin/scripts/push-docker-images.mjs flixottt/flixo --tag 2026-12-16
```

The helper checks both local images exist, then tags and pushes both release tags and both `*-latest` aliases to the same repository. It does not log in or store your token. Alternatively, the four direct commands for the two release images are:

```sh
docker tag flixo:admin-2026-12-16 YOUR_DOCKERHUB_USERNAME/flixo:admin-2026-12-16
docker tag flixo:app-2026-12-16 YOUR_DOCKERHUB_USERNAME/flixo:app-2026-12-16
docker push YOUR_DOCKERHUB_USERNAME/flixo:admin-2026-12-16
docker push YOUR_DOCKERHUB_USERNAME/flixo:app-2026-12-16
```

Use a new release tag on later builds so previous releases remain available for rollback.

## Create the two Render services

1. In Render, select **New → Web Service → Existing Image**.
2. For admin, use `docker.io/YOUR_DOCKERHUB_USERNAME/flixo:admin-2026-12-16`.
3. Add a Docker Hub registry credential using your Docker Hub username and a personal access token with **read** access to the private repository. Give the credential a name such as `flixo-dockerhub`.
4. Choose a service name, for example `flixo-admin`. Use the actual public URL Render assigns; names might be unavailable and receive a suffix.
5. Set Health Check Path to `/api/health`. Leave the Docker command override empty so `node server.js` runs.
6. Add the runtime environment below, then deploy.
7. Repeat for the viewer with `docker.io/YOUR_DOCKERHUB_USERNAME/flixo:app-2026-12-16`, reusing the **same** registry credential.

For Blueprint deployment, `deploy/render.example.yaml` defines the two image-based services. Replace `YOUR_DOCKERHUB_USERNAME`, configure the named registry credential, and select that file's path in Render Blueprint setup. It declares no paid cron or worker services. Optional integrations need their extra environment variables added in the dashboard as described below.

Official reference: https://render.com/docs/deploying-an-image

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

Build a new release tag, push both new tags into the same repository, then update each Render service's image tag and deploy. Pushing a Docker Hub tag alone does not automatically redeploy an image-backed Render service; trigger a deploy in Render or use its deploy hook.

Keep the previous image tags available for rollback. Docker images do not run schema changes automatically at startup. If a future release changes the canonical Prisma schema, apply the reviewed schema update separately from an authorized development/CI environment using the admin project. This release adds deployment packaging and a configurable upload transport; it does not require resetting the database.

## Publish-ready email notifications

Set admin runtime variables `BREVO_API_KEY`, `BREVO_SENDER_NAME`, and `BREVO_SENDER_EMAIL`. The sender must be verified in Brevo. Emails go to `sushantsrk2001@gmail.com`. The server checks the required draft fields and all linked video statuses before sending. A database notification receipt prevents repeat sends for the same draft generation and set of videos. Imports and drafts remain private until manually published.

To receive notifications after closing the browser, schedule an authenticated GET every 2–5 minutes to `https://YOUR_ADMIN_SERVICE.onrender.com/api/admin/staging/maintenance`, with header `Authorization: Bearer YOUR_CRON_SECRET`. Use an external scheduler or the optional Render cron command documented above. Setting environment variables alone does not start a background scheduler. Video-status polling also checks notifications while an admin page is open. A notification failure is retried by maintenance and does not break upload status.

Rebuild the admin Docker image after schema/code changes; Prisma generates the new PublishNotification model during the build. MongoDB creates its collection on first use; no reset is needed. Restart the local admin after regenerating Prisma.

### Publish directly from a readiness email

New readiness emails include a 24-hour link to `/publish-email`. The token lives in the URL fragment and only its SHA-256 digest is stored in MongoDB. The confirmation page asks for the draft owner's existing admin password; five failed submissions lock the link. No action occurs on GET or email previews. The link is bound to the owner, draft ID, generation and revision; changing a draft invalidates it. Publishing rechecks video readiness and uses the normal publish handlers (including the migration and draft revision guards). Successful publishing consumes the link. Existing published-title edits are excluded. Set admin `NEXTAUTH_URL` to its public HTTPS origin. Previous emails won't gain this button; only new readiness emails include it. Rebuild/redeploy admin for the new Prisma model. No passwords are sent by email or stored in the link.

## Watch parties (viewer)

The viewer starts with `node server.cjs` to serve Next.js and Socket.IO on one Render port. Its Dockerfile packages the full Next build and dependencies; the admin still uses standalone output. Rebuild the viewer image and manually redeploy. Keep one viewer instance for this first version. MongoDB stores `WatchParty` snapshots; live presence/broadcasts belong to the current instance. No new environment credentials or realtime SaaS account are required. See `Flexo-app/docs/WATCH_PARTIES.md` for usage and limits. CDN delivery still adds traffic for each viewer; trial credits do not provide unlimited free streaming.

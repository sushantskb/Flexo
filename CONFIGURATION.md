# Configuration from Flexo-admin

`npm run dev`, `npm run build`, and `npm run lint` first run
`scripts/prepare-config.mjs`. It generates `prisma/schema.prisma` from the
sibling `../Flexo-admin` checkout. A Vercel CLI upload includes that generated
schema; a clean Git checkout fetches the `admin` branch from `origin`. Make
schema edits in `Flexo-admin` and publish that branch before a standalone Git
build of this project.

For local configuration, edit shared values in `../Flexo-admin/.env`. Keep
app-specific values in `.env.app.local`. The generated `.env` here is replaced
on the next sync. The first sync migrates differing values from an existing
app `.env` into `.env.app.local`; both files are ignored by Git.

Run `npm run config:sync` after editing either local env file, or start/build
the app. In hosting, set environment variables in the deployment settings;
the local `.env` files are ignored and unavailable there. Set `NEXTAUTH_URL`
for this app's actual origin.

For Vercel CLI deployments, run `npm run config:sync` before `vercel deploy
--prod` so the upload contains the latest generated schema. `.vercelignore`
excludes all local env files from that upload; configure production variables
in Vercel. The production project is `flixo`.

Trending uses actual playback seconds recorded after this feature is deployed.
By default, a viewer must watch a title for at least 15 minutes and a title
must have at least one total hour to appear. Set `TRENDING_MIN_VIEWER_MINUTES`
and `TRENDING_MIN_TOTAL_HOURS` in the app environment to change those limits.
Watch time before this counter was added cannot be reconstructed from saved
playback positions.

Video hosting can now be switched through the admin's **Video Hosting** page.
The viewer reads the encrypted active Bunny configuration from the shared
MongoDB database when signing URLs. Set the same persistent
`BUNNY_CONFIG_ENCRYPTION_KEY` on the admin and viewer deployments (or keep their
fallback auth secrets identical). The existing Bunny environment variables
remain the initial configuration until the first successful migration. See
`../Flexo-admin/CONFIGURATION.md` for migration setup and behavior. The admin's
schema remains canonical and must be published before a standalone viewer
build fetches it.

## Authentication origins and logout

`NEXTAUTH_URL` must name this application, not the other app or an old Vercel alias:

| Application | Local URL | Production URL |
| --- | --- | --- |
| Viewer | `http://localhost:3000` | `https://flixo-ott.vercel.app` |
| Admin | `http://localhost:3001` | `https://flixo-admin.vercel.app` |

Use the matching origin for any `NEXTAUTH_URL_INTERNAL` override as well. Provider callback URLs are under that app's `/api/auth/callback/<provider>` path. Vercel environment updates take effect on a new deployment. Keep OAuth-provider registrations aligned with the production callback URL.

Both logout controls await NextAuth session termination with automatic redirects disabled, then navigate to `/auth` on the browser's current origin. The viewer clears its selected profile only after sign-out succeeds. Failed sign-out retains the current page/selection and offers a retry. Server redirect callbacks accept only URLs on the configured origin and reject stale aliases, external hosts, credentials in URLs, and unsafe schemes. An invalid callback falls back to the current app's `/auth` page.

The viewer config-sync script keeps its local auth URL independent of the admin's port. Put local viewer overrides in `.env.app.local`; `.env` is generated. Authentication secrets remain private and are not part of the report or client code. Regression tests are in `tests/authRedirect.test.cjs`.

## Docker and Render

Build this viewer from the shared parent directory with `Flexo-app/Dockerfile`. The Docker build copies the canonical sibling admin schema and skips local env-file synchronization. Runtime credentials are supplied by Render. See the sibling [Render deployment guide](../Flexo-admin/docs/RENDER_DEPLOYMENT.md) for the two-service setup using one private Docker Hub repository and separate image tags.
